package pan115

import (
	"context"
	"crypto/rand"
	"encoding/hex"
	"encoding/json"
	"errors"
	"fmt"
	"net/http"
	"os"
	"os/exec"
	"path/filepath"
	"runtime"
	"sort"
	"strings"
	"sync"
	"time"
)

type JobStatus string

const (
	StatusQueued     JobStatus = "queued"
	StatusSubmitting JobStatus = "submitting"
	StatusPolling    JobStatus = "polling"
	StatusArchiving  JobStatus = "archiving"
	StatusDone       JobStatus = "done"
	StatusFailed     JobStatus = "failed"
)

const (
	jobsFileName       = "pan115_jobs.json"
	maxSubmitAttempts  = 3
	maxPollAttempts    = 8
	defaultFileTpl     = "${code}"
	persistVersion     = 1
)

type JobTiming struct {
	SignMs     int64 `json:"signMs"`
	SubmitMs   int64 `json:"submitMs"`
	TotalMs    int64 `json:"totalMs"`
	SignCached bool  `json:"signCached"`
}

type Job struct {
	ID          string    `json:"id"`
	Link        string    `json:"link"`
	HashKey     string    `json:"hashKey"`
	Code        string    `json:"code"`
	Title       string    `json:"title"`
	Actor       string    `json:"actor"`
	Maker       string    `json:"maker"`
	Series      string    `json:"series"`
	Cid         string    `json:"cid"`
	AutoArchive bool      `json:"autoArchive"`
	DirTpl      string    `json:"dirTpl"`
	FolderTpl   string    `json:"folderTpl"`
	FileTpl     string    `json:"fileTpl"`
	CleanJunk   bool      `json:"cleanJunk"`
	Status      JobStatus `json:"status"`
	Message     string    `json:"message"`
	Attempts    int       `json:"attempts"`
	CreatedAt   int64     `json:"createdAt"`
	UpdatedAt   int64     `json:"updatedAt"`
	Timing      JobTiming `json:"timing"`
}

type EnqueueReq struct {
	Link        string `json:"link"`
	Code        string `json:"code"`
	Title       string `json:"title"`
	Actor       string `json:"actor"`
	Maker       string `json:"maker"`
	Series      string `json:"series"`
	Cid         string `json:"cid"`
	AutoArchive bool   `json:"autoArchive"`
	DirTpl      string `json:"dirTpl"`
	FolderTpl   string `json:"folderTpl"`
	FileTpl     string `json:"fileTpl"`
	CleanJunk   bool   `json:"cleanJunk"`
	Cookie      string `json:"cookie,omitempty"`
}

type QueueStats struct {
	Total         int   `json:"total"`
	Queued        int   `json:"queued"`
	Active        int   `json:"active"`
	Done          int   `json:"done"`
	Failed        int   `json:"failed"`
	SignCached    bool  `json:"signCached"`
	CooldownUntil int64 `json:"cooldownUntil"`
	HasCookie     bool  `json:"hasCookie"`
}

type persistedState struct {
	Version int    `json:"version"`
	Jobs    []*Job `json:"jobs"`
}

type jobRuntime struct {
	btih          string
	nextAttemptAt time.Time
	pollAttempts  int
	nextPollAt    time.Time
}

// Manager runs the persistent 115 offline push daemon queue and batched archiver.
type Manager struct {
	dataDir        string
	jobsPath       string
	client         *Client
	index          *localIndex
	notify         bool
	disableNotify  bool
	onCookieUpdate func(string)

	mu      sync.Mutex
	jobs    map[string]*Job
	runtime map[string]jobRuntime

	submitRetryBase   time.Duration
	pollDelays        []time.Duration
	refreshDelays     []time.Duration
	indexSyncInterval time.Duration
	maxPollAttempts   int
	now               func() time.Time

	submitWake chan struct{}
	pollWake   chan struct{}
	indexWake  chan struct{}

	lifecycleMu sync.Mutex
	running     bool
	cancel      context.CancelFunc
	wg          sync.WaitGroup
}

