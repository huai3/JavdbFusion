package pan115

import (
	"bufio"
	"context"
	"crypto/hmac"
	"crypto/sha256"
	"encoding/hex"
	"fmt"
	"io"
	"net/http"
	"net/url"
	"strconv"
	"strings"
	"time"
)

const hlsProxySigTTL = 6 * time.Hour

// ListIndexed returns paginated, filtered entries from the local 115 video index in <1ms.
func (idx *localIndex) List(query, sortBy string, offset, limit int) (items []IndexEntry, total int) {
	idx.mu.RLock()
	defer idx.mu.RUnlock()

	q := strings.ToLower(strings.TrimSpace(query))
	all := make([]IndexEntry, 0, len(idx.byFID))
	for _, e := range idx.byFID {
		if q != "" {
			if !strings.Contains(strings.ToLower(e.Code), q) && !strings.Contains(strings.ToLower(e.Name), q) {
				continue
			}
		}
		all = append(all, e)
	}

	total = len(all)
	switch strings.ToLower(strings.TrimSpace(sortBy)) {
	case "code":
		sortIndexByCode(all)
	default:
		sortIndexBySize(all)
	}

	if offset < 0 {
		offset = 0
	}
	if offset >= total {
		return []IndexEntry{}, total
	}
	if limit <= 0 {
		limit = 50
	}
	if limit > 200 {
		limit = 200
	}
	end := offset + limit
	if end > total {
		end = total
	}
	return all[offset:end], total
}

func sortIndexBySize(list []IndexEntry) {
	for i := 1; i < len(list); i++ {
		cur := list[i]
		j := i - 1
		for j >= 0 && (list[j].Size < cur.Size || (list[j].Size == cur.Size && list[j].Code > cur.Code)) {
			list[j+1] = list[j]
			j--
		}
		list[j+1] = cur
	}
}

func sortIndexByCode(list []IndexEntry) {
	for i := 1; i < len(list); i++ {
		cur := list[i]
		j := i - 1
		for j >= 0 && (list[j].Code > cur.Code || (list[j].Code == cur.Code && list[j].Size < cur.Size)) {
			list[j+1] = list[j]
			j--
		}
		list[j+1] = cur
	}
}

// ListIndex exposes paginated local 115 index browsing on Manager.
func (m *Manager) ListIndex(query, sortBy string, offset, limit int) ([]IndexEntry, int) {
	if m.index == nil {
		return []IndexEntry{}, 0
	}
	return m.index.List(query, sortBy, offset, limit)
}

// SignHLSPath builds an HMAC-signed local HLS proxy path for a 115 video pickcode.
// Any mobile/desktop player (iOS Safari, Infuse, SenPlayer, VLC, nPlayer, MX Player)
// can play this URL directly with zero UA mismatch or CORS errors.
func SignHLSPath(token, pickcode string) string {
	exp := time.Now().Add(hlsProxySigTTL).Unix()
	sig := computeHLSHMAC(token, "master|"+pickcode, exp)
	return fmt.Sprintf("/media/115/master.m3u8?pc=%s&exp=%d&sig=%s",
		url.QueryEscape(pickcode), exp, sig)
}

func signHLSSegPath(token, targetURL string, exp int64) string {
	sig := computeHLSHMAC(token, "seg|"+targetURL, exp)
	return fmt.Sprintf("/media/115/seg?u=%s&exp=%d&sig=%s",
		url.QueryEscape(targetURL), exp, sig)
}

func computeHLSHMAC(token, payload string, exp int64) string {
	mac := hmac.New(sha256.New, []byte(token))
	_, _ = fmt.Fprintf(mac, "%s|%d", payload, exp)
	return hex.EncodeToString(mac.Sum(nil))[:32]
}

func verifyHLSHMAC(token, payload, expStr, sig string) (int64, bool) {
	exp, err := strconv.ParseInt(strings.TrimSpace(expStr), 10, 64)
	if err != nil || exp < time.Now().Unix() {
		return 0, false
	}
	expected := computeHLSHMAC(token, payload, exp)
	if !hmac.Equal([]byte(expected), []byte(strings.TrimSpace(sig))) {
		return 0, false
	}
	return exp, true
}

