package main

import (
	"context"
	"crypto/subtle"
	"encoding/json"
	"errors"
	"flag"
	"fmt"
	"io"
	"log"
	"net"
	"net/http"
	"net/url"
	"os"
	"os/signal"
	"strconv"
	"strings"
	"sync"
	"syscall"
	"time"

	"javdb-companion/internal/config"
	"javdb-companion/internal/logbuf"
	"javdb-companion/internal/media"
	"javdb-companion/internal/pan115"
	"javdb-companion/internal/player"
	"javdb-companion/internal/proxy"
	"javdb-companion/internal/webui"
)

const (
	appVersion     = "2.0.0"
	maxAPIJSONSize = 2 << 20 // 2MB
)

func main() {
	var (
		printToken = flag.Bool("print-token", false, "Print the current API token and exit")
		configPath = flag.String("config", "", "Custom path to config.json")
		addrFlag   = flag.String("addr", "", "Override listen address (e.g. 127.0.0.1:18755)")
	)
	flag.Parse()

	cfg, resolvedCfgPath, err := config.LoadOrCreate(*configPath)
	if err != nil {
		log.Fatalf("load config failed: %v", err)
	}
	if strings.TrimSpace(*addrFlag) != "" {
		cfg.ListenAddr = strings.TrimSpace(*addrFlag)
	}

	if *printToken {
		fmt.Println(cfg.Token)
		return
	}

	logRing := logbuf.New(200)
	log.SetOutput(io.MultiWriter(os.Stderr, logRing))

	var cfgMu sync.Mutex
	saveCookie := func(cookie string) {
		cfgMu.Lock()
		cfg.Cookie115 = cookie
		snapshot := *cfg
		cfgMu.Unlock()

		if err := config.Save(resolvedCfgPath, &snapshot); err != nil {
			log.Printf("persist updated 115 cookie failed: %v", err)
			return
		}
		if strings.TrimSpace(cookie) == "" {
			log.Printf("115 cookie cleared and saved")
		} else {
			log.Printf("115 cookie updated and saved")
		}
	}

	// Shared HTTP clients: long timeout for media streaming/115 uploads, moderate timeout for proxy fetches.
	mediaClient := config.NewHTTPClient(cfg.UpstreamProxy, 0)
	apiClient := config.NewHTTPClient(cfg.UpstreamProxy, 30*time.Second)

	maxCacheBytes := cfg.MaxCacheMB * 1024 * 1024
	engine, err := media.NewEngine(cfg.CacheDir, maxCacheBytes, cfg.Token, mediaClient)
	if err != nil {
		log.Fatalf("init media engine failed: %v", err)
	}

	mgr, err := pan115.NewManager(cfg.DataDir, apiClient, cfg.Cookie115, cfg.NotifyEnabled, saveCookie)
	if err != nil {
		engine.Close()
		log.Fatalf("init pan115 manager failed: %v", err)
	}
	mgr.SetIndexSyncInterval(time.Duration(cfg.IndexSyncIntervalMin) * time.Minute)
	mgr.Start()
	pluginBridge := player.NewBridge()
	defer pluginBridge.Close()

	startedAt := time.Now()
	mux := http.NewServeMux()

	requireAuth := func(next http.HandlerFunc) http.HandlerFunc {
		return func(w http.ResponseWriter, r *http.Request) {
			provided := strings.TrimSpace(r.Header.Get("X-JF-Token"))
			if len(provided) == 0 || subtle.ConstantTimeCompare([]byte(provided), []byte(cfg.Token)) != 1 {
				writeJSON(w, http.StatusUnauthorized, map[string]any{
					"ok":    false,
					"error": "unauthorized: invalid or missing X-JF-Token",
				})
				return
			}
			next(w, r)
		}
	}

	mux.HandleFunc("GET /{$}", func(w http.ResponseWriter, r *http.Request) {
		http.Redirect(w, r, "/ui", http.StatusFound)
	})
	mux.HandleFunc("GET /ui", webui.Handler)
	mux.HandleFunc("GET /ui/", webui.Handler)

	mux.HandleFunc("GET /api/health", func(w http.ResponseWriter, r *http.Request) {
		writeJSON(w, http.StatusOK, map[string]any{
			"ok":                true,
			"version":           appVersion,
			"uptimeSec":         int64(time.Since(startedAt).Seconds()),
			"authRequired":      true,
			"iinaPluginWindows": pluginBridge.ActiveCount(),
		})
	})

	mux.HandleFunc("GET /api/status", requireAuth(func(w http.ResponseWriter, r *http.Request) {
		writeJSON(w, http.StatusOK, map[string]any{
			"ok":          true,
			"version":     appVersion,
			"listenAddr":  cfg.ListenAddr,
			"media":       engine.Stats(),
			"pan115":      mgr.Stats(),
			"pan115Index": mgr.IndexStats(),
		})
	}))

	mux.HandleFunc("POST /api/media/register", requireAuth(func(w http.ResponseWriter, r *http.Request) {
		raw, err := readLimitedBody(r, maxAPIJSONSize)
		if err != nil {
			writeJSON(w, http.StatusBadRequest, map[string]any{"ok": false, "error": err.Error()})
			return
		}
		var urlPeek struct {
			URL string `json:"url"`
		}
		if err := json.Unmarshal(raw, &urlPeek); err != nil {
			writeJSON(w, http.StatusBadRequest, map[string]any{"ok": false, "error": "invalid json body"})
			return
		}
		if err := config.IsSafeUpstreamURL(urlPeek.URL); err != nil {
			writeJSON(w, http.StatusBadRequest, map[string]any{"ok": false, "error": err.Error()})
			return
		}

		var req media.RegisterReq
		req.Async = true
		if err := json.Unmarshal(raw, &req); err != nil {
			writeJSON(w, http.StatusBadRequest, map[string]any{"ok": false, "error": "invalid media register payload"})
			return
		}
		resp, err := engine.Register(req)
		if err != nil {
			writeJSON(w, http.StatusBadRequest, map[string]any{"ok": false, "error": err.Error()})
			return
		}

		out := map[string]any{}
		if b, err := json.Marshal(resp); err == nil {
			_ = json.Unmarshal(b, &out)
		}
		out["ok"] = true
		cfgMu.Lock()
		pubBase := cfg.PublicBaseURL
		listenAddr := cfg.ListenAddr
		cfgMu.Unlock()
		out["streamUrl"] = buildStreamURL(r, listenAddr, pubBase, resp.StreamPath)
		out["playerUrl"] = buildStreamURL(r, listenAddr, pubBase, buildPlayerPath(resp.StreamPath, req.Code))
		writeJSON(w, http.StatusOK, out)
	}))

	// Signed URL auth is enforced inside engine.ServeStream (does not require X-JF-Token).
	mux.HandleFunc("/media/stream", func(w http.ResponseWriter, r *http.Request) {
		engine.ServeStream(w, r)
	})

	// Signed URL auth is enforced inside engine.ServePlayerPage (does not require X-JF-Token).
	mux.HandleFunc("GET /player", func(w http.ResponseWriter, r *http.Request) {
		engine.ServePlayerPage(w, r)
	})

	// Signed HLS proxy for 115 cloud videos (works across iOS Safari, Infuse, SenPlayer, VidHub, nPlayer, VLC, MX Player, mpv).
	mux.HandleFunc("GET /media/115/master.m3u8", func(w http.ResponseWriter, r *http.Request) {
		mgr.ServeHLSMaster(w, r, cfg.Token)
	})
	mux.HandleFunc("GET /media/115/seg", func(w http.ResponseWriter, r *http.Request) {
		mgr.ServeHLSSegment(w, r, cfg.Token, mediaClient)
	})

	mux.HandleFunc("GET /api/media/entries", requireAuth(func(w http.ResponseWriter, r *http.Request) {
		entries := engine.ListEntries()
		out := make([]map[string]any, 0, len(entries))
		for _, e := range entries {
			out = append(out, map[string]any{
				"id":           e.ID,
				"code":         e.Code,
				"host":         e.Host,
				"totalSize":    e.TotalSize,
				"cachedBytes":  e.CachedBytes,
				"cachedChunks": e.CachedChunks,
				"totalChunks":  e.TotalChunks,
				"lastAccess":   e.LastAccess,
				"streamPath":   e.StreamPath,
				"playerPath":   buildPlayerPath(e.StreamPath, e.Code),
			})
		}
		writeJSON(w, http.StatusOK, map[string]any{
			"ok":      true,
			"stats":   engine.Stats(),
			"entries": out,
		})
	}))

	mux.HandleFunc("POST /api/media/delete", requireAuth(func(w http.ResponseWriter, r *http.Request) {
		raw, err := readLimitedBody(r, maxAPIJSONSize)
		if err != nil {
			writeJSON(w, http.StatusBadRequest, map[string]any{"ok": false, "error": err.Error()})
			return
		}
		var body struct {
			ID string `json:"id"`
		}
		if err := json.Unmarshal(raw, &body); err != nil || strings.TrimSpace(body.ID) == "" {
			writeJSON(w, http.StatusBadRequest, map[string]any{"ok": false, "error": "missing cache entry id"})
			return
		}
		if err := engine.Delete(strings.TrimSpace(body.ID)); err != nil {
			writeJSON(w, http.StatusBadRequest, map[string]any{"ok": false, "error": err.Error()})
			return
		}
		writeJSON(w, http.StatusOK, map[string]any{"ok": true, "media": engine.Stats()})
	}))

	mux.HandleFunc("POST /api/media/purge", requireAuth(func(w http.ResponseWriter, r *http.Request) {
		if err := engine.Purge(); err != nil {
			writeJSON(w, http.StatusInternalServerError, map[string]any{"ok": false, "error": err.Error()})
			return
		}
		writeJSON(w, http.StatusOK, map[string]any{"ok": true, "media": engine.Stats()})
	}))

	mux.HandleFunc("POST /api/proxy/fetch", requireAuth(proxy.HandleFetch(apiClient)))

	mux.HandleFunc("POST /api/115/cookie", requireAuth(func(w http.ResponseWriter, r *http.Request) {
		raw, err := readLimitedBody(r, maxAPIJSONSize)
		if err != nil {
			writeJSON(w, http.StatusBadRequest, map[string]any{"ok": false, "error": err.Error()})
			return
		}
		var body struct {
			Cookie string `json:"cookie"`
		}
		if err := json.Unmarshal(raw, &body); err != nil {
			writeJSON(w, http.StatusBadRequest, map[string]any{"ok": false, "error": "invalid json body"})
			return
		}
		cookie := config.Extract115Cookie(body.Cookie)
		mgr.SetCookie(cookie)
		saveCookie(cookie)
		writeJSON(w, http.StatusOK, map[string]any{
			"ok":         true,
			"configured": cookie != "",
		})
	}))

	mux.HandleFunc("POST /api/115/enqueue", requireAuth(func(w http.ResponseWriter, r *http.Request) {
		raw, err := readLimitedBody(r, maxAPIJSONSize)
		if err != nil {
			writeJSON(w, http.StatusBadRequest, map[string]any{"ok": false, "error": err.Error()})
			return
		}
		var envelope struct {
			Cookie string `json:"cookie"`
		}
		if err := json.Unmarshal(raw, &envelope); err != nil {
			writeJSON(w, http.StatusBadRequest, map[string]any{"ok": false, "error": "invalid json body"})
			return
		}
		if cookie := config.Extract115Cookie(envelope.Cookie); cookie != "" {
			mgr.SetCookie(cookie)
			saveCookie(cookie)
		}
		if !mgr.Stats().HasCookie {
			writeJSON(w, http.StatusPreconditionRequired, map[string]any{
				"ok":    false,
				"error": "no_cookie",
			})
			return
		}

		var req pan115.EnqueueReq
		if err := json.Unmarshal(raw, &req); err != nil {
			writeJSON(w, http.StatusBadRequest, map[string]any{"ok": false, "error": "invalid enqueue payload"})
			return
		}
		job, deduplicated, err := mgr.Enqueue(req)
		if err != nil {
			writeJSON(w, http.StatusBadRequest, map[string]any{"ok": false, "error": err.Error()})
			return
		}
		writeJSON(w, http.StatusOK, map[string]any{
			"ok":           true,
			"job":          job,
			"deduplicated": deduplicated,
		})
	}))

	mux.HandleFunc("GET /api/115/jobs", requireAuth(func(w http.ResponseWriter, r *http.Request) {
		limit := 30
		if raw := strings.TrimSpace(r.URL.Query().Get("limit")); raw != "" {
			if n, err := strconv.Atoi(raw); err == nil && n > 0 {
				if n > 500 {
					n = 500
				}
				limit = n
			}
		}
		writeJSON(w, http.StatusOK, map[string]any{
			"ok":    true,
			"stats": mgr.Stats(),
			"jobs":  mgr.ListJobs(limit),
		})
	}))

	mux.HandleFunc("POST /api/115/retry", requireAuth(func(w http.ResponseWriter, r *http.Request) {
		raw, err := readLimitedBody(r, maxAPIJSONSize)
		if err != nil {
			writeJSON(w, http.StatusBadRequest, map[string]any{"ok": false, "error": err.Error()})
			return
		}
		var body struct {
			ID string `json:"id"`
		}
		if err := json.Unmarshal(raw, &body); err != nil || strings.TrimSpace(body.ID) == "" {
			writeJSON(w, http.StatusBadRequest, map[string]any{"ok": false, "error": "missing job id"})
			return
		}
		job, err := mgr.RetryJob(strings.TrimSpace(body.ID))
		if err != nil {
			writeJSON(w, http.StatusBadRequest, map[string]any{"ok": false, "error": err.Error()})
			return
		}
		writeJSON(w, http.StatusOK, map[string]any{"ok": true, "job": job})
	}))

	mux.HandleFunc("POST /api/115/clear", requireAuth(func(w http.ResponseWriter, r *http.Request) {
		removed := mgr.ClearCompleted()
		writeJSON(w, http.StatusOK, map[string]any{"ok": true, "removed": removed})
	}))

	mux.HandleFunc("GET /api/115/check", requireAuth(func(w http.ResponseWriter, r *http.Request) {
		checkCtx, cancel := context.WithTimeout(r.Context(), 15*time.Second)
		defer cancel()
		res, err := mgr.CheckCookie(checkCtx)
		if err != nil {
			writeJSON(w, http.StatusBadGateway, map[string]any{"ok": false, "error": err.Error()})
			return
		}
		writeJSON(w, http.StatusOK, map[string]any{"ok": true, "check": res})
	}))

	mux.HandleFunc("GET /api/115/find", requireAuth(func(w http.ResponseWriter, r *http.Request) {
		if !mgr.Stats().HasCookie {
			writeJSON(w, http.StatusPreconditionRequired, map[string]any{"ok": false, "error": "no_cookie"})
			return
		}
		code := strings.TrimSpace(r.URL.Query().Get("code"))
		if code == "" {
			writeJSON(w, http.StatusBadRequest, map[string]any{"ok": false, "error": "missing code"})
			return
		}
		force := r.URL.Query().Get("force") == "1" || strings.EqualFold(r.URL.Query().Get("force"), "true")
		findCtx, cancel := context.WithTimeout(r.Context(), 20*time.Second)
		defer cancel()
		items, err := mgr.FindVideosByCode(findCtx, code, force)
		if err != nil {
			var apiErr *pan115.APIError
			if errors.As(err, &apiErr) && apiErr.Auth {
				writeJSON(w, http.StatusPreconditionRequired, map[string]any{"ok": false, "error": "no_cookie"})
				return
			}
			writeJSON(w, http.StatusBadGateway, map[string]any{"ok": false, "error": err.Error()})
			return
		}
		writeJSON(w, http.StatusOK, map[string]any{
			"ok":    true,
			"code":  pan115.NormalizeCode(code),
			"items": items,
		})
	}))

	mux.HandleFunc("GET /api/115/stream", requireAuth(func(w http.ResponseWriter, r *http.Request) {
		if !mgr.Stats().HasCookie {
			writeJSON(w, http.StatusPreconditionRequired, map[string]any{"ok": false, "error": "no_cookie"})
			return
		}
		pickcode := strings.TrimSpace(r.URL.Query().Get("pickcode"))
		if pickcode == "" {
			writeJSON(w, http.StatusBadRequest, map[string]any{"ok": false, "error": "missing pickcode"})
			return
		}
		targetPlayer := strings.TrimSpace(r.URL.Query().Get("player"))
		if targetPlayer == "" {
			targetPlayer = "iina"
		}
		streamCtx, cancel := context.WithTimeout(r.Context(), 15*time.Second)
		defer cancel()
		res, err := mgr.ResolveStreamURL(streamCtx, pickcode, targetPlayer)
		if err != nil {
			var apiErr *pan115.APIError
			if errors.As(err, &apiErr) && apiErr.Auth {
				writeJSON(w, http.StatusPreconditionRequired, map[string]any{"ok": false, "error": "no_cookie"})
				return
			}
			writeJSON(w, http.StatusBadGateway, map[string]any{"ok": false, "error": err.Error()})
			return
		}
		cfgMu.Lock()
		pubBase := cfg.PublicBaseURL
		listenAddr := cfg.ListenAddr
		cfgMu.Unlock()
		proxyPath := pan115.SignHLSPath(cfg.Token, pickcode)
		proxyURL := buildStreamURL(r, listenAddr, pubBase, proxyPath)
		writeJSON(w, http.StatusOK, map[string]any{
			"ok":       true,
			"stream":   res,
			"proxyUrl": proxyURL,
		})
	}))

	mux.HandleFunc("GET /api/115/index/list", requireAuth(func(w http.ResponseWriter, r *http.Request) {
		q := r.URL.Query().Get("q")
		sortBy := r.URL.Query().Get("sort")
		offset, _ := strconv.Atoi(r.URL.Query().Get("offset"))
		limit, _ := strconv.Atoi(r.URL.Query().Get("limit"))
		if limit <= 0 {
			limit = 50
		}
		items, total := mgr.ListIndex(q, sortBy, offset, limit)
		writeJSON(w, http.StatusOK, map[string]any{
			"ok":     true,
			"total":  total,
			"offset": offset,
			"limit":  limit,
			"items":  items,
		})
	}))

	mux.HandleFunc("GET /api/115/index/status", requireAuth(func(w http.ResponseWriter, r *http.Request) {
		writeJSON(w, http.StatusOK, map[string]any{
			"ok":    true,
			"index": mgr.IndexStats(),
		})
	}))

	mux.HandleFunc("POST /api/115/index/sync", requireAuth(func(w http.ResponseWriter, r *http.Request) {
		raw, _ := readLimitedBody(r, maxAPIJSONSize)
		var body struct {
			RootCID string `json:"rootCid"`
			Mode    string `json:"mode"`
		}
		if len(raw) > 0 {
			_ = json.Unmarshal(raw, &body)
		}
		st, started, err := mgr.StartIndexSyncMode(body.RootCID, body.Mode)
		if err != nil {
			var apiErr *pan115.APIError
			if errors.As(err, &apiErr) && apiErr.Auth {
				writeJSON(w, http.StatusPreconditionRequired, map[string]any{"ok": false, "error": "no_cookie"})
				return
			}
			writeJSON(w, http.StatusBadRequest, map[string]any{"ok": false, "error": err.Error()})
			return
		}
		writeJSON(w, http.StatusOK, map[string]any{
			"ok":      true,
			"started": started,
			"index":   st,
		})
	}))

	mux.HandleFunc("POST /api/115/index/lookup", requireAuth(func(w http.ResponseWriter, r *http.Request) {
		raw, err := readLimitedBody(r, maxAPIJSONSize)
		if err != nil {
			writeJSON(w, http.StatusBadRequest, map[string]any{"ok": false, "error": err.Error()})
			return
		}
		var body struct {
			Codes []string `json:"codes"`
		}
		if err := json.Unmarshal(raw, &body); err != nil {
			writeJSON(w, http.StatusBadRequest, map[string]any{"ok": false, "error": "invalid json body"})
			return
		}
		hits, ready, total, indexVersion, lastSyncAt := mgr.LookupIndexBatchV2(body.Codes)
		writeJSON(w, http.StatusOK, map[string]any{
			"ok":           true,
			"ready":        ready,
			"totalVideos":  total,
			"indexVersion": indexVersion,
			"lastSyncAt":   lastSyncAt,
			"hits":         hits,
		})
	}))

	mux.HandleFunc("GET /api/config", requireAuth(func(w http.ResponseWriter, r *http.Request) {
		cfgMu.Lock()
		safeCfg := map[string]any{
			"listenAddr":           cfg.ListenAddr,
			"publicBaseUrl":        cfg.PublicBaseURL,
			"dataDir":              cfg.DataDir,
			"cacheDir":             cfg.CacheDir,
			"maxCacheMB":           cfg.MaxCacheMB,
			"upstreamProxy":        cfg.UpstreamProxy,
			"player":               cfg.Player,
			"notifyEnabled":        cfg.NotifyEnabled,
			"indexSyncIntervalMin": cfg.IndexSyncIntervalMin,
			"hasCookie":            strings.TrimSpace(cfg.Cookie115) != "",
		}
		cfgMu.Unlock()
		writeJSON(w, http.StatusOK, map[string]any{"ok": true, "config": safeCfg})
	}))

	mux.HandleFunc("POST /api/config", requireAuth(func(w http.ResponseWriter, r *http.Request) {
		raw, err := readLimitedBody(r, maxAPIJSONSize)
		if err != nil {
			writeJSON(w, http.StatusBadRequest, map[string]any{"ok": false, "error": err.Error()})
			return
		}
		var body struct {
			UpstreamProxy        *string `json:"upstreamProxy"`
			MaxCacheMB           *int64  `json:"maxCacheMB"`
			PublicBaseURL        *string `json:"publicBaseUrl"`
			Player               *string `json:"player"`
			NotifyEnabled        *bool   `json:"notifyEnabled"`
			IndexSyncIntervalMin *int    `json:"indexSyncIntervalMin"`
		}
		if err := json.Unmarshal(raw, &body); err != nil {
			writeJSON(w, http.StatusBadRequest, map[string]any{"ok": false, "error": "invalid json body"})
			return
		}
		var newSyncInterval *time.Duration
		cfgMu.Lock()
		if body.UpstreamProxy != nil {
			cfg.UpstreamProxy = strings.TrimSpace(*body.UpstreamProxy)
		}
		if body.MaxCacheMB != nil && *body.MaxCacheMB >= 128 && *body.MaxCacheMB <= 204800 {
			cfg.MaxCacheMB = *body.MaxCacheMB
		}
		if body.PublicBaseURL != nil {
			cfg.PublicBaseURL = strings.TrimRight(strings.TrimSpace(*body.PublicBaseURL), "/")
		}
		if body.Player != nil {
			p := strings.ToLower(strings.TrimSpace(*body.Player))
			if p == "iina" || p == "mpv" {
				cfg.Player = p
			}
		}
		if body.NotifyEnabled != nil {
			cfg.NotifyEnabled = *body.NotifyEnabled
		}
		if body.IndexSyncIntervalMin != nil && *body.IndexSyncIntervalMin >= 0 && *body.IndexSyncIntervalMin <= 1440 {
			cfg.IndexSyncIntervalMin = *body.IndexSyncIntervalMin
			d := time.Duration(cfg.IndexSyncIntervalMin) * time.Minute
			newSyncInterval = &d
		}
		snapshot := *cfg
		cfgMu.Unlock()

		if err := config.Save(resolvedCfgPath, &snapshot); err != nil {
			writeJSON(w, http.StatusInternalServerError, map[string]any{"ok": false, "error": err.Error()})
			return
		}
		if newSyncInterval != nil {
			mgr.SetIndexSyncInterval(*newSyncInterval)
		}
		writeJSON(w, http.StatusOK, map[string]any{"ok": true})
	}))

	mux.HandleFunc("GET /api/logs", requireAuth(func(w http.ResponseWriter, r *http.Request) {
		limit := 200
		if raw := strings.TrimSpace(r.URL.Query().Get("limit")); raw != "" {
			if n, err := strconv.Atoi(raw); err == nil && n > 0 && n <= 200 {
				limit = n
			}
		}
		writeJSON(w, http.StatusOK, map[string]any{
			"ok":    true,
			"lines": logRing.Lines(limit),
		})
	}))

	mux.HandleFunc("GET /api/player/plugin/poll", requireAuth(pluginBridge.HandlePoll))
	mux.HandleFunc("POST /api/player/plugin/bye", requireAuth(pluginBridge.HandleBye))

	mux.HandleFunc("POST /api/player/open", requireAuth(func(w http.ResponseWriter, r *http.Request) {
		raw, err := readLimitedBody(r, maxAPIJSONSize)
		if err != nil {
			writeJSON(w, http.StatusBadRequest, map[string]any{"ok": false, "error": err.Error()})
			return
		}
		var req player.OpenReq
		if err := json.Unmarshal(raw, &req); err != nil {
			writeJSON(w, http.StatusBadRequest, map[string]any{"ok": false, "error": "invalid json body"})
			return
		}
		if strings.TrimSpace(req.Player) == "" {
			req.Player = cfg.Player
		}
		isIINA := strings.EqualFold(strings.TrimSpace(req.Player), "") || strings.EqualFold(strings.TrimSpace(req.Player), "iina")
		if isIINA {
			if _, _, _, verr := player.BuildCommand(req, nil); verr != nil {
				writeJSON(w, http.StatusBadRequest, map[string]any{"ok": false, "error": verr.Error()})
				return
			}
			if pluginBridge.Dispatch(req) {
				writeJSON(w, http.StatusOK, map[string]any{"ok": true, "player": "iina-plugin"})
				return
			}
			pluginBridge.SetPendingMeta(req)
		}
		used, err := player.Open(req)
		if err != nil {
			writeJSON(w, http.StatusBadRequest, map[string]any{"ok": false, "error": err.Error()})
			return
		}
		writeJSON(w, http.StatusOK, map[string]any{"ok": true, "player": used})
	}))

	handler := withCORS(mux)
	server := &http.Server{
		Addr:              cfg.ListenAddr,
		Handler:           handler,
		ReadHeaderTimeout: 10 * time.Second,
		IdleTimeout:       120 * time.Second,
	}

	ctx, stop := signal.NotifyContext(context.Background(), os.Interrupt, syscall.SIGTERM)
	defer stop()

	go func() {
		log.Printf("javdb-companion v%s listening on http://%s (config: %s, cacheDir: %s, maxCacheMB: %d)",
			appVersion, cfg.ListenAddr, resolvedCfgPath, cfg.CacheDir, cfg.MaxCacheMB)
		if err := server.ListenAndServe(); err != nil && !errors.Is(err, http.ErrServerClosed) {
			log.Fatalf("http server failed: %v", err)
		}
	}()

	<-ctx.Done()
	log.Printf("shutting down javdb-companion...")

	shutdownCtx, cancel := context.WithTimeout(context.Background(), 10*time.Second)
	defer cancel()
	if err := server.Shutdown(shutdownCtx); err != nil {
		log.Printf("http shutdown error: %v", err)
	}
	mgr.Stop()
	engine.Close()
	log.Printf("shutdown complete")
}

