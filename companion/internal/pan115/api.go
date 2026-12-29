package pan115

import (
	"context"
	"encoding/base32"
	"encoding/hex"
	"encoding/json"
	"errors"
	"fmt"
	"io"
	"net/http"
	"net/url"
	"path/filepath"
	"regexp"
	"sort"
	"strconv"
	"strings"
	"sync"
	"sync/atomic"
	"time"
)

const (
	DefaultBaseURL       = "https://115.com"
	DefaultWebAPIBaseURL = "https://webapi.115.com"
	DefaultAPSBaseURL    = "https://aps.115.com"

	defaultSignCacheTTL    = 120 * time.Second
	defaultLimiterInterval = 650 * time.Millisecond
	defaultLimiterBurst    = 2
	defaultListThrottle    = 160 * time.Millisecond
	defaultBatchThrottle   = 220 * time.Millisecond
	defaultRenameThrottle  = 240 * time.Millisecond
	defaultBatchChunkSize  = 50
	defaultListPageLimit   = 200
	defaultVideoPageLimit  = 1150
	defaultMaxListItems    = 50000
	defaultHTTPTimeout     = 15 * time.Second
	defaultPageRetries     = 3

	junkSizeThreshold = 50 * 1024 * 1024 // 50MB
)

var (
	reBTIH       = regexp.MustCompile(`(?i)(?:^|[?&])xt=urn:btih:([A-Za-z0-9]{32,40})(?:&|$)`)
	reED2K       = regexp.MustCompile(`(?i)^ed2k://\|file\|[^|]*\|\d+\|([0-9a-f]{32})\|`)
	reHex40      = regexp.MustCompile(`^[0-9a-fA-F]{40}$`)
	reBase32_32  = regexp.MustCompile(`^[A-Za-z2-7]{32}$`)
	reDigits     = regexp.MustCompile(`^\d+$`)
	reSignErr    = regexp.MustCompile(`(?i)(sign|签名|超时|验证|expired)`)
	reHTMLStart  = regexp.MustCompile(`(?i)^\s*<(?:!doctype|html)`)
	reJunkName   = regexp.MustCompile(`(?i)(sample|preview|trailer|广告|宣传|福利|最新地址|网址|扫码|直播|美女荷官|澳门|赌场|ad[-_. ]?ver|readme)`)
	reJunkExt    = regexp.MustCompile(`(?i)^\.(url|html?|mht|txt|apk|nfo|chm|torrent|jpe?g|png|gif|bmp)$`)
	reVideoExt   = regexp.MustCompile(`(?i)^(mp4|mkv|avi|wmv|mov|ts|m2ts|iso|flv|webm|rmvb|m4v)$`)
	reSubExt     = regexp.MustCompile(`(?i)^(srt|ass|ssa|vtt|sub|idx)$`)
	reTplToken   = regexp.MustCompile(`\$\{(\w+)\}`)
	reUnsafeChar = regexp.MustCompile(`[\\/:*?"<>|\x00-\x1f]`)
	reMultiSpace = regexp.MustCompile(`\s+`)
)

// APIError classifies 115 HTTP/API errors without ever exposing Cookie values.
type APIError struct {
	Message     string
	Status      int
	ErrCode     string
	Retryable   bool
	Duplicate   bool
	Auth        bool
	SignExpired bool
	Cooldown    time.Duration
}

func (e *APIError) Error() string {
	if e.ErrCode != "" {
		return fmt.Sprintf("%s (code=%s)", e.Message, e.ErrCode)
	}
	if e.Status > 0 {
		return fmt.Sprintf("%s (HTTP %d)", e.Message, e.Status)
	}
	return e.Message
}

// SignInfo holds the 115 offline push signature returned by ?ct=offline&ac=space.
type SignInfo struct {
	Sign   string
	Time   string
	UID    string
	Cached bool
}

// AddTaskResult captures the outcome and latency breakdown of AddTaskURL.
type AddTaskResult struct {
	Timing JobTiming
}

// OfflineTask represents an item returned by ?ct=lixian&ac=task_lists.
type OfflineTask struct {
	InfoHash    string
	Name        string
	Status      int
	FileID      string
	WpPathID    string
	PercentDone float64
}

// FileItem represents a normalized file or folder entry from webapi.115.com/files.
type FileItem struct {
	ID        string `json:"id"`
	FID       string `json:"fid"`
	CID       string `json:"cid"`
	ParentCID string `json:"parentCid"`
	Name      string `json:"name"`
	Size      int64  `json:"size"`
	PickCode  string `json:"pickcode"`
	Ext       string `json:"ext"`
	IsDir     bool   `json:"dir"`
	IsFile    bool   `json:"isFile"`
	IsVideo   bool   `json:"isVideo"`
	IsSub     bool   `json:"isSub"`
	ModTime   int64  `json:"modTime,omitempty"`
}

// ArchiveResult summarizes the actions taken by AutoArchive.
type ArchiveResult struct {
	DeletedJunk int
	Renamed     bool
	MovedToCid  string
	TargetPath  string
	FinalName   string
}

type signCacheEntry struct {
	Sign      string
	Time      string
	UID       string
	FetchedAt time.Time
}

type signCall struct {
	done chan struct{}
	res  SignInfo
	err  error
	gen  uint64
}

// priorityLimiter is a token bucket with burst=2 and steady 650ms spacing.
// High-priority push calls take precedence over background polling/archiving.
type priorityLimiter struct {
	mu          sync.Mutex
	tokens      float64
	burst       float64
	interval    time.Duration
	lastRefill  time.Time
	highWaiters int
	now         func() time.Time
}

func newPriorityLimiter(burst int, interval time.Duration, now func() time.Time) *priorityLimiter {
	if now == nil {
		now = time.Now
	}
	return &priorityLimiter{
		tokens:     float64(burst),
		burst:      float64(burst),
		interval:   interval,
		lastRefill: now(),
		now:        now,
	}
}

func (l *priorityLimiter) setInterval(interval time.Duration) {
	l.mu.Lock()
	defer l.mu.Unlock()
	l.interval = interval
}

func (l *priorityLimiter) acquire(ctx context.Context, high bool) error {
	if high {
		l.mu.Lock()
		l.highWaiters++
		l.mu.Unlock()
		defer func() {
			l.mu.Lock()
			l.highWaiters--
			l.mu.Unlock()
		}()
	}

	for {
		l.mu.Lock()
		if l.interval <= 0 {
			l.mu.Unlock()
			return nil
		}
		now := l.now()
		elapsed := now.Sub(l.lastRefill)
		if elapsed > 0 {
			l.tokens += float64(elapsed) / float64(l.interval)
			if l.tokens > l.burst {
				l.tokens = l.burst
			}
			l.lastRefill = now
		}

		// Background requests yield whenever a push request is waiting.
		if !high && l.highWaiters > 0 {
			wait := l.interval / 2
			if wait <= 0 {
				wait = 5 * time.Millisecond
			}
			l.mu.Unlock()
			timer := time.NewTimer(wait)
			select {
			case <-ctx.Done():
				timer.Stop()
				return ctx.Err()
			case <-timer.C:
			}
			continue
		}

		if l.tokens >= 1.0 {
			l.tokens -= 1.0
			l.mu.Unlock()
			return nil
		}

		need := 1.0 - l.tokens
		wait := time.Duration(need * float64(l.interval))
		if wait <= 0 {
			wait = time.Millisecond
		}
		l.mu.Unlock()

		timer := time.NewTimer(wait)
		select {
		case <-ctx.Done():
			timer.Stop()
			return ctx.Err()
		case <-timer.C:
		}
	}
}

