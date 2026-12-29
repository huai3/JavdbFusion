/**
 * Emby / Jellyfin multi-server index sync, O(1) local lookup, and jump links.
 * Reuses legacy GM keys (jf_servers, jf_index_*, jf_cache_*) for seamless migration.
 */

import { buildTryCodes, extractCodeFromText, normalizeCode } from '../shared/code';
import { memCacheSetCapped, safeHref } from '../shared/dom';
import { gmReq, NET_PRIORITY } from '../shared/net';
import { gmGetJson, gmSetJson } from '../shared/storage';

export interface MediaServer {
  id: string;
  name: string;
  type: 'emby' | 'jellyfin';
  baseUrl: string;
  apiKey: string;
  serverId?: string;
  enabled?: boolean;
  jumpMode?: 'search' | 'custom';
  customTemplate?: string;
}

export interface MediaHit {
  server: MediaServer;
  id: string;
  serverId: string;
  url: string;
  names: string[];
}

export interface LocalMediaLookup {
  hit: boolean;
  server: MediaServer;
  url: string;
  names: string[];
}

const SERVERS_KEY = 'jf_servers';
const INDEX_TTL = 60 * 60 * 1000;
const CACHE_TTL = 24 * 60 * 60 * 1000;

interface IndexBlob {
  ts: number;
  entries: Record<string, { id: string; sid?: string }>;
}

const parsedIndexes = new Map<string, { ts: number; entries: Record<string, { id: string; sid?: string }>; compact: Record<string, { id: string; sid?: string }> }>();
const parsedCaches = new Map<string, Record<string, { id: string; sid?: string; ts: number }>>();
const checkInflight = new Map<string, Promise<{ hit: boolean; id?: string; sid?: string }>>();

export function getServers(): MediaServer[] {
  const list = gmGetJson<MediaServer[]>(SERVERS_KEY, []);
  if (!Array.isArray(list)) return [];
  return list.filter((s) => s && s.id && s.baseUrl && s.apiKey);
}

export function getEnabledServers(): MediaServer[] {
  return getServers().filter((s) => s.enabled !== false);
}

export function saveServers(list: MediaServer[]): void {
  gmSetJson(SERVERS_KEY, list);
  parsedIndexes.clear();
  parsedCaches.clear();
}

function apiUrl(s: MediaServer, path: string): string {
  const base = s.baseUrl.replace(/\/+$/, '');
  return base + (s.type === 'emby' ? '/emby' : '') + path;
}

function serverHeaders(s: MediaServer): Record<string, string> {
  const headers: Record<string, string> = { Accept: 'application/json' };
  if (s.type === 'jellyfin') {
    headers.Authorization = `MediaBrowser Client="JavdbFusion", Device="Browser", DeviceId="javdbfusion", Version="2.0.0", Token="${String(s.apiKey || '').replace(/"/g, '')}"`;
  } else {
    headers['X-Emby-Token'] = s.apiKey;
  }
  return headers;
}

function indexKey(s: MediaServer): string {
  return `jf_index_${s.id}`;
}

function cacheKey(s: MediaServer): string {
  return `jf_cache_${s.id}`;
}

function getIndexLookup(s: MediaServer) {
  if (parsedIndexes.has(s.id)) return parsedIndexes.get(s.id)!;
  const blob = gmGetJson<IndexBlob | null>(indexKey(s), null);
  const compact: Record<string, { id: string; sid?: string }> = Object.create(null);
  const entries = blob?.entries || {};
  for (const k of Object.keys(entries)) {
    const ck = k.replace(/[-_]/g, '');
    if (!compact[ck]) compact[ck] = entries[k];
  }
  const obj = { ts: blob?.ts || 0, entries, compact };
  parsedIndexes.set(s.id, obj);
  return obj;
}

function getCacheLookup(s: MediaServer) {
  if (parsedCaches.has(s.id)) return parsedCaches.get(s.id)!;
  const blob = gmGetJson<Record<string, { id: string; sid?: string; ts: number }>>(cacheKey(s), {});
  parsedCaches.set(s.id, blob && typeof blob === 'object' ? blob : {});
  return parsedCaches.get(s.id)!;
}