// NewManager creates a persistent queue manager, loading and recovering any existing jobs.
func NewManager(dataDir string, client *http.Client, cookie string, notify bool, onCookieUpdate func(string)) (*Manager, error) {
	if strings.TrimSpace(dataDir) == "" {
		return nil, errors.New("dataDir 不能为空")
	}
	if err := os.MkdirAll(dataDir, 0o700); err != nil {
		return nil, fmt.Errorf("创建队列目录失败: %w", err)
	}
	m := &Manager{
		dataDir:         dataDir,
		jobsPath:        filepath.Join(dataDir, jobsFileName),
		client:          NewClient(client, cookie),
		notify:          notify,
		onCookieUpdate:  onCookieUpdate,
		jobs:            make(map[string]*Job),
		runtime:         make(map[string]jobRuntime),
		submitRetryBase:   2 * time.Second,
		pollDelays:        []time.Duration{4 * time.Second, 8 * time.Second, 15 * time.Second},
		refreshDelays:     []time.Duration{4 * time.Second, 15 * time.Second, 45 * time.Second, 120 * time.Second},
		indexSyncInterval: defaultIndexSyncInterval,
		maxPollAttempts:   maxPollAttempts,
		now:               time.Now,
		submitWake:        make(chan struct{}, 1),
		pollWake:          make(chan struct{}, 1),
		indexWake:         make(chan struct{}, 1),
	}
	if err := m.loadLocked(); err != nil {
		return nil, err
	}
	idx, err := newLocalIndex(dataDir)
	if err != nil {
		return nil, err
	}
	m.index = idx
	return m, nil
}

func (m *Manager) loadLocked() error {
	data, err := os.ReadFile(m.jobsPath)
	if err != nil {
		if errors.Is(err, os.ErrNotExist) {
			return nil
		}
		return fmt.Errorf("读取队列状态失败: %w", err)
	}
	var state persistedState
	if err := json.Unmarshal(data, &state); err != nil {
		return fmt.Errorf("解析队列状态失败: %w", err)
	}
	recovered := false
	nowMs := m.now().UnixMilli()
	for _, j := range state.Jobs {
		if j == nil || j.ID == "" {
			continue
		}
		if j.HashKey == "" && j.Link != "" {
			hk, _ := ExtractHashKey(j.Link)
			j.HashKey = hk
		}
		_, btih := ExtractHashKey(j.Link)
		rt := jobRuntime{btih: btih}
		switch j.Status {
		case StatusSubmitting:
			j.Status = StatusQueued
			j.Message = "服务重启，已自动恢复排队"
			j.UpdatedAt = nowMs
			recovered = true
		case StatusArchiving:
			j.Status = StatusPolling
			j.Message = "服务重启，已自动恢复归档轮询"
			j.UpdatedAt = nowMs
			rt.nextPollAt = m.now()
			recovered = true
		case StatusPolling:
			rt.nextPollAt = m.now()
		}
		m.jobs[j.ID] = j
		m.runtime[j.ID] = rt
	}
	if recovered {
		return m.persistLocked()
	}
	return nil
}

func (m *Manager) persistLocked() error {
	list := make([]*Job, 0, len(m.jobs))
	for _, j := range m.jobs {
		list = append(list, cloneJob(j))
	}
	sort.Slice(list, func(i, j int) bool {
		if list[i].CreatedAt != list[j].CreatedAt {
			return list[i].CreatedAt < list[j].CreatedAt
		}
		return list[i].ID < list[j].ID
	})
	payload, err := json.MarshalIndent(persistedState{
		Version: persistVersion,
		Jobs:    list,
	}, "", "  ")
	if err != nil {
		return fmt.Errorf("序列化队列状态失败: %w", err)
	}
	tmpPath := m.jobsPath + ".tmp"
	f, err := os.OpenFile(tmpPath, os.O_WRONLY|os.O_CREATE|os.O_TRUNC, 0o600)
	if err != nil {
		return fmt.Errorf("写入临时队列文件失败: %w", err)
	}
	if _, err := f.Write(payload); err != nil {
		f.Close()
		_ = os.Remove(tmpPath)
		return fmt.Errorf("写入队列内容失败: %w", err)
	}
	if err := f.Sync(); err != nil {
		f.Close()
		_ = os.Remove(tmpPath)
		return fmt.Errorf("同步队列文件失败: %w", err)
	}
	if err := f.Close(); err != nil {
		_ = os.Remove(tmpPath)
		return fmt.Errorf("关闭临时队列文件失败: %w", err)
	}
	if err := os.Rename(tmpPath, m.jobsPath); err != nil {
		_ = os.Remove(tmpPath)
		return fmt.Errorf("原子替换队列文件失败: %w", err)
	}
	return nil
}

