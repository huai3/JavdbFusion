package pan115

import (
	"context"
	"encoding/json"
	"fmt"
	"net/http"
	"net/url"
	"regexp"
	"sort"
	"strconv"
	"strings"
	"sync"
	"time"
)

const (
	defaultSearchCacheTTL = 5 * time.Minute
	defaultStreamCacheTTL = 4 * time.Minute
	defaultMyBaseURL      = "https://my.115.com"
	defaultBrowserUA      = "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36"
)

var (
	reNormCompact  = regexp.MustCompile(`^([A-Z]{2,10})(\d{3,6})$`)
	reNormTrimmed  = regexp.MustCompile(`^([A-Z0-9]{2,15}[-_]\d{2,9})`)
	reNormUncensor = regexp.MustCompile(`(?:PACOPACOMAMA|1PONDO|CARIBBEANCOM|CARIB|HEYZO)?[-_\s]*(\d{6})([-_])(\d{2,3})`)
	reFC2Prefix    = regexp.MustCompile(`(?i)^FC2[-_]?PPV[-_]?`)
	reSampleName   = regexp.MustCompile(`(?i)sample|preview|trailer`)
	reBandwidth    = regexp.MustCompile(`(?i)BANDWIDTH=(\d+)`)
	reNonAlphaNum  = regexp.MustCompile(`[^A-Z0-9]`)
)

// CookieCheckResult summarizes a live 115 cookie health check without exposing secrets.
type CookieCheckResult struct {
	Valid     bool   `json:"valid"`
	HasCookie bool   `json:"hasCookie"`
	SignOK    bool   `json:"signOk"`
	NavOK     bool   `json:"navOk"`
	VIP       bool   `json:"vip"`
	Message   string `json:"message"`
	CheckedAt int64  `json:"checkedAt"`
}

// StreamResult holds a resolved 115 signed M3U8 URL bound to a player's User-Agent.
type StreamResult struct {
	URL       string `json:"url"`
	UserAgent string `json:"userAgent"`
	Player    string `json:"player"`
	PickCode  string `json:"pickcode"`
	Cached    bool   `json:"cached"`
}

type searchCacheItem struct {
	items     []FileItem
	fetchedAt time.Time
}

type streamCacheItem struct {
	res       StreamResult
	fetchedAt time.Time
}

type findCall struct {
	done  chan struct{}
	items []FileItem
	err   error
}

type searchRuntime struct {
	mu           sync.Mutex
	searchCache  map[string]searchCacheItem
	searchFlight map[string]*findCall
	streamCache  map[string]streamCacheItem
}

func newSearchRuntime() *searchRuntime {
	return &searchRuntime{
		searchCache:  make(map[string]searchCacheItem),
		searchFlight: make(map[string]*findCall),
		streamCache:  make(map[string]streamCacheItem),
	}
}

func (sr *searchRuntime) clear() {
	if sr == nil {
		return
	}
	sr.mu.Lock()
	sr.searchCache = make(map[string]searchCacheItem)
	sr.streamCache = make(map[string]streamCacheItem)
	sr.mu.Unlock()
}

// NormalizeCode normalizes movie codes consistently with JavdbFusion frontend.
func NormalizeCode(code string) string {
	raw := strings.TrimSpace(code)
	if raw == "" {
		return ""
	}
	upper := strings.ToUpper(strings.ReplaceAll(raw, " ", "-"))
	upper = reFC2Prefix.ReplaceAllString(upper, "FC2-")
	if m := reNormUncensor.FindStringSubmatch(upper); len(m) == 4 {
		return m[1] + m[2] + m[3]
	}
	if m := reNormCompact.FindStringSubmatch(upper); len(m) == 3 {
		digits := strings.TrimLeft(m[2], "0")
		if len(digits) < 3 {
			digits = m[2]
			for len(digits) > 3 && strings.HasPrefix(digits, "0") {
				digits = digits[1:]
			}
		}
		return m[1] + "-" + digits
	}
	if m := reNormTrimmed.FindStringSubmatch(upper); len(m) == 2 {
		return m[1]
	}
	return upper
}

// MatchesMovieCode checks whether a filename/folder name matches the normalized movie code
// with alphanumeric boundaries (so e.g. SSIS-01 will not falsely match SSIS-011).
func MatchesMovieCode(name, normCode string) bool {
	if name == "" || normCode == "" {
		return false
	}
	uName := strings.ToUpper(name)
	uCode := strings.ToUpper(strings.TrimSpace(normCode))
	compactName := reNonAlphaNum.ReplaceAllString(uName, "")
	cleanCode := reNonAlphaNum.ReplaceAllString(uCode, "")
	if cleanCode == "" {
		return false
	}
	if matchCompactBoundary(compactName, cleanCode) {
		return true
	}
	// Match FC2-PPV-123456 vs FC2-123456
	if strings.HasPrefix(uCode, "FC2-") {
		digits := reNonAlphaNum.ReplaceAllString(strings.TrimPrefix(uCode, "FC2-"), "")
		if digits != "" && matchCompactBoundary(compactName, "FC2PPV"+digits) {
			return true
		}
	}
	return false
}

