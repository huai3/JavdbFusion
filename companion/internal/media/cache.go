package media

import (
	"context"
	"crypto/hmac"
	"crypto/sha256"
	"encoding/hex"
	"encoding/json"
	"errors"
	"fmt"
	"io"
	"log"
	"net"
	"net/http"
	"net/netip"
	"net/url"
	"os"
	"path/filepath"
	"sort"
	"strconv"
	"strings"
	"sync"
	"sync/atomic"
	"time"
)

const (
	// ChunkSize is the fixed disk cache shard size (512 KiB).
	ChunkSize int64 = 512 * 1024

	streamSigTTL               = 6 * time.Hour
	maxPrefetchWorkers         = 6
	maxPerEntryPrefetch        = 4
	maxFullPrefetchSize  int64 = 128 * 1024 * 1024 // 128 MiB
	largeInitialPrefetch       = 7                 // chunks 1..7 (+ chunk 0 from probe = 4 MiB) + lastChunk
	seekAheadChunks            = 8                 // 8 * 512 KiB = 4 MiB ahead
	streamThroughBufSize       = 32 * 1024         // 32 KiB stream-through read buffer
	defaultMaxBytes            = 1024 * 1024 * 1024 // 1 GiB
	defaultContentType         = "video/mp4"
	defaultDMMReferer          = "https://www.dmm.co.jp/"
	defaultUserAgent           = "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36"
	metaFileName               = "meta.json"
	chunkFetchTimeout          = 15 * time.Second
	probeTimeout               = 15 * time.Second
	maxCandidateURLs           = 8
	retryBackoff               = 120 * time.Millisecond
)

var (
	errInvalidURL     = errors.New("media: invalid video URL")
	errEngineClosed   = errors.New("media: cache engine closed")
	errInvalidRange   = errors.New("media: unsatisfiable byte range")
	errEntryNotFound  = errors.New("media: entry not found")
	errEntryEvicted   = errors.New("media: entry purged or evicted")
	errUpstreamStatus = errors.New("media: unexpected upstream status")
)

// RegisterReq describes a remote video to register for cached range streaming.
type RegisterReq struct {
	URL          string   `json:"url"`
	FallbackURLs []string `json:"fallbackUrls,omitempty"`
	Referer      string   `json:"referer"`
	UserAgent    string   `json:"userAgent"`
	Code         string   `json:"code"`
	Async        bool     `json:"async,omitempty"`
}

// RegisterResp returns the signed local stream path and cache status for a video.
type RegisterResp struct {
	ID          string `json:"id"`
	StreamPath  string `json:"streamPath"`
	CachedBytes int64  `json:"cachedBytes"`
	TotalSize   int64  `json:"totalSize"`
	Ready       bool   `json:"ready"`
}

// Stats reports cache usage and runtime counters.
type Stats struct {
	Entries         int   `json:"entries"`
	DiskBytes       int64 `json:"diskBytes"`
	MaxBytes        int64 `json:"maxBytes"`
	Hits            int64 `json:"hits"`
	Misses          int64 `json:"misses"`
	PrefetchRunning int   `json:"prefetchRunning"`
}

// EntryInfo summarizes a single cached video for the Web UI.
type EntryInfo struct {
	ID           string `json:"id"`
	Code         string `json:"code"`
	Host         string `json:"host"`
	TotalSize    int64  `json:"totalSize"`
	CachedBytes  int64  `json:"cachedBytes"`
	CachedChunks int    `json:"cachedChunks"`
	TotalChunks  int64  `json:"totalChunks"`
	LastAccess   int64  `json:"lastAccess"`
	StreamPath   string `json:"streamPath"`
}

type entryMeta struct {
	ID           string   `json:"id"`
	URL          string   `json:"url"`
	FallbackURLs []string `json:"fallbackUrls,omitempty"`
	Referer      string   `json:"referer"`
	UserAgent    string   `json:"userAgent"`
	Code         string   `json:"code,omitempty"`
	ChunkSize    int64    `json:"chunkSize,omitempty"`
	TotalSize    int64    `json:"totalSize"`
	ContentType  string   `json:"contentType"`
	AcceptRanges bool     `json:"acceptRanges"`
	Probed       bool     `json:"probed"`
	LastAccess   int64    `json:"lastAccess"`
}

type entry struct {
	id          string
	meta        entryMeta
	chunks      map[int64]int64 // chunkIdx -> size in bytes
	cachedBytes int64
	active      int // protected by Engine.mu
}

type prefetchJob struct {
	id       string
	chunkIdx int64
	gen      uint64
	ctx      context.Context
}

type sfCall struct {
	done    chan struct{}
	size    int64
	err     error
	waiters atomic.Int32
	aborted bool // protected by Engine.sfMu
}

type probeCall struct {
	done chan struct{}
	resp RegisterResp
	err  error
}

// Engine manages a disk-backed, range-sharded HTTP video cache with smart prefetching.
type Engine struct {
	cacheDir          string
	maxBytes          int64
	fullPrefetchLimit int64
	token             string
	client            *http.Client

	ctx    context.Context
	cancel context.CancelFunc

	mu          sync.Mutex
	entries     map[string]*entry
	diskBytes   int64
	gen         uint64
	accessSeq   int64
	batchCtx    context.Context
	batchCancel context.CancelFunc
	closed      bool

	sfMu    sync.Mutex
	flights map[string]*sfCall

	probeMu sync.Mutex
	probes  map[string]*probeCall

	poolMu      sync.Mutex
	poolCond    *sync.Cond
	pending     []prefetchJob
	queued      map[string]struct{}
	running     int
	runningByID map[string]int
	poolClosed  bool
	wg          sync.WaitGroup

	hits            atomic.Int64
	misses          atomic.Int64
	prefetchRunning atomic.Int32
}

// NewEngine creates (or restores from disk) a range-chunked media cache engine.
func NewEngine(cacheDir string, maxBytes int64, token string, client *http.Client) (*Engine, error) {
	if cacheDir == "" {
		return nil, errors.New("media: cacheDir must not be empty")
	}
	if maxBytes <= 0 {
		maxBytes = defaultMaxBytes
	}
	if err := os.MkdirAll(cacheDir, 0o755); err != nil {
		return nil, fmt.Errorf("media: create cacheDir: %w", err)
	}
	if client == nil {
		client = &http.Client{
			Transport: &http.Transport{
				MaxIdleConns:          64,
				MaxIdleConnsPerHost:   16,
				IdleConnTimeout:       90 * time.Second,
				TLSHandshakeTimeout:   10 * time.Second,
				ResponseHeaderTimeout: 20 * time.Second,
			},
		}
	}

	ctx, cancel := context.WithCancel(context.Background())
	batchCtx, batchCancel := context.WithCancel(ctx)

	e := &Engine{
		cacheDir:          cacheDir,
		maxBytes:          maxBytes,
		fullPrefetchLimit: maxFullPrefetchSize,
		token:             token,
		client:            client,
		ctx:               ctx,
		cancel:            cancel,
		entries:           make(map[string]*entry),
		batchCtx:          batchCtx,
		batchCancel:       batchCancel,
		flights:           make(map[string]*sfCall),
		probes:            make(map[string]*probeCall),
		queued:            make(map[string]struct{}),
		runningByID:       make(map[string]int),
	}
	e.poolCond = sync.NewCond(&e.poolMu)

	if err := e.loadFromDisk(); err != nil {
		cancel()
		batchCancel()
		return nil, err
	}
	e.evictLRU("")

	for i := 0; i < maxPrefetchWorkers; i++ {
		e.wg.Add(1)
		go e.prefetchWorker()
	}

	return e, nil
}

// Register probes (if needed), caches chunk 0, schedules smart prefetching,
// and returns an HMAC-signed streaming path.
func (e *Engine) Register(req RegisterReq) (RegisterResp, error) {
	normURL, host, err := normalizeVideoURL(req.URL)
	if err != nil {
		return RegisterResp{}, err
	}
	id := computeID(normURL)

	referer := strings.TrimSpace(req.Referer)
	if referer == "" && isDMMHost(host) {
		referer = defaultDMMReferer
	}
	userAgent := strings.TrimSpace(req.UserAgent)
	if userAgent == "" {
		userAgent = defaultUserAgent
	}
	code := strings.TrimSpace(req.Code)
	fallbacks := sanitizeFallbackURLs(req.FallbackURLs)

	e.mu.Lock()
	if e.closed {
		e.mu.Unlock()
		return RegisterResp{}, errEngineClosed
	}
	if ent, ok := e.entries[id]; ok {
		changed := false
		if referer != "" && (ent.meta.Referer == "" || strings.TrimSpace(req.Referer) != "") {
			if ent.meta.Referer != referer {
				ent.meta.Referer = referer
				changed = true
			}
		}
		if userAgent != "" && (ent.meta.UserAgent == "" || strings.TrimSpace(req.UserAgent) != "") {
			if ent.meta.UserAgent != userAgent {
				ent.meta.UserAgent = userAgent
				changed = true
			}
		}
		if code != "" && ent.meta.Code != code {
			ent.meta.Code = code
			changed = true
		}
		if ent.meta.Probed {
			ent.meta.LastAccess = e.nextAccessLocked()
			metaCopy := ent.meta
			cached := ent.cachedBytes
			total := ent.meta.TotalSize
			acceptRanges := ent.meta.AcceptRanges
			gen := e.gen
			batchCtx := e.batchCtx
			var prefetchList []int64
			if acceptRanges && total > 0 {
				prefetchList = e.missingInitialPrefetchLocked(ent)
			}
			e.mu.Unlock()

			if changed {
				_ = e.saveMeta(metaCopy)
			}
			if len(prefetchList) > 0 {
				e.enqueuePrefetch(id, prefetchList, gen, batchCtx)
			}
			return RegisterResp{
				ID:          id,
				StreamPath:  e.signStreamPath(id),
				CachedBytes: cached,
				TotalSize:   total,
				Ready:       true,
			}, nil
		}
	}
	if req.Async {
		ent := e.entries[id]
		if ent == nil {
			ent = &entry{
				id:     id,
				chunks: make(map[int64]int64),
				meta: entryMeta{
					ID:           id,
					URL:          normURL,
					FallbackURLs: append([]string(nil), fallbacks...),
					Referer:      referer,
					UserAgent:    userAgent,
					Code:         code,
					ChunkSize:    ChunkSize,
					Probed:       false,
					LastAccess:   e.nextAccessLocked(),
				},
			}
			e.entries[id] = ent
		} else {
			if len(fallbacks) > 0 {
				ent.meta.FallbackURLs = append([]string(nil), fallbacks...)
			}
			ent.meta.LastAccess = e.nextAccessLocked()
		}
		probeFallbacks := append([]string(nil), ent.meta.FallbackURLs...)
		e.mu.Unlock()

		e.startProbeBackground(id, normURL, probeFallbacks, referer, userAgent, code)
		return RegisterResp{
			ID:          id,
			StreamPath:  e.signStreamPath(id),
			CachedBytes: 0,
			TotalSize:   0,
			Ready:       false,
		}, nil
	}
	e.mu.Unlock()

	return e.runProbeSingleflight(e.ctx, id, normURL, fallbacks, referer, userAgent, code)
}

