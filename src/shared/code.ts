/**
 * Shared movie code parsing, normalization, and boundary-safe matching.
 * Rules are kept 1:1 aligned with Go companion internal/pan115/{index,search}.go.
 */

const IGNORE_PREFIX = new Set([
  'FULLHD', 'FHD', 'UHD', 'H264', 'H265', 'X264', 'X265',
  'HEVC', '1080P', '720P', '2160P', '4K', 'PART', 'CD',
  'DISC', '10BIT', 'MP4', 'MKV', 'AVI', 'WMV', 'AAC',
  'CHS', 'CHT', 'SUB', 'VER',
]);

const RE_SITE_PREFIX = /^[a-z0-9.-]+@/i;
const RE_FC2 = /FC2[-\s_]?(?:PPV)?[-\s_]?(\d{5,9})/i;
const RE_HEYZO = /HEYZO[-_\s]?(\d{3,5})/i;
const RE_UNCENSOR = /(?:PACOPACOMAMA|1PONDO|CARIBBEANCOM|CARIB)?[-_\s]*(\d{6})([-_])(\d{2,3})(?:[^0-9]|$)/i;
const RE_MGSTAGE = /(?:^|[^A-Z0-9])(\d{2,4}[A-Z]{2,10})[-_\s]?(\d{2,6})(?=[^0-9]|$)/gi;
const RE_ALPHANUM = /(?:^|[^A-Z0-9])([A-Z]{2,15})[-_\s]([A-Z]{1,2}\d{2,10})(?=[^0-9]|$)/gi;
const RE_STANDARD = /(?:^|[^A-Z0-9])([A-Z]{2,10}|[A-Z]\d{2})[-_\s](\d{2,6})(?:[-_](\d{1,3}))?(?=[^0-9]|$)/gi;
const RE_COMPACT = /(?:^|[^A-Z0-9])([A-Z]{2,10})(\d{3,6})(?=[^0-9]|$)/gi;
const RE_ED2K_NAME = /^ed2k:\/\/\|file\|([^|]+)\|/i;
const RE_NON_ALNUM = /[^A-Z0-9]/g;

export function normalizeCode(raw: string | null | undefined): string {
  const s = String(raw || '').trim();
  if (!s) return '';
  let upper = s.replace(/\s+/g, '-').toUpperCase();
  upper = upper.replace(/^FC2[-_]?PPV[-_]?/i, 'FC2-');

  const unc = upper.match(RE_UNCENSOR);
  if (unc) return `${unc[1]}${unc[2]}${unc[3]}`;

  const compact = upper.match(/^([A-Z]{2,10})(\d{3,6})$/);
  if (compact) {
    let digits = compact[2].replace(/^0+/, '');
    if (digits.length < 3) {
      digits = compact[2];
      while (digits.length > 3 && digits.startsWith('0')) {
        digits = digits.slice(1);
      }
    }
    return `${compact[1]}-${digits}`;
  }

  const trimmed = upper.match(/^([A-Z0-9]{2,15}[-_]\d{2,9})/);
  if (trimmed) return trimmed[1];
  return upper;
}

export function extractCodeFromText(raw: string | null | undefined): string {
  let s = String(raw || '').trim();
  if (!s) return '';
  const atMatch = s.match(RE_SITE_PREFIX);
  if (atMatch && atMatch[0].length < 36) {
    s = s.slice(atMatch[0].length);
  }
  s = s.replace(/\.[a-z0-9]{2,5}$/i, '');

  const fc2 = s.match(RE_FC2);
  if (fc2) return normalizeCode(`FC2-PPV-${fc2[1]}`);

  const heyzo = s.match(RE_HEYZO);
  if (heyzo) return normalizeCode(`HEYZO-${heyzo[1]}`);

  const unc = s.match(RE_UNCENSOR);
  if (unc) return normalizeCode(`${unc[1]}${unc[2]}${unc[3]}`);

  for (const m of s.matchAll(RE_MGSTAGE)) {
    const pref = m[1].toUpperCase();
    if (IGNORE_PREFIX.has(pref)) continue;
    if (pref.endsWith('P') && pref.length >= 4 && /^\d/.test(pref)) continue;
    return normalizeCode(`${pref}-${m[2]}`);
  }

  for (const m of s.matchAll(RE_ALPHANUM)) {
    const pref = m[1].toUpperCase();
    if (IGNORE_PREFIX.has(pref)) continue;
    return normalizeCode(`${pref}-${m[2]}`);
  }

  for (const m of s.matchAll(RE_STANDARD)) {
    const pref = m[1].toUpperCase();
    if (IGNORE_PREFIX.has(pref)) continue;
    if (m[3]) return normalizeCode(`${pref}-${m[2]}-${m[3]}`);
    return normalizeCode(`${pref}-${m[2]}`);
  }

  for (const m of s.matchAll(RE_COMPACT)) {
    const pref = m[1].toUpperCase();
    if (IGNORE_PREFIX.has(pref)) continue;
    return normalizeCode(`${pref}${m[2]}`);
  }

  return '';
}

