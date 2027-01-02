/**
 * [B1-B3] 115 Cloud Integration & Auto-Archive Service:
 * - Instant local index micro-batch lookup (<1ms) with 20s negative-cache TTL
 * - Automatic negative-cache invalidation on companion indexVersion bump & post-push
 * - Detail-page fallback to live /api/115/find when local index misses
 * - Persistent Go companion offline queue with browser-cookie fallback
 * - Same-origin HLS proxy cinema modal (with CSP-safe sheet on ltxlib.dpdns.org)
 */

import { isLtxLibHost } from '../core/boot';
import { extractCodeFromLink, extractCodeFromText, matchesMovieCode, normalizeCode } from '../shared/code';
import { escapeHtml, formatBytes, memCacheSetCapped, safeHref, showToast } from '../shared/dom';
import { ICONS } from '../shared/icons';
import { gmReq, NET_PRIORITY, triggerNetCooldown } from '../shared/net';
import { copyText, gmGet, gmSet } from '../shared/storage';
import { CompanionClient, type CompanionVideoItem } from './companion';

export const PAN115_KEYS = {
  dirTpl: 'jf_115_dir_tpl',
  fileTpl: 'jf_115_file_tpl',
  folderTpl: 'jf_115_folder_tpl',
  cid: 'jf_mag_115_cid',
  autoSilentArchive: 'jf_115_silent_archive',
  autoClean: 'jf_115_auto_clean',
  listPlayBtn: 'jf_115_list_play_btn',
  defaultPlayer: 'jf_115_default_player',
  cardPlayMode: 'jf_115_card_play_mode',
} as const;

export interface Pan115Video {
  id: string;
  fid: string;
  cid: string;
  parentCid: string;
  name: string;
  size: number;
  pickcode: string;
  ext: string;
  dir: boolean;
  isFile: boolean;
  isVideo: boolean;
  isSub: boolean;
}

export interface Pan115Config {
  cid: string;
  dirTpl: string;
  fileTpl: string;
  folderTpl: string;
  autoSilentArchive: boolean;
  autoClean: boolean;
  listPlayBtn: boolean;
  defaultPlayer: string;
  cardPlayMode: 'inline' | 'default' | 'iina' | '115vod';
}

export interface Pan115StreamInfo {
  directUrl: string;
  proxyUrl: string;
  userAgent: string;
  via: 'companion' | 'direct';
}

const SIGN_CACHE_KEY = 'jf_115_sign_cache_v1';
const SIGN_CACHE_TTL = 120_000;
const POS_CACHE_TTL = 5 * 60_000;
const NEG_CACHE_TTL = 20_000; // Short negative TTL so newly synced 115 videos appear promptly.
const STREAM_CACHE_TTL = 4 * 60_000;
const HIT_CODES_KEY = 'jf_115_hit_codes_v1';

const videoHitMem = new Map<string, { ts: number; items: Pan115Video[] }>();
const videoHitInFlight = new Map<string, Promise<Pan115Video[]>>();
const detailFallbackTried = new Map<string, number>();
const streamCache = new Map<string, { ts: number; info: Pan115StreamInfo }>();
let gmUaOverrideSupported: boolean | null = null;
let hitCodeSet: Set<string> | null = null;
let signMem: { sign: string; time: string; uid?: string; ts: number } | null = null;
let signInFlight: Promise<{ sign: string; time: string; uid?: string; cached: boolean }> | null = null;
let activeWebClose: (() => void) | null = null;

// Invalidate all negative cache entries whenever companion indexVersion advances.
CompanionClient.onIndexVersionChange(() => {
  for (const [k, v] of videoHitMem.entries()) {
    if (!v.items.length) videoHitMem.delete(k);
  }
  detailFallbackTried.clear();
});

export function invalidateCode115(code: string): void {
  const norm = normalizeCode(code);
  if (!norm) return;
  videoHitMem.delete(norm);
  detailFallbackTried.delete(norm);
}

export function getPan115Conf(): Pan115Config {
  const rawMode = String(gmGet<string>(PAN115_KEYS.cardPlayMode, 'inline') || 'inline');
  const cardPlayMode = (['inline', 'default', 'iina', '115vod'] as const).includes(rawMode as never)
    ? (rawMode as Pan115Config['cardPlayMode'])
    : 'inline';
  const rawDir = gmGet<string | null>(PAN115_KEYS.dirTpl, '云下载/${actor}');
  const rawFolder = gmGet<string | null>(PAN115_KEYS.folderTpl, '${code}');
  return {
    cid: String(gmGet<string>(PAN115_KEYS.cid, '') || '').trim(),
    dirTpl: rawDir === null || rawDir === undefined ? '云下载/${actor}' : String(rawDir),
    fileTpl: String(gmGet<string>(PAN115_KEYS.fileTpl, '${code}') || '${code}'),
    folderTpl: rawFolder === null || rawFolder === undefined ? '${code}' : String(rawFolder),
    autoSilentArchive: gmGet<boolean>(PAN115_KEYS.autoSilentArchive, false) === true,
    autoClean: gmGet<boolean>(PAN115_KEYS.autoClean, true) !== false,
    listPlayBtn: gmGet<boolean>(PAN115_KEYS.listPlayBtn, true) !== false,
    defaultPlayer: String(gmGet<string>(PAN115_KEYS.defaultPlayer, 'iina') || 'iina').toLowerCase(),
    cardPlayMode,
  };
}