// Client talks to 115 WebAPI with rate limiting, sign caching/singleflight, and cooldowns.
type Client struct {
	httpClient *http.Client

	mu            sync.RWMutex
	baseURL       string
	webAPIBaseURL string
	apsBaseURL    string
	cookie        string

	signMu       sync.Mutex
	signCache    signCacheEntry
	signCall     *signCall
	signGen      uint64
	signCacheTTL time.Duration

	dirMu        sync.Mutex
	dirCache     map[string]map[string]string
	dirNameMu    sync.Mutex
	dirNameCache map[string]string

	searchRT *searchRuntime

	limiter        *priorityLimiter
	cooldownUntil  atomic.Int64 // UnixMilli
	listThrottle   time.Duration
	batchThrottle  time.Duration
	renameThrottle time.Duration
	retryBaseDelay time.Duration
	now            func() time.Time
}

// NewClient constructs a 115 WebAPI client using pure Go stdlib defaults.
func NewClient(httpClient *http.Client, cookie string) *Client {
	if httpClient == nil {
		httpClient = &http.Client{Timeout: defaultHTTPTimeout}
	}
	nowFn := time.Now
	return &Client{
		httpClient:     httpClient,
		baseURL:        DefaultBaseURL,
		webAPIBaseURL:  DefaultWebAPIBaseURL,
		apsBaseURL:     DefaultAPSBaseURL,
		cookie:         strings.TrimSpace(cookie),
		signCacheTTL:   defaultSignCacheTTL,
		dirCache:       make(map[string]map[string]string),
		dirNameCache:   make(map[string]string),
		searchRT:       newSearchRuntime(),
		limiter:        newPriorityLimiter(defaultLimiterBurst, defaultLimiterInterval, nowFn),
		listThrottle:   defaultListThrottle,
		batchThrottle:  defaultBatchThrottle,
		renameThrottle: defaultRenameThrottle,
		retryBaseDelay: 350 * time.Millisecond,
		now:            nowFn,
	}
}

func (c *Client) setBaseURLs(baseURL, webAPIBaseURL string) {
	c.mu.Lock()
	defer c.mu.Unlock()
	if baseURL != "" {
		c.baseURL = strings.TrimRight(baseURL, "/")
	}
	if webAPIBaseURL != "" {
		c.webAPIBaseURL = strings.TrimRight(webAPIBaseURL, "/")
	}
}

func (c *Client) setAPSBaseURL(apsBaseURL string) {
	c.mu.Lock()
	defer c.mu.Unlock()
	if apsBaseURL != "" {
		c.apsBaseURL = strings.TrimRight(apsBaseURL, "/")
	}
}

func (c *Client) getAPSBaseURL() string {
	c.mu.RLock()
	defer c.mu.RUnlock()
	if c.apsBaseURL == "" {
		return DefaultAPSBaseURL
	}
	return c.apsBaseURL
}

func (c *Client) ensureSearchRuntime() *searchRuntime {
	c.mu.Lock()
	defer c.mu.Unlock()
	if c.searchRT == nil {
		c.searchRT = newSearchRuntime()
	}
	return c.searchRT
}

func (c *Client) setCookie(cookie string) bool {
	trimmed := strings.TrimSpace(cookie)
	c.mu.Lock()
	changed := c.cookie != trimmed
	c.cookie = trimmed
	sr := c.searchRT
	c.mu.Unlock()
	if changed {
		c.InvalidateSignCache()
		if sr != nil {
			sr.clear()
		}
	}
	return changed
}

func (c *Client) hasCookie() bool {
	c.mu.RLock()
	defer c.mu.RUnlock()
	return c.cookie != ""
}

func (c *Client) getEndpointsAndCookie() (baseURL, webAPIURL, cookie string) {
	c.mu.RLock()
	defer c.mu.RUnlock()
	return c.baseURL, c.webAPIBaseURL, c.cookie
}

// HasCachedSign reports whether a non-expired sign is currently cached.
func (c *Client) HasCachedSign() bool {
	c.signMu.Lock()
	defer c.signMu.Unlock()
	return c.signCache.Sign != "" && c.signCache.Time != "" && c.now().Sub(c.signCache.FetchedAt) < c.signCacheTTL
}

// InvalidateSignCache clears the cached offline push signature.
func (c *Client) InvalidateSignCache() {
	c.signMu.Lock()
	c.signCache = signCacheEntry{}
	c.signGen++
	c.signMu.Unlock()
}

// CooldownUntil returns the global rate-limit cooldown deadline in Unix milliseconds.
func (c *Client) CooldownUntil() int64 {
	until := c.cooldownUntil.Load()
	if until <= c.now().UnixMilli() {
		return 0
	}
	return until
}

func (c *Client) triggerCooldown(d time.Duration) {
	if d <= 0 {
		return
	}
	target := c.now().Add(d).UnixMilli()
	for {
		cur := c.cooldownUntil.Load()
		if cur >= target {
			return
		}
		if c.cooldownUntil.CompareAndSwap(cur, target) {
			return
		}
	}
}

func (c *Client) waitCooldown(ctx context.Context) error {
	for {
		until := c.cooldownUntil.Load()
		nowMs := c.now().UnixMilli()
		if until <= nowMs {
			return nil
		}
		wait := time.Duration(until-nowMs) * time.Millisecond
		timer := time.NewTimer(wait)
		select {
		case <-ctx.Done():
			timer.Stop()
			return ctx.Err()
		case <-timer.C:
		}
	}
}

func (c *Client) doRequest(ctx context.Context, method, rawURL, body, contentType string, highPriority bool, extraHeaders map[string]string) (int, []byte, error) {
	if err := c.limiter.acquire(ctx, highPriority); err != nil {
		return 0, nil, err
	}

	baseURL, _, cookie := c.getEndpointsAndCookie()
	var bodyReader io.Reader
	if body != "" {
		bodyReader = strings.NewReader(body)
	}
	req, err := http.NewRequestWithContext(ctx, method, rawURL, bodyReader)
	if err != nil {
		return 0, nil, fmt.Errorf("构造 115 请求失败: %w", err)
	}
	req.Header.Set("Accept", "application/json, text/plain, */*")
	req.Header.Set("Origin", baseURL)
	req.Header.Set("Referer", baseURL+"/?tab=offline&mode=wangpan")
	if contentType != "" {
		req.Header.Set("Content-Type", contentType)
	}
	if cookie != "" {
		req.Header.Set("Cookie", cookie)
	}
	for k, v := range extraHeaders {
		req.Header.Set(k, v)
	}

	resp, err := c.httpClient.Do(req)
	if err != nil {
		return 0, nil, &APIError{Message: "115 网络请求失败", Retryable: true}
	}
	defer resp.Body.Close()

	data, err := io.ReadAll(io.LimitReader(resp.Body, 8*1024*1024))
	if err != nil {
		return resp.StatusCode, nil, &APIError{Message: "读取 115 响应失败", Status: resp.StatusCode, Retryable: true}
	}
	return resp.StatusCode, data, nil
}

