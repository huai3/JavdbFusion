/**
 * [F8 Retained] Non-VIP restriction bypass:
 * - Safe post-DOMContentLoaded /plans redirect bypass (never touches real VIP users).
 * - Pure-JS MD5 signed mobile API client (jdforrepam.com/api) for reviews/lists fallback.
 * - Mobile auth token stored strictly in GM_* sandbox (STORE_KEYS.appAuth).
 */

import { clearSkinBoot } from './boot';
import { gmReq, NET_PRIORITY } from '../shared/net';
import { getBoolPref, gmGet, gmSet, STORE_KEYS } from '../shared/storage';

const API_BASE = 'https://jdforrepam.com/api';
const SALT =
  '71cf27bb3c0bcdf207b64abecddc970098c7421ee7203b9cdae54478478a199e7d5a6e1a57691123c1a931c057842fb73ba3b3c83bcd69c17ccf174081e3d8aa';

let sigCache: { val: string; ts: number } | null = null;

export function isVipBypassEnabled(): boolean {
  return getBoolPref(STORE_KEYS.vipBypass, false);
}

export function isJavdbVipUser(): boolean {
  try {
    if (document.querySelector('.navbar .is-vip, .user-profile .is-vip, [title*="VIP"], .tag.is-warning')) {
      const txt = document.body?.textContent || '';
      if (/VIP\s*到期|尊貴會員|VIP\s*有效|已開通\s*VIP/i.test(txt)) return true;
    }
    const navbar = document.querySelector('nav.navbar, #jf-account-menu');
    if (navbar && /VIP/i.test(navbar.textContent || '') && !/開通\s*VIP|升級\s*VIP|Buy\s*VIP/i.test(navbar.textContent || '')) {
      return true;
    }
  } catch {
    // ignore
  }
  return false;
}

export function maybeBypassPlansRedirect(): boolean {
  if (!location.pathname.startsWith('/plans')) return false;
  try {
    if (!isVipBypassEnabled() || isJavdbVipUser()) return false;
    const refAndSearch = `${document.referrer || ''} ${location.search || ''}`;
    if (!/\/rankings\/(?:top|playback)|top|playback/i.test(refAndSearch)) return false;
    const isTop = location.href.includes('top') || (document.referrer || '').includes('top');
    const target = isTop
      ? '/advanced_search?handleTop=1&handleType=all&type_value=&page=1'
      : '/advanced_search?handlePlayback=1&period=daily';
    clearSkinBoot();
    location.replace(target);
    return true;
  } catch {
    return false;
  }
}

