package player

import (
	"bufio"
	"encoding/json"
	"net"
	"path/filepath"
	"reflect"
	"sync"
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
		"--mpv-cache=yes",
		"--mpv-demuxer-max-bytes=150MiB",
		"--mpv-demuxer-readahead-secs=60",
		"--mpv-input-ipc-server=" + playerSocketPath("iina"),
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
		URL:       "http://127.0.0.1:18755/media/stream?id=1&sig=abc",
		Referer:   "https://www.dmm.co.jp/",
		UserAgent: "ShouldBeSkipped/1.0",
	}, resolver)
	if err != nil {
		t.Fatalf("unexpected error: %v", err)
	}
	if bin != "/opt/homebrew/bin/iina-cli" || used != "iina-cli" {
		t.Fatalf("got bin=%q used=%q", bin, used)
	}
	wantArgs := []string{
		"--no-stdin",
		"--mpv-cache=yes",
		"--mpv-demuxer-max-bytes=150MiB",
		"--mpv-demuxer-readahead-secs=60",
		"--mpv-input-ipc-server=" + playerSocketPath("iina"),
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
		"--cache=yes",
		"--demuxer-max-bytes=150MiB",
		"--demuxer-readahead-secs=60",
		"--input-ipc-server=" + playerSocketPath("mpv"),
		"--http-header-fields=Referer: https://www.dmm.co.jp/",
		"--user-agent=MPVTest/1.0",
		"--force-media-title=Demo",
		"https://example.com/v.mp4",
	}
	if !reflect.DeepEqual(args, wantArgs) {
		t.Fatalf("args mismatch:\n got: %#v\nwant: %#v", args, wantArgs)
	}
}

func TestBuildCommandOnTopAndReuseWindow(t *testing.T) {
	iinaResolver := func(name string) (string, bool) {
		if name == macOSIINACLI {
			return macOSIINACLI, true
		}
		return "", false
	}
	_, args, used, err := BuildCommand(OpenReq{
		URL:       "http://127.0.0.1:18755/media/stream?id=2&sig=xyz",
		Player:    "iina",
		Referer:   "https://www.dmm.co.jp/",
		UserAgent: "IgnoredLocalUA/1.0",
		Title:     "DASS-254",
		OnTop:     true,
	}, iinaResolver)
	if err != nil {
		t.Fatalf("iina OnTop error: %v", err)
	}
	if used != "iina-cli" {
		t.Fatalf("used got %q want iina-cli", used)
	}
	wantIINA := []string{
		"--no-stdin",
		"--mpv-cache=yes",
		"--mpv-demuxer-max-bytes=150MiB",
		"--mpv-demuxer-readahead-secs=60",
		"--mpv-input-ipc-server=" + playerSocketPath("iina"),
		"--mpv-ontop=yes",
		"--mpv-force-media-title=DASS-254",
		"http://127.0.0.1:18755/media/stream?id=2&sig=xyz",
	}
	if !reflect.DeepEqual(args, wantIINA) {
		t.Fatalf("iina args mismatch:\n got: %#v\nwant: %#v", args, wantIINA)
	}
	for _, a := range args {
		if a == "--separate-windows" {
			t.Fatalf("must not pass --separate-windows")
		}
	}

	mpvResolver := func(name string) (string, bool) {
		if name == "mpv" {
			return "/opt/homebrew/bin/mpv", true
		}
		return "", false
	}
	_, mpvArgs, mpvUsed, err := BuildCommand(OpenReq{
		URL:    "https://example.com/v.mp4",
		Player: "mpv",
		OnTop:  true,
	}, mpvResolver)
	if err != nil {
		t.Fatalf("mpv OnTop error: %v", err)
	}
	if mpvUsed != "mpv" {
		t.Fatalf("used got %q want mpv", mpvUsed)
	}
	wantMPV := []string{
		"--cache=yes",
		"--demuxer-max-bytes=150MiB",
		"--demuxer-readahead-secs=60",
		"--input-ipc-server=" + playerSocketPath("mpv"),
		"--ontop",
		"https://example.com/v.mp4",
	}
	if !reflect.DeepEqual(mpvArgs, wantMPV) {
		t.Fatalf("mpv args mismatch:\n got: %#v\nwant: %#v", mpvArgs, wantMPV)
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

func TestTryReuseViaIPC(t *testing.T) {
	sock := filepath.Join(t.TempDir(), "mpv.sock")
	if tryReuseViaIPC(sock, OpenReq{URL: "http://127.0.0.1:18755/media/stream?id=1"}) {
		t.Fatalf("expected false when socket does not exist")
	}

	ln, err := net.Listen("unix", sock)
	if err != nil {
		t.Fatalf("listen unix: %v", err)
	}
	defer ln.Close()

	var mu sync.Mutex
	var cmds [][]any
	done := make(chan struct{})
	go func() {
		defer close(done)
		conn, err := ln.Accept()
		if err != nil {
			return
		}
		defer conn.Close()
		// Emit an async mpv event first to ensure client skips events without "error".
		_, _ = conn.Write([]byte("{\"event\":\"playback-restart\"}\n"))
		sc := bufio.NewScanner(conn)
		for sc.Scan() {
			var req ipcCommand
			if err := json.Unmarshal(sc.Bytes(), &req); err != nil {
				continue
			}
			mu.Lock()
			cmds = append(cmds, req.Command)
			mu.Unlock()
			_, _ = conn.Write([]byte("{\"data\":null,\"error\":\"success\"}\n"))
		}
	}()

	ok := tryReuseViaIPC(sock, OpenReq{
		URL:   "http://127.0.0.1:18755/media/stream?id=abc",
		Title: "SSIS-888",
		OnTop: true,
	})
	if !ok {
		t.Fatalf("expected tryReuseViaIPC to succeed")
	}
	<-done

	mu.Lock()
	defer mu.Unlock()
	if len(cmds) != 4 {
		t.Fatalf("expected 4 IPC commands, got %d: %#v", len(cmds), cmds)
	}
	if cmds[2][0] != "loadfile" || cmds[2][1] != "http://127.0.0.1:18755/media/stream?id=abc" || cmds[2][2] != "replace" {
		t.Fatalf("unexpected loadfile command: %#v", cmds[2])
	}
}
