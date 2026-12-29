package config

import (
	"crypto/rand"
	"encoding/hex"
	"encoding/json"
	"errors"
	"fmt"
	"net/http"
	"net/netip"
	"net/url"
	"os"
	"path/filepath"
	"strconv"
	"strings"
	"time"
)

const (
	DefaultListenAddr           = "127.0.0.1:18755"
	DefaultMaxCacheMB           = int64(2048)
	DefaultPlayer               = "iina"
	DefaultIndexSyncIntervalMin = 10
	DefaultUserAgent            = "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36"
)

var disallowedPrefixes = []netip.Prefix{
	netip.MustParsePrefix("0.0.0.0/8"),
	netip.MustParsePrefix("10.0.0.0/8"),
	netip.MustParsePrefix("127.0.0.0/8"),
	netip.MustParsePrefix("169.254.0.0/16"),
	netip.MustParsePrefix("172.16.0.0/12"),
	netip.MustParsePrefix("192.168.0.0/16"),
	netip.MustParsePrefix("::/128"),
	netip.MustParsePrefix("::1/128"),
	netip.MustParsePrefix("fc00::/7"),
	netip.MustParsePrefix("fe80::/10"),
}

// Config holds persistent runtime configuration for javdb-companion.
// Cookie115 is sensitive and must never be logged to stdout or stderr.
type Config struct {
	ListenAddr    string `json:"listenAddr"`
	PublicBaseURL string `json:"publicBaseUrl,omitempty"`
	Token         string `json:"token"`
	DataDir       string `json:"dataDir"`
	CacheDir      string `json:"cacheDir"`
	MaxCacheMB    int64  `json:"maxCacheMB"`
	UpstreamProxy string `json:"upstreamProxy"`
	Player        string `json:"player"`
	Cookie115            string `json:"cookie115"`
	Default115Cid        string `json:"default115Cid"`
	NotifyEnabled        bool   `json:"notifyEnabled"`
	IndexSyncIntervalMin int    `json:"indexSyncIntervalMin"`
}

func defaultPaths() (dataDir, cacheDir, configPath string, err error) {
	home, err := os.UserHomeDir()
	if err != nil {
		return "", "", "", fmt.Errorf("resolve home dir: %w", err)
	}
	dataDir = filepath.Join(home, ".config", "javdb-companion")
	cacheDir = filepath.Join(home, ".cache", "javdb-companion", "media")
	configPath = filepath.Join(dataDir, "config.json")
	return dataDir, cacheDir, configPath, nil
}

func defaultConfig(dataDir, cacheDir string) *Config {
	return &Config{
		ListenAddr:    DefaultListenAddr,
		DataDir:       dataDir,
		CacheDir:      cacheDir,
		MaxCacheMB:    DefaultMaxCacheMB,
		UpstreamProxy: "",
		Player:        DefaultPlayer,
		Cookie115:            "",
		Default115Cid:        "",
		NotifyEnabled:        true,
		IndexSyncIntervalMin: DefaultIndexSyncIntervalMin,
	}
}

func generateToken() (string, error) {
	b := make([]byte, 32)
	if _, err := rand.Read(b); err != nil {
		return "", fmt.Errorf("generate random token: %w", err)
	}
	return hex.EncodeToString(b), nil
}

func expandHome(p string) (string, error) {
	p = strings.TrimSpace(p)
	if p == "" {
		return "", nil
	}
	if p == "~" || strings.HasPrefix(p, "~/") {
		home, err := os.UserHomeDir()
		if err != nil {
			return "", fmt.Errorf("resolve home dir: %w", err)
		}
		if p == "~" {
			return home, nil
		}
		return filepath.Join(home, p[2:]), nil
	}
	return p, nil
}

