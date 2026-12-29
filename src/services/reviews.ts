/**
 * [E1] True chronological web review fetcher + magnet/ed2k/LTX parser + F8 mobile API fallback.
 * Strictly deduplicates concurrent fetches (even when onProgress is passed) to avoid HTTP 429 bursts.
 */

import { fetchMobileApi, isVipBypassEnabled } from '../core/vip-bypass';
import { memCacheSetCapped } from '../shared/dom';
import { gmReq, NET_PRIORITY } from '../shared/net';

export interface ReviewItem {
  id: string;
  author: string;
  date: string;
  likes: number;
  score: string;
  content: string;
  magnets: string[];
  ed2ks: string[];
  isLtx: boolean;
}

export interface ReviewFetchResult {
  items: ReviewItem[];
  partial: boolean;
  totalPages: number;
}

export function isLtxText(text: string): boolean {
  return /(?:^|[^A-Z0-9])(?:FHD|UHD|HD|4K)?L(?:TX|XT)(?:HD|4K|FHD)?(?:[^A-Z0-9]|$)/i.test(String(text || ''));
}

export function extractLinksFromText(text: string): { magnets: string[]; ed2ks: string[] } {
  const s = String(text || '');
  const magnets = new Set<string>();
  const ed2ks = new Set<string>();

  for (const m of s.matchAll(/magnet:\?[^\s"'<>]+/gi)) {
    magnets.add(m[0]);
  }
  for (const m of s.matchAll(/ed2k:\/\/\|file\|[^|\s"'<>]+\|\d+\|[0-9a-f]{32}\|\/?/gi)) {
    ed2ks.add(m[0].endsWith('/') ? m[0] : `${m[0]}/`);
  }
  // Bare 40-char hex infohash detection.
  for (const m of s.matchAll(/(?<![0-9a-fA-F])([0-9a-fA-F]{40})(?![0-9a-fA-F])/g)) {
    const hash = m[1].toLowerCase();
    // Skip obvious repeated dummy strings.
    if (/^(.)\1+$/.test(hash)) continue;
    magnets.add(`magnet:?xt=urn:btih:${hash}`);
  }
  return { magnets: Array.from(magnets), ed2ks: Array.from(ed2ks) };
}

function parseReviewHtml(html: string): { items: ReviewItem[]; maxPage: number } {
  const doc = new DOMParser().parseFromString(html || '', 'text/html');
  const items: ReviewItem[] = [];
  doc.querySelectorAll('.review-item').forEach((el) => {
    const idAttr =
      el.getAttribute('data-review-id') ||
      el.id.replace(/\D+/g, '') ||
      el.querySelector('a[href*="/reviews/"]')?.getAttribute('href')?.match(/(\d+)/)?.[1] ||
      '';
    const titleEl = el.querySelector('.review-title');
    const author = titleEl?.querySelector('a, strong')?.textContent?.trim() || '';
    const dateMatch = (titleEl?.textContent || el.textContent || '').match(/\d{4}-\d{2}-\d{2}/);
    const date = dateMatch ? dateMatch[0] : '';
    const likesTxt = el.querySelector('.like-count, .likes, [data-count]')?.textContent?.trim() || '0';
    const likes = parseInt(likesTxt.replace(/\D+/g, ''), 10) || 0;
    const scoreEl = el.querySelector('.score-stars');
    const score = scoreEl ? String(scoreEl.querySelectorAll('.is-full, .icon-star').length || '') : '';
    const content = el.querySelector('.content')?.textContent?.trim() || '';
    const { magnets, ed2ks } = extractLinksFromText(content);
    const isLtx = isLtxText(content);
    items.push({ id: idAttr || `${date}-${author}-${content.slice(0, 16)}`, author, date, likes, score, content, magnets, ed2ks, isLtx });
  });

  let maxPage = 1;
  doc.querySelectorAll('.pagination-list a, a.pagination-link').forEach((a) => {
    const n = parseInt((a.textContent || '').trim(), 10);
    if (Number.isFinite(n) && n > maxPage) maxPage = n;
  });
  return { items, maxPage };
}

export function sortReviews(items: ReviewItem[], mode: 'newest' | 'hottest' | 'native'): ReviewItem[] {
  const arr = items.slice();
  if (mode === 'newest') {
    arr.sort((a, b) => {
      if (a.date !== b.date) return b.date.localeCompare(a.date);
      const idA = parseInt(a.id, 10) || 0;
      const idB = parseInt(b.id, 10) || 0;
      return idB - idA;
    });
  } else if (mode === 'hottest') {
    arr.sort((a, b) => b.likes - a.likes || b.date.localeCompare(a.date));
  }
  return arr;
}

const cache = new Map<string, { ts: number; data: ReviewFetchResult }>();
const inflight = new Map<string, { promise: Promise<ReviewFetchResult>; listeners: Set<(r: ReviewFetchResult) => void> }>();
const CACHE_TTL = 5 * 60_000;

export async function fetchAllWebReviews(
  slug: string,
  opts: { maxPages?: number; onProgress?: (r: ReviewFetchResult) => void; bypassCache?: boolean } = {},
): Promise<ReviewFetchResult> {
  const key = slug.trim();
  if (!key) return { items: [], partial: false, totalPages: 0 };

  if (!opts.bypassCache) {
    const hit = cache.get(key);
    if (hit && Date.now() - hit.ts < CACHE_TTL) return hit.data;
  }

  const running = inflight.get(key);
  if (running) {
    if (opts.onProgress) running.listeners.add(opts.onProgress);
    return running.promise;
  }

  const listeners = new Set<(r: ReviewFetchResult) => void>();
  if (opts.onProgress) listeners.add(opts.onProgress);
  const emit = (r: ReviewFetchResult) => {
    for (const fn of listeners) {
      try {
        fn(r);
      } catch {
        // ignore
      }
    }
  };

  const maxCap = Math.max(1, Math.min(opts.maxPages ?? 6, 12));

  const promise = (async (): Promise<ReviewFetchResult> => {
    const seen = new Map<string, ReviewItem>();
    let partial = false;
    let totalPages = 1;

    try {
      const firstUrl = `${location.origin}/v/${encodeURIComponent(key)}/reviews/lastest?page=1`;
      const firstResp = await gmReq({ url: firstUrl, timeout: 10_000, bucket: 'javdb', priority: NET_PRIORITY.NORMAL });
      if (firstResp.status >= 200 && firstResp.status < 300) {
        const parsed = parseReviewHtml(firstResp.responseText);
        totalPages = Math.min(parsed.maxPage, maxCap);
        for (const it of parsed.items) seen.set(it.id, it);
        emit({ items: Array.from(seen.values()), partial: totalPages > 1, totalPages });
      } else {
        partial = true;
      }
    } catch {
      partial = true;
    }

    // 2-way concurrent fetch for remaining pages to stay gentle against HTTP 429.
    if (totalPages > 1) {
      const pages: number[] = [];
      for (let p = 2; p <= totalPages; p++) pages.push(p);
      let cursor = 0;
      const worker = async () => {
        while (cursor < pages.length) {
          const p = pages[cursor++];
          try {
            const resp = await gmReq({
              url: `${location.origin}/v/${encodeURIComponent(key)}/reviews/lastest?page=${p}`,
              timeout: 10_000,
              bucket: 'javdb',
              priority: NET_PRIORITY.LOW,
            });
            if (resp.status >= 200 && resp.status < 300) {
              const parsed = parseReviewHtml(resp.responseText);
              for (const it of parsed.items) {
                if (!seen.has(it.id)) seen.set(it.id, it);
              }
              emit({ items: Array.from(seen.values()), partial: true, totalPages });
            } else {
              partial = true;
            }
          } catch {
            partial = true;
          }
        }
      };
      await Promise.all([worker(), worker()]);
    }

    // Optional F8 mobile API fallback when web reviews return empty and bypass is enabled.
    if (seen.size === 0 && isVipBypassEnabled()) {
      const mob = await fetchMobileApi<{ data?: { reviews?: Array<{ id?: number; content?: string; created_at?: string; likes_count?: number; user?: { username?: string } }> } }>(
        `/v1/movies/${encodeURIComponent(key)}/reviews?sort_by=recently&limit=20&page=1`,
      );
      for (const r of mob?.data?.reviews || []) {
        const content = String(r.content || '');
        const { magnets, ed2ks } = extractLinksFromText(content);
        const item: ReviewItem = {
          id: String(r.id || Math.random()),
          author: String(r.user?.username || ''),
          date: String(r.created_at || '').slice(0, 10),
          likes: Number(r.likes_count || 0),
          score: '',
          content,
          magnets,
          ed2ks,
          isLtx: isLtxText(content),
        };
        seen.set(item.id, item);
      }
      if (seen.size > 0) partial = false;
    }

    const result: ReviewFetchResult = { items: Array.from(seen.values()), partial, totalPages };
    if (!partial || result.items.length > 0) {
      memCacheSetCapped(cache, key, { ts: Date.now(), data: result }, 60);
    }
    return result;
  })().finally(() => {
    inflight.delete(key);
  });

  inflight.set(key, { promise, listeners });
  return promise;
}
