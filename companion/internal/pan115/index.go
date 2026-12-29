package pan115

import (
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"log"
	"net/url"
	"os"
	"path/filepath"
	"regexp"
	"sort"
	"strings"
	"sync"
	"time"
)

const (
	indexFileName            = "pan115_index.json"
	indexVersion             = 2
	maxScanDirs              = 4000
	maxLookupBatch           = 500
	indexSyncTimeout         = 10 * time.Minute
	defaultIndexSyncInterval = 10 * time.Minute
	defaultFullReconcileAge  = 6 * time.Hour
	incrementalPageLimit     = 200
	startupSyncDelay         = 15 * time.Second
)

var (
	reIdxMGStage  = regexp.MustCompile(`(?i)(?:^|[^A-Z0-9])(\d{2,4}[A-Z]{2,10})[-_\s]?(\d{2,6})(?:[^0-9]|$)`)
	reIdxFC2      = regexp.MustCompile(`(?i)FC2[-\s_]?(?:PPV)?[-\s_]?(\d{5,9})`)
	reIdxHeyzo    = regexp.MustCompile(`(?i)HEYZO[-_\s]?(\d{3,5})`)
	reIdxUncensor = regexp.MustCompile(`(?i)(?:PACOPACOMAMA|1PONDO|CARIBBEANCOM|CARIB)?[-_\s]*(\d{6})([-_])(\d{2,3})(?:[^0-9]|$)`)
	reIdxAlphaNum = regexp.MustCompile(`(?i)(?:^|[^A-Z0-9])([A-Z]{2,15})[-_\s]([A-Z]{1,2}\d{2,10})(?:[^0-9]|$)`)
	reIdxStandard = regexp.MustCompile(`(?i)(?:^|[^A-Z0-9])([A-Z]{2,10}|[A-Z]\d{2})[-_\s](\d{2,6})(?:[-_](\d{1,3}))?(?:[^0-9]|$)`)
	reIdxCompact  = regexp.MustCompile(`(?i)(?:^|[^A-Z0-9])([A-Z]{2,10})(\d{3,6})(?:[^0-9]|$)`)
	reSitePrefix  = regexp.MustCompile(`(?i)^[a-z0-9.-]+@`)
	reED2KName    = regexp.MustCompile(`(?i)^ed2k://\|file\|([^|]+)\|`)
	idxIgnorePref = map[string]struct{}{
		"FULLHD": {}, "FHD": {}, "UHD": {}, "H264": {}, "H265": {}, "X264": {}, "X265": {},
		"HEVC": {}, "1080P": {}, "720P": {}, "2160P": {}, "4K": {}, "PART": {}, "CD": {},
		"DISC": {}, "10BIT": {}, "MP4": {}, "MKV": {}, "AVI": {}, "WMV": {}, "AAC": {},
		"CHS": {}, "CHT": {}, "SUB": {}, "VER": {},
	}
)

// IndexEntry is a compact indexed 115 video record for instant local lookup.
type IndexEntry struct {
	Code     string `json:"code"`
	FID      string `json:"fid"`
	CID      string `json:"cid"`
	Name     string `json:"name"`
	Size     int64  `json:"size"`
	PickCode string `json:"pickcode"`
	Ext      string `json:"ext"`
	ModTime  int64  `json:"modTime,omitempty"`
}

// IndexStats describes the state of the local 115 video index.
type IndexStats struct {
	TotalVideos         int    `json:"totalVideos"`
	UniqueCodes         int    `json:"uniqueCodes"`
	RootCID             string `json:"rootCid"`
	IndexVersion        int64  `json:"indexVersion"`
	LastSyncAt          int64  `json:"lastSyncAt"`
	LastFullSyncAt      int64  `json:"lastFullSyncAt"`
	LastIncrementalAt   int64  `json:"lastIncrementalAt"`
	SyncMode            string `json:"syncMode"`
	Syncing             bool   `json:"syncing"`
	ScannedDirs         int    `json:"scannedDirs"`
	SkippedDirs         int    `json:"skippedDirs"`
	AutoSyncIntervalMin int    `json:"autoSyncIntervalMin"`
	NextAutoSyncAt      int64  `json:"nextAutoSyncAt"`
	LastError           string `json:"lastError,omitempty"`
}

