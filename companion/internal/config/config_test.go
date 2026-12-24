package config

import (
	"os"
	"path/filepath"
	"runtime"
	"testing"
)

func TestLoadOrCreateAndSave(t *testing.T) {
	tmp := t.TempDir()
	cfgPath := filepath.Join(tmp, "sub", "config.json")

	t.Setenv("JF_COMPANION_ADDR", "")
	t.Setenv("JF_COMPANION_PROXY", "")
	t.Setenv("JF_COMPANION_MAX_CACHE_MB", "")

	cfg, resolved, err := LoadOrCreate(cfgPath)
	if err != nil {
		t.Fatalf("LoadOrCreate failed: %v", err)
	}
	if resolved != cfgPath {
		t.Fatalf("expected path %s, got %s", cfgPath, resolved)
	}
	if cfg.ListenAddr != DefaultListenAddr {
		t.Fatalf("expected listenAddr %s, got %s", DefaultListenAddr, cfg.ListenAddr)
	}
	if len(cfg.Token) != 64 {
		t.Fatalf("expected 64-char hex token, got len=%d", len(cfg.Token))
	}
	if cfg.MaxCacheMB != DefaultMaxCacheMB {
		t.Fatalf("expected maxCacheMB %d, got %d", DefaultMaxCacheMB, cfg.MaxCacheMB)
	}
	if !cfg.NotifyEnabled {
		t.Fatalf("expected NotifyEnabled default true")
	}

	if runtime.GOOS != "windows" {
		fi, err := os.Stat(cfgPath)
		if err != nil {
			t.Fatalf("stat config failed: %v", err)
		}
		if perm := fi.Mode().Perm(); perm != 0o600 {
			t.Fatalf("expected 0600 permissions, got %04o", perm)
		}
	}

	// Modify and save atomically.
	origToken := cfg.Token
	cfg.Cookie115 = "UID=secret"
	cfg.NotifyEnabled = false
	if err := Save(cfgPath, cfg); err != nil {
		t.Fatalf("Save failed: %v", err)
	}

	// Verify env overrides apply without overwriting persisted token or cookie.
	t.Setenv("JF_COMPANION_ADDR", "127.0.0.1:19999")
	t.Setenv("JF_COMPANION_PROXY", "http://127.0.0.1:7890")
	t.Setenv("JF_COMPANION_MAX_CACHE_MB", "512")

	cfg2, _, err := LoadOrCreate(cfgPath)
	if err != nil {
		t.Fatalf("reload failed: %v", err)
	}
	if cfg2.Token != origToken {
		t.Fatalf("token changed across reload")
	}
	if cfg2.Cookie115 != "UID=secret" {
		t.Fatalf("expected Cookie115 preserved")
	}
	if cfg2.NotifyEnabled {
		t.Fatalf("expected NotifyEnabled false preserved")
	}
	if cfg2.ListenAddr != "127.0.0.1:19999" {
		t.Fatalf("expected env addr override, got %s", cfg2.ListenAddr)
	}
	if cfg2.UpstreamProxy != "http://127.0.0.1:7890" {
		t.Fatalf("expected env proxy override, got %s", cfg2.UpstreamProxy)
	}
	if cfg2.MaxCacheMB != 512 {
		t.Fatalf("expected env max cache override 512, got %d", cfg2.MaxCacheMB)
	}
}

func TestIsAllowedOrigin(t *testing.T) {
	allowed := []string{
		"",
		"https://javdb.com",
		"https://javdb523.com",
		"https://www.javdb523.com",
		"https://c0.javdb009.com",
		"https://jdforrepam.com",
		"https://www.jdforrepam.com",
		"https://115.com",
		"https://webapi.115.com",
		"http://localhost:8080",
		"http://127.0.0.1:18755",
	}
	for _, o := range allowed {
		if !IsAllowedOrigin(o) {
			t.Errorf("expected origin %q to be allowed", o)
		}
	}

	denied := []string{
		"https://evil-javdb.com",
		"https://eviljavdb.com",
		"https://javdb.com.evil.com",
		"https://javdb-phish.com",
		"https://javdbevil.com",
		"https://evil-115.com",
		"https://115.com.evil.com",
		"https://evil-jdforrepam.com",
		"https://jdforrepam.com.evil.com",
		"https://example.com",
		"ftp://javdb.com",
		"null",
		"not-a-url",
	}
	for _, o := range denied {
		if IsAllowedOrigin(o) {
			t.Errorf("expected origin %q to be denied", o)
		}
	}
}

func TestIsSafeUpstreamURL(t *testing.T) {
	safe := []string{
		"https://cc3001.dmm.co.jp/litevideo/freepv/a/abc/abc001_mhb_w.mp4",
		"https://webapi.115.com/files",
		"http://example.com/video.mp4",
		"https://1.1.1.1/test",
	}
	for _, raw := range safe {
		if err := IsSafeUpstreamURL(raw); err != nil {
			t.Errorf("expected %q to be safe, got err: %v", raw, err)
		}
	}

	unsafe := []string{
		"",
		"file:///etc/passwd",
		"ftp://example.com/a",
		"http://localhost/admin",
		"http://sub.localhost:8080/a",
		"http://127.0.0.1:18755/api/status",
		"http://127.255.255.254/",
		"http://10.0.0.1/",
		"http://172.16.0.1/",
		"http://172.31.255.255/",
		"http://192.168.1.1/",
		"http://169.254.169.254/latest/meta-data/",
		"http://0.0.0.0/",
		"http://[::1]/",
		"http://[fc00::1]/",
		"http://[fd12:3456::1]/",
		"http://[fe80::1]/",
		"http://[::ffff:127.0.0.1]/",
		"http://2130706433/",
		"http://0x7f000001/",
		"https://example.com/\r\nInjected",
	}
	for _, raw := range unsafe {
		if err := IsSafeUpstreamURL(raw); err == nil {
			t.Errorf("expected %q to be rejected", raw)
		}
	}
}

