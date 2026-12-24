package pan115

import (
	"context"
	"encoding/base32"
	"encoding/hex"
	"encoding/json"
	"net/http"
	"net/http/httptest"
	"os"
	"path/filepath"
	"strings"
	"sync"
	"sync/atomic"
	"testing"
	"time"
)

func waitForCondition(t *testing.T, timeout time.Duration, cond func() bool, desc string) {
	t.Helper()
	deadline := time.Now().Add(timeout)
	for time.Now().Before(deadline) {
		if cond() {
			return
		}
		time.Sleep(10 * time.Millisecond)
	}
	t.Fatalf("timed out waiting for: %s", desc)
}

func newTestManager(t *testing.T, baseURL, webAPIURL, dataDir, cookie string) *Manager {
	t.Helper()
	m, err := NewManager(dataDir, &http.Client{Timeout: 5 * time.Second}, cookie, false, nil)
	if err != nil {
		t.Fatalf("NewManager failed: %v", err)
	}
	m.disableNotify = true
	m.client.setBaseURLs(baseURL, webAPIURL)
	m.client.limiter.setInterval(0)
	m.client.listThrottle = 0
	m.client.batchThrottle = 0
	m.client.renameThrottle = 0
	m.submitRetryBase = 20 * time.Millisecond
	m.pollDelays = []time.Duration{20 * time.Millisecond, 20 * time.Millisecond, 20 * time.Millisecond}
	return m
}

func TestSignCacheAndExpiredRetry(t *testing.T) {
	var signCalls atomic.Int32
	var addCalls atomic.Int32

	srv := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		w.Header().Set("Content-Type", "application/json")
		switch {
		case r.URL.Query().Get("ac") == "space":
			n := signCalls.Add(1)
			_ = json.NewEncoder(w).Encode(map[string]any{
				"state": true,
				"sign":  "sig-" + string(rune('0'+n)),
				"time":  1700000000 + n,
				"uid":   12345,
			})
		case r.URL.Query().Get("ac") == "add_task_url":
			call := addCalls.Add(1)
			_ = r.ParseForm()
			sig := r.FormValue("sign")
			// Simulate expired signature on the 2nd submission (which used cached sig-1).
			if call == 2 && sig == "sig-1" {
				_ = json.NewEncoder(w).Encode(map[string]any{
					"state":     false,
					"error_msg": "签名超时，请重新获取 sign",
				})
				return
			}
			_ = json.NewEncoder(w).Encode(map[string]any{"state": true})
		default:
			http.NotFound(w, r)
		}
	}))
	defer srv.Close()

	c := NewClient(srv.Client(), "SECRET_COOKIE_SHOULD_NEVER_LEAK=1")
	c.setBaseURLs(srv.URL, srv.URL)
	c.limiter.setInterval(0)

	// 1st push fetches fresh sign.
	res1, err := c.AddTaskURL(context.Background(), "magnet:?xt=urn:btih:1111111111111111111111111111111111111111", "")
	if err != nil {
		t.Fatalf("first AddTaskURL failed: %v", err)
	}
	if res1.Timing.SignCached {
		t.Fatalf("expected first push SignCached=false")
	}
	if signCalls.Load() != 1 {
		t.Fatalf("expected 1 sign call, got %d", signCalls.Load())
	}

	// 2nd push hits cache, receives expired error, clears cache, refetches once, succeeds.
	res2, err := c.AddTaskURL(context.Background(), "magnet:?xt=urn:btih:2222222222222222222222222222222222222222", "")
	if err != nil {
		t.Fatalf("second AddTaskURL failed: %v", err)
	}
	if res2.Timing.SignCached {
		t.Fatalf("expected retried push SignCached=false")
	}
	if signCalls.Load() != 2 || addCalls.Load() != 3 {
		t.Fatalf("unexpected counts: signCalls=%d addCalls=%d", signCalls.Load(), addCalls.Load())
	}

	// 3rd push reuses refreshed cached sig-2.
	res3, err := c.AddTaskURL(context.Background(), "magnet:?xt=urn:btih:3333333333333333333333333333333333333333", "")
	if err != nil {
		t.Fatalf("third AddTaskURL failed: %v", err)
	}
	if !res3.Timing.SignCached {
		t.Fatalf("expected third push SignCached=true")
	}
	if signCalls.Load() != 2 {
		t.Fatalf("expected sign cache reuse (still 2 calls), got %d", signCalls.Load())
	}
}

