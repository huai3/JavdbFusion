package player

import (
	"bufio"
	"encoding/json"
	"errors"
	"fmt"
	"net"
	"net/url"
	"os"
	"os/exec"
	"path/filepath"
	"strings"
	"sync"
	"time"
)

const macOSIINACLI = "/Applications/IINA.app/Contents/MacOS/iina-cli"

var (
	ipcMu        sync.Mutex
	ipcSockDir   = "/tmp"
	ipcDialLimit = 250 * time.Millisecond
)

func playerSocketPath(name string) string {
	uid := os.Getuid()
	safe := "iina"
	if strings.EqualFold(strings.TrimSpace(name), "mpv") {
		safe = "mpv"
	}
	return filepath.Join(ipcSockDir, fmt.Sprintf("jf-%s-%d.sock", safe, uid))
}

// OpenReq describes a request to launch a local or remote media URL in an external player.
type OpenReq struct {
	URL       string `json:"url"`
	Player    string `json:"player"`
	Referer   string `json:"referer"`
	UserAgent string `json:"userAgent"`
	Title     string `json:"title"`
	OnTop     bool   `json:"onTop,omitempty"`
}

func defaultResolver(target string) (string, bool) {
	if strings.ContainsRune(target, '/') {
		fi, err := os.Stat(target)
		if err != nil || fi.IsDir() {
			return "", false
		}
		return target, true
	}
	p, err := exec.LookPath(target)
	if err != nil {
		return "", false
	}
	return p, true
}

func validateMediaURL(raw string) error {
	raw = strings.TrimSpace(raw)
	if raw == "" {
		return errors.New("empty player url")
	}
	for i := 0; i < len(raw); i++ {
		if raw[i] < 0x20 || raw[i] == 0x7f {
			return errors.New("player url contains control characters")
		}
	}
	u, err := url.Parse(raw)
	if err != nil {
		return fmt.Errorf("invalid player url: %w", err)
	}
	scheme := strings.ToLower(u.Scheme)
	if scheme != "http" && scheme != "https" {
		return fmt.Errorf("disallowed player url scheme %q", u.Scheme)
	}
	if u.Host == "" {
		return errors.New("player url missing host")
	}
	return nil
}

func sanitizeValue(s string) string {
	var b strings.Builder
	b.Grow(len(s))
	for i := 0; i < len(s); i++ {
		c := s[i]
		if c < 0x20 || c == 0x7f {
			continue
		}
		b.WriteByte(c)
	}
	return strings.TrimSpace(b.String())
}

// BuildCommand resolves the executable path and argument vector without invoking a shell.
func BuildCommand(req OpenReq, resolver func(string) (string, bool)) (bin string, args []string, playerUsed string, err error) {
	req.URL = strings.TrimSpace(req.URL)
	if err := validateMediaURL(req.URL); err != nil {
		return "", nil, "", err
	}
	if resolver == nil {
		resolver = defaultResolver
	}

	referer := sanitizeValue(req.Referer)
	ua := sanitizeValue(req.UserAgent)
	title := sanitizeValue(req.Title)

	name := strings.ToLower(strings.TrimSpace(req.Player))
	if name == "" {
		name = "iina"
	}

	switch name {
	case "iina":
		// Prefer macOS native iina:// URL scheme so every playback request routes to the
		// single running IINA.app instance (never spawning duplicate Dock icons or ghost audio).
		if p, ok := resolver("open"); ok {
			return p, []string{BuildIINAURL(req)}, "iina-url", nil
		}
		if p, ok := resolver(macOSIINACLI); ok {
			return p, buildIINAArgs(req.URL, referer, ua, title, req.OnTop), "iina-cli", nil
		}
		if p, ok := resolver("iina-cli"); ok {
			return p, buildIINAArgs(req.URL, referer, ua, title, req.OnTop), "iina-cli", nil
		}
		return "", nil, "", errors.New("IINA player not found (neither open nor iina-cli available)")

	case "mpv":
		p, ok := resolver("mpv")
		if !ok {
			return "", nil, "", errors.New("mpv player not found in PATH")
		}
		return p, buildMPVArgs(req.URL, referer, ua, title, req.OnTop), "mpv", nil

	default:
		return "", nil, "", fmt.Errorf("unsupported player %q (supported: iina, mpv)", req.Player)
	}
}

func isLoopbackMediaURL(raw string) bool {
	u, err := url.Parse(raw)
	if err != nil {
		return false
	}
	h := strings.ToLower(strings.TrimSpace(u.Hostname()))
	return h == "127.0.0.1" || h == "localhost" || h == "::1"
}

// BuildIINAURL constructs an iina://open?... URL for single-instance macOS launch.
func BuildIINAURL(req OpenReq) string {
	mediaURL := strings.TrimSpace(req.URL)
	referer := sanitizeValue(req.Referer)
	ua := sanitizeValue(req.UserAgent)
	title := sanitizeValue(req.Title)

	q := url.Values{}
	q.Set("url", mediaURL)
	q.Set("mpv_cache", "yes")
	q.Set("mpv_demuxer-max-bytes", "150MiB")
	q.Set("mpv_demuxer-readahead-secs", "60")
	if req.OnTop {
		q.Set("mpv_ontop", "yes")
	}
	local := isLoopbackMediaURL(mediaURL)
	if !local && referer != "" {
		q.Set("mpv_http-header-fields", "Referer: "+referer)
	}
	if !local && ua != "" {
		q.Set("mpv_user-agent", ua)
	}
	if title != "" {
		q.Set("mpv_force-media-title", title)
	}
	return "iina://open?" + q.Encode()
}