// SetCookie updates the active 115 cookie and triggers onCookieUpdate when changed.
func (m *Manager) SetCookie(cookie string) {
	trimmed := strings.TrimSpace(cookie)
	changed := m.client.setCookie(trimmed)
	if changed && m.onCookieUpdate != nil {
		m.onCookieUpdate(trimmed)
	}
}

// Enqueue adds a push job with hash-based deduplication. Failed jobs may be re-enqueued.
func (m *Manager) Enqueue(req EnqueueReq) (*Job, bool, error) {
	link := strings.TrimSpace(req.Link)
	if link == "" {
		return nil, false, errors.New("推送链接不能为空")
	}
	if strings.TrimSpace(req.Cookie) != "" {
		m.SetCookie(req.Cookie)
	}

	hashKey, btih := ExtractHashKey(link)

	m.mu.Lock()
	if hashKey != "" {
		for _, existing := range m.jobs {
			if existing.HashKey == hashKey && existing.Status != StatusFailed {
				cp := cloneJob(existing)
				m.mu.Unlock()
				return cp, true, nil
			}
		}
	}

	nowMs := m.now().UnixMilli()
	fileTpl := strings.TrimSpace(req.FileTpl)
	if fileTpl == "" && req.AutoArchive {
		fileTpl = defaultFileTpl
	}
	code := strings.TrimSpace(req.Code)
	if code == "" {
		code = ExtractCodeFromLink(link)
	}
	job := &Job{
		ID:          newJobID(nowMs),
		Link:        link,
		HashKey:     hashKey,
		Code:        code,
		Title:       strings.TrimSpace(req.Title),
		Actor:       strings.TrimSpace(req.Actor),
		Maker:       strings.TrimSpace(req.Maker),
		Series:      strings.TrimSpace(req.Series),
		Cid:         strings.TrimSpace(req.Cid),
		AutoArchive: req.AutoArchive,
		DirTpl:      strings.TrimSpace(req.DirTpl),
		FolderTpl:   strings.TrimSpace(req.FolderTpl),
		FileTpl:     fileTpl,
		CleanJunk:   req.CleanJunk,
		Status:      StatusQueued,
		Message:     "已入队，等待推送",
		CreatedAt:   nowMs,
		UpdatedAt:   nowMs,
	}
	m.jobs[job.ID] = job
	m.runtime[job.ID] = jobRuntime{btih: btih}
	if err := m.persistLocked(); err != nil {
		delete(m.jobs, job.ID)
		delete(m.runtime, job.ID)
		m.mu.Unlock()
		return nil, false, err
	}
	cp := cloneJob(job)
	m.mu.Unlock()

	wakeChan(m.submitWake)
	return cp, false, nil
}

// ListJobs returns clones of jobs ordered newest first. limit <= 0 returns all.
func (m *Manager) ListJobs(limit int) []*Job {
	m.mu.Lock()
	defer m.mu.Unlock()
	list := make([]*Job, 0, len(m.jobs))
	for _, j := range m.jobs {
		list = append(list, cloneJob(j))
	}
	sort.Slice(list, func(i, j int) bool {
		if list[i].CreatedAt != list[j].CreatedAt {
			return list[i].CreatedAt > list[j].CreatedAt
		}
		return list[i].ID > list[j].ID
	})
	if limit > 0 && len(list) > limit {
		return list[:limit]
	}
	return list
}

// RetryJob re-queues a failed or done job by ID.
func (m *Manager) RetryJob(id string) (*Job, error) {
	id = strings.TrimSpace(id)
	m.mu.Lock()
	job, ok := m.jobs[id]
	if !ok {
		m.mu.Unlock()
		return nil, fmt.Errorf("未找到任务: %s", id)
	}
	if job.Status == StatusSubmitting || job.Status == StatusPolling || job.Status == StatusArchiving {
		m.mu.Unlock()
		return nil, fmt.Errorf("任务正在执行中 (%s)，暂不可重试", job.Status)
	}
	_, btih := ExtractHashKey(job.Link)
	job.Status = StatusQueued
	job.Message = "已手动重新入队"
	job.Attempts = 0
	job.Timing = JobTiming{}
	job.UpdatedAt = m.now().UnixMilli()
	m.runtime[job.ID] = jobRuntime{btih: btih}
	if err := m.persistLocked(); err != nil {
		m.mu.Unlock()
		return nil, err
	}
	cp := cloneJob(job)
	m.mu.Unlock()

	wakeChan(m.submitWake)
	return cp, nil
}

