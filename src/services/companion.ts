/**
 * Go Companion v2.0 client (defaults disabled; 100% graceful fallback when offline).
 * Token is stored strictly in GM_* sandbox and never logged or written to localStorage.
 */

import { gmXhrRaw } from '../shared/net';
import { gmGet, gmSet } from '../shared/storage';

export const COMPANION_KEYS = {
  enabled: 'jf_companion_enabled',
  url: 'jf_companion_url',
  token: 'jf_companion_token',
  videoProxy: 'jf_companion_video_proxy',
  queue115: 'jf_companion_115_queue',
  player: 'jf_companion_player',
  defaultIina: 'jf_companion_default_iina',
  playerOnTop: 'jf_companion_player_ontop',
} as const;

export interface CompanionConfig {
  enabled: boolean;
  url: string;
  token: string;
  videoProxy: boolean;
  queue115: boolean;
  player: 'iina' | 'mpv';
  defaultIina: boolean;
  playerOnTop: boolean;
}

export interface CompanionResp<T = Record<string, unknown>> {
  ok: boolean;
  status?: number;
  error?: string;
  offline?: boolean;
  data?: T;
  [k: string]: unknown;
}

export interface IndexLookupResp {
  ok: boolean;
  ready?: boolean;
  totalVideos?: number;
  indexVersion?: number;
  lastSyncAt?: number;
  hits?: Record<string, CompanionVideoItem[]>;
  error?: string;
  offline?: boolean;
}

export interface CompanionVideoItem {
  code?: string;
  id?: string;
  fid?: string;
  cid?: string;
  parentCid?: string;
  name?: string;
  size?: number;
  pickcode?: string;
  ext?: string;
  dir?: boolean;
  isFile?: boolean;
  isVideo?: boolean;
  isSub?: boolean;
}

const OFFLINE_COOLDOWN_MS = 20_000;

let offlineUntil = 0;
let noCookieNotified = false;
let lastHasCookie: boolean | null = null;
let lastIndexVersion = 0;
const indexVersionListeners = new Set<(ver: number) => void>();

function normalizeUrl(raw: unknown): string {
  const s = String(raw || '').trim().replace(/\/+$/, '');
  return s || 'http://127.0.0.1:18755';
}

export function getCompanionConf(): CompanionConfig {
  const pl = String(gmGet<string>(COMPANION_KEYS.player, 'iina') || 'iina').toLowerCase();
  return {
    enabled: gmGet<boolean>(COMPANION_KEYS.enabled, false) === true,
    url: normalizeUrl(gmGet<string>(COMPANION_KEYS.url, 'http://127.0.0.1:18755')),
    token: String(gmGet<string>(COMPANION_KEYS.token, '') || '').trim(),
    videoProxy: gmGet<boolean>(COMPANION_KEYS.videoProxy, true) !== false,
    queue115: gmGet<boolean>(COMPANION_KEYS.queue115, true) !== false,
    player: pl === 'mpv' ? 'mpv' : 'iina',
    defaultIina: gmGet<boolean>(COMPANION_KEYS.defaultIina, false) === true,
    playerOnTop: gmGet<boolean>(COMPANION_KEYS.playerOnTop, true) !== false,
  };
}

export function setCompanionConf(key: string, value: unknown): void {
  let v = value;
  if (key === COMPANION_KEYS.url) v = normalizeUrl(value);
  if (key === COMPANION_KEYS.token) v = String(value || '').trim();
  gmSet(key, v);
  if (key === COMPANION_KEYS.enabled || key === COMPANION_KEYS.url || key === COMPANION_KEYS.token) {
    offlineUntil = 0;
    noCookieNotified = false;
    lastHasCookie = null;
  }
}

export function isCompanionConfigured(): boolean {
  const c = getCompanionConf();
  return Boolean(c.enabled && c.url && c.token);
}

export function isCompanionActive(): boolean {
  if (!isCompanionConfigured()) return false;
  return Date.now() >= offlineUntil;
}

export function isLocalLoopbackUrl(u?: string): boolean {
  const target = u ?? getCompanionConf().url;
  return /^https?:\/\/(?:127\.0\.0\.1|localhost|\[::1\])(?::\d+)?(?:\/|$)/i.test(String(target || ''));
}