export function setPan115Conf(key: string, val: unknown): void {
  gmSet(key, val);
}

function getHitSet(): Set<string> {
  if (hitCodeSet) return hitCodeSet;
  hitCodeSet = new Set<string>();
  try {
    const raw = gmGet<unknown>(HIT_CODES_KEY, '[]');
    const arr = Array.isArray(raw) ? raw : JSON.parse(String(raw || '[]'));
    if (Array.isArray(arr)) {
      for (const c of arr) {
        const n = normalizeCode(String(c || ''));
        if (n) hitCodeSet.add(n);
      }
    }
  } catch {
    // ignore
  }
  return hitCodeSet;
}

function markHitCode(code: string, hit: boolean): void {
  const norm = normalizeCode(code);
  if (!norm) return;
  const s = getHitSet();
  const had = s.has(norm);
  if (hit && !had) {
    s.add(norm);
    const arr = Array.from(s);
    if (arr.length > 5000) arr.splice(0, arr.length - 5000);
    gmSet(HIT_CODES_KEY, JSON.stringify(arr));
  } else if (!hit && had) {
    s.delete(norm);
    gmSet(HIT_CODES_KEY, JSON.stringify(Array.from(s)));
  }
}

export function hasCachedHit115(code: string): boolean {
  const norm = normalizeCode(code);
  return norm ? getHitSet().has(norm) : false;
}

export function getCachedVideos115(code: string): Pan115Video[] | null {
  const norm = normalizeCode(code);
  if (!norm) return null;
  const hit = videoHitMem.get(norm);
  if (!hit) return null;
  const ttl = hit.items.length > 0 ? POS_CACHE_TTL : NEG_CACHE_TTL;
  if (Date.now() - hit.ts >= ttl) return null;
  return hit.items;
}

function mapCompItem(it: CompanionVideoItem): Pan115Video {
  return {
    id: String(it.fid || it.id || ''),
    fid: String(it.fid || it.id || ''),
    cid: String(it.cid || ''),
    parentCid: String(it.parentCid || '0'),
    name: String(it.name || ''),
    size: Number(it.size || 0),
    pickcode: String(it.pickcode || ''),
    ext: String(it.ext || ''),
    dir: Boolean(it.dir),
    isFile: it.isFile !== false,
    isVideo: it.isVideo !== false,
    isSub: Boolean(it.isSub),
  };
}

function mapRaw115Item(it: Record<string, unknown>): Pan115Video {
  const isFile = Boolean(it.fid);
  const name = String(it.n || it.file_name || '');
  const size = Number(it.s ?? it.size ?? 0);
  const pickcode = String(it.pc || it.pick_code || '');
  const ext = (name.match(/\.([a-z0-9]{2,5})$/i)?.[1] || String(it.ico || '')).toLowerCase();
  const isVideo = isFile && (it.iv === 1 || /^(mp4|mkv|avi|wmv|mov|ts|m2ts|iso|flv|webm|rmvb|m4v)$/i.test(ext));
  const isSub = isFile && /^(srt|ass|ssa|vtt|sub|idx)$/i.test(ext);
  return {
    id: String(isFile ? it.fid : it.cid || it.file_id || ''),
    fid: isFile ? String(it.fid) : '',
    cid: String(isFile ? it.cid || '0' : it.cid || ''),
    parentCid: String(isFile ? it.cid || '0' : it.pid || '0'),
    name,
    size: Number.isFinite(size) ? size : 0,
    pickcode,
    ext,
    dir: !isFile && Boolean(it.cid),
    isFile,
    isVideo,
    isSub,
  };
}

