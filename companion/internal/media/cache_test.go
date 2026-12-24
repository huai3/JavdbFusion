package media

import (
	"bytes"
	"context"
	"encoding/json"
	"fmt"
	"io"
	"net"
	"net/http"
	"net/http/httptest"
	"net/url"
	"os"
	"path/filepath"
	"strconv"
	"strings"
	"sync"
	"sync/atomic"
	"testing"
	"time"
)

type mockVideoServer struct {
	server *httptest.Server
	data   []byte

	requireReferer string
	disableRange   bool
	delayByChunk   map[int64]time.Duration

	mu          sync.Mutex
	totalReqs   int64
	chunkReqs   map[int64]int64
	lastReferer string
	lastUA      string
}

func newMockVideoServer(data []byte, requireReferer string) *mockVideoServer {
	m := &mockVideoServer{
		data:           data,
		requireReferer: requireReferer,
		delayByChunk:   make(map[int64]time.Duration),
		chunkReqs:      make(map[int64]int64),
	}
	m.server = httptest.NewServer(http.HandlerFunc(m.handle))
	return m
}

func (m *mockVideoServer) close() {
	m.server.Close()
}

func (m *mockVideoServer) resetCounters() {
	m.mu.Lock()
	m.totalReqs = 0
	m.chunkReqs = make(map[int64]int64)
	m.mu.Unlock()
}

func (m *mockVideoServer) getTotalReqs() int64 {
	m.mu.Lock()
	defer m.mu.Unlock()
	return m.totalReqs
}

func (m *mockVideoServer) getChunkReqs(idx int64) int64 {
	m.mu.Lock()
	defer m.mu.Unlock()
	return m.chunkReqs[idx]
}

func (m *mockVideoServer) handle(w http.ResponseWriter, r *http.Request) {
	ref := r.Header.Get("Referer")
	ua := r.Header.Get("User-Agent")

	m.mu.Lock()
	m.totalReqs++
	m.lastReferer = ref
	m.lastUA = ua
	m.mu.Unlock()

	if m.requireReferer != "" && ref != m.requireReferer {
		http.Error(w, "invalid referer", http.StatusForbidden)
		return
	}

	// Simulate DMM CDN headers forbidding browser caching.
	w.Header().Set("Cache-Control", "no-cache, no-store, must-revalidate")
	w.Header().Set("Content-Type", "video/mp4")

	total := int64(len(m.data))
	if m.disableRange || r.Header.Get("Range") == "" {
		w.Header().Set("Content-Length", strconv.FormatInt(total, 10))
		w.WriteHeader(http.StatusOK)
		_, _ = w.Write(m.data)
		return
	}

	start, end, isRange, err := parseRequestRange(r.Header.Get("Range"), total)
	if err != nil || !isRange {
		w.Header().Set("Content-Range", fmt.Sprintf("bytes */%d", total))
		http.Error(w, "bad range", http.StatusRequestedRangeNotSatisfiable)
		return
	}

	chunkIdx := start / ChunkSize
	m.mu.Lock()
	m.chunkReqs[chunkIdx]++
	delay := m.delayByChunk[chunkIdx]
	m.mu.Unlock()

	if delay > 0 {
		select {
		case <-time.After(delay):
		case <-r.Context().Done():
			return
		}
	}

	w.Header().Set("Accept-Ranges", "bytes")
	w.Header().Set("Content-Range", fmt.Sprintf("bytes %d-%d/%d", start, end, total))
	w.Header().Set("Content-Length", strconv.FormatInt(end-start+1, 10))
	w.WriteHeader(http.StatusPartialContent)
	_, _ = w.Write(m.data[start : end+1])
}

func makeDeterministicData(size int) []byte {
	buf := make([]byte, size)
	for i := range buf {
		buf[i] = byte((i*31 + (i >> 8) + 17) & 0xff)
	}
	return buf
}

func waitForPrefetchIdle(t *testing.T, e *Engine, timeout time.Duration) {
	t.Helper()
	deadline := time.Now().Add(timeout)
	for time.Now().Before(deadline) {
		e.poolMu.Lock()
		pending := len(e.pending)
		running := e.running
		e.poolMu.Unlock()
		if pending == 0 && running == 0 {
			return
		}
		time.Sleep(10 * time.Millisecond)
	}
	t.Fatalf("prefetch pool did not become idle within %v", timeout)
}

func requestStream(e *Engine, targetPath, rangeHeader string) *httptest.ResponseRecorder {
	req := httptest.NewRequest(http.MethodGet, targetPath, nil)
	if rangeHeader != "" {
		req.Header.Set("Range", rangeHeader)
	}
	rec := httptest.NewRecorder()
	e.ServeStream(rec, req)
	return rec
}

func TestRegisterAndHMACAuth(t *testing.T) {
	data := makeDeterministicData(int(ChunkSize) + 4096)
	mock := newMockVideoServer(data, defaultDMMReferer)
	defer mock.close()

	e, err := NewEngine(t.TempDir(), 64*1024*1024, "secret-token-123", mock.server.Client())
	if err != nil {
		t.Fatalf("NewEngine: %v", err)
	}
	defer e.Close()

	resp, err := e.Register(RegisterReq{
		URL:     mock.server.URL + "/video.mp4",
		Referer: defaultDMMReferer,
		Code:    "TEST-001",
	})
	if err != nil {
		t.Fatalf("Register: %v", err)
	}
	if !resp.Ready {
		t.Fatalf("expected Ready=true")
	}
	if resp.TotalSize != int64(len(data)) {
		t.Fatalf("TotalSize got %d want %d", resp.TotalSize, len(data))
	}
	if resp.CachedBytes < ChunkSize {
		t.Fatalf("expected at least chunk 0 cached, got %d", resp.CachedBytes)
	}
	if !strings.HasPrefix(resp.StreamPath, "/media/stream?") {
		t.Fatalf("unexpected StreamPath: %s", resp.StreamPath)
	}

	// Valid signed request succeeds.
	rec := requestStream(e, resp.StreamPath, "bytes=0-1023")
	if rec.Code != http.StatusPartialContent {
		t.Fatalf("valid signed request got %d want 206", rec.Code)
	}

	// Tampered signature -> 403.
	u, _ := url.Parse(resp.StreamPath)
	q := u.Query()
	origSig := q.Get("sig")
	badSig := "0" + origSig[1:]
	if origSig[0] == '0' {
		badSig = "1" + origSig[1:]
	}
	q.Set("sig", badSig)
	u.RawQuery = q.Encode()
	if rec := requestStream(e, u.String(), "bytes=0-10"); rec.Code != http.StatusForbidden {
		t.Fatalf("tampered sig got %d want 403", rec.Code)
	}

	// Tampered id -> 403.
	q = u.Query()
	q.Set("sig", origSig)
	q.Set("id", "deadbeefdeadbeef")
	u.RawQuery = q.Encode()
	if rec := requestStream(e, u.String(), "bytes=0-10"); rec.Code != http.StatusForbidden {
		t.Fatalf("tampered id got %d want 403", rec.Code)
	}

	// Expired exp -> 403.
	pastExp := time.Now().Add(-10 * time.Second).Unix()
	pastSig := e.computeHMAC(resp.ID, pastExp)
	expiredPath := fmt.Sprintf("/media/stream?id=%s&exp=%d&sig=%s", resp.ID, pastExp, pastSig)
	if rec := requestStream(e, expiredPath, "bytes=0-10"); rec.Code != http.StatusForbidden {
		t.Fatalf("expired token got %d want 403", rec.Code)
	}

	// Missing params -> 403.
	if rec := requestStream(e, "/media/stream?id="+resp.ID, ""); rec.Code != http.StatusForbidden {
		t.Fatalf("missing params got %d want 403", rec.Code)
	}
}

