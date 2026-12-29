package pan115

import (
	"context"
	"encoding/json"
	"net/http"
	"net/http/httptest"
	"strings"
	"sync/atomic"
	"testing"
	"time"
)

func TestExtractCodeFromFilename(t *testing.T) {
	cases := map[string]string{
		"www.98T.la@WAAA-395メガネ地味巨乳社員.mp4": "WAAA-395",
		"hhd800.com@300MIUM-1024.mp4":      "300MIUM-1024",
		"FC2-PPV-4567890_uncensored.mp4":   "FC2-4567890",
		"259LUXU-1234.mkv":                 "259LUXU-1234",
		"1pondo_012325_001.mp4":            "012325_001",
		"heyzo_3210.mp4":                   "HEYZO-3210",
		"T28-555.mp4":                      "T28-555",
		"ssis00123.mp4":                    "SSIS-123",
		"FHD-1080P.mp4":                    "",
		"YUJ-011.mp4":                      "YUJ-011",
		"1.mp4":                            "",
	}
	for in, want := range cases {
		if got := ExtractCodeFromFilename(in); got != want {
			t.Errorf("ExtractCodeFromFilename(%q) = %q, want %q", in, got, want)
		}
	}
}

func TestExtractCodeFromLink(t *testing.T) {
	cases := map[string]string{
		"ed2k://|file|YUJ-011.mp4|7381222682|0123456789ABCDEF0123456789ABCDEF|/":            "YUJ-011",
		"ed2k://|file|hhd800.com%40SNOS-112-LTX.mp4|1000|0123456789ABCDEF0123456789ABCDEF|/": "SNOS-112",
		"magnet:?xt=urn:btih:0123456789abcdef0123456789abcdef01234567&dn=SAME-710+1080p":     "SAME-710",
		"magnet:?xt=urn:btih:0123456789abcdef0123456789abcdef01234567":                       "",
	}
	for in, want := range cases {
		if got := ExtractCodeFromLink(in); got != want {
			t.Errorf("ExtractCodeFromLink(%q) = %q, want %q", in, got, want)
		}
	}
}