export async function lookupIndexCodes(codes: string[]): Promise<{ ready: boolean; hits: Record<string, Pan115Video[]> }> {
  const out: { ready: boolean; hits: Record<string, Pan115Video[]> } = { ready: false, hits: {} };
  const norms: string[] = [];
  const seen = new Set<string>();
  for (const c of codes) {
    const n = normalizeCode(c);
    if (!n || seen.has(n)) continue;
    seen.add(n);
    norms.push(n);
  }
  if (!norms.length) return out;

  const missing: string[] = [];
  for (const n of norms) {
    const cached = getCachedVideos115(n);
    if (cached !== null) {
      if (cached.length) out.hits[n] = cached;
      continue;
    }
    missing.push(n);
  }
  if (!missing.length || !CompanionClient.isActive()) return out;

  const CHUNK = 400;
  for (let i = 0; i < missing.length; i += CHUNK) {
    const part = missing.slice(i, i + CHUNK);
    const r = await CompanionClient.lookup115Index(part);
    if (!r.ok || !r.ready) continue;
    out.ready = true;
    const map = r.hits || {};
    const now = Date.now();
    for (const n of part) {
      const arr = Array.isArray(map[n]) ? map[n].map(mapCompItem).filter((v) => v.pickcode) : [];
      arr.sort((a, b) => b.size - a.size);
      memCacheSetCapped(videoHitMem, n, { ts: now, items: arr }, 2000);
      markHitCode(n, arr.length > 0);
      if (arr.length) out.hits[n] = arr;
    }
  }
  return out;
}

// 50ms micro-batcher for list/detail lookups.
let batchTimer: ReturnType<typeof setTimeout> | null = null;
const batchQueue: Array<{ norm: string; resolve: (r: { ready: boolean; items: Pan115Video[] }) => void }> = [];

function queryIndexBatched(norm: string): Promise<{ ready: boolean; items: Pan115Video[] }> {
  return new Promise((resolve) => {
    batchQueue.push({ norm, resolve });
    if (batchTimer) return;
    batchTimer = setTimeout(async () => {
      batchTimer = null;
      const batch = batchQueue.splice(0, batchQueue.length);
      const uniq = Array.from(new Set(batch.map((b) => b.norm)));
      try {
        const r = await CompanionClient.lookup115Index(uniq);
        if (r.ok && r.ready) {
          const hits = r.hits || {};
          for (const b of batch) {
            const arr = Array.isArray(hits[b.norm]) ? hits[b.norm].map(mapCompItem).filter((v) => v.pickcode) : [];
            arr.sort((a, b2) => b2.size - a.size);
            b.resolve({ ready: true, items: arr });
          }
          return;
        }
      } catch {
        // ignore
      }
      for (const b of batch) b.resolve({ ready: false, items: [] });
    }, 50);
  });
}

export interface FindOptions {
  force?: boolean;
  /** When true (detail pages), a local index miss penetrates once to /api/115/find so YUJ-011-style gaps self-heal. */
  detailFallback?: boolean;
}

export async function findVideosByCode(code: string, opts: FindOptions = {}): Promise<Pan115Video[]> {
  const norm = normalizeCode(code);
  if (!norm) return [];
  const force = Boolean(opts.force);

  if (!force) {
    const cached = getCachedVideos115(norm);
    if (cached !== null) {
      if (cached.length > 0 || !opts.detailFallback) return cached;
      // On detail pages, allow one live penetration if index returned empty and hasn't been retried in 3 minutes.
      const lastTry = detailFallbackTried.get(norm) || 0;
      if (Date.now() - lastTry < 3 * 60_000) return cached;
    }
    const inflight = videoHitInFlight.get(norm);
    if (inflight) return inflight;
  }

  const task = (async () => {
    if (CompanionClient.isActive()) {
      if (!force) {
        const idxRes = await queryIndexBatched(norm);
        if (idxRes.ready && idxRes.items.length > 0) {
          memCacheSetCapped(videoHitMem, norm, { ts: Date.now(), items: idxRes.items }, 2000);
          markHitCode(norm, true);
          return idxRes.items;
        }
        if (idxRes.ready && !opts.detailFallback) {
          memCacheSetCapped(videoHitMem, norm, { ts: Date.now(), items: [] }, 2000);
          markHitCode(norm, false);
          return [];
        }
      }
      if (CompanionClient.getLastHasCookie() !== false) {
        if (opts.detailFallback) detailFallbackTried.set(norm, Date.now());
        const cr = await CompanionClient.find115ByCode(norm, force);
        if (cr.ok && Array.isArray(cr.items)) {
          const videos = cr.items.map(mapCompItem).filter((v) => v.pickcode);
          videos.sort((a, b) => b.size - a.size);
          memCacheSetCapped(videoHitMem, norm, { ts: Date.now(), items: videos }, 2000);
          markHitCode(norm, videos.length > 0);
          return videos;
        }
      }
    }

    // Browser cookie fallback search.
    const resp = await gmReq({
      url: `https://webapi.115.com/files/search?search_value=${encodeURIComponent(norm)}&offset=0&limit=60&format=json`,
      timeout: 12_000,
      bucket: 'pan115',
      priority: NET_PRIORITY.HIGH,
      headers: { Accept: 'application/json', Referer: 'https://115.com/' },
    });
    const txt = resp.responseText || '{}';
    if (txt.trim().startsWith('<')) throw new Error('115 未登录');
    const json = JSON.parse(txt) as { state?: boolean; data?: Array<Record<string, unknown>>; error?: string };
    if (json.state === false) throw new Error(json.error || '115 搜索失败');
    const items = (json.data || []).map(mapRaw115Item);
    const videos = items
      .filter((v) => v.isVideo && v.pickcode && matchesMovieCode(v.name, norm))
      .filter((v) => !(v.size > 0 && v.size < 40 * 1048576 && /sample|preview|trailer/i.test(v.name)))
      .sort((a, b) => b.size - a.size);
    memCacheSetCapped(videoHitMem, norm, { ts: Date.now(), items: videos }, 2000);
    markHitCode(norm, videos.length > 0);
    return videos;
  })().finally(() => {
    if (videoHitInFlight.get(norm) === task) videoHitInFlight.delete(norm);
  });

  if (!force) videoHitInFlight.set(norm, task);
  return task;
}