func buildIINAArgs(mediaURL, referer, ua, title string, onTop bool) []string {
	args := []string{
		"--no-stdin",
		"--mpv-cache=yes",
		"--mpv-demuxer-max-bytes=150MiB",
		"--mpv-demuxer-readahead-secs=60",
		"--mpv-input-ipc-server=" + playerSocketPath("iina"),
	}
	if onTop {
		args = append(args, "--mpv-ontop=yes")
	}
	local := isLoopbackMediaURL(mediaURL)
	if !local && referer != "" {
		args = append(args, "--mpv-http-header-fields=Referer: "+referer)
	}
	if !local && ua != "" {
		args = append(args, "--mpv-user-agent="+ua)
	}
	if title != "" {
		args = append(args, "--mpv-force-media-title="+title)
	}
	args = append(args, mediaURL)
	return args
}

func buildMPVArgs(mediaURL, referer, ua, title string, onTop bool) []string {
	args := []string{
		"--cache=yes",
		"--demuxer-max-bytes=150MiB",
		"--demuxer-readahead-secs=60",
		"--input-ipc-server=" + playerSocketPath("mpv"),
	}
	if onTop {
		args = append(args, "--ontop")
	}
	if referer != "" {
		args = append(args, "--http-header-fields=Referer: "+referer)
	}
	if ua != "" {
		args = append(args, "--user-agent="+ua)
	}
	if title != "" {
		args = append(args, "--force-media-title="+title)
	}
	args = append(args, mediaURL)
	return args
}

type ipcCommand struct {
	Command []any `json:"command"`
}

type ipcResponse struct {
	Error string `json:"error"`
}

func sendMPVCommand(conn net.Conn, reader *bufio.Reader, cmd ...any) error {
	payload, err := json.Marshal(ipcCommand{Command: cmd})
	if err != nil {
		return err
	}
	payload = append(payload, '\n')
	if _, err := conn.Write(payload); err != nil {
		return err
	}
	// Read lines until we get a command reply (skip async event objects that have no "error" field).
	for i := 0; i < 16; i++ {
		line, err := reader.ReadBytes('\n')
		if err != nil {
			return err
		}
		var resp ipcResponse
		if err := json.Unmarshal(line, &resp); err != nil {
			continue
		}
		if resp.Error == "" {
			continue
		}
		if resp.Error != "success" {
			return fmt.Errorf("mpv ipc error: %s", resp.Error)
		}
		return nil
	}
	return errors.New("mpv ipc: no command response")
}

// tryReuseViaIPC attempts to switch playback in an already-running companion player window
// using mpv's JSON IPC socket, avoiding spawning duplicate IINA/mpv processes in the Dock.
func tryReuseViaIPC(sockPath string, req OpenReq) bool {
	conn, err := net.DialTimeout("unix", sockPath, ipcDialLimit)
	if err != nil {
		return false
	}
	defer conn.Close()
	_ = conn.SetDeadline(time.Now().Add(800 * time.Millisecond))

	reader := bufio.NewReader(conn)
	local := isLoopbackMediaURL(req.URL)
	referer := sanitizeValue(req.Referer)
	ua := sanitizeValue(req.UserAgent)
	title := sanitizeValue(req.Title)

	if title != "" {
		_ = sendMPVCommand(conn, reader, "set_property", "force-media-title", title)
	}
	_ = sendMPVCommand(conn, reader, "set_property", "ontop", req.OnTop)
	if !local && referer != "" {
		_ = sendMPVCommand(conn, reader, "set_property", "http-header-fields", "Referer: "+referer)
	}
	if !local && ua != "" {
		_ = sendMPVCommand(conn, reader, "set_property", "user-agent", ua)
	}
	if err := sendMPVCommand(conn, reader, "loadfile", req.URL, "replace"); err != nil {
		return false
	}
	_ = sendMPVCommand(conn, reader, "set_property", "pause", false)
	return true
}

// cleanupStaleCompanionPlayer terminates any orphaned background IINA/mpv process that was
// previously launched by javdb-companion (matched strictly by our private IPC socket path),
// without touching user-opened IINA windows.
func cleanupStaleCompanionPlayer(sockPath string) {
	if sockPath == "" {
		return
	}
	if pkill, err := exec.LookPath("pkill"); err == nil {
		cmd := exec.Command(pkill, "-TERM", "-f", sockPath)
		_ = cmd.Run()
		time.Sleep(120 * time.Millisecond)
	}
	_ = os.Remove(sockPath)
}

// Open launches the requested external player using direct exec.Command arguments,
// reusing an existing companion player window via mpv JSON IPC whenever possible.
func Open(req OpenReq) (string, error) {
	bin, args, playerUsed, err := BuildCommand(req, nil)
	if err != nil {
		return "", err
	}

	ipcMu.Lock()
	defer ipcMu.Unlock()

	if playerUsed == "mpv" {
		sockPath := playerSocketPath("mpv")
		if tryReuseViaIPC(sockPath, req) {
			return playerUsed + "-ipc", nil
		}
		cleanupStaleCompanionPlayer(sockPath)
	}

	cmd := exec.Command(bin, args...)
	cmd.Stdin = nil
	cmd.Stdout = nil
	cmd.Stderr = nil
	if err := cmd.Start(); err != nil {
		return "", fmt.Errorf("launch %s failed: %w", playerUsed, err)
	}
	go func() {
		_ = cmd.Wait()
	}()
	return playerUsed, nil
}
