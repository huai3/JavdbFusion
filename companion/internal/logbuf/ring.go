package logbuf

import (
	"bytes"
	"strings"
	"sync"
)

// Ring keeps the last N log lines in memory for Web UI diagnostics.
type Ring struct {
	mu    sync.Mutex
	lines []string
	max   int
	buf   bytes.Buffer
}

func New(maxLines int) *Ring {
	if maxLines <= 0 {
		maxLines = 200
	}
	return &Ring{
		lines: make([]string, 0, maxLines),
		max:   maxLines,
	}
}

func (r *Ring) Write(p []byte) (int, error) {
	r.mu.Lock()
	defer r.mu.Unlock()

	r.buf.Write(p)
	for {
		b := r.buf.Bytes()
		idx := bytes.IndexByte(b, '\n')
		if idx < 0 {
			break
		}
		line := strings.TrimRight(string(b[:idx]), "\r")
		r.buf.Next(idx + 1)
		if line == "" {
			continue
		}
		if len(r.lines) >= r.max {
			copy(r.lines, r.lines[1:])
			r.lines[len(r.lines)-1] = line
		} else {
			r.lines = append(r.lines, line)
		}
	}
	return len(p), nil
}

func (r *Ring) Lines(limit int) []string {
	r.mu.Lock()
	defer r.mu.Unlock()

	n := len(r.lines)
	if limit > 0 && limit < n {
		start := n - limit
		out := make([]string, limit)
		copy(out, r.lines[start:])
		return out
	}
	out := make([]string, n)
	copy(out, r.lines)
	return out
}