async function getSign(force = false): Promise<{ sign: string; time: string; uid?: string; cached: boolean }> {
  const now = Date.now();
  if (!force) {
    if (signMem && now - signMem.ts < SIGN_CACHE_TTL) {
      return { sign: signMem.sign, time: signMem.time, uid: signMem.uid, cached: true };
    }
    try {
      const stored = JSON.parse(String(gmGet<string>(SIGN_CACHE_KEY, '') || 'null'));
      if (stored?.sign && stored?.time && now - Number(stored.ts || 0) < SIGN_CACHE_TTL) {
        signMem = stored;
        return { sign: stored.sign, time: stored.time, uid: stored.uid, cached: true };
      }
    } catch {
      // ignore
    }
    if (signInFlight) return signInFlight;
  } else {
    signMem = null;
    gmSet(SIGN_CACHE_KEY, '');
  }

  const task = (async () => {
    const r = await gmReq({
      url: `https://115.com/?ct=offline&ac=space&_=${Date.now()}`,
      timeout: 8000,
      bucket: 'pan115',
      priority: NET_PRIORITY.CRITICAL,
      pauseWhenHidden: false,
      headers: { Accept: 'application/json', Origin: 'https://115.com', Referer: 'https://115.com/?tab=offline&mode=wangpan' },
    });
    if (r.status === 429 || r.status === 503 || r.status === 405) {
      triggerNetCooldown('pan115', r.status === 405 ? 20_000 : 12_000);
      throw new Error(`115 签名接口限流（HTTP ${r.status}）`);
    }
    const txt = String(r.responseText || '').trim();
    if (txt.startsWith('<')) throw new Error('请先登录 115 账户');
    const j = JSON.parse(txt) as { state?: boolean; sign?: string; time?: string | number; user_id?: string };
    if (!j.sign || !j.time || j.state === false) throw new Error('115 登录失效或签名失败');
    signMem = { sign: j.sign, time: String(j.time), uid: j.user_id, ts: Date.now() };
    gmSet(SIGN_CACHE_KEY, JSON.stringify(signMem));
    return { sign: signMem.sign, time: signMem.time, uid: signMem.uid, cached: false };
  })().finally(() => {
    if (signInFlight === task) signInFlight = null;
  });

  if (!force) signInFlight = task;
  return task;
}

export interface PushMeta {
  code?: string;
  title?: string;
  actor?: string;
  maker?: string;
  series?: string;
  cid?: string;
}

export interface PushResult {
  ok: boolean;
  dup?: boolean;
  companion?: boolean;
  message: string;
}

const recentPushGuard = new Map<string, number>();