func TestSignSingleflightConcurrent(t *testing.T) {
	var signCalls atomic.Int32
	srv := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		signCalls.Add(1)
		time.Sleep(40 * time.Millisecond)
		_ = json.NewEncoder(w).Encode(map[string]any{
			"state": true,
			"sign":  "shared-sig",
			"time":  1700000099,
			"uid":   42,
		})
	}))
	defer srv.Close()

	c := NewClient(srv.Client(), "")
	c.setBaseURLs(srv.URL, srv.URL)
	c.limiter.setInterval(0)

	var wg sync.WaitGroup
	for i := 0; i < 8; i++ {
		wg.Add(1)
		go func() {
			defer wg.Done()
			si, err := c.GetSign(context.Background(), false)
			if err != nil || si.Sign != "shared-sig" {
				t.Errorf("GetSign unexpected: si=%+v err=%v", si, err)
			}
		}()
	}
	wg.Wait()
	if signCalls.Load() != 1 {
		t.Fatalf("expected singleflight to collapse 8 calls into 1, got %d", signCalls.Load())
	}
}

func TestRateLimitCooldownRetryAndReenqueue(t *testing.T) {
	var addAttempts atomic.Int32
	secretCookie := "CID=TOP_SECRET_COOKIE_VALUE_999"

	srv := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		w.Header().Set("Content-Type", "application/json")
		switch r.URL.Query().Get("ac") {
		case "space":
			_ = json.NewEncoder(w).Encode(map[string]any{"state": true, "sign": "s", "time": 123, "uid": 1})
		case "add_task_url":
			n := addAttempts.Add(1)
			if n <= 3 {
				// Return 429 on first job's 3 attempts so it fails and triggers cooldown.
				w.WriteHeader(http.StatusTooManyRequests)
				_, _ = w.Write([]byte("rate limited"))
				return
			}
			_ = json.NewEncoder(w).Encode(map[string]any{"state": true})
		}
	}))
	defer srv.Close()

	m := newTestManager(t, srv.URL, srv.URL, t.TempDir(), secretCookie)
	// Keep cooldown fast in test by shortening it via a direct post-429 reset helper?
	// Instead, verify real cooldown is set, then clear cooldown to let retry run quickly.
	link := "magnet:?xt=urn:btih:aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa"

	job, dup, err := m.Enqueue(EnqueueReq{Link: link, Code: "TEST-001"})
	if err != nil || dup {
		t.Fatalf("Enqueue failed: dup=%v err=%v", dup, err)
	}

	// Drive attempt 1 -> should trigger 429 cooldown and requeue.
	picked, _ := m.nextQueuedJob()
	m.processSubmit(context.Background(), picked)
	if m.Stats().CooldownUntil == 0 {
		t.Fatalf("expected CooldownUntil > 0 after HTTP 429")
	}
	afterFirst := m.ListJobs(10)[0]
	if afterFirst.Status != StatusQueued || afterFirst.Attempts != 1 {
		t.Fatalf("expected queued after retryable 429, got status=%s attempts=%d", afterFirst.Status, afterFirst.Attempts)
	}
	if strings.Contains(afterFirst.Message, secretCookie) {
		t.Fatalf("security violation: cookie leaked into job message")
	}

	// Fast-forward cooldown and backoff to complete remaining 2 failing attempts.
	m.client.cooldownUntil.Store(0)
	for i := 0; i < 2; i++ {
		m.mu.Lock()
		rt := m.runtime[job.ID]
		rt.nextAttemptAt = time.Time{}
		m.runtime[job.ID] = rt
		m.mu.Unlock()
		picked, _ = m.nextQueuedJob()
		m.processSubmit(context.Background(), picked)
		m.client.cooldownUntil.Store(0)
	}

	failedJob := m.ListJobs(10)[0]
	if failedJob.Status != StatusFailed {
		t.Fatalf("expected failed after 3 attempts, got %s (%s)", failedJob.Status, failedJob.Message)
	}

	// Failed job must NOT block re-enqueue of the same hash.
	reenq, dup, err := m.Enqueue(EnqueueReq{Link: link, Code: "TEST-001"})
	if err != nil || dup {
		t.Fatalf("expected failed job to allow re-enqueue, got dup=%v err=%v", dup, err)
	}
	if reenq.ID == job.ID {
		t.Fatalf("expected new job ID on re-enqueue")
	}

	// RetryJob on original failed job must also succeed and transition to done.
	m.Start()
	defer m.Stop()
	if _, err := m.RetryJob(job.ID); err != nil {
		t.Fatalf("RetryJob failed: %v", err)
	}
	waitForCondition(t, 2*time.Second, func() bool {
		st := m.Stats()
		return st.Done == 2 && st.Failed == 0
	}, "both jobs done after retry")
}