// GetSign returns a valid offline push signature using a 120s cache and singleflight dedup.
func (c *Client) GetSign(ctx context.Context, force bool) (SignInfo, error) {
	c.signMu.Lock()
	if !force && c.signCache.Sign != "" && c.signCache.Time != "" && c.now().Sub(c.signCache.FetchedAt) < c.signCacheTTL {
		res := SignInfo{
			Sign:   c.signCache.Sign,
			Time:   c.signCache.Time,
			UID:    c.signCache.UID,
			Cached: true,
		}
		c.signMu.Unlock()
		return res, nil
	}
	if force {
		c.signCache = signCacheEntry{}
		c.signGen++
	}
	if c.signCall != nil && (!force || c.signCall.gen == c.signGen) {
		call := c.signCall
		c.signMu.Unlock()
		select {
		case <-ctx.Done():
			return SignInfo{}, ctx.Err()
		case <-call.done:
			if call.err != nil {
				return SignInfo{}, call.err
			}
			// Waiters share the fetched value; Cached stays false only for the initiator
			// if needed, or true since it was merged. Reporting true avoids double counting.
			return SignInfo{
				Sign:   call.res.Sign,
				Time:   call.res.Time,
				UID:    call.res.UID,
				Cached: true,
			}, nil
		}
	}
	call := &signCall{done: make(chan struct{}), gen: c.signGen}
	c.signCall = call
	gen := c.signGen
	c.signMu.Unlock()

	res, err := c.fetchSign(ctx)

	c.signMu.Lock()
	if err == nil && c.signGen == gen {
		c.signCache = signCacheEntry{
			Sign:      res.Sign,
			Time:      res.Time,
			UID:       res.UID,
			FetchedAt: c.now(),
		}
	}
	if c.signCall == call {
		c.signCall = nil
	}
	call.res = res
	call.err = err
	close(call.done)
	c.signMu.Unlock()

	return res, err
}

func (c *Client) fetchSign(ctx context.Context) (SignInfo, error) {
	baseURL, _, _ := c.getEndpointsAndCookie()
	endpoint := fmt.Sprintf("%s/?ct=offline&ac=space&_=%d", baseURL, c.now().UnixMilli())
	status, data, err := c.doRequest(ctx, http.MethodGet, endpoint, "", "", true, nil)
	if err != nil {
		return SignInfo{}, err
	}
	if status == http.StatusTooManyRequests || status == http.StatusServiceUnavailable || status == http.StatusMethodNotAllowed {
		cd := 25 * time.Second
		if status == http.StatusMethodNotAllowed {
			cd = 35 * time.Second
		}
		c.triggerCooldown(cd)
		return SignInfo{}, &APIError{
			Message:   "115 签名接口限流",
			Status:    status,
			Retryable: true,
			Cooldown:  cd,
		}
	}
	trimmed := strings.TrimSpace(string(data))
	if reHTMLStart.MatchString(trimmed) {
		return SignInfo{}, &APIError{
			Message: "请先登录 115 账户（签名接口返回登录页）",
			Status:  status,
			Auth:    true,
		}
	}
	var payload struct {
		State  *bool           `json:"state"`
		Sign   string          `json:"sign"`
		Time   json.RawMessage `json:"time"`
		UID    json.RawMessage `json:"uid"`
		UserID json.RawMessage `json:"user_id"`
	}
	if err := json.Unmarshal(data, &payload); err != nil {
		return SignInfo{}, &APIError{
			Message:   "115 签名响应非 JSON",
			Status:    status,
			Retryable: true,
		}
	}
	timeStr := rawToString(payload.Time)
	if (payload.State != nil && !*payload.State) || payload.Sign == "" || timeStr == "" {
		return SignInfo{}, &APIError{
			Message: "115 登录失效或签名获取失败",
			Auth:    true,
		}
	}
	uid := rawToString(payload.UID)
	if uid == "" {
		uid = rawToString(payload.UserID)
	}
	return SignInfo{
		Sign:   payload.Sign,
		Time:   timeStr,
		UID:    uid,
		Cached: false,
	}, nil
}

// AddTaskURL submits a magnet/ed2k/http offline task to 115, retrying once on expired sign.
func (c *Client) AddTaskURL(ctx context.Context, link, cid string) (AddTaskResult, error) {
	return c.addTaskURLAttempt(ctx, link, cid, false, 0, c.now())
}

func (c *Client) addTaskURLAttempt(ctx context.Context, link, cid string, retried bool, accSignMs int64, startedAt time.Time) (AddTaskResult, error) {
	var res AddTaskResult
	signStart := c.now()
	signInfo, err := c.GetSign(ctx, retried)
	accSignMs += c.now().Sub(signStart).Milliseconds()
	if err != nil {
		res.Timing = JobTiming{
			SignMs:  accSignMs,
			TotalMs: c.now().Sub(startedAt).Milliseconds(),
		}
		return res, err
	}

	form := url.Values{}
	form.Set("url", strings.TrimSpace(link))
	form.Set("sign", signInfo.Sign)
	form.Set("time", signInfo.Time)
	if trimmedCid := strings.TrimSpace(cid); trimmedCid != "" && trimmedCid != "0" {
		form.Set("wp_path_id", trimmedCid)
	}

	baseURL, _, _ := c.getEndpointsAndCookie()
	endpoint := baseURL + "/web/lixian/?ct=lixian&ac=add_task_url"
	subStart := c.now()
	status, data, err := c.doRequest(
		ctx,
		http.MethodPost,
		endpoint,
		form.Encode(),
		"application/x-www-form-urlencoded; charset=UTF-8",
		true,
		map[string]string{
			"Accept":           "application/json, text/javascript, */*; q=0.01",
			"X-Requested-With": "XMLHttpRequest",
		},
	)
	submitMs := c.now().Sub(subStart).Milliseconds()
	totalMs := c.now().Sub(startedAt).Milliseconds()
	res.Timing = JobTiming{
		SignMs:     accSignMs,
		SubmitMs:   submitMs,
		TotalMs:    totalMs,
		SignCached: signInfo.Cached && !retried,
	}
	if err != nil {
		return res, err
	}

	bodyStr := strings.TrimSpace(string(data))
	if status == http.StatusTooManyRequests || status == http.StatusServiceUnavailable || status == http.StatusMethodNotAllowed || reHTMLStart.MatchString(bodyStr) {
		cd := 25 * time.Second
		if status == http.StatusMethodNotAllowed {
			cd = 40 * time.Second
		} else if reHTMLStart.MatchString(bodyStr) {
			cd = 30 * time.Second
		}
		c.triggerCooldown(cd)
		return res, &APIError{
			Message:   "115 推送触发限流或风控验证",
			Status:    status,
			Retryable: true,
			Cooldown:  cd,
		}
	}

	var payload struct {
		State     bool            `json:"state"`
		ErrCode   json.RawMessage `json:"errcode"`
		Errno     json.RawMessage `json:"errno"`
		ErrNo     json.RawMessage `json:"errNo"`
		ErrorCode json.RawMessage `json:"error_code"`
		ErrorMsg  string          `json:"error_msg"`
		Error     string          `json:"error"`
		Msg       string          `json:"msg"`
	}
	if err := json.Unmarshal(data, &payload); err != nil {
		cd := 20 * time.Second
		c.triggerCooldown(cd)
		return res, &APIError{
			Message:   "115 推送响应解析失败（可能触发验证）",
			Status:    status,
			Retryable: true,
			Cooldown:  cd,
		}
	}

	if payload.State {
		return res, nil
	}

	errCode := firstNonEmpty(
		rawToString(payload.ErrCode),
		rawToString(payload.Errno),
		rawToString(payload.ErrNo),
		rawToString(payload.ErrorCode),
	)
	msg := firstNonEmpty(payload.ErrorMsg, payload.Error, payload.Msg, "未知错误")

	if errCode == "10008" || strings.Contains(msg, "已存在") || strings.Contains(msg, "重复的链接") {
		return res, &APIError{
			Message:   "115 中已存在该任务",
			ErrCode:   errCode,
			Duplicate: true,
		}
	}

	if !retried && reSignErr.MatchString(msg+" "+errCode) {
		c.InvalidateSignCache()
		return c.addTaskURLAttempt(ctx, link, cid, true, accSignMs, startedAt)
	}

	return res, &APIError{
		Message:     "115 推送失败: " + msg,
		ErrCode:     errCode,
		SignExpired: reSignErr.MatchString(msg + " " + errCode),
	}
}