// LoadOrCreate reads the config file or creates one with secure defaults and a
// random 32-byte hex token. Returns the loaded Config, resolved config path, and error.
// Environment variables JF_COMPANION_ADDR, JF_COMPANION_PROXY, and
// JF_COMPANION_MAX_CACHE_MB override the corresponding fields in memory.
func LoadOrCreate(customConfigPath string) (*Config, string, error) {
	defDataDir, defCacheDir, defConfigPath, err := defaultPaths()
	if err != nil {
		return nil, "", err
	}

	configPath := defConfigPath
	if strings.TrimSpace(customConfigPath) != "" {
		expanded, err := expandHome(customConfigPath)
		if err != nil {
			return nil, "", err
		}
		configPath = expanded
	}

	cfgDir := filepath.Dir(configPath)
	if err := os.MkdirAll(cfgDir, 0o700); err != nil {
		return nil, "", fmt.Errorf("create config dir: %w", err)
	}

	cfg := defaultConfig(defDataDir, defCacheDir)
	needSave := false

	raw, err := os.ReadFile(configPath)
	if err != nil {
		if !errors.Is(err, os.ErrNotExist) {
			return nil, "", fmt.Errorf("read config file: %w", err)
		}
		needSave = true
	} else {
		if len(strings.TrimSpace(string(raw))) > 0 {
			if err := json.Unmarshal(raw, cfg); err != nil {
				return nil, "", fmt.Errorf("parse config file %s: %w", configPath, err)
			}
		} else {
			needSave = true
		}
	}

	if strings.TrimSpace(cfg.ListenAddr) == "" {
		cfg.ListenAddr = DefaultListenAddr
		needSave = true
	}
	if strings.TrimSpace(cfg.DataDir) == "" {
		cfg.DataDir = defDataDir
		needSave = true
	} else if expanded, err := expandHome(cfg.DataDir); err == nil {
		cfg.DataDir = expanded
	}
	if strings.TrimSpace(cfg.CacheDir) == "" {
		cfg.CacheDir = defCacheDir
		needSave = true
	} else if expanded, err := expandHome(cfg.CacheDir); err == nil {
		cfg.CacheDir = expanded
	}
	if cfg.MaxCacheMB <= 0 {
		cfg.MaxCacheMB = DefaultMaxCacheMB
		needSave = true
	}
	if strings.TrimSpace(cfg.Player) == "" {
		cfg.Player = DefaultPlayer
		needSave = true
	}
	if cfg.IndexSyncIntervalMin < 0 || cfg.IndexSyncIntervalMin > 1440 {
		cfg.IndexSyncIntervalMin = DefaultIndexSyncIntervalMin
		needSave = true
	}
	if strings.TrimSpace(cfg.Token) == "" {
		tok, err := generateToken()
		if err != nil {
			return nil, "", err
		}
		cfg.Token = tok
		needSave = true
	}

	if err := os.MkdirAll(cfg.DataDir, 0o700); err != nil {
		return nil, "", fmt.Errorf("create data dir: %w", err)
	}
	if err := os.MkdirAll(cfg.CacheDir, 0o700); err != nil {
		return nil, "", fmt.Errorf("create cache dir: %w", err)
	}

	if needSave {
		if err := Save(configPath, cfg); err != nil {
			return nil, "", err
		}
	}

	// Apply environment variable overrides in memory without persisting them.
	if v := strings.TrimSpace(os.Getenv("JF_COMPANION_ADDR")); v != "" {
		cfg.ListenAddr = v
	}
	if v, ok := os.LookupEnv("JF_COMPANION_PROXY"); ok {
		cfg.UpstreamProxy = strings.TrimSpace(v)
	}
	if v := strings.TrimSpace(os.Getenv("JF_COMPANION_MAX_CACHE_MB")); v != "" {
		if n, err := strconv.ParseInt(v, 10, 64); err == nil && n > 0 {
			cfg.MaxCacheMB = n
		}
	}

	return cfg, configPath, nil
}