func TestRangeExactnessAndCacheControlOverride(t *testing.T) {
	// 5 full chunks + partial tail = 10 MiB + 12345 bytes (chunks 0..5).
	total := int(5*ChunkSize) + 12345
	data := makeDeterministicData(total)
	mock := newMockVideoServer(data, "")
	defer mock.close()

	e, err := NewEngine(t.TempDir(), 64*1024*1024, "tok", mock.server.Client())
	if err != nil {
		t.Fatalf("NewEngine: %v", err)
	}
	defer e.Close()

	resp, err := e.Register(RegisterReq{URL: mock.server.URL + "/movie.mp4"})
	if err != nil {
		t.Fatalf("Register: %v", err)
	}

	cases := []struct {
		name      string
		rng       string
		wantCode  int
		wantStart int
		wantEnd   int
	}{
		{"head inside chunk 0", "bytes=0-1023", http.StatusPartialContent, 0, 1023},
		{"cross chunk 0 to 1", fmt.Sprintf("bytes=%d-%d", ChunkSize-12, ChunkSize+20), http.StatusPartialContent, int(ChunkSize - 12), int(ChunkSize + 20)},
		{"cross into partial tail", fmt.Sprintf("bytes=%d-%d", 5*ChunkSize-50, 5*ChunkSize+50), http.StatusPartialContent, int(5*ChunkSize - 50), int(5*ChunkSize + 50)},
		{"suffix range", "bytes=-4096", http.StatusPartialContent, total - 4096, total - 1},
		{"open-ended tail", fmt.Sprintf("bytes=%d-", total-100), http.StatusPartialContent, total - 100, total - 1},
		{"full without range", "", http.StatusOK, 0, total - 1},
	}

	for _, tc := range cases {
		t.Run(tc.name, func(t *testing.T) {
			rec := requestStream(e, resp.StreamPath, tc.rng)
			if rec.Code != tc.wantCode {
				t.Fatalf("status got %d want %d", rec.Code, tc.wantCode)
			}
			if got := rec.Header().Get("Cache-Control"); got != "private, max-age=3600" {
				t.Fatalf("Cache-Control got %q want private, max-age=3600", got)
			}
			if got := rec.Header().Get("Accept-Ranges"); got != "bytes" {
				t.Fatalf("Accept-Ranges got %q want bytes", got)
			}
			if got := rec.Header().Get("Content-Type"); got != "video/mp4" {
				t.Fatalf("Content-Type got %q want video/mp4", got)
			}
			wantLen := tc.wantEnd - tc.wantStart + 1
			if got := rec.Header().Get("Content-Length"); got != strconv.Itoa(wantLen) {
				t.Fatalf("Content-Length got %q want %d", got, wantLen)
			}
			if tc.wantCode == http.StatusPartialContent {
				wantCR := fmt.Sprintf("bytes %d-%d/%d", tc.wantStart, tc.wantEnd, total)
				if got := rec.Header().Get("Content-Range"); got != wantCR {
					t.Fatalf("Content-Range got %q want %q", got, wantCR)
				}
			}
			if !bytes.Equal(rec.Body.Bytes(), data[tc.wantStart:tc.wantEnd+1]) {
				t.Fatalf("body mismatch for range %q (got len %d)", tc.rng, rec.Body.Len())
			}
		})
	}

	// Out-of-range -> 416.
	rec := requestStream(e, resp.StreamPath, fmt.Sprintf("bytes=%d-", total+100))
	if rec.Code != http.StatusRequestedRangeNotSatisfiable {
		t.Fatalf("invalid range got %d want 416", rec.Code)
	}

	// HEAD request returns headers with empty body.
	headReq := httptest.NewRequest(http.MethodHead, resp.StreamPath, nil)
	headReq.Header.Set("Range", "bytes=0-99")
	headRec := httptest.NewRecorder()
	e.ServeStream(headRec, headReq)
	if headRec.Code != http.StatusPartialContent || headRec.Body.Len() != 0 {
		t.Fatalf("HEAD got code=%d len=%d", headRec.Code, headRec.Body.Len())
	}
	if headRec.Header().Get("Content-Length") != "100" {
		t.Fatalf("HEAD Content-Length got %q", headRec.Header().Get("Content-Length"))
	}
}

func TestCacheHitZeroUpstreamAndSmartPrefetch(t *testing.T) {
	// 12 chunks (chunks 0..11) with fullPrefetchLimit < total size:
	// Register caches 0 and prefetches [11, 1..7]; chunks 8..10 stay cold.
	total := int(11*ChunkSize) + 8192
	data := makeDeterministicData(total)
	mock := newMockVideoServer(data, "")
	defer mock.close()

	e, err := NewEngine(t.TempDir(), 64*1024*1024, "tok", mock.server.Client())
	if err != nil {
		t.Fatalf("NewEngine: %v", err)
	}
	defer e.Close()
	e.fullPrefetchLimit = 4 * ChunkSize

	resp, err := e.Register(RegisterReq{URL: mock.server.URL + "/prefetch.mp4"})
	if err != nil {
		t.Fatalf("Register: %v", err)
	}
	waitForPrefetchIdle(t, e, 3*time.Second)

	// Verify chunk 0, 1..7, and last chunk (11) are all cached with zero upstream hits.
	before := mock.getTotalReqs()
	for _, chunkIdx := range []int64{0, 1, 2, 7, 11} {
		start := chunkIdx * ChunkSize
		end := start + 511
		rec := requestStream(e, resp.StreamPath, fmt.Sprintf("bytes=%d-%d", start, end))
		if rec.Code != http.StatusPartialContent {
			t.Fatalf("chunk %d status %d", chunkIdx, rec.Code)
		}
		if !bytes.Equal(rec.Body.Bytes(), data[start:end+1]) {
			t.Fatalf("chunk %d byte mismatch", chunkIdx)
		}
	}
	if got := mock.getTotalReqs() - before; got != 0 {
		t.Fatalf("expected 0 upstream requests for prefetched chunks [0,1,2,7,11], got %d", got)
	}

	// Chunk 8 should be cold -> miss triggers 1 upstream request for chunk 8 and prefetches 9..10.
	if mock.getChunkReqs(8) != 0 {
		t.Fatalf("expected chunk 8 cold before read, got %d reqs", mock.getChunkReqs(8))
	}
	c8Start := 8 * ChunkSize
	c8End := c8Start + 1023
	rec1 := requestStream(e, resp.StreamPath, fmt.Sprintf("bytes=%d-%d", c8Start, c8End))
	if rec1.Code != http.StatusPartialContent || !bytes.Equal(rec1.Body.Bytes(), data[c8Start:c8End+1]) {
		t.Fatalf("chunk 8 first read failed")
	}
	waitForPrefetchIdle(t, e, 3*time.Second)

	if got := mock.getChunkReqs(8); got != 1 {
		t.Fatalf("expected chunk 8 upstream reqs=1 after miss, got %d", got)
	}

	// Second read of chunk 8 -> strictly 0 upstream requests.
	before = mock.getTotalReqs()
	rec2 := requestStream(e, resp.StreamPath, fmt.Sprintf("bytes=%d-%d", c8Start+100, c8End+200))
	if rec2.Code != http.StatusPartialContent || !bytes.Equal(rec2.Body.Bytes(), data[c8Start+100:c8End+201]) {
		t.Fatalf("chunk 8 second read failed")
	}
	if got := mock.getTotalReqs() - before; got != 0 {
		t.Fatalf("expected 0 upstream requests on second read of chunk 8, got %d", got)
	}

	// Also chunks 9 and 10 were prefetched on chunk 8 miss!
	if mock.getChunkReqs(9) != 1 || mock.getChunkReqs(10) != 1 {
		t.Fatalf("expected chunks 9 & 10 prefetched once on chunk 8 miss, got c9=%d c10=%d", mock.getChunkReqs(9), mock.getChunkReqs(10))
	}

	st := e.Stats()
	if st.Hits < 6 || st.Misses != 1 {
		t.Fatalf("unexpected hit/miss stats: hits=%d misses=%d", st.Hits, st.Misses)
	}
}