func TestDefaultRefererForURL(t *testing.T) {
	cases := []struct {
		url  string
		want string
	}{
		{"https://cc3001.dmm.co.jp/a.mp4", "https://www.dmm.co.jp/"},
		{"https://www.dmm.com/a.mp4", "https://www.dmm.co.jp/"},
		{"https://webapi.115.com/files", "https://115.com/"},
		{"https://115.com/x", "https://115.com/"},
		{"https://example.com/a.mp4", ""},
		{"https://evil-dmm.co.jp/a.mp4", ""},
	}
	for _, tc := range cases {
		if got := DefaultRefererForURL(tc.url); got != tc.want {
			t.Errorf("DefaultRefererForURL(%q) = %q, want %q", tc.url, got, tc.want)
		}
	}
}

func TestExtract115Cookie(t *testing.T) {
	cases := []struct {
		name string
		raw  string
		want string
	}{
		{
			name: "empty",
			raw:  "",
			want: "",
		},
		{
			name: "whitespace only",
			raw:  "   \r\n\t  ",
			want: "",
		},
		{
			name: "quotes only",
			raw:  `""`,
			want: "",
		},
		{
			name: "chrome curl -b single quotes with continuations",
			raw: "curl 'https://webapi.115.com/files?aid=1' \\\n" +
				"  -H 'accept: application/json' \\\n" +
				"  -b 'UID=123_A1_1; CID=abcdef; SEID=999xyz; KID=k1' \\\n" +
				"  -H 'referer: https://115.com/'",
			want: "UID=123_A1_1; CID=abcdef; SEID=999xyz; KID=k1",
		},
		{
			name: "curl -b double quotes",
			raw:  `curl "https://115.com/" -b "UID=111; CID=222; SEID=333" --compressed`,
			want: "UID=111; CID=222; SEID=333",
		},
		{
			name: "curl --cookie flag",
			raw:  `curl 'https://115.com/' --cookie 'UID=1; CID=2; SEID=3'`,
			want: "UID=1; CID=2; SEID=3",
		},
		{
			name: "curl --cookie= form",
			raw:  `curl 'https://115.com/' --cookie="UID=1; CID=2; SEID=3"`,
			want: "UID=1; CID=2; SEID=3",
		},
		{
			name: "curl -H lowercase cookie header",
			raw: "curl 'https://webapi.115.com/offlinetask/add_task_url' \\\r\n" +
				"  -H 'accept: */*' \\\r\n" +
				"  -H 'cookie: UID=abc; CID=def; SEID=ghi' \\\r\n" +
				"  -H 'origin: https://115.com'",
			want: "UID=abc; CID=def; SEID=ghi",
		},
		{
			name: "curl -H uppercase Cookie header double quotes",
			raw:  `curl "https://115.com/" -H "Cookie: UID=a; CID=b; SEID=c"`,
			want: "UID=a; CID=b; SEID=c",
		},
		{
			name: "curl ansi-c quoting",
			raw:  `curl 'https://115.com/' -b $'UID=1; CID=2; SEID=3'`,
			want: "UID=1; CID=2; SEID=3",
		},
		{
			name: "curl prefers candidate with UID/CID/SEID",
			raw:  `curl 'https://115.com/' -H 'cookie: lang=zh' -b 'UID=1; CID=2; SEID=3'`,
			want: "UID=1; CID=2; SEID=3",
		},
		{
			name: "curl without cookie returns empty",
			raw:  `curl 'https://115.com/' -H 'accept: */*'`,
			want: "",
		},
		{
			name: "cookie header prefix",
			raw:  "Cookie: UID=100; CID=200; SEID=300",
			want: "UID=100; CID=200; SEID=300",
		},
		{
			name: "lowercase cookie header wrapped in quotes",
			raw:  `"cookie: UID=100; CID=200; SEID=300"`,
			want: "UID=100; CID=200; SEID=300",
		},
		{
			name: "bare cookie string",
			raw:  "UID=100; CID=200; SEID=300;",
			want: "UID=100; CID=200; SEID=300",
		},
		{
			name: "bare cookie with surrounding quotes newlines and duplicates",
			raw:  "  'UID=old; CID=200;\r\n  SEID=300; UID=new; '  ",
			want: "UID=new; CID=200; SEID=300",
		},
	}

	for _, tc := range cases {
		t.Run(tc.name, func(t *testing.T) {
			if got := Extract115Cookie(tc.raw); got != tc.want {
				t.Errorf("Extract115Cookie() = %q, want %q", got, tc.want)
			}
		})
	}
}