// Save atomically writes cfg to path with 0600 permissions.
func Save(path string, cfg *Config) error {
	if cfg == nil {
		return errors.New("config is nil")
	}
	expanded, err := expandHome(path)
	if err != nil {
		return err
	}
	dir := filepath.Dir(expanded)
	if err := os.MkdirAll(dir, 0o700); err != nil {
		return fmt.Errorf("create config dir: %w", err)
	}

	data, err := json.MarshalIndent(cfg, "", "  ")
	if err != nil {
		return fmt.Errorf("marshal config: %w", err)
	}
	data = append(data, '\n')

	tmp, err := os.CreateTemp(dir, ".config-*.tmp")
	if err != nil {
		return fmt.Errorf("create temp config file: %w", err)
	}
	tmpPath := tmp.Name()
	cleanup := true
	defer func() {
		if cleanup {
			_ = os.Remove(tmpPath)
		}
	}()

	if err := tmp.Chmod(0o600); err != nil {
		_ = tmp.Close()
		return fmt.Errorf("chmod temp config file: %w", err)
	}
	if _, err := tmp.Write(data); err != nil {
		_ = tmp.Close()
		return fmt.Errorf("write temp config file: %w", err)
	}
	if err := tmp.Sync(); err != nil {
		_ = tmp.Close()
		return fmt.Errorf("sync temp config file: %w", err)
	}
	if err := tmp.Close(); err != nil {
		return fmt.Errorf("close temp config file: %w", err)
	}
	if err := os.Rename(tmpPath, expanded); err != nil {
		return fmt.Errorf("rename temp config file: %w", err)
	}
	cleanup = false
	return nil
}

// IsAllowedOrigin reports whether an HTTP Origin header is permitted.
// Empty origin is allowed for same-origin/CLI/curl callers.
// Hostnames are strictly parsed to block suffix spoofing (e.g. evil-javdb.com).
func IsAllowedOrigin(origin string) bool {
	origin = strings.TrimSpace(origin)
	if origin == "" {
		return true
	}
	u, err := url.Parse(origin)
	if err != nil {
		return false
	}
	scheme := strings.ToLower(u.Scheme)
	if scheme != "http" && scheme != "https" {
		return false
	}
	host := strings.ToLower(u.Hostname())
	if host == "" || strings.HasSuffix(host, ".") {
		return false
	}

	if host == "localhost" || host == "127.0.0.1" || host == "::1" || strings.HasSuffix(host, ".local") {
		return true
	}
	if addr, err := netip.ParseAddr(host); err == nil {
		if addr.IsLoopback() || addr.IsPrivate() || netip.MustParsePrefix("100.64.0.0/10").Contains(addr) {
			return true
		}
	}
	if host == "ltxlib.dpdns.org" || strings.HasSuffix(host, ".ltxlib.dpdns.org") {
		return true
	}
	if host == "115.com" || strings.HasSuffix(host, ".115.com") {
		return true
	}
	if host == "jdforrepam.com" || strings.HasSuffix(host, ".jdforrepam.com") {
		return true
	}
	return isAllowedJavDBHost(host)
}

func isAllowedJavDBHost(host string) bool {
	labels := strings.Split(host, ".")
	if len(labels) < 2 {
		return false
	}
	for _, lbl := range labels {
		if lbl == "" {
			return false
		}
	}
	// Check the registrable domain (second-level label + TLD).
	if labels[len(labels)-1] != "com" {
		return false
	}
	sld := labels[len(labels)-2]
	if !strings.HasPrefix(sld, "javdb") {
		return false
	}
	suffix := sld[len("javdb"):]
	for i := 0; i < len(suffix); i++ {
		if suffix[i] < '0' || suffix[i] > '9' {
			return false
		}
	}
	return true
}