func isAllowed115MediaHost(rawURL string) bool {
	u, err := url.Parse(rawURL)
	if err != nil {
		return false
	}
	if u.Scheme != "http" && u.Scheme != "https" {
		return false
	}
	h := strings.ToLower(u.Hostname())
	return h == "115.com" || strings.HasSuffix(h, ".115.com") ||
		h == "115vod.com" || strings.HasSuffix(h, ".115vod.com") ||
		strings.HasSuffix(h, ".115cdn.net") || strings.HasSuffix(h, ".115cdn.com")
}

// ServeHLSMaster proxies a 115 video's highest-bandwidth M3U8 playlist and rewrites
// segment URLs through /media/115/seg so any player can stream without UA/Referer issues.
func (m *Manager) ServeHLSMaster(w http.ResponseWriter, r *http.Request, token string) {
	pc := strings.TrimSpace(r.URL.Query().Get("pc"))
	expStr := r.URL.Query().Get("exp")
	sig := r.URL.Query().Get("sig")
	exp, ok := verifyHLSHMAC(token, "master|"+pc, expStr, sig)
	if !ok || pc == "" {
		http.Error(w, "invalid or expired signature", http.StatusForbidden)
		return
	}

	ctx, cancel := context.WithTimeout(r.Context(), 20*time.Second)
	defer cancel()

	// Always resolve with libmpv UA and proxy with the same UA for 100% consistent se=u,ua validation.
	streamRes, err := m.client.ResolveStreamURL(ctx, pc, "iina")
	if err != nil {
		http.Error(w, "resolve 115 stream failed: "+err.Error(), http.StatusBadGateway)
		return
	}

	playlistBody, finalURL, err := m.fetch115MediaText(ctx, streamRes.URL, streamRes.UserAgent)
	if err != nil {
		http.Error(w, "fetch 115 playlist failed: "+err.Error(), http.StatusBadGateway)
		return
	}

	rewritten := rewriteM3U8Playlist(playlistBody, finalURL, token, exp)
	w.Header().Set("Content-Type", "application/vnd.apple.mpegurl; charset=utf-8")
	w.Header().Set("Cache-Control", "no-store")
	w.Header().Set("Access-Control-Allow-Origin", "*")
	w.WriteHeader(http.StatusOK)
	_, _ = io.WriteString(w, rewritten)
}

// ServeHLSSegment proxies an individual 115 HLS media segment or sub-playlist with the
// matching libmpv User-Agent and streams bytes directly to the player.
func (m *Manager) ServeHLSSegment(w http.ResponseWriter, r *http.Request, token string, streamClient *http.Client) {
	targetURL := strings.TrimSpace(r.URL.Query().Get("u"))
	expStr := r.URL.Query().Get("exp")
	sig := r.URL.Query().Get("sig")
	exp, ok := verifyHLSHMAC(token, "seg|"+targetURL, expStr, sig)
	if !ok || !isAllowed115MediaHost(targetURL) {
		http.Error(w, "invalid or disallowed segment request", http.StatusForbidden)
		return
	}

	req, err := http.NewRequestWithContext(r.Context(), http.MethodGet, targetURL, nil)
	if err != nil {
		http.Error(w, "bad upstream url", http.StatusBadRequest)
		return
	}
	req.Header.Set("User-Agent", PlayerUserAgent("iina"))
	req.Header.Set("Referer", "https://115vod.com/")
	if rng := r.Header.Get("Range"); rng != "" {
		req.Header.Set("Range", rng)
	}

	hc := streamClient
	if hc == nil {
		hc = m.client.httpClient
	}
	resp, err := hc.Do(req)
	if err != nil {
		http.Error(w, "upstream segment error: "+err.Error(), http.StatusBadGateway)
		return
	}
	defer resp.Body.Close()

	ct := resp.Header.Get("Content-Type")
	if strings.Contains(strings.ToLower(ct), "mpegurl") || strings.Contains(strings.ToLower(targetURL), ".m3u8") {
		raw, rerr := io.ReadAll(io.LimitReader(resp.Body, 4<<20))
		if rerr != nil {
			http.Error(w, "read sub-playlist error", http.StatusBadGateway)
			return
		}
		rewritten := rewriteM3U8Playlist(string(raw), resp.Request.URL.String(), token, exp)
		w.Header().Set("Content-Type", "application/vnd.apple.mpegurl; charset=utf-8")
		w.Header().Set("Cache-Control", "no-store")
		w.Header().Set("Access-Control-Allow-Origin", "*")
		w.WriteHeader(resp.StatusCode)
		_, _ = io.WriteString(w, rewritten)
		return
	}

	if ct != "" {
		w.Header().Set("Content-Type", ct)
	} else {
		w.Header().Set("Content-Type", "video/mp2t")
	}
	if cl := resp.Header.Get("Content-Length"); cl != "" {
		w.Header().Set("Content-Length", cl)
	}
	if cr := resp.Header.Get("Content-Range"); cr != "" {
		w.Header().Set("Content-Range", cr)
	}
	if ar := resp.Header.Get("Accept-Ranges"); ar != "" {
		w.Header().Set("Accept-Ranges", ar)
	}
	w.Header().Set("Cache-Control", "private, max-age=600")
	w.Header().Set("Access-Control-Allow-Origin", "*")
	w.WriteHeader(resp.StatusCode)
	_, _ = io.Copy(w, resp.Body)
}