func matchCompactBoundary(haystack, needle string) bool {
	if haystack == "" || needle == "" {
		return false
	}
	idx := 0
	for {
		pos := strings.Index(haystack[idx:], needle)
		if pos < 0 {
			return false
		}
		start := idx + pos
		end := start + len(needle)
		leftDigit := start > 0 && isASCIIDigit(haystack[start-1])
		rightDigit := end < len(haystack) && isASCIIDigit(haystack[end])
		// Reject partial numeric match (e.g. SSIS01 inside SSIS011 or 123 inside 1234).
		if !rightDigit && !(leftDigit && isASCIIDigit(needle[0])) {
			return true
		}
		idx = start + 1
	}
}

func isASCIIDigit(b byte) bool {
	return b >= '0' && b <= '9'
}

// PlayerUserAgent returns the User-Agent string expected by 115's se=u,ua validation.
func PlayerUserAgent(player string) string {
	switch strings.ToLower(strings.TrimSpace(player)) {
	case "", "iina", "mpv":
		return "libmpv"
	case "vlc":
		return "VLC/3.0.21 LibVLC/3.0.21"
	case "potplayer":
		return "Lavf/60.16.100"
	default:
		return defaultBrowserUA
	}
}

// CheckCookie performs a live check against 115 offline_space and ajax_nav endpoints.
func (c *Client) CheckCookie(ctx context.Context) (CookieCheckResult, error) {
	res := CookieCheckResult{
		HasCookie: c.hasCookie(),
		CheckedAt: c.now().UnixMilli(),
	}
	if !res.HasCookie {
		res.Message = "未配置 115 Cookie"
		return res, nil
	}

	if _, err := c.GetSign(ctx, true); err == nil {
		res.SignOK = true
	} else {
		res.Message = "115 签名校验失败：" + err.Error()
		return res, nil
	}

	// Best-effort check on my.115.com nav endpoint for VIP/session confirmation.
	baseURL, _, _ := c.getEndpointsAndCookie()
	navURL := defaultMyBaseURL + "/?ct=ajax&ac=nav"
	if baseURL != DefaultBaseURL {
		// In unit tests with custom httptest server, hit baseURL directly.
		navURL = baseURL + "/?ct=ajax&ac=nav"
	}
	status, data, err := c.doRequest(ctx, http.MethodGet, navURL, "", "", true, nil)
	if err == nil && status == http.StatusOK {
		var navResp struct {
			State bool `json:"state"`
			Data  struct {
				VIP json.RawMessage `json:"vip"`
			} `json:"data"`
		}
		if json.Unmarshal(data, &navResp) == nil && navResp.State {
			res.NavOK = true
			if rawToInt64(navResp.Data.VIP) > 0 {
				res.VIP = true
			}
		}
	}

	res.Valid = res.SignOK
	if res.Valid {
		if res.NavOK {
			res.Message = "115 Cookie 有效（签名与账号状态正常）"
		} else {
			res.Message = "115 Cookie 有效（离线签名正常）"
		}
	}
	return res, nil
}

// SearchFiles searches 115 cloud files by keyword via webapi.115.com/files/search.
func (c *Client) SearchFiles(ctx context.Context, keyword string) ([]FileItem, error) {
	kw := strings.TrimSpace(keyword)
	if kw == "" {
		return nil, nil
	}
	_, webAPIURL, _ := c.getEndpointsAndCookie()
	endpoint := fmt.Sprintf(
		"%s/files/search?offset=0&limit=80&search_value=%s&format=json",
		webAPIURL, url.QueryEscape(kw),
	)
	page, err := c.fetchDirPage(ctx, endpoint)
	if err != nil {
		return nil, err
	}
	if page.State != nil && !*page.State {
		return nil, &APIError{
			Message: firstNonEmpty(page.Error, page.ErrorMsg, "115 搜索失败"),
			ErrCode: firstNonEmpty(rawToString(page.ErrNo), rawToString(page.Errno)),
		}
	}
	items := make([]FileItem, 0, len(page.Data))
	for _, raw := range page.Data {
		items = append(items, mapFileItem(raw))
	}
	return items, nil
}