// TaskLists fetches page 1 of 115 offline tasks to batch-match all polling jobs.
func (c *Client) TaskLists(ctx context.Context) ([]OfflineTask, error) {
	baseURL, _, _ := c.getEndpointsAndCookie()
	endpoint := fmt.Sprintf("%s/web/lixian/?ct=lixian&ac=task_lists&page=1&_=%d", baseURL, c.now().UnixMilli())
	status, data, err := c.doRequest(ctx, http.MethodGet, endpoint, "", "", false, nil)
	if err != nil {
		return nil, err
	}
	if status == http.StatusTooManyRequests || status == http.StatusServiceUnavailable || status == http.StatusMethodNotAllowed {
		cd := 25 * time.Second
		if status == http.StatusMethodNotAllowed {
			cd = 35 * time.Second
		}
		c.triggerCooldown(cd)
		return nil, &APIError{
			Message:   "115 离线列表接口限流",
			Status:    status,
			Retryable: true,
			Cooldown:  cd,
		}
	}
	var payload struct {
		State *bool `json:"state"`
		Tasks []struct {
			InfoHash    string          `json:"info_hash"`
			Name        string          `json:"name"`
			Status      json.RawMessage `json:"status"`
			FileID      json.RawMessage `json:"file_id"`
			WpPathID    json.RawMessage `json:"wp_path_id"`
			PercentDone json.RawMessage `json:"percentDone"`
		} `json:"tasks"`
		Data []struct {
			InfoHash    string          `json:"info_hash"`
			Name        string          `json:"name"`
			Status      json.RawMessage `json:"status"`
			FileID      json.RawMessage `json:"file_id"`
			WpPathID    json.RawMessage `json:"wp_path_id"`
			PercentDone json.RawMessage `json:"percentDone"`
		} `json:"data"`
	}
	if err := json.Unmarshal(data, &payload); err != nil {
		return nil, &APIError{Message: "115 离线列表响应解析失败", Status: status, Retryable: true}
	}
	if payload.State != nil && !*payload.State {
		return nil, &APIError{Message: "读取 115 离线列表失败", Retryable: false}
	}
	raw := payload.Tasks
	if len(raw) == 0 {
		raw = payload.Data
	}
	out := make([]OfflineTask, 0, len(raw))
	for _, t := range raw {
		pct, _ := strconv.ParseFloat(rawToString(t.PercentDone), 64)
		out = append(out, OfflineTask{
			InfoHash:    strings.ToLower(strings.TrimSpace(t.InfoHash)),
			Name:        t.Name,
			Status:      int(rawToInt64(t.Status)),
			FileID:      rawToString(t.FileID),
			WpPathID:    rawToString(t.WpPathID),
			PercentDone: pct,
		})
	}
	return out, nil
}

func (c *Client) fetchDirPageWithRetry(ctx context.Context, endpoint string) (*dirPageResp, error) {
	var lastErr error
	for attempt := 0; attempt < defaultPageRetries; attempt++ {
		if err := c.waitCooldown(ctx); err != nil {
			return nil, err
		}
		page, err := c.fetchDirPage(ctx, endpoint)
		if err == nil {
			return page, nil
		}
		lastErr = err
		var apiErr *APIError
		if !errors.As(err, &apiErr) || !apiErr.Retryable {
			return nil, err
		}
		if attempt+1 < defaultPageRetries {
			delay := c.retryBaseDelay << attempt
			if apiErr.Cooldown > delay && apiErr.Cooldown <= 5*time.Second {
				delay = apiErr.Cooldown
			}
			if err := sleepCtx(ctx, delay); err != nil {
				return nil, err
			}
		}
	}
	return nil, lastErr
}

func pageErrCode(p *dirPageResp) string {
	if p == nil {
		return ""
	}
	return firstNonEmpty(rawToString(p.ErrNo), rawToString(p.Errno))
}

func pageIsSortLimitErr(p *dirPageResp) bool {
	if p == nil || p.State == nil || *p.State {
		return false
	}
	code := pageErrCode(p)
	return code == "20130827"
}

// ListDir returns all files and folders inside cid, handling full pagination,
// aps.115.com natsort fallback (errNo=20130827), cooldowns, and retry backoff.
func (c *Client) ListDir(ctx context.Context, cid string) ([]FileItem, error) {
	targetCid := strings.TrimSpace(cid)
	if targetCid == "" {
		targetCid = "0"
	}
	_, webAPIURL, _ := c.getEndpointsAndCookie()
	apsURL := c.getAPSBaseURL()

	var all []FileItem
	offset := 0
	useAPS := false
	for offset < defaultMaxListItems {
		var endpoint string
		if useAPS {
			endpoint = fmt.Sprintf(
				"%s/natsort/files.php?aid=1&cid=%s&offset=%d&limit=%d&show_dir=1&o=file_name&asc=1&natsort=1&fc_mix=0&format=json",
				apsURL, url.QueryEscape(targetCid), offset, defaultListPageLimit,
			)
		} else {
			endpoint = fmt.Sprintf(
				"%s/files?aid=1&cid=%s&offset=%d&limit=%d&show_dir=1&o=user_ptime&asc=0&natsort=1&format=json",
				webAPIURL, url.QueryEscape(targetCid), offset, defaultListPageLimit,
			)
		}
		page, err := c.fetchDirPageWithRetry(ctx, endpoint)
		if err != nil {
			return nil, err
		}
		if !useAPS && pageIsSortLimitErr(page) {
			useAPS = true
			endpoint = fmt.Sprintf(
				"%s/natsort/files.php?aid=1&cid=%s&offset=%d&limit=%d&show_dir=1&o=file_name&asc=1&natsort=1&fc_mix=0&format=json",
				apsURL, url.QueryEscape(targetCid), offset, defaultListPageLimit,
			)
			page, err = c.fetchDirPageWithRetry(ctx, endpoint)
			if err != nil {
				return nil, err
			}
		}
		if page.State != nil && !*page.State && offset == 0 && !useAPS {
			fallback := fmt.Sprintf(
				"%s/files?aid=1&cid=%s&offset=0&limit=%d&show_dir=1&o=file_name&asc=1&format=json",
				webAPIURL, url.QueryEscape(targetCid), defaultListPageLimit,
			)
			page, err = c.fetchDirPageWithRetry(ctx, fallback)
			if err != nil {
				return nil, err
			}
			if pageIsSortLimitErr(page) {
				useAPS = true
				apsEP := fmt.Sprintf(
					"%s/natsort/files.php?aid=1&cid=%s&offset=0&limit=%d&show_dir=1&o=file_name&asc=1&natsort=1&fc_mix=0&format=json",
					apsURL, url.QueryEscape(targetCid), defaultListPageLimit,
				)
				page, err = c.fetchDirPageWithRetry(ctx, apsEP)
				if err != nil {
					return nil, err
				}
			}
		}
		if page.State != nil && !*page.State {
			return nil, &APIError{
				Message: firstNonEmpty(page.Error, page.ErrorMsg, "读取 115 目录失败"),
				ErrCode: pageErrCode(page),
			}
		}

		items := make([]FileItem, 0, len(page.Data))
		for _, raw := range page.Data {
			items = append(items, mapFileItem(raw))
		}
		all = append(all, items...)
		total := int(rawToInt64(page.Count))
		if len(items) == 0 || (total > 0 && len(all) >= total) {
			break
		}
		offset += len(items)
		if err := sleepCtx(ctx, c.listThrottle); err != nil {
			return nil, err
		}
	}
	return all, nil
}