export function coreMd5(input: string): string {
  const utf8 = unescape(encodeURIComponent(input));
  const words: number[] = [];
  for (let i = 0; i < utf8.length; i++) {
    words[i >> 2] = (words[i >> 2] || 0) | (utf8.charCodeAt(i) << ((i % 4) * 8));
  }
  const bitLen = utf8.length * 8;
  words[bitLen >> 5] = (words[bitLen >> 5] || 0) | (0x80 << (bitLen % 32));
  const totalWords = (((bitLen + 64) >>> 9) << 4) + 14;
  while (words.length <= totalWords + 1) words.push(0);
  words[totalWords] = bitLen;

  const rl = (x: number, n: number) => (x << n) | (x >>> (32 - n));
  const add = (x: number, y: number) => {
    const lsw = (x & 0xffff) + (y & 0xffff);
    const msw = (x >> 16) + (y >> 16) + (lsw >> 16);
    return (msw << 16) | (lsw & 0xffff);
  };
  const cmn = (q: number, a: number, b: number, x: number, s: number, t: number) =>
    add(rl(add(add(a, q), add(x, t)), s), b);
  const ff = (a: number, b: number, c: number, d: number, x: number, s: number, t: number) =>
    cmn((b & c) | (~b & d), a, b, x, s, t);
  const gg = (a: number, b: number, c: number, d: number, x: number, s: number, t: number) =>
    cmn((b & d) | (c & ~d), a, b, x, s, t);
  const hh = (a: number, b: number, c: number, d: number, x: number, s: number, t: number) =>
    cmn(b ^ c ^ d, a, b, x, s, t);
  const ii = (a: number, b: number, c: number, d: number, x: number, s: number, t: number) =>
    cmn(c ^ (b | ~d), a, b, x, s, t);

  let a = 1732584193;
  let b = -271733879;
  let c = -1732584194;
  let d = 271733878;

  for (let i = 0; i < words.length; i += 16) {
    const [oa, ob, oc, od] = [a, b, c, d];
    a = ff(a, b, c, d, words[i + 0], 7, -680876936);
    d = ff(d, a, b, c, words[i + 1], 12, -389564586);
    c = ff(c, d, a, b, words[i + 2], 17, 606105819);
    b = ff(b, c, d, a, words[i + 3], 22, -1044525330);
    a = ff(a, b, c, d, words[i + 4], 7, -176418897);
    d = ff(d, a, b, c, words[i + 5], 12, 1200080426);
    c = ff(c, d, a, b, words[i + 6], 17, -1473231341);
    b = ff(b, c, d, a, words[i + 7], 22, -45705983);
    a = ff(a, b, c, d, words[i + 8], 7, 1770035416);
    d = ff(d, a, b, c, words[i + 9], 12, -1958414417);
    c = ff(c, d, a, b, words[i + 10], 17, -42063);
    b = ff(b, c, d, a, words[i + 11], 22, -1990404162);
    a = ff(a, b, c, d, words[i + 12], 7, 1804603682);
    d = ff(d, a, b, c, words[i + 13], 12, -40341101);
    c = ff(c, d, a, b, words[i + 14], 17, -1502002290);
    b = ff(b, c, d, a, words[i + 15], 22, 1236535329);

    a = gg(a, b, c, d, words[i + 1], 5, -165796510);
    d = gg(d, a, b, c, words[i + 6], 9, -1069501632);
    c = gg(c, d, a, b, words[i + 11], 14, 643717713);
    b = gg(b, c, d, a, words[i + 0], 20, -373897302);
    a = gg(a, b, c, d, words[i + 5], 5, -701558691);
    d = gg(d, a, b, c, words[i + 10], 9, 38016083);
    c = gg(c, d, a, b, words[i + 15], 14, -660478335);
    b = gg(b, c, d, a, words[i + 4], 20, -405537848);
    a = gg(a, b, c, d, words[i + 9], 5, 568446438);
    d = gg(d, a, b, c, words[i + 14], 9, -1019803690);
    c = gg(c, d, a, b, words[i + 3], 14, -187363961);
    b = gg(b, c, d, a, words[i + 8], 20, 1163531501);
    a = gg(a, b, c, d, words[i + 13], 5, -1444681467);
    d = gg(d, a, b, c, words[i + 2], 9, -51403784);
    c = gg(c, d, a, b, words[i + 7], 14, 1735328473);
    b = gg(b, c, d, a, words[i + 12], 20, -1926607734);

    a = hh(a, b, c, d, words[i + 5], 4, -378558);
    d = hh(d, a, b, c, words[i + 8], 11, -2022574463);
    c = hh(c, d, a, b, words[i + 11], 16, 1839030562);
    b = hh(b, c, d, a, words[i + 14], 23, -35309556);
    a = hh(a, b, c, d, words[i + 1], 4, -1530992060);
    d = hh(d, a, b, c, words[i + 4], 11, 1272893353);
    c = hh(c, d, a, b, words[i + 7], 16, -155497632);
    b = hh(b, c, d, a, words[i + 10], 23, -1094730640);
    a = hh(a, b, c, d, words[i + 13], 4, 681279174);
    d = hh(d, a, b, c, words[i + 0], 11, -358537222);
    c = hh(c, d, a, b, words[i + 3], 16, -722521979);
    b = hh(b, c, d, a, words[i + 6], 23, 76029189);
    a = hh(a, b, c, d, words[i + 9], 4, -640364487);
    d = hh(d, a, b, c, words[i + 12], 11, -421815835);
    c = hh(c, d, a, b, words[i + 15], 16, 530742520);
    b = hh(b, c, d, a, words[i + 2], 23, -995338651);

    a = ii(a, b, c, d, words[i + 0], 6, -198630844);
    d = ii(d, a, b, c, words[i + 7], 10, 1126891415);
    c = ii(c, d, a, b, words[i + 14], 15, -1416354905);
    b = ii(b, c, d, a, words[i + 5], 21, -57434055);
    a = ii(a, b, c, d, words[i + 12], 6, 1700485571);
    d = ii(d, a, b, c, words[i + 3], 10, -1894986606);
    c = ii(c, d, a, b, words[i + 10], 15, -1051523);
    b = ii(b, c, d, a, words[i + 1], 21, -2054922799);
    a = ii(a, b, c, d, words[i + 8], 6, 1873313359);
    d = ii(d, a, b, c, words[i + 15], 10, -30611744);
    c = ii(c, d, a, b, words[i + 6], 15, -1560198380);
    b = ii(b, c, d, a, words[i + 13], 21, 1309151649);
    a = ii(a, b, c, d, words[i + 4], 6, -145523070);
    d = ii(d, a, b, c, words[i + 11], 10, -1120210379);
    c = ii(c, d, a, b, words[i + 2], 15, 718787259);
    b = ii(b, c, d, a, words[i + 9], 21, -343485551);

    a = add(a, oa);
    b = add(b, ob);
    c = add(c, oc);
    d = add(d, od);
  }
  const toHex = (n: number) =>
    [0, 8, 16, 24]
      .map((s) => ((n >>> s) & 0xff).toString(16).padStart(2, '0'))
      .join('');
  return toHex(a) + toHex(b) + toHex(c) + toHex(d);
}

export function getJdSignature(): string {
  const now = Math.floor(Date.now() / 1000);
  if (sigCache && now - sigCache.ts <= 300) return sigCache.val;
  const sig = `${now}.lpw6vgqzsp.${coreMd5(`${now}${SALT}`)}`;
  sigCache = { val: sig, ts: now };
  return sig;
}

export function getMobileToken(): string {
  return String(gmGet<string>(STORE_KEYS.appAuth, '') || '').trim();
}

export function setMobileToken(token: string): void {
  gmSet(STORE_KEYS.appAuth, String(token || '').trim());
}

export async function fetchMobileApi<T = unknown>(path: string): Promise<T | null> {
  const headers: Record<string, string> = {
    Accept: 'application/json',
    jdsignature: getJdSignature(),
  };
  const tok = getMobileToken();
  if (tok) headers.Authorization = tok;
  const resp = await gmReq({
    url: `${API_BASE}${path}`,
    headers,
    timeout: 12000,
    bucket: 'javdb',
    priority: NET_PRIORITY.NORMAL,
    anonymous: true,
  });
  if (resp.status < 200 || resp.status >= 300) return null;
  try {
    return JSON.parse(resp.responseText || '{}') as T;
  } catch {
    return null;
  }
}
