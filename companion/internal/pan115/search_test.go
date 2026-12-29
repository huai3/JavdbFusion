package pan115

import (
	"context"
	"encoding/json"
	"net/http"
	"net/http/httptest"
	"strings"
	"sync/atomic"
	"testing"
)

func TestNormalizeAndMatchCode(t *testing.T) {
	if got := NormalizeCode("waaa00395"); got != "WAAA-395" {
		t.Fatalf("NormalizeCode(waaa00395) = %q, want WAAA-395", got)
	}
	if got := NormalizeCode("fc2-ppv-1234567"); got != "FC2-1234567" {
		t.Fatalf("NormalizeCode(fc2-ppv-1234567) = %q, want FC2-1234567", got)
	}
	if !MatchesMovieCode("www.98T.la@WAAA-395_restored.mp4", "WAAA-395") {
		t.Fatalf("expected WAAA-395 match")
	}
	if !MatchesMovieCode("FC2-PPV-1234567.mp4", "FC2-1234567") {
		t.Fatalf("expected FC2-PPV-1234567 match")
	}
	if MatchesMovieCode("SSIS-011.mp4", "SSIS-01") {
		t.Fatalf("SSIS-01 must not falsely match SSIS-011.mp4")
	}
}

func TestFindVideosAndResolveStream(t *testing.T) {
	var searchCalls atomic.Int32
	var gotStreamUA atomic.Value

	srv := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		switch {
		case strings.HasPrefix(r.URL.Path, "/files/search"):
			searchCalls.Add(1)
			_ = json.NewEncoder(w).Encode(map[string]any{
				"state": true,
				"count": 3,
				"data": []map[string]any{
					{"fid": "101", "cid": "99", "n": "WAAA-395_sample.mp4", "s": 10 * 1024 * 1024, "pc": "pc_sample", "iv": 1},
					{"fid": "102", "cid": "99", "n": "www.98T.la@WAAA-395.mp4", "s": 6980817828, "pc": "pc_main", "iv": 1},
					{"cid": "200", "pid": "0", "n": "WAAA-395"},
				},
			})
		case r.URL.Path == "/files":
			_ = json.NewEncoder(w).Encode(map[string]any{
				"state": true,
				"count": 1,
				"data": []map[string]any{
					{"fid": "103", "cid": "200", "n": "WAAA-395-4K.mkv", "s": 9000000000, "pc": "pc_4k", "iv": 1},
				},
			})
		case strings.HasPrefix(r.URL.Path, "/api/video/m3u8/"):
			gotStreamUA.Store(r.Header.Get("User-Agent"))
			w.Header().Set("Content-Type", "application/vnd.apple.mpegurl")
			_, _ = w.Write([]byte("#EXTM3U\n" +
				"#EXT-X-STREAM-INF:BANDWIDTH=1500000\nhttps://cpats01.115.com/low.m3u8\n" +
				"#EXT-X-STREAM-INF:BANDWIDTH=8500000\nhttps://cpats01.115.com/orig.m3u8\n"))
		case r.URL.Query().Get("ct") == "offline" && r.URL.Query().Get("ac") == "space":
			_ = json.NewEncoder(w).Encode(map[string]any{"state": true, "sign": "abcdef1234567890", "time": 1798298620})
		case r.URL.Query().Get("ct") == "ajax" && r.URL.Query().Get("ac") == "nav":
			_ = json.NewEncoder(w).Encode(map[string]any{"state": true, "data": map[string]any{"vip": 1}})
		default:
			http.NotFound(w, r)
		}
	}))
	defer srv.Close()

	c := NewClient(srv.Client(), "UID=1; CID=2; SEID=3")
	c.setBaseURLs(srv.URL, srv.URL)
	c.limiter.setInterval(0)

	items, err := c.FindVideosByCode(context.Background(), "WAAA-395", false)
	if err != nil {
		t.Fatalf("FindVideosByCode failed: %v", err)
	}
	if len(items) != 2 {
		t.Fatalf("got %d items, want 2 (sample filtered, dir drilled)", len(items))
	}
	if items[0].PickCode != "pc_4k" || items[1].PickCode != "pc_main" {
		t.Fatalf("unexpected sort order: %+v", items)
	}

	// Second call should hit in-memory cache.
	if _, err := c.FindVideosByCode(context.Background(), "WAAA-395", false); err != nil {
		t.Fatalf("cached FindVideosByCode failed: %v", err)
	}
	if searchCalls.Load() != 1 {
		t.Fatalf("expected 1 search call due to cache, got %d", searchCalls.Load())
	}

	stream, err := c.ResolveStreamURL(context.Background(), "pc_4k", "iina")
	if err != nil {
		t.Fatalf("ResolveStreamURL failed: %v", err)
	}
	if stream.URL != "https://cpats01.115.com/orig.m3u8" {
		t.Fatalf("got stream URL %q, want orig.m3u8", stream.URL)
	}
	if ua, _ := gotStreamUA.Load().(string); ua != "libmpv" {
		t.Fatalf("expected User-Agent libmpv, got %q", ua)
	}

	chk, err := c.CheckCookie(context.Background())
	if err != nil {
		t.Fatalf("CheckCookie failed: %v", err)
	}
	if !chk.Valid || !chk.SignOK || !chk.NavOK || !chk.VIP {
		t.Fatalf("unexpected cookie check: %+v", chk)
	}
}