// IsSafeUpstreamURL validates that rawURL uses http/https and does not target
// loopback, private, link-local, or ULA addresses (SSRF protection).
func IsSafeUpstreamURL(rawURL string) error {
	rawURL = strings.TrimSpace(rawURL)
	if rawURL == "" {
		return errors.New("empty upstream url")
	}
	for i := 0; i < len(rawURL); i++ {
		if rawURL[i] < 0x20 || rawURL[i] == 0x7f {
			return errors.New("upstream url contains control characters")
		}
	}
	u, err := url.Parse(rawURL)
	if err != nil {
		return fmt.Errorf("invalid upstream url: %w", err)
	}
	scheme := strings.ToLower(u.Scheme)
	if scheme != "http" && scheme != "https" {
		return fmt.Errorf("disallowed url scheme %q", u.Scheme)
	}
	host := strings.ToLower(strings.TrimSuffix(u.Hostname(), "."))
	if host == "" {
		return errors.New("upstream url missing hostname")
	}

	if host == "localhost" || strings.HasSuffix(host, ".localhost") || host == "ip6-localhost" || host == "ip6-loopback" {
		return fmt.Errorf("disallowed upstream host %q", host)
	}

	if addr, err := netip.ParseAddr(host); err == nil {
		if isDisallowedAddr(addr) {
			return fmt.Errorf("disallowed upstream ip %q", host)
		}
		return nil
	}

	// Block ambiguous single-number IPv4 representations (e.g. 2130706433, 0x7f000001).
	if _, err := strconv.ParseUint(host, 0, 32); err == nil {
		return fmt.Errorf("disallowed numeric upstream host %q", host)
	}

	return nil
}

func isDisallowedAddr(addr netip.Addr) bool {
	addr = addr.Unmap()
	for _, p := range disallowedPrefixes {
		if p.Contains(addr) {
			return true
		}
	}
	return addr.IsLoopback() || addr.IsPrivate() || addr.IsLinkLocalUnicast() || addr.IsLinkLocalMulticast() || addr.IsUnspecified()
}

// NewHTTPClient creates an HTTP client tuned for HTTP/2 connection reuse and
// optional explicit upstream proxy (falling back to environment proxies).
func NewHTTPClient(upstreamProxy string, timeout time.Duration) *http.Client {
	base, ok := http.DefaultTransport.(*http.Transport)
	var tr *http.Transport
	if ok {
		tr = base.Clone()
	} else {
		tr = &http.Transport{}
	}
	tr.ForceAttemptHTTP2 = true
	tr.MaxIdleConns = 64
	tr.MaxIdleConnsPerHost = 16
	tr.IdleConnTimeout = 90 * time.Second

	proxyStr := strings.TrimSpace(upstreamProxy)
	if proxyStr != "" {
		if pu, err := url.Parse(proxyStr); err == nil && pu.Scheme != "" && pu.Host != "" {
			tr.Proxy = http.ProxyURL(pu)
		} else {
			tr.Proxy = http.ProxyFromEnvironment
		}
	} else {
		tr.Proxy = http.ProxyFromEnvironment
	}

	return &http.Client{
		Transport: tr,
		Timeout:   timeout,
	}
}

// DefaultRefererForURL returns the appropriate default Referer header for known
// hotlink-protected domains, or an empty string if none is required.
func DefaultRefererForURL(rawURL string) string {
	u, err := url.Parse(strings.TrimSpace(rawURL))
	if err != nil {
		return ""
	}
	host := strings.ToLower(strings.TrimSuffix(u.Hostname(), "."))
	switch {
	case host == "dmm.co.jp" || strings.HasSuffix(host, ".dmm.co.jp") ||
		host == "dmm.com" || strings.HasSuffix(host, ".dmm.com"):
		return "https://www.dmm.co.jp/"
	case host == "115.com" || strings.HasSuffix(host, ".115.com"):
		return "https://115.com/"
	default:
		return ""
	}
}