func TestType4FullAndIncrementalSyncWithParentHint(t *testing.T) {
	var mode atomic.Int32
	srv := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		q := r.URL.Query()
		if q.Get("type") == "4" && q.Get("show_dir") == "0" {
			if mode.Load() == 0 {
				_ = json.NewEncoder(w).Encode(map[string]any{
					"state": true,
					"count": 3,
					"data": []map[string]any{
						{"fid": "1001", "cid": "10", "n": "YUJ-011.mp4", "s": 7381222682, "pc": "pc_yuj", "iv": 1, "tp": 1700000100},
						{"fid": "1002", "cid": "20", "n": "1.mp4", "s": 5000000000, "pc": "pc_hint", "iv": 1, "tp": 1700000200},
						{"fid": "1003", "cid": "10", "n": "SSIS-888_sample.mp4", "s": 5 * 1024 * 1024, "pc": "pc_sample", "iv": 1},
					},
				})
				return
			}
			// Incremental scan sees a brand-new SNOS-112.
			_ = json.NewEncoder(w).Encode(map[string]any{
				"state": true,
				"count": 1,
				"data": []map[string]any{
					{"fid": "1004", "cid": "10", "n": "SNOS-112.mp4", "s": 8000000000, "pc": "pc_snos", "iv": 1, "tp": 1700000900},
				},
			})
			return
		}
		// Parent folder lookup for cid=20 -> ABF-332
		if q.Get("cid") == "20" && q.Get("limit") == "1" {
			_ = json.NewEncoder(w).Encode(map[string]any{
				"state": true,
				"count": 1,
				"path": []map[string]any{
					{"cid": "0", "name": "根目录"},
					{"cid": "20", "name": "ABF-332"},
				},
				"data": []any{},
			})
			return
		}
		_ = json.NewEncoder(w).Encode(map[string]any{"state": true, "count": 0, "data": []any{}})
	}))
	defer srv.Close()

	mgr, err := NewManager(t.TempDir(), srv.Client(), "UID=1; CID=2; SEID=3", false, nil)
	if err != nil {
		t.Fatalf("NewManager failed: %v", err)
	}
	mgr.client.setBaseURLs(srv.URL, srv.URL)
	mgr.client.limiter.setInterval(0)
	mgr.client.listThrottle = 0

	if err := mgr.runIndexSync(context.Background(), "0"); err != nil {
		t.Fatalf("runIndexSync failed: %v", err)
	}
	st1 := mgr.IndexStats()
	if st1.SyncMode != "type4" || st1.TotalVideos != 2 || st1.UniqueCodes != 2 || st1.IndexVersion == 0 {
		t.Fatalf("unexpected full sync stats: %+v", st1)
	}
	hits, ready, total, ver1, _ := mgr.LookupIndexBatchV2([]string{"YUJ-011", "ABF-332"})
	if !ready || total != 2 || len(hits["YUJ-011"]) != 1 || len(hits["ABF-332"]) != 1 {
		t.Fatalf("unexpected lookup hits: ready=%v total=%d hits=%+v", ready, total, hits)
	}

	// Incremental sync adds SNOS-112 and bumps indexVersion.
	mode.Store(1)
	if err := mgr.runIncrementalIndexSync(context.Background(), "0"); err != nil {
		t.Fatalf("runIncrementalIndexSync failed: %v", err)
	}
	hits2, _, total2, ver2, _ := mgr.LookupIndexBatchV2([]string{"SNOS-112", "YUJ-011"})
	if total2 != 3 || ver2 <= ver1 || len(hits2["SNOS-112"]) != 1 || len(hits2["YUJ-011"]) != 1 {
		t.Fatalf("unexpected incremental state: total=%d ver1=%d ver2=%d hits=%+v", total2, ver1, ver2, hits2)
	}
}

func TestListDirShortPageAndAPSFallback(t *testing.T) {
	var apsCalled atomic.Bool
	srv := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		if strings.Contains(r.URL.Path, "/natsort/files.php") {
			apsCalled.Store(true)
			off := r.URL.Query().Get("offset")
			if off == "0" {
				// Return fewer than limit (200) while count=2 to ensure no premature truncation.
				_ = json.NewEncoder(w).Encode(map[string]any{
					"state": true,
					"count": 2,
					"data": []map[string]any{
						{"fid": "1", "cid": "99", "n": "AAA-001.mp4", "s": 1000, "pc": "p1", "iv": 1},
					},
				})
				return
			}
			_ = json.NewEncoder(w).Encode(map[string]any{
				"state": true,
				"count": 2,
				"data": []map[string]any{
					{"fid": "2", "cid": "99", "n": "AAA-002.mp4", "s": 1000, "pc": "p2", "iv": 1},
				},
			})
			return
		}
		// Trigger 20130827 sort-limit error on webapi endpoint.
		_ = json.NewEncoder(w).Encode(map[string]any{
			"state": false,
			"errNo": 20130827,
			"error": "排序限制",
		})
	}))
	defer srv.Close()

	c := NewClient(srv.Client(), "UID=1; CID=2; SEID=3")
	c.setBaseURLs(srv.URL, srv.URL)
	c.setAPSBaseURL(srv.URL)
	c.limiter.setInterval(0)
	c.listThrottle = 0
	c.retryBaseDelay = time.Millisecond

	items, err := c.ListDir(context.Background(), "99")
	if err != nil {
		t.Fatalf("ListDir failed: %v", err)
	}
	if !apsCalled.Load() {
		t.Fatalf("expected aps.115.com natsort fallback on errNo=20130827")
	}
	if len(items) != 2 {
		t.Fatalf("expected 2 items across short-page pagination, got %d", len(items))
	}
}