// ClearCompleted removes all done jobs and persists the updated state.
func (m *Manager) ClearCompleted() int {
	m.mu.Lock()
	defer m.mu.Unlock()
	removed := 0
	for id, j := range m.jobs {
		if j.Status == StatusDone {
			delete(m.jobs, id)
			delete(m.runtime, id)
			removed++
		}
	}
	if removed > 0 {
		_ = m.persistLocked()
	}
	return removed
}

// Stats returns a snapshot of queue metrics and client health.
func (m *Manager) Stats() QueueStats {
	m.mu.Lock()
	var s QueueStats
	s.Total = len(m.jobs)
	for _, j := range m.jobs {
		switch j.Status {
		case StatusQueued:
			s.Queued++
		case StatusSubmitting, StatusPolling, StatusArchiving:
			s.Active++
		case StatusDone:
			s.Done++
		case StatusFailed:
			s.Failed++
		}
	}
	m.mu.Unlock()

	s.SignCached = m.client.HasCachedSign()
	s.CooldownUntil = m.client.CooldownUntil()
	s.HasCookie = m.client.hasCookie()
	return s
}

// Start launches the background submission and batched poll/archive workers.
func (m *Manager) Start() {
	m.lifecycleMu.Lock()
	defer m.lifecycleMu.Unlock()
	if m.running {
		return
	}
	ctx, cancel := context.WithCancel(context.Background())
	m.cancel = cancel
	m.running = true
	m.wg.Add(3)
	go func() {
		defer m.wg.Done()
		m.submitLoop(ctx)
	}()
	go func() {
		defer m.wg.Done()
		m.pollLoop(ctx)
	}()
	go func() {
		defer m.wg.Done()
		m.indexSyncLoop(ctx)
	}()
	wakeChan(m.submitWake)
	wakeChan(m.pollWake)
	wakeChan(m.indexWake)
}

// Stop gracefully stops both background workers and waits for exit.
func (m *Manager) Stop() {
	m.lifecycleMu.Lock()
	if !m.running {
		m.lifecycleMu.Unlock()
		return
	}
	cancel := m.cancel
	m.running = false
	m.lifecycleMu.Unlock()

	cancel()
	m.wg.Wait()
}

func (m *Manager) submitLoop(ctx context.Context) {
	for {
		if ctx.Err() != nil {
			return
		}
		if err := m.client.waitCooldown(ctx); err != nil {
			return
		}

		job, wait := m.nextQueuedJob()
		if job == nil {
			if wait <= 0 {
				wait = 2 * time.Second
			}
			timer := time.NewTimer(wait)
			select {
			case <-ctx.Done():
				timer.Stop()
				return
			case <-m.submitWake:
				timer.Stop()
			case <-timer.C:
			}
			continue
		}

		m.processSubmit(ctx, job)
	}
}

func (m *Manager) nextQueuedJob() (*Job, time.Duration) {
	m.mu.Lock()
	defer m.mu.Unlock()
	now := m.now()
	var best *Job
	var earliestWait time.Duration
	for _, j := range m.jobs {
		if j.Status != StatusQueued {
			continue
		}
		rt := m.runtime[j.ID]
		if rt.nextAttemptAt.After(now) {
			w := rt.nextAttemptAt.Sub(now)
			if earliestWait == 0 || w < earliestWait {
				earliestWait = w
			}
			continue
		}
		if best == nil || j.CreatedAt < best.CreatedAt || (j.CreatedAt == best.CreatedAt && j.ID < best.ID) {
			best = j
		}
	}
	if best == nil {
		return nil, earliestWait
	}
	best.Status = StatusSubmitting
	best.Attempts++
	best.Message = fmt.Sprintf("正在推送 115（第 %d 次）", best.Attempts)
	best.UpdatedAt = now.UnixMilli()
	_ = m.persistLocked()
	return cloneJob(best), 0
}