type persistedIndex struct {
	Version           int          `json:"version"`
	RootCID           string       `json:"rootCid"`
	IndexVersion      int64        `json:"indexVersion"`
	LastSyncAt        int64        `json:"lastSyncAt"`
	LastFullSyncAt    int64        `json:"lastFullSyncAt"`
	LastIncrementalAt int64        `json:"lastIncrementalAt"`
	SyncMode          string       `json:"syncMode"`
	Entries           []IndexEntry `json:"entries"`
}

type localIndex struct {
	path string

	mu                sync.RWMutex
	byCode            map[string][]IndexEntry
	byFID             map[string]IndexEntry
	rootCID           string
	idxVer            int64
	lastSyncAt        int64
	lastFullSyncAt    int64
	lastIncrementalAt int64
	syncMode          string
	syncing           bool
	scannedDirs       int
	skippedDirs       int
	autoSyncMin       int
	nextAutoSyncAt    int64
	lastError         string
}

func newLocalIndex(dataDir string) (*localIndex, error) {
	idx := &localIndex{
		path:        filepath.Join(dataDir, indexFileName),
		byCode:      make(map[string][]IndexEntry),
		byFID:       make(map[string]IndexEntry),
		autoSyncMin: int(defaultIndexSyncInterval / time.Minute),
	}
	if err := idx.load(); err != nil {
		return nil, err
	}
	return idx, nil
}

// ExtractCodeFromFilename extracts and normalizes a movie code from a 115 filename or folder name.
func ExtractCodeFromFilename(name string) string {
	s := strings.TrimSpace(name)
	if s == "" {
		return ""
	}
	// Strip common site prefix like "www.98T.la@" or "hhd800.com@"
	if loc := reSitePrefix.FindStringIndex(s); loc != nil && loc[1] < 36 {
		s = s[loc[1]:]
	}
	// Strip file extension if present.
	if ext := filepath.Ext(s); len(ext) >= 2 && len(ext) <= 6 {
		s = strings.TrimSuffix(s, ext)
	}
	if m := reIdxFC2.FindStringSubmatch(s); len(m) == 2 {
		return NormalizeCode("FC2-PPV-" + m[1])
	}
	if m := reIdxHeyzo.FindStringSubmatch(s); len(m) == 2 {
		return NormalizeCode("HEYZO-" + m[1])
	}
	if m := reIdxUncensor.FindStringSubmatch(s); len(m) == 4 {
		return NormalizeCode(m[1] + m[2] + m[3])
	}
	if matches := reIdxMGStage.FindAllStringSubmatch(s, -1); len(matches) > 0 {
		for _, m := range matches {
			pref := strings.ToUpper(m[1])
			if _, skip := idxIgnorePref[pref]; skip {
				continue
			}
			// Guard against bare resolution strings like 1080P60.
			if strings.HasSuffix(pref, "P") && len(pref) >= 4 && isASCIIDigit(pref[0]) {
				continue
			}
			return NormalizeCode(pref + "-" + m[2])
		}
	}
	if matches := reIdxAlphaNum.FindAllStringSubmatch(s, -1); len(matches) > 0 {
		for _, m := range matches {
			pref := strings.ToUpper(m[1])
			if _, skip := idxIgnorePref[pref]; skip {
				continue
			}
			return NormalizeCode(pref + "-" + m[2])
		}
	}
	if matches := reIdxStandard.FindAllStringSubmatch(s, -1); len(matches) > 0 {
		for _, m := range matches {
			pref := strings.ToUpper(m[1])
			if _, skip := idxIgnorePref[pref]; skip {
				continue
			}
			if m[3] != "" {
				return NormalizeCode(pref + "-" + m[2] + "-" + m[3])
			}
			return NormalizeCode(pref + "-" + m[2])
		}
	}
	if matches := reIdxCompact.FindAllStringSubmatch(s, -1); len(matches) > 0 {
		for _, m := range matches {
			pref := strings.ToUpper(m[1])
			if _, skip := idxIgnorePref[pref]; skip {
				continue
			}
			return NormalizeCode(pref + m[2])
		}
	}
	return ""
}