func (e *Engine) startProbeBackground(id, normURL string, fallbacks []string, referer, userAgent, code string) {
	e.probeMu.Lock()
	if _, exists := e.probes[id]; exists {
		e.probeMu.Unlock()
		return
	}
	e.mu.Lock()
	if e.closed {
		e.mu.Unlock()
		e.probeMu.Unlock()
		return
	}
	e.wg.Add(1)
	e.mu.Unlock()
	call := &probeCall{done: make(chan struct{})}
	e.probes[id] = call
	e.probeMu.Unlock()

	fbCopy := append([]string(nil), fallbacks...)
	go func() {
		defer e.wg.Done()
		resp, err := e.probeAndSeed(id, normURL, fbCopy, referer, userAgent, code)
		call.resp = resp
		call.err = err
		close(call.done)

		e.probeMu.Lock()
		if e.probes[id] == call {
			delete(e.probes, id)
		}
		e.probeMu.Unlock()
	}()
}

func (e *Engine) runProbeSingleflight(ctx context.Context, id, normURL string, fallbacks []string, referer, userAgent, code string) (RegisterResp, error) {
	e.probeMu.Lock()
	if call, ok := e.probes[id]; ok {
		e.probeMu.Unlock()
		select {
		case <-call.done:
			return call.resp, call.err
		case <-ctx.Done():
			return RegisterResp{}, ctx.Err()
		case <-e.ctx.Done():
			return RegisterResp{}, errEngineClosed
		}
	}
	call := &probeCall{done: make(chan struct{})}
	e.probes[id] = call
	e.probeMu.Unlock()

	resp, err := e.probeAndSeed(id, normURL, fallbacks, referer, userAgent, code)
	call.resp = resp
	call.err = err
	close(call.done)

	e.probeMu.Lock()
	if e.probes[id] == call {
		delete(e.probes, id)
	}
	e.probeMu.Unlock()

	return resp, err
}

func (e *Engine) ensureProbed(ctx context.Context, ent *entry, meta entryMeta) (entryMeta, error) {
	if meta.Probed {
		return meta, nil
	}
	if _, err := e.runProbeSingleflight(ctx, meta.ID, meta.URL, meta.FallbackURLs, meta.Referer, meta.UserAgent, meta.Code); err != nil {
		return entryMeta{}, err
	}
	e.mu.Lock()
	updated := ent.meta
	e.mu.Unlock()
	if !updated.Probed {
		return entryMeta{}, errEntryEvicted
	}
	return updated, nil
}

func (e *Engine) probeAndSeed(id, normURL string, fallbacks []string, referer, userAgent, code string) (RegisterResp, error) {
	e.mu.Lock()
	if e.closed {
		e.mu.Unlock()
		return RegisterResp{}, errEngineClosed
	}
	startGen := e.gen
	parentCtx := e.ctx
	e.mu.Unlock()

	ctx, cancel := context.WithTimeout(parentCtx, probeTimeout)
	defer cancel()

	cleanedFallbacks := sanitizeFallbackURLs(fallbacks)
	candidates := buildCandidateURLs(normURL, cleanedFallbacks)
	if len(candidates) == 0 {
		return RegisterResp{}, errInvalidURL
	}

	var lastErr error
	for idx, candURL := range candidates {
		if parentCtx.Err() != nil {
			return RegisterResp{}, errEngineClosed
		}
		if ctx.Err() != nil {
			if lastErr == nil {
				lastErr = ctx.Err()
			}
			break
		}

		resp, usedRef, err := e.tryProbeCandidate(ctx, id, candURL, cleanedFallbacks, referer, userAgent, code, startGen)
		if err == nil {
			if idx > 0 {
				log.Printf("[media] probe failover id=%s code=%s candidate=%d/%d host=%s", id, code, idx+1, len(candidates), safeHost(candURL))
			}
			_ = usedRef
			return resp, nil
		}
		if errors.Is(err, errEngineClosed) || errors.Is(err, errEntryEvicted) {
			return RegisterResp{}, err
		}
		lastErr = err
	}

	log.Printf("[media] probe failed id=%s code=%s tried=%d err=%v", id, code, len(candidates), lastErr)
	return RegisterResp{}, lastErr
}

func (e *Engine) tryProbeCandidate(
	ctx context.Context,
	id, candURL string,
	fallbacks []string,
	referer, userAgent, code string,
	startGen uint64,
) (RegisterResp, string, error) {
	attemptRef := referer
	httpResp, err := e.doProbeGET(ctx, candURL, attemptRef, userAgent)
	if err != nil {
		return RegisterResp{}, attemptRef, err
	}
	if httpResp.StatusCode == http.StatusForbidden && attemptRef != "" {
		httpResp.Body.Close()
		retryResp, rerr := e.doProbeGET(ctx, candURL, "", userAgent)
		if rerr != nil {
			return RegisterResp{}, attemptRef, fmt.Errorf("media: probe upstream retry: %w", rerr)
		}
		httpResp = retryResp
		attemptRef = ""
	}
	defer httpResp.Body.Close()

	contentType := normalizeContentType(httpResp.Header.Get("Content-Type"))

	switch httpResp.StatusCode {
	case http.StatusPartialContent:
		start, end, total, ok := parseContentRange(httpResp.Header.Get("Content-Range"))
		if !ok || start != 0 || total <= 0 || end < 0 || end >= total {
			// Fallback to non-range proxy if upstream returned an unparseable Content-Range.
			resp, err := e.registerNonRange(id, candURL, fallbacks, attemptRef, userAgent, code, contentType, 0, startGen)
			return resp, attemptRef, err
		}
		expected := end - start + 1
		dir := e.entryDir(id)
		if err := os.MkdirAll(dir, 0o755); err != nil {
			return RegisterResp{}, attemptRef, fmt.Errorf("media: create entry dir: %w", err)
		}

		// Write chunk 0 atomically while verifying exact size.
		chunkPath := e.chunkPath(id, 0)
		written, err := writeChunkAtomic(dir, chunkPath, httpResp.Body, expected, func() bool {
			e.mu.Lock()
			ok := !e.closed && e.gen == startGen
			e.mu.Unlock()
			return ok
		})
		if err != nil {
			return RegisterResp{}, attemptRef, err
		}

		e.mu.Lock()
		if e.closed {
			e.mu.Unlock()
			_ = os.Remove(chunkPath)
			return RegisterResp{}, attemptRef, errEngineClosed
		}
		if e.gen != startGen {
			e.mu.Unlock()
			_ = os.Remove(chunkPath)
			return RegisterResp{}, attemptRef, errEntryEvicted
		}

		ent := e.entries[id]
		if ent == nil {
			ent = &entry{
				id:     id,
				chunks: make(map[int64]int64),
			}
			e.entries[id] = ent
		}
		ent.meta = entryMeta{
			ID:           id,
			URL:          candURL,
			FallbackURLs: append([]string(nil), fallbacks...),
			Referer:      attemptRef,
			UserAgent:    userAgent,
			Code:         code,
			ChunkSize:    ChunkSize,
			TotalSize:    total,
			ContentType:  contentType,
			AcceptRanges: true,
			Probed:       true,
			LastAccess:   e.nextAccessLocked(),
		}
		e.recordChunkLocked(ent, 0, written)
		metaCopy := ent.meta
		cached := ent.cachedBytes
		batchCtx := e.batchCtx
		gen := e.gen
		prefetchList := e.missingInitialPrefetchLocked(ent)
		e.mu.Unlock()

		if err := e.saveMeta(metaCopy); err != nil {
			return RegisterResp{}, attemptRef, fmt.Errorf("media: save meta: %w", err)
		}
		e.evictLRU(id)

		if len(prefetchList) > 0 {
			e.enqueuePrefetch(id, prefetchList, gen, batchCtx)
		}

		return RegisterResp{
			ID:          id,
			StreamPath:  e.signStreamPath(id),
			CachedBytes: cached,
			TotalSize:   total,
			Ready:       true,
		}, attemptRef, nil

	case http.StatusOK:
		total := httpResp.ContentLength
		if total < 0 {
			total = 0
		}
		resp, err := e.registerNonRange(id, candURL, fallbacks, attemptRef, userAgent, code, contentType, total, startGen)
		return resp, attemptRef, err

	default:
		return RegisterResp{}, attemptRef, fmt.Errorf("%w: %d", errUpstreamStatus, httpResp.StatusCode)
	}
}