func TestBFSFallbackPreservesSkippedDirEntries(t *testing.T) {
	srv := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		q := r.URL.Query()
		if q.Get("type") == "4" {
			_ = json.NewEncoder(w).Encode(map[string]any{"state": false, "errNo": 99999, "error": "unsupported"})
			return
		}
		cid := q.Get("cid")
		switch cid {
		case "0":
			_ = json.NewEncoder(w).Encode(map[string]any{
				"state": true,
				"count": 2,
				"data": []map[string]any{
					{"cid": "10", "pid": "0", "n": "ok"},
					{"cid": "20", "pid": "0", "n": "flaky"},
				},
			})
		case "10":
			_ = json.NewEncoder(w).Encode(map[string]any{
				"state": true,
				"count": 1,
				"data": []map[string]any{
					{"fid": "1", "cid": "10", "n": "KEEP-001.mp4", "s": 900000000, "pc": "pc1", "iv": 1},
				},
			})
		case "20":
			_ = json.NewEncoder(w).Encode(map[string]any{"state": false, "errNo": 50000, "error": "boom"})
		default:
			_ = json.NewEncoder(w).Encode(map[string]any{"state": true, "count": 0, "data": []any{}})
		}
	}))
	defer srv.Close()

	mgr, err := NewManager(t.TempDir(), srv.Client(), "UID=1; CID=2; SEID=3", false, nil)
	if err != nil {
		t.Fatalf("NewManager failed: %v", err)
	}
	mgr.client.setBaseURLs(srv.URL, srv.URL)
	mgr.client.limiter.setInterval(0)
	mgr.client.listThrottle = 0
	mgr.client.retryBaseDelay = time.Millisecond

	// Seed an existing entry inside cid=20.
	mgr.index.UpsertItems([]FileItem{
		{FID: "2", CID: "20", Name: "OLD-002.mp4", Size: 800000000, PickCode: "pc2", IsFile: true, IsVideo: true},
	}, "")

	if err := mgr.runIndexSync(context.Background(), "0"); err != nil {
		t.Fatalf("runIndexSync failed: %v", err)
	}
	st := mgr.IndexStats()
	if st.SyncMode != "bfs" || st.SkippedDirs != 1 || st.TotalVideos != 2 {
		t.Fatalf("expected bfs to preserve skipped dir entry: %+v", st)
	}
}

func TestMultiStageRefreshPicksUpDelayedVideo(t *testing.T) {
	var dirCalls atomic.Int32
	srv := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		q := r.URL.Query()
		if q.Get("cid") == "555" {
			if dirCalls.Add(1) < 2 {
				_ = json.NewEncoder(w).Encode(map[string]any{"state": true, "count": 0, "data": []any{}})
				return
			}
			_ = json.NewEncoder(w).Encode(map[string]any{
				"state": true,
				"count": 1,
				"data": []map[string]any{
					{"fid": "900", "cid": "555", "n": "SAME-710.mp4", "s": 6000000000, "pc": "pc_same", "iv": 1},
				},
			})
			return
		}
		_ = json.NewEncoder(w).Encode(map[string]any{"state": true, "count": 0, "data": []any{}})
	}))
	defer srv.Close()

	mgr, err := NewManager(t.TempDir(), srv.Client(), "UID=1; CID=2; SEID=3", false, nil)
	if err != nil {
		t.Fatalf("NewManager failed: %v", err)
	}
	mgr.client.setBaseURLs(srv.URL, srv.URL)
	mgr.client.limiter.setInterval(0)
	mgr.refreshDelays = []time.Duration{5 * time.Millisecond, 15 * time.Millisecond, 30 * time.Millisecond}

	mgr.scheduleIndexRefresh("SAME-710", "555")
	waitForCondition(t, 2*time.Second, func() bool {
		hits, _, _ := mgr.LookupIndexBatch([]string{"SAME-710"})
		return len(hits["SAME-710"]) == 1
	}, "delayed SAME-710 indexed by multi-stage refresh")
	mgr.wg.Wait()
}