// ExtractCodeFromLink extracts a normalized movie code from an ed2k:// filename or magnet:?dn= parameter.
func ExtractCodeFromLink(link string) string {
	raw := strings.TrimSpace(link)
	if raw == "" {
		return ""
	}
	if m := reED2KName.FindStringSubmatch(raw); len(m) == 2 {
		name := unescapeLoose(m[1])
		return ExtractCodeFromFilename(name)
	}
	if strings.HasPrefix(strings.ToLower(raw), "magnet:?") {
		if u, err := url.Parse(raw); err == nil {
			if dn := strings.TrimSpace(u.Query().Get("dn")); dn != "" {
				return ExtractCodeFromFilename(unescapeLoose(dn))
			}
		}
	}
	return ""
}

func unescapeLoose(s string) string {
	if out, err := url.QueryUnescape(s); err == nil {
		return out
	}
	if out, err := url.PathUnescape(s); err == nil {
		return out
	}
	return s
}

func (idx *localIndex) load() error {
	data, err := os.ReadFile(idx.path)
	if err != nil {
		if errors.Is(err, os.ErrNotExist) {
			return nil
		}
		return fmt.Errorf("读取 115 本地索引失败: %w", err)
	}
	var p persistedIndex
	if err := json.Unmarshal(data, &p); err != nil {
		// Corrupted index file shouldn't block startup; start clean.
		log.Printf("[pan115-index] 忽略损坏的索引文件: %v", err)
		return nil
	}
	idx.mu.Lock()
	defer idx.mu.Unlock()
	idx.rootCID = p.RootCID
	idx.lastSyncAt = p.LastSyncAt
	idx.lastFullSyncAt = p.LastFullSyncAt
	if idx.lastFullSyncAt == 0 && p.LastSyncAt > 0 {
		idx.lastFullSyncAt = p.LastSyncAt
	}
	idx.lastIncrementalAt = p.LastIncrementalAt
	idx.syncMode = p.SyncMode
	idx.idxVer = p.IndexVersion
	if idx.idxVer == 0 && len(p.Entries) > 0 {
		idx.idxVer = 1
	}
	idx.rebuildLocked(p.Entries)
	return nil
}

func (idx *localIndex) rebuildLocked(entries []IndexEntry) {
	byCode := make(map[string][]IndexEntry, len(entries))
	byFID := make(map[string]IndexEntry, len(entries))
	for _, e := range entries {
		if e.FID == "" || e.PickCode == "" || e.Code == "" {
			continue
		}
		if _, dup := byFID[e.FID]; dup {
			continue
		}
		byFID[e.FID] = e
		byCode[e.Code] = append(byCode[e.Code], e)
	}
	for code, list := range byCode {
		sort.Slice(list, func(i, j int) bool { return list[i].Size > list[j].Size })
		byCode[code] = list
	}
	idx.byCode = byCode
	idx.byFID = byFID
}

func (idx *localIndex) persistLocked() error {
	entries := make([]IndexEntry, 0, len(idx.byFID))
	for _, e := range idx.byFID {
		entries = append(entries, e)
	}
	sort.Slice(entries, func(i, j int) bool {
		if entries[i].Code != entries[j].Code {
			return entries[i].Code < entries[j].Code
		}
		return entries[i].Size > entries[j].Size
	})
	payload, err := json.Marshal(persistedIndex{
		Version:           indexVersion,
		RootCID:           idx.rootCID,
		IndexVersion:      idx.idxVer,
		LastSyncAt:        idx.lastSyncAt,
		LastFullSyncAt:    idx.lastFullSyncAt,
		LastIncrementalAt: idx.lastIncrementalAt,
		SyncMode:          idx.syncMode,
		Entries:           entries,
	})
	if err != nil {
		return err
	}
	tmpPath := idx.path + ".tmp"
	if err := os.WriteFile(tmpPath, payload, 0o600); err != nil {
		return err
	}
	return os.Rename(tmpPath, idx.path)
}

func (idx *localIndex) statsLocked() IndexStats {
	return IndexStats{
		TotalVideos:         len(idx.byFID),
		UniqueCodes:         len(idx.byCode),
		RootCID:             idx.rootCID,
		IndexVersion:        idx.idxVer,
		LastSyncAt:          idx.lastSyncAt,
		LastFullSyncAt:      idx.lastFullSyncAt,
		LastIncrementalAt:   idx.lastIncrementalAt,
		SyncMode:            idx.syncMode,
		Syncing:             idx.syncing,
		ScannedDirs:         idx.scannedDirs,
		SkippedDirs:         idx.skippedDirs,
		AutoSyncIntervalMin: idx.autoSyncMin,
		NextAutoSyncAt:      idx.nextAutoSyncAt,
		LastError:           idx.lastError,
	}
}

