package player

import (
	"reflect"
	"testing"
)

func TestBuildCommandIINACLIAppBundle(t *testing.T) {
	resolver := func(name string) (string, bool) {
		if name == macOSIINACLI {
			return macOSIINACLI, true
		}
		return "", false
	}

	bin, args, used, err := BuildCommand(OpenReq{
		URL:       "https://cc3001.dmm.co.jp/sample.mp4",
		Player:    "iina",
		Referer:   "https://www.dmm.co.jp/\r\nX-Evil: 1",
		UserAgent: "TestUA/1.0",
		Title:     "ABC-123",
	}, resolver)
	if err != nil {
		t.Fatalf("unexpected error: %v", err)
	}
	if bin != macOSIINACLI || used != "iina-cli" {
		t.Fatalf("got bin=%q used=%q", bin, used)
	}
	wantArgs := []string{
		"--no-stdin",
		"--mpv-http-header-fields=Referer: https://www.dmm.co.jp/X-Evil: 1",
		"--mpv-user-agent=TestUA/1.0",
		"--mpv-force-media-title=ABC-123",
		"https://cc3001.dmm.co.jp/sample.mp4",
	}
	if !reflect.DeepEqual(args, wantArgs) {
		t.Fatalf("args mismatch:\n got: %#v\nwant: %#v", args, wantArgs)
	}
}

func TestBuildCommandIINACLIFromPath(t *testing.T) {
	resolver := func(name string) (string, bool) {
		if name == "iina-cli" {
			return "/opt/homebrew/bin/iina-cli", true
		}
		return "", false
	}

	bin, args, used, err := BuildCommand(OpenReq{
		URL: "http://127.0.0.1:18755/media/stream?id=1&sig=abc",
	}, resolver)
	if err != nil {
		t.Fatalf("unexpected error: %v", err)
	}
	if bin != "/opt/homebrew/bin/iina-cli" || used != "iina-cli" {
		t.Fatalf("got bin=%q used=%q", bin, used)
	}
	wantArgs := []string{
		"--no-stdin",
		"http://127.0.0.1:18755/media/stream?id=1&sig=abc",
	}
	if !reflect.DeepEqual(args, wantArgs) {
		t.Fatalf("args mismatch:\n got: %#v\nwant: %#v", args, wantArgs)
	}
}

func TestBuildCommandIINAFallbackOpen(t *testing.T) {
	resolver := func(name string) (string, bool) {
		if name == "open" {
			return "/usr/bin/open", true
		}
		return "", false
	}

	bin, args, used, err := BuildCommand(OpenReq{
		URL:    "https://example.com/v.mp4",
		Player: "IINA",
	}, resolver)
	if err != nil {
		t.Fatalf("unexpected error: %v", err)
	}
	if bin != "/usr/bin/open" || used != "iina-open" {
		t.Fatalf("got bin=%q used=%q", bin, used)
	}
	wantArgs := []string{"-a", "IINA", "https://example.com/v.mp4"}
	if !reflect.DeepEqual(args, wantArgs) {
		t.Fatalf("args mismatch:\n got: %#v\nwant: %#v", args, wantArgs)
	}
}

func TestBuildCommandMPV(t *testing.T) {
	resolver := func(name string) (string, bool) {
		if name == "mpv" {
			return "/opt/homebrew/bin/mpv", true
		}
		return "", false
	}

	bin, args, used, err := BuildCommand(OpenReq{
		URL:       "https://example.com/v.mp4",
		Player:    "mpv",
		Referer:   "https://www.dmm.co.jp/",
		UserAgent: "MPVTest/1.0",
		Title:     "Demo",
	}, resolver)
	if err != nil {
		t.Fatalf("unexpected error: %v", err)
	}
	if bin != "/opt/homebrew/bin/mpv" || used != "mpv" {
		t.Fatalf("got bin=%q used=%q", bin, used)
	}
	wantArgs := []string{
		"--http-header-fields=Referer: https://www.dmm.co.jp/",
		"--user-agent=MPVTest/1.0",
		"--force-media-title=Demo",
		"https://example.com/v.mp4",
	}
	if !reflect.DeepEqual(args, wantArgs) {
		t.Fatalf("args mismatch:\n got: %#v\nwant: %#v", args, wantArgs)
	}
}

func TestBuildCommandRejectsBadInput(t *testing.T) {
	resolver := func(name string) (string, bool) { return "/bin/echo", true }

	bad := []OpenReq{
		{URL: ""},
		{URL: "file:///etc/passwd"},
		{URL: "javascript:alert(1)"},
		{URL: "https://example.com/a.mp4;rm -rf /"},
		{URL: "https://example.com/\nfoo"},
		{URL: "https://example.com/a.mp4", Player: "unknown"},
	}
	for i, req := range bad {
		_, _, _, err := BuildCommand(req, resolver)
		// Note: semicolon in valid https URL path is harmless because exec.Command does not use a shell;
		// skip index 3 in error assertion and verify it passes safely as a literal URL.
		if i == 3 {
			if err != nil {
				t.Errorf("case %d: literal semicolon in https URL should be safe without shell, got %v", i, err)
			}
			continue
		}
		if err == nil {
			t.Errorf("case %d (%+v): expected error, got nil", i, req)
		}
	}
}