func TestDeduplicationHexBase32AndED2K(t *testing.T) {
	srv := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		_ = json.NewEncoder(w).Encode(map[string]any{"state": true, "sign": "s", "time": 1})
	}))
	defer srv.Close()

	m := newTestManager(t, srv.URL, srv.URL, t.TempDir(), "cookie=1")
	rawHex := "0123456789abcdef0123456789abcdef01234567"
	rawBytes, _ := hex.DecodeString(rawHex)
	b32 := base32.StdEncoding.WithPadding(base32.NoPadding).EncodeToString(rawBytes)

	j1, dup1, err := m.Enqueue(EnqueueReq{Link: "magnet:?xt=urn:btih:" + rawHex, Code: "ABC-100"})
	if err != nil || dup1 {
		t.Fatalf("first enqueue failed: dup=%v err=%v", dup1, err)
	}
	j2, dup2, err := m.Enqueue(EnqueueReq{Link: "magnet:?xt=urn:btih:" + b32, Code: "ABC-100"})
	if err != nil || !dup2 || j2.ID != j1.ID {
		t.Fatalf("expected base32 magnet to dedup with hex magnet: dup=%v j2=%v j1=%v err=%v", dup2, j2.ID, j1.ID, err)
	}

	ed2k := "ed2k://|file|ABC-100.mp4|123456|0123456789ABCDEF0123456789ABCDEF|/"
	e1, edup1, err := m.Enqueue(EnqueueReq{Link: ed2k})
	if err != nil || edup1 {
		t.Fatalf("first ed2k failed: dup=%v err=%v", edup1, err)
	}
	e2, edup2, err := m.Enqueue(EnqueueReq{Link: strings.ToLower(ed2k)})
	if err != nil || !edup2 || e2.ID != e1.ID {
		t.Fatalf("expected ed2k dedup: dup=%v err=%v", edup2, err)
	}
}