func (idx *localIndex) Stats() IndexStats {
	idx.mu.RLock()
	defer idx.mu.RUnlock()
	return idx.statsLocked()
}

func (idx *localIndex) LookupBatch(codes []string) (hits map[string][]IndexEntry, ready bool, totalVideos int) {
	hits, ready, totalVideos, _, _ = idx.LookupBatchV2(codes)
	return hits, ready, totalVideos
}

func (idx *localIndex) LookupBatchV2(codes []string) (hits map[string][]IndexEntry, ready bool, totalVideos int, ver int64, lastSyncAt int64) {
	idx.mu.RLock()
	defer idx.mu.RUnlock()

	totalVideos = len(idx.byFID)
	ready = idx.lastSyncAt > 0 || totalVideos > 0
	ver = idx.idxVer
	lastSyncAt = idx.lastSyncAt
	hits = make(map[string][]IndexEntry)

	limit := len(codes)
	if limit > maxLookupBatch {
		limit = maxLookupBatch
	}
	for i := 0; i < limit; i++ {
		raw := strings.TrimSpace(codes[i])
		norm := NormalizeCode(raw)
		if norm == "" {
			continue
		}
		if list, ok := idx.byCode[norm]; ok && len(list) > 0 {
			cp := make([]IndexEntry, len(list))
			copy(cp, list)
			hits[norm] = cp
			if raw != "" && raw != norm {
				hits[raw] = cp
			}
		}
	}
	return hits, ready, totalVideos, ver, lastSyncAt
}

// UpsertItems inserts or updates video entries and increments IndexVersion when anything changes.
func (idx *localIndex) UpsertItems(items []FileItem, hintCode string) int {
	return idx.upsertItemsWithHints(items, hintCode, nil)
}

func (idx *localIndex) upsertItemsWithHints(items []FileItem, hintCode string, dirHints map[string]string) int {
	if len(items) == 0 {
		return 0
	}
	normHint := NormalizeCode(hintCode)
	idx.mu.Lock()
	defer idx.mu.Unlock()
	changed := 0
	for _, it := range items {
		if !it.IsVideo || it.FID == "" || it.PickCode == "" {
			continue
		}
		if it.Size > 0 && it.Size < 40*1024*1024 && reSampleName.MatchString(it.Name) {
			continue
		}
		code := ExtractCodeFromFilename(it.Name)
		if code == "" && dirHints != nil && it.CID != "" {
			code = NormalizeCode(dirHints[it.CID])
		}
		if code == "" {
			code = normHint
		}
		if code == "" {
			continue
		}
		ent := IndexEntry{
			Code:     code,
			FID:      it.FID,
			CID:      it.CID,
			Name:     it.Name,
			Size:     it.Size,
			PickCode: it.PickCode,
			Ext:      it.Ext,
			ModTime:  it.ModTime,
		}
		if prev, ok := idx.byFID[ent.FID]; ok && prev == ent {
			continue
		}
		idx.byFID[ent.FID] = ent
		changed++
	}
	if changed > 0 {
		all := make([]IndexEntry, 0, len(idx.byFID))
		for _, e := range idx.byFID {
			all = append(all, e)
		}
		idx.rebuildLocked(all)
		idx.idxVer++
		_ = idx.persistLocked()
	}
	return changed
}

// IndexStats returns the current local 115 index metrics.
func (m *Manager) IndexStats() IndexStats {
	if m.index == nil {
		return IndexStats{}
	}
	return m.index.Stats()
}

// LookupIndexBatch looks up normalized movie codes in <1ms from the local 115 video index.
func (m *Manager) LookupIndexBatch(codes []string) (map[string][]IndexEntry, bool, int) {
	if m.index == nil {
		return map[string][]IndexEntry{}, false, 0
	}
	return m.index.LookupBatch(codes)
}

// LookupIndexBatchV2 additionally returns monotonic indexVersion and lastSyncAt for cache invalidation.
func (m *Manager) LookupIndexBatchV2(codes []string) (map[string][]IndexEntry, bool, int, int64, int64) {
	if m.index == nil {
		return map[string][]IndexEntry{}, false, 0, 0, 0
	}
	return m.index.LookupBatchV2(codes)
}