func (m *Manager) processSubmit(ctx context.Context, job *Job) {
	res, err := m.client.AddTaskURL(ctx, job.Link, job.Cid)
	if ctx.Err() != nil {
		// Restore cleanly if shutting down mid-flight.
		m.mu.Lock()
		if cur, ok := m.jobs[job.ID]; ok && cur.Status == StatusSubmitting {
			cur.Status = StatusQueued
			if cur.Attempts > 0 {
				cur.Attempts--
			}
			cur.Message = "服务停止，等待下次恢复推送"
			cur.UpdatedAt = m.now().UnixMilli()
			_ = m.persistLocked()
		}
		m.mu.Unlock()
		return
	}

	var notifyTitle, notifyBody string
	m.mu.Lock()
	cur, ok := m.jobs[job.ID]
	if !ok {
		m.mu.Unlock()
		return
	}
	now := m.now()
	cur.Timing = res.Timing
	cur.UpdatedAt = now.UnixMilli()
	rt := m.runtime[cur.ID]

	if err == nil {
		if cur.AutoArchive {
			cur.Status = StatusPolling
			cur.Message = fmt.Sprintf("已推送 (%dms)，等待秒传归档", res.Timing.TotalMs)
			rt.pollAttempts = 0
			rt.nextPollAt = now.Add(m.pollDelayFor(0))
			m.runtime[cur.ID] = rt
			_ = m.persistLocked()
			m.mu.Unlock()
			wakeChan(m.pollWake)
			return
		}
		cur.Status = StatusDone
		signTag := fmt.Sprintf("%dms", res.Timing.SignMs)
		if res.Timing.SignCached {
			signTag = "缓存"
		}
		cur.Message = fmt.Sprintf("已推送 115（总 %dms｜签名%s｜提交 %dms）", res.Timing.TotalMs, signTag, res.Timing.SubmitMs)
		_ = m.persistLocked()
		notifyTitle = "115 离线推送成功"
		notifyBody = labelForJob(cur)
		jobCode := cur.Code
		targetCid := cur.Cid
		m.mu.Unlock()
		m.sendNotification(notifyTitle, notifyBody)
		m.scheduleIndexRefresh(jobCode, targetCid)
		return
	}

	var apiErr *APIError
	errors.As(err, &apiErr)

	if apiErr != nil && apiErr.Duplicate {
		if cur.AutoArchive {
			cur.Status = StatusPolling
			cur.Message = "115 已存在该任务，尝试轮询并自动归档"
			rt.pollAttempts = 0
			rt.nextPollAt = now
			m.runtime[cur.ID] = rt
			_ = m.persistLocked()
			m.mu.Unlock()
			wakeChan(m.pollWake)
			return
		}
		cur.Status = StatusDone
		cur.Message = "115 中已存在该任务"
		_ = m.persistLocked()
		jobCode := cur.Code
		targetCid := cur.Cid
		m.mu.Unlock()
		m.scheduleIndexRefresh(jobCode, targetCid)
		return
	}

	if apiErr != nil && apiErr.Retryable && cur.Attempts < maxSubmitAttempts {
		backoff := m.submitRetryBase << (cur.Attempts - 1)
		if apiErr.Cooldown > backoff {
			backoff = apiErr.Cooldown
		}
		rt.nextAttemptAt = now.Add(backoff)
		m.runtime[cur.ID] = rt
		cur.Status = StatusQueued
		cur.Message = fmt.Sprintf("%s，将于 %v 后第 %d 次重试", apiErr.Message, backoff.Round(time.Second), cur.Attempts+1)
		_ = m.persistLocked()
		m.mu.Unlock()
		wakeChan(m.submitWake)
		return
	}

	cur.Status = StatusFailed
	cur.Message = err.Error()
	_ = m.persistLocked()
	notifyTitle = "115 离线推送失败"
	notifyBody = labelForJob(cur) + "：" + cur.Message
	m.mu.Unlock()
	m.sendNotification(notifyTitle, notifyBody)
}