func (e *Engine) doProbeGET(ctx context.Context, targetURL, referer, userAgent string) (*http.Response, error) {
	var lastErr error
	for attempt := 0; attempt < 2; attempt++ {
		req, err := http.NewRequestWithContext(ctx, http.MethodGet, targetURL, nil)
		if err != nil {
			return nil, fmt.Errorf("media: build probe request: %w", err)
		}
		req.Header.Set("Range", fmt.Sprintf("bytes=0-%d", ChunkSize-1))
		if referer != "" {
			req.Header.Set("Referer", referer)
		}
		if userAgent != "" {
			req.Header.Set("User-Agent", userAgent)
		}

		resp, err := e.client.Do(req)
		if err == nil {
			return resp, nil
		}
		lastErr = err
		if attempt == 0 && ctx.Err() == nil && isRetryableNetErr(err) {
			if !sleepWithContext(ctx, retryBackoff) {
				return nil, fmt.Errorf("media: probe upstream: %w", ctx.Err())
			}
			continue
		}
		break
	}
	return nil, fmt.Errorf("media: probe upstream: %w", lastErr)
}

func (e *Engine) registerNonRange(
	id, normURL string,
	fallbacks []string,
	referer, userAgent, code, contentType string,
	total int64,
	startGen uint64,
) (RegisterResp, error) {
	e.mu.Lock()
	if e.closed {
		e.mu.Unlock()
		return RegisterResp{}, errEngineClosed
	}
	if e.gen != startGen {
		e.mu.Unlock()
		return RegisterResp{}, errEntryEvicted
	}
	ent := e.entries[id]
	if ent == nil {
		ent = &entry{
			id:     id,
			chunks: make(map[int64]int64),
		}
		e.entries[id] = ent
	}
	ent.meta = entryMeta{
		ID:           id,
		URL:          normURL,
		FallbackURLs: append([]string(nil), fallbacks...),
		Referer:      referer,
		UserAgent:    userAgent,
		Code:         code,
		ChunkSize:    ChunkSize,
		TotalSize:    total,
		ContentType:  contentType,
		AcceptRanges: false,
		Probed:       true,
		LastAccess:   e.nextAccessLocked(),
	}
	metaCopy := ent.meta
	e.mu.Unlock()

	if err := e.saveMeta(metaCopy); err != nil {
		return RegisterResp{}, fmt.Errorf("media: save meta: %w", err)
	}

	return RegisterResp{
		ID:          id,
		StreamPath:  e.signStreamPath(id),
		CachedBytes: 0,
		TotalSize:   total,
		Ready:       true,
	}, nil
}

// ServeStream serves an HMAC-verified byte-range stream from the sharded disk cache,
// fetching missing chunks on demand through singleflight and falling back to direct
// streaming when the origin does not support HTTP ranges.
func (e *Engine) ServeStream(w http.ResponseWriter, r *http.Request) {
	if r.Method != http.MethodGet && r.Method != http.MethodHead {
		http.Error(w, "method not allowed", http.StatusMethodNotAllowed)
		return
	}

	q := r.URL.Query()
	id := q.Get("id")
	expStr := q.Get("exp")
	sig := q.Get("sig")

	if !e.verifyStreamSignature(id, expStr, sig) {
		http.Error(w, "forbidden", http.StatusForbidden)
		return
	}

	ent, meta, ok := e.acquireEntry(id)
	if !ok {
		http.Error(w, "not found", http.StatusNotFound)
		return
	}
	defer e.releaseEntry(ent)

	if !meta.Probed {
		probedMeta, err := e.ensureProbed(r.Context(), ent, meta)
		if err != nil {
			if r.Context().Err() != nil {
				return
			}
			http.Error(w, "upstream probe failed", http.StatusBadGateway)
			return
		}
		meta = probedMeta
	}

	// Origin does not support HTTP Range requests: stream-proxy directly.
	if !meta.AcceptRanges || meta.TotalSize <= 0 {
		e.serveDirectProxy(w, r, meta)
		return
	}

	rangeHeader := r.Header.Get("Range")
	hasRange := false
	start := int64(0)
	end := meta.TotalSize - 1
	if rangeHeader != "" {
		s, en, isRange, err := parseRequestRange(rangeHeader, meta.TotalSize)
		if err != nil {
			w.Header().Set("Content-Range", fmt.Sprintf("bytes */%d", meta.TotalSize))
			http.Error(w, "range not satisfiable", http.StatusRequestedRangeNotSatisfiable)
			return
		}
		if isRange {
			hasRange = true
			start = s
			end = en
		}
	}

	length := end - start + 1
	contentType := meta.ContentType
	if contentType == "" {
		contentType = defaultContentType
	}

	if r.Method == http.MethodHead {
		w.Header().Set("Accept-Ranges", "bytes")
		w.Header().Set("Content-Type", contentType)
		w.Header().Set("Cache-Control", "private, max-age=3600")
		w.Header().Set("Content-Length", strconv.FormatInt(length, 10))
		if hasRange {
			w.Header().Set("Content-Range", fmt.Sprintf("bytes %d-%d/%d", start, end, meta.TotalSize))
			w.WriteHeader(http.StatusPartialContent)
		} else {
			w.WriteHeader(http.StatusOK)
		}
		return
	}

	startChunk := start / ChunkSize
	endChunk := end / ChunkSize
	flusher, _ := w.(http.Flusher)
	headersSent := false
	usedStreamThrough := false

	for chunkIdx := startChunk; chunkIdx <= endChunk; chunkIdx++ {
		if r.Context().Err() != nil {
			return
		}

		chunkStart := chunkIdx * ChunkSize
		expectedLen := expectedChunkSize(meta.TotalSize, chunkIdx)
		readOffset := int64(0)
		if chunkIdx == startChunk {
			readOffset = start - chunkStart
		}
		chunkEndInFile := expectedLen
		if chunkIdx == endChunk {
			chunkEndInFile = (end - chunkStart) + 1
		}
		toCopy := chunkEndInFile - readOffset
		if toCopy <= 0 {
			continue
		}

		f, err := e.openCachedChunk(ent, chunkIdx, expectedLen)
		if err == nil {
			e.hits.Add(1)
			if chunkIdx == startChunk {
				e.boostQueuedAhead(id, chunkIdx, meta.TotalSize)
			}
		} else {
			e.misses.Add(1)
			e.triggerMissPrefetch(id, chunkIdx, meta.TotalSize)

			if !usedStreamThrough {
				usedStreamThrough = true
				streamed, err := e.streamAndCacheChunk(
					r.Context(), w, flusher, &headersSent,
					hasRange, start, end, length, contentType,
					meta, chunkIdx, readOffset, toCopy,
				)
				if streamed {
					if err != nil {
						return
					}
					continue
				}
				if err != nil {
					if !headersSent {
						if r.Context().Err() != nil {
							return
						}
						http.Error(w, "upstream error", http.StatusBadGateway)
					}
					return
				}
				// Another flight already owns this chunk (or it just appeared on disk).
				f, err = e.openCachedChunk(ent, chunkIdx, expectedLen)
				if err != nil {
					if !headersSent {
						http.Error(w, "cache read error", http.StatusInternalServerError)
					}
					return
				}
			} else {
				if err := e.fetchChunkSingleflight(r.Context(), id, chunkIdx, meta, false); err != nil {
					if !headersSent {
						if r.Context().Err() != nil {
							return
						}
						http.Error(w, "upstream error", http.StatusBadGateway)
					}
					return
				}
				f, err = os.Open(e.chunkPath(id, chunkIdx))
				if err != nil {
					if !headersSent {
						http.Error(w, "cache read error", http.StatusInternalServerError)
					}
					return
				}
			}
		}

		if !headersSent {
			w.Header().Set("Accept-Ranges", "bytes")
			w.Header().Set("Content-Type", contentType)
			w.Header().Set("Cache-Control", "private, max-age=3600")
			w.Header().Set("Content-Length", strconv.FormatInt(length, 10))
			if hasRange {
				w.Header().Set("Content-Range", fmt.Sprintf("bytes %d-%d/%d", start, end, meta.TotalSize))
				w.WriteHeader(http.StatusPartialContent)
			} else {
				w.WriteHeader(http.StatusOK)
			}
			headersSent = true
		}

		if readOffset > 0 {
			if _, err := f.Seek(readOffset, io.SeekStart); err != nil {
				_ = f.Close()
				return
			}
		}
		_, copyErr := io.CopyN(w, f, toCopy)
		_ = f.Close()
		if copyErr != nil {
			return
		}
		if flusher != nil {
			flusher.Flush()
		}
	}
}

func (e *Engine) serveDirectProxy(w http.ResponseWriter, r *http.Request, meta entryMeta) {
	req, err := http.NewRequestWithContext(r.Context(), r.Method, meta.URL, nil)
	if err != nil {
		http.Error(w, "bad upstream url", http.StatusBadGateway)
		return
	}
	if meta.Referer != "" {
		req.Header.Set("Referer", meta.Referer)
	}
	if meta.UserAgent != "" {
		req.Header.Set("User-Agent", meta.UserAgent)
	}
	if rng := r.Header.Get("Range"); rng != "" {
		req.Header.Set("Range", rng)
	}

	resp, err := e.client.Do(req)
	if err != nil {
		if r.Context().Err() != nil {
			return
		}
		http.Error(w, "upstream error", http.StatusBadGateway)
		return
	}
	defer resp.Body.Close()

	ct := normalizeContentType(resp.Header.Get("Content-Type"))
	if ct == defaultContentType && meta.ContentType != "" {
		ct = meta.ContentType
	}
	w.Header().Set("Content-Type", ct)
	w.Header().Set("Cache-Control", "private, max-age=3600")
	if cl := resp.Header.Get("Content-Length"); cl != "" {
		w.Header().Set("Content-Length", cl)
	}
	if cr := resp.Header.Get("Content-Range"); cr != "" {
		w.Header().Set("Content-Range", cr)
	}
	if ar := resp.Header.Get("Accept-Ranges"); ar != "" {
		w.Header().Set("Accept-Ranges", ar)
	}
	w.WriteHeader(resp.StatusCode)
	if r.Method == http.MethodHead {
		return
	}
	_, _ = io.Copy(w, resp.Body)
}

