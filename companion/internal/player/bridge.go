package player

import (
	"context"
	"encoding/json"
	"net/http"
	"strings"
	"sync"
	"time"
)

const (
	defaultPollTimeout = 20 * time.Second
	pendingMetaTTL     = 8 * time.Second
)

type pluginWaiter struct {
	windowID string
	ch       chan OpenReq
	joinedAt time.Time
}

type pendingMetaItem struct {
	req       OpenReq
	expiresAt time.Time
}

// Bridge coordinates live IINA plugin windows via HTTP long-polling so that
// companion playback requests can switch media inside the active floating window
// without spawning duplicate Dock icons or stealing browser focus.
type Bridge struct {
	mu          sync.Mutex
	waiters     map[string]*pluginWaiter
	lastWinID   string
	pendingMeta *pendingMetaItem
	pollTimeout time.Duration
	closed      bool
}

// NewBridge creates a new plugin bridge with sensible defaults.
func NewBridge() *Bridge {
	return &Bridge{
		waiters:     make(map[string]*pluginWaiter),
		pollTimeout: defaultPollTimeout,
	}
}

// Close unblocks all waiting plugin poll requests cleanly on daemon shutdown.
func (b *Bridge) Close() {
	b.mu.Lock()
	if b.closed {
		b.mu.Unlock()
		return
	}
	b.closed = true
	for id, w := range b.waiters {
		close(w.ch)
		delete(b.waiters, id)
	}
	b.mu.Unlock()
}

// ActiveCount reports how many IINA plugin windows are currently connected.
func (b *Bridge) ActiveCount() int {
	b.mu.Lock()
	defer b.mu.Unlock()
	return len(b.waiters)
}

// SetPendingMeta stores metadata for a cold-started iina:// window so the plugin
// can apply ontop/buffer/title/OSD immediately once window-loaded fires.
func (b *Bridge) SetPendingMeta(req OpenReq) {
	b.mu.Lock()
	b.pendingMeta = &pendingMetaItem{
		req:       req,
		expiresAt: time.Now().Add(pendingMetaTTL),
	}
	b.mu.Unlock()
}

func (b *Bridge) popPendingMetaLocked() *OpenReq {
	if b.pendingMeta == nil {
		return nil
	}
	if time.Now().After(b.pendingMeta.expiresAt) {
		b.pendingMeta = nil
		return nil
	}
	req := b.pendingMeta.req
	b.pendingMeta = nil
	return &req
}

// Dispatch delivers req directly to the most recently active IINA plugin window.
// Returns true if a live plugin window accepted the request; false if caller should
// fall back to launching via iina:// URL scheme.
func (b *Bridge) Dispatch(req OpenReq) bool {
	b.mu.Lock()
	defer b.mu.Unlock()
	if b.closed || len(b.waiters) == 0 {
		return false
	}
	var target *pluginWaiter
	if b.lastWinID != "" {
		target = b.waiters[b.lastWinID]
	}
	if target == nil {
		for _, w := range b.waiters {
			if target == nil || w.joinedAt.After(target.joinedAt) {
				target = w
			}
		}
	}
	if target == nil {
		return false
	}
	delete(b.waiters, target.windowID)
	select {
	case target.ch <- req:
		return true
	default:
		return false
	}
}

// Unregister removes a closing window from the active waiter table immediately.
func (b *Bridge) Unregister(windowID string) {
	windowID = strings.TrimSpace(windowID)
	if windowID == "" {
		return
	}
	b.mu.Lock()
	if w, ok := b.waiters[windowID]; ok {
		delete(b.waiters, windowID)
		close(w.ch)
	}
	if b.lastWinID == windowID {
		b.lastWinID = ""
	}
	b.mu.Unlock()
}

// Poll blocks until a playback command arrives for windowID, ctx is cancelled, or pollTimeout elapses.
func (b *Bridge) Poll(ctx context.Context, windowID string, firstPoll bool) (action string, req *OpenReq) {
	windowID = strings.TrimSpace(windowID)
	if windowID == "" {
		windowID = "default"
	}

	b.mu.Lock()
	if b.closed {
		b.mu.Unlock()
		return "closed", nil
	}
	if firstPoll {
		if meta := b.popPendingMetaLocked(); meta != nil {
			b.lastWinID = windowID
			b.mu.Unlock()
			return "apply_meta", meta
		}
	}
	if prev, ok := b.waiters[windowID]; ok {
		delete(b.waiters, windowID)
		close(prev.ch)
	}
	w := &pluginWaiter{
		windowID: windowID,
		ch:       make(chan OpenReq, 1),
		joinedAt: time.Now(),
	}
	b.waiters[windowID] = w
	b.lastWinID = windowID
	timeout := b.pollTimeout
	b.mu.Unlock()

	timer := time.NewTimer(timeout)
	defer timer.Stop()

	select {
	case dispatched, ok := <-w.ch:
		if !ok {
			return "noop", nil
		}
		return "open", &dispatched
	case <-ctx.Done():
		b.mu.Lock()
		if b.waiters[windowID] == w {
			delete(b.waiters, windowID)
		}
		b.mu.Unlock()
		return "noop", nil
	case <-timer.C:
		b.mu.Lock()
		if b.waiters[windowID] == w {
			delete(b.waiters, windowID)
		}
		b.mu.Unlock()
		return "noop", nil
	}
}

// HandlePoll serves GET /api/player/plugin/poll for the IINA companion plugin.
func (b *Bridge) HandlePoll(w http.ResponseWriter, r *http.Request) {
	windowID := strings.TrimSpace(r.URL.Query().Get("windowId"))
	first := r.URL.Query().Get("first") == "1"
	action, req := b.Poll(r.Context(), windowID, first)
	w.Header().Set("Content-Type", "application/json; charset=utf-8")
	w.Header().Set("Cache-Control", "no-store")
	resp := map[string]any{
		"ok":     true,
		"action": action,
	}
	if req != nil {
		resp["req"] = req
	}
	_ = json.NewEncoder(w).Encode(resp)
}

// HandleBye serves POST /api/player/plugin/bye when an IINA window is closing.
func (b *Bridge) HandleBye(w http.ResponseWriter, r *http.Request) {
	windowID := strings.TrimSpace(r.URL.Query().Get("windowId"))
	b.Unregister(windowID)
	w.Header().Set("Content-Type", "application/json; charset=utf-8")
	w.Header().Set("Cache-Control", "no-store")
	_ = json.NewEncoder(w).Encode(map[string]any{"ok": true})
}