export function guessReferer(u: string): string {
  const s = String(u || '');
  if (/dmm\.(?:co\.jp|com)/i.test(s)) return 'https://www.dmm.co.jp/';
  if (/1pondo\.tv/i.test(s)) return 'https://www.1pondo.tv/';
  if (/caribbeancom\.com/i.test(s)) return 'https://www.caribbeancom.com/';
  if (/heyzo\.com/i.test(s)) return 'https://www.heyzo.com/';
  if (/tokyo-hot\.com/i.test(s)) return 'https://my.cdn.tokyo-hot.com/';
  if (/(?:^|\.)(?:115\.com|115vod\.com|115cdn\.(?:net|com))/i.test(s)) return 'https://115vod.com/';
  return '';
}

export function onIndexVersionChange(fn: (ver: number) => void): () => void {
  indexVersionListeners.add(fn);
  return () => indexVersionListeners.delete(fn);
}

export function getLastIndexVersion(): number {
  return lastIndexVersion;
}

function recordIndexVersion(ver: unknown): void {
  const n = Number(ver || 0);
  if (!Number.isFinite(n) || n <= 0) return;
  if (n !== lastIndexVersion) {
    const prev = lastIndexVersion;
    lastIndexVersion = n;
    if (prev > 0) {
      for (const fn of indexVersionListeners) {
        try {
          fn(n);
        } catch {
          // ignore
        }
      }
    }
  }
}