func (m *Manager) pollLoop(ctx context.Context) {
	for {
		if ctx.Err() != nil {
			return
		}
		due, wait := m.duePollingJobs()
		if len(due) == 0 {
			if wait <= 0 {
				wait = 2 * time.Second
			}
			timer := time.NewTimer(wait)
			select {
			case <-ctx.Done():
				timer.Stop()
				return
			case <-m.pollWake:
				timer.Stop()
			case <-timer.C:
			}
			continue
		}

		if err := m.client.waitCooldown(ctx); err != nil {
			return
		}
		m.processPollBatch(ctx, due)
	}
}

type pollCandidate struct {
	job  *Job
	btih string
}

func (m *Manager) duePollingJobs() ([]pollCandidate, time.Duration) {
	m.mu.Lock()
	defer m.mu.Unlock()
	now := m.now()
	var due []pollCandidate
	var earliestWait time.Duration
	for _, j := range m.jobs {
		if j.Status != StatusPolling {
			continue
		}
		rt := m.runtime[j.ID]
		if rt.nextPollAt.After(now) {
			w := rt.nextPollAt.Sub(now)
			if earliestWait == 0 || w < earliestWait {
				earliestWait = w
			}
			continue
		}
		due = append(due, pollCandidate{
			job:  cloneJob(j),
			btih: rt.btih,
		})
	}
	return due, earliestWait
}

func (m *Manager) processPollBatch(ctx context.Context, due []pollCandidate) {
	tasks, err := m.client.TaskLists(ctx)
	if ctx.Err() != nil {
		return
	}
	if err != nil {
		m.bumpPollAttempts(due, err.Error())
		return
	}

	type archiveTask struct {
		job         *Job
		primaryCid  string
		fallbackCid string
	}
	var toArchive []archiveTask
	var missed []pollCandidate

	for _, cand := range due {
		hit := findMatchingTask(tasks, cand.btih, cand.job.Code)
		if hit != nil && hit.Status == 2 {
			fallbackCid := firstNonEmpty(hit.WpPathID, cand.job.Cid, "0")
			toArchive = append(toArchive, archiveTask{
				job:         cand.job,
				primaryCid:  hit.FileID,
				fallbackCid: fallbackCid,
			})
		} else {
			missed = append(missed, cand)
		}
	}

	if len(missed) > 0 {
		m.bumpPollAttempts(missed, "")
	}

	for _, item := range toArchive {
		if ctx.Err() != nil {
			return
		}
		m.mu.Lock()
		cur, ok := m.jobs[item.job.ID]
		if !ok || cur.Status != StatusPolling {
			m.mu.Unlock()
			continue
		}
		cur.Status = StatusArchiving
		cur.Message = "秒传已完成，正在清理垃圾并自动归档"
		cur.UpdatedAt = m.now().UnixMilli()
		_ = m.persistLocked()
		jobSnap := cloneJob(cur)
		m.mu.Unlock()

		res, archErr := m.client.AutoArchive(ctx, item.primaryCid, item.fallbackCid, jobSnap)
		if ctx.Err() != nil {
			m.mu.Lock()
			if cur, ok := m.jobs[item.job.ID]; ok && cur.Status == StatusArchiving {
				cur.Status = StatusPolling
				cur.Message = "服务停止，等待恢复归档"
				cur.UpdatedAt = m.now().UnixMilli()
				_ = m.persistLocked()
			}
			m.mu.Unlock()
			return
		}

		m.mu.Lock()
		cur, ok = m.jobs[item.job.ID]
		if !ok {
			m.mu.Unlock()
			continue
		}
		now := m.now()
		cur.UpdatedAt = now.UnixMilli()
		if archErr == nil {
			cur.Status = StatusDone
			parts := make([]string, 0, 3)
			if res.FinalName != "" {
				parts = append(parts, res.FinalName)
			}
			if res.TargetPath != "" {
				parts = append(parts, "→ "+res.TargetPath)
			}
			if res.DeletedJunk > 0 {
				parts = append(parts, fmt.Sprintf("清理垃圾 %d 项", res.DeletedJunk))
			}
			cur.Message = "自动归档完成: " + strings.Join(parts, "｜")
			_ = m.persistLocked()
			title := "115 自动归档完成"
			body := labelForJob(cur) + " " + cur.Message
			jobCode := cur.Code
			targetCid := firstNonEmpty(res.MovedToCid, item.primaryCid, item.fallbackCid, cur.Cid)
			m.mu.Unlock()
			m.sendNotification(title, body)
			m.scheduleIndexRefresh(jobCode, targetCid)
			continue
		}

		var apiErr *APIError
		if errors.As(archErr, &apiErr) && apiErr.Retryable {
			rt := m.runtime[cur.ID]
			rt.pollAttempts++
			if rt.pollAttempts < m.maxPollAttempts {
				rt.nextPollAt = now.Add(m.pollDelayFor(rt.pollAttempts))
				m.runtime[cur.ID] = rt
				cur.Status = StatusPolling
				cur.Message = "归档遇限流，稍后自动重试"
				_ = m.persistLocked()
				m.mu.Unlock()
				continue
			}
		}

		cur.Status = StatusFailed
		cur.Message = "自动归档失败: " + archErr.Error()
		_ = m.persistLocked()
		title := "115 自动归档失败"
		body := labelForJob(cur) + "：" + cur.Message
		m.mu.Unlock()
		m.sendNotification(title, body)
	}
}

