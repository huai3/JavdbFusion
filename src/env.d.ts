declare const __JF_VERSION__: string;

declare module '*.css' {
  const css: string;
  export default css;
}

interface GMResponse {
  status: number;
  statusText?: string;
  responseText: string;
  response?: unknown;
  responseHeaders?: string;
  finalUrl?: string;
}

interface GMRequestDetails {
  method?: string;
  url: string;
  headers?: Record<string, string>;
  data?: string | FormData | Blob | ArrayBuffer;
  responseType?: 'text' | 'json' | 'blob' | 'arraybuffer';
  timeout?: number;
  anonymous?: boolean;
  nocache?: boolean;
  redirect?: 'follow' | 'error' | 'manual';
  overrideMimeType?: string;
  onload?: (res: GMResponse) => void;
  onerror?: (err: unknown) => void;
  ontimeout?: () => void;
  onabort?: () => void;
  onloadend?: (res?: GMResponse) => void;
  onprogress?: (ev: unknown) => void;
  onreadystatechange?: (res: GMResponse) => void;
}

interface GMAbortable {
  abort: () => void;
}

declare function GM_xmlhttpRequest(details: GMRequestDetails): GMAbortable;
declare function GM_getValue<T = unknown>(key: string, defaultValue?: T): T;
declare function GM_setValue(key: string, value: unknown): void;
declare function GM_setClipboard(data: string, info?: string): void;
declare function GM_registerMenuCommand(name: string, fn: () => void): number | void;

declare const GM_info:
  | { script?: { version?: string; name?: string } }
  | undefined;

declare const Hls:
  | {
      isSupported?: () => boolean;
      DefaultConfig?: { loader?: unknown };
      Events?: Record<string, string>;
      ErrorTypes?: Record<string, string>;
      new (config?: Record<string, unknown>): {
        loadSource: (url: string) => void;
        attachMedia: (el: HTMLVideoElement) => void;
        destroy: () => void;
        startLoad: (startPos?: number) => void;
        recoverMediaError: () => void;
        on: (ev: string, fn: (event: string, data: Record<string, unknown>) => void) => void;
      };
    }
  | undefined;

declare interface Window {
  __jfVersion?: string;
  __jfBooted?: boolean;
  __jfLtxLibInited?: boolean;
  __jfJavdbInited?: boolean;
}