function unescapeLoose(value: string): string {
  try {
    return decodeURIComponent(value.replace(/\+/g, ' '));
  } catch {
    return value;
  }
}

export function extractCodeFromLink(link: string | null | undefined): string {
  const raw = String(link || '').trim();
  if (!raw) return '';
  const ed2k = raw.match(RE_ED2K_NAME);
  if (ed2k) {
    return extractCodeFromText(unescapeLoose(ed2k[1]));
  }
  if (/^magnet:\?/i.test(raw)) {
    try {
      const u = new URL(raw);
      const dn = u.searchParams.get('dn') || '';
      if (dn) return extractCodeFromText(unescapeLoose(dn));
    } catch {
      const dnMatch = raw.match(/[?&]dn=([^&]+)/i);
      if (dnMatch) return extractCodeFromText(unescapeLoose(dnMatch[1]));
    }
  }
  return '';
}

function matchCompactBoundary(haystack: string, needle: string): boolean {
  if (!haystack || !needle) return false;
  let idx = 0;
  while (idx < haystack.length) {
    const pos = haystack.indexOf(needle, idx);
    if (pos < 0) return false;
    const end = pos + needle.length;
    const leftDigit = pos > 0 && haystack[pos - 1] >= '0' && haystack[pos - 1] <= '9';
    const rightDigit = end < haystack.length && haystack[end] >= '0' && haystack[end] <= '9';
    const needleStartsDigit = needle[0] >= '0' && needle[0] <= '9';
    if (!rightDigit && !(leftDigit && needleStartsDigit)) {
      return true;
    }
    idx = pos + 1;
  }
  return false;
}

export function matchesMovieCode(text: string | null | undefined, targetCode: string | null | undefined): boolean {
  const norm = normalizeCode(targetCode);
  if (!text || !norm) return false;
  const compactName = String(text).toUpperCase().replace(RE_NON_ALNUM, '');
  const cleanCode = norm.replace(RE_NON_ALNUM, '');
  if (matchCompactBoundary(compactName, cleanCode)) return true;
  if (norm.startsWith('FC2-')) {
    const digits = norm.slice(4).replace(RE_NON_ALNUM, '');
    if (digits && matchCompactBoundary(compactName, `FC2PPV${digits}`)) return true;
  }
  return false;
}

export function buildTryCodes(code: string | null | undefined): string[] {
  const norm = normalizeCode(code);
  if (!norm) return [];
  const out = new Set<string>([norm]);
  const m = norm.match(/^([A-Z0-9]+)-(\d+)$/);
  if (m) {
    const [, prefix, num] = m;
    out.add(`${prefix}${num}`);
    out.add(`${prefix}-${num.padStart(3, '0')}`);
    out.add(`${prefix}-${num.padStart(5, '0')}`);
    out.add(`${prefix}${num.padStart(5, '0')}`);
    const stripped = num.replace(/^0+(?=\d)/, '');
    if (stripped !== num) {
      out.add(`${prefix}-${stripped}`);
      out.add(`${prefix}${stripped}`);
    }
  }
  if (norm.startsWith('FC2-')) {
    const d = norm.slice(4);
    out.add(`FC2-PPV-${d}`);
    out.add(`FC2PPV-${d}`);
    out.add(`FC2PPV${d}`);
  }
  return Array.from(out);
}