func (m *Manager) bumpPollAttempts(cands []pollCandidate, errMsg string) {
	m.mu.Lock()
	defer m.mu.Unlock()
	now := m.now()
	changed := false
	for _, cand := range cands {
		cur, ok := m.jobs[cand.job.ID]
		if !ok || cur.Status != StatusPolling {
			continue
		}
		rt := m.runtime[cur.ID]
		rt.pollAttempts++
		cur.UpdatedAt = now.UnixMilli()
		if rt.pollAttempts >= m.maxPollAttempts {
			cur.Status = StatusDone
			cur.Message = "已离线，未在窗口内完成秒传，可稍后整理"
		} else {
			rt.nextPollAt = now.Add(m.pollDelayFor(rt.pollAttempts))
			if errMsg != "" {
				cur.Message = fmt.Sprintf("轮询暂缓（%s），第 %d/%d 次", errMsg, rt.pollAttempts, m.maxPollAttempts)
			} else {
				cur.Message = fmt.Sprintf("等待 115 秒传完成（%d/%d）", rt.pollAttempts, m.maxPollAttempts)
			}
		}
		m.runtime[cur.ID] = rt
		changed = true
	}
	if changed {
		_ = m.persistLocked()
	}
}

func (m *Manager) pollDelayFor(attempt int) time.Duration {
	if len(m.pollDelays) == 0 {
		return 4 * time.Second
	}
	if attempt < 0 {
		return m.pollDelays[0]
	}
	if attempt >= len(m.pollDelays) {
		return m.pollDelays[len(m.pollDelays)-1]
	}
	return m.pollDelays[attempt]
}

func findMatchingTask(tasks []OfflineTask, btih, code string) *OfflineTask {
	btih = strings.ToLower(strings.TrimSpace(btih))
	for i := range tasks {
		t := &tasks[i]
		if btih != "" && t.InfoHash != "" && strings.ToLower(t.InfoHash) == btih {
			return t
		}
		if code != "" && MatchesMovieCode(t.Name, code) {
			return t
		}
	}
	return nil
}

func (m *Manager) sendNotification(title, body string) {
	if !m.notify || m.disableNotify || runtime.GOOS != "darwin" {
		return
	}
	const script = `on run argv
display notification (item 2 of argv) with title (item 1 of argv)
end run`
	cmd := exec.Command("osascript", "-e", script, "--", title, body)
	_ = cmd.Start()
}

func cloneJob(j *Job) *Job {
	if j == nil {
		return nil
	}
	cp := *j
	return &cp
}

func newJobID(nowMs int64) string {
	var b [4]byte
	_, _ = rand.Read(b[:])
	return fmt.Sprintf("p115-%d-%s", nowMs, hex.EncodeToString(b[:]))
}

func labelForJob(j *Job) string {
	if j.Code != "" {
		return j.Code
	}
	if j.Title != "" {
		return j.Title
	}
	if len(j.HashKey) > 12 {
		return j.HashKey[:12]
	}
	return j.ID
}

func wakeChan(ch chan struct{}) {
	select {
	case ch <- struct{}{}:
	default:
	}
}