func (e *Engine) openCachedChunk(ent *entry, chunkIdx, expectedLen int64) (*os.File, error) {
	e.mu.Lock()
	recordedSize, ok := ent.chunks[chunkIdx]
	e.mu.Unlock()
	if !ok || recordedSize != expectedLen {
		return nil, os.ErrNotExist
	}

	path := e.chunkPath(ent.id, chunkIdx)
	f, err := os.Open(path)
	if err != nil {
		e.dropChunkRecord(ent, chunkIdx)
		return nil, err
	}
	info, err := f.Stat()
	if err != nil || info.Size() != expectedLen {
		_ = f.Close()
		_ = os.Remove(path)
		e.dropChunkRecord(ent, chunkIdx)
		return nil, os.ErrNotExist
	}
	return f, nil
}

func (e *Engine) dropChunkRecord(ent *entry, chunkIdx int64) {
	e.mu.Lock()
	defer e.mu.Unlock()
	cur, ok := e.entries[ent.id]
	if !ok || cur != ent {
		return
	}
	if old, exists := cur.chunks[chunkIdx]; exists {
		delete(cur.chunks, chunkIdx)
		cur.cachedBytes -= old
		e.diskBytes -= old
		if cur.cachedBytes < 0 {
			cur.cachedBytes = 0
		}
		if e.diskBytes < 0 {
			e.diskBytes = 0
		}
	}
}

func (e *Engine) fetchChunkSingleflight(
	waitCtx context.Context,
	id string,
	chunkIdx int64,
	meta entryMeta,
	isPrefetch bool,
) error {
	key := fmt.Sprintf("%s:%d", id, chunkIdx)

	e.sfMu.Lock()
	if call, ok := e.flights[key]; ok {
		call.waiters.Add(1)
		e.sfMu.Unlock()
		defer call.waiters.Add(-1)
		select {
		case <-call.done:
			return call.err
		case <-waitCtx.Done():
			return waitCtx.Err()
		}
	}
	call := &sfCall{done: make(chan struct{})}
	e.flights[key] = call
	e.sfMu.Unlock()

	e.mu.Lock()
	startGen := e.gen
	parentCtx := e.ctx
	if isPrefetch {
		parentCtx = e.batchCtx
	}
	closed := e.closed
	e.mu.Unlock()

	var fetchErr error
	var fetchSize int64
	if closed {
		fetchErr = errEngineClosed
	} else {
		fetchSize, fetchErr = e.downloadChunk(parentCtx, id, chunkIdx, meta, startGen)
	}

	call.size = fetchSize
	call.err = fetchErr
	close(call.done)

	e.sfMu.Lock()
	if e.flights[key] == call {
		delete(e.flights, key)
	}
	e.sfMu.Unlock()

	return fetchErr
}

// streamAndCacheChunk fetches a missing chunk and streams bytes belonging to
// [readOffset, readOffset+toCopy) directly to w as 32KB slices arrive while
// simultaneously buffering the full chunk to a temp file for atomic commit.
// If another singleflight download for id:chunkIdx is already running, it waits
// for that flight instead of issuing a duplicate upstream request and returns
// streamed=false so the caller reads from disk cache.
func (e *Engine) streamAndCacheChunk(
	clientCtx context.Context,
	w http.ResponseWriter,
	flusher http.Flusher,
	headersSent *bool,
	hasRange bool,
	reqStart, reqEnd, reqLength int64,
	contentType string,
	meta entryMeta,
	chunkIdx, readOffset, toCopy int64,
) (streamed bool, retErr error) {
	id := meta.ID
	expectedLen := expectedChunkSize(meta.TotalSize, chunkIdx)
	if expectedLen <= 0 {
		return false, errInvalidRange
	}
	key := fmt.Sprintf("%s:%d", id, chunkIdx)

	e.sfMu.Lock()
	if existing, ok := e.flights[key]; ok {
		existing.waiters.Add(1)
		e.sfMu.Unlock()
		defer existing.waiters.Add(-1)
		select {
		case <-existing.done:
			return false, existing.err
		case <-clientCtx.Done():
			return false, clientCtx.Err()
		}
	}
	call := &sfCall{done: make(chan struct{})}
	e.flights[key] = call
	e.sfMu.Unlock()

	e.mu.Lock()
	startGen := e.gen
	parentCtx := e.ctx
	closed := e.closed
	e.mu.Unlock()

	var fetchSize int64
	var fetchErr error
	defer func() {
		call.size = fetchSize
		call.err = fetchErr
		close(call.done)
		e.sfMu.Lock()
		if e.flights[key] == call {
			delete(e.flights, key)
		}
		e.sfMu.Unlock()
	}()

	if closed {
		fetchErr = errEngineClosed
		return false, fetchErr
	}

	// Re-check disk cache after claiming singleflight slot.
	chunkPath := e.chunkPath(id, chunkIdx)
	if info, err := os.Stat(chunkPath); err == nil && info.Size() == expectedLen {
		if e.commitChunk(id, chunkIdx, info.Size(), startGen) {
			fetchSize = info.Size()
			return false, nil
		}
		fetchErr = errEntryEvicted
		return false, fetchErr
	}

	fetchCtx, fetchCancel := context.WithTimeout(parentCtx, chunkFetchTimeout)
	defer fetchCancel()

	// Abort the upstream fetch only if this client cancels AND no peers joined the flight.
	stopCancel := context.AfterFunc(clientCtx, func() {
		e.sfMu.Lock()
		if !call.aborted && call.waiters.Load() == 0 && e.flights[key] == call {
			call.aborted = true
			delete(e.flights, key)
			e.sfMu.Unlock()
			fetchCancel()
			return
		}
		e.sfMu.Unlock()
	})
	defer stopCancel()

	dir := e.entryDir(id)
	if err := os.MkdirAll(dir, 0o755); err != nil {
		fetchErr = fmt.Errorf("media: create entry dir: %w", err)
		return false, fetchErr
	}

	chunkStart := chunkIdx * ChunkSize
	chunkEnd := chunkStart + expectedLen - 1

	var resp *http.Response
	var lastErr error
	for attempt := 0; attempt < 2; attempt++ {
		req, err := http.NewRequestWithContext(fetchCtx, http.MethodGet, meta.URL, nil)
		if err != nil {
			fetchErr = fmt.Errorf("media: build chunk request: %w", err)
			return false, fetchErr
		}
		req.Header.Set("Range", fmt.Sprintf("bytes=%d-%d", chunkStart, chunkEnd))
		if meta.Referer != "" {
			req.Header.Set("Referer", meta.Referer)
		}
		if meta.UserAgent != "" {
			req.Header.Set("User-Agent", meta.UserAgent)
		}

		r, err := e.client.Do(req)
		if err == nil {
			resp = r
			lastErr = nil
			break
		}
		lastErr = fmt.Errorf("media: fetch chunk %d: %w", chunkIdx, err)
		if attempt == 0 && fetchCtx.Err() == nil && isRetryableNetErr(err) {
			if !sleepWithContext(fetchCtx, retryBackoff) {
				fetchErr = fmt.Errorf("media: fetch chunk %d: %w", chunkIdx, fetchCtx.Err())
				return false, fetchErr
			}
			continue
		}
		break
	}
	if lastErr != nil {
		fetchErr = lastErr
		return false, fetchErr
	}
	defer resp.Body.Close()

	if resp.StatusCode != http.StatusPartialContent {
		if resp.StatusCode == http.StatusOK && meta.TotalSize == expectedLen && chunkStart == 0 {
			// Acceptable when server sends 200 for a full single-chunk file.
		} else {
			fetchErr = fmt.Errorf("%w: chunk %d status %d", errUpstreamStatus, chunkIdx, resp.StatusCode)
			return false, fetchErr
		}
	}

	// Send response headers immediately upon receiving 206/200 so TTFB is minimal.
	clientGone := clientCtx.Err() != nil
	if !clientGone && !*headersSent {
		w.Header().Set("Accept-Ranges", "bytes")
		w.Header().Set("Content-Type", contentType)
		w.Header().Set("Cache-Control", "private, max-age=3600")
		w.Header().Set("Content-Length", strconv.FormatInt(reqLength, 10))
		if hasRange {
			w.Header().Set("Content-Range", fmt.Sprintf("bytes %d-%d/%d", reqStart, reqEnd, meta.TotalSize))
			w.WriteHeader(http.StatusPartialContent)
		} else {
			w.WriteHeader(http.StatusOK)
		}
		*headersSent = true
		if flusher != nil {
			flusher.Flush()
		}
	}

	tmp, err := os.CreateTemp(dir, ".tmp-chunk-*")
	if err != nil {
		fetchErr = fmt.Errorf("media: create temp chunk: %w", err)
		return *headersSent, fetchErr
	}
	tmpPath := tmp.Name()
	cleanupTmp := func() {
		_ = tmp.Close()
		_ = os.Remove(tmpPath)
	}

	sliceStart := readOffset
	sliceEnd := readOffset + toCopy
	buf := make([]byte, streamThroughBufSize)
	var pos int64
	var clientErr error
	streamed = *headersSent

	for {
		nr, rerr := resp.Body.Read(buf)
		if nr > 0 {
			if pos+int64(nr) > expectedLen {
				cleanupTmp()
				fetchErr = fmt.Errorf("media: chunk %d exceeded expected size %d", chunkIdx, expectedLen)
				return true, fetchErr
			}
			if _, werr := tmp.Write(buf[:nr]); werr != nil {
				cleanupTmp()
				fetchErr = fmt.Errorf("media: write temp chunk: %w", werr)
				return true, fetchErr
			}

			if !clientGone {
				chunkLo := pos
				chunkHi := pos + int64(nr)
				sendLo := chunkLo
				if sliceStart > sendLo {
					sendLo = sliceStart
				}
				sendHi := chunkHi
				if sliceEnd < sendHi {
					sendHi = sliceEnd
				}
				if sendHi > sendLo {
					if cerr := clientCtx.Err(); cerr != nil {
						clientGone = true
						clientErr = cerr
					} else {
						if _, werr := w.Write(buf[sendLo-chunkLo : sendHi-chunkLo]); werr != nil {
							clientGone = true
							clientErr = werr
						} else {
							streamed = true
							if flusher != nil {
								flusher.Flush()
							}
						}
					}
				}
			}
			pos += int64(nr)
		}
		if rerr != nil {
			if errors.Is(rerr, io.EOF) {
				break
			}
			cleanupTmp()
			fetchErr = fmt.Errorf("media: stream chunk %d: %w", chunkIdx, rerr)
			return streamed || *headersSent, fetchErr
		}
	}

	if pos != expectedLen {
		cleanupTmp()
		fetchErr = fmt.Errorf("media: incomplete chunk write: got %d want %d", pos, expectedLen)
		return streamed || *headersSent, fetchErr
	}
	if err := tmp.Close(); err != nil {
		_ = os.Remove(tmpPath)
		fetchErr = fmt.Errorf("media: close temp chunk: %w", err)
		return streamed || *headersSent, fetchErr
	}

	e.mu.Lock()
	stillValid := !e.closed && e.gen == startGen
	e.mu.Unlock()
	if !stillValid {
		_ = os.Remove(tmpPath)
		fetchErr = errEntryEvicted
		return streamed || *headersSent, fetchErr
	}

	if err := os.Rename(tmpPath, chunkPath); err != nil {
		_ = os.Remove(tmpPath)
		fetchErr = fmt.Errorf("media: commit chunk: %w", err)
		return streamed || *headersSent, fetchErr
	}
	if !e.commitChunk(id, chunkIdx, pos, startGen) {
		_ = os.Remove(chunkPath)
		fetchErr = errEntryEvicted
		return streamed || *headersSent, fetchErr
	}
	e.evictLRU(id)
	fetchSize = pos

	if clientErr != nil {
		return true, clientErr
	}
	if clientGone {
		return true, clientCtx.Err()
	}
	return true, nil
}