export async function pushLinkTo115(link: string, meta: PushMeta = {}): Promise<PushResult> {
  const cleanLink = String(link || '').trim();
  if (!cleanLink) return { ok: false, message: '推送链接为空' };

  // Infer movie code from ed2k filename or magnet dn when caller did not provide one.
  const code = normalizeCode(meta.code || extractCodeFromLink(cleanLink) || extractCodeFromText(meta.title || ''));
  const conf = getPan115Conf();
  const cid = String(meta.cid || conf.cid || '').trim();

  const guardKey = `${cleanLink.slice(0, 120)}|${cid}`;
  const prev = recentPushGuard.get(guardKey) || 0;
  if (Date.now() - prev < 3000) {
    return { ok: true, dup: true, message: '刚刚已提交该链接（3s 防连点）' };
  }
  recentPushGuard.set(guardKey, Date.now());

  if (CompanionClient.isActive() && CompanionClient.conf().queue115 && CompanionClient.getLastHasCookie() !== false) {
    const r = await CompanionClient.enqueue115({
      link: cleanLink,
      code,
      title: meta.title || '',
      actor: meta.actor || '',
      maker: meta.maker || '',
      series: meta.series || '',
      cid,
      autoArchive: conf.autoSilentArchive,
      dirTpl: conf.dirTpl,
      folderTpl: conf.folderTpl,
      fileTpl: conf.fileTpl,
      cleanJunk: conf.autoClean,
    });
    if (r.ok) {
      if (code) invalidateCode115(code);
      const msg = r.deduplicated
        ? `伴侣队列已存在该任务${code ? ` (${code})` : ''}`
        : `已入 115 守护队列${code ? ` (${code})` : ''} · 后台自动追踪`;
      showToast(msg, true);
      return { ok: true, dup: Boolean(r.deduplicated), companion: true, message: msg };
    }
    if (r.error === 'no_cookie' && CompanionClient.shouldNotifyNoCookie()) {
      showToast('伴侣未配置 115 Cookie，已自动降级浏览器直推', true);
    }
  }

  // Fallback: direct browser push via 115 offline API.
  try {
    const s = await getSign(false);
    const body = new URLSearchParams({ url: cleanLink, sign: s.sign, time: s.time });
    if (cid && cid !== '0') body.set('wp_path_id', cid);
    const r = await gmReq({
      method: 'POST',
      url: 'https://115.com/web/lixian/?ct=lixian&ac=add_task_url',
      timeout: 12_000,
      bucket: 'pan115',
      priority: NET_PRIORITY.CRITICAL,
      pauseWhenHidden: false,
      headers: {
        'Content-Type': 'application/x-www-form-urlencoded; charset=UTF-8',
        Accept: 'application/json',
        Origin: 'https://115.com',
        Referer: 'https://115.com/?tab=offline&mode=wangpan',
        'X-Requested-With': 'XMLHttpRequest',
      },
      data: body.toString(),
    });
    const j = JSON.parse(r.responseText || '{}') as { state?: boolean; errcode?: number; errno?: number; error_msg?: string; msg?: string };
    if (j.state) {
      if (code) invalidateCode115(code);
      const msg = `已推送 115 离线${code ? ` (${code})` : ''}`;
      showToast(msg, true);
      return { ok: true, message: msg };
    }
    const ec = Number(j.errcode || j.errno || 0);
    const em = String(j.error_msg || j.msg || '未知错误');
    if (ec === 10008 || /已存在|重复/.test(em)) {
      if (code) invalidateCode115(code);
      const msg = '115 中已存在该任务';
      showToast(msg, true);
      return { ok: true, dup: true, message: msg };
    }
    recentPushGuard.delete(guardKey);
    const msg = `115 推送失败：${em}`;
    showToast(msg, false);
    return { ok: false, message: msg };
  } catch (err) {
    recentPushGuard.delete(guardKey);
    const msg = `115 推送失败：${err instanceof Error ? err.message : '网络异常'}`;
    showToast(msg, false);
    return { ok: false, message: msg };
  }
}

export function uaForPlayer(player: string): string {
  const p = String(player || 'iina').toLowerCase();
  if (p === 'iina' || p === 'mpv') return 'libmpv';
  if (p === 'vlc') return 'VLC/3.0.21 LibVLC/3.0.21';
  if (p === 'potplayer') return 'Lavf/60.16.100';
  return typeof navigator !== 'undefined' ? navigator.userAgent : 'libmpv';
}

