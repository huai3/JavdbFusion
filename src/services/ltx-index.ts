/**
 * [D3] LTX tag index (/tags?c7=390) + cross-site discovered LTX library (jf_ltx_discovered_v1).
 * Shared between JAVDB and ltxlib.dpdns.org via GM_* storage.
 */

import { normalizeCode } from '../shared/code';
import { gmGetJson, gmSetJson, getBoolPref, setBoolPref, STORE_KEYS } from '../shared/storage';
import { gmReq, NET_PRIORITY } from '../shared/net';

const LTX_TAG_PATH = '/tags?c7=390';
const LTX_INDEX_TTL = 7 * 24 * 60 * 60 * 1000;
const LTX_DISCOVERED_MAX = 2000;

interface LtxIndexRaw {
  ts: number;
  ids: string[];
  codes: string[];
}

interface LtxDiscoveredRecord {
  code: string;
  slug: string;
  count: number;
  ts: number;
}

interface LtxDiscoveredDB {
  items: Record<string, LtxDiscoveredRecord>;
}

let indexCache: { ts: number; ids: Set<string>; codes: Set<string> } | null = null;
let discoveredCache: LtxDiscoveredDB | null = null;

function normLtxCode(v: unknown): string {
  return normalizeCode(String(v || '')) || String(v || '').replace(/\s+/g, '').toUpperCase();
}

export function isLtxEnabled(): boolean {
  return getBoolPref(STORE_KEYS.ltxEnabled, true);
}

export function isLtxFilterOn(): boolean {
  return getBoolPref(STORE_KEYS.ltxFilterOn, false);
}

export function setLtxFilterOn(on: boolean): void {
  setBoolPref(STORE_KEYS.ltxFilterOn, on);
}

export function readLtxDiscovered(): LtxDiscoveredDB {
  if (discoveredCache) return discoveredCache;
  const raw = gmGetJson<LtxDiscoveredDB | null>(STORE_KEYS.ltxDiscovered, null);
  discoveredCache = raw && typeof raw === 'object' && raw.items && typeof raw.items === 'object' ? { items: raw.items } : { items: {} };
  return discoveredCache;
}

export function recordLtxDiscovered(slug: string, code: string, count: number): boolean {
  const n = Math.max(0, Math.floor(Number(count) || 0));
  const s = String(slug || '').trim();
  const c = normLtxCode(code);
  if (n <= 0 || (!s && !c)) return false;
  const db = readLtxDiscovered();
  const key = s || c;
  const prev = db.items[key];
  const now = Date.now();
  if (prev && prev.count === n && now - (prev.ts || 0) < 10 * 60 * 1000) return false;
  db.items[key] = { code: c, slug: s, count: n, ts: now };
  const keys = Object.keys(db.items);
  if (keys.length > LTX_DISCOVERED_MAX) {
    keys.sort((a, b) => (db.items[a].ts || 0) - (db.items[b].ts || 0));
    for (const drop of keys.slice(0, keys.length - LTX_DISCOVERED_MAX)) {
      delete db.items[drop];
    }
  }
  gmSetJson(STORE_KEYS.ltxDiscovered, db);
  return true;
}

export function batchRecordLtxDiscovered(records: Array<{ slug: string; code: string; count?: number }>): void {
  if (!records.length) return;
  const db = readLtxDiscovered();
  const now = Date.now();
  let changed = false;
  for (const rec of records) {
    const s = String(rec.slug || '').trim();
    const c = normLtxCode(rec.code);
    const n = Math.max(1, Math.floor(Number(rec.count || 1)));
    if (!s && !c) continue;
    const key = s || c;
    const prev = db.items[key];
    if (!prev || prev.code !== c || prev.slug !== s || prev.count < n) {
      db.items[key] = { code: c || prev?.code || '', slug: s || prev?.slug || '', count: Math.max(n, prev?.count || 0), ts: now };
      changed = true;
    }
  }
  if (!changed) return;
  const keys = Object.keys(db.items);
  if (keys.length > LTX_DISCOVERED_MAX) {
    keys.sort((a, b) => (db.items[a].ts || 0) - (db.items[b].ts || 0));
    for (const drop of keys.slice(0, keys.length - LTX_DISCOVERED_MAX)) delete db.items[drop];
  }
  gmSetJson(STORE_KEYS.ltxDiscovered, db);
}

export function readLtxIndex() {
  if (indexCache) return indexCache;
  const raw = gmGetJson<LtxIndexRaw | null>(STORE_KEYS.ltxIndex, null);
  if (!raw || !Array.isArray(raw.ids)) return null;
  indexCache = {
    ts: Number(raw.ts || 0),
    ids: new Set(raw.ids),
    codes: new Set((raw.codes || []).map(normLtxCode)),
  };
  return indexCache;
}

export function isLtxIndexStale(): boolean {
  const idx = readLtxIndex();
  return !idx || !idx.ts || Date.now() - idx.ts > LTX_INDEX_TTL;
}

export function matchLtxItem(slug: string, code: string): { hit: boolean; official: boolean; discoveredCount: number } {
  const idx = readLtxIndex();
  const s = String(slug || '').trim();
  const c = normLtxCode(code);
  const official = Boolean(idx && ((s && idx.ids.has(s)) || (c && idx.codes.has(c))));
  const db = readLtxDiscovered().items;
  let disc = (s && db[s]) || (c && db[c]) || null;
  if (!disc && c) {
    for (const k of Object.keys(db)) {
      if (db[k].count > 0 && normLtxCode(db[k].code) === c) {
        disc = db[k];
        break;
      }
    }
  }
  const discoveredCount = disc?.count || 0;
  return { hit: official || discoveredCount > 0, official, discoveredCount };
}

export async function syncLtxIndex(maxPages = 20, onProgress?: (page: number, total: number) => void): Promise<number> {
  const ids = new Set<string>();
  const codes = new Set<string>();
  const origin = location.origin;

  for (let page = 1; page <= maxPages; page++) {
    const url = `${origin}${LTX_TAG_PATH}&page=${page}`;
    const resp = await gmReq({
      url,
      timeout: 15_000,
      bucket: 'javdb',
      priority: NET_PRIORITY.LOW,
      bypassCache: page === 1,
    });
    if (resp.status < 200 || resp.status >= 300) break;
    const doc = new DOMParser().parseFromString(resp.responseText || '', 'text/html');
    const items = doc.querySelectorAll('.movie-list .item');
    if (!items.length) break;
    items.forEach((it) => {
      const a = it.querySelector('a.box[href*="/v/"], a[href*="/v/"]');
      const href = a?.getAttribute('href') || '';
      const sm = href.match(/\/v\/([^/?#]+)/);
      if (sm) ids.add(decodeURIComponent(sm[1]));
      const codeEl = it.querySelector('.video-title strong, .video-number');
      const code = normLtxCode(codeEl?.textContent || '');
      if (code) codes.add(code);
    });
    onProgress?.(page, ids.size);
    const hasNext = Boolean(doc.querySelector('a.pagination-next[href]:not(.is-disabled)'));
    if (!hasNext) break;
  }

  if (ids.size > 0 || codes.size > 0) {
    const payload: LtxIndexRaw = { ts: Date.now(), ids: Array.from(ids), codes: Array.from(codes) };
    gmSetJson(STORE_KEYS.ltxIndex, payload);
    indexCache = { ts: payload.ts, ids, codes };
  }
  return ids.size;
}