function writeCache(s: MediaServer, data: Record<string, { id: string; sid?: string; ts: number }>): void {
  const now = Date.now();
  const keys = Object.keys(data).filter((k) => data[k] && (!data[k].ts || now - data[k].ts < CACHE_TTL));
  let out: Record<string, { id: string; sid?: string; ts: number }> = {};
  if (keys.length > 1500) {
    keys.sort((a, b) => (data[b].ts || 0) - (data[a].ts || 0));
    for (const k of keys.slice(0, 1500)) out[k] = data[k];
  } else {
    for (const k of keys) out[k] = data[k];
  }
  parsedCaches.set(s.id, out);
  gmSetJson(cacheKey(s), out);
}

export function buildJumpUrl(s: MediaServer, code: string, item?: { Id?: string; ServerId?: string } | null): string {
  const base = s.baseUrl.replace(/\/+$/, '');
  const isJf = s.type === 'jellyfin';
  let raw = '';
  if (item?.Id) {
    const sid = item.ServerId || s.serverId || '';
    const sidParam = sid ? `&serverId=${encodeURIComponent(sid)}` : '';
    const idEnc = encodeURIComponent(item.Id);
    raw = isJf ? `${base}/web/index.html#/details?id=${idEnc}${sidParam}` : `${base}/web/index.html#!/item?id=${idEnc}${sidParam}`;
  } else if (s.jumpMode === 'custom' && s.customTemplate) {
    raw = s.customTemplate.replace(/\{code\}/g, encodeURIComponent(code));
  } else {
    raw = isJf
      ? `${base}/web/index.html#/search?q=${encodeURIComponent(code)}`
      : `${base}/web/index.html#!/search.html?q=${encodeURIComponent(code)}`;
  }
  return safeHref(raw, '#');
}

export function lookupMediaLocal(code: string): LocalMediaLookup | null {
  const servers = getEnabledServers();
  if (!servers.length) return null;
  const norm = normalizeCode(code);
  if (!norm) return null;
  const aliases = buildTryCodes(norm).map(normalizeCode);
  const compact = norm.replace(/[-_]/g, '');
  const matched: MediaServer[] = [];
  let firstHit: { s: MediaServer; id: string; sid: string } | null = null;

  for (const s of servers) {
    const idx = getIndexLookup(s);
    let ent = idx.entries[norm];
    if (!ent) {
      for (const a of aliases) {
        if (idx.entries[a]) {
          ent = idx.entries[a];
          break;
        }
      }
    }
    if (!ent) ent = idx.compact[compact];
    if (!ent) {
      const cached = getCacheLookup(s)[norm];
      if (cached && cached.id && Date.now() - cached.ts < CACHE_TTL) {
        ent = { id: cached.id, sid: cached.sid };
      }
    }
    if (ent?.id) {
      matched.push(s);
      if (!firstHit) firstHit = { s, id: ent.id, sid: ent.sid || s.serverId || '' };
    }
  }

  if (firstHit) {
    return {
      hit: true,
      server: firstHit.s,
      url: buildJumpUrl(firstHit.s, norm, { Id: firstHit.id, ServerId: firstHit.sid }),
      names: matched.map((s) => s.name || s.type),
    };
  }
  return {
    hit: false,
    server: servers[0],
    url: buildJumpUrl(servers[0], norm, null),
    names: [],
  };
}

export async function testServer(s: MediaServer): Promise<{ ok: boolean; name?: string; version?: string; serverId?: string; error?: string }> {
  try {
    const resp = await gmReq({
      url: apiUrl(s, '/System/Info'),
      headers: serverHeaders(s),
      timeout: 10_000,
      bucket: 'local_media',
      priority: NET_PRIORITY.HIGH,
      bypassCache: true,
    });
    if (resp.status < 200 || resp.status >= 300) {
      return { ok: false, error: `HTTP ${resp.status}${resp.status === 401 ? '（API Key 无效）' : ''}` };
    }
    const info = JSON.parse(resp.responseText || '{}') as { ServerName?: string; Version?: string; Id?: string };
    return { ok: true, name: info.ServerName || '', version: info.Version || '', serverId: info.Id || '' };
  } catch (err) {
    return { ok: false, error: err instanceof Error ? err.message : '连接失败' };
  }
}