func (e *Engine) downloadChunk(
	parentCtx context.Context,
	id string,
	chunkIdx int64,
	meta entryMeta,
	startGen uint64,
) (int64, error) {
	expectedLen := expectedChunkSize(meta.TotalSize, chunkIdx)
	if expectedLen <= 0 {
		return 0, errInvalidRange
	}
	start := chunkIdx * ChunkSize
	end := start + expectedLen - 1

	// Re-check disk cache inside singleflight before hitting upstream.
	chunkPath := e.chunkPath(id, chunkIdx)
	if info, err := os.Stat(chunkPath); err == nil && info.Size() == expectedLen {
		e.commitChunk(id, chunkIdx, info.Size(), startGen)
		return info.Size(), nil
	}

	dir := e.entryDir(id)
	if err := os.MkdirAll(dir, 0o755); err != nil {
		return 0, fmt.Errorf("media: create entry dir: %w", err)
	}

	urls := buildSamePathMirrors(meta.URL)
	var written int64
	var lastErr error
	var succeededURL string
	for ui, targetURL := range urls {
		reqCtx, reqCancel := context.WithTimeout(parentCtx, chunkFetchTimeout)
		maxAttempts := 2
		if ui > 0 {
			maxAttempts = 1
		}
		for attempt := 0; attempt < maxAttempts; attempt++ {
			req, err := http.NewRequestWithContext(reqCtx, http.MethodGet, targetURL, nil)
			if err != nil {
				lastErr = fmt.Errorf("media: build chunk request: %w", err)
				break
			}
			req.Header.Set("Range", fmt.Sprintf("bytes=%d-%d", start, end))
			if meta.Referer != "" {
				req.Header.Set("Referer", meta.Referer)
			}
			if meta.UserAgent != "" {
				req.Header.Set("User-Agent", meta.UserAgent)
			}

			resp, err := e.client.Do(req)
			if err != nil {
				lastErr = fmt.Errorf("media: fetch chunk %d: %w", chunkIdx, err)
				if attempt+1 < maxAttempts && reqCtx.Err() == nil && isRetryableNetErr(err) {
					if !sleepWithContext(reqCtx, retryBackoff) {
						lastErr = fmt.Errorf("media: fetch chunk %d: %w", chunkIdx, reqCtx.Err())
						break
					}
					continue
				}
				break
			}

			if resp.StatusCode != http.StatusPartialContent {
				if resp.StatusCode == http.StatusOK && meta.TotalSize == expectedLen && start == 0 {
					// Acceptable when server sends 200 for a full single-chunk file.
				} else {
					st := resp.StatusCode
					resp.Body.Close()
					lastErr = fmt.Errorf("%w: chunk %d status %d", errUpstreamStatus, chunkIdx, st)
					break
				}
			}

			written, err = writeChunkAtomic(dir, chunkPath, resp.Body, expectedLen, func() bool {
				e.mu.Lock()
				ok := !e.closed && e.gen == startGen
				e.mu.Unlock()
				return ok
			})
			resp.Body.Close()
			if err == nil {
				lastErr = nil
				succeededURL = targetURL
				break
			}
			if errors.Is(err, errEngineClosed) || errors.Is(err, errEntryEvicted) {
				reqCancel()
				return 0, err
			}
			lastErr = err
			if attempt+1 < maxAttempts && reqCtx.Err() == nil && isRetryableNetErr(err) {
				if !sleepWithContext(reqCtx, retryBackoff) {
					break
				}
				continue
			}
			break
		}
		reqCancel()
		if lastErr == nil {
			break
		}
		if parentCtx.Err() != nil {
			return 0, lastErr
		}
	}
	if lastErr != nil {
		return 0, lastErr
	}
	if succeededURL != "" && succeededURL != meta.URL {
		e.persistFailoverURL(id, succeededURL, startGen)
	}

	if !e.commitChunk(id, chunkIdx, written, startGen) {
		_ = os.Remove(chunkPath)
		return 0, errEntryEvicted
	}
	e.evictLRU(id)
	return written, nil
}

func (e *Engine) commitChunk(id string, chunkIdx, size int64, startGen uint64) bool {
	e.mu.Lock()
	defer e.mu.Unlock()
	if e.closed || e.gen != startGen {
		return false
	}
	ent, ok := e.entries[id]
	if !ok {
		return false
	}
	ent.meta.LastAccess = e.nextAccessLocked()
	e.recordChunkLocked(ent, chunkIdx, size)
	return true
}

func (e *Engine) recordChunkLocked(ent *entry, chunkIdx, size int64) {
	if old, exists := ent.chunks[chunkIdx]; exists {
		diff := size - old
		ent.chunks[chunkIdx] = size
		ent.cachedBytes += diff
		e.diskBytes += diff
	} else {
		ent.chunks[chunkIdx] = size
		ent.cachedBytes += size
		e.diskBytes += size
	}
}

func (e *Engine) missingInitialPrefetchLocked(ent *entry) []int64 {
	if !ent.meta.AcceptRanges || ent.meta.TotalSize <= 0 {
		return nil
	}
	lastChunk := (ent.meta.TotalSize - 1) / ChunkSize
	limit := e.fullPrefetchLimit
	if limit <= 0 {
		limit = maxFullPrefetchSize
	}

	var candidates []int64
	if ent.meta.TotalSize <= limit {
		// Optimal full-prefetch order: moov tail chunk first, then sequential 1..lastChunk-1.
		candidates = make([]int64, 0, lastChunk)
		if lastChunk > 0 {
			candidates = append(candidates, lastChunk)
		}
		for idx := int64(1); idx < lastChunk; idx++ {
			candidates = append(candidates, idx)
		}
	} else {
		candidates = make([]int64, 0, largeInitialPrefetch+1)
		if lastChunk > 0 {
			candidates = append(candidates, lastChunk)
		}
		for idx := int64(1); idx <= largeInitialPrefetch && idx <= lastChunk; idx++ {
			candidates = append(candidates, idx)
		}
	}

	seen := make(map[int64]struct{}, len(candidates))
	var out []int64
	for _, idx := range candidates {
		if idx <= 0 || idx > lastChunk {
			continue
		}
		if _, dup := seen[idx]; dup {
			continue
		}
		seen[idx] = struct{}{}
		if _, cached := ent.chunks[idx]; cached {
			continue
		}
		out = append(out, idx)
	}
	return out
}

func (e *Engine) triggerMissPrefetch(id string, chunkIdx, totalSize int64) {
	if totalSize <= 0 {
		return
	}
	lastChunk := (totalSize - 1) / ChunkSize
	e.mu.Lock()
	if e.closed {
		e.mu.Unlock()
		return
	}
	ent := e.entries[id]
	if ent == nil {
		e.mu.Unlock()
		return
	}
	maxAhead := chunkIdx + seekAheadChunks
	if maxAhead > lastChunk {
		maxAhead = lastChunk
	}
	out := make([]int64, 0, seekAheadChunks)
	for idx := chunkIdx + 1; idx <= maxAhead; idx++ {
		if _, cached := ent.chunks[idx]; cached {
			continue
		}
		out = append(out, idx)
	}
	gen := e.gen
	batchCtx := e.batchCtx
	e.mu.Unlock()

	if len(out) > 0 {
		e.enqueuePrefetchPriority(id, out, gen, batchCtx, true)
	}
}