// FindVideosByCode searches 115 cloud storage for video files matching a movie code,
// with 5-minute in-memory caching, singleflight deduplication, and up to 3 matched-folder drilldowns.
func (c *Client) FindVideosByCode(ctx context.Context, code string, force bool) ([]FileItem, error) {
	norm := NormalizeCode(code)
	if norm == "" {
		return []FileItem{}, nil
	}
	if !c.hasCookie() {
		return nil, &APIError{Message: "未配置 115 Cookie", Auth: true}
	}

	sr := c.ensureSearchRuntime()
	now := c.now()

	sr.mu.Lock()
	if !force {
		if cached, ok := sr.searchCache[norm]; ok && now.Sub(cached.fetchedAt) < defaultSearchCacheTTL {
			out := make([]FileItem, len(cached.items))
			copy(out, cached.items)
			sr.mu.Unlock()
			return out, nil
		}
		if inflight, ok := sr.searchFlight[norm]; ok {
			sr.mu.Unlock()
			select {
			case <-inflight.done:
				out := make([]FileItem, len(inflight.items))
				copy(out, inflight.items)
				return out, inflight.err
			case <-ctx.Done():
				return nil, ctx.Err()
			}
		}
	}
	call := &findCall{done: make(chan struct{})}
	sr.searchFlight[norm] = call
	sr.mu.Unlock()

	items, err := c.findVideosByCodeUncached(ctx, norm)

	sr.mu.Lock()
	call.items = items
	call.err = err
	close(call.done)
	if sr.searchFlight[norm] == call {
		delete(sr.searchFlight, norm)
	}
	if err == nil {
		// Cap cache to 300 entries.
		if len(sr.searchCache) >= 300 {
			var oldestKey string
			var oldestTime time.Time
			for k, v := range sr.searchCache {
				if oldestKey == "" || v.fetchedAt.Before(oldestTime) {
					oldestKey = k
					oldestTime = v.fetchedAt
				}
			}
			if oldestKey != "" {
				delete(sr.searchCache, oldestKey)
			}
		}
		copied := make([]FileItem, len(items))
		copy(copied, items)
		sr.searchCache[norm] = searchCacheItem{items: copied, fetchedAt: c.now()}
	}
	sr.mu.Unlock()

	return items, err
}

func (c *Client) findVideosByCodeUncached(ctx context.Context, norm string) ([]FileItem, error) {
	items, err := c.SearchFiles(ctx, norm)
	if err != nil {
		return nil, err
	}
	seenFID := make(map[string]struct{})
	videos := make([]FileItem, 0, 4)

	addVideo := func(v FileItem) {
		if !v.IsVideo || v.PickCode == "" || v.FID == "" {
			return
		}
		if _, exists := seenFID[v.FID]; exists {
			return
		}
		if v.Size > 0 && v.Size < 40*1024*1024 && reSampleName.MatchString(v.Name) {
			return
		}
		seenFID[v.FID] = struct{}{}
		videos = append(videos, v)
	}

	var matchedDirs []FileItem
	for _, it := range items {
		if it.IsVideo && MatchesMovieCode(it.Name, norm) {
			addVideo(it)
		} else if it.IsDir && it.CID != "" && MatchesMovieCode(it.Name, norm) {
			if len(matchedDirs) < 3 {
				matchedDirs = append(matchedDirs, it)
			}
		}
	}

	for _, dir := range matchedDirs {
		sub, subErr := c.ListDir(ctx, dir.CID)
		if subErr != nil {
			continue
		}
		for _, f := range sub {
			if f.IsVideo && (MatchesMovieCode(f.Name, norm) || f.Size >= 150*1024*1024) {
				addVideo(f)
			}
		}
	}

	sort.Slice(videos, func(i, j int) bool {
		return videos[i].Size > videos[j].Size
	})
	return videos, nil
}