// Extract115Cookie parses and sanitizes a 115 cookie from common user inputs:
//   - Full "Copy as cURL" commands (-b/--cookie or -H/--header 'cookie: ...', with line continuations)
//   - Raw "Cookie: ..." request headers
//   - Bare "UID=...; CID=...; SEID=..." cookie strings
//   - Values wrapped in quotes, newlines, or extra whitespace
//
// Control characters (including CR/LF) are stripped and semicolon-separated
// key=value pairs are deduplicated in order. Sensitive values are never logged.
func Extract115Cookie(raw string) string {
	s := strings.TrimSpace(raw)
	if s == "" {
		return ""
	}

	if looksLikeCurlInput(s) {
		args := splitShellArgs(s)
		var candidates []string
		for i := 0; i < len(args); i++ {
			arg := args[i]
			switch {
			case arg == "-b" || arg == "--cookie":
				if i+1 < len(args) {
					candidates = append(candidates, args[i+1])
					i++
				}
			case strings.HasPrefix(arg, "--cookie="):
				candidates = append(candidates, strings.TrimPrefix(arg, "--cookie="))
			case strings.HasPrefix(arg, "-b") && len(arg) > 2:
				candidates = append(candidates, arg[2:])
			case arg == "-H" || arg == "--header":
				if i+1 < len(args) {
					if v, ok := stripCookieHeaderPrefix(args[i+1]); ok {
						candidates = append(candidates, v)
					}
					i++
				}
			case strings.HasPrefix(arg, "--header="):
				if v, ok := stripCookieHeaderPrefix(strings.TrimPrefix(arg, "--header=")); ok {
					candidates = append(candidates, v)
				}
			case strings.HasPrefix(arg, "-H") && len(arg) > 2:
				if v, ok := stripCookieHeaderPrefix(arg[2:]); ok {
					candidates = append(candidates, v)
				}
			}
		}

		best := ""
		bestScore := -1
		for _, cand := range candidates {
			cleaned := cleanCookiePairs(cand)
			if cleaned == "" {
				continue
			}
			score := score115Cookie(cleaned)
			if score > bestScore {
				best = cleaned
				bestScore = score
			}
		}
		return best
	}

	// Unwrap matching surrounding quotes before checking for a "Cookie:" prefix.
	s = stripOuterQuotes(s)
	if v, ok := stripCookieHeaderPrefix(s); ok {
		s = v
	}
	return cleanCookiePairs(s)
}

func looksLikeCurlInput(s string) bool {
	lower := strings.ToLower(strings.TrimSpace(s))
	if lower == "curl" || lower == "curl.exe" {
		return true
	}
	for _, prefix := range []string{"curl ", "curl\t", "curl\n", "curl\r", "curl.exe ", "curl.exe\t", "-b ", "--cookie ", "--cookie=", "-H ", "--header ", "--header="} {
		if strings.HasPrefix(s, prefix) || (strings.HasPrefix(strings.ToLower(prefix), "curl") && strings.HasPrefix(lower, prefix)) {
			return true
		}
	}
	return false
}

func stripOuterQuotes(s string) string {
	for {
		s = strings.TrimSpace(s)
		if len(s) >= 2 && ((s[0] == '\'' && s[len(s)-1] == '\'') || (s[0] == '"' && s[len(s)-1] == '"')) {
			s = s[1 : len(s)-1]
			continue
		}
		break
	}
	return s
}

func stripCookieHeaderPrefix(s string) (string, bool) {
	trimmed := strings.TrimSpace(s)
	if len(trimmed) >= len("cookie:") && strings.EqualFold(trimmed[:len("cookie:")], "cookie:") {
		return strings.TrimSpace(trimmed[len("cookie:"):]), true
	}
	return "", false
}

func stripControlChars(s string) string {
	return strings.Map(func(r rune) rune {
		if r < 0x20 || r == 0x7f {
			return -1
		}
		return r
	}, s)
}