func (e *Engine) boostQueuedAhead(id string, chunkIdx, totalSize int64) {
	if totalSize <= 0 {
		return
	}
	lastChunk := (totalSize - 1) / ChunkSize
	maxAhead := chunkIdx + seekAheadChunks
	if maxAhead > lastChunk {
		maxAhead = lastChunk
	}
	if chunkIdx >= maxAhead {
		return
	}

	e.poolMu.Lock()
	defer e.poolMu.Unlock()
	if e.poolClosed || len(e.pending) == 0 {
		return
	}
	boostKeys := make(map[string]struct{}, maxAhead-chunkIdx)
	for idx := chunkIdx + 1; idx <= maxAhead; idx++ {
		key := fmt.Sprintf("%s:%d", id, idx)
		if _, exists := e.queued[key]; exists {
			boostKeys[key] = struct{}{}
		}
	}
	if len(boostKeys) == 0 {
		return
	}
	promoted := make([]prefetchJob, 0, len(boostKeys))
	remaining := make([]prefetchJob, 0, len(e.pending))
	for _, job := range e.pending {
		key := fmt.Sprintf("%s:%d", job.id, job.chunkIdx)
		if _, ok := boostKeys[key]; ok {
			promoted = append(promoted, job)
		} else {
			remaining = append(remaining, job)
		}
	}
	// Preserve ascending chunk order among promoted jobs.
	sort.SliceStable(promoted, func(i, j int) bool {
		return promoted[i].chunkIdx < promoted[j].chunkIdx
	})
	e.pending = append(promoted, remaining...)
}

func (e *Engine) enqueuePrefetch(id string, chunks []int64, gen uint64, ctx context.Context) {
	e.enqueuePrefetchPriority(id, chunks, gen, ctx, false)
}

func (e *Engine) enqueuePrefetchPriority(id string, chunks []int64, gen uint64, ctx context.Context, front bool) {
	if len(chunks) == 0 {
		return
	}
	e.poolMu.Lock()
	defer e.poolMu.Unlock()
	if e.poolClosed {
		return
	}
	if !front {
		for _, idx := range chunks {
			key := fmt.Sprintf("%s:%d", id, idx)
			if _, exists := e.queued[key]; exists {
				continue
			}
			e.queued[key] = struct{}{}
			e.pending = append(e.pending, prefetchJob{
				id:       id,
				chunkIdx: idx,
				gen:      gen,
				ctx:      ctx,
			})
		}
		e.poolCond.Broadcast()
		return
	}

	boostKeys := make(map[string]struct{}, len(chunks))
	boostJobs := make([]prefetchJob, 0, len(chunks))
	for _, idx := range chunks {
		key := fmt.Sprintf("%s:%d", id, idx)
		if _, dup := boostKeys[key]; dup {
			continue
		}
		boostKeys[key] = struct{}{}
		e.queued[key] = struct{}{}
		boostJobs = append(boostJobs, prefetchJob{
			id:       id,
			chunkIdx: idx,
			gen:      gen,
			ctx:      ctx,
		})
	}
	remaining := make([]prefetchJob, 0, len(e.pending))
	for _, job := range e.pending {
		key := fmt.Sprintf("%s:%d", job.id, job.chunkIdx)
		if _, promoted := boostKeys[key]; promoted {
			continue
		}
		remaining = append(remaining, job)
	}
	e.pending = append(boostJobs, remaining...)
	e.poolCond.Broadcast()
}

func (e *Engine) nextRunnablePrefetchJobLocked() (prefetchJob, bool) {
	for i, job := range e.pending {
		if e.runningByID[job.id] < maxPerEntryPrefetch {
			copy(e.pending[i:], e.pending[i+1:])
			e.pending[len(e.pending)-1] = prefetchJob{}
			e.pending = e.pending[:len(e.pending)-1]
			return job, true
		}
	}
	return prefetchJob{}, false
}

func (e *Engine) prefetchWorker() {
	defer e.wg.Done()
	for {
		e.poolMu.Lock()
		var job prefetchJob
		for {
			if e.poolClosed && len(e.pending) == 0 {
				e.poolMu.Unlock()
				return
			}
			var ok bool
			job, ok = e.nextRunnablePrefetchJobLocked()
			if ok {
				break
			}
			if e.poolClosed {
				e.poolMu.Unlock()
				return
			}
			e.poolCond.Wait()
		}
		key := fmt.Sprintf("%s:%d", job.id, job.chunkIdx)
		delete(e.queued, key)
		e.running++
		e.runningByID[job.id]++
		e.prefetchRunning.Add(1)
		e.poolMu.Unlock()

		e.runPrefetchJob(job)

		e.prefetchRunning.Add(-1)
		e.poolMu.Lock()
		e.running--
		if e.runningByID[job.id] <= 1 {
			delete(e.runningByID, job.id)
		} else {
			e.runningByID[job.id]--
		}
		e.poolCond.Broadcast()
		e.poolMu.Unlock()
	}
}

func (e *Engine) runPrefetchJob(job prefetchJob) {
	if job.ctx.Err() != nil {
		return
	}

	e.mu.Lock()
	if e.closed || e.gen != job.gen {
		e.mu.Unlock()
		return
	}
	ent := e.entries[job.id]
	if ent == nil || !ent.meta.AcceptRanges || ent.meta.TotalSize <= 0 {
		e.mu.Unlock()
		return
	}
	if _, cached := ent.chunks[job.chunkIdx]; cached {
		e.mu.Unlock()
		return
	}
	ent.active++
	meta := ent.meta
	e.mu.Unlock()

	defer e.releaseEntry(ent)

	_ = e.fetchChunkSingleflight(job.ctx, job.id, job.chunkIdx, meta, true)
}

func (e *Engine) acquireEntry(id string) (*entry, entryMeta, bool) {
	e.mu.Lock()
	defer e.mu.Unlock()
	if e.closed {
		return nil, entryMeta{}, false
	}
	ent, ok := e.entries[id]
	if !ok {
		return nil, entryMeta{}, false
	}
	ent.active++
	ent.meta.LastAccess = e.nextAccessLocked()
	return ent, ent.meta, true
}

func (e *Engine) releaseEntry(ent *entry) {
	e.mu.Lock()
	if ent.active > 0 {
		ent.active--
	}
	e.mu.Unlock()
}

func (e *Engine) nextAccessLocked() int64 {
	now := time.Now().UnixNano()
	if now <= e.accessSeq {
		now = e.accessSeq + 1
	}
	e.accessSeq = now
	return now
}

func (e *Engine) evictLRU(excludeID string) {
	var toRemove []string

	e.mu.Lock()
	for e.diskBytes > e.maxBytes {
		var oldest *entry
		for _, ent := range e.entries {
			if ent.id == excludeID || ent.active > 0 {
				continue
			}
			if oldest == nil || ent.meta.LastAccess < oldest.meta.LastAccess {
				oldest = ent
			}
		}
		if oldest == nil {
			break
		}
		delete(e.entries, oldest.id)
		e.diskBytes -= oldest.cachedBytes
		if e.diskBytes < 0 {
			e.diskBytes = 0
		}
		toRemove = append(toRemove, e.entryDir(oldest.id))
	}
	e.mu.Unlock()

	for _, dir := range toRemove {
		_ = os.RemoveAll(dir)
	}
}

// Stats returns a snapshot of current cache metrics.
func (e *Engine) Stats() Stats {
	e.mu.Lock()
	entries := len(e.entries)
	diskBytes := e.diskBytes
	maxBytes := e.maxBytes
	e.mu.Unlock()

	return Stats{
		Entries:         entries,
		DiskBytes:       diskBytes,
		MaxBytes:        maxBytes,
		Hits:            e.hits.Load(),
		Misses:          e.misses.Load(),
		PrefetchRunning: int(e.prefetchRunning.Load()),
	}
}

// ListEntries returns cached video entries sorted by most recently accessed first.
func (e *Engine) ListEntries() []EntryInfo {
	e.mu.Lock()
	out := make([]EntryInfo, 0, len(e.entries))
	for _, ent := range e.entries {
		cs := ent.meta.ChunkSize
		if cs <= 0 {
			cs = ChunkSize
		}
		var totalChunks int64
		if ent.meta.TotalSize > 0 {
			totalChunks = (ent.meta.TotalSize + cs - 1) / cs
		}
		out = append(out, EntryInfo{
			ID:           ent.id,
			Code:         ent.meta.Code,
			Host:         safeHost(ent.meta.URL),
			TotalSize:    ent.meta.TotalSize,
			CachedBytes:  ent.cachedBytes,
			CachedChunks: len(ent.chunks),
			TotalChunks:  totalChunks,
			LastAccess:   ent.meta.LastAccess,
			StreamPath:   e.signStreamPath(ent.id),
		})
	}
	e.mu.Unlock()

	sort.Slice(out, func(i, j int) bool {
		return out[i].LastAccess > out[j].LastAccess
	})
	return out
}

// Delete removes a single cached video entry from memory and disk.
func (e *Engine) Delete(id string) error {
	if !isValidID(id) {
		return errors.New("media: invalid cache entry id")
	}
	e.mu.Lock()
	if e.closed {
		e.mu.Unlock()
		return errEngineClosed
	}
	ent, ok := e.entries[id]
	if !ok {
		e.mu.Unlock()
		return nil
	}
	if ent.active > 0 {
		e.mu.Unlock()
		return errors.New("media: entry is currently streaming")
	}
	e.diskBytes -= ent.cachedBytes
	if e.diskBytes < 0 {
		e.diskBytes = 0
	}
	delete(e.entries, id)
	e.mu.Unlock()

	if err := os.RemoveAll(e.entryDir(id)); err != nil {
		return fmt.Errorf("media: remove entry dir: %w", err)
	}
	return nil
}