// ListDirPage fetches a single page of a directory ordered by most recently modified first.
func (c *Client) ListDirPage(ctx context.Context, cid string, offset, limit int) ([]FileItem, int, error) {
	targetCid := strings.TrimSpace(cid)
	if targetCid == "" {
		targetCid = "0"
	}
	if limit <= 0 {
		limit = 50
	}
	if limit > defaultVideoPageLimit {
		limit = defaultVideoPageLimit
	}
	if offset < 0 {
		offset = 0
	}
	_, webAPIURL, _ := c.getEndpointsAndCookie()
	endpoint := fmt.Sprintf(
		"%s/files?aid=1&cid=%s&offset=%d&limit=%d&show_dir=1&o=user_ptime&asc=0&format=json",
		webAPIURL, url.QueryEscape(targetCid), offset, limit,
	)
	page, err := c.fetchDirPageWithRetry(ctx, endpoint)
	if err != nil {
		return nil, 0, err
	}
	if pageIsSortLimitErr(page) {
		apsEP := fmt.Sprintf(
			"%s/natsort/files.php?aid=1&cid=%s&offset=%d&limit=%d&show_dir=1&o=user_ptime&asc=0&fc_mix=0&format=json",
			c.getAPSBaseURL(), url.QueryEscape(targetCid), offset, limit,
		)
		page, err = c.fetchDirPageWithRetry(ctx, apsEP)
		if err != nil {
			return nil, 0, err
		}
	}
	if page.State != nil && !*page.State {
		return nil, 0, &APIError{
			Message: firstNonEmpty(page.Error, page.ErrorMsg, "读取 115 目录分页失败"),
			ErrCode: pageErrCode(page),
		}
	}
	items := make([]FileItem, 0, len(page.Data))
	for _, raw := range page.Data {
		items = append(items, mapFileItem(raw))
	}
	return items, int(rawToInt64(page.Count)), nil
}

// ListAllVideos fetches a flat page of video files across cid (type=4, show_dir=0),
// ordered by newest modification time first.
func (c *Client) ListAllVideos(ctx context.Context, cid string, offset, limit int) ([]FileItem, int, error) {
	targetCid := strings.TrimSpace(cid)
	if targetCid == "" {
		targetCid = "0"
	}
	if limit <= 0 {
		limit = defaultVideoPageLimit
	}
	if limit > defaultVideoPageLimit {
		limit = defaultVideoPageLimit
	}
	if offset < 0 {
		offset = 0
	}
	_, webAPIURL, _ := c.getEndpointsAndCookie()
	endpoint := fmt.Sprintf(
		"%s/files?aid=1&cid=%s&type=4&show_dir=0&o=user_ptime&asc=0&offset=%d&limit=%d&format=json",
		webAPIURL, url.QueryEscape(targetCid), offset, limit,
	)
	page, err := c.fetchDirPageWithRetry(ctx, endpoint)
	if err != nil {
		return nil, 0, err
	}
	if page.State != nil && !*page.State {
		return nil, 0, &APIError{
			Message: firstNonEmpty(page.Error, page.ErrorMsg, "读取 115 视频流失败"),
			ErrCode: pageErrCode(page),
		}
	}
	items := make([]FileItem, 0, len(page.Data))
	for _, raw := range page.Data {
		it := mapFileItem(raw)
		if it.IsFile {
			it.IsVideo = true
		}
		items = append(items, it)
	}
	return items, int(rawToInt64(page.Count)), nil
}

// GetDirName resolves and caches the folder name for cid via the path breadcrumb returned by /files.
func (c *Client) GetDirName(ctx context.Context, cid string) (string, error) {
	targetCid := strings.TrimSpace(cid)
	if targetCid == "" || targetCid == "0" {
		return "", nil
	}
	c.dirNameMu.Lock()
	if name, ok := c.dirNameCache[targetCid]; ok {
		c.dirNameMu.Unlock()
		return name, nil
	}
	c.dirNameMu.Unlock()

	_, webAPIURL, _ := c.getEndpointsAndCookie()
	endpoint := fmt.Sprintf(
		"%s/files?aid=1&cid=%s&offset=0&limit=1&show_dir=1&format=json",
		webAPIURL, url.QueryEscape(targetCid),
	)
	page, err := c.fetchDirPageWithRetry(ctx, endpoint)
	if err != nil {
		return "", err
	}
	if page.State != nil && !*page.State {
		return "", &APIError{
			Message: firstNonEmpty(page.Error, page.ErrorMsg, "查询目录名称失败"),
			ErrCode: pageErrCode(page),
		}
	}
	name := ""
	for i := len(page.Path) - 1; i >= 0; i-- {
		if rawToString(page.Path[i].CID) == targetCid || i == len(page.Path)-1 {
			name = strings.TrimSpace(page.Path[i].Name)
			if name != "" {
				break
			}
		}
	}
	c.dirNameMu.Lock()
	if len(c.dirNameCache) >= 2000 {
		for k := range c.dirNameCache {
			delete(c.dirNameCache, k)
			break
		}
	}
	c.dirNameCache[targetCid] = name
	c.dirNameMu.Unlock()
	return name, nil
}

type dirPathItem struct {
	CID  json.RawMessage `json:"cid"`
	Name string          `json:"name"`
}

type dirPageResp struct {
	State    *bool             `json:"state"`
	ErrNo    json.RawMessage   `json:"errNo"`
	Errno    json.RawMessage   `json:"errno"`
	Error    string            `json:"error"`
	ErrorMsg string            `json:"error_msg"`
	Count    json.RawMessage   `json:"count"`
	Path     []dirPathItem     `json:"path"`
	Data     []rawFileListItem `json:"data"`
}

