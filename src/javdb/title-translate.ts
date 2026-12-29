/**
 * [E3] Restore original Japanese title + optional Google Translate Chinese subtitle.
 */

import { gmReq, NET_PRIORITY } from '../shared/net';
import { getBoolPref, STORE_KEYS } from '../shared/storage';

export function isBlockJavdbTranslateEnabled(): boolean {
  return getBoolPref(STORE_KEYS.translateOrig, true);
}

export function isGoogleTranslateEnabled(): boolean {
  return getBoolPref(STORE_KEYS.translateGoogle, true);
}

export function extractOriginalTitle(doc: Document = document): string {
  const originEl = doc.querySelector<HTMLElement>('.title .origin-title, .video-detail .origin-title');
  if (originEl?.textContent?.trim()) return originEl.textContent.trim();
  const titleEl = doc.querySelector<HTMLElement>('.video-detail h2.title strong.current-title, h2.title .current-title');
  return titleEl?.textContent?.trim() || '';
}

export function applyBlockJavdbTranslate(doc: Document = document): void {
  if (!isBlockJavdbTranslateEnabled()) return;
  try {
    const titleEl = doc.querySelector<HTMLElement>('.video-detail h2.title');
    const originEl = titleEl?.querySelector<HTMLElement>('.origin-title');
    const curEl = titleEl?.querySelector<HTMLElement>('.current-title');
    if (originEl?.textContent?.trim() && curEl) {
      const orig = originEl.textContent.trim();
      if (curEl.textContent?.trim() !== orig) {
        curEl.textContent = orig;
      }
      originEl.style.display = 'none';
    }
  } catch {
    // ignore
  }
}

export async function translateToZhCN(text: string): Promise<string> {
  const q = String(text || '').trim();
  if (!q || !isGoogleTranslateEnabled()) return '';
  try {
    const url = `https://translate.googleapis.com/translate_a/single?client=gtx&sl=auto&tl=zh-CN&dt=t&q=${encodeURIComponent(q)}`;
    const resp = await gmReq({
      url,
      timeout: 8000,
      bucket: 'ext_probe',
      priority: NET_PRIORITY.LOW,
    });
    if (resp.status < 200 || resp.status >= 300) return '';
    const data = JSON.parse(resp.responseText || '[]') as Array<Array<[string]>>;
    if (!Array.isArray(data?.[0])) return '';
    return data[0].map((seg) => seg?.[0] || '').join('').trim();
  } catch {
    return '';
  }
}
