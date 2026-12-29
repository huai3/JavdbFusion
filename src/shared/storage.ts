/**
 * Unified GM_* sandbox storage layer with one-time migration from legacy localStorage keys.
 * Secrets (companion token, API keys, app auth token) are strictly kept in GM_* only.
 */

export type ThemeMode = 'auto' | 'dark' | 'light';

export const STORE_KEYS = {
  theme: 'jf_theme_mode',
  translateOrig: 'jf_block_javdb_translate',
  translateGoogle: 'jf_translate_title',
  infiniteScroll: 'jf_infinite_scroll',
  ratingFilterEnabled: 'jf_rating_filter_enabled',
  ratingSort: 'jf_rating_sort',
  ratingMin: 'jf_rating_min',
  vipBypass: 'jf_vip_bypass',
  appAuth: 'jhs_appAuthorization',
  lastJavdbOrigin: 'jf_last_javdb_origin',
  ltxEnabled: 'jf_ltx_enabled',
  ltxFilterOn: 'jf_ltx_filter_on',
  ltxIndex: 'jf_ltx_index_v1',
  ltxDiscovered: 'jf_ltx_discovered_v1',
  migratedV8: 'jf_v8_migrated',
} as const;

export function gmGet<T>(key: string, fallback: T): T {
  try {
    if (typeof GM_getValue === 'function') {
      const val = GM_getValue<T>(key, fallback);
      return val === undefined ? fallback : val;
    }
  } catch {
    // ignore sandbox error
  }
  return fallback;
}

export function gmSet(key: string, value: unknown): void {
  try {
    if (typeof GM_setValue === 'function') {
      GM_setValue(key, value);
    }
  } catch {
    // ignore sandbox error
  }
}

export function gmGetJson<T>(key: string, fallback: T): T {
  const raw = gmGet<unknown>(key, null);
  if (raw === null || raw === undefined || raw === '') return fallback;
  if (typeof raw === 'string') {
    try {
      return JSON.parse(raw) as T;
    } catch {
      return fallback;
    }
  }
  return raw as T;
}

export function gmSetJson(key: string, value: unknown): void {
  try {
    gmSet(key, JSON.stringify(value));
  } catch {
    // ignore stringify error
  }
}

export function migrateLegacyStorage(): void {
  if (gmGet<boolean>(STORE_KEYS.migratedV8, false) === true) return;
  try {
    // Migrate sensitive app auth token out of localStorage if present.
    const lsAuth = localStorage.getItem('jhs_appAuthorization') || localStorage.getItem('jb_appAuthorization');
    if (lsAuth && !gmGet<string>(STORE_KEYS.appAuth, '')) {
      gmSet(STORE_KEYS.appAuth, lsAuth);
      try {
        localStorage.removeItem('jhs_appAuthorization');
      } catch {
        // ignore
      }
    }

    // Migrate old theme mode.
    const oldDark = localStorage.getItem('javdbEmbyColorMode') || localStorage.getItem('jf_theme');
    if (oldDark === 'light' || oldDark === 'dark' || oldDark === 'auto') {
      gmSet(STORE_KEYS.theme, oldDark);
    }

    // Migrate old plugin toggles.
    const mapBool = (lsKey: string, gmKey: string) => {
      const v = localStorage.getItem(lsKey);
      if (v === '1' || v === 'true') gmSet(gmKey, true);
      else if (v === '0' || v === 'false') gmSet(gmKey, false);
    };
    mapBool('javdb_plugin_blockJavdbTranslate', STORE_KEYS.translateOrig);
    mapBool('javdb_plugin_translate', STORE_KEYS.translateGoogle);
    mapBool('javdb_plugin_infiniteScroll', STORE_KEYS.infiniteScroll);
    mapBool('javdb_plugin_ratingHeatmap', STORE_KEYS.ratingFilterEnabled);
    mapBool('javdb_plugin_reviewListInfinite', STORE_KEYS.vipBypass);
  } catch {
    // ignore localStorage access failure
  }
  gmSet(STORE_KEYS.migratedV8, true);
}

export function getThemeMode(): ThemeMode {
  const mode = String(gmGet<string>(STORE_KEYS.theme, 'auto') || 'auto');
  if (mode === 'dark' || mode === 'light') return mode;
  return 'auto';
}

export function setThemeMode(mode: ThemeMode): void {
  gmSet(STORE_KEYS.theme, mode);
}

export function isLightResolved(mode?: ThemeMode): boolean {
  const m = mode || getThemeMode();
  if (m === 'light') return true;
  if (m === 'dark') return false;
  try {
    return typeof window !== 'undefined' && Boolean(window.matchMedia?.('(prefers-color-scheme: light)').matches);
  } catch {
    return false;
  }
}

export function applyThemeClass(root?: HTMLElement | null): void {
  const target = root || (typeof document !== 'undefined' ? document.documentElement : null);
  if (!target) return;
  const light = isLightResolved();
  target.classList.toggle('jf-light', light);
  target.classList.toggle('jf-dark', !light);
}

export function getBoolPref(key: string, defaultVal: boolean): boolean {
  const v = gmGet<unknown>(key, defaultVal);
  if (typeof v === 'boolean') return v;
  if (v === '1' || v === 'true') return true;
  if (v === '0' || v === 'false') return false;
  return defaultVal;
}

export function setBoolPref(key: string, value: boolean): void {
  gmSet(key, Boolean(value));
}

export function copyText(text: string): void {
  const s = String(text ?? '');
  try {
    if (typeof GM_setClipboard === 'function') {
      GM_setClipboard(s);
      return;
    }
  } catch {
    // fallback below
  }
  try {
    if (navigator.clipboard?.writeText) {
      navigator.clipboard.writeText(s).catch(() => {});
      return;
    }
  } catch {
    // fallback below
  }
  try {
    const ta = document.createElement('textarea');
    ta.value = s;
    ta.style.cssText = 'position:fixed;top:-9999px;left:-9999px;opacity:0;';
    document.body.appendChild(ta);
    ta.select();
    document.execCommand('copy');
    ta.remove();
  } catch {
    // ignore
  }
}