func TestSingleflightCoalescing(t *testing.T) {
	// 12 chunks with small fullPrefetchLimit so chunk 9 stays cold after initial prefetch [11, 1..7].
	total := int(11*ChunkSize) + 4096
	data := makeDeterministicData(total)
	mock := newMockVideoServer(data, "")
	mock.delayByChunk[9] = 80 * time.Millisecond
	defer mock.close()

	e, err := NewEngine(t.TempDir(), 64*1024*1024, "tok", mock.server.Client())
	if err != nil {
		t.Fatalf("NewEngine: %v", err)
	}
	defer e.Close()
	e.fullPrefetchLimit = 4 * ChunkSize

	resp, err := e.Register(RegisterReq{URL: mock.server.URL + "/sf.mp4"})
	if err != nil {
		t.Fatalf("Register: %v", err)
	}
	waitForPrefetchIdle(t, e, 3*time.Second)

	c9Start := 9 * ChunkSize
	c9End := c9Start + 4095
	rng := fmt.Sprintf("bytes=%d-%d", c9Start, c9End)

	const clients = 5
	var wg sync.WaitGroup
	errs := make(chan error, clients)
	for i := 0; i < clients; i++ {
		wg.Add(1)
		go func(idx int) {
			defer wg.Done()
			rec := requestStream(e, resp.StreamPath, rng)
			if rec.Code != http.StatusPartialContent {
				errs <- fmt.Errorf("client %d status %d", idx, rec.Code)
				return
			}
			if !bytes.Equal(rec.Body.Bytes(), data[c9Start:c9End+1]) {
				errs <- fmt.Errorf("client %d byte mismatch", idx)
			}
		}(i)
	}
	wg.Wait()
	close(errs)
	for err := range errs {
		t.Fatal(err)
	}

	if got := mock.getChunkReqs(9); got != 1 {
		t.Fatalf("expected singleflight to coalesce 5 concurrent requests into 1 upstream call, got %d", got)
	}
}

type roundTripFunc func(*http.Request) (*http.Response, error)

func (f roundTripFunc) RoundTrip(r *http.Request) (*http.Response, error) {
	return f(r)
}

func TestAutoDMMReferer(t *testing.T) {
	data := makeDeterministicData(4096)
	var seenRefs []string
	var seenUAs []string
	var mu sync.Mutex

	client := &http.Client{
		Transport: roundTripFunc(func(r *http.Request) (*http.Response, error) {
			mu.Lock()
			seenRefs = append(seenRefs, r.Header.Get("Referer"))
			seenUAs = append(seenUAs, r.Header.Get("User-Agent"))
			mu.Unlock()

			hdr := make(http.Header)
			hdr.Set("Content-Type", "video/mp4")
			hdr.Set("Content-Range", fmt.Sprintf("bytes 0-%d/%d", len(data)-1, len(data)))
			return &http.Response{
				StatusCode:    http.StatusPartialContent,
				Header:        hdr,
				ContentLength: int64(len(data)),
				Body:          io.NopCloser(bytes.NewReader(data)),
			}, nil
		}),
	}

	e, err := NewEngine(t.TempDir(), 16*1024*1024, "tok", client)
	if err != nil {
		t.Fatalf("NewEngine: %v", err)
	}
	defer e.Close()

	// 1) DMM URL with empty Referer -> auto-injects https://www.dmm.co.jp/
	if _, err := e.Register(RegisterReq{URL: "https://tencc3001.dmm.co.jp/litevideo/freepv/a/abc/abc001/abc001_mhb_w.mp4"}); err != nil {
		t.Fatalf("Register DMM: %v", err)
	}
	// 2) DMM URL with explicit custom Referer -> preserved.
	if _, err := e.Register(RegisterReq{URL: "https://cc3001.dmm.com/other.mp4", Referer: "https://custom.example/"}); err != nil {
		t.Fatalf("Register DMM custom ref: %v", err)
	}
	// 3) Non-DMM URL with empty Referer -> stays empty.
	if _, err := e.Register(RegisterReq{URL: "https://cdn.example.org/clip.mp4"}); err != nil {
		t.Fatalf("Register non-DMM: %v", err)
	}

	mu.Lock()
	defer mu.Unlock()
	if len(seenRefs) != 3 {
		t.Fatalf("expected 3 upstream calls, got %d", len(seenRefs))
	}
	if seenRefs[0] != defaultDMMReferer {
		t.Fatalf("DMM auto referer got %q want %q", seenRefs[0], defaultDMMReferer)
	}
	if seenRefs[1] != "https://custom.example/" {
		t.Fatalf("explicit referer got %q want https://custom.example/", seenRefs[1])
	}
	if seenRefs[2] != "" {
		t.Fatalf("non-DMM referer got %q want empty", seenRefs[2])
	}
	if !strings.Contains(seenUAs[0], "Chrome/") {
		t.Fatalf("expected default Chrome User-Agent, got %q", seenUAs[0])
	}
}

func TestNonRangeFallback(t *testing.T) {
	data := makeDeterministicData(32 * 1024)
	mock := newMockVideoServer(data, "")
	mock.disableRange = true
	defer mock.close()

	e, err := NewEngine(t.TempDir(), 16*1024*1024, "tok", mock.server.Client())
	if err != nil {
		t.Fatalf("NewEngine: %v", err)
	}
	defer e.Close()

	resp, err := e.Register(RegisterReq{URL: mock.server.URL + "/legacy.mp4"})
	if err != nil {
		t.Fatalf("Register: %v", err)
	}
	if resp.CachedBytes != 0 {
		t.Fatalf("expected CachedBytes=0 for non-range origin, got %d", resp.CachedBytes)
	}

	rec := requestStream(e, resp.StreamPath, "bytes=0-1023")
	if rec.Code != http.StatusOK {
		t.Fatalf("expected 200 OK fallback, got %d", rec.Code)
	}
	if got := rec.Header().Get("Cache-Control"); got != "private, max-age=3600" {
		t.Fatalf("Cache-Control got %q", got)
	}
	if !bytes.Equal(rec.Body.Bytes(), data) {
		t.Fatalf("non-range fallback body mismatch")
	}
}

func TestPurgeAndLRUEviction(t *testing.T) {
	// Each video is ~1.5 MiB (3 x 512 KiB chunks).
	// maxBytes = 2.2 MiB allows 1 full video, forces eviction of A when B completes.
	dataA := makeDeterministicData(int(ChunkSize) + 1024*1024)
	dataB := makeDeterministicData(int(ChunkSize) + 1024*1024 + 7)
	mockA := newMockVideoServer(dataA, "")
	mockB := newMockVideoServer(dataB, "")
	defer mockA.close()
	defer mockB.close()

	cacheDir := t.TempDir()
	maxBytes := int64(2252 * 1024) // ~2.2 MiB
	e, err := NewEngine(cacheDir, maxBytes, "tok", mockA.server.Client())
	if err != nil {
		t.Fatalf("NewEngine: %v", err)
	}
	defer e.Close()

	respA, err := e.Register(RegisterReq{URL: mockA.server.URL + "/a.mp4"})
	if err != nil {
		t.Fatalf("Register A: %v", err)
	}
	waitForPrefetchIdle(t, e, 3*time.Second)

	respB, err := e.Register(RegisterReq{URL: mockB.server.URL + "/b.mp4"})
	if err != nil {
		t.Fatalf("Register B: %v", err)
	}
	waitForPrefetchIdle(t, e, 3*time.Second)

	st := e.Stats()
	if st.DiskBytes > maxBytes {
		t.Fatalf("LRU failed: diskBytes %d > maxBytes %d", st.DiskBytes, maxBytes)
	}
	if st.Entries != 1 {
		t.Fatalf("expected 1 surviving entry after LRU eviction, got %d", st.Entries)
	}
	// A (older) should be evicted; B should serve cleanly from cache.
	if rec := requestStream(e, respA.StreamPath, "bytes=0-10"); rec.Code != http.StatusNotFound {
		t.Fatalf("expected evicted entry A to return 404, got %d", rec.Code)
	}
	if rec := requestStream(e, respB.StreamPath, "bytes=0-1023"); rec.Code != http.StatusPartialContent {
		t.Fatalf("expected surviving entry B to return 206, got %d", rec.Code)
	}

	if err := e.Purge(); err != nil {
		t.Fatalf("Purge: %v", err)
	}
	st = e.Stats()
	if st.Entries != 0 || st.DiskBytes != 0 {
		t.Fatalf("expected empty cache after Purge, got %+v", st)
	}
	dirEntries, err := os.ReadDir(cacheDir)
	if err != nil {
		t.Fatalf("ReadDir: %v", err)
	}
	if len(dirEntries) != 0 {
		t.Fatalf("expected cacheDir empty after Purge, found %d items", len(dirEntries))
	}
}