func (m *Manager) fetch115MediaText(ctx context.Context, targetURL, ua string) (string, string, error) {
	req, err := http.NewRequestWithContext(ctx, http.MethodGet, targetURL, nil)
	if err != nil {
		return "", "", err
	}
	req.Header.Set("User-Agent", ua)
	req.Header.Set("Referer", "https://115vod.com/")
	req.Header.Set("Accept", "*/*")

	resp, err := m.client.httpClient.Do(req)
	if err != nil {
		return "", "", err
	}
	defer resp.Body.Close()
	if resp.StatusCode < 200 || resp.StatusCode >= 300 {
		return "", "", fmt.Errorf("upstream HTTP %d", resp.StatusCode)
	}
	data, err := io.ReadAll(io.LimitReader(resp.Body, 4<<20))
	if err != nil {
		return "", "", err
	}
	finalURL := targetURL
	if resp.Request != nil && resp.Request.URL != nil {
		finalURL = resp.Request.URL.String()
	}
	return string(data), finalURL, nil
}

func rewriteM3U8Playlist(body, baseURL, token string, exp int64) string {
	base, _ := url.Parse(baseURL)
	var out strings.Builder
	scanner := bufio.NewScanner(strings.NewReader(body))
	for scanner.Scan() {
		line := scanner.Text()
		trimmed := strings.TrimSpace(line)
		if trimmed == "" {
			out.WriteByte('\n')
			continue
		}
		if strings.HasPrefix(trimmed, "#") {
			// Rewrite URI="..." attributes inside #EXT-X-KEY or #EXT-X-MAP if present.
			if strings.Contains(trimmed, `URI="`) {
				line = rewriteTagURI(trimmed, base, token, exp)
			}
			out.WriteString(line)
			out.WriteByte('\n')
			continue
		}
		abs := resolveRef(base, trimmed)
		if isAllowed115MediaHost(abs) {
			out.WriteString(signHLSSegPath(token, abs, exp))
		} else {
			out.WriteString(abs)
		}
		out.WriteByte('\n')
	}
	return out.String()
}

func rewriteTagURI(line string, base *url.URL, token string, exp int64) string {
	idx := strings.Index(line, `URI="`)
	if idx < 0 {
		return line
	}
	start := idx + len(`URI="`)
	end := strings.IndexByte(line[start:], '"')
	if end < 0 {
		return line
	}
	orig := line[start : start+end]
	abs := resolveRef(base, orig)
	if !isAllowed115MediaHost(abs) {
		return line
	}
	return line[:start] + signHLSSegPath(token, abs, exp) + line[start+end:]
}

func resolveRef(base *url.URL, ref string) string {
	if base == nil {
		return ref
	}
	u, err := url.Parse(ref)
	if err != nil {
		return ref
	}
	return base.ResolveReference(u).String()
}
