package player

import (
	"errors"
	"fmt"
	"net/url"
	"os"
	"os/exec"
	"strings"
)

const macOSIINACLI = "/Applications/IINA.app/Contents/MacOS/iina-cli"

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
		if p, ok := resolver(macOSIINACLI); ok {
			return p, buildIINAArgs(req.URL, referer, ua, title, req.OnTop), "iina-cli", nil
		}
		if p, ok := resolver("iina-cli"); ok {
			return p, buildIINAArgs(req.URL, referer, ua, title, req.OnTop), "iina-cli", nil
		}
		if p, ok := resolver("open"); ok {
			return p, []string{"-a", "IINA", req.URL}, "iina-open", nil
		}
		return "", nil, "", errors.New("IINA player not found (neither iina-cli nor open available)")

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

func buildIINAArgs(mediaURL, referer, ua, title string, onTop bool) []string {
	args := []string{
		"--no-stdin",
		"--mpv-cache=yes",
		"--mpv-demuxer-max-bytes=150MiB",
		"--mpv-demuxer-readahead-secs=60",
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

// Open launches the requested external player using direct exec.Command arguments.
func Open(req OpenReq) (string, error) {
	bin, args, playerUsed, err := BuildCommand(req, nil)
	if err != nil {
		return "", err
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