export async function resolveStreamInfo(pickcode: string, player = 'iina'): Promise<Pan115StreamInfo> {
  const pc = String(pickcode || '').trim();
  if (!pc) throw new Error('缺少 pickcode');
  const ua = uaForPlayer(player);
  const key = `${pc}|${ua}`;
  const hit = streamCache.get(key);
  if (hit && Date.now() - hit.ts < STREAM_CACHE_TTL) return hit.info;

  if (CompanionClient.isActive() && CompanionClient.getLastHasCookie() !== false) {
    const cr = await CompanionClient.resolve115Stream(pc, player);
    const streamObj = cr.stream as { url?: string; userAgent?: string } | undefined;
    if (cr.ok && (streamObj?.url || cr.proxyUrl)) {
      const info: Pan115StreamInfo = {
        directUrl: String(streamObj?.url || ''),
        proxyUrl: String(cr.proxyUrl || ''),
        userAgent: String(streamObj?.userAgent || ua),
        via: 'companion',
      };
      memCacheSetCapped(streamCache, key, { ts: Date.now(), info }, 200);
      return info;
    }
  }

  const resp = await gmReq({
    url: `https://115.com/api/video/m3u8/${encodeURIComponent(pc)}.m3u8`,
    timeout: 12_000,
    bucket: 'pan115',
    priority: NET_PRIORITY.CRITICAL,
    headers: { Accept: '*/*', Referer: 'https://115vod.com/', 'User-Agent': ua },
  });
  const txt = String(resp.responseText || '').trim();
  if (!txt.includes('#EXTM3U')) {
    throw new Error('115 未返回有效视频流（请确认 Cookie 有效且已完成转码）');
  }
  const lines = txt.split(/\r?\n/).map((l) => l.trim()).filter(Boolean);
  let bestUrl = '';
  let bestBw = -1;
  for (let i = 0; i < lines.length; i++) {
    if (lines[i].startsWith('#EXT-X-STREAM-INF')) {
      const bw = Number(lines[i].match(/BANDWIDTH=(\d+)/i)?.[1] || 0);
      const next = lines[i + 1] || '';
      if (/^https?:\/\//i.test(next) && bw >= bestBw) {
        bestBw = bw;
        bestUrl = next;
      }
    } else if (!bestUrl && /^https?:\/\//i.test(lines[i])) {
      bestUrl = lines[i];
    }
  }
  if (!bestUrl) throw new Error('未能从 M3U8 清单提取有效地址');

  // Detect once per session whether GM_xmlhttpRequest actually overrides User-Agent to libmpv.
  let effectiveUa = ua;
  if (ua === 'libmpv' && /se=[^&]*ua/i.test(bestUrl)) {
    if (gmUaOverrideSupported === null) {
      try {
        const probe = await gmReq({
          url: bestUrl,
          timeout: 5000,
          anonymous: true,
          bypassCache: true,
          bucket: 'pan115',
          priority: NET_PRIORITY.CRITICAL,
          pauseWhenHidden: false,
          headers: { 'User-Agent': 'JfUaDiffProbe/1.0', Referer: 'https://115vod.com/' },
        });
        if (probe.status === 200) gmUaOverrideSupported = false;
        else if (probe.status === 401 || probe.status === 403) gmUaOverrideSupported = true;
      } catch {
        // Leave null to retry on next resolution
      }
    }
    if (gmUaOverrideSupported === false) {
      effectiveUa = typeof navigator !== 'undefined' ? navigator.userAgent : ua;
    }
  }

  const info: Pan115StreamInfo = { directUrl: bestUrl, proxyUrl: '', userAgent: effectiveUa, via: 'direct' };
  memCacheSetCapped(streamCache, key, { ts: Date.now(), info }, 200);
  return info;
}

export interface ExternalPlayerHrefOpts {
  userAgent?: string;
  referer?: string;
  title?: string;
  onTop?: boolean;
}

export function buildExternalPlayerHref(
  player: string,
  streamUrl: string,
  opts: ExternalPlayerHrefOpts = {},
): string {
  const p = String(player || 'iina').toLowerCase();
  if (p === 'iina') {
    const qs = [
      `url=${encodeURIComponent(streamUrl)}`,
      'mpv_cache=yes',
      'mpv_demuxer-max-bytes=150MiB',
    ];
    if (opts.onTop) qs.push('mpv_ontop=yes');
    if (!CompanionClient.isLocalLoopbackUrl(streamUrl)) {
      if (opts.referer) qs.push(`mpv_referrer=${encodeURIComponent(opts.referer)}`);
      if (opts.userAgent) qs.push(`mpv_user-agent=${encodeURIComponent(opts.userAgent)}`);
    }
    if (opts.title) qs.push(`mpv_force-media-title=${encodeURIComponent(opts.title)}`);
    return `iina://open?${qs.join('&')}`;
  }
  if (p === 'mpv') return `mpv://${streamUrl}`;
  if (p === 'vlc') return `vlc://${streamUrl}`;
  if (p === 'potplayer') return `potplayer://${streamUrl}`;
  if (p === 'infuse') return `infuse://x-callback-url/play?url=${encodeURIComponent(streamUrl)}`;
  return streamUrl;
}

export async function launchExternalPlayer(player: string, pickcode: string, label?: string): Promise<void> {
  try {
    const mode = player === 'copy' || player === 'copy-proxy' ? getPan115Conf().defaultPlayer : player;
    showToast(`正在获取 ${mode.toUpperCase()} 原画串流…`, true);
    const info = await resolveStreamInfo(pickcode, mode);
    if (player === 'copy' || player === 'copy-proxy') {
      const copyUrl = player === 'copy-proxy' ? info.proxyUrl || info.directUrl : info.directUrl || info.proxyUrl;
      copyText(copyUrl);
      showToast(player === 'copy-proxy' && info.proxyUrl ? '已复制伴侣 HLS 代理流' : '已复制 115 M3U8 直链', true);
      return;
    }
    const playUrl = info.proxyUrl || info.directUrl;
    const onTop = CompanionClient.conf().playerOnTop;
    const referer = 'https://115vod.com/';
    const title = label || pickcode;
    if ((player === 'iina' || player === 'mpv') && CompanionClient.isActive()) {
      const or = await CompanionClient.openPlayer({
        url: playUrl,
        player,
        title,
        userAgent: info.userAgent,
        referer,
        onTop,
      });
      if (or.ok) {
        showToast(`已通过伴侣唤起 ${player.toUpperCase()}`, true);
        return;
      }
    }
    const a = document.createElement('a');
    a.href = safeHref(
      buildExternalPlayerHref(player, playUrl, {
        userAgent: info.userAgent,
        referer,
        title,
        onTop,
      }),
      '#',
    );
    a.style.display = 'none';
    document.body.appendChild(a);
    a.click();
    setTimeout(() => a.remove(), 600);
    showToast(`已唤起 ${player.toUpperCase()} 播放`, true);
  } catch (err) {
    showToast(`播放器唤起失败：${err instanceof Error ? err.message : '未知错误'}`, false);
  }
}

