package pan115

import (
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"log"
	"os"
	"path/filepath"
	"regexp"
	"sort"
	"strings"
	"sync"
	"time"
)

const (
	indexFileName    = "pan115_index.json"
	indexVersion     = 1
	maxScanDirs      = 2000
	maxLookupBatch   = 500
	indexSyncTimeout = 10 * time.Minute
)

var (
	reIdxMGStage   = regexp.MustCompile(`(?i)\b(\d{3}[A-Z]{2,10})[-_\s](\d{2,6})\b`)
	reIdxFC2       = regexp.MustCompile(`(?i)FC2[-\s_]?(?:PPV)?[-\s_]?(\d{6,9})`)
	reIdxAlphaNum  = regexp.MustCompile(`(?i)\b([A-Z]{2,15})[-_\s]([A-Z]{1,2}\d{2,10})\b`)
	reIdxStandard  = regexp.MustCompile(`(?i)\b([A-Z]{2,10})[-_\s](\d{2,6})(?:[-_](\d{1,3}))?\b`)
	reIdxUncensor  = regexp.MustCompile(`(?i)(?:PACOPACOMAMA|1PONDO|CARIBBEANCOM|CARIB|HEYZO)?[-_\s]*(\d{6})([-_])(\d{2,3})\b`)
	reIdxCompact   = regexp.MustCompile(`(?i)\b([A-Z]{2,10})(\d{3,6})\b`)
	idxIgnorePref  = map[string]struct{}{
		"FULLHD": {}, "H264": {}, "H265": {}, "X264": {}, "X265": {},
		"HEVC": {}, "1080P": {}, "720P": {}, "2160P": {}, "PART": {},
		"DISC": {}, "10BIT": {}, "MP4": {}, "MKV": {}, "AVI": {},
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
}

// IndexStats describes the state of the local 115 video index.
type IndexStats struct {
	TotalVideos int    `json:"totalVideos"`
	UniqueCodes int    `json:"uniqueCodes"`
	RootCID     string `json:"rootCid"`
	LastSyncAt  int64  `json:"lastSyncAt"`
	Syncing     bool   `json:"syncing"`
	ScannedDirs int    `json:"scannedDirs"`
	LastError   string `json:"lastError,omitempty"`
}

type persistedIndex struct {
	Version    int          `json:"version"`
	RootCID    string       `json:"rootCid"`
	LastSyncAt int64        `json:"lastSyncAt"`
	Entries    []IndexEntry `json:"entries"`
}

type localIndex struct {
	path string

	mu          sync.RWMutex
	byCode      map[string][]IndexEntry
	byFID       map[string]IndexEntry
	rootCID     string
	lastSyncAt  int64
	syncing     bool
	scannedDirs int
	lastError   string
}

func newLocalIndex(dataDir string) (*localIndex, error) {
	idx := &localIndex{
		path:   filepath.Join(dataDir, indexFileName),
		byCode: make(map[string][]IndexEntry),
		byFID:  make(map[string]IndexEntry),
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
	// Strip common site prefix like "www.98T.la@" or "[xxx.com]"
	if at := strings.IndexByte(s, '@'); at > 0 && at < 30 {
		s = s[at+1:]
	}
	if m := reIdxMGStage.FindStringSubmatch(s); len(m) == 3 {
		return NormalizeCode(m[1] + "-" + m[2])
	}
	if m := reIdxFC2.FindStringSubmatch(s); len(m) == 2 {
		return NormalizeCode("FC2-PPV-" + m[1])
	}
	if m := reIdxUncensor.FindStringSubmatch(s); len(m) == 4 {
		return NormalizeCode(m[1] + m[2] + m[3])
	}
	if m := reIdxAlphaNum.FindStringSubmatch(s); len(m) == 3 {
		pref := strings.ToUpper(m[1])
		if _, skip := idxIgnorePref[pref]; !skip {
			return NormalizeCode(m[1] + "-" + m[2])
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
		Version:    indexVersion,
		RootCID:    idx.rootCID,
		LastSyncAt: idx.lastSyncAt,
		Entries:    entries,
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

func (idx *localIndex) Stats() IndexStats {
	idx.mu.RLock()
	defer idx.mu.RUnlock()
	return IndexStats{
		TotalVideos: len(idx.byFID),
		UniqueCodes: len(idx.byCode),
		RootCID:     idx.rootCID,
		LastSyncAt:  idx.lastSyncAt,
		Syncing:     idx.syncing,
		ScannedDirs: idx.scannedDirs,
		LastError:   idx.lastError,
	}
}

func (idx *localIndex) LookupBatch(codes []string) (hits map[string][]IndexEntry, ready bool, totalVideos int) {
	idx.mu.RLock()
	defer idx.mu.RUnlock()

	totalVideos = len(idx.byFID)
	ready = idx.lastSyncAt > 0 || totalVideos > 0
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
	return hits, ready, totalVideos
}

func (idx *localIndex) UpsertItems(items []FileItem, hintCode string) {
	if len(items) == 0 {
		return
	}
	normHint := NormalizeCode(hintCode)
	idx.mu.Lock()
	defer idx.mu.Unlock()
	changed := false
	for _, it := range items {
		if !it.IsVideo || it.FID == "" || it.PickCode == "" {
			continue
		}
		if it.Size > 0 && it.Size < 40*1024*1024 && reSampleName.MatchString(it.Name) {
			continue
		}
		code := ExtractCodeFromFilename(it.Name)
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
		}
		if prev, ok := idx.byFID[ent.FID]; ok && prev == ent {
			continue
		}
		idx.byFID[ent.FID] = ent
		changed = true
	}
	if changed {
		all := make([]IndexEntry, 0, len(idx.byFID))
		for _, e := range idx.byFID {
			all = append(all, e)
		}
		idx.rebuildLocked(all)
		_ = idx.persistLocked()
	}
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

// StartIndexSync launches an asynchronous BFS scan of 115 cloud directories into the local index.
func (m *Manager) StartIndexSync(rootCid string) (IndexStats, bool, error) {
	if m.index == nil {
		return IndexStats{}, false, errors.New("本地索引未初始化")
	}
	if !m.client.hasCookie() {
		return m.index.Stats(), false, &APIError{Message: "未配置 115 Cookie", Auth: true}
	}
	targetRoot := strings.TrimSpace(rootCid)
	if targetRoot == "" {
		targetRoot = "0"
	}

	m.index.mu.Lock()
	if m.index.syncing {
		st := IndexStats{
			TotalVideos: len(m.index.byFID),
			UniqueCodes: len(m.index.byCode),
			RootCID:     m.index.rootCID,
			LastSyncAt:  m.index.lastSyncAt,
			Syncing:     true,
			ScannedDirs: m.index.scannedDirs,
			LastError:   m.index.lastError,
		}
		m.index.mu.Unlock()
		return st, false, nil
	}
	m.index.syncing = true
	m.index.scannedDirs = 0
	m.index.lastError = ""
	m.index.rootCID = targetRoot
	m.index.mu.Unlock()

	go func() {
		ctx, cancel := context.WithTimeout(context.Background(), indexSyncTimeout)
		defer cancel()
		if err := m.runIndexSync(ctx, targetRoot); err != nil {
			log.Printf("[pan115-index] 同步失败 (rootCid=%s): %v", targetRoot, err)
		}
	}()

	return m.index.Stats(), true, nil
}

func (m *Manager) runIndexSync(ctx context.Context, rootCid string) error {
	type dirNode struct {
		cid      string
		hintCode string
	}
	queue := []dirNode{{cid: rootCid, hintCode: ""}}
	visited := map[string]struct{}{rootCid: {}}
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
			// Skip individual unreadable subfolders but keep going.
			log.Printf("[pan115-index] 跳过目录 cid=%s: %v", cur.cid, err)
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
			})
		}

		m.index.mu.Lock()
		m.index.scannedDirs = scanned
		m.index.mu.Unlock()
	}

	m.index.mu.Lock()
	m.index.syncing = false
	m.index.scannedDirs = scanned
	if syncErr != nil {
		m.index.lastError = syncErr.Error()
		m.index.mu.Unlock()
		return syncErr
	}
	m.index.rootCID = rootCid
	m.index.lastSyncAt = m.now().UnixMilli()
	m.index.lastError = ""
	m.index.rebuildLocked(collected)
	if err := m.index.persistLocked(); err != nil {
		m.index.lastError = err.Error()
		m.index.mu.Unlock()
		return err
	}
	total := len(m.index.byFID)
	codes := len(m.index.byCode)
	m.index.mu.Unlock()

	log.Printf("[pan115-index] 同步完成: scannedDirs=%d videos=%d uniqueCodes=%d", scanned, total, codes)
	return nil
}

// scheduleIndexRefresh asynchronously indexes newly completed/archived videos into the local index.
func (m *Manager) scheduleIndexRefresh(code, targetCid string, delay time.Duration) {
	if m.index == nil || !m.client.hasCookie() {
		return
	}
	norm := NormalizeCode(code)
	cid := strings.TrimSpace(targetCid)
	if norm == "" && cid == "" {
		return
	}
	go func() {
		if delay > 0 {
			timer := time.NewTimer(delay)
			defer timer.Stop()
			<-timer.C
		}
		ctx, cancel := context.WithTimeout(context.Background(), 25*time.Second)
		defer cancel()
		if cid != "" && cid != "0" {
			if items, err := m.client.ListDir(ctx, cid); err == nil && len(items) > 0 {
				m.index.UpsertItems(items, norm)
				if norm != "" {
					if hits, _, _ := m.index.LookupBatch([]string{norm}); len(hits[norm]) > 0 {
						return
					}
				} else {
					return
				}
			}
		}
		if norm != "" {
			_, _ = m.FindVideosByCode(ctx, norm, true)
		}
	}()
}
