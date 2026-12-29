/**
 * Unified network scheduler with:
 * - 4 priority levels (CRITICAL > HIGH > NORMAL > LOW)
 * - 7 domain buckets with independent concurrency caps
 * - Out-of-slot 429/503 backoff + BroadcastChannel cross-tab cooldown
 * - AbortSignal queue eviction + hidden-tab LOW pausing
 * - GET in-flight deduplication + short-TTL memo (poisoned CF/HTML protection)
 */

export const NET_PRIORITY = {
  CRITICAL: 0,
  HIGH: 1,
  NORMAL: 2,
  LOW: 3,
} as const;

export type NetPriority = (typeof NET_PRIORITY)[keyof typeof NET_PRIORITY];

const BUCKET_LIMITS: Record<string, number> = {
  local_media: 4,
  pan115: 2,
  javdb: 3,
  dmm: 4,
  cdn_meta: 3,
  ext_probe: 3,
  default: 4,
};

const COOLDOWN_BUCKETS = new Set(['pan115', 'dmm', 'javdb']);

const MEMO_EXCLUDE = [
  'webapi.115.com',
  '115.com/proapi',
  'proapi.115.com',
  '115.com/web/lixian',
  '115.com/api/video/m3u8',
  '115.com/?ct=offline',
  '115vod.com',
  'clouddownload.115.com',
  '/api/115/',
  '/api/media/',
  '/api/player/',
  '/api/status',
  '/api/health',
];

const MEMO_MAX = 120;
const MEMO_TTL = 5 * 60 * 1000;
const MEMO_DMM_TTL = 2 * 60 * 1000;

interface QueueItem {
  key: string | null;
  worker: () => Promise<unknown>;
  priority: NetPriority;
  pauseWhenHidden: boolean;
  signal: AbortSignal | null;
  tries: number;
  maxTries: number;
  seq: number;
  cancelled: boolean;
  settled: boolean;
  retryTimer: ReturnType<typeof setTimeout> | null;
  resolve: (v: unknown) => void;
  reject: (e: unknown) => void;
  onAbort: (() => void) | null;
  cleanup: () => void;
  cancel: () => void;
}

interface BucketState {
  name: string;
  limit: number;
  active: number;
  queue: QueueItem[];
  wakeTimer: ReturnType<typeof setTimeout> | null;
}

const buckets = new Map<string, BucketState>();
const pendingKeys = new Map<string, Promise<unknown>>();
const cooldowns: Record<string, number> = Object.create(null);
const memoCache = new Map<string, { t: number; resp: GMResponse }>();
const inFlightGets = new Map<string, { subs: SubEntry[]; done: boolean; raw: GMAbortable | null }>();

interface SubEntry {
  load?: (r: GMResponse) => void;
  error?: (e: unknown) => void;
  timeout?: () => void;
  abort?: () => void;
  cancelled: boolean;
}

let seqCounter = 0;
const tabId = `tab_${Math.random().toString(36).slice(2, 10)}_${Date.now().toString(36)}`;
let bc: BroadcastChannel | null = null;

try {
  if (typeof BroadcastChannel === 'function') {
    bc = new BroadcastChannel('jf_net_coord_v1');
    bc.onmessage = (ev: MessageEvent) => {
      const msg = ev?.data as { tabId?: string; type?: string; bucket?: string; until?: number } | undefined;
      if (!msg || msg.tabId === tabId) return;
      if (msg.type === 'bucket-cooldown' && msg.bucket && typeof msg.until === 'number' && msg.until > Date.now()) {
        const prev = cooldowns[msg.bucket] || 0;
        if (msg.until > prev) {
          cooldowns[msg.bucket] = msg.until;
          scheduleWake(msg.bucket, msg.until - Date.now() + 20);
        }
      }
    };
  }
} catch {
  bc = null;
}

function isHidden(): boolean {
  try {
    return typeof document !== 'undefined' && Boolean(document.hidden);
  } catch {
    return false;
  }
}

function makeAbortError(): Error {
  const err = new Error('aborted');
  err.name = 'AbortError';
  return err;
}