type rawFileListItem struct {
	FID      json.RawMessage `json:"fid"`
	CID      json.RawMessage `json:"cid"`
	PID      json.RawMessage `json:"pid"`
	N        string          `json:"n"`
	FileName string          `json:"file_name"`
	S        json.RawMessage `json:"s"`
	Size     json.RawMessage `json:"size"`
	PC       string          `json:"pc"`
	PickCode string          `json:"pick_code"`
	Ico      string          `json:"ico"`
	IV       json.RawMessage `json:"iv"`
	TP       json.RawMessage `json:"tp"`
	TE       json.RawMessage `json:"te"`
	T        json.RawMessage `json:"t"`
}

func (c *Client) fetchDirPage(ctx context.Context, endpoint string) (*dirPageResp, error) {
	status, data, err := c.doRequest(ctx, http.MethodGet, endpoint, "", "", false, nil)
	if err != nil {
		return nil, err
	}
	if status == http.StatusTooManyRequests || status == http.StatusServiceUnavailable || status == http.StatusMethodNotAllowed {
		c.triggerCooldown(25 * time.Second)
		return nil, &APIError{Message: "读取 115 目录限流", Status: status, Retryable: true, Cooldown: 25 * time.Second}
	}
	var page dirPageResp
	if err := json.Unmarshal(data, &page); err != nil {
		return nil, &APIError{Message: "读取 115 目录响应解析失败", Status: status, Retryable: true}
	}
	return &page, nil
}

func mapFileItem(it rawFileListItem) FileItem {
	fid := rawToString(it.FID)
	cid := rawToString(it.CID)
	pid := rawToString(it.PID)
	isFile := fid != ""
	name := firstNonEmpty(it.N, it.FileName)
	size := rawToInt64(it.S)
	if size == 0 {
		size = rawToInt64(it.Size)
	}
	ext := strings.ToLower(strings.TrimPrefix(filepath.Ext(name), "."))
	if ext == "" {
		ext = strings.ToLower(strings.TrimSpace(it.Ico))
	}
	isVideo := isFile && (rawToInt64(it.IV) == 1 || reVideoExt.MatchString(ext))
	isSub := isFile && reSubExt.MatchString(ext)
	parentCid := pid
	if isFile {
		parentCid = cid
	}
	if parentCid == "" {
		parentCid = "0"
	}
	id := fid
	if !isFile {
		id = cid
	}
	modTime := rawToInt64(it.TP)
	if modTime == 0 {
		modTime = rawToInt64(it.TE)
	}
	if modTime == 0 {
		modTime = rawToInt64(it.T)
	}
	return FileItem{
		ID:        id,
		FID:       fid,
		CID:       cid,
		ParentCID: parentCid,
		Name:      name,
		Size:      size,
		PickCode:  firstNonEmpty(it.PC, it.PickCode),
		Ext:       ext,
		IsDir:     !isFile && cid != "",
		IsFile:    isFile,
		IsVideo:   isVideo,
		IsSub:     isSub,
		ModTime:   modTime,
	}
}

func (c *Client) postWebAPIForm(ctx context.Context, path string, body string, label string) (json.RawMessage, error) {
	baseURL, webAPIURL, _ := c.getEndpointsAndCookie()
	endpoint := webAPIURL + path
	status, data, err := c.doRequest(
		ctx,
		http.MethodPost,
		endpoint,
		body,
		"application/x-www-form-urlencoded; charset=UTF-8",
		false,
		map[string]string{
			"Origin":  baseURL,
			"Referer": baseURL + "/",
		},
	)
	if err != nil {
		return nil, err
	}
	if status == http.StatusTooManyRequests || status == http.StatusServiceUnavailable || status == http.StatusMethodNotAllowed {
		c.triggerCooldown(25 * time.Second)
		return nil, &APIError{Message: label + "限流", Status: status, Retryable: true, Cooldown: 25 * time.Second}
	}
	var payload struct {
		State    *bool           `json:"state"`
		ErrCode  json.RawMessage `json:"errcode"`
		Errno    json.RawMessage `json:"errno"`
		ErrNo    json.RawMessage `json:"errNo"`
		ErrorMsg string          `json:"error_msg"`
		Error    string          `json:"error"`
		Msg      string          `json:"msg"`
		CID      json.RawMessage `json:"cid"`
		Data     json.RawMessage `json:"data"`
	}
	if err := json.Unmarshal(data, &payload); err != nil {
		return nil, &APIError{Message: label + "响应解析失败", Status: status, Retryable: true}
	}
	if payload.State != nil && !*payload.State {
		return nil, &APIError{
			Message: label + "失败: " + firstNonEmpty(payload.ErrorMsg, payload.Error, payload.Msg, "未知错误"),
			ErrCode: firstNonEmpty(rawToString(payload.ErrCode), rawToString(payload.Errno), rawToString(payload.ErrNo)),
		}
	}
	if len(payload.Data) > 0 && string(payload.Data) != "null" {
		return payload.Data, nil
	}
	return data, nil
}

// Mkdir creates a directory named cname under pid and returns its CID.
func (c *Client) Mkdir(ctx context.Context, pid, cname string) (string, error) {
	if strings.TrimSpace(pid) == "" {
		pid = "0"
	}
	safeName := sanitizePathSegment(cname)
	if safeName == "" {
		return "", errors.New("新建目录名为空")
	}
	form := url.Values{}
	form.Set("pid", pid)
	form.Set("cname", safeName)
	raw, err := c.postWebAPIForm(ctx, "/files/add", form.Encode(), "新建目录")
	if err != nil {
		return "", err
	}
	var obj struct {
		CID        json.RawMessage `json:"cid"`
		FileID     json.RawMessage `json:"file_id"`
		CategoryID json.RawMessage `json:"category_id"`
		ID         json.RawMessage `json:"id"`
	}
	if err := json.Unmarshal(raw, &obj); err != nil {
		return "", fmt.Errorf("解析新建目录 CID 失败: %w", err)
	}
	cid := firstNonEmpty(rawToString(obj.CID), rawToString(obj.FileID), rawToString(obj.CategoryID), rawToString(obj.ID))
	if cid == "" || cid == "0" {
		return "", fmt.Errorf("新建目录 %q 未返回有效 CID", safeName)
	}
	return cid, nil
}

// EnsureDirPath ensures all sanitized path segments exist under rootCid, backed by dirCache.
func (c *Client) EnsureDirPath(ctx context.Context, rootCid, pathTpl string) (string, error) {
	curCid := strings.TrimSpace(rootCid)
	if curCid == "" {
		curCid = "0"
	}
	segs := splitSanitizedPath(pathTpl)
	for _, seg := range segs {
		if cid, ok := c.getCachedChildDir(curCid, seg); ok {
			curCid = cid
			continue
		}
		dirMap, err := c.loadDirCache(ctx, curCid, false)
		if err != nil {
			return "", err
		}
		if cid, ok := dirMap[seg]; ok {
			curCid = cid
			continue
		}
		if err := sleepCtx(ctx, c.batchThrottle); err != nil {
			return "", err
		}
		nextCid, mkErr := c.Mkdir(ctx, curCid, seg)
		if mkErr != nil {
			// Concurrent creation (e.g. errNo 20004): refresh cache once before giving up.
			refreshed, listErr := c.loadDirCache(ctx, curCid, true)
			if listErr == nil {
				if existing, ok := refreshed[seg]; ok {
					curCid = existing
					continue
				}
			}
			return "", mkErr
		}
		c.setCachedChildDir(curCid, seg, nextCid)
		curCid = nextCid
	}
	return curCid, nil
}