func TestRestartPersistence(t *testing.T) {
	data := makeDeterministicData(int(2*ChunkSize) + 512)
	mock := newMockVideoServer(data, "")
	defer mock.close()

	cacheDir := t.TempDir()
	videoURL := mock.server.URL + "/persist.mp4"

	e1, err := NewEngine(cacheDir, 64*1024*1024, "tok", mock.server.Client())
	if err != nil {
		t.Fatalf("NewEngine 1: %v", err)
	}
	if _, err := e1.Register(RegisterReq{URL: videoURL}); err != nil {
		t.Fatalf("Register 1: %v", err)
	}
	waitForPrefetchIdle(t, e1, 3*time.Second)
	e1.Close()

	// Restart a fresh Engine on the same cacheDir.
	mock.resetCounters()
	e2, err := NewEngine(cacheDir, 64*1024*1024, "tok", mock.server.Client())
	if err != nil {
		t.Fatalf("NewEngine 2: %v", err)
	}
	defer e2.Close()

	st := e2.Stats()
	if st.Entries != 1 || st.DiskBytes != int64(len(data)) {
		t.Fatalf("expected restored 1 entry with %d bytes, got %+v", len(data), st)
	}

	resp, err := e2.Register(RegisterReq{URL: videoURL})
	if err != nil {
		t.Fatalf("Register 2: %v", err)
	}
	rec := requestStream(e2, resp.StreamPath, "bytes=0-4095")
	if rec.Code != http.StatusPartialContent || !bytes.Equal(rec.Body.Bytes(), data[:4096]) {
		t.Fatalf("restored stream mismatch")
	}
	if got := mock.getTotalReqs(); got != 0 {
		t.Fatalf("expected 0 upstream requests after restart persistence, got %d", got)
	}
}

func TestSingleflightClientCancelDoesNotBreakPeers(t *testing.T) {
	total := int(11*ChunkSize) + 2048
	data := makeDeterministicData(total)
	mock := newMockVideoServer(data, "")
	mock.delayByChunk[9] = 100 * time.Millisecond
	defer mock.close()

	e, err := NewEngine(t.TempDir(), 64*1024*1024, "tok", mock.server.Client())
	if err != nil {
		t.Fatalf("NewEngine: %v", err)
	}
	defer e.Close()
	e.fullPrefetchLimit = 4 * ChunkSize

	resp, err := e.Register(RegisterReq{URL: mock.server.URL + "/cancel.mp4"})
	if err != nil {
		t.Fatalf("Register: %v", err)
	}
	waitForPrefetchIdle(t, e, 3*time.Second)

	c9Start := 9 * ChunkSize
	c9End := c9Start + 1023
	rng := fmt.Sprintf("bytes=%d-%d", c9Start, c9End)

	var okCount atomic.Int32
	var wg sync.WaitGroup

	// Client 0 cancels after 20ms.
	wg.Add(1)
	go func() {
		defer wg.Done()
		ctx, cancel := context.WithTimeout(context.Background(), 20*time.Millisecond)
		defer cancel()
		req := httptest.NewRequest(http.MethodGet, resp.StreamPath, nil).WithContext(ctx)
		req.Header.Set("Range", rng)
		rec := httptest.NewRecorder()
		e.ServeStream(rec, req)
	}()

	// Clients 1..3 wait for the shared fetch and must succeed.
	for i := 0; i < 3; i++ {
		wg.Add(1)
		go func() {
			defer wg.Done()
			rec := requestStream(e, resp.StreamPath, rng)
			if rec.Code == http.StatusPartialContent && bytes.Equal(rec.Body.Bytes(), data[c9Start:c9End+1]) {
				okCount.Add(1)
			}
		}()
	}

	wg.Wait()
	if okCount.Load() != 3 {
		t.Fatalf("expected all 3 peer clients to succeed, got %d", okCount.Load())
	}
	if got := mock.getChunkReqs(9); got != 1 {
		t.Fatalf("expected 1 upstream request for chunk 9, got %d", got)
	}
}