// SetIndexSyncInterval updates the background auto-sync interval (0 disables auto sync).
func (m *Manager) SetIndexSyncInterval(d time.Duration) {
	if d < 0 {
		d = 0
	}
	m.mu.Lock()
	m.indexSyncInterval = d
	m.mu.Unlock()
	if m.index != nil {
		m.index.mu.Lock()
		m.index.autoSyncMin = int(d / time.Minute)
		if d > 0 {
			m.index.nextAutoSyncAt = m.now().Add(d).UnixMilli()
		} else {
			m.index.nextAutoSyncAt = 0
		}
		m.index.mu.Unlock()
	}
	wakeChan(m.indexWake)
}

func (m *Manager) getIndexSyncInterval() time.Duration {
	m.mu.Lock()
	defer m.mu.Unlock()
	return m.indexSyncInterval
}

// StartIndexSync launches an asynchronous full sync of 115 cloud directories into the local index.
func (m *Manager) StartIndexSync(rootCid string) (IndexStats, bool, error) {
	return m.StartIndexSyncMode(rootCid, "full")
}

// StartIndexSyncMode launches either a full reconciliation ("full") or fast recent scan ("incremental").
func (m *Manager) StartIndexSyncMode(rootCid, mode string) (IndexStats, bool, error) {
	if m.index == nil {
		return IndexStats{}, false, errors.New("本地索引未初始化")
	}
	if !m.client.hasCookie() {
		return m.index.Stats(), false, &APIError{Message: "未配置 115 Cookie", Auth: true}
	}
	normMode := strings.ToLower(strings.TrimSpace(mode))
	if normMode != "incremental" {
		normMode = "full"
	}
	targetRoot := strings.TrimSpace(rootCid)
	if targetRoot == "" {
		targetRoot = "0"
	}

	m.index.mu.Lock()
	if m.index.syncing {
		st := m.index.statsLocked()
		m.index.mu.Unlock()
		return st, false, nil
	}
	m.index.syncing = true
	m.index.scannedDirs = 0
	m.index.skippedDirs = 0
	m.index.lastError = ""
	if normMode == "full" {
		m.index.rootCID = targetRoot
	}
	st := m.index.statsLocked()
	m.index.mu.Unlock()

	go func() {
		ctx, cancel := context.WithTimeout(context.Background(), indexSyncTimeout)
		defer cancel()
		var err error
		if normMode == "incremental" {
			err = m.runIncrementalIndexSync(ctx, targetRoot)
		} else {
			err = m.runIndexSync(ctx, targetRoot)
		}
		if err != nil {
			log.Printf("[pan115-index] %s 同步失败 (rootCid=%s): %v", normMode, targetRoot, err)
		}
	}()

	return st, true, nil
}

// resolveParentCodeHints looks up folder names for videos whose filenames lack a recognizable code.
func (m *Manager) resolveParentCodeHints(ctx context.Context, items []FileItem) map[string]string {
	hints := make(map[string]string)
	for _, it := range items {
		if !it.IsVideo || it.CID == "" || it.CID == "0" {
			continue
		}
		if ExtractCodeFromFilename(it.Name) != "" {
			continue
		}
		if _, seen := hints[it.CID]; seen {
			continue
		}
		dirName, err := m.client.GetDirName(ctx, it.CID)
		if err != nil {
			hints[it.CID] = ""
			continue
		}
		hints[it.CID] = ExtractCodeFromFilename(dirName)
	}
	return hints
}

func (m *Manager) runIncrementalIndexSync(ctx context.Context, rootCid string) error {
	targetRoot := strings.TrimSpace(rootCid)
	if targetRoot == "" {
		targetRoot = "0"
	}
	items, _, err := m.client.ListAllVideos(ctx, targetRoot, 0, incrementalPageLimit)
	if err != nil {
		m.index.mu.Lock()
		m.index.syncing = false
		m.index.lastError = err.Error()
		m.index.mu.Unlock()
		return err
	}
	hints := m.resolveParentCodeHints(ctx, items)
	changed := m.index.upsertItemsWithHints(items, "", hints)

	nowMs := m.now().UnixMilli()
	m.index.mu.Lock()
	m.index.syncing = false
	m.index.lastIncrementalAt = nowMs
	m.index.lastSyncAt = nowMs
	m.index.syncMode = "type4-inc"
	m.index.lastError = ""
	_ = m.index.persistLocked()
	total := len(m.index.byFID)
	codes := len(m.index.byCode)
	ver := m.index.idxVer
	m.index.mu.Unlock()

	log.Printf("[pan115-index] 增量同步完成: scanned=%d changed=%d videos=%d uniqueCodes=%d ver=%d",
		len(items), changed, total, codes, ver)
	return nil
}