export function inferBucket(url: string, explicit?: string): string {
  if (explicit && Object.prototype.hasOwnProperty.call(BUCKET_LIMITS, explicit)) return explicit;
  const u = String(url || '').toLowerCase();
  if (!u) return 'default';
  if (/(?:^|\/\/|\.)(?:webapi\.|proapi\.|vod\.|clouddownload\.)?115(?:vod)?\.com\b/.test(u)) return 'pan115';
  if (/javdb\w*\.com\b|jdforrepam\.com\b/.test(u)) return 'javdb';
  if (/(?:^|\/\/|\.)(?:www\.|api\.|tencc3001\.|cc3001\.)?dmm\.(?:co\.jp|com)\b/.test(u)) return 'dmm';
  if (/jsdelivr\.net|githubusercontent\.com/.test(u)) return 'cdn_meta';
  if (/translate(?:-pa)?\.googleapis\.com|javspyl|subtitlecat/.test(u)) return 'ext_probe';
  if (/\/\/(?:localhost|127\.0\.0\.1|192\.168\.|10\.|172\.(?:1[6-9]|2\d|3[01])\.)|\.local\b|\/emby\/|\/items\?/i.test(u)) {
    return 'local_media';
  }
  return 'default';
}

function getBucket(name: string): BucketState {
  const key = Object.prototype.hasOwnProperty.call(BUCKET_LIMITS, name) ? name : 'default';
  let st = buckets.get(key);
  if (!st) {
    st = { name: key, limit: BUCKET_LIMITS[key], active: 0, queue: [], wakeTimer: null };
    buckets.set(key, st);
  }
  return st;
}

function scheduleWake(bucket: string, delayMs: number): void {
  const st = getBucket(bucket);
  if (st.wakeTimer) clearTimeout(st.wakeTimer);
  st.wakeTimer = setTimeout(() => {
    st.wakeTimer = null;
    pump(bucket);
  }, Math.max(20, Math.min(delayMs || 1000, 60000)));
}

export function triggerNetCooldown(bucket: string, ms: number): void {
  if (!COOLDOWN_BUCKETS.has(bucket)) return;
  const dur = Math.max(1000, Math.min(Number(ms) || 12000, 30000));
  const until = Date.now() + dur;
  const prev = cooldowns[bucket] || 0;
  if (until > prev) cooldowns[bucket] = until;
  try {
    bc?.postMessage({ type: 'bucket-cooldown', tabId, bucket, until });
  } catch {
    // ignore
  }
  scheduleWake(bucket, dur + 20);
}

function pickNextIndex(st: BucketState): number {
  const hidden = isHidden();
  const now = Date.now();
  const coolUntil = cooldowns[st.name] || 0;
  const cooling = coolUntil > now;
  let bestIdx = -1;
  let bestPri = 999;
  let bestSeq = Infinity;
  for (let i = 0; i < st.queue.length; i++) {
    const item = st.queue[i];
    if (item.cancelled) continue;
    if (hidden && (item.priority >= NET_PRIORITY.LOW || item.pauseWhenHidden)) continue;
    if (cooling && item.priority > NET_PRIORITY.CRITICAL) continue;
    if (item.priority < bestPri || (item.priority === bestPri && item.seq < bestSeq)) {
      bestPri = item.priority;
      bestSeq = item.seq;
      bestIdx = i;
    }
  }
  if (bestIdx < 0 && cooling) {
    scheduleWake(st.name, coolUntil - now + 20);
  }
  return bestIdx;
}