func TestServePlayerPageAuthAndHTML(t *testing.T) {
	data := makeDeterministicData(int(ChunkSize) + 2048)
	mock := newMockVideoServer(data, "")
	defer mock.close()

	e, err := NewEngine(t.TempDir(), 64*1024*1024, "player-secret-token", mock.server.Client())
	if err != nil {
		t.Fatalf("NewEngine: %v", err)
	}
	defer e.Close()

	resp, err := e.Register(RegisterReq{
		URL:  mock.server.URL + "/cinema.mp4",
		Code: "ABC-123",
	})
	if err != nil {
		t.Fatalf("Register: %v", err)
	}

	u, err := url.Parse(resp.StreamPath)
	if err != nil {
		t.Fatalf("parse StreamPath: %v", err)
	}
	q := u.Query()
	id, exp, sig := q.Get("id"), q.Get("exp"), q.Get("sig")

	servePlayer := func(method, target string) *httptest.ResponseRecorder {
		req := httptest.NewRequest(method, target, nil)
		rec := httptest.NewRecorder()
		e.ServePlayerPage(rec, req)
		return rec
	}

	// Valid signed request returns 200 HTML with escaped content and trusted relative stream src.
	xssCode := `<script>alert(1)</script>"'><img src=x onerror=alert(2)>`
	validPath := fmt.Sprintf("/player?id=%s&exp=%s&sig=%s&code=%s&url=%s",
		url.QueryEscape(id),
		url.QueryEscape(exp),
		url.QueryEscape(sig),
		url.QueryEscape(xssCode),
		url.QueryEscape("https://evil.example/payload.mp4"),
	)
	rec := servePlayer(http.MethodGet, validPath)
	if rec.Code != http.StatusOK {
		t.Fatalf("valid player request got %d want 200", rec.Code)
	}
	if ct := rec.Header().Get("Content-Type"); ct != "text/html; charset=utf-8" {
		t.Fatalf("Content-Type got %q want text/html; charset=utf-8", ct)
	}
	if cc := rec.Header().Get("Cache-Control"); cc != "no-store" {
		t.Fatalf("Cache-Control got %q want no-store", cc)
	}

	body := rec.Body.String()
	wantSrc := fmt.Sprintf(`src="/media/stream?id=%s&amp;exp=%s&amp;sig=%s"`, id, exp, sig)
	if !strings.Contains(body, wantSrc) {
		t.Fatalf("player HTML missing expected trusted video src %q", wantSrc)
	}
	if strings.Contains(body, "evil.example") {
		t.Fatalf("player HTML must ignore untrusted url query param")
	}
	if !strings.Contains(body, "本地分片秒拖缓存") {
		t.Fatalf("player HTML missing cache badge")
	}
	if !strings.Contains(body, `id="cache-badge"`) || !strings.Contains(body, "本地缓存已缓冲 ") || !strings.Contains(body, "全片就绪 · 0卡顿秒拖") {
		t.Fatalf("player HTML missing live buffer progress badge logic")
	}
	if strings.Contains(body, "%!(") || strings.Contains(body, `%%"`) {
		t.Fatalf("player HTML contains broken format escaping")
	}
	for _, label := range []string{"0.75x", "1x", "1.25x", "1.5x", "2x"} {
		if !strings.Contains(body, label) {
			t.Fatalf("player HTML missing speed option %q", label)
		}
	}
	if !strings.Contains(body, "视频流加载失败，可能源站节点临时波动") || !strings.Contains(body, "重新加载") {
		t.Fatalf("player HTML missing error card and reload button")
	}

	// XSS payload must be strictly HTML-escaped and never appear inside <script>.
	if strings.Contains(body, xssCode) {
		t.Fatalf("raw XSS payload leaked into player HTML")
	}
	if strings.Contains(body, "<script>alert(1)</script>") {
		t.Fatalf("unescaped <script> tag leaked into player HTML")
	}
	if strings.Contains(body, "<img src=x onerror=alert(2)>") {
		t.Fatalf("unescaped <img> tag leaked into player HTML")
	}
	escapedSnippet := "&lt;script&gt;alert(1)&lt;/script&gt;"
	if !strings.Contains(body, escapedSnippet) {
		t.Fatalf("expected HTML-escaped code snippet %q in player HTML", escapedSnippet)
	}
	scriptIdx := strings.Index(body, "<script>")
	if scriptIdx < 0 {
		t.Fatalf("expected inline player <script> block")
	}
	scriptSection := body[scriptIdx:]
	if strings.Contains(scriptSection, "alert(1)") || strings.Contains(scriptSection, "alert(2)") {
		t.Fatalf("code query param must never be interpolated into <script>")
	}

	// HEAD request succeeds with empty body.
	headRec := servePlayer(http.MethodHead, validPath)
	if headRec.Code != http.StatusOK || headRec.Body.Len() != 0 {
		t.Fatalf("HEAD got code=%d len=%d", headRec.Code, headRec.Body.Len())
	}

	// Unsupported method -> 405.
	if rec := servePlayer(http.MethodPost, validPath); rec.Code != http.StatusMethodNotAllowed {
		t.Fatalf("POST got %d want 405", rec.Code)
	}

	// Tampered sig -> 403.
	badSig := "0" + sig[1:]
	if sig[0] == '0' {
		badSig = "1" + sig[1:]
	}
	badSigPath := fmt.Sprintf("/player?id=%s&exp=%s&sig=%s", id, exp, badSig)
	if rec := servePlayer(http.MethodGet, badSigPath); rec.Code != http.StatusForbidden {
		t.Fatalf("tampered sig got %d want 403", rec.Code)
	}

	// Tampered id -> 403.
	badIDPath := fmt.Sprintf("/player?id=deadbeefdeadbeef&exp=%s&sig=%s", exp, sig)
	if rec := servePlayer(http.MethodGet, badIDPath); rec.Code != http.StatusForbidden {
		t.Fatalf("tampered id got %d want 403", rec.Code)
	}

	// Expired exp -> 403.
	pastExp := time.Now().Add(-10 * time.Second).Unix()
	pastSig := e.computeHMAC(id, pastExp)
	expiredPath := fmt.Sprintf("/player?id=%s&exp=%d&sig=%s", id, pastExp, pastSig)
	if rec := servePlayer(http.MethodGet, expiredPath); rec.Code != http.StatusForbidden {
		t.Fatalf("expired exp got %d want 403", rec.Code)
	}

	// Missing params -> 403.
	if rec := servePlayer(http.MethodGet, "/player?id="+id); rec.Code != http.StatusForbidden {
		t.Fatalf("missing params got %d want 403", rec.Code)
	}
}

func TestRegisterAsyncInstantAndServeStream(t *testing.T) {
	data := makeDeterministicData(int(ChunkSize) + 4096)
	mock := newMockVideoServer(data, "")
	mock.delayByChunk[0] = 250 * time.Millisecond
	defer mock.close()

	e, err := NewEngine(t.TempDir(), 64*1024*1024, "async-tok", mock.server.Client())
	if err != nil {
		t.Fatalf("NewEngine: %v", err)
	}
	defer e.Close()

	t0 := time.Now()
	resp, err := e.Register(RegisterReq{
		URL:   mock.server.URL + "/slow-origin.mp4",
		Code:  "DASS-254",
		Async: true,
	})
	elapsed := time.Since(t0)
	if err != nil {
		t.Fatalf("Register async: %v", err)
	}
	if elapsed > 120*time.Millisecond {
		t.Fatalf("async Register should return immediately, took %v", elapsed)
	}
	if resp.StreamPath == "" {
		t.Fatalf("expected signed StreamPath")
	}

	// ServeStream transparently awaits singleflight probe and serves exact bytes.
	rec := requestStream(e, resp.StreamPath, "bytes=0-1023")
	if rec.Code != http.StatusPartialContent {
		t.Fatalf("ServeStream after async Register got %d want 206", rec.Code)
	}
	if !bytes.Equal(rec.Body.Bytes(), data[:1024]) {
		t.Fatalf("ServeStream body mismatch")
	}
	if got := mock.getChunkReqs(0); got != 1 {
		t.Fatalf("expected 1 singleflight upstream probe for chunk 0, got %d", got)
	}
}

func TestBuildCandidateURLs(t *testing.T) {
	// 1) tencc3001.dmm.co.jp expands to cc3001.dmm.co.jp and cc3001.dmm.com,
	// deduplicates, and filters loopback/private/SSRF fallbacks.
	got := buildCandidateURLs(
		"https://tencc3001.dmm.co.jp/pv/tok/a.mp4?sig=1",
		[]string{
			"https://cc3001.dmm.co.jp/pv/tok/a.mp4?sig=1", // duplicate
			"http://127.0.0.1:8080/internal.mp4",
			"http://localhost/secret.mp4",
			"http://[::1]/secret.mp4",
			"http://[::ffff:127.0.0.1]/secret.mp4",
			"http://10.0.0.1/priv.mp4",
			"http://172.16.5.4/priv.mp4",
			"http://192.168.1.2/priv.mp4",
			"http://169.254.169.254/latest/meta-data/",
			"http://100.64.0.1/cgnat.mp4",
			"http://0.0.0.0/zero.mp4",
			"http://metadata/computeMetadata",
			"ftp://cdn.example.org/a.mp4",
			"file:///etc/passwd",
			"https://backup1.example.org/pv/tok/a.mp4",
			"https://backup2.example.org/pv/tok/a.mp4",
		},
	)
	want := []string{
		"https://tencc3001.dmm.co.jp/pv/tok/a.mp4?sig=1",
		"https://cc3001.dmm.co.jp/pv/tok/a.mp4?sig=1",
		"https://cc3001.dmm.com/pv/tok/a.mp4?sig=1",
		"https://backup1.example.org/pv/tok/a.mp4",
		"https://backup2.example.org/pv/tok/a.mp4",
	}
	if len(got) != len(want) {
		t.Fatalf("buildCandidateURLs len got %d want %d: %v", len(got), len(want), got)
	}
	for i := range want {
		if got[i] != want[i] {
			t.Fatalf("candidate[%d] got %q want %q", i, got[i], want[i])
		}
	}

	// 2) cc3001.dmm.co.jp <-> cc3001.dmm.com pairing.
	gotPair := buildCandidateURLs("https://cc3001.dmm.co.jp/pv/tok/b.mp4", nil)
	if len(gotPair) != 2 || gotPair[1] != "https://cc3001.dmm.com/pv/tok/b.mp4" {
		t.Fatalf("expected cc3001.dmm.com alternate, got %v", gotPair)
	}
	gotRev := buildCandidateURLs("https://cc3001.dmm.com/pv/tok/b.mp4", nil)
	if len(gotRev) != 2 || gotRev[1] != "https://cc3001.dmm.co.jp/pv/tok/b.mp4" {
		t.Fatalf("expected cc3001.dmm.co.jp alternate, got %v", gotRev)
	}

	// 3) Capped at maxCandidateURLs (8).
	var many []string
	for i := 0; i < 15; i++ {
		many = append(many, fmt.Sprintf("https://cdn%d.example.org/v.mp4", i))
	}
	gotCap := buildCandidateURLs("https://tencc3001.dmm.com/pv/tok/c.mp4", many)
	if len(gotCap) != maxCandidateURLs {
		t.Fatalf("expected cap %d, got %d: %v", maxCandidateURLs, len(gotCap), gotCap)
	}
}