func withCORS(next http.Handler) http.Handler {
	return http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		origin := strings.TrimSpace(r.Header.Get("Origin"))
		if origin != "" {
			if !config.IsAllowedOrigin(origin) {
				writeJSON(w, http.StatusForbidden, map[string]any{
					"ok":    false,
					"error": "origin not allowed",
				})
				return
			}
			h := w.Header()
			h.Set("Access-Control-Allow-Origin", origin)
			h.Set("Vary", "Origin")
			h.Set("Access-Control-Allow-Methods", "GET, POST, OPTIONS")
			h.Set("Access-Control-Allow-Headers", "Content-Type, X-JF-Token")
			h.Set("Access-Control-Expose-Headers", "Content-Length, Content-Range, Accept-Ranges")
			h.Set("Access-Control-Allow-Credentials", "false")
			h.Set("Access-Control-Max-Age", "600")
			if strings.EqualFold(r.Header.Get("Access-Control-Request-Private-Network"), "true") {
				h.Set("Access-Control-Allow-Private-Network", "true")
			}
		}

		if r.Method == http.MethodOptions {
			w.WriteHeader(http.StatusNoContent)
			return
		}
		next.ServeHTTP(w, r)
	})
}

func buildPlayerPath(streamPath, code string) string {
	playerPath := streamPath
	if strings.HasPrefix(playerPath, "/media/stream") {
		playerPath = "/player" + strings.TrimPrefix(playerPath, "/media/stream")
	}
	if trimmed := strings.TrimSpace(code); trimmed != "" {
		sep := "?"
		if strings.Contains(playerPath, "?") {
			sep = "&"
		}
		playerPath += sep + "code=" + url.QueryEscape(trimmed)
	}
	return playerPath
}

