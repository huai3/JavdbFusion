export function escapeHtml(s: unknown): string {
  return String(s ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

export function safeHref(url: unknown, fallback = '#'): string {
  if (typeof url !== 'string') return fallback;
  const clean = url.trim();
  if (!clean || /^\s*(?:javascript|vbscript|data):/i.test(clean)) return fallback;
  if (/^(?:https?:\/\/|\/|#|magnet:|ed2k:\/\/|iina:\/\/|mpv:\/\/|vlc:\/\/|infuse:\/\/|potplayer:\/\/)/i.test(clean)) {
    return clean;
  }
  return fallback;
}

export function safeImgUrl(u: unknown): string {
  const s = String(u ?? '').trim();
  if (!s) return '';
  return /%[0-9a-f]{2}/i.test(s) ? s : encodeURI(s);
}

export function safeCssUrl(u: unknown): string {
  const enc = safeImgUrl(u);
  if (!enc) return '';
  return enc.replace(/['"()\\]/g, (ch) => `\\${ch}`);
}

export function formatBytes(bytes: number | string | null | undefined): string {
  const b = Number(bytes || 0);
  if (!Number.isFinite(b) || b <= 0) return '0 B';
  if (b >= 1073741824) return `${(b / 1073741824).toFixed(2).replace(/\.00$/, '')} GB`;
  if (b >= 1048576) return `${Math.round(b / 1048576)} MB`;
  if (b >= 1024) return `${Math.round(b / 1024)} KB`;
  return `${Math.round(b)} B`;
}

export function debounce<T extends (...args: never[]) => void>(fn: T, ms: number): (...args: Parameters<T>) => void {
  let timer: ReturnType<typeof setTimeout> | null = null;
  return (...args: Parameters<T>) => {
    if (timer) clearTimeout(timer);
    timer = setTimeout(() => {
      timer = null;
      fn(...args);
    }, ms);
  };
}

export function injectStyle(id: string, cssText: string): HTMLStyleElement | null {
  if (typeof document === 'undefined') return null;
  let el = document.getElementById(id) as HTMLStyleElement | null;
  if (el) return el;
  el = document.createElement('style');
  el.id = id;
  el.textContent = cssText;
  (document.head || document.documentElement).appendChild(el);
  return el;
}

let toastTimer: ReturnType<typeof setTimeout> | null = null;

export function showToast(message: string, ok = true, durationMs = 2800): void {
  if (typeof document === 'undefined' || !document.body) return;
  let el = document.getElementById('jf-toast');
  if (!el) {
    el = document.createElement('div');
    el.id = 'jf-toast';
    el.setAttribute('role', 'status');
    document.body.appendChild(el);
  }
  el.className = `jf-toast is-show ${ok ? 'is-ok' : 'is-err'}`;
  el.textContent = message;
  if (toastTimer) clearTimeout(toastTimer);
  toastTimer = setTimeout(() => {
    el?.classList.remove('is-show');
  }, durationMs);
}

export function memCacheSetCapped<K, V>(map: Map<K, V>, key: K, val: V, maxSize = 500): void {
  map.set(key, val);
  if (map.size > maxSize) {
    const oldest = map.keys().next().value;
    if (oldest !== undefined) map.delete(oldest);
  }
}

export function parseBytesLabel(text: string): number {
  const m = String(text || '').match(/([\d.]+)\s*(TB|GB|MB|KB|B)/i);
  if (!m) return 0;
  const n = parseFloat(m[1]);
  if (!Number.isFinite(n)) return 0;
  const unit = m[2].toUpperCase();
  if (unit === 'TB') return n * 1024 ** 4;
  if (unit === 'GB') return n * 1024 ** 3;
  if (unit === 'MB') return n * 1024 ** 2;
  if (unit === 'KB') return n * 1024;
  return n;
}