func TestProbeFallbackOnEOFAndAlternateHost(t *testing.T) {
	// 12 chunks (0..11) with small fullPrefetchLimit so chunk 9 stays cold after initial prefetch [11, 1..7].
	total := int(11*ChunkSize) + 4096
	data := makeDeterministicData(total)

	var deadHits atomic.Int64
	deadServer := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		deadHits.Add(1)
		if hj, ok := w.(http.Hijacker); ok {
			if conn, _, err := hj.Hijack(); err == nil {
				_ = conn.Close() // Force real EOF / connection reset on client.
				return
			}
		}
		http.Error(w, "bad gateway", http.StatusBadGateway)
	}))
	defer deadServer.Close()

	backup := newMockVideoServer(data, "")
	defer backup.close()

	deadAddr := deadServer.Listener.Addr().String()
	backupAddr := backup.server.Listener.Addr().String()

	dialer := &net.Dialer{Timeout: 5 * time.Second}
	client := &http.Client{
		Transport: &http.Transport{
			DisableKeepAlives: true,
			DialContext: func(ctx context.Context, network, addr string) (net.Conn, error) {
				switch addr {
				case "dead-primary.cdn.example:80":
					return dialer.DialContext(ctx, network, deadAddr)
				case "healthy-backup.cdn.example:80":
					return dialer.DialContext(ctx, network, backupAddr)
				default:
					return nil, fmt.Errorf("unexpected host dial: %s", addr)
				}
			},
		},
	}

	e, err := NewEngine(t.TempDir(), 64*1024*1024, "fb-tok", client)
	if err != nil {
		t.Fatalf("NewEngine: %v", err)
	}
	defer e.Close()
	e.fullPrefetchLimit = 4 * ChunkSize

	// 1) Async Register returns in milliseconds.
	t0 := time.Now()
	resp, err := e.Register(RegisterReq{
		URL:          "http://dead-primary.cdn.example/pv/tok/movie.mp4",
		FallbackURLs: []string{"http://healthy-backup.cdn.example/pv/tok/movie.mp4"},
		Code:         "DASS-254",
		Async:        true,
	})
	elapsed := time.Since(t0)
	if err != nil {
		t.Fatalf("Register async: %v", err)
	}
	if elapsed > 120*time.Millisecond {
		t.Fatalf("async Register should return immediately, took %v", elapsed)
	}

	// 2) ServeStream transparently fails over to healthy backup and returns exact bytes.
	rec := requestStream(e, resp.StreamPath, "bytes=0-4095")
	if rec.Code != http.StatusPartialContent {
		t.Fatalf("ServeStream failover got %d want 206", rec.Code)
	}
	if !bytes.Equal(rec.Body.Bytes(), data[:4096]) {
		t.Fatalf("ServeStream failover byte mismatch")
	}
	waitForPrefetchIdle(t, e, 3*time.Second)

	// Dead primary was tried once + 1 EOF retry = 2 hits.
	if got := deadHits.Load(); got != 2 {
		t.Fatalf("expected dead primary tried 2 times (initial + 1 EOF retry), got %d", got)
	}

	// Verify healthy backup URL was persisted in entry metadata.
	e.mu.Lock()
	persistedURL := e.entries[resp.ID].meta.URL
	e.mu.Unlock()
	if persistedURL != "http://healthy-backup.cdn.example/pv/tok/movie.mp4" {
		t.Fatalf("expected healthy URL persisted, got %q", persistedURL)
	}

	// 3) Cold subsequent chunk (chunk 9) hits healthy backup directly and NEVER re-hits dead primary.
	deadHitsBefore := deadHits.Load()
	c9Start := 9 * ChunkSize
	c9End := c9Start + 1023
	rec3 := requestStream(e, resp.StreamPath, fmt.Sprintf("bytes=%d-%d", c9Start, c9End))
	if rec3.Code != http.StatusPartialContent {
		t.Fatalf("chunk 9 got %d want 206", rec3.Code)
	}
	if !bytes.Equal(rec3.Body.Bytes(), data[c9Start:c9End+1]) {
		t.Fatalf("chunk 9 byte mismatch")
	}
	waitForPrefetchIdle(t, e, 3*time.Second)

	if got := deadHits.Load() - deadHitsBefore; got != 0 {
		t.Fatalf("dead primary must not be hit for subsequent chunks, got %d extra hits", got)
	}
	if got := backup.getChunkReqs(9); got != 1 {
		t.Fatalf("expected backup chunk 9 reqs=1, got %d", got)
	}
}

func TestDownloadChunkRetriesOnceOnEOF(t *testing.T) {
	total := int(11*ChunkSize) + 2048
	data := makeDeterministicData(total)

	var c9Attempts atomic.Int32
	client := &http.Client{
		Transport: roundTripFunc(func(r *http.Request) (*http.Response, error) {
			rng := r.Header.Get("Range")
			start, end, _, err := parseRequestRange(rng, int64(total))
			if err != nil {
				return nil, err
			}
			chunkIdx := start / ChunkSize
			if chunkIdx == 9 && c9Attempts.Add(1) == 1 {
				return nil, io.EOF
			}
			hdr := make(http.Header)
			hdr.Set("Content-Type", "video/mp4")
			hdr.Set("Accept-Ranges", "bytes")
			hdr.Set("Content-Range", fmt.Sprintf("bytes %d-%d/%d", start, end, total))
			return &http.Response{
				StatusCode:    http.StatusPartialContent,
				Header:        hdr,
				ContentLength: end - start + 1,
				Body:          io.NopCloser(bytes.NewReader(data[start : end+1])),
			}, nil
		}),
	}

	e, err := NewEngine(t.TempDir(), 64*1024*1024, "retry-tok", client)
	if err != nil {
		t.Fatalf("NewEngine: %v", err)
	}
	defer e.Close()
	e.fullPrefetchLimit = 4 * ChunkSize

	resp, err := e.Register(RegisterReq{URL: "https://cdn.example.org/retry.mp4"})
	if err != nil {
		t.Fatalf("Register: %v", err)
	}
	waitForPrefetchIdle(t, e, 3*time.Second)

	c9Start := 9 * ChunkSize
	c9End := c9Start + 511
	rec := requestStream(e, resp.StreamPath, fmt.Sprintf("bytes=%d-%d", c9Start, c9End))
	if rec.Code != http.StatusPartialContent {
		t.Fatalf("chunk 9 retry got %d want 206", rec.Code)
	}
	if !bytes.Equal(rec.Body.Bytes(), data[c9Start:c9End+1]) {
		t.Fatalf("chunk 9 retry body mismatch")
	}
	if got := c9Attempts.Load(); got != 2 {
		t.Fatalf("expected 2 attempts for chunk 9 (EOF + retry), got %d", got)
	}
}