export async function openWebPlayer115(code: string, prefetched?: Pan115Video[] | null): Promise<void> {
  if (activeWebClose) activeWebClose();
  document.querySelectorAll('.jf-p115-mask').forEach((n) => n.remove());

  const isCspSite = isLtxLibHost();
  const mask = document.createElement('div');
  mask.className = 'jf-mask jf-p115-mask';
  mask.innerHTML = `
    <div class="jf-dialog is-wide" role="dialog" aria-modal="true" aria-label="115 云盘播放">
      <div class="jf-dialog-head">
        <div class="jf-dialog-title">
          ${ICONS.cloudPlay}
          <span>${escapeHtml(code || '115 云播')}</span>
          <span class="jf-pill is-115" id="jfP115Stat">检索中…</span>
        </div>
        <div class="jf-row">
          <button type="button" class="jf-pill is-115" id="jfP115Iina" disabled>IINA</button>
          <button type="button" class="jf-pill is-outline" id="jfP115Infuse" disabled>Infuse</button>
          <button type="button" class="jf-pill is-outline" id="jfP115Copy" disabled>复制代理流</button>
          <button type="button" class="jf-pill is-ghost" id="jfP115Close">${ICONS.close}</button>
        </div>
      </div>
      <div class="jf-dialog-body">
        <div class="jf-video-stage" id="jfP115Stage">
          <div class="jf-video-msg" id="jfP115Msg">正在查询 115 视频资源…</div>
        </div>
        <div class="jf-src-list" id="jfP115Files"></div>
      </div>
    </div>`;
  document.body.appendChild(mask);

  let hlsInst: { destroy: () => void } | null = null;
  let closed = false;
  const close = () => {
    if (closed) return;
    closed = true;
    try {
      hlsInst?.destroy();
    } catch {
      // ignore
    }
    mask.remove();
    if (activeWebClose === close) activeWebClose = null;
  };
  activeWebClose = close;
  mask.querySelector('#jfP115Close')?.addEventListener('click', close);
  mask.addEventListener('click', (e) => {
    if (e.target === mask) close();
  });

  const statEl = mask.querySelector<HTMLElement>('#jfP115Stat')!;
  const msgEl = mask.querySelector<HTMLElement>('#jfP115Msg')!;
  const stageEl = mask.querySelector<HTMLElement>('#jfP115Stage')!;
  const filesEl = mask.querySelector<HTMLElement>('#jfP115Files')!;
  const btnIina = mask.querySelector<HTMLButtonElement>('#jfP115Iina')!;
  const btnInfuse = mask.querySelector<HTMLButtonElement>('#jfP115Infuse')!;
  const btnCopy = mask.querySelector<HTMLButtonElement>('#jfP115Copy')!;

  let videos = prefetched && prefetched.length ? prefetched : [];
  if (!videos.length) {
    try {
      videos = await findVideosByCode(code, { detailFallback: true });
    } catch (err) {
      if (!closed) {
        statEl.textContent = '查询失败';
        msgEl.textContent = err instanceof Error ? err.message : '未知错误';
      }
      return;
    }
  }
  if (closed) return;
  if (!videos.length) {
    statEl.textContent = '未找到';
    msgEl.textContent = `115 网盘暂未找到 ${code} 对应正片。`;
    return;
  }

  let current = videos[0];
  const loadVideo = async (vid: Pan115Video) => {
    current = vid;
    statEl.textContent = vid.size > 0 ? formatBytes(vid.size) : '已命中';
    btnIina.disabled = false;
    btnInfuse.disabled = false;
    btnCopy.disabled = false;

    btnIina.onclick = () => launchExternalPlayer('iina', vid.pickcode, code || vid.name);
    btnInfuse.onclick = () => launchExternalPlayer('infuse', vid.pickcode, code || vid.name);
    btnCopy.onclick = () => launchExternalPlayer('copy-proxy', vid.pickcode, code || vid.name);

    const vodUrl = `https://115vod.com/?pickcode=${encodeURIComponent(vid.pickcode)}&share_id=0`;
    if (isCspSite) {
      stageEl.innerHTML = `
        <div class="jf-video-msg">
          <div style="margin-bottom:10px">当前站点受 CSP 限制禁播页内视频，请选择外部方式原画播放：</div>
          <div class="jf-row" style="justify-content:center;flex-wrap:wrap;gap:8px">
            <button type="button" class="jf-pill is-115" id="jfP115CspIina">▶ IINA 原画播放</button>
            <button type="button" class="jf-pill is-outline" id="jfP115CspInfuse">Infuse</button>
            <button type="button" class="jf-pill is-outline" id="jfP115CspCopy">复制代理/直链</button>
            <a class="jf-pill is-outline" href="${escapeHtml(vodUrl)}" target="_blank" rel="noopener">打开 115 云播 ↗</a>
          </div>
        </div>`;
      stageEl.querySelector('#jfP115CspIina')?.addEventListener('click', () => launchExternalPlayer('iina', vid.pickcode, code || vid.name));
      stageEl.querySelector('#jfP115CspInfuse')?.addEventListener('click', () => launchExternalPlayer('infuse', vid.pickcode, code || vid.name));
      stageEl.querySelector('#jfP115CspCopy')?.addEventListener('click', () => launchExternalPlayer('copy-proxy', vid.pickcode, code || vid.name));
      if (CompanionClient.conf().defaultIina) {
        launchExternalPlayer('iina', vid.pickcode, code || vid.name);
      }
      return;
    }

    msgEl.textContent = '正在解析 115 原画 HLS 流…';
    try {
      const info = await resolveStreamInfo(vid.pickcode, 'iina');
      if (closed || current.pickcode !== vid.pickcode) return;
      const playUrl = info.proxyUrl || info.directUrl;
      stageEl.innerHTML = '<video id="jfP115Vid" controls autoplay playsinline></video>';
      const vEl = stageEl.querySelector<HTMLVideoElement>('#jfP115Vid')!;
      if (vEl.canPlayType('application/vnd.apple.mpegurl')) {
        vEl.src = playUrl;
      } else if (typeof Hls !== 'undefined' && Hls.isSupported?.()) {
        hlsInst?.destroy();
        const inst = new Hls({ maxBufferLength: 30 });
        inst.loadSource(playUrl);
        inst.attachMedia(vEl);
        hlsInst = inst;
      } else {
        vEl.src = playUrl;
      }
      statEl.textContent = `${info.via === 'companion' ? '代理流' : '直链'}${vid.size > 0 ? ` · ${formatBytes(vid.size)}` : ''}`;
    } catch (err) {
      if (!closed) {
        stageEl.innerHTML = `<div class="jf-video-msg">流解析失败：${escapeHtml(err instanceof Error ? err.message : '未知错误')}</div>`;
      }
    }
  };

  if (videos.length > 1) {
    filesEl.innerHTML = '';
    for (const v of videos) {
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = `jf-pill ${v.pickcode === current.pickcode ? 'is-115' : 'is-outline'}`;
      btn.textContent = `${v.name} (${formatBytes(v.size)})`;
      btn.onclick = () => {
        filesEl.querySelectorAll('.jf-pill').forEach((p) => {
          p.classList.remove('is-115');
          p.classList.add('is-outline');
        });
        btn.classList.remove('is-outline');
        btn.classList.add('is-115');
        loadVideo(v);
      };
      filesEl.appendChild(btn);
    }
  }
  loadVideo(current);
}