func buildStreamURL(r *http.Request, listenAddr, publicBaseURL, streamPath string) string {
	if !strings.HasPrefix(streamPath, "/") {
		streamPath = "/" + streamPath
	}
	if base := strings.TrimRight(strings.TrimSpace(publicBaseURL), "/"); base != "" {
		return base + streamPath
	}
	if r != nil && strings.TrimSpace(r.Host) != "" {
		scheme := "http"
		if r.TLS != nil || strings.EqualFold(strings.TrimSpace(r.Header.Get("X-Forwarded-Proto")), "https") {
			scheme = "https"
		}
		return scheme + "://" + strings.TrimSpace(r.Host) + streamPath
	}
	host, port, err := net.SplitHostPort(listenAddr)
	if err == nil {
		if host == "" || host == "0.0.0.0" || host == "::" {
			host = "127.0.0.1"
		}
		listenAddr = net.JoinHostPort(host, port)
	}
	return "http://" + listenAddr + streamPath
}

func readLimitedBody(r *http.Request, limit int64) ([]byte, error) {
	defer r.Body.Close()
	data, err := io.ReadAll(io.LimitReader(r.Body, limit+1))
	if err != nil {
		return nil, fmt.Errorf("read body failed: %w", err)
	}
	if int64(len(data)) > limit {
		return nil, errors.New("request body too large")
	}
	return data, nil
}

func writeJSON(w http.ResponseWriter, status int, v any) {
	w.Header().Set("Content-Type", "application/json; charset=utf-8")
	w.WriteHeader(status)
	_ = json.NewEncoder(w).Encode(v)
}