function pump(bucketName?: string): void {
  const list = bucketName ? [getBucket(bucketName)] : Array.from(buckets.values());
  for (const st of list) {
    while (st.active < st.limit && st.queue.length > 0) {
      const idx = pickNextIndex(st);
      if (idx < 0) break;
      const [item] = st.queue.splice(idx, 1);
      if (!item || item.cancelled) continue;
      st.active++;
      const release = () => {
        st.active = Math.max(0, st.active - 1);
        pump(st.name);
      };
      let p: Promise<unknown>;
      try {
        item.tries++;
        p = Promise.resolve().then(() => item.worker());
      } catch (err) {
        p = Promise.reject(err);
      }
      p.then(
        (v) => {
          if (item.settled) {
            release();
            return;
          }
          item.settled = true;
          item.cleanup();
          if (item.key) pendingKeys.delete(item.key);
          item.resolve(v);
          release();
        },
        (err: { name?: string; status?: number; message?: string }) => {
          const msg = err?.message || String(err);
          const aborted = err?.name === 'AbortError' || msg === 'aborted' || Boolean(item.signal?.aborted);
          const isRate =
            err?.status === 429 ||
            err?.status === 503 ||
            /\bHTTP\s*(?:429|503)\b|Rate limit|Too Many/i.test(msg);
          if (!aborted && !item.cancelled && item.tries < item.maxTries && isRate) {
            if (COOLDOWN_BUCKETS.has(st.name)) {
              triggerNetCooldown(st.name, item.tries === 1 ? 10000 : 20000);
            }
            const delay = Math.round(800 * item.tries + Math.random() * 400);
            release();
            item.retryTimer = setTimeout(() => {
              item.retryTimer = null;
              if (item.cancelled || item.settled) return;
              st.queue.push(item);
              pump(st.name);
            }, delay);
            return;
          }
          if (!item.settled) {
            item.settled = true;
            item.cleanup();
            if (item.key) pendingKeys.delete(item.key);
            item.reject(err);
          }
          release();
        },
      );
    }
  }
}

try {
  if (typeof document !== 'undefined') {
    document.addEventListener('visibilitychange', () => {
      if (!isHidden()) pump();
    });
  }
} catch {
  // ignore
}

export interface NetRunOptions {
  url?: string;
  bucket?: string;
  priority?: NetPriority;
  pauseWhenHidden?: boolean;
  maxTries?: number;
  signal?: AbortSignal | null;
}

export function netRun<T>(key: string | null, worker: () => Promise<T>, opt: NetRunOptions = {}): Promise<T> {
  const signal = opt.signal || null;
  if (signal?.aborted) return Promise.reject(makeAbortError());
  if (key && !signal && pendingKeys.has(key)) {
    return pendingKeys.get(key) as Promise<T>;
  }
  const bucketName = inferBucket(opt.url || key || '', opt.bucket);
  const priority = opt.priority ?? NET_PRIORITY.NORMAL;
  const pauseWhenHidden = opt.pauseWhenHidden ?? priority >= NET_PRIORITY.LOW;
  const maxTries = opt.maxTries ?? 2;
  const st = getBucket(bucketName);

  const p = new Promise<T>((resolve, reject) => {
    const item: QueueItem = {
      key,
      worker: worker as () => Promise<unknown>,
      priority,
      pauseWhenHidden,
      signal,
      tries: 0,
      maxTries,
      seq: ++seqCounter,
      cancelled: false,
      settled: false,
      retryTimer: null,
      resolve: resolve as (v: unknown) => void,
      reject,
      onAbort: null,
      cleanup() {
        if (item.retryTimer) {
          clearTimeout(item.retryTimer);
          item.retryTimer = null;
        }
        if (item.signal && item.onAbort) {
          try {
            item.signal.removeEventListener('abort', item.onAbort);
          } catch {
            // ignore
          }
          item.onAbort = null;
        }
      },
      cancel() {
        if (item.cancelled || item.settled) return;
        item.cancelled = true;
        item.settled = true;
        item.cleanup();
        const qi = st.queue.indexOf(item);
        if (qi >= 0) st.queue.splice(qi, 1);
        if (item.key) pendingKeys.delete(item.key);
        item.reject(makeAbortError());
      },
    };
    if (signal) {
      item.onAbort = () => item.cancel();
      try {
        signal.addEventListener('abort', item.onAbort, { once: true });
      } catch {
        // ignore
      }
    }
    st.queue.push(item);
    pump(bucketName);
  });

  if (key && !signal) {
    pendingKeys.set(key, p as Promise<unknown>);
    p.then(
      () => {},
      () => {},
    );
  }
  return p;
}

export function isPoisonedResponse(url: string, resp: GMResponse | undefined): boolean {
  if (!resp) return true;
  const txt = String(resp.responseText || '').slice(0, 4096);
  if (!txt) return false;
  if (/cf-browser-verification|Just a moment\.\.\.|\/cdn-cgi\/challenge-platform|Attention Required!\s*\|\s*Cloudflare/i.test(txt)) {
    return true;
  }
  if (/dmm\.(?:co\.jp|com)/i.test(url)) {
    if (txt.includes('このサービスはお住まいの地域からは') || txt.includes('お住まいの地域ではご利用いただけません')) {
      return true;
    }
    if (url.includes('api.dmm.com/affiliate/v3/ItemList') && /^\s*<(?:!doctype|html)/i.test(txt)) {
      return true;
    }
  }
  return false;
}