export function extract115CookieFromInput(raw: string): string {
  const s = String(raw || '').trim();
  if (!s) return '';
  let candidate = s;
  const isCurl = /^\s*curl(?:\.exe)?[\s\r\n]/i.test(s) || /(?:^|\s)(?:-b|--cookie|-H|--header)\s/i.test(s);
  if (isCurl) {
    const cleaned = s.replace(/\\\r?\n/g, ' ');
    const cookieHeader = cleaned.match(/(?:-H|--header)\s+['"]\s*cookie\s*:\s*([^'"]+)['"]/i);
    const cookieFlag = cleaned.match(/(?:-b|--cookie)\s+['"]([^'"]+)['"]/i);
    candidate = cookieFlag?.[1] || cookieHeader?.[1] || '';
  }
  candidate = candidate.replace(/^['"]|['"]$/g, '').replace(/^cookie:\s*/i, '').replace(/[\r\n]+/g, ' ').trim();
  const seen = new Map<string, string>();
  for (const part of candidate.split(';')) {
    const idx = part.indexOf('=');
    if (idx <= 0) continue;
    const k = part.slice(0, idx).trim();
    const v = part.slice(idx + 1).trim();
    if (!k || /\s/.test(k)) continue;
    seen.set(k, v);
  }
  return Array.from(seen.entries())
    .map(([k, v]) => `${k}=${v}`)
    .join('; ');
}

interface ReqOpts {
  force?: boolean;
  allowNoToken?: boolean;
  bypassCooldown?: boolean;
  noCooldown?: boolean;
  forceUrl?: string;
  forceToken?: string;
}

export function companionReq<T = Record<string, unknown>>(
  method: string,
  path: string,
  body?: unknown,
  timeoutMs = 2000,
  opts: ReqOpts = {},
): Promise<CompanionResp<T> & T> {
  const c = getCompanionConf();
  const base = opts.forceUrl ? normalizeUrl(opts.forceUrl) : c.url;
  if (!base) return Promise.resolve({ ok: false, error: 'no_url', offline: true } as CompanionResp<T> & T);
  if (!opts.force && !c.enabled) return Promise.resolve({ ok: false, error: 'disabled' } as CompanionResp<T> & T);
  const tok = opts.forceToken !== undefined ? String(opts.forceToken || '').trim() : c.token;
  if (!tok && !opts.allowNoToken) return Promise.resolve({ ok: false, error: 'no_token' } as CompanionResp<T> & T);
  if (!opts.bypassCooldown && Date.now() < offlineUntil) {
    return Promise.resolve({ ok: false, error: 'offline_cooldown', offline: true } as CompanionResp<T> & T);
  }

  const headers: Record<string, string> = { 'Content-Type': 'application/json' };
  if (tok) headers['X-JF-Token'] = tok;

  return new Promise((resolve) => {
    let settled = false;
    const done = (val: Record<string, unknown>) => {
      if (settled) return;
      settled = true;
      resolve(val as CompanionResp<T> & T);
    };
    try {
      gmXhrRaw({
        method: method || 'GET',
        url: base + path,
        headers,
        data: body !== undefined && body !== null ? JSON.stringify(body) : undefined,
        timeout: Math.max(400, Number(timeoutMs || 2000)),
        anonymous: true,
        onload: (res) => {
          const status = Number(res?.status || 0);
          let parsed: Record<string, unknown> | null = null;
          try {
            parsed = JSON.parse(res?.responseText || '{}') as Record<string, unknown>;
          } catch {
            parsed = null;
          }
          if (status >= 200 && status < 300) {
            offlineUntil = 0;
            if (parsed && typeof parsed === 'object') {
              if (parsed.ok === undefined) parsed.ok = true;
              done(parsed);
            } else {
              done({ ok: true, raw: res?.responseText || '' });
            }
          } else if (status === 401 || status === 403) {
            if (!opts.noCooldown) offlineUntil = Date.now() + OFFLINE_COOLDOWN_MS;
            done({ ok: false, status, error: String(parsed?.error || 'unauthorized') });
          } else {
            done({
              ok: false,
              status,
              error: String(parsed?.error || parsed?.message || `http_${status}`),
              data: parsed,
            });
          }
        },
        onerror: () => {
          if (!opts.noCooldown) offlineUntil = Date.now() + OFFLINE_COOLDOWN_MS;
          done({ ok: false, error: 'network_error', offline: true });
        },
        ontimeout: () => {
          if (!opts.noCooldown) offlineUntil = Date.now() + OFFLINE_COOLDOWN_MS;
          done({ ok: false, error: 'timeout', offline: true });
        },
      });
    } catch {
      if (!opts.noCooldown) offlineUntil = Date.now() + OFFLINE_COOLDOWN_MS;
      done({ ok: false, error: 'exception', offline: true });
    }
  });
}

export const CompanionClient = {
  KEYS: COMPANION_KEYS,
  conf: getCompanionConf,
  setConf: setCompanionConf,
  isConfigured: isCompanionConfigured,
  isActive: isCompanionActive,
  isLocalLoopbackUrl,
  guessReferer,
  getLastHasCookie: () => lastHasCookie,
  getLastIndexVersion,
  onIndexVersionChange,
  shouldNotifyNoCookie() {
    if (noCookieNotified) return false;
    noCookieNotified = true;
    return true;
  },
  health(opts?: ReqOpts) {
    return companionReq('GET', '/api/health', null, 1500, { bypassCooldown: true, force: true, allowNoToken: true, ...opts });
  },
  async status(opts?: ReqOpts) {
    const r = await companionReq('GET', '/api/status', null, 2500, { bypassCooldown: true, force: true, ...opts });
    if (r.ok) {
      const p = r.pan115 as { hasCookie?: boolean } | undefined;
      if (p && typeof p.hasCookie === 'boolean') lastHasCookie = p.hasCookie;
      const idx = r.pan115Index as { indexVersion?: number } | undefined;
      if (idx) recordIndexVersion(idx.indexVersion);
    }
    return r;
  },
  registerMedia(
    payload: { url: string; fallbackUrls?: string[]; referer?: string; userAgent?: string; code?: string },
    timeoutMs = 5000,
  ) {
    return companionReq(
      'POST',
      '/api/media/register',
      {
        url: String(payload.url || ''),
        fallbackUrls: Array.isArray(payload.fallbackUrls) ? payload.fallbackUrls.filter(Boolean).slice(0, 6) : [],
        referer: payload.referer !== undefined ? String(payload.referer || '') : guessReferer(payload.url),
        userAgent: String(payload.userAgent || (typeof navigator !== 'undefined' ? navigator.userAgent : '')),
        code: String(payload.code || ''),
        async: true,
      },
      timeoutMs,
      { noCooldown: true },
    );
  },
  purgeMediaCache() {
    return companionReq('POST', '/api/media/purge', {}, 3000, { force: true, bypassCooldown: true });
  },
  openPlayer(payload: {
    url: string;
    player?: string;
    onTop?: boolean;
    referer?: string;
    userAgent?: string;
    title?: string;
  }): Promise<CompanionResp> {
    const c = getCompanionConf();
    const rawUrl = String(payload.url || '').trim();
    if (!rawUrl) return Promise.resolve({ ok: false, error: 'missing_url' });
    const pl = String(payload.player || c.player || 'iina').toLowerCase();
    const onTop = payload.onTop !== undefined ? Boolean(payload.onTop) : Boolean(c.playerOnTop);
    const ref = payload.referer !== undefined ? String(payload.referer || '').trim() : guessReferer(rawUrl);

    // Remote LAN companion (e.g. xc-wrt 10.0.0.1:18755) cannot launch macOS desktop IINA/mpv -> client URL scheme fallback.
    if (!isLocalLoopbackUrl(c.url)) {
      let href = '';
      if (pl === 'mpv') {
        href = `mpv://${rawUrl}`;
      } else {
        const qs = [`url=${encodeURIComponent(rawUrl)}`, 'mpv_cache=yes', 'mpv_demuxer-max-bytes=150MiB'];
        if (onTop) qs.push('mpv_ontop=yes');
        if (ref) qs.push(`mpv_referrer=${encodeURIComponent(ref)}`);
        if (payload.userAgent) qs.push(`mpv_user-agent=${encodeURIComponent(payload.userAgent)}`);
        if (payload.title) qs.push(`mpv_force-media-title=${encodeURIComponent(payload.title)}`);
        href = `iina://open?${qs.join('&')}`;
      }
      try {
        const a = document.createElement('a');
        a.href = href;
        a.style.display = 'none';
        document.body.appendChild(a);
        a.click();
        setTimeout(() => a.remove(), 600);
        return Promise.resolve({ ok: true, player: `${pl}-scheme`, remote: true });
      } catch (err) {
        return Promise.resolve({ ok: false, error: err instanceof Error ? err.message : 'scheme_failed' });
      }
    }

    return companionReq(
      'POST',
      '/api/player/open',
      {
        url: rawUrl,
        player: pl,
        onTop,
        referer: ref,
        userAgent: String(payload.userAgent || ''),
        title: String(payload.title || ''),
      },
      3000,
      { force: true, bypassCooldown: true },
    );
  },
  async sync115Cookie(rawCookie: string) {
    const cleaned = extract115CookieFromInput(rawCookie);
    const r = await companionReq('POST', '/api/115/cookie', { cookie: cleaned }, 3000, { force: true, bypassCooldown: true });
    if (r.ok) lastHasCookie = cleaned.length > 0;
    return r;
  },
  check115Cookie() {
    return companionReq('GET', '/api/115/check', null, 10_000, { force: true, bypassCooldown: true });
  },
  enqueue115(payload: Record<string, unknown>) {
    return companionReq('POST', '/api/115/enqueue', payload, 3000);
  },
  async find115ByCode(code: string, force = false) {
    const q = `/api/115/find?code=${encodeURIComponent(String(code || '').trim())}${force ? '&force=1' : ''}`;
    const r = await companionReq<{ items?: CompanionVideoItem[] }>('GET', q, null, 8000, { noCooldown: true });
    if (r.error === 'no_cookie') lastHasCookie = false;
    else if (r.ok) lastHasCookie = true;
    return r;
  },
  async resolve115Stream(pickcode: string, player = 'iina') {
    const q = `/api/115/stream?pickcode=${encodeURIComponent(pickcode)}&player=${encodeURIComponent(player)}`;
    const r = await companionReq<{ stream?: { url?: string; userAgent?: string }; proxyUrl?: string }>('GET', q, null, 10_000, {
      noCooldown: true,
    });
    if (r.error === 'no_cookie') lastHasCookie = false;
    else if (r.ok) lastHasCookie = true;
    return r;
  },
  async lookup115Index(codes: string[]): Promise<IndexLookupResp> {
    const list = codes.filter(Boolean).slice(0, 400);
    if (!list.length) return { ok: true, ready: false, hits: {} };
    const r = await companionReq('POST', '/api/115/index/lookup', { codes: list }, 2500, { noCooldown: true });
    if (r.ok) {
      recordIndexVersion(r.indexVersion);
    }
    return r as unknown as IndexLookupResp;
  },
  sync115Index(rootCid = '', mode: 'full' | 'incremental' = 'full') {
    return companionReq('POST', '/api/115/index/sync', { rootCid: rootCid.trim(), mode }, 3000, {
      force: true,
      bypassCooldown: true,
    });
  },
  list115Jobs(limit = 20) {
    return companionReq('GET', `/api/115/jobs?limit=${Math.max(1, Math.min(100, limit))}`, null, 2500, {
      force: true,
      bypassCooldown: true,
    });
  },
  retry115Job(id: string) {
    return companionReq('POST', '/api/115/retry', { id }, 2500, { force: true, bypassCooldown: true });
  },
  clear115Jobs() {
    return companionReq('POST', '/api/115/clear', {}, 2500, { force: true, bypassCooldown: true });
  },
};