func cleanCookiePairs(s string) string {
	s = stripOuterQuotes(stripControlChars(s))
	if s == "" {
		return ""
	}
	if v, ok := stripCookieHeaderPrefix(s); ok {
		s = stripOuterQuotes(v)
	}

	parts := strings.Split(s, ";")
	type kv struct {
		key string
		val string
	}
	ordered := make([]kv, 0, len(parts))
	idxByKey := make(map[string]int, len(parts))

	for _, part := range parts {
		part = strings.TrimSpace(part)
		if part == "" {
			continue
		}
		eq := strings.IndexByte(part, '=')
		if eq <= 0 {
			continue
		}
		k := strings.TrimSpace(part[:eq])
		v := strings.TrimSpace(part[eq+1:])
		if k == "" || strings.ContainsAny(k, " \t") {
			continue
		}
		if idx, exists := idxByKey[k]; exists {
			ordered[idx].val = v
		} else {
			idxByKey[k] = len(ordered)
			ordered = append(ordered, kv{key: k, val: v})
		}
	}

	if len(ordered) == 0 {
		return ""
	}
	var b strings.Builder
	for i, item := range ordered {
		if i > 0 {
			b.WriteString("; ")
		}
		b.WriteString(item.key)
		b.WriteByte('=')
		b.WriteString(item.val)
	}
	return b.String()
}

func score115Cookie(cleaned string) int {
	score := 0
	for _, part := range strings.Split(cleaned, ";") {
		eq := strings.IndexByte(part, '=')
		if eq <= 0 {
			continue
		}
		switch strings.ToUpper(strings.TrimSpace(part[:eq])) {
		case "UID", "CID", "SEID":
			score++
		}
	}
	return score
}

func splitShellArgs(s string) []string {
	var args []string
	var cur strings.Builder
	inToken := false
	i := 0
	for i < len(s) {
		c := s[i]
		if c == '\\' && i+1 < len(s) {
			next := s[i+1]
			if next == '\n' {
				i += 2
				continue
			}
			if next == '\r' && i+2 < len(s) && s[i+2] == '\n' {
				i += 3
				continue
			}
			cur.WriteByte(next)
			inToken = true
			i += 2
			continue
		}
		if c == ' ' || c == '\t' || c == '\r' || c == '\n' {
			if inToken {
				args = append(args, cur.String())
				cur.Reset()
				inToken = false
			}
			i++
			continue
		}
		if c == '$' && i+1 < len(s) && s[i+1] == '\'' {
			inToken = true
			i += 2
			for i < len(s) && s[i] != '\'' {
				if s[i] == '\\' && i+1 < len(s) {
					switch s[i+1] {
					case 'n':
						cur.WriteByte('\n')
					case 'r':
						cur.WriteByte('\r')
					case 't':
						cur.WriteByte('\t')
					case '\\', '\'', '"':
						cur.WriteByte(s[i+1])
					default:
						cur.WriteByte(s[i])
						cur.WriteByte(s[i+1])
					}
					i += 2
					continue
				}
				cur.WriteByte(s[i])
				i++
			}
			if i < len(s) {
				i++
			}
			continue
		}
		if c == '\'' {
			inToken = true
			i++
			for i < len(s) && s[i] != '\'' {
				cur.WriteByte(s[i])
				i++
			}
			if i < len(s) {
				i++
			}
			continue
		}
		if c == '"' {
			inToken = true
			i++
			for i < len(s) && s[i] != '"' {
				if s[i] == '\\' && i+1 < len(s) && (s[i+1] == '"' || s[i+1] == '\\' || s[i+1] == '$' || s[i+1] == '`') {
					cur.WriteByte(s[i+1])
					i += 2
					continue
				}
				cur.WriteByte(s[i])
				i++
			}
			if i < len(s) {
				i++
			}
			continue
		}
		cur.WriteByte(c)
		inToken = true
		i++
	}
	if inToken {
		args = append(args, cur.String())
	}
	return args
}