export async function syncMediaIndex(s: MediaServer, onProgress?: (done: number, total: number) => void): Promise<number> {
  const pageSize = 2000;
  let start = 0;
  let total = Infinity;
  const entries: Record<string, { id: string; sid?: string }> = {};

  while (start < total) {
    const url = apiUrl(
      s,
      `/Items?Recursive=true&IncludeItemTypes=Movie&Fields=Name,OriginalTitle,Path&StartIndex=${start}&Limit=${pageSize}&SortBy=SortName`,
    );
    const resp = await gmReq({
      url,
      headers: serverHeaders(s),
      timeout: 60_000,
      bucket: 'local_media',
      priority: NET_PRIORITY.NORMAL,
      bypassCache: true,
    });
    if (resp.status < 200 || resp.status >= 300) {
      throw new Error(`索引同步失败（HTTP ${resp.status}）`);
    }
    const data = JSON.parse(resp.responseText || '{}') as {
      Items?: Array<{ Id: string; ServerId?: string; Name?: string; OriginalTitle?: string; Path?: string }>;
      TotalRecordCount?: number;
    };
    if (!Array.isArray(data.Items)) {
      throw new Error('索引响应缺少 Items 数组，已保留旧索引');
    }
    total = typeof data.TotalRecordCount === 'number' ? data.TotalRecordCount : start + data.Items.length;
    for (const it of data.Items) {
      for (const src of [it.Name, it.OriginalTitle, it.Path]) {
        const code = extractCodeFromText(src || '');
        if (code) entries[normalizeCode(code)] = { id: it.Id, sid: it.ServerId || s.serverId || '' };
      }
    }
    start += data.Items.length;
    onProgress?.(Math.min(start, total), total);
    if (!data.Items.length) break;
  }

  gmSetJson(indexKey(s), { ts: Date.now(), entries });
  parsedIndexes.delete(s.id);
  return Object.keys(entries).length;
}

export async function searchMediaApi(s: MediaServer, code: string): Promise<{ Id: string; ServerId?: string; Name?: string } | null> {
  const norm = normalizeCode(code);
  const candidates = buildTryCodes(norm);
  for (const c of candidates) {
    try {
      const resp = await gmReq({
        url: apiUrl(s, `/Items?Recursive=true&IncludeItemTypes=Movie&SearchTerm=${encodeURIComponent(c)}&Fields=Name,Id,ServerId&Limit=20`),
        headers: serverHeaders(s),
        timeout: 10_000,
        bucket: 'local_media',
        priority: NET_PRIORITY.NORMAL,
      });
      if (resp.status < 200 || resp.status >= 300) continue;
      const data = JSON.parse(resp.responseText || '{}') as { Items?: Array<{ Id: string; ServerId?: string; Name?: string }> };
      const items = data.Items || [];
      for (const it of items) {
        if (normalizeCode(extractCodeFromText(it.Name || '')) === norm) return it;
      }
    } catch {
      // try next alias
    }
  }
  return null;
}

const lazyLookupMemo = new Map<string, LocalMediaLookup | false>();

export async function checkMediaExists(code: string): Promise<LocalMediaLookup | null> {
  const norm = normalizeCode(code);
  if (!norm) return null;
  const local = lookupMediaLocal(norm);
  if (local?.hit) return local;
  const servers = getEnabledServers();
  if (!servers.length) return null;

  const memoHit = lazyLookupMemo.get(norm);
  if (memoHit !== undefined) return memoHit || local;

  for (const s of servers) {
    const idx = getIndexLookup(s);
    if (idx.ts && Date.now() - idx.ts < INDEX_TTL && idx.entries[norm]) {
      return {
        hit: true,
        server: s,
        url: buildJumpUrl(s, norm, { Id: idx.entries[norm].id, ServerId: idx.entries[norm].sid || s.serverId }),
        names: [s.name || s.type],
      };
    }
    const key = `${s.id}|${norm}`;
    let p = checkInflight.get(key);
    if (!p) {
      p = searchMediaApi(s, norm)
        .then((item) => {
          if (item?.Id) {
            const c = getCacheLookup(s);
            c[norm] = { id: item.Id, sid: item.ServerId || s.serverId || '', ts: Date.now() };
            writeCache(s, c);
            return { hit: true, id: item.Id, sid: item.ServerId || s.serverId || '' };
          }
          return { hit: false };
        })
        .finally(() => checkInflight.delete(key));
      checkInflight.set(key, p);
    }
    const res = await p;
    if (res.hit && res.id) {
      const hitObj: LocalMediaLookup = {
        hit: true,
        server: s,
        url: buildJumpUrl(s, norm, { Id: res.id, ServerId: res.sid }),
        names: [s.name || s.type],
      };
      memCacheSetCapped(lazyLookupMemo, norm, hitObj, 1000);
      return hitObj;
    }
  }
  memCacheSetCapped(lazyLookupMemo, norm, false, 1000);
  return local;
}