func (c *Client) getCachedChildDir(parentCid, name string) (string, bool) {
	c.dirMu.Lock()
	defer c.dirMu.Unlock()
	if m, ok := c.dirCache[parentCid]; ok {
		cid, exists := m[name]
		return cid, exists
	}
	return "", false
}

func (c *Client) setCachedChildDir(parentCid, name, cid string) {
	c.dirMu.Lock()
	defer c.dirMu.Unlock()
	if c.dirCache[parentCid] == nil {
		c.dirCache[parentCid] = make(map[string]string)
	}
	c.dirCache[parentCid][name] = cid
}

func (c *Client) loadDirCache(ctx context.Context, parentCid string, force bool) (map[string]string, error) {
	c.dirMu.Lock()
	if !force {
		if existing, ok := c.dirCache[parentCid]; ok {
			cp := make(map[string]string, len(existing))
			for k, v := range existing {
				cp[k] = v
			}
			c.dirMu.Unlock()
			return cp, nil
		}
	}
	c.dirMu.Unlock()

	items, err := c.ListDir(ctx, parentCid)
	if err != nil {
		return nil, err
	}
	dirMap := make(map[string]string)
	for _, it := range items {
		if it.IsDir && it.CID != "" && it.Name != "" {
			if _, exists := dirMap[it.Name]; !exists {
				dirMap[it.Name] = it.CID
			}
		}
	}
	c.dirMu.Lock()
	c.dirCache[parentCid] = dirMap
	cp := make(map[string]string, len(dirMap))
	for k, v := range dirMap {
		cp[k] = v
	}
	c.dirMu.Unlock()
	return cp, nil
}

// RenameFile renames a file via webapi.115.com/files/edit with 240ms throttling.
func (c *Client) RenameFile(ctx context.Context, fid, newName string) error {
	fid = strings.TrimSpace(fid)
	safe := sanitizeFileName(newName)
	if fid == "" || safe == "" {
		return errors.New("改名参数无效")
	}
	if err := sleepCtx(ctx, c.renameThrottle); err != nil {
		return err
	}
	form := url.Values{}
	form.Set("fid", fid)
	form.Set("file_name", safe)
	_, err := c.postWebAPIForm(ctx, "/files/edit", form.Encode(), "改名")
	return err
}

// MoveFiles moves files in chunks of 50 using pid=<targetCid> (never to_cid!).
func (c *Client) MoveFiles(ctx context.Context, fids []string, targetCid string) error {
	list := compactNonEmpty(fids)
	if len(list) == 0 {
		return nil
	}
	targetPid := strings.TrimSpace(targetCid)
	if targetPid == "" || targetPid == "0" || !reDigits.MatchString(targetPid) {
		return fmt.Errorf("安全拦截：目标目录 CID 无效 (%s)，已阻止移动到根目录", targetPid)
	}
	for i := 0; i < len(list); i += defaultBatchChunkSize {
		end := i + defaultBatchChunkSize
		if end > len(list) {
			end = len(list)
		}
		form := url.Values{}
		for j, id := range list[i:end] {
			form.Set(fmt.Sprintf("fid[%d]", j), id)
		}
		form.Set("pid", targetPid)
		if _, err := c.postWebAPIForm(ctx, "/files/move", form.Encode(), "移动"); err != nil {
			return err
		}
		if end < len(list) {
			if err := sleepCtx(ctx, c.batchThrottle); err != nil {
				return err
			}
		}
	}
	return nil
}

// RemoveFiles removes files to recycle bin in chunks of 50 with 220ms throttling.
func (c *Client) RemoveFiles(ctx context.Context, fids []string) error {
	list := compactNonEmpty(fids)
	if len(list) == 0 {
		return nil
	}
	for i := 0; i < len(list); i += defaultBatchChunkSize {
		end := i + defaultBatchChunkSize
		if end > len(list) {
			end = len(list)
		}
		form := url.Values{}
		for j, id := range list[i:end] {
			form.Set(fmt.Sprintf("fid[%d]", j), id)
		}
		form.Set("ignore_warn", "1")
		if _, err := c.postWebAPIForm(ctx, "/rb/delete", form.Encode(), "清理垃圾"); err != nil {
			return err
		}
		if end < len(list) {
			if err := sleepCtx(ctx, c.batchThrottle); err != nil {
				return err
			}
		}
	}
	return nil
}

// isJunkFile applies the strict 115Fusion/JavdbFusion junk rules:
// never deletes directories, subtitles, or files >= 50MB.
func isJunkFile(it FileItem) bool {
	if !it.IsFile || it.IsDir || it.IsSub {
		return false
	}
	if it.Size >= junkSizeThreshold {
		return false
	}
	if it.Size == 0 {
		return true
	}
	ext := strings.ToLower(filepath.Ext(it.Name))
	if reJunkExt.MatchString(ext) {
		return true
	}
	if reJunkName.MatchString(it.Name) {
		return true
	}
	if it.IsVideo && it.Size > 0 && it.Size < junkSizeThreshold {
		return true
	}
	return false
}