func (m *Manager) runIndexSync(ctx context.Context, rootCid string) error {
	targetRoot := strings.TrimSpace(rootCid)
	if targetRoot == "" {
		targetRoot = "0"
	}

	// Fast primary path: flat global video stream (type=4, show_dir=0, limit=1150).
	// For rootCid="0" with ~661 videos, this completes in a single HTTP request (<500ms).
	if targetRoot == "0" {
		collected, usedType4, err := m.scanViaType4Stream(ctx, targetRoot)
		if err == nil && usedType4 {
			nowMs := m.now().UnixMilli()
			m.index.mu.Lock()
			m.index.syncing = false
			m.index.rootCID = targetRoot
			m.index.lastSyncAt = nowMs
			m.index.lastFullSyncAt = nowMs
			m.index.syncMode = "type4"
			m.index.skippedDirs = 0
			m.index.lastError = ""
			m.index.rebuildLocked(collected)
			m.index.idxVer++
			persistErr := m.index.persistLocked()
			if persistErr != nil {
				m.index.lastError = persistErr.Error()
			}
			total := len(m.index.byFID)
			codes := len(m.index.byCode)
			ver := m.index.idxVer
			m.index.mu.Unlock()
			if persistErr != nil {
				return persistErr
			}
			log.Printf("[pan115-index] type=4 全量同步完成: videos=%d uniqueCodes=%d ver=%d", total, codes, ver)
			return nil
		}
		if err != nil {
			var apiErr *APIError
			if errors.As(err, &apiErr) && apiErr.Auth {
				m.index.mu.Lock()
				m.index.syncing = false
				m.index.lastError = err.Error()
				m.index.mu.Unlock()
				return err
			}
			log.Printf("[pan115-index] type=4 同步失败，回退至加固 BFS: %v", err)
		}
	}

	return m.runBFSIndexSync(ctx, targetRoot)
}

func (m *Manager) scanViaType4Stream(ctx context.Context, rootCid string) ([]IndexEntry, bool, error) {
	var allFiles []FileItem
	offset := 0
	pages := 0
	for offset < defaultMaxListItems {
		items, total, err := m.client.ListAllVideos(ctx, rootCid, offset, defaultVideoPageLimit)
		if err != nil {
			return nil, false, err
		}
		pages++
		allFiles = append(allFiles, items...)
		m.index.mu.Lock()
		m.index.scannedDirs = pages
		m.index.mu.Unlock()
		if len(items) == 0 || (total > 0 && len(allFiles) >= total) {
			break
		}
		offset += len(items)
		if err := sleepCtx(ctx, m.client.listThrottle); err != nil {
			return nil, false, err
		}
	}

	hints := m.resolveParentCodeHints(ctx, allFiles)
	entries := make([]IndexEntry, 0, len(allFiles))
	seen := make(map[string]struct{}, len(allFiles))
	for _, it := range allFiles {
		if !it.IsVideo || it.FID == "" || it.PickCode == "" {
			continue
		}
		if _, dup := seen[it.FID]; dup {
			continue
		}
		if it.Size > 0 && it.Size < 40*1024*1024 && reSampleName.MatchString(it.Name) {
			continue
		}
		code := ExtractCodeFromFilename(it.Name)
		if code == "" && it.CID != "" {
			code = NormalizeCode(hints[it.CID])
		}
		if code == "" {
			continue
		}
		seen[it.FID] = struct{}{}
		entries = append(entries, IndexEntry{
			Code:     code,
			FID:      it.FID,
			CID:      it.CID,
			Name:     it.Name,
			Size:     it.Size,
			PickCode: it.PickCode,
			Ext:      it.Ext,
			ModTime:  it.ModTime,
		})
	}
	return entries, true, nil
}