func TestPersistenceAndCrashRecovery(t *testing.T) {
	dataDir := t.TempDir()
	// Seed disk state simulating a crash mid-submitting and mid-archiving.
	seed := persistedState{
		Version: 1,
		Jobs: []*Job{
			{
				ID:        "job-sub",
				Link:      "magnet:?xt=urn:btih:bbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbb",
				HashKey:   "btih:bbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbb",
				Code:      "REC-001",
				Status:    StatusSubmitting,
				CreatedAt: 1000,
			},
			{
				ID:        "job-arch",
				Link:      "magnet:?xt=urn:btih:cccccccccccccccccccccccccccccccccccccccc",
				HashKey:   "btih:cccccccccccccccccccccccccccccccccccccccc",
				Code:      "REC-002",
				AutoArchive: true,
				Status:    StatusArchiving,
				CreatedAt: 2000,
			},
		},
	}
	raw, _ := json.Marshal(seed)
	if err := os.WriteFile(filepath.Join(dataDir, jobsFileName), raw, 0o600); err != nil {
		t.Fatalf("seed write failed: %v", err)
	}

	var submitted atomic.Bool
	srv := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		switch r.URL.Query().Get("ac") {
		case "space":
			_ = json.NewEncoder(w).Encode(map[string]any{"state": true, "sign": "s", "time": 100})
		case "add_task_url":
			submitted.Store(true)
			_ = json.NewEncoder(w).Encode(map[string]any{"state": true})
		case "task_lists":
			_ = json.NewEncoder(w).Encode(map[string]any{
				"state": true,
				"tasks": []map[string]any{
					{
						"info_hash": "cccccccccccccccccccccccccccccccccccccccc",
						"name":      "REC-002",
						"status":    2,
						"file_id":   "9001",
					},
				},
			})
		default:
			if strings.HasPrefix(r.URL.Path, "/files") {
				_ = json.NewEncoder(w).Encode(map[string]any{
					"state": true,
					"count": 1,
					"data": []map[string]any{
						{"fid": "f1", "cid": "9001", "n": "REC-002.mp4", "s": 200 * 1024 * 1024, "iv": 1},
					},
				})
				return
			}
			_ = json.NewEncoder(w).Encode(map[string]any{"state": true})
		}
	}))
	defer srv.Close()

	m := newTestManager(t, srv.URL, srv.URL, dataDir, "cookie=ok")
	jobs := m.ListJobs(10)
	if len(jobs) != 2 {
		t.Fatalf("expected 2 recovered jobs, got %d", len(jobs))
	}
	statusByID := map[string]JobStatus{}
	for _, j := range jobs {
		statusByID[j.ID] = j.Status
	}
	if statusByID["job-sub"] != StatusQueued {
		t.Fatalf("expected submitting job recovered to queued, got %s", statusByID["job-sub"])
	}
	if statusByID["job-arch"] != StatusPolling {
		t.Fatalf("expected archiving job recovered to polling, got %s", statusByID["job-arch"])
	}

	m.Start()
	defer m.Stop()
	waitForCondition(t, 2*time.Second, func() bool {
		return m.Stats().Done == 2
	}, "recovered jobs complete")
	if !submitted.Load() {
		t.Fatalf("expected recovered submitting job to be pushed")
	}

	// Verify file permissions are 0600.
	info, err := os.Stat(filepath.Join(dataDir, jobsFileName))
	if err != nil {
		t.Fatalf("stat failed: %v", err)
	}
	if perm := info.Mode().Perm(); perm != 0o600 {
		t.Fatalf("expected 0600 permissions, got %o", perm)
	}
}