// Purge cancels running prefetches and clears all cached entries from memory and disk.
func (e *Engine) Purge() error {
	e.mu.Lock()
	if e.closed {
		e.mu.Unlock()
		return errEngineClosed
	}
	e.gen++
	oldCancel := e.batchCancel
	e.batchCtx, e.batchCancel = context.WithCancel(e.ctx)
	e.entries = make(map[string]*entry)
	e.diskBytes = 0
	e.mu.Unlock()

	oldCancel()

	// Drop queued prefetch jobs and wait for active prefetch workers to unwind.
	e.poolMu.Lock()
	e.pending = nil
	e.queued = make(map[string]struct{})
	for e.running > 0 {
		e.poolCond.Wait()
	}
	e.poolMu.Unlock()

	dirEntries, err := os.ReadDir(e.cacheDir)
	if err != nil {
		return fmt.Errorf("media: read cacheDir: %w", err)
	}
	var firstErr error
	for _, de := range dirEntries {
		target := filepath.Join(e.cacheDir, de.Name())
		if err := os.RemoveAll(target); err != nil && firstErr == nil {
			firstErr = err
		}
	}
	return firstErr
}

// Close cancels background prefetch workers and waits for them to exit cleanly.
func (e *Engine) Close() {
	e.mu.Lock()
	if e.closed {
		e.mu.Unlock()
		return
	}
	e.closed = true
	e.gen++
	batchCancel := e.batchCancel
	e.mu.Unlock()

	batchCancel()
	e.cancel()

	e.poolMu.Lock()
	e.poolClosed = true
	e.pending = nil
	e.queued = make(map[string]struct{})
	e.poolCond.Broadcast()
	e.poolMu.Unlock()

	e.wg.Wait()
}

func (e *Engine) loadFromDisk() error {
	dirEntries, err := os.ReadDir(e.cacheDir)
	if err != nil {
		return fmt.Errorf("media: scan cacheDir: %w", err)
	}

	type loadedPair struct {
		ent *entry
	}
	var loaded []loadedPair

	for _, de := range dirEntries {
		if !de.IsDir() {
			continue
		}
		id := de.Name()
		if !isValidID(id) {
			continue
		}
		dir := filepath.Join(e.cacheDir, id)
		metaPath := filepath.Join(dir, metaFileName)
		raw, err := os.ReadFile(metaPath)
		if err != nil {
			continue
		}
		var meta entryMeta
		if err := json.Unmarshal(raw, &meta); err != nil || meta.URL == "" {
			continue
		}
		if meta.ChunkSize != ChunkSize {
			log.Printf("[media] purging legacy cache dir %s (chunkSize=%d want=%d)", id, meta.ChunkSize, ChunkSize)
			_ = os.RemoveAll(dir)
			continue
		}
		meta.ID = id
		if meta.ContentType == "" {
			meta.ContentType = defaultContentType
		}

		ent := &entry{
			id:     id,
			meta:   meta,
			chunks: make(map[int64]int64),
		}

		files, err := os.ReadDir(dir)
		if err == nil {
			for _, f := range files {
				if f.IsDir() {
					continue
				}
				name := f.Name()
				if strings.HasPrefix(name, ".tmp-") {
					_ = os.Remove(filepath.Join(dir, name))
					continue
				}
				if !strings.HasPrefix(name, "chunk_") || !strings.HasSuffix(name, ".bin") {
					continue
				}
				idxStr := strings.TrimSuffix(strings.TrimPrefix(name, "chunk_"), ".bin")
				idx, err := strconv.ParseInt(idxStr, 10, 64)
				if err != nil || idx < 0 {
					continue
				}
				info, err := f.Info()
				if err != nil {
					continue
				}
				if meta.TotalSize > 0 {
					want := expectedChunkSize(meta.TotalSize, idx)
					if want <= 0 || info.Size() != want {
						_ = os.Remove(filepath.Join(dir, name))
						continue
					}
				}
				ent.chunks[idx] = info.Size()
				ent.cachedBytes += info.Size()
			}
		}

		loaded = append(loaded, loadedPair{ent: ent})
	}

	sort.Slice(loaded, func(i, j int) bool {
		return loaded[i].ent.meta.LastAccess < loaded[j].ent.meta.LastAccess
	})

	e.mu.Lock()
	defer e.mu.Unlock()
	for _, lp := range loaded {
		e.entries[lp.ent.id] = lp.ent
		e.diskBytes += lp.ent.cachedBytes
		if lp.ent.meta.LastAccess > e.accessSeq {
			e.accessSeq = lp.ent.meta.LastAccess
		}
	}
	return nil
}

func (e *Engine) saveMeta(meta entryMeta) error {
	dir := e.entryDir(meta.ID)
	if err := os.MkdirAll(dir, 0o755); err != nil {
		return err
	}
	data, err := json.Marshal(meta)
	if err != nil {
		return err
	}
	tmp, err := os.CreateTemp(dir, ".tmp-meta-*")
	if err != nil {
		return err
	}
	tmpPath := tmp.Name()
	if _, err := tmp.Write(data); err != nil {
		_ = tmp.Close()
		_ = os.Remove(tmpPath)
		return err
	}
	if err := tmp.Close(); err != nil {
		_ = os.Remove(tmpPath)
		return err
	}
	if err := os.Rename(tmpPath, filepath.Join(dir, metaFileName)); err != nil {
		_ = os.Remove(tmpPath)
		return err
	}
	return nil
}

func (e *Engine) entryDir(id string) string {
	return filepath.Join(e.cacheDir, id)
}

func (e *Engine) chunkPath(id string, chunkIdx int64) string {
	return filepath.Join(e.cacheDir, id, fmt.Sprintf("chunk_%d.bin", chunkIdx))
}

func (e *Engine) signStreamPath(id string) string {
	exp := time.Now().Add(streamSigTTL).Unix()
	sig := e.computeHMAC(id, exp)
	return fmt.Sprintf("/media/stream?id=%s&exp=%d&sig=%s", id, exp, sig)
}

func (e *Engine) computeHMAC(id string, exp int64) string {
	mac := hmac.New(sha256.New, []byte(e.token))
	_, _ = fmt.Fprintf(mac, "%s|%d", id, exp)
	return hex.EncodeToString(mac.Sum(nil))
}

// VerifyStreamQuery validates the signed id/exp/sig query parameters used by
// both /media/stream and /player.
func (e *Engine) VerifyStreamQuery(r *http.Request) (id, exp, sig string, ok bool) {
	q := r.URL.Query()
	id = q.Get("id")
	exp = q.Get("exp")
	sig = q.Get("sig")
	if !e.verifyStreamSignature(id, exp, sig) {
		return "", "", "", false
	}
	return id, exp, sig, true
}

func (e *Engine) verifyStreamSignature(id, expStr, sig string) bool {
	if !isValidID(id) || expStr == "" || sig == "" {
		return false
	}
	exp, err := strconv.ParseInt(expStr, 10, 64)
	if err != nil || exp <= time.Now().Unix() {
		return false
	}
	gotBytes, err := hex.DecodeString(sig)
	if err != nil {
		return false
	}
	mac := hmac.New(sha256.New, []byte(e.token))
	_, _ = fmt.Fprintf(mac, "%s|%d", id, exp)
	expectedBytes := mac.Sum(nil)
	return hmac.Equal(gotBytes, expectedBytes)
}

func writeChunkAtomic(dir, dstPath string, r io.Reader, expected int64, stillValid func() bool) (int64, error) {
	tmp, err := os.CreateTemp(dir, ".tmp-chunk-*")
	if err != nil {
		return 0, fmt.Errorf("media: create temp chunk: %w", err)
	}
	tmpPath := tmp.Name()
	cleanup := func() {
		_ = tmp.Close()
		_ = os.Remove(tmpPath)
	}

	// Read at most expected+1 bytes to detect mismatched upstream bodies cleanly.
	n, err := io.Copy(tmp, io.LimitReader(r, expected+1))
	if err != nil {
		cleanup()
		return 0, fmt.Errorf("media: write temp chunk: %w", err)
	}
	if n != expected {
		cleanup()
		return 0, fmt.Errorf("media: incomplete chunk write: got %d want %d", n, expected)
	}
	if err := tmp.Close(); err != nil {
		_ = os.Remove(tmpPath)
		return 0, fmt.Errorf("media: close temp chunk: %w", err)
	}
	if stillValid != nil && !stillValid() {
		_ = os.Remove(tmpPath)
		return 0, errEntryEvicted
	}
	if err := os.Rename(tmpPath, dstPath); err != nil {
		_ = os.Remove(tmpPath)
		return 0, fmt.Errorf("media: commit chunk: %w", err)
	}
	return n, nil
}

func normalizeVideoURL(raw string) (normalized string, host string, err error) {
	trimmed := strings.TrimSpace(raw)
	if trimmed == "" {
		return "", "", errInvalidURL
	}
	u, err := url.Parse(trimmed)
	if err != nil || (u.Scheme != "http" && u.Scheme != "https") || u.Host == "" {
		return "", "", errInvalidURL
	}
	u.Scheme = strings.ToLower(u.Scheme)
	u.Host = strings.ToLower(u.Host)
	u.Fragment = ""
	return u.String(), strings.ToLower(u.Hostname()), nil
}