func TestFullPrefetchAllChunks512KB(t *testing.T) {
	if ChunkSize != 512*1024 {
		t.Fatalf("expected ChunkSize=512KiB, got %d", ChunkSize)
	}
	// 12 chunks (~6 MiB) under default 128 MiB full-prefetch threshold.
	total := int(11*ChunkSize) + 12345
	data := makeDeterministicData(total)

	var inFlight atomic.Int32
	var maxInFlight atomic.Int32
	var mu sync.Mutex
	var reqCount int64

	client := &http.Client{
		Transport: roundTripFunc(func(r *http.Request) (*http.Response, error) {
			cur := inFlight.Add(1)
			for {
				prev := maxInFlight.Load()
				if cur <= prev || maxInFlight.CompareAndSwap(prev, cur) {
					break
				}
			}
			defer inFlight.Add(-1)

			mu.Lock()
			reqCount++
			mu.Unlock()

			start, end, _, err := parseRequestRange(r.Header.Get("Range"), int64(total))
			if err != nil {
				return nil, err
			}
			time.Sleep(15 * time.Millisecond)

			hdr := make(http.Header)
			hdr.Set("Content-Type", "video/mp4")
			hdr.Set("Accept-Ranges", "bytes")
			hdr.Set("Content-Range", fmt.Sprintf("bytes %d-%d/%d", start, end, total))
			return &http.Response{
				StatusCode:    http.StatusPartialContent,
				Header:        hdr,
				ContentLength: end - start + 1,
				Body:          io.NopCloser(bytes.NewReader(data[start : end+1])),
			}, nil
		}),
	}

	e, err := NewEngine(t.TempDir(), 64*1024*1024, "full-tok", client)
	if err != nil {
		t.Fatalf("NewEngine: %v", err)
	}
	defer e.Close()

	resp, err := e.Register(RegisterReq{URL: "https://cdn.example.org/trailer.mp4"})
	if err != nil {
		t.Fatalf("Register: %v", err)
	}
	waitForPrefetchIdle(t, e, 5*time.Second)

	st := e.Stats()
	if st.DiskBytes != int64(total) {
		t.Fatalf("expected full file cached (%d bytes), got %d", total, st.DiskBytes)
	}
	if peak := maxInFlight.Load(); peak < 2 || peak > maxPerEntryPrefetch {
		t.Fatalf("expected per-entry concurrent prefetch between 2 and %d, got peak=%d", maxPerEntryPrefetch, peak)
	}

	// Seeking to any chunk must incur strictly 0 upstream requests.
	mu.Lock()
	before := reqCount
	mu.Unlock()
	for chunkIdx := int64(0); chunkIdx < 12; chunkIdx++ {
		s := chunkIdx * ChunkSize
		en := s + 1023
		if en >= int64(total) {
			en = int64(total) - 1
		}
		rec := requestStream(e, resp.StreamPath, fmt.Sprintf("bytes=%d-%d", s, en))
		if rec.Code != http.StatusPartialContent || !bytes.Equal(rec.Body.Bytes(), data[s:en+1]) {
			t.Fatalf("seek chunk %d failed", chunkIdx)
		}
	}
	mu.Lock()
	after := reqCount
	mu.Unlock()
	if after != before {
		t.Fatalf("expected 0 upstream requests across full-file seeks, got %d", after-before)
	}
}

func TestStreamThroughWhileCaching(t *testing.T) {
	total := int(11*ChunkSize) + 4096
	data := makeDeterministicData(total)

	firstSliceSent := make(chan struct{})
	releaseTail := make(chan struct{})
	var upstreamHits atomic.Int64

	server := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		start, end, isRange, err := parseRequestRange(r.Header.Get("Range"), int64(total))
		if err != nil || !isRange {
			http.Error(w, "bad range", http.StatusRequestedRangeNotSatisfiable)
			return
		}
		chunkIdx := start / ChunkSize
		w.Header().Set("Accept-Ranges", "bytes")
		w.Header().Set("Content-Type", "video/mp4")
		w.Header().Set("Content-Range", fmt.Sprintf("bytes %d-%d/%d", start, end, total))
		w.Header().Set("Content-Length", strconv.FormatInt(end-start+1, 10))
		w.WriteHeader(http.StatusPartialContent)

		if chunkIdx != 9 {
			_, _ = w.Write(data[start : end+1])
			return
		}

		upstreamHits.Add(1)
		flusher, _ := w.(http.Flusher)
		split := start + 32*1024
		_, _ = w.Write(data[start:split])
		if flusher != nil {
			flusher.Flush()
		}
		select {
		case <-firstSliceSent:
		default:
			close(firstSliceSent)
		}

		// Hold remaining 480KB until client verifies first 32KB already arrived!
		select {
		case <-releaseTail:
		case <-r.Context().Done():
			return
		}
		_, _ = w.Write(data[split : end+1])
		if flusher != nil {
			flusher.Flush()
		}
	}))
	defer server.Close()

	e, err := NewEngine(t.TempDir(), 64*1024*1024, "stream-tok", server.Client())
	if err != nil {
		t.Fatalf("NewEngine: %v", err)
	}
	defer e.Close()
	e.fullPrefetchLimit = 4 * ChunkSize

	resp, err := e.Register(RegisterReq{URL: server.URL + "/slow-chunk.mp4"})
	if err != nil {
		t.Fatalf("Register: %v", err)
	}
	waitForPrefetchIdle(t, e, 3*time.Second)

	// Start a real HTTP streaming request via httptest.NewServer wrapping ServeStream.
	localSrv := httptest.NewServer(http.HandlerFunc(e.ServeStream))
	defer localSrv.Close()

	c9Start := 9 * ChunkSize
	c9End := c9Start + ChunkSize - 1
	req, _ := http.NewRequest(http.MethodGet, localSrv.URL+resp.StreamPath, nil)
	req.Header.Set("Range", fmt.Sprintf("bytes=%d-%d", c9Start, c9End))

	httpResp, err := localSrv.Client().Do(req)
	if err != nil {
		t.Fatalf("GET stream: %v", err)
	}
	defer httpResp.Body.Close()

	if httpResp.StatusCode != http.StatusPartialContent {
		t.Fatalf("status got %d want 206", httpResp.StatusCode)
	}

	// Read first 32KB BEFORE releaseTail is closed (proves true stream-through, not wait-for-full-512KB!).
	first32 := make([]byte, 32*1024)
	readDone := make(chan error, 1)
	go func() {
		_, rerr := io.ReadFull(httpResp.Body, first32)
		readDone <- rerr
	}()

	select {
	case err := <-readDone:
		if err != nil {
			t.Fatalf("early 32KB read failed: %v", err)
		}
	case <-time.After(2 * time.Second):
		close(releaseTail)
		t.Fatalf("stream-through stalled: did not receive first 32KB before full 512KB finished")
	}

	if !bytes.Equal(first32, data[c9Start:c9Start+32*1024]) {
		close(releaseTail)
		t.Fatalf("first 32KB mismatch")
	}

	// Release remaining 480KB and verify full chunk matches and commits atomically.
	close(releaseTail)
	rest, err := io.ReadAll(httpResp.Body)
	if err != nil {
		t.Fatalf("read remaining chunk: %v", err)
	}
	full := append(first32, rest...)
	if !bytes.Equal(full, data[c9Start:c9End+1]) {
		t.Fatalf("full streamed chunk mismatch: got len %d want %d", len(full), ChunkSize)
	}
	waitForPrefetchIdle(t, e, 3*time.Second)

	// Confirm chunk 9 is now cached on disk (0 extra upstream requests).
	hitsBefore := upstreamHits.Load()
	rec2 := requestStream(e, resp.StreamPath, fmt.Sprintf("bytes=%d-%d", c9Start, c9Start+4095))
	if rec2.Code != http.StatusPartialContent || !bytes.Equal(rec2.Body.Bytes(), data[c9Start:c9Start+4096]) {
		t.Fatalf("cached re-read of chunk 9 failed")
	}
	if got := upstreamHits.Load() - hitsBefore; got != 0 {
		t.Fatalf("expected 0 upstream hits on cached chunk 9 re-read, got %d", got)
	}
}