func TestAutoArchiveFullPipeline(t *testing.T) {
	var (
		mu          sync.Mutex
		deletedFIDs []string
		renamedTo   string
		movedFIDs   []string
		movedPID    string
		mkdirNames  []string
		pollCount   atomic.Int32
	)

	srv := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		w.Header().Set("Content-Type", "application/json")
		switch {
		case r.URL.Query().Get("ac") == "space":
			_ = json.NewEncoder(w).Encode(map[string]any{"state": true, "sign": "arch-sig", "time": 1700001111})
		case r.URL.Query().Get("ac") == "add_task_url":
			_ = json.NewEncoder(w).Encode(map[string]any{"state": true})
		case r.URL.Query().Get("ac") == "task_lists":
			c := pollCount.Add(1)
			status := 1
			if c >= 2 {
				status = 2
			}
			_ = json.NewEncoder(w).Encode(map[string]any{
				"state": true,
				"tasks": []map[string]any{
					{
						"info_hash":  "dddddddddddddddddddddddddddddddddddddddd",
						"name":       "site.com@SSIS-858-4K.mp4",
						"status":     status,
						"file_id":    "777001",
						"wp_path_id": "555",
					},
				},
			})
		case r.URL.Path == "/files" && r.Method == http.MethodGet:
			cid := r.URL.Query().Get("cid")
			if cid == "777001" {
				_ = json.NewEncoder(w).Encode(map[string]any{
					"state": true,
					"count": 4,
					"data": []map[string]any{
						{"fid": "vid-1", "cid": "777001", "n": "site.com@SSIS-858-4K.mp4", "s": 1200 * 1024 * 1024, "iv": 1},
						{"fid": "junk-txt", "cid": "777001", "n": "最新地址.txt", "s": 128},
						{"fid": "junk-sample", "cid": "777001", "n": "sample-ad.mp4", "s": 12 * 1024 * 1024, "iv": 1},
						{"fid": "junk-zero", "cid": "777001", "n": "empty.bin", "s": 0},
					},
				})
				return
			}
			_ = json.NewEncoder(w).Encode(map[string]any{"state": true, "count": 0, "data": []any{}})
		case r.URL.Path == "/rb/delete":
			_ = r.ParseForm()
			mu.Lock()
			for i := 0; ; i++ {
				v := r.FormValue("fid[" + string(rune('0'+i)) + "]")
				if v == "" {
					break
				}
				deletedFIDs = append(deletedFIDs, v)
			}
			mu.Unlock()
			_ = json.NewEncoder(w).Encode(map[string]any{"state": true})
		case r.URL.Path == "/files/edit":
			_ = r.ParseForm()
			mu.Lock()
			renamedTo = r.FormValue("file_name")
			mu.Unlock()
			_ = json.NewEncoder(w).Encode(map[string]any{"state": true})
		case r.URL.Path == "/files/add":
			_ = r.ParseForm()
			cname := r.FormValue("cname")
			mu.Lock()
			mkdirNames = append(mkdirNames, cname)
			newCid := "8880" + string(rune('0'+len(mkdirNames)))
			mu.Unlock()
			_ = json.NewEncoder(w).Encode(map[string]any{"state": true, "cid": newCid})
		case r.URL.Path == "/files/move":
			_ = r.ParseForm()
			mu.Lock()
			movedPID = r.FormValue("pid")
			if got := r.FormValue("to_cid"); got != "" {
				t.Errorf("must use pid instead of to_cid in /files/move")
			}
			for i := 0; ; i++ {
				v := r.FormValue("fid[" + string(rune('0'+i)) + "]")
				if v == "" {
					break
				}
				movedFIDs = append(movedFIDs, v)
			}
			mu.Unlock()
			_ = json.NewEncoder(w).Encode(map[string]any{"state": true})
		default:
			http.NotFound(w, r)
		}
	}))
	defer srv.Close()

	m := newTestManager(t, srv.URL, srv.URL, t.TempDir(), "cookie=ok")
	m.Start()
	defer m.Stop()

	job, dup, err := m.Enqueue(EnqueueReq{
		Link:        "magnet:?xt=urn:btih:dddddddddddddddddddddddddddddddddddddddd",
		Code:        "SSIS-858",
		Actor:       "../Yua/Mikami",
		Maker:       "S1",
		Cid:         "555",
		AutoArchive: true,
		DirTpl:      "${actor}/${maker}",
		FileTpl:     "", // defaults to pure ${code}
		CleanJunk:   true,
	})
	if err != nil || dup {
		t.Fatalf("Enqueue failed: dup=%v err=%v", dup, err)
	}

	waitForCondition(t, 3*time.Second, func() bool {
		return m.Stats().Done == 1
	}, "auto archive pipeline done")

	mu.Lock()
	defer mu.Unlock()
	if len(deletedFIDs) != 3 {
		t.Fatalf("expected 3 junk files deleted, got %v", deletedFIDs)
	}
	if renamedTo != "SSIS-858.mp4" {
		t.Fatalf("expected pure code rename SSIS-858.mp4, got %q", renamedTo)
	}
	if len(mkdirNames) != 2 || mkdirNames[0] != "Yua Mikami" || mkdirNames[1] != "S1" {
		t.Fatalf("expected sanitized dirs [Yua Mikami S1], got %v", mkdirNames)
	}
	if movedPID != "88802" {
		t.Fatalf("expected move pid=88802, got %q", movedPID)
	}
	if len(movedFIDs) != 1 || movedFIDs[0] != "vid-1" {
		t.Fatalf("expected moved [vid-1], got %v", movedFIDs)
	}

	final := m.ListJobs(1)[0]
	if final.ID != job.ID || final.Status != StatusDone {
		t.Fatalf("unexpected final job: %+v", final)
	}
	if cleared := m.ClearCompleted(); cleared != 1 {
		t.Fatalf("expected ClearCompleted=1, got %d", cleared)
	}
	if m.Stats().Total != 0 {
		t.Fatalf("expected empty queue after clear")
	}
}