func (m *Manager) runBFSIndexSync(ctx context.Context, rootCid string) error {
	type dirNode struct {
		cid      string
		hintCode string
	}
	queue := []dirNode{{cid: rootCid, hintCode: ""}}
	visited := map[string]struct{}{rootCid: {}}
	skippedCIDs := make(map[string]struct{})
	collected := make([]IndexEntry, 0, 512)
	scanned := 0

	var syncErr error
	for len(queue) > 0 && scanned < maxScanDirs {
		if ctx.Err() != nil {
			syncErr = ctx.Err()
			break
		}
		cur := queue[0]
		queue = queue[1:]
		scanned++

		items, err := m.client.ListDir(ctx, cur.cid)
		if err != nil {
			if scanned == 1 {
				syncErr = err
				break
			}
			skippedCIDs[cur.cid] = struct{}{}
			log.Printf("[pan115-index] BFS 跳过目录 cid=%s: %v", cur.cid, err)
			continue
		}

		for _, it := range items {
			if it.IsDir && it.CID != "" {
				if _, seen := visited[it.CID]; !seen {
					visited[it.CID] = struct{}{}
					dirHint := ExtractCodeFromFilename(it.Name)
					if dirHint == "" {
						dirHint = cur.hintCode
					}
					queue = append(queue, dirNode{cid: it.CID, hintCode: dirHint})
				}
				continue
			}
			if !it.IsVideo || it.FID == "" || it.PickCode == "" {
				continue
			}
			if it.Size > 0 && it.Size < 40*1024*1024 && reSampleName.MatchString(it.Name) {
				continue
			}
			code := ExtractCodeFromFilename(it.Name)
			if code == "" {
				code = cur.hintCode
			}
			if code == "" {
				continue
			}
			collected = append(collected, IndexEntry{
				Code:     code,
				FID:      it.FID,
				CID:      it.CID,
				Name:     it.Name,
				Size:     it.Size,
				PickCode: it.PickCode,
				Ext:      it.Ext,
				ModTime:  it.ModTime,
			})
		}

		m.index.mu.Lock()
		m.index.scannedDirs = scanned
		m.index.skippedDirs = len(skippedCIDs)
		m.index.mu.Unlock()
	}

	m.index.mu.Lock()
	m.index.syncing = false
	m.index.scannedDirs = scanned
	m.index.skippedDirs = len(skippedCIDs)
	if syncErr != nil {
		m.index.lastError = syncErr.Error()
		m.index.mu.Unlock()
		return syncErr
	}
	// Preserve existing entries belonging to any skipped directories so a partial
	// transient error never wipes previously known 115 videos.
	if len(skippedCIDs) > 0 {
		present := make(map[string]struct{}, len(collected))
		for _, e := range collected {
			present[e.FID] = struct{}{}
		}
		for fid, old := range m.index.byFID {
			if _, skip := skippedCIDs[old.CID]; skip {
				if _, exists := present[fid]; !exists {
					collected = append(collected, old)
				}
			}
		}
		m.index.lastError = fmt.Sprintf("部分目录读取失败，已保留其旧索引（跳过 %d 个目录）", len(skippedCIDs))
	} else {
		m.index.lastError = ""
	}
	nowMs := m.now().UnixMilli()
	m.index.rootCID = rootCid
	m.index.lastSyncAt = nowMs
	m.index.lastFullSyncAt = nowMs
	m.index.syncMode = "bfs"
	m.index.rebuildLocked(collected)
	m.index.idxVer++
	if err := m.index.persistLocked(); err != nil {
		m.index.lastError = err.Error()
		m.index.mu.Unlock()
		return err
	}
	total := len(m.index.byFID)
	codes := len(m.index.byCode)
	ver := m.index.idxVer
	m.index.mu.Unlock()

	log.Printf("[pan115-index] BFS 同步完成: scannedDirs=%d skippedDirs=%d videos=%d uniqueCodes=%d ver=%d",
		scanned, len(skippedCIDs), total, codes, ver)
	return nil
}

