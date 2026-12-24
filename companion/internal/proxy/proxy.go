package proxy

import (
	"context"
	"encoding/base64"
	"encoding/json"
	"errors"
	"io"
	"net/http"
	"strings"
	"time"

	"javdb-companion/internal/config"
)

const (
	maxRequestBytes  = 2 << 20  // 2MB request envelope limit
	maxResponseBytes = 15 << 20 // 15MB upstream body limit
	defaultTimeout   = 20 * time.Second
	minTimeout       = 1 * time.Second
	maxTimeout       = 60 * time.Second
	maxRedirects     = 10
)

var allowedMethods = map[string]bool{
	http.MethodGet:     true,
	http.MethodHead:    true,
	http.MethodPost:    true,
	http.MethodPut:     true,
	http.MethodPatch:   true,
	http.MethodDelete:  true,
	http.MethodOptions: true,
}

var skipRequestHeaders = map[string]bool{
	"host":              true,
	"connection":        true,
	"content-length":    true,
	"transfer-encoding": true,
	"keep-alive":        true,
	"upgrade":           true,
	"accept-encoding":   true,
}

// FetchReq represents the JSON request payload accepted by HandleFetch.
type FetchReq struct {
	URL       string            `json:"url"`
	Method    string            `json:"method"`
	Headers   map[string]string `json:"headers"`
	Body      string            `json:"body"`
	TimeoutMs int               `json:"timeoutMs"`
	Binary    bool              `json:"binary"`
}

// FetchResp represents the JSON response payload returned by HandleFetch.
type FetchResp struct {
	OK          bool              `json:"ok"`
	Status      int               `json:"status,omitempty"`
	FinalURL    string            `json:"finalUrl,omitempty"`
	ContentType string            `json:"contentType,omitempty"`
	Headers     map[string]string `json:"headers,omitempty"`
	BodyText    string            `json:"bodyText,omitempty"`
	BodyBase64  string            `json:"bodyBase64,omitempty"`
	Error       string            `json:"error,omitempty"`
}

// HandleFetch returns an http.HandlerFunc that proxies safe outbound HTTP requests
// with automatic anti-hotlink Referer and desktop User-Agent headers.
func HandleFetch(client *http.Client) http.HandlerFunc {
	if client == nil {
		client = config.NewHTTPClient("", defaultTimeout)
	}

	// Copy client so we can attach an SSRF-safe CheckRedirect without mutating the shared client.
	safeClient := *client
	safeClient.CheckRedirect = func(req *http.Request, via []*http.Request) error {
		if len(via) >= maxRedirects {
			return errors.New("stopped after 10 redirects")
		}
		if err := config.IsSafeUpstreamURL(req.URL.String()); err != nil {
			return err
		}
		return nil
	}

	return func(w http.ResponseWriter, r *http.Request) {
		if r.Method != http.MethodPost {
			writeJSON(w, http.StatusMethodNotAllowed, FetchResp{OK: false, Error: "method not allowed"})
			return
		}

		defer r.Body.Close()
		var req FetchReq
		dec := json.NewDecoder(io.LimitReader(r.Body, maxRequestBytes))
		if err := dec.Decode(&req); err != nil {
			writeJSON(w, http.StatusBadRequest, FetchResp{OK: false, Error: "invalid json body"})
			return
		}

		if err := config.IsSafeUpstreamURL(req.URL); err != nil {
			writeJSON(w, http.StatusBadRequest, FetchResp{OK: false, Error: err.Error()})
			return
		}

		method := strings.ToUpper(strings.TrimSpace(req.Method))
		if method == "" {
			method = http.MethodGet
		}
		if !allowedMethods[method] {
			writeJSON(w, http.StatusBadRequest, FetchResp{OK: false, Error: "unsupported http method"})
			return
		}

		timeout := defaultTimeout
		if req.TimeoutMs > 0 {
			timeout = time.Duration(req.TimeoutMs) * time.Millisecond
			if timeout < minTimeout {
				timeout = minTimeout
			}
			if timeout > maxTimeout {
				timeout = maxTimeout
			}
		}

		ctx, cancel := context.WithTimeout(r.Context(), timeout)
		defer cancel()

		var bodyReader io.Reader
		if req.Body != "" && method != http.MethodGet && method != http.MethodHead {
			bodyReader = strings.NewReader(req.Body)
		}

		upReq, err := http.NewRequestWithContext(ctx, method, req.URL, bodyReader)
		if err != nil {
			writeJSON(w, http.StatusBadRequest, FetchResp{OK: false, Error: err.Error()})
			return
		}

		hasReferer := false
		hasUA := false
		for k, v := range req.Headers {
			lk := strings.ToLower(strings.TrimSpace(k))
			if lk == "" || skipRequestHeaders[lk] {
				continue
			}
			if lk == "referer" {
				hasReferer = true
			}
			if lk == "user-agent" {
				hasUA = true
			}
			upReq.Header.Set(k, v)
		}
		if !hasReferer {
			if ref := config.DefaultRefererForURL(req.URL); ref != "" {
				upReq.Header.Set("Referer", ref)
			}
		}
		if !hasUA {
			upReq.Header.Set("User-Agent", config.DefaultUserAgent)
		}

		resp, err := safeClient.Do(upReq)
		if err != nil {
			writeJSON(w, http.StatusBadGateway, FetchResp{OK: false, Error: err.Error()})
			return
		}
		defer resp.Body.Close()

		rawBody, err := io.ReadAll(io.LimitReader(resp.Body, maxResponseBytes+1))
		if err != nil {
			writeJSON(w, http.StatusBadGateway, FetchResp{OK: false, Error: "read upstream body failed: " + err.Error()})
			return
		}
		if len(rawBody) > maxResponseBytes {
			writeJSON(w, http.StatusBadGateway, FetchResp{OK: false, Error: "upstream response exceeds 15MB limit"})
			return
		}

		flatHeaders := make(map[string]string, len(resp.Header))
		for k, vals := range resp.Header {
			lk := strings.ToLower(k)
			if len(vals) > 0 {
				flatHeaders[lk] = strings.Join(vals, ", ")
			}
		}

		out := FetchResp{
			OK:          resp.StatusCode >= 200 && resp.StatusCode < 400,
			Status:      resp.StatusCode,
			FinalURL:    resp.Request.URL.String(),
			ContentType: resp.Header.Get("Content-Type"),
			Headers:     flatHeaders,
		}
		if req.Binary {
			out.BodyBase64 = base64.StdEncoding.EncodeToString(rawBody)
		} else {
			out.BodyText = string(rawBody)
		}
		writeJSON(w, http.StatusOK, out)
	}
}

func writeJSON(w http.ResponseWriter, status int, v any) {
	w.Header().Set("Content-Type", "application/json; charset=utf-8")
	w.WriteHeader(status)
	_ = json.NewEncoder(w).Encode(v)
}
