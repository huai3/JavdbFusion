package pan115

import (
	"context"
	"encoding/json"
	"net/http"
	"net/http/httptest"
	"testing"
)

func TestExtractCodeFromFilename(t *testing.T) {
	cases := map[string]string{
		"www.98T.la@WAAA-395メガネ地味巨乳社員.mp4": "WAAA-395",
		"FC2-PPV-4567890_uncensored.mp4":     "FC2-4567890",
		"259LUXU-1234.mkv":                   "259LUXU-1234",
		"1pondo_012325_001.mp4":              "012325_001",
		"ssis00123.mp4":                      "SSIS-123",
	}
	for in, want := range cases {
		if got := ExtractCodeFromFilename(in); got != want {
			t.Errorf("ExtractCodeFromFilename(%q) = %q, want %q", in, got, want)
		}
	}
}

func TestLocalIndexSyncAndBatchLookup(t *testing.T) {
	srv := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		cid := r.URL.Query().Get("cid")
		switch cid {
		case "0":
			_ = json.NewEncoder(w).Encode(map[string]any{
				"state": true,
				"count": 2,
				"data": []map[string]any{
					{"cid": "10", "pid": "0", "n": "云下载"},
					{"fid": "1001", "cid": "0", "n": "WAAA-395.mp4", "s": 6980817828, "pc": "pc_waaa", "iv": 1},
				},
			})
		case "10":
			_ = json.NewEncoder(w).Encode(map[string]any{
				"state": true,
				"count": 2,
				"data": []map[string]any{
					{"fid": "1002", "cid": "10", "n": "SSIS-888_sample.mp4", "s": 5 * 1024 * 1024, "pc": "pc_sample", "iv": 1},
					{"fid": "1003", "cid": "10", "n": "SSIS-888.mkv", "s": 8123456789, "pc": "pc_ssis", "iv": 1},
				},
			})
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

	if err := mgr.runIndexSync(context.Background(), "0"); err != nil {
		t.Fatalf("runIndexSync failed: %v", err)
	}
	st := mgr.IndexStats()
	if st.TotalVideos != 2 || st.UniqueCodes != 2 {
		t.Fatalf("unexpected stats: %+v", st)
	}

	hits, ready, total := mgr.LookupIndexBatch([]string{"WAAA-395", "ssis00888", "NONE-001"})
	if !ready || total != 2 {
		t.Fatalf("expected ready=true total=2, got ready=%v total=%d", ready, total)
	}
	if len(hits["WAAA-395"]) != 1 || hits["WAAA-395"][0].PickCode != "pc_waaa" {
		t.Fatalf("expected WAAA-395 hit, got %+v", hits["WAAA-395"])
	}
	if len(hits["SSIS-888"]) != 1 || hits["SSIS-888"][0].PickCode != "pc_ssis" {
		t.Fatalf("expected SSIS-888 hit, got %+v", hits["SSIS-888"])
	}
	if _, exists := hits["NONE-001"]; exists {
		t.Fatalf("did not expect NONE-001 hit")
	}
}