func TestStreamThroughCancelCleansTempFile(t *testing.T) {
	total := int(11*ChunkSize) + 2048
	data := makeDeterministicData(total)

	releaseTail := make(chan struct{})
	server := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		start, end, isRange, err := parseRequestRange(r.Header.Get("Range"), int64(total))
		if err != nil || !isRange {
			http.Error(w, "bad range", http.StatusRequestedRangeNotSatisfiable)
			return
		}
		chunkIdx := start / ChunkSize
		w.Header().Set("Accept-Ranges", "bytes")
		w.Header().Set("Content-Type", "video/mp4")
		w.Header().Set("Content-Range", fmt.Sprintf("bytes %d-%d/%d", start, end, total))
		w.Header().Set("Content-Length", strconv.FormatInt(end-start+1, 10))
		w.WriteHeader(http.StatusPartialContent)
		if chunkIdx != 9 {
			_, _ = w.Write(data[start : end+1])
			return
		}
		flusher, _ := w.(http.Flusher)
		_, _ = w.Write(data[start : start+32*1024])
		if flusher != nil {
			flusher.Flush()
		}
		select {
		case <-releaseTail:
		case <-r.Context().Done():
		}
	}))
	defer server.Close()
	defer close(releaseTail)

	e, err := NewEngine(t.TempDir(), 64*1024*1024, "cancel-tmp-tok", server.Client())
	if err != nil {
		t.Fatalf("NewEngine: %v", err)
	}
	defer e.Close()
	e.fullPrefetchLimit = 4 * ChunkSize

	resp, err := e.Register(RegisterReq{URL: server.URL + "/abort.mp4"})
	if err != nil {
		t.Fatalf("Register: %v", err)
	}
	waitForPrefetchIdle(t, e, 3*time.Second)

	localSrv := httptest.NewServer(http.HandlerFunc(e.ServeStream))
	defer localSrv.Close()

	ctx, cancel := context.WithCancel(context.Background())
	c9Start := 9 * ChunkSize
	req, _ := http.NewRequestWithContext(ctx, http.MethodGet, localSrv.URL+resp.StreamPath, nil)
	req.Header.Set("Range", fmt.Sprintf("bytes=%d-%d", c9Start, c9Start+ChunkSize-1))
	httpResp, err := localSrv.Client().Do(req)
	if err != nil {
		t.Fatalf("GET stream: %v", err)
	}
	buf := make([]byte, 32*1024)
	if _, err := io.ReadFull(httpResp.Body, buf); err != nil {
		t.Fatalf("read first 32KB: %v", err)
	}
	cancel()
	_ = httpResp.Body.Close()

	deadline := time.Now().Add(2 * time.Second)
	for time.Now().Before(deadline) {
		files, _ := os.ReadDir(e.entryDir(resp.ID))
		leftover := false
		for _, f := range files {
			if strings.HasPrefix(f.Name(), ".tmp-") || f.Name() == "chunk_9.bin" {
				leftover = true
				break
			}
		}
		if !leftover {
			return
		}
		time.Sleep(15 * time.Millisecond)
	}
	t.Fatalf("expected temp file and partial chunk_9.bin cleaned up after client cancel")
}

func TestLegacyChunkSizeMetaPurged(t *testing.T) {
	cacheDir := t.TempDir()

	// 1) Legacy dir with missing chunkSize field.
	legacyMissingID := "1111111111111111"
	legacyMissingDir := filepath.Join(cacheDir, legacyMissingID)
	if err := os.MkdirAll(legacyMissingDir, 0o755); err != nil {
		t.Fatalf("mkdir legacyMissing: %v", err)
	}
	missingRaw, _ := json.Marshal(map[string]any{
		"id":           legacyMissingID,
		"url":          "https://cdn.example.org/old-missing.mp4",
		"totalSize":    4 * 1024 * 1024,
		"acceptRanges": true,
		"probed":       true,
	})
	_ = os.WriteFile(filepath.Join(legacyMissingDir, metaFileName), missingRaw, 0o644)
	_ = os.WriteFile(filepath.Join(legacyMissingDir, "chunk_0.bin"), make([]byte, 2*1024*1024), 0o644)

	// 2) Legacy dir with old 2 MiB chunkSize.
	legacy2MBID := "2222222222222222"
	legacy2MBDir := filepath.Join(cacheDir, legacy2MBID)
	if err := os.MkdirAll(legacy2MBDir, 0o755); err != nil {
		t.Fatalf("mkdir legacy2MB: %v", err)
	}
	old2MBRaw, _ := json.Marshal(entryMeta{
		ID:           legacy2MBID,
		URL:          "https://cdn.example.org/old-2mb.mp4",
		ChunkSize:    2 * 1024 * 1024,
		TotalSize:    4 * 1024 * 1024,
		AcceptRanges: true,
		Probed:       true,
	})
	_ = os.WriteFile(filepath.Join(legacy2MBDir, metaFileName), old2MBRaw, 0o644)
	_ = os.WriteFile(filepath.Join(legacy2MBDir, "chunk_0.bin"), make([]byte, 2*1024*1024), 0o644)

	// 3) Valid dir matching current 512 KiB ChunkSize.
	validID := "3333333333333333"
	validDir := filepath.Join(cacheDir, validID)
	if err := os.MkdirAll(validDir, 0o755); err != nil {
		t.Fatalf("mkdir valid: %v", err)
	}
	validRaw, _ := json.Marshal(entryMeta{
		ID:           validID,
		URL:          "https://cdn.example.org/new-512k.mp4",
		ChunkSize:    ChunkSize,
		TotalSize:    ChunkSize,
		AcceptRanges: true,
		Probed:       true,
	})
	_ = os.WriteFile(filepath.Join(validDir, metaFileName), validRaw, 0o644)
	_ = os.WriteFile(filepath.Join(validDir, "chunk_0.bin"), makeDeterministicData(int(ChunkSize)), 0o644)

	e, err := NewEngine(cacheDir, 64*1024*1024, "tok", nil)
	if err != nil {
		t.Fatalf("NewEngine: %v", err)
	}
	defer e.Close()

	if _, err := os.Stat(legacyMissingDir); !os.IsNotExist(err) {
		t.Fatalf("expected legacy missing-chunkSize dir removed, stat err=%v", err)
	}
	if _, err := os.Stat(legacy2MBDir); !os.IsNotExist(err) {
		t.Fatalf("expected legacy 2MB dir removed, stat err=%v", err)
	}
	st := e.Stats()
	if st.Entries != 1 || st.DiskBytes != ChunkSize {
		t.Fatalf("expected only valid 512KB entry retained, got %+v", st)
	}
}

func TestSeekPriorityBoostFrontInsert(t *testing.T) {
	e := &Engine{
		queued:      make(map[string]struct{}),
		runningByID: make(map[string]int),
	}
	e.poolCond = sync.NewCond(&e.poolMu)

	ctx := context.Background()
	e.enqueuePrefetchPriority("vid1", []int64{1, 2, 3, 4, 5, 6, 7, 8, 9, 10}, 1, ctx, false)
	// Seek jumps to chunk 7 -> promote [8, 9, 10] from tail to very front.
	e.enqueuePrefetchPriority("vid1", []int64{8, 9, 10}, 1, ctx, true)

	got := make([]int64, len(e.pending))
	for i, job := range e.pending {
		got[i] = job.chunkIdx
	}
	want := []int64{8, 9, 10, 1, 2, 3, 4, 5, 6, 7}
	if len(got) != len(want) {
		t.Fatalf("len got %d want %d: %v", len(got), len(want), got)
	}
	for i := range want {
		if got[i] != want[i] {
			t.Fatalf("pending[%d] got %d want %d (full=%v)", i, got[i], want[i], got)
		}
	}
}