// buildSamePathMirrors returns primary followed by byte-identical DMM CDN mirrors
// so mid-stream stalls on tencc3001.dmm.co.jp fail over seamlessly to cc3001.
func buildSamePathMirrors(primary string) []string {
	out := []string{primary}
	u, err := url.Parse(primary)
	if err != nil {
		return out
	}
	host := strings.ToLower(u.Hostname())
	port := u.Port()
	var alts []string
	switch host {
	case "tencc3001.dmm.co.jp", "tencc3001.dmm.com":
		alts = []string{"cc3001.dmm.co.jp", "cc3001.dmm.com"}
	case "cc3001.dmm.co.jp":
		alts = []string{"cc3001.dmm.com"}
	case "cc3001.dmm.com":
		alts = []string{"cc3001.dmm.co.jp"}
	}
	for _, alt := range alts {
		clone := *u
		if port != "" {
			clone.Host = net.JoinHostPort(alt, port)
		} else {
			clone.Host = alt
		}
		out = append(out, clone.String())
	}
	return out
}

func (e *Engine) persistFailoverURL(id, newURL string, startGen uint64) {
	e.mu.Lock()
	if e.closed || e.gen != startGen {
		e.mu.Unlock()
		return
	}
	ent, ok := e.entries[id]
	if !ok || ent.meta.URL == newURL {
		e.mu.Unlock()
		return
	}
	ent.meta.URL = newURL
	metaCopy := ent.meta
	e.mu.Unlock()
	_ = e.saveMeta(metaCopy)
	log.Printf("[media] chunk failover id=%s code=%s host=%s", id, metaCopy.Code, safeHost(newURL))
}

func buildCandidateURLs(primary string, fallbacks []string) []string {
	normPrimary, _, err := normalizeVideoURL(primary)
	if err != nil {
		return nil
	}

	out := make([]string, 0, maxCandidateURLs)
	seen := make(map[string]struct{}, maxCandidateURLs)
	add := func(raw string) {
		if len(out) >= maxCandidateURLs {
			return
		}
		if _, dup := seen[raw]; dup {
			return
		}
		seen[raw] = struct{}{}
		out = append(out, raw)
	}

	add(normPrimary)

	if u, err := url.Parse(normPrimary); err == nil {
		host := strings.ToLower(u.Hostname())
		port := u.Port()
		var altHosts []string
		switch host {
		case "tencc3001.dmm.co.jp", "tencc3001.dmm.com":
			altHosts = []string{"cc3001.dmm.co.jp", "cc3001.dmm.com"}
		case "cc3001.dmm.co.jp":
			altHosts = []string{"cc3001.dmm.com"}
		case "cc3001.dmm.com":
			altHosts = []string{"cc3001.dmm.co.jp"}
		}
		for _, alt := range altHosts {
			clone := *u
			if port != "" {
				clone.Host = net.JoinHostPort(alt, port)
			} else {
				clone.Host = alt
			}
			add(clone.String())
		}
	}

	for _, fb := range sanitizeFallbackURLs(fallbacks) {
		add(fb)
	}
	return out
}

func sanitizeFallbackURLs(fallbacks []string) []string {
	if len(fallbacks) == 0 {
		return nil
	}
	out := make([]string, 0, len(fallbacks))
	seen := make(map[string]struct{}, len(fallbacks))
	for _, raw := range fallbacks {
		if len(out) >= maxCandidateURLs {
			break
		}
		norm, host, err := normalizeVideoURL(raw)
		if err != nil {
			continue
		}
		if isBlockedFallbackHost(host) {
			continue
		}
		if _, dup := seen[norm]; dup {
			continue
		}
		seen[norm] = struct{}{}
		out = append(out, norm)
	}
	return out
}

var cgnatPrefix = netip.MustParsePrefix("100.64.0.0/10")

func isBlockedFallbackHost(host string) bool {
	h := strings.TrimSuffix(strings.TrimSpace(strings.ToLower(host)), ".")
	h = strings.TrimPrefix(strings.TrimSuffix(h, "]"), "[")
	if h == "" || h == "localhost" ||
		strings.HasSuffix(h, ".localhost") ||
		strings.HasSuffix(h, ".local") ||
		strings.HasSuffix(h, ".internal") {
		return true
	}
	if addr, err := netip.ParseAddr(h); err == nil {
		addr = addr.Unmap()
		if addr.IsLoopback() || addr.IsPrivate() || addr.IsLinkLocalUnicast() ||
			addr.IsLinkLocalMulticast() || addr.IsMulticast() || addr.IsUnspecified() ||
			cgnatPrefix.Contains(addr) {
			return true
		}
		return false
	}
	if !strings.Contains(h, ".") {
		return true
	}
	return false
}

func isRetryableNetErr(err error) bool {
	if err == nil || errors.Is(err, context.Canceled) {
		return false
	}
	if errors.Is(err, io.EOF) || errors.Is(err, io.ErrUnexpectedEOF) {
		return true
	}
	var netErr net.Error
	if errors.As(err, &netErr) {
		return true
	}
	msg := strings.ToLower(err.Error())
	return strings.Contains(msg, "eof") ||
		strings.Contains(msg, "connection reset") ||
		strings.Contains(msg, "broken pipe") ||
		strings.Contains(msg, "connection refused") ||
		strings.Contains(msg, "use of closed network connection") ||
		strings.Contains(msg, "http2: client connection lost") ||
		strings.Contains(msg, "tls handshake timeout")
}

func sleepWithContext(ctx context.Context, d time.Duration) bool {
	timer := time.NewTimer(d)
	defer timer.Stop()
	select {
	case <-timer.C:
		return true
	case <-ctx.Done():
		return false
	}
}

func safeHost(rawURL string) string {
	u, err := url.Parse(rawURL)
	if err != nil {
		return ""
	}
	return strings.ToLower(u.Hostname())
}

func computeID(normalizedURL string) string {
	sum := sha256.Sum256([]byte(normalizedURL))
	return hex.EncodeToString(sum[:])[:16]
}

func isValidID(id string) bool {
	if len(id) != 16 {
		return false
	}
	for i := 0; i < len(id); i++ {
		c := id[i]
		if !((c >= '0' && c <= '9') || (c >= 'a' && c <= 'f')) {
			return false
		}
	}
	return true
}

func isDMMHost(host string) bool {
	host = strings.ToLower(host)
	return host == "dmm.co.jp" ||
		strings.HasSuffix(host, ".dmm.co.jp") ||
		host == "dmm.com" ||
		strings.HasSuffix(host, ".dmm.com")
}

func normalizeContentType(raw string) string {
	ct := strings.TrimSpace(raw)
	if idx := strings.IndexByte(ct, ';'); idx >= 0 {
		ct = strings.TrimSpace(ct[:idx])
	}
	if ct == "" || strings.EqualFold(ct, "application/octet-stream") {
		return defaultContentType
	}
	return ct
}

func expectedChunkSize(totalSize, chunkIdx int64) int64 {
	if totalSize <= 0 || chunkIdx < 0 {
		return 0
	}
	start := chunkIdx * ChunkSize
	if start >= totalSize {
		return 0
	}
	end := start + ChunkSize - 1
	if end >= totalSize {
		end = totalSize - 1
	}
	return end - start + 1
}

func parseContentRange(header string) (start, end, total int64, ok bool) {
	h := strings.TrimSpace(header)
	if !strings.HasPrefix(strings.ToLower(h), "bytes ") {
		return 0, 0, 0, false
	}
	rest := strings.TrimSpace(h[6:])
	slash := strings.IndexByte(rest, '/')
	if slash <= 0 {
		return 0, 0, 0, false
	}
	rangePart := strings.TrimSpace(rest[:slash])
	totalPart := strings.TrimSpace(rest[slash+1:])
	if totalPart == "*" {
		return 0, 0, 0, false
	}
	t, err := strconv.ParseInt(totalPart, 10, 64)
	if err != nil || t <= 0 {
		return 0, 0, 0, false
	}
	dash := strings.IndexByte(rangePart, '-')
	if dash <= 0 {
		return 0, 0, 0, false
	}
	s, err := strconv.ParseInt(strings.TrimSpace(rangePart[:dash]), 10, 64)
	if err != nil || s < 0 {
		return 0, 0, 0, false
	}
	e, err := strconv.ParseInt(strings.TrimSpace(rangePart[dash+1:]), 10, 64)
	if err != nil || e < s {
		return 0, 0, 0, false
	}
	return s, e, t, true
}

func parseRequestRange(header string, totalSize int64) (start, end int64, isRange bool, err error) {
	h := strings.TrimSpace(header)
	if h == "" {
		return 0, totalSize - 1, false, nil
	}
	if !strings.HasPrefix(strings.ToLower(h), "bytes=") {
		return 0, totalSize - 1, false, nil
	}
	spec := strings.TrimSpace(h[6:])
	// Ignore multi-range requests by falling back to full 200 response.
	if strings.Contains(spec, ",") {
		return 0, totalSize - 1, false, nil
	}
	dash := strings.IndexByte(spec, '-')
	if dash < 0 {
		return 0, 0, true, errInvalidRange
	}
	startStr := strings.TrimSpace(spec[:dash])
	endStr := strings.TrimSpace(spec[dash+1:])

	if startStr == "" {
		// Suffix range: bytes=-N
		suffix, err := strconv.ParseInt(endStr, 10, 64)
		if err != nil || suffix <= 0 {
			return 0, 0, true, errInvalidRange
		}
		if suffix >= totalSize {
			return 0, totalSize - 1, true, nil
		}
		return totalSize - suffix, totalSize - 1, true, nil
	}

	s, err := strconv.ParseInt(startStr, 10, 64)
	if err != nil || s < 0 || s >= totalSize {
		return 0, 0, true, errInvalidRange
	}
	if endStr == "" {
		return s, totalSize - 1, true, nil
	}
	e, err := strconv.ParseInt(endStr, 10, 64)
	if err != nil || e < s {
		return 0, 0, true, errInvalidRange
	}
	if e >= totalSize {
		e = totalSize - 1
	}
	return s, e, true, nil
}