export async function playFromCard115(code: string, prefetched?: Pan115Video[] | null): Promise<void> {
  const conf = getPan115Conf();
  const mode = conf.cardPlayMode;
  if (mode === 'inline') {
    await openWebPlayer115(code, prefetched);
    return;
  }
  const list = prefetched && prefetched.length ? prefetched : await findVideosByCode(code, { detailFallback: true });
  if (!list.length) {
    showToast(`115 暂未找到 ${code}`, false);
    return;
  }
  const v = list[0];
  if (mode === '115vod') {
    window.open(`https://115vod.com/?pickcode=${encodeURIComponent(v.pickcode)}&share_id=0`, '_blank', 'noopener');
    return;
  }
  await launchExternalPlayer(mode === 'iina' ? 'iina' : conf.defaultPlayer, v.pickcode, code || v.name);
}

export const Pan115 = {
  KEYS: PAN115_KEYS,
  conf: getPan115Conf,
  setConf: setPan115Conf,
  hasCachedHit: hasCachedHit115,
  getCachedVideos: getCachedVideos115,
  invalidateCode: invalidateCode115,
  lookupIndexCodes,
  findVideosByCode,
  pushLink: pushLinkTo115,
  resolveStreamInfo,
  launchExternalPlayer,
  openWebPlayer: openWebPlayer115,
  playFromCard: playFromCard115,
  formatBytes,
};