// ResolveStreamURL fetches the highest-bandwidth signed M3U8 URL for a 115 video pickcode
// using the target player's User-Agent so 115 CDN's se=u,ua check succeeds.
func (c *Client) ResolveStreamURL(ctx context.Context, pickcode, player string) (StreamResult, error) {
	pc := strings.TrimSpace(pickcode)
	if pc == "" {
		return StreamResult{}, &APIError{Message: "缺少 pickcode"}
	}
	if !c.hasCookie() {
		return StreamResult{}, &APIError{Message: "未配置 115 Cookie", Auth: true}
	}
	targetPlayer := strings.ToLower(strings.TrimSpace(player))
	if targetPlayer == "" {
		targetPlayer = "iina"
	}
	ua := PlayerUserAgent(targetPlayer)
	cacheKey := pc + "|" + ua

	sr := c.ensureSearchRuntime()
	sr.mu.Lock()
	if cached, ok := sr.streamCache[cacheKey]; ok && c.now().Sub(cached.fetchedAt) < defaultStreamCacheTTL {
		out := cached.res
		out.Cached = true
		sr.mu.Unlock()
		return out, nil
	}
	sr.mu.Unlock()

	baseURL, _, _ := c.getEndpointsAndCookie()
	endpoint := fmt.Sprintf("%s/api/video/m3u8/%s.m3u8", baseURL, url.PathEscape(pc))
	status, data, err := c.doRequest(ctx, http.MethodGet, endpoint, "", "", true, map[string]string{
		"Accept":     "*/*",
		"Referer":    "https://115vod.com/",
		"User-Agent": ua,
	})
	if err != nil {
		return StreamResult{}, err
	}
	if status == http.StatusTooManyRequests || status == http.StatusServiceUnavailable || status == http.StatusMethodNotAllowed {
		c.triggerCooldown(20 * time.Second)
		return StreamResult{}, &APIError{Message: "115 获取视频流被限流", Status: status, Retryable: true, Cooldown: 20 * time.Second}
	}

	txt := strings.TrimSpace(string(data))
	if !strings.Contains(txt, "#EXTM3U") {
		errMsg := "115 未返回视频流（请确认 Cookie 有效且视频已完成云端转码）"
		var errBody struct {
			Error string `json:"error"`
			Msg   string `json:"msg"`
		}
		if json.Unmarshal(data, &errBody) == nil {
			if m := firstNonEmpty(errBody.Error, errBody.Msg); m != "" {
				errMsg = m
			}
		}
		return StreamResult{}, &APIError{Message: errMsg, Status: status}
	}

	bestURL := pickBestM3U8URL(txt)
	if bestURL == "" {
		return StreamResult{}, &APIError{Message: "未能从 M3U8 清单提取有效串流地址"}
	}

	res := StreamResult{
		URL:       bestURL,
		UserAgent: ua,
		Player:    targetPlayer,
		PickCode:  pc,
		Cached:    false,
	}

	sr.mu.Lock()
	if len(sr.streamCache) >= 200 {
		var oldestKey string
		var oldestTime time.Time
		for k, v := range sr.streamCache {
			if oldestKey == "" || v.fetchedAt.Before(oldestTime) {
				oldestKey = k
				oldestTime = v.fetchedAt
			}
		}
		if oldestKey != "" {
			delete(sr.streamCache, oldestKey)
		}
	}
	sr.streamCache[cacheKey] = streamCacheItem{res: res, fetchedAt: c.now()}
	sr.mu.Unlock()

	return res, nil
}

func pickBestM3U8URL(m3u8 string) string {
	rawLines := strings.Split(strings.ReplaceAll(m3u8, "\r\n", "\n"), "\n")
	lines := make([]string, 0, len(rawLines))
	for _, l := range rawLines {
		l = strings.TrimSpace(l)
		if l != "" {
			lines = append(lines, l)
		}
	}
	bestURL := ""
	bestBW := int64(-1)
	for i := 0; i < len(lines); i++ {
		if strings.HasPrefix(lines[i], "#EXT-X-STREAM-INF") {
			bw := int64(0)
			if m := reBandwidth.FindStringSubmatch(lines[i]); len(m) == 2 {
				if parsed, err := strconv.ParseInt(m[1], 10, 64); err == nil {
					bw = parsed
				}
			}
			if i+1 < len(lines) {
				next := lines[i+1]
				if (strings.HasPrefix(next, "http://") || strings.HasPrefix(next, "https://")) && bw >= bestBW {
					bestBW = bw
					bestURL = next
				}
			}
		} else if bestURL == "" && (strings.HasPrefix(lines[i], "http://") || strings.HasPrefix(lines[i], "https://")) {
			bestURL = lines[i]
		}
	}
	return bestURL
}

// Manager pass-through helpers so callers share the same rate-limited client & cookie.
func (m *Manager) CheckCookie(ctx context.Context) (CookieCheckResult, error) {
	return m.client.CheckCookie(ctx)
}

func (m *Manager) FindVideosByCode(ctx context.Context, code string, force bool) ([]FileItem, error) {
	items, err := m.client.FindVideosByCode(ctx, code, force)
	if err == nil && len(items) > 0 && m.index != nil {
		m.index.UpsertItems(items, code)
	}
	return items, err
}

func (m *Manager) ResolveStreamURL(ctx context.Context, pickcode, player string) (StreamResult, error) {
	return m.client.ResolveStreamURL(ctx, pickcode, player)
}