function headerSig(headers?: Record<string, string>): string {
  if (!headers) return '';
  const picked: string[] = [];
  for (const k of Object.keys(headers)) {
    const kl = k.toLowerCase();
    if (
      kl === 'range' ||
      kl === 'authorization' ||
      kl === 'x-emby-token' ||
      kl === 'jdsignature' ||
      kl === 'user-agent' ||
      kl === 'accept'
    ) {
      picked.push(`${kl}:${String(headers[k] || '').slice(0, kl === 'user-agent' ? 256 : 64)}`);
    }
  }
  return picked.length ? `|${picked.sort().join('|')}` : '';
}

export function isExcludedFromMemo(url: string): boolean {
  return MEMO_EXCLUDE.some((part) => url.includes(part));
}

export interface GmReqOptions extends GMRequestDetails {
  bucket?: string;
  priority?: NetPriority;
  pauseWhenHidden?: boolean;
  bypassCache?: boolean;
  signal?: AbortSignal | null;
  maxTries?: number;
}

export function gmXhrRaw(details: GMRequestDetails): GMAbortable {
  if (typeof GM_xmlhttpRequest === 'function') {
    return GM_xmlhttpRequest(details);
  }
  const ctrl = typeof AbortController === 'function' ? new AbortController() : null;
  const timer =
    details.timeout && details.timeout > 0
      ? setTimeout(() => {
          ctrl?.abort();
          details.ontimeout?.();
        }, details.timeout)
      : null;
  fetch(details.url, {
    method: details.method || 'GET',
    headers: details.headers,
    body: details.data as BodyInit | undefined,
    credentials: details.anonymous ? 'omit' : 'include',
    signal: ctrl?.signal,
  })
    .then(async (resp) => {
      const asBin = details.responseType === 'blob' || details.responseType === 'arraybuffer';
      const bodyVal =
        details.responseType === 'arraybuffer'
          ? await resp.arrayBuffer()
          : details.responseType === 'blob'
            ? await resp.blob()
            : await resp.text();
      if (timer) clearTimeout(timer);
      details.onload?.({
        status: resp.status,
        statusText: resp.statusText,
        responseText: asBin ? '' : String(bodyVal),
        response: bodyVal,
        finalUrl: resp.url || details.url,
      });
    })
    .catch((err) => {
      if (timer) clearTimeout(timer);
      details.onerror?.(err);
    });
  return {
    abort() {
      if (timer) clearTimeout(timer);
      ctrl?.abort();
    },
  };
}