// AutoArchive cleans junk, renames the main video using job.FileTpl (default ${code}),
// ensures the destination directory hierarchy, and moves the video (+ subtitles).
func (c *Client) AutoArchive(ctx context.Context, primaryCid, fallbackCid string, job *Job) (ArchiveResult, error) {
	var res ArchiveResult
	primaryCid = strings.TrimSpace(primaryCid)
	fallbackCid = strings.TrimSpace(fallbackCid)

	sourceCid := ""
	sharedScope := false
	if primaryCid != "" && primaryCid != "0" && primaryCid != fallbackCid {
		sourceCid = primaryCid
	} else if fallbackCid != "" {
		sourceCid = fallbackCid
		sharedScope = true
	} else {
		sourceCid = "0"
		sharedScope = true
	}

	items, err := c.ListDir(ctx, sourceCid)
	if err != nil {
		if !sharedScope && fallbackCid != "" && fallbackCid != sourceCid {
			sourceCid = fallbackCid
			sharedScope = true
			items, err = c.ListDir(ctx, sourceCid)
		}
		if err != nil {
			return res, err
		}
	}

	scoped := items
	if sharedScope && job.Code != "" {
		var matched []FileItem
		for _, it := range items {
			if it.IsFile && MatchesMovieCode(it.Name, job.Code) {
				matched = append(matched, it)
			}
		}
		scoped = matched
	}

	var junkFIDs []string
	var videos []FileItem
	var subs []FileItem
	for _, it := range scoped {
		if !it.IsFile {
			continue
		}
		if job.CleanJunk && isJunkFile(it) {
			junkFIDs = append(junkFIDs, it.FID)
			continue
		}
		if it.IsVideo && it.Size >= junkSizeThreshold {
			videos = append(videos, it)
		} else if it.IsSub {
			subs = append(subs, it)
		}
	}

	// Fallback: if no >=50MB video was found (e.g., short test clip when CleanJunk=false),
	// still pick the largest non-junk video.
	if len(videos) == 0 {
		for _, it := range scoped {
			if it.IsFile && it.IsVideo && !(job.CleanJunk && isJunkFile(it)) {
				videos = append(videos, it)
			}
		}
	}

	if len(junkFIDs) > 0 {
		if err := c.RemoveFiles(ctx, junkFIDs); err != nil {
			return res, err
		}
		res.DeletedJunk = len(junkFIDs)
	}

	if len(videos) == 0 {
		return res, errors.New("归档目录下未找到正片视频文件")
	}

	sort.Slice(videos, func(i, j int) bool {
		return videos[i].Size > videos[j].Size
	})
	mainVideo := videos[0]
	res.FinalName = mainVideo.Name

	vars := map[string]string{
		"code":   sanitizePathSegment(job.Code),
		"actor":  sanitizePathSegment(job.Actor),
		"maker":  sanitizePathSegment(job.Maker),
		"series": sanitizePathSegment(job.Series),
		"title":  sanitizePathSegment(job.Title),
	}

	fileTpl := strings.TrimSpace(job.FileTpl)
	if fileTpl == "" {
		fileTpl = "${code}"
	}
	baseName := sanitizePathSegment(renderTemplate(fileTpl, vars))
	if baseName != "" {
		ext := strings.ToLower(filepath.Ext(mainVideo.Name))
		targetName := baseName + ext
		if targetName != mainVideo.Name {
			if err := c.RenameFile(ctx, mainVideo.FID, targetName); err != nil {
				return res, err
			}
			res.Renamed = true
			res.FinalName = targetName
		}
		// Keep a single paired subtitle aligned with the renamed video.
		if len(subs) == 1 {
			subExt := strings.ToLower(filepath.Ext(subs[0].Name))
			newSubName := baseName + subExt
			if newSubName != subs[0].Name {
				if err := c.RenameFile(ctx, subs[0].FID, newSubName); err == nil {
					subs[0].Name = newSubName
				}
			}
		}
	}

	pathParts := make([]string, 0, 2)
	if dt := strings.TrimSpace(job.DirTpl); dt != "" {
		if rendered := renderTemplatePath(dt, vars); rendered != "" {
			pathParts = append(pathParts, rendered)
		}
	}
	if ft := strings.TrimSpace(job.FolderTpl); ft != "" {
		if rendered := renderTemplatePath(ft, vars); rendered != "" {
			pathParts = append(pathParts, rendered)
		}
	}
	combinedPath := strings.Join(pathParts, "/")
	if combinedPath != "" {
		rootCid := strings.TrimSpace(job.Cid)
		if rootCid == "" {
			rootCid = "0"
		}
		destCid, err := c.EnsureDirPath(ctx, rootCid, combinedPath)
		if err != nil {
			return res, err
		}
		res.TargetPath = combinedPath
		if destCid != "" && destCid != "0" && destCid != sourceCid {
			toMove := make([]string, 0, 1+len(subs))
			toMove = append(toMove, mainVideo.FID)
			for _, s := range subs {
				toMove = append(toMove, s.FID)
			}
			if err := c.MoveFiles(ctx, toMove, destCid); err != nil {
				return res, err
			}
			res.MovedToCid = destCid
		}
	}
	return res, nil
}

// ExtractHashKey extracts a canonical deduplication hash key and optional lowercase btih.
// Supports 40-char hex btih, 32-char base32 btih, and 32-char ed2k hash.
func ExtractHashKey(link string) (hashKey string, btih string) {
	trimmed := strings.TrimSpace(link)
	if trimmed == "" {
		return "", ""
	}
	if m := reBTIH.FindStringSubmatch(trimmed); len(m) == 2 {
		raw := strings.TrimSpace(m[1])
		if reHex40.MatchString(raw) {
			h := strings.ToLower(raw)
			return "btih:" + h, h
		}
		if reBase32_32.MatchString(raw) {
			decoded, err := base32.StdEncoding.WithPadding(base32.NoPadding).DecodeString(strings.ToUpper(raw))
			if err == nil && len(decoded) == 20 {
				h := strings.ToLower(hex.EncodeToString(decoded))
				return "btih:" + h, h
			}
		}
	}
	if m := reED2K.FindStringSubmatch(trimmed); len(m) == 2 {
		return "ed2k:" + strings.ToLower(m[1]), ""
	}
	return "", ""
}

func renderTemplate(tpl string, vars map[string]string) string {
	out := reTplToken.ReplaceAllStringFunc(tpl, func(tok string) string {
		key := strings.TrimSuffix(strings.TrimPrefix(tok, "${"), "}")
		return vars[key]
	})
	return strings.TrimSpace(reMultiSpace.ReplaceAllString(out, " "))
}

func renderTemplatePath(tpl string, vars map[string]string) string {
	rawSegs := strings.FieldsFunc(tpl, func(r rune) bool { return r == '/' || r == '\\' })
	clean := make([]string, 0, len(rawSegs))
	for _, seg := range rawSegs {
		rendered := sanitizePathSegment(renderTemplate(seg, vars))
		if rendered != "" {
			clean = append(clean, rendered)
		}
	}
	return strings.Join(clean, "/")
}

func splitSanitizedPath(p string) []string {
	rawSegs := strings.FieldsFunc(p, func(r rune) bool { return r == '/' || r == '\\' })
	clean := make([]string, 0, len(rawSegs))
	for _, seg := range rawSegs {
		s := sanitizePathSegment(seg)
		if s != "" {
			clean = append(clean, s)
		}
	}
	return clean
}

func sanitizePathSegment(s string) string {
	s = strings.ReplaceAll(s, "..", "")
	s = reUnsafeChar.ReplaceAllString(s, " ")
	s = strings.TrimSpace(reMultiSpace.ReplaceAllString(s, " "))
	s = strings.Trim(s, ".")
	s = strings.TrimSpace(s)
	return s
}

func sanitizeFileName(name string) string {
	ext := filepath.Ext(name)
	base := strings.TrimSuffix(name, ext)
	base = sanitizePathSegment(base)
	ext = reUnsafeChar.ReplaceAllString(ext, "")
	if base == "" {
		return ""
	}
	return base + ext
}

func rawToString(raw json.RawMessage) string {
	s := strings.TrimSpace(string(raw))
	if s == "" || s == "null" {
		return ""
	}
	var str string
	if err := json.Unmarshal(raw, &str); err == nil {
		return strings.TrimSpace(str)
	}
	return strings.Trim(s, `"`)
}

func rawToInt64(raw json.RawMessage) int64 {
	s := rawToString(raw)
	if s == "" {
		return 0
	}
	if n, err := strconv.ParseInt(s, 10, 64); err == nil {
		return n
	}
	if f, err := strconv.ParseFloat(s, 64); err == nil {
		return int64(f)
	}
	return 0
}

func firstNonEmpty(vals ...string) string {
	for _, v := range vals {
		if t := strings.TrimSpace(v); t != "" {
			return t
		}
	}
	return ""
}

func compactNonEmpty(in []string) []string {
	out := make([]string, 0, len(in))
	for _, s := range in {
		if t := strings.TrimSpace(s); t != "" {
			out = append(out, t)
		}
	}
	return out
}

func sleepCtx(ctx context.Context, d time.Duration) error {
	if d <= 0 {
		return nil
	}
	timer := time.NewTimer(d)
	defer timer.Stop()
	select {
	case <-ctx.Done():
		return ctx.Err()
	case <-timer.C:
		return nil
	}
}