// indexSyncLoop keeps the local 115 index fresh via lightweight incremental scans
// and periodic full type=4 reconciliation.
func (m *Manager) indexSyncLoop(ctx context.Context) {
	if m.index == nil {
		return
	}
	// Startup warm sync after a short delay.
	startupTimer := time.NewTimer(startupSyncDelay)
	select {
	case <-ctx.Done():
		startupTimer.Stop()
		return
	case <-startupTimer.C:
	}

	if m.client.hasCookie() && m.getIndexSyncInterval() > 0 {
		st := m.index.Stats()
		if !st.Syncing {
			if st.LastFullSyncAt == 0 || m.now().Sub(time.UnixMilli(st.LastFullSyncAt)) >= defaultFullReconcileAge {
				_, _, _ = m.StartIndexSyncMode(st.RootCID, "full")
			} else {
				_, _, _ = m.StartIndexSyncMode(st.RootCID, "incremental")
			}
		}
	}

	for {
		interval := m.getIndexSyncInterval()
		if interval <= 0 {
			m.index.mu.Lock()
			m.index.nextAutoSyncAt = 0
			m.index.mu.Unlock()
			select {
			case <-ctx.Done():
				return
			case <-m.indexWake:
				continue
			}
		}

		nextAt := m.now().Add(interval)
		m.index.mu.Lock()
		m.index.nextAutoSyncAt = nextAt.UnixMilli()
		m.index.mu.Unlock()

		timer := time.NewTimer(interval)
		select {
		case <-ctx.Done():
			timer.Stop()
			return
		case <-m.indexWake:
			timer.Stop()
			continue
		case <-timer.C:
		}

		if !m.client.hasCookie() {
			continue
		}
		st := m.index.Stats()
		if st.Syncing {
			continue
		}
		if st.LastFullSyncAt == 0 || m.now().Sub(time.UnixMilli(st.LastFullSyncAt)) >= defaultFullReconcileAge {
			_, _, _ = m.StartIndexSyncMode(st.RootCID, "full")
		} else {
			_, _, _ = m.StartIndexSyncMode(st.RootCID, "incremental")
		}
	}
}

// scheduleIndexRefresh performs multi-stage verification after an offline push or archive,
// preferring real-time directory listing over eventually-consistent /files/search.
func (m *Manager) scheduleIndexRefresh(code, targetCid string) {
	if m.index == nil || !m.client.hasCookie() {
		return
	}
	norm := NormalizeCode(code)
	cid := strings.TrimSpace(targetCid)
	if norm == "" && (cid == "" || cid == "0") {
		return
	}

	m.mu.Lock()
	delays := append([]time.Duration(nil), m.refreshDelays...)
	m.mu.Unlock()
	if len(delays) == 0 {
		delays = []time.Duration{4 * time.Second, 15 * time.Second, 45 * time.Second, 120 * time.Second}
	}

	m.wg.Add(1)
	go func() {
		defer m.wg.Done()
		ctx, cancel := context.WithTimeout(context.Background(), 4*time.Minute)
		defer cancel()
		prevWait := time.Duration(0)
		for step, targetDelay := range delays {
			wait := targetDelay - prevWait
			if wait < 0 {
				wait = 0
			}
			prevWait = targetDelay
			if err := sleepCtx(ctx, wait); err != nil {
				return
			}
			if !m.client.hasCookie() {
				return
			}

			// 1. Check real-time target directory listing first (immune to search index lag).
			if cid != "" && cid != "0" {
				if items, _, err := m.client.ListDirPage(ctx, cid, 0, 50); err == nil && len(items) > 0 {
					changed := m.index.UpsertItems(items, norm)
					if norm != "" {
						if hits, _, _ := m.index.LookupBatch([]string{norm}); len(hits[norm]) > 0 {
							return
						}
					} else if changed > 0 {
						return
					}
				}
			}

			// 2. Check global newest videos stream (covers offline tasks that landed in default folder).
			if items, _, err := m.client.ListAllVideos(ctx, "0", 0, 50); err == nil && len(items) > 0 {
				hints := m.resolveParentCodeHints(ctx, items)
				changed := m.index.upsertItemsWithHints(items, "", hints)
				if norm != "" {
					if hits, _, _ := m.index.LookupBatch([]string{norm}); len(hits[norm]) > 0 {
						return
					}
				} else if changed > 0 {
					return
				}
			}

			// 3. Starting from the 2nd check, also probe /files/search directly if we have a code.
			if step >= 1 && norm != "" {
				if items, err := m.FindVideosByCode(ctx, norm, true); err == nil && len(items) > 0 {
					return
				}
			}
		}
	}()
}