export function gmReq(opt: GmReqOptions): Promise<GMResponse> {
  const method = String(opt.method || 'GET').toUpperCase();
  const rType = String(opt.responseType || '').toLowerCase();
  const hdr = headerSig(opt.headers);
  const isRange = hdr.includes('range:');
  const isBinary = rType === 'blob' || rType === 'arraybuffer';
  const excluded = isBinary || isRange || isExcludedFromMemo(opt.url);
  const bypass = opt.bypassCache === true;
  const canMemo = method === 'GET' && !excluded && !bypass && !opt.signal;
  const memoKey = canMemo
    ? `${method} ${opt.url}${rType ? `[${rType}]` : ''}${opt.anonymous ? '|anon:1' : ''}${hdr}`
    : null;

  if (memoKey) {
    const ttl = /dmm\.(?:co\.jp|com)/i.test(opt.url) ? MEMO_DMM_TTL : MEMO_TTL;
    const hit = memoCache.get(memoKey);
    if (hit && Date.now() - hit.t < ttl) {
      return Promise.resolve(hit.resp);
    }
  }

  const runOnce = () =>
    new Promise<GMResponse>((resolve, reject) => {
      let settled = false;
      let handle: GMAbortable | null = null;
      const timeoutMs = opt.timeout && opt.timeout > 0 ? opt.timeout : 15000;
      const timer = setTimeout(() => {
        if (settled) return;
        settled = true;
        try {
          handle?.abort();
        } catch {
          // ignore
        }
        reject(new Error('timeout'));
      }, timeoutMs + 500);

      const onAbort = () => {
        if (settled) return;
        settled = true;
        clearTimeout(timer);
        try {
          handle?.abort();
        } catch {
          // ignore
        }
        reject(makeAbortError());
      };

      if (opt.signal?.aborted) {
        onAbort();
        return;
      }
      opt.signal?.addEventListener('abort', onAbort, { once: true });

      const finish = (ok: boolean, val: GMResponse | Error) => {
        if (settled) return;
        settled = true;
        clearTimeout(timer);
        if (opt.signal) opt.signal.removeEventListener('abort', onAbort);
        if (ok) resolve(val as GMResponse);
        else reject(val);
      };

      const doReq = () => {
        handle = gmXhrRaw({
          method,
          url: opt.url,
          headers: opt.headers,
          data: opt.data,
          responseType: opt.responseType,
          timeout: timeoutMs,
          anonymous: opt.anonymous,
          nocache: opt.nocache,
          redirect: opt.redirect,
          overrideMimeType: opt.overrideMimeType,
          onload: (resp) => {
            if (memoKey && resp.status >= 200 && resp.status < 300 && !isPoisonedResponse(opt.url, resp)) {
              memoCache.set(memoKey, { t: Date.now(), resp });
              if (memoCache.size > MEMO_MAX) {
                const oldest = memoCache.keys().next().value;
                if (oldest !== undefined) memoCache.delete(oldest);
              }
            }
            finish(true, resp);
          },
          onerror: (err) => finish(false, err instanceof Error ? err : new Error('network_error')),
          ontimeout: () => finish(false, new Error('timeout')),
          onabort: () => finish(false, makeAbortError()),
        });
      };

      if (memoKey) {
        let entry = inFlightGets.get(memoKey);
        const sub: SubEntry = {
          load: (r) => finish(true, r),
          error: (e) => finish(false, e instanceof Error ? e : new Error('network_error')),
          timeout: () => finish(false, new Error('timeout')),
          abort: () => finish(false, makeAbortError()),
          cancelled: false,
        };
        if (entry) {
          entry.subs.push(sub);
          return;
        }
        entry = { subs: [sub], done: false, raw: null };
        inFlightGets.set(memoKey, entry);
        const fanout = (kind: 'load' | 'error' | 'timeout' | 'abort', payload?: GMResponse | unknown) => {
          if (!entry || entry.done) return;
          entry.done = true;
          inFlightGets.delete(memoKey);
          if (kind === 'load') {
            const resp = payload as GMResponse;
            if (resp.status >= 200 && resp.status < 300 && !isPoisonedResponse(opt.url, resp)) {
              memoCache.set(memoKey, { t: Date.now(), resp });
              if (memoCache.size > MEMO_MAX) {
                const oldest = memoCache.keys().next().value;
                if (oldest !== undefined) memoCache.delete(oldest);
              }
            }
          }
          for (const s of entry.subs) {
            if (s.cancelled) continue;
            if (kind === 'load') s.load?.(payload as GMResponse);
            else if (kind === 'error') s.error?.(payload);
            else if (kind === 'timeout') s.timeout?.();
            else s.abort?.();
          }
        };
        entry.raw = gmXhrRaw({
          method,
          url: opt.url,
          headers: opt.headers,
          data: opt.data,
          responseType: opt.responseType,
          timeout: timeoutMs,
          anonymous: opt.anonymous,
          nocache: opt.nocache,
          redirect: opt.redirect,
          overrideMimeType: opt.overrideMimeType,
          onload: (r) => fanout('load', r),
          onerror: (e) => fanout('error', e),
          ontimeout: () => fanout('timeout'),
          onabort: () => fanout('abort'),
        });
        handle = {
          abort() {
            sub.cancelled = true;
            if (entry && !entry.done && entry.subs.every((s) => s.cancelled)) {
              entry.done = true;
              inFlightGets.delete(memoKey);
              entry.raw?.abort();
            }
          },
        };
      } else {
        doReq();
      }
    });

  return netRun(memoKey, runOnce, {
    url: opt.url,
    bucket: opt.bucket,
    priority: opt.priority,
    pauseWhenHidden: opt.pauseWhenHidden,
    signal: opt.signal,
    maxTries: opt.maxTries ?? 1,
  });
}

export function clearNetMemo(): void {
  memoCache.clear();
}
