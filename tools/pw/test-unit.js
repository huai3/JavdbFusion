/*
 * 零依赖回归单元测试套件（Node 内置 vm 沙箱 + 真实脚本源码校验）
 * 运行方式：node tools/pw/test-unit.js
 * 覆盖 JavdbFusion.user.js 与 115Fusion.user.js 的安全红线、/plans 路由守卫、
 * 缓存去重隔离、115 自动归档与批量分片、番号提取、CF 避让、IINA 命令转义等核心逻辑。
 */
const assert = require('assert');
const fs = require('fs');
const os = require('os');
const path = require('path');
const vm = require('vm');
const { execFileSync } = require('child_process');

const repoRoot = path.resolve(__dirname, '../..');
const javdbSrc = fs.readFileSync(path.join(repoRoot, 'JavdbFusion.user.js'), 'utf8');
const f115Src = fs.readFileSync(path.join(repoRoot, '115Fusion.user.js'), 'utf8');

let passed = 0;
function test(name, fn) {
  try {
    const res = fn();
    if (res && typeof res.then === 'function') {
      return res.then(() => { passed++; console.log('  PASS:', name); });
    }
    passed++;
    console.log('  PASS:', name);
    return Promise.resolve();
  } catch (e) {
    console.error('  FAIL:', name);
    console.error(e);
    process.exit(1);
  }
}

function createMockEnv(opts = {}) {
  const lsMap = new Map(Object.entries(opts.localStorage || {}));
  const gmMap = new Map(Object.entries(opts.gmStorage || {}));
  const xhrCalls = [];
  const listeners = { doc: {}, win: {} };
  const styleAppends = [];
  const classSet = new Set();
  const location = {
    hostname: opts.hostname || 'javdb.com',
    pathname: opts.pathname || '/',
    search: opts.search || '',
    hash: opts.hash || '',
    href: opts.href || ('https://javdb.com' + (opts.pathname || '/')),
    origin: 'https://javdb.com',
    replacedWith: null,
    replace(u) { this.replacedWith = u; }
  };
  const makeEl = (tag) => ({
    tagName: String(tag || 'DIV').toUpperCase(),
    nodeType: 1,
    style: {},
    dataset: {},
    textContent: '',
    innerHTML: '',
    children: [],
    classList: { add() {}, remove() {}, contains() { return false; }, toggle() {} },
    setAttribute() {},
    getAttribute() { return null; },
    remove() {},
    appendChild(c) {
      this.children.push(c);
      if (tag === 'head' && c && c.id === 'javdb-emby-skin') styleAppends.push(c);
    },
    insertBefore() {},
    addEventListener() {},
    removeEventListener() {},
    querySelector() { return null; },
    querySelectorAll() { return []; },
    closest() { return null; },
    matches() { return false; }
  });
  const docEl = {
    nodeType: 1,
    classList: {
      add(c) { classSet.add(c); },
      remove(c) { classSet.delete(c); },
      contains(c) { return classSet.has(c); }
    },
    appendChild() {},
    matches() { return false; },
    querySelectorAll() { return []; }
  };
  const document = {
    nodeType: 9,
    readyState: opts.readyState || 'loading',
    title: opts.title || 'JavDB',
    documentElement: docEl,
    head: makeEl('head'),
    body: makeEl('body'),
    referrer: opts.referrer || '',
    cookie: '',
    images: [],
    getElementById() { return null; },
    querySelector(sel) { return opts.querySelector ? opts.querySelector(sel) : null; },
    querySelectorAll(sel) { return opts.querySelectorAll ? opts.querySelectorAll(sel) : []; },
    createElement: makeEl,
    addEventListener(ev, fn) { (listeners.doc[ev] = listeners.doc[ev] || []).push(fn); },
    removeEventListener() {}
  };
  const localStorage = {
    getItem(k) { return lsMap.has(k) ? lsMap.get(k) : null; },
    setItem(k, v) { lsMap.set(k, String(v)); },
    removeItem(k) { lsMap.delete(k); }
  };
  const sandbox = {
    console: { log() {}, warn() {}, error() {} },
    setTimeout,
    clearTimeout,
    setInterval: () => 0,
    clearInterval() {},
    URL,
    URLSearchParams,
    AbortController,
    MutationObserver: class { observe() {} disconnect() {} },
    IntersectionObserver: class { observe() {} unobserve() {} disconnect() {} },
    ResizeObserver: class { observe() {} disconnect() {} },
    DOMParser: class { parseFromString() { return document; } },
    CustomEvent: class { constructor(t, o) { this.type = t; this.detail = o && o.detail; } },
    Event: class { constructor(t) { this.type = t; } },
    addEventListener(ev, fn) { (listeners.win[ev] = listeners.win[ev] || []).push(fn); },
    removeEventListener() {},
    dispatchEvent() {},
    innerWidth: 1440,
    innerHeight: 900,
    scrollY: 0,
    pageYOffset: 0,
    matchMedia: () => ({ matches: false, addEventListener() {} }),
    requestAnimationFrame: (fn) => setTimeout(fn, 0),
    cancelAnimationFrame: clearTimeout,
    navigator: { userAgent: 'MockChrome/120' },
    history: { state: null, pushState() {}, replaceState() {} },
    location,
    document,
    localStorage,
    sessionStorage: localStorage,
    GM_info: { script: { version: '7.421-appletv-pro' } },
    GM_getValue: (k, def) => gmMap.has(k) ? gmMap.get(k) : def,
    GM_setValue: (k, v) => { gmMap.set(k, v); },
    GM_setClipboard() {},
    GM_registerMenuCommand() {},
    GM_xmlhttpRequest: (opt) => {
      xhrCalls.push(opt);
      if (opts.xhrHandler) return opts.xhrHandler(opt);
      const timer = setTimeout(() => {
        if (opt.onload) opt.onload({ status: 200, statusText: 'OK', responseText: '{"ok":true}', finalUrl: opt.url });
      }, 2);
      return { abort() { clearTimeout(timer); if (opt.onabort) opt.onabort(); } };
    },
    indexedDB: {
      open() {
        const req = {};
        const mockStore = {
          getAll() { const r = {}; setTimeout(() => { r.result = []; r.onsuccess && r.onsuccess({ target: r }); }, 0); return r; },
          get() { const r = {}; setTimeout(() => { r.result = null; r.onsuccess && r.onsuccess({ target: r }); }, 0); return r; },
          put() { return {}; },
          clear() { return {}; }
        };
        const mockDb = {
          objectStoreNames: { contains: () => true },
          transaction() { const tx = { objectStore: () => mockStore }; setTimeout(() => tx.oncomplete && tx.oncomplete(), 0); return tx; }
        };
        setTimeout(() => { req.result = mockDb; req.onsuccess && req.onsuccess({ target: req }); }, 0);
        return req;
      }
    },
    unsafeWindow: {}
  };
  sandbox.window = sandbox;
  sandbox.globalThis = sandbox;
  sandbox.self = sandbox;
  return { sandbox, lsMap, gmMap, xhrCalls, listeners, location, styleAppends, classSet };
}

function instrumentJavdb(hookCode) {
  const tailPos = javdbSrc.lastIndexOf('})();');
  return javdbSrc.slice(0, tailPos) + '\n  ' + hookCode + '\n' + javdbSrc.slice(tailPos);
}

async function runAll() {
  console.log('Running JavdbFusion & 115Fusion unit tests...');

  // === JavdbFusion P0 ===
  await test('[JavdbFusion/P0] /plans loads without TDZ crash and migrates secrets out of localStorage', () => {
    const env = createMockEnv({
      pathname: '/plans',
      readyState: 'loading',
      localStorage: {
        javdb_git_token: 'ghp_legacy_secret_token',
        javdb_webdav_pass: 'wd_legacy_pass',
        jhs_appAuthorization: 'jwt_legacy_token'
      }
    });
    vm.runInNewContext(javdbSrc, env.sandbox);
    assert.strictEqual(env.location.replacedWith, null);
    assert.strictEqual(env.gmMap.get('jf_sec_javdb_git_token'), 'ghp_legacy_secret_token');
    assert.strictEqual(env.gmMap.get('jf_sec_javdb_webdav_pass'), 'wd_legacy_pass');
    assert.strictEqual(env.gmMap.get('jf_sec_jhs_appAuthorization'), 'jwt_legacy_token');
    assert.strictEqual(env.lsMap.has('javdb_git_token'), false);
    assert.strictEqual(env.lsMap.has('javdb_webdav_pass'), false);
    assert.strictEqual(env.lsMap.has('jhs_appAuthorization'), false);
    assert.strictEqual(env.sandbox.unsafeWindow.FAV, undefined);
    assert.strictEqual(env.sandbox.unsafeWindow.FAVUI, undefined);
    (env.listeners.doc['DOMContentLoaded'] || []).forEach(fn => fn());
    assert.strictEqual(env.location.replacedWith, null);
    assert.strictEqual(env.classSet.has('emby-skin-pending'), false);
  });

  await test('[JavdbFusion/P0] /plans redirect fires only post-DOMContentLoaded for non-VIP from rankings, spares VIP', () => {
    const env1 = createMockEnv({
      pathname: '/plans/ypay',
      referrer: 'https://javdb.com/rankings/top',
      localStorage: { javdb_plugin_reviewListInfinite: '1' }
    });
    vm.runInNewContext(javdbSrc, env1.sandbox);
    assert.strictEqual(env1.location.replacedWith, null);
    (env1.listeners.doc['DOMContentLoaded'] || []).forEach(fn => fn());
    assert.strictEqual(env1.location.replacedWith, '/advanced_search?handleTop=1&handleType=all&type_value=&page=1');

    const env2 = createMockEnv({
      pathname: '/plans/ypay',
      referrer: 'https://javdb.com/rankings/top',
      localStorage: { javdb_plugin_reviewListInfinite: '1', jf_force_web_top: '1' }
    });
    vm.runInNewContext(javdbSrc, env2.sandbox);
    (env2.listeners.doc['DOMContentLoaded'] || []).forEach(fn => fn());
    assert.strictEqual(env2.location.replacedWith, null);
  });

  await test('[JavdbFusion/P0] FAV.exportJson(undefined, { excludeGitToken: true }) strips Git PAT', async () => {
    const env = createMockEnv({
      localStorage: {
        javdb_backup_include_auth: 'true',
        javdb_git_repo: 'huai3/my-backup',
        javdb_git_token: 'ghp_SUPER_SECRET_PAT',
        javdb_webdav_pass: 'wd_pass_123'
      }
    });
    vm.runInNewContext(javdbSrc, env.sandbox);
    const out = JSON.parse(await env.sandbox.FAV.exportJson(undefined, { excludeGitToken: true }));
    assert.strictEqual(out.__config.git.repo, 'huai3/my-backup');
    assert.strictEqual(out.__config.git.token, '');
    assert.strictEqual(out.__config.webdav.pass, 'wd_pass_123');
  });

  await test('[JavdbFusion/P0] __gmWrapped excludes 115 lixian/M3U8 from cache and separates UA & anonymous keys', async () => {
    const env = createMockEnv({ pathname: '/v/abc' });
    vm.runInNewContext(javdbSrc, env.sandbox);
    const callXhr = (opt) => new Promise(resolve => env.sandbox.GM_xmlhttpRequest(Object.assign({}, opt, { onload: resolve })));

    await callXhr({ method: 'GET', url: 'https://115.com/web/lixian/?ct=lixian&ac=task_lists&page=1' });
    await callXhr({ method: 'GET', url: 'https://115.com/web/lixian/?ct=lixian&ac=task_lists&page=1' });
    assert.strictEqual(env.xhrCalls.filter(c => c.url.includes('ct=lixian')).length, 2);

    await callXhr({ method: 'GET', url: 'https://115.com/api/video/m3u8/pick1.m3u8', headers: { 'User-Agent': 'libmpv' } });
    await callXhr({ method: 'GET', url: 'https://115.com/api/video/m3u8/pick1.m3u8', headers: { 'User-Agent': 'Lavf/60.16.100' } });
    const m3u8 = env.xhrCalls.filter(c => c.url.includes('pick1.m3u8'));
    assert.strictEqual(m3u8.length, 2);
    assert.strictEqual(m3u8[0].headers['User-Agent'], 'libmpv');
    assert.strictEqual(m3u8[1].headers['User-Agent'], 'Lavf/60.16.100');

    await callXhr({ method: 'GET', url: 'https://example.com/anon-test', anonymous: true });
    await callXhr({ method: 'GET', url: 'https://example.com/anon-test', anonymous: false });
    assert.strictEqual(env.xhrCalls.filter(c => c.url === 'https://example.com/anon-test').length, 2);
  });

  await test('[JavdbFusion/P0] Pan115.executeAutoArchive spares unrelated single video in shared dir, archives matched subfolder', async () => {
    const apiOps = [];
    const env = createMockEnv({
      pathname: '/v/test1',
      gmStorage: { jf_115_dir_tpl: '云下载/${actor}', jf_115_folder_tpl: '${code}', jf_115_file_tpl: '${code}' },
      xhrHandler(opt) {
        apiOps.push({ method: opt.method || 'GET', url: opt.url });
        let body = '{"state":true,"data":[]}';
        if (opt.url.includes('webapi.115.com/files?') && opt.url.includes('cid=100&')) {
          body = JSON.stringify({ state: true, data: [{ fid: 'f_other', cid: '100', n: 'IPZZ-999.mp4', s: 2e9, pc: 'pc1', iv: 1 }] });
        } else if (opt.url.includes('webapi.115.com/files?') && opt.url.includes('cid=300&')) {
          body = JSON.stringify({ state: true, data: [{ cid: '301', pid: '300', n: 'SSIS-858-LTX' }] });
        } else if (opt.url.includes('webapi.115.com/files?') && opt.url.includes('cid=301&')) {
          body = JSON.stringify({ state: true, data: [
            { fid: 'f_vid', cid: '301', n: 'main_video.mp4', s: 3e9, pc: 'pc2', iv: 1 },
            { fid: 'f_sub', cid: '301', n: 'chinese.zh.srt', s: 5e4, pc: 'pc3', iv: 0 }
          ] });
        } else if (opt.url.includes('webapi.115.com/files?') && opt.url.includes('cid=0&')) {
          body = JSON.stringify({ state: true, data: [{ cid: '10', pid: '0', n: '云下载' }] });
        } else if (opt.url.includes('webapi.115.com/files?') && opt.url.includes('cid=10&')) {
          body = JSON.stringify({ state: true, data: [{ cid: '11', pid: '10', n: 'TestActor' }] });
        } else if (opt.url.includes('webapi.115.com/files?') && opt.url.includes('cid=11&')) {
          body = JSON.stringify({ state: true, data: [{ cid: '12', pid: '11', n: 'SSIS-858' }] });
        } else if (opt.url.includes('/files/edit') || opt.url.includes('/files/move')) {
          body = '{"state":true,"data":{}}';
        }
        setTimeout(() => opt.onload && opt.onload({ status: 200, responseText: body }), 1);
        return { abort() {} };
      }
    });
    vm.runInNewContext(instrumentJavdb('window.__F = FUSION;'), env.sandbox);
    const Pan115 = env.sandbox.__F.pan115;

    apiOps.length = 0;
    const resA = await Pan115.executeAutoArchive('100', 'SSIS-858', { actor: 'TestActor', hasFemaleActor: true });
    assert.strictEqual(resA.ok, false);
    assert.strictEqual(apiOps.some(op => op.url.includes('/files/edit') || op.url.includes('/files/move')), false);

    apiOps.length = 0;
    const resB = await Pan115.executeAutoArchive('300', 'SSIS-858', { actor: 'TestActor', hasFemaleActor: true });
    assert.strictEqual(resB.ok, true);
    assert.strictEqual(resB.renamed, 2);
    assert.strictEqual(resB.moved, 2);
  });

  await test('[JavdbFusion/P0] escapeHtml handles null/undefined safely', () => {
    const fnMatch = javdbSrc.match(/function escapeHtml\(s\)\s*\{[\s\S]*?\n  \}/);
    const escapeHtml = vm.runInNewContext(`(${fnMatch[0]})`);
    assert.strictEqual(escapeHtml(null), '');
    assert.strictEqual(escapeHtml(undefined), '');
    assert.strictEqual(escapeHtml('<script>"\'&'), '&lt;script&gt;&quot;&#39;&amp;');
  });

  // === JavdbFusion P1 & P2 ===
  await test('[JavdbFusion/P1] getServers preserves serverId, syncIndex rejects HTTP 401 safely, buildJumpUrl replaces all {code}', async () => {
    const gmMap = new Map([
      ['jf_servers', JSON.stringify([{
        id: 's1', name: 'JF', type: 'jellyfin', baseUrl: 'https://jf.local', apiKey: 'k1',
        serverId: 'SRV_XYZ_99', jumpMode: 'custom', customTemplate: 'https://jf.local/find?a={code}&b={code}', enabled: true
      }])],
      ['jf_index_s1', JSON.stringify({ ts: Date.now(), entries: { 'SSIS-858': { id: 'it1', sid: 'SRV_XYZ_99' } } })]
    ]);
    const getServersSrc = javdbSrc.match(/function getServers\(\)\s*\{[\s\S]*?\n    \}/)[0];
    const buildJumpSrc = javdbSrc.match(/function buildJumpUrl\(s, code, item\)\s*\{[\s\S]*?\n    \}/)[0];
    const safeHrefSrc = javdbSrc.match(/function safeHref\(url, fallback\)\s*\{[\s\S]*?\n  \}/)[0];
    const ctx = vm.createContext({ GM_getValue: (k, d) => gmMap.has(k) ? gmMap.get(k) : d });
    vm.runInContext(safeHrefSrc + '\n' + getServersSrc + '\n' + buildJumpSrc, ctx);
    const srvs = ctx.getServers();
    assert.strictEqual(srvs[0].serverId, 'SRV_XYZ_99');
    assert.strictEqual(ctx.buildJumpUrl(srvs[0], 'SSIS-858', null), 'https://jf.local/find?a=SSIS-858&b=SSIS-858');
    assert.ok(ctx.buildJumpUrl(srvs[0], 'SSIS-858', { Id: 'it1' }).includes('serverId=SRV_XYZ_99'));

    const syncSrc = javdbSrc.match(/async function syncIndex\(s, onProgress\)\s*\{[\s\S]*?\n    \}/)[0];
    const apiUrlSrc = javdbSrc.match(/function apiUrl\(s, path\)\s*\{[\s\S]*?\n    \}/)[0];
    const hdrSrc = javdbSrc.match(/function serverHeaders\(s\)\s*\{[\s\S]*?\n    \}/)[0];
    const sctx = vm.createContext({
      gmReq: async () => ({ status: 401, responseText: '{"Message":"Unauthorized"}' }),
      GM_setValue: (k, v) => gmMap.set(k, v),
      indexKey: s => 'jf_index_' + s.id,
      listIndexLookups: new Map(),
      listCacheLookups: new Map()
    });
    vm.runInContext(apiUrlSrc + '\n' + hdrSrc + '\n' + syncSrc, sctx);
    let threw = false;
    try { await sctx.syncIndex(srvs[0]); } catch (e) { threw = true; }
    assert.strictEqual(threw, true);
    assert.ok(JSON.parse(gmMap.get('jf_index_s1')).entries['SSIS-858']);
  });

  await test('[JavdbFusion/P1] Pan115.conf allows empty folderTpl/dirTpl and listDir paginates past 500 items', async () => {
    let pageCalls = 0;
    const env = createMockEnv({
      gmStorage: { jf_115_folder_tpl: '', jf_115_dir_tpl: '' },
      xhrHandler(opt) {
        if (opt.url.includes('webapi.115.com/files?')) {
          pageCalls++;
          const off = Number((opt.url.match(/offset=(\d+)/) || [0, 0])[1]);
          const data = Array.from({ length: off === 0 ? 500 : 150 }, (_, i) => ({
            fid: String(off + i + 1), cid: '10', n: `ITEM-${off + i + 1}.mp4`, s: 1e8, pc: `pc${off + i}`, iv: 1
          }));
          setTimeout(() => opt.onload && opt.onload({ status: 200, responseText: JSON.stringify({ state: true, count: 650, data }) }), 1);
          return { abort() {} };
        }
        setTimeout(() => opt.onload && opt.onload({ status: 200, responseText: '{}' }), 1);
        return { abort() {} };
      }
    });
    vm.runInNewContext(instrumentJavdb('window.__F = FUSION;'), env.sandbox);
    const Pan115 = env.sandbox.__F.pan115;
    assert.strictEqual(Pan115.conf().folderTpl, '');
    assert.strictEqual(Pan115.conf().dirTpl, '');
    const items = await Pan115.listDir('10');
    assert.strictEqual(pageCalls, 2);
    assert.strictEqual(items.length, 650);
  });

  await test('[JavdbFusion/P1] Ranking interceptor bound on startup, tryAgeGate scoped to modal, CF challenge bails out', () => {
    const env = createMockEnv({ pathname: '/' });
    vm.runInNewContext(instrumentJavdb('window.__tryAgeGate = tryAgeGate;'), env.sandbox);
    (env.listeners.doc['DOMContentLoaded'] || []).forEach(fn => fn());
    assert.strictEqual(env.sandbox.__rankingClickBound, true);
    assert.strictEqual(env.sandbox.__efavActorDelegateBound, true);

    let movieClicked = false, modalClicked = false;
    const movieLink = { textContent: '18歲 18+', closest: s => s.includes('.movie-list') ? {} : null, click() { movieClicked = true; } };
    env.sandbox.document.querySelectorAll = sel => sel.includes('.modal.is-active') ? [] : [movieLink];
    assert.strictEqual(env.sandbox.__tryAgeGate(), false);
    assert.strictEqual(movieClicked, false);

    const modalBtn = { textContent: '我已滿18歲', closest: () => null, click() { modalClicked = true; } };
    env.sandbox.document.querySelectorAll = sel => sel.includes('.modal.is-active') ? [{ querySelectorAll: () => [modalBtn] }] : [];
    assert.strictEqual(env.sandbox.__tryAgeGate(), true);
    assert.strictEqual(modalClicked, true);

    const cfEnv = createMockEnv({
      title: 'Just a moment...',
      querySelector: sel => sel.includes('.cf-turnstile') ? { id: 'cf' } : null
    });
    vm.runInNewContext(javdbSrc, cfEnv.sandbox);
    (cfEnv.listeners.doc['DOMContentLoaded'] || []).forEach(fn => fn());
    assert.strictEqual(cfEnv.classSet.has('emby-skin-pending'), false);
    assert.strictEqual(cfEnv.classSet.has('emby-skin'), false);
    assert.strictEqual(cfEnv.styleAppends.length, 0);
  });

  await test('[JavdbFusion/P1+P2] embyNetRun skips 403 retry, PurityFilter g-flag safe, writeCache caps 1500, no double CSS build', async () => {
    const env = createMockEnv({
      gmStorage: { jf_purity_rules_v1: JSON.stringify({ enabled: true, mode: 'hide', actors: [], prefixes: [], tags: [], keywords: ['/VR|総集編/gi'], minScore: 0 }) }
    });
    vm.runInNewContext(instrumentJavdb('window.__T = { embyNetRun, FUSION };'), env.sandbox);

    let attempts = 0;
    try {
      await env.sandbox.__T.embyNetRun(null, () => { attempts++; return Promise.reject(new Error('HTTP 403')); });
    } catch (e) {}
    assert.strictEqual(attempts, 1);

    const makeCard = () => ({
      dataset: { code: 'SSIS-001' },
      classList: { add() {}, remove() {}, contains() { return false; } },
      querySelector: s => s === '.video-title' ? { textContent: 'SSIS-001 総集編' } : null,
      querySelectorAll: () => []
    });
    env.sandbox.document.querySelectorAll = s => s.includes('.movie-list .item') ? [makeCard(), makeCard()] : [];
    assert.strictEqual(env.sandbox.__T.FUSION.purity.scan(), 2);

    const applyBlock = javdbSrc.match(/function applySkin\(on\)\s*\{[\s\S]*?document\.documentElement\.classList\.add\('emby-skin'\);/)[0];
    assert.strictEqual(applyBlock.includes('refreshSkinCss'), false);

    const writeCacheSrc = javdbSrc.match(/function writeCache\(s, c\)\s*\{[\s\S]*?\n    \}/)[0];
    let saved = '';
    const wctx = vm.createContext({ CACHE_TTL: 10000, cacheKey: () => 'k', GM_setValue: (_, v) => { saved = v; } });
    vm.runInContext(writeCacheSrc, wctx);
    const big = { EXPIRED: { id: 'x', ts: Date.now() - 999999 } };
    for (let i = 0; i < 1600; i++) big['C-' + i] = { id: String(i), ts: Date.now() - i };
    wctx.writeCache({ id: 's1' }, big);
    const parsed = JSON.parse(saved);
    assert.strictEqual(parsed.EXPIRED, undefined);
    assert.strictEqual(Object.keys(parsed).length, 1500);
  });

  // === 115Fusion P0, P1 & P2 ===
  await test('[115Fusion/P0] extractCode handles 3-digit amateur codes, 6-digit uncensored, and noise prefixes', () => {
    const fnMatch = f115Src.match(/function extractCode\(rawName\)\s*\{[\s\S]*?\n  \}/);
    const extractCode = vm.runInNewContext(`(${fnMatch[0]})`);
    const cases = [
      ['300MIUM-1024.mp4', '300MIUM-1024'],
      ['200GANA-2890.mp4', '200GANA-2890'],
      ['259LUXU-1720.mp4', '259LUXU-1720'],
      ['300MAAN-912.mp4', '300MAAN-912'],
      ['261ARA-555.mp4', '261ARA-555'],
      ['390JAC-188.mp4', '390JAC-188'],
      ['420HOI-256.mp4', '420HOI-256'],
      ['1000GIRI-012.mp4', '1000GIRI-012'],
      ['hhd800.com@300MIUM-1024.mp4', '300MIUM-1024'],
      ['012324-001.mp4', '012324-001'],
      ['123456_001.mkv', '123456_001'],
      ['CD-01_SSIS-858.mp4', 'SSIS-858'],
      ['FHD-1080_259LUXU-1720.mp4', '259LUXU-1720'],
      ['T28-555.mp4', 'T28-555'],
      ['FC2-PPV-1234567.mp4', 'FC2-1234567'],
      ['HEYZO-1234.mp4', 'HEYZO-1234'],
      ['CARIB-010124-001.mp4', 'CARIB-010124-001'],
      ['1PONDO-010124_001.mp4', '1PONDO-010124_001']
    ];
    for (const [input, expected] of cases) {
      assert.strictEqual(extractCode(input), expected, `extractCode(${input})`);
    }
  });

  await test('[115Fusion/P0] disambiguateBatchPlans preserves subtitle lang tags and chunks move/removeJunk <=50', async () => {
    const fn1 = f115Src.match(/function appendSeqBeforeExt\([\s\S]*?\n  \}/)[0];
    const fn2 = f115Src.match(/function disambiguateBatchPlans\([\s\S]*?\n  \}/)[0];
    const ctx = vm.createContext({});
    vm.runInContext(fn1 + '\n' + fn2, ctx);

    assert.strictEqual(ctx.appendSeqBeforeExt('SSIS-001.zh.srt', 2), 'SSIS-001-2.zh.srt');
    assert.strictEqual(ctx.appendSeqBeforeExt('SSIS-001', 2), 'SSIS-001-2');

    const rows = [
      { file: { fid: '1', name: 'a.zh.srt' }, plan: { targetRelPath: '云下载/A/SSIS-001', newFileName: 'SSIS-001.zh.srt' } },
      { file: { fid: '2', name: 'b.zh.srt' }, plan: { targetRelPath: '云下载/A/SSIS-001', newFileName: 'SSIS-001.zh.srt' } },
      { file: { fid: '3', name: 'raw@IPZZ-100.mp4' }, plan: { targetRelPath: '', newFileName: 'IPZZ-100.mp4' } }
    ];
    const allItems = [
      { fid: '1', isFile: true, name: 'a.zh.srt' },
      { fid: '2', isFile: true, name: 'b.zh.srt' },
      { fid: '3', isFile: true, name: 'raw@IPZZ-100.mp4' },
      { fid: '99', isFile: true, name: 'IPZZ-100.mp4' }
    ];
    ctx.disambiguateBatchPlans(rows, allItems);
    assert.strictEqual(rows[1].plan.newFileName, 'SSIS-001-2.zh.srt');
    assert.strictEqual(rows[2].plan.newFileName, 'IPZZ-100-2.mp4');

    const moveSrc = f115Src.match(/async function move\(fids, destCid\)\s*\{[\s\S]*?\n    \}/)[0];
    const remSrc = f115Src.match(/async function removeJunk\(fids, parentCid\)\s*\{[\s\S]*?\n    \}/)[0];
    const posts = [];
    const mctx = vm.createContext({ sleep: async () => {}, postForm: async (u, b) => { posts.push({ u, b }); return {}; } });
    vm.runInContext(moveSrc + '\n' + remSrc, mctx);
    await mctx.move(Array.from({ length: 120 }, (_, i) => String(i + 1)), '999');
    assert.strictEqual(posts.length, 3);
    posts.length = 0;
    await mctx.removeJunk(Array.from({ length: 105 }, (_, i) => String(i + 1)), '123');
    assert.strictEqual(posts.length, 3);
  });

  await test('[115Fusion/P1+P2] DMM_PREFIX_MAP, ensureDirPath >600 + cache, safeJsonParse, and safe IINA shell command', async () => {
    const mapSrc = f115Src.match(/const DMM_PREFIX_MAP = \{[\s\S]*?\};/)[0];
    const mctx = vm.createContext({});
    vm.runInContext(mapSrc + '\nthis.M = DMM_PREFIX_MAP;', mctx);
    assert.strictEqual(mctx.M['HABA'], '1haba');
    assert.strictEqual(mctx.M[' HABA'], undefined);

    const ensureSrc = f115Src.match(/async function ensureDirPath\([\s\S]*?\n    \}/)[0];
    let listCalls = 0;
    const ectx = vm.createContext({
      sleep: async () => {},
      mkdir: async () => { throw new Error('unexpected mkdir'); },
      listDirAll: async (cid, cap) => {
        listCalls++;
        assert.ok(cap >= 5000);
        if (cid === '0') return { items: [{ dir: true, cid: '10', name: '云下载' }] };
        return { items: Array.from({ length: 700 }, (_, i) => ({ dir: true, cid: String(1000 + i), name: 'Actor_' + i })) };
      }
    });
    vm.runInContext(ensureSrc, ectx);
    const cache = new Map();
    assert.strictEqual(await ectx.ensureDirPath('0', '云下载/Actor_650', cache), '1650');
    assert.strictEqual(await ectx.ensureDirPath('0', '云下载/Actor_651', cache), '1651');
    assert.strictEqual(listCalls, 2);

    const jsonSrc = f115Src.match(/function safeJsonParse\([\s\S]*?\n    \}/)[0];
    const jctx = vm.createContext({});
    vm.runInContext(jsonSrc, jctx);
    assert.throws(() => jctx.safeJsonParse('<html>login</html>', '读取目录'), /非 JSON 页面/);
    assert.strictEqual(jctx.safeJsonParse('{"state":true}').state, true);

    const cmdSrc = f115Src.match(/function buildSafeIinaUaCmd\([\s\S]*?\n    \}/)[0];
    const cctx = vm.createContext({});
    vm.runInContext(cmdSrc, cctx);
    const hostileUa = `Mozilla/5.0 (Mac; 'quoted' | & %s $HOME \`id\` "dbl")`;
    const cmd = cctx.buildSafeIinaUaCmd(hostileUa);
    if (process.platform !== 'win32') {
      const tmpHome = fs.mkdtempSync(path.join(os.tmpdir(), 'f115-ua-'));
      try {
        const confDir = path.join(tmpHome, 'Library', 'Application Support', 'com.colliderli.iina');
        fs.mkdirSync(confDir, { recursive: true });
        const confPath = path.join(confDir, 'mpv.conf');
        fs.writeFileSync(confPath, 'keep-open=yes\nuser-agent="OLD"\n');
        execFileSync('/bin/sh', ['-c', cmd], { env: { ...process.env, HOME: tmpHome } });
        const res = fs.readFileSync(confPath, 'utf8');
        assert.ok(res.includes('keep-open=yes'));
        assert.strictEqual(res.includes('OLD'), false);
        assert.strictEqual(res.includes('uid='), false);
        assert.ok(res.includes(`user-agent="Mozilla/5.0 (Mac; 'quoted' | & %s $HOME \`id\` \\"dbl\\")"`));
      } finally {
        fs.rmSync(tmpHome, { recursive: true, force: true });
      }
    }
    assert.ok(f115Src.includes('mask._close = close;'));
    assert.ok(f115Src.includes('card._loadScrubThumbs = function ()'));
  });

  await test('[JavdbFusion/P1] Review time sorting, LTX detection, bare 40-hex hash & dual-source LTX merge', async () => {
    const pickFn = (name) => {
      const m = javdbSrc.match(new RegExp(`(^|\\n)( +)function ${name}\\([^)]*\\)\\s*\\{`));
      assert.ok(m, `cannot find ${name}`);
      const indent = m[2];
      const start = m.index + m[1].length;
      const tail = javdbSrc.slice(start);
      const endMatch = tail.match(new RegExp(`\\n${indent}\\}`));
      assert.ok(endMatch, `cannot find end of ${name}`);
      return tail.slice(0, endMatch.index + endMatch[0].length);
    };
    const ctx = vm.createContext({ Set, Map, Date, Number, String, Array, Object, parseInt, decodeURIComponent });
    [
      'parseReviewTimestamp',
      'compareReviewsByTime',
      'compareReviewsByHot',
      'jfIsLtxText',
      'jfResourceHashKey',
      'jfExtractReviewResources',
      'jfExtractReviewLtxItems',
      'jfMergeLtxResources'
    ].forEach((fn) => vm.runInContext(pickFn(fn), ctx));

    // 1. 短评时间排序：新日期优先，同日期 review id 更大优先（不受高赞旧评干扰）
    const reviews = [
      { id: '9309609', num_id: 9309609, created_at: '2021-06-05', likes_count: 80 },
      { id: '256788014', num_id: 256788014, created_at: '2026-10-15', likes_count: 0 },
      { id: '256788099', num_id: 256788099, created_at: '2026-10-15', likes_count: 1 },
      { id: '186852640', num_id: 186852640, created_at: '2025-09-01', likes_count: 1 }
    ];
    const byTime = reviews.slice().sort(ctx.compareReviewsByTime);
    assert.deepStrictEqual(byTime.map((r) => r.id), ['256788099', '256788014', '186852640', '9309609']);
    const byHot = reviews.slice().sort(ctx.compareReviewsByHot);
    assert.strictEqual(byHot[0].id, '9309609');

    // 2. LTX/LXT 识别（含下划线、中文紧贴，不误伤普通英文单词）
    assert.strictEqual(ctx.jfIsLtxText('avfan08.com@DLDSS-592_restored_LTX_wm.mp4'), true);
    assert.strictEqual(ctx.jfIsLtxText('最新lxt破解磁力'), true);
    assert.strictEqual(ctx.jfIsLtxText('DLDSS-594 LTX'), true);
    assert.strictEqual(ctx.jfIsLtxText('voltx power supply'), false);

    // 3. 短评链接提取：支持 ed2k、magnet、裸 40 位 hex hash 并按 hash 去重
    const res = ctx.jfExtractReviewResources(
      '自制LTX ed2k://|file|DLDSS-598.mp4|11619527310|6D7F9801EC14D786EB19FF203597EFF8|/ ' +
      '以及 6f5feabeb2e815576ebca9c73530c89e5927b942中字破解 ' +
      '重复 magnet:?xt=urn:btih:6F5FEABEB2E815576EBCA9C73530C89E5927B942 ' +
      '还有裸哈希 a1b2c3d4e5f60718293a4b5c6d7e8f9012345678'
    );
    assert.strictEqual(res.length, 3);
    assert.strictEqual(res[0].type, 'ed2k');
    assert.strictEqual(res[1].url.toLowerCase(), 'magnet:?xt=urn:btih:6f5feabeb2e815576ebca9c73530c89e5927b942');
    assert.strictEqual(res[2].url, 'magnet:?xt=urn:btih:a1b2c3d4e5f60718293a4b5c6d7e8f9012345678');
    assert.strictEqual(res[2].isBareHash, true);

    // 4. 磁力面板 + 短评双源 LTX 去重合并
    const panelItems = [{
      key: 'ed2k:6d7f9801ec14d786eb19ff203597eff8',
      url: 'ed2k://|file|DLDSS-598.mp4%20LTX|11619527310|6D7F9801EC14D786EB19FF203597EFF8|/',
      type: 'ed2k',
      name: 'DLDSS-598.mp4 LTX',
      meta: '10.82GB, 1個文件',
      date: '2026-12-16',
      likes: 0,
      note: '',
      sources: ['panel']
    }];
    const reviewItems = ctx.jfExtractReviewLtxItems([
      {
        created_at: '2026-12-16',
        likes_count: 48,
        content: '自制LTX破解无码1080P60F 有外挂字幕：ed2k://|file|DLDSS-598.mp4|11619527310|6D7F9801EC14D786EB19FF203597EFF8|/'
      },
      {
        created_at: '2026-12-15',
        likes_count: 12,
        content: '雷锋最全ltx magnet:?xt=urn:btih:662a0ce460bb6aa7acf5f2cd5c0f5c227fedc79e'
      }
    ]);
    const merged = ctx.jfMergeLtxResources(panelItems, reviewItems);
    assert.strictEqual(merged.length, 2);
    assert.deepStrictEqual(Array.from(merged[0].sources), ['panel', 'review']);
    assert.strictEqual(merged[0].likes, 48);
    assert.ok(merged[0].note.includes('1080P60F'));
    assert.deepStrictEqual(Array.from(merged[1].sources), ['review']);
  });

  // === JavdbFusion v7.450 ===
  await test('[JavdbFusion/v7.450] NetScheduler: 域名分桶隔离 + CRITICAL 优先级插队 + 槽位外 429 退避 + AbortSignal 排队剔除 + hidden 暂停 LOW', async () => {
    const env = createMockEnv({ pathname: '/v/net' });
    vm.runInNewContext(instrumentJavdb('window.__NS = { embyNetRun, NET_PRIORITY };'), env.sandbox);
    const { embyNetRun, NET_PRIORITY } = env.sandbox.__NS;
    const defer = () => {
      let resolve, reject;
      const promise = new Promise((res, rej) => { resolve = res; reject = rej; });
      return { promise, resolve, reject };
    };
    const tick = (ms = 10) => new Promise(r => setTimeout(r, ms));

    // 1. 域名分桶隔离：magnet 占满（limit=2）不会阻塞 pan115 与 dmm
    const m1 = defer();
    const m2 = defer();
    let m3Started = false;
    let panStarted = false;
    let dmmStarted = false;
    const pm1 = embyNetRun(null, () => m1.promise, { url: 'https://sukebei.nyaa.si/a' });
    const pm2 = embyNetRun(null, () => m2.promise, { url: 'https://sukebei.nyaa.si/b' });
    const pm3 = embyNetRun(null, () => { m3Started = true; return Promise.resolve('m3'); }, { url: 'https://sukebei.nyaa.si/c' });
    const pPan = embyNetRun(null, () => { panStarted = true; return Promise.resolve('pan'); }, { url: 'https://webapi.115.com/files' });
    const pDmm = embyNetRun(null, () => { dmmStarted = true; return Promise.resolve('dmm'); }, { url: 'https://www.dmm.co.jp/mono/' });
    await tick(15);
    assert.strictEqual(m3Started, false);
    assert.strictEqual(panStarted, true);
    assert.strictEqual(dmmStarted, true);
    assert.strictEqual(await pPan, 'pan');
    assert.strictEqual(await pDmm, 'dmm');
    m1.resolve('m1');
    m2.resolve('m2');
    await Promise.all([pm1, pm2, pm3]);
    assert.strictEqual(m3Started, true);

    // 2. CRITICAL 优先级插队 + 3. AbortSignal 在排队期间剔除（不发请求）
    const h1 = defer();
    const h2 = defer();
    const ph1 = embyNetRun(null, () => h1.promise, { bucket: 'magnet', priority: NET_PRIORITY.HIGH });
    const ph2 = embyNetRun(null, () => h2.promise, { bucket: 'magnet', priority: NET_PRIORITY.HIGH });
    await tick(10);
    const order = [];
    const pLow = embyNetRun(null, () => { order.push('LOW'); return Promise.resolve('low'); }, { bucket: 'magnet', priority: NET_PRIORITY.LOW });
    const pNorm = embyNetRun(null, () => { order.push('NORMAL'); return Promise.resolve('norm'); }, { bucket: 'magnet', priority: NET_PRIORITY.NORMAL });
    const ac = new AbortController();
    let abortedWorkerRan = false;
    const pAbort = embyNetRun(null, () => { abortedWorkerRan = true; return Promise.resolve('never'); }, { bucket: 'magnet', priority: NET_PRIORITY.CRITICAL, signal: ac.signal });
    const pCrit = embyNetRun(null, () => { order.push('CRITICAL'); return Promise.resolve('crit'); }, { bucket: 'magnet', priority: NET_PRIORITY.CRITICAL });
    ac.abort();
    let abortErr = null;
    try { await pAbort; } catch (e) { abortErr = e; }
    assert.ok(abortErr && abortErr.name === 'AbortError');
    assert.strictEqual(abortedWorkerRan, false);
    h1.resolve('h1');
    await tick(10);
    assert.strictEqual(order[0], 'CRITICAL');
    h2.resolve('h2');
    await Promise.all([ph1, ph2, pCrit, pNorm, pLow]);
    assert.deepStrictEqual(order, ['CRITICAL', 'NORMAL', 'LOW']);

    // 4. document.hidden === true 时暂停 LOW，恢复可见后继续执行
    env.sandbox.document.hidden = true;
    let hiddenLowRan = false;
    let hiddenNormRan = false;
    const pHLow = embyNetRun(null, () => { hiddenLowRan = true; return Promise.resolve('hlow'); }, { bucket: 'ext_probe', priority: NET_PRIORITY.LOW });
    const pHNorm = embyNetRun(null, () => { hiddenNormRan = true; return Promise.resolve('hnorm'); }, { bucket: 'ext_probe', priority: NET_PRIORITY.NORMAL });
    await tick(15);
    assert.strictEqual(hiddenNormRan, true);
    assert.strictEqual(hiddenLowRan, false);
    assert.strictEqual(await pHNorm, 'hnorm');
    env.sandbox.document.hidden = false;
    (env.listeners.doc['visibilitychange'] || []).forEach(fn => fn());
    await tick(15);
    assert.strictEqual(hiddenLowRan, true);
    assert.strictEqual(await pHLow, 'hlow');

    // 5. 429 槽位外退避：遇到 429 立刻释放活跃槽位，不阻塞同桶后续请求
    const s1 = defer();
    let tries429 = 0;
    let peerStartedDuringBackoff = false;
    const ps1 = embyNetRun(null, () => s1.promise, { bucket: 'magnet', priority: NET_PRIORITY.NORMAL });
    const p429 = embyNetRun(null, () => {
      tries429++;
      if (tries429 === 1) {
        const err = new Error('HTTP 429 Too Many Requests');
        err.status = 429;
        return Promise.reject(err);
      }
      return Promise.resolve('retried-ok');
    }, { bucket: 'magnet', priority: NET_PRIORITY.NORMAL, maxTries: 2 });
    const pPeer = embyNetRun(null, () => {
      peerStartedDuringBackoff = true;
      return Promise.resolve('peer-ok');
    }, { bucket: 'magnet', priority: NET_PRIORITY.NORMAL });
    await tick(40);
    assert.strictEqual(tries429, 1);
    assert.strictEqual(peerStartedDuringBackoff, true);
    assert.strictEqual(await pPeer, 'peer-ok');
    s1.resolve('s1-done');
    assert.strictEqual(await ps1, 's1-done');
    assert.strictEqual(await p429, 'retried-ok');
    assert.strictEqual(tries429, 2);
  });

  await test('[JavdbFusion/v7.450] __gmWrapped: 防 CF/HTML 缓存毒化 + bypassCache 穿透', async () => {
    const counts = new Map();
    const env = createMockEnv({
      pathname: '/v/memo',
      xhrHandler(opt) {
        const n = (counts.get(opt.url) || 0) + 1;
        counts.set(opt.url, n);
        let body = '{"ok":true,"n":' + n + '}';
        if (opt.url.includes('/cf-just-a-moment')) {
          body = '<html><title>Just a moment...</title><div>cf-browser-verification</div></html>';
        } else if (opt.url.includes('/cf-challenge-platform')) {
          body = '<html><script src="/cdn-cgi/challenge-platform/scripts/jsd/main.js"></script></html>';
        } else if (opt.url.includes('api.dmm.com/affiliate/v3/ItemList')) {
          body = '<!DOCTYPE html><html><body>Access Denied</body></html>';
        }
        setTimeout(() => {
          if (opt.onload) opt.onload({ status: 200, statusText: 'OK', responseText: body, finalUrl: opt.url });
        }, 1);
        return { abort() {} };
      }
    });
    vm.runInNewContext(javdbSrc, env.sandbox);
    const callXhr = (opt) => new Promise(resolve => env.sandbox.GM_xmlhttpRequest(Object.assign({}, opt, { onload: resolve })));

    // 1. CF / HTML 挑战页 200 响应不得写入 __gmMemo
    const cfUrl1 = 'https://example.com/cf-just-a-moment';
    await callXhr({ method: 'GET', url: cfUrl1 });
    await callXhr({ method: 'GET', url: cfUrl1 });
    assert.strictEqual(counts.get(cfUrl1), 2);

    const cfUrl2 = 'https://example.com/cf-challenge-platform';
    await callXhr({ method: 'GET', url: cfUrl2 });
    await callXhr({ method: 'GET', url: cfUrl2 });
    assert.strictEqual(counts.get(cfUrl2), 2);

    const dmmHtmlUrl = 'https://api.dmm.com/affiliate/v3/ItemList?api_id=demo';
    await callXhr({ method: 'GET', url: dmmHtmlUrl });
    await callXhr({ method: 'GET', url: dmmHtmlUrl });
    assert.strictEqual(counts.get(dmmHtmlUrl), 2);

    // 2. 正常响应缓存命中，且 bypassCache: true 真正穿透重发
    const okUrl = 'https://example.com/ok-json';
    const r1 = await callXhr({ method: 'GET', url: okUrl });
    const r2 = await callXhr({ method: 'GET', url: okUrl });
    const r3 = await callXhr({ method: 'GET', url: okUrl, bypassCache: true });
    assert.strictEqual(JSON.parse(r1.responseText).n, 1);
    assert.strictEqual(JSON.parse(r2.responseText).n, 1);
    assert.strictEqual(JSON.parse(r3.responseText).n, 2);
    assert.strictEqual(counts.get(okUrl), 2);
  });

  await test('[JavdbFusion/v7.450] Pan115: sign 120s 跨页签缓存/失效重取 + findVideosByCode 在途去重 + pushTo115 分阶段 timing 与 3s 防连点', async () => {
    let spaceCalls = 0;
    let searchCalls = 0;
    let addTaskCalls = 0;
    const submittedSigns = [];
    const makeEnv = (gmStorage) => createMockEnv({
      pathname: '/v/pan115',
      gmStorage,
      xhrHandler(opt) {
        if (opt.url.includes('115.com/?ct=offline&ac=space')) {
          spaceCalls++;
          const body = JSON.stringify({ state: true, sign: 'sig_v' + spaceCalls, time: 1700000000 + spaceCalls, user_id: 9527 });
          setTimeout(() => opt.onload && opt.onload({ status: 200, responseText: body }), 5);
          return { abort() {} };
        }
        if (opt.url.includes('webapi.115.com/files/search')) {
          searchCalls++;
          const body = JSON.stringify({
            state: true,
            data: [{ fid: 'f_ssis123', cid: '10', n: 'SSIS-123.mp4', s: 2.5e9, pc: 'pc123', iv: 1 }]
          });
          setTimeout(() => opt.onload && opt.onload({ status: 200, responseText: body }), 20);
          return { abort() {} };
        }
        if (opt.url.includes('ac=add_task_url')) {
          addTaskCalls++;
          const params = new URLSearchParams(opt.data || '');
          submittedSigns.push(params.get('sign'));
          const body = addTaskCalls === 1
            ? JSON.stringify({ state: false, error_msg: '签名校验失败 sign expired', errno: 99 })
            : JSON.stringify({ state: true, info_hash: 'ok' });
          setTimeout(() => opt.onload && opt.onload({ status: 200, responseText: body }), 10);
          return { abort() {} };
        }
        setTimeout(() => opt.onload && opt.onload({ status: 200, responseText: '{"state":true,"data":[]}' }), 2);
        return { abort() {} };
      }
    });

    const env = makeEnv({ jf_115_auto_silent_archive: false, jf_115_auto_organize: false });
    vm.runInNewContext(instrumentJavdb('window.__F = FUSION;'), env.sandbox);
    const Pan115 = env.sandbox.__F.pan115;

    // 1. 连续并发调用 findVideosByCode('SSIS-123') 只发 1 次 files/search
    const [v1, v2] = await Promise.all([
      Pan115.findVideosByCode('SSIS-123'),
      Pan115.findVideosByCode('SSIS-123')
    ]);
    assert.strictEqual(searchCalls, 1);
    assert.strictEqual(v1.length, 1);
    assert.strictEqual(v2.length, 1);
    assert.strictEqual(v1[0].pickcode, 'pc123');

    // 2. Pan115.sign() 命中 120s 缓存（含跨页签 GM_getValue 共享），不重发 GET space
    const s1 = await Pan115.sign();
    const s2 = await Pan115.sign();
    assert.strictEqual(spaceCalls, 1);
    assert.strictEqual(s1.cached, false);
    assert.strictEqual(s1.sign, 'sig_v1');
    assert.strictEqual(s2.cached, true);
    assert.strictEqual(s2.sign, 'sig_v1');
    assert.ok(env.gmMap.get('jf_115_sign_cache_v1'));

    const envTab2 = makeEnv(Object.fromEntries(env.gmMap.entries()));
    vm.runInNewContext(instrumentJavdb('window.__F = FUSION;'), envTab2.sandbox);
    const sTab2 = await envTab2.sandbox.__F.pan115.sign();
    assert.strictEqual(spaceCalls, 1);
    assert.strictEqual(sTab2.cached, true);
    assert.strictEqual(sTab2.sign, 'sig_v1');

    // 3. 推送遇签名错误自动清缓存并重取 1 次，且返回完整 timing
    const mag1 = 'magnet:?xt=urn:btih:111122223333444455556666777788889999aaaa';
    const pushRes1 = await env.sandbox.__F.push115(mag1, { silent: true });
    assert.strictEqual(pushRes1.ok, true);
    assert.strictEqual(spaceCalls, 2);
    assert.strictEqual(addTaskCalls, 2);
    assert.deepStrictEqual(submittedSigns, ['sig_v1', 'sig_v2']);
    assert.ok(pushRes1.timing && typeof pushRes1.timing === 'object');
    assert.strictEqual(typeof pushRes1.timing.tSign, 'number');
    assert.strictEqual(typeof pushRes1.timing.tSubmit, 'number');
    assert.strictEqual(typeof pushRes1.timing.tTotal, 'number');
    assert.strictEqual(typeof pushRes1.timing.signCached, 'boolean');

    // 4. 3 秒内连点同一链接不双发 POST add_task_url，且命中新缓存签名
    const beforeAdd = addTaskCalls;
    const beforeSpace = spaceCalls;
    const mag2 = 'magnet:?xt=urn:btih:bbbb22223333444455556666777788889999cccc';
    const [d1, d2] = await Promise.all([
      env.sandbox.__F.push115(mag2, { silent: true }),
      env.sandbox.__F.push115(mag2, { silent: true })
    ]);
    const d3 = await env.sandbox.__F.push115(mag2, { silent: true });
    assert.strictEqual(addTaskCalls - beforeAdd, 1);
    assert.strictEqual(spaceCalls - beforeSpace, 0);
    assert.strictEqual(d1.ok, true);
    assert.strictEqual(d2.ok, true);
    assert.strictEqual(d3.ok, true);
    assert.strictEqual(d1.timing.signCached, true);

    // 5. 快速失败（{ ok: false, retryable: true }）立即清除 3s 去重 entry，push115Retry 第 2 次重试必须真正重发 POST 并成功
    const magRetry = 'magnet:?xt=urn:btih:dddd22223333444455556666777788889999eeee';
    let retryPostCalls = 0;
    const envRetry = createMockEnv({
      pathname: '/v/pan115-retry',
      gmStorage: { jf_115_auto_silent_archive: false, jf_115_auto_organize: false },
      xhrHandler(opt) {
        if (opt.url.includes('115.com/?ct=offline&ac=space')) {
          setTimeout(() => opt.onload && opt.onload({ status: 200, responseText: JSON.stringify({ state: true, sign: 'sig_r', time: 1700001000, user_id: 9527 }) }), 2);
          return { abort() {} };
        }
        if (opt.url.includes('ac=add_task_url')) {
          retryPostCalls++;
          if (retryPostCalls === 1) {
            setTimeout(() => opt.onerror && opt.onerror(new Error('network')), 2);
          } else {
            const body = JSON.stringify({ state: true, info_hash: 'ok_retry' });
            setTimeout(() => opt.onload && opt.onload({ status: 200, responseText: body }), 2);
          }
          return { abort() {} };
        }
        setTimeout(() => opt.onload && opt.onload({ status: 200, responseText: '{"state":true,"data":[]}' }), 2);
        return { abort() {} };
      }
    });
    vm.runInNewContext(instrumentJavdb('window.__F = FUSION;'), envRetry.sandbox);
    const retryEvents = [];
    const retryRes = await envRetry.sandbox.__F.push115(magRetry, {
      silent: true,
      onRetry: (attempt, max) => retryEvents.push({ attempt, max })
    });
    assert.strictEqual(retryRes.ok, true);
    assert.strictEqual(retryPostCalls, 2);
    assert.strictEqual(retryEvents.length, 1);
    assert.strictEqual(retryEvents[0].attempt, 2);
  });

  await test('[JavdbFusion/v7.450] ReviewListInfiniteManager: 带 onProgress 时的 in-flight 严格合并去重 + 部分页失败标 _partial', async () => {
    const env = createMockEnv({ pathname: '/v/rev1' });
    const makeReviewDoc = (html) => {
      const hasNext = html.includes('pagination-next');
      const items = [];
      const re = /data-id="(\d+)"[^>]*data-user="([^"]*)"[^>]*data-time="([^"]*)"[^>]*>([^<]*)</g;
      let m;
      while ((m = re.exec(html))) {
        const [, id, user, time, content] = m;
        items.push({
          getAttribute(k) {
            if (k === 'id') return 'review_' + id;
            if (k === 'data-id') return id;
            return null;
          },
          querySelector(sel) {
            if (sel === '.review-title') {
              return {
                textContent: user + ' ' + time,
                querySelector(sub) {
                  if (sub === '.time') return { textContent: time };
                  return null;
                },
                querySelectorAll() { return []; },
                cloneNode() {
                  return { textContent: user, querySelectorAll() { return []; } };
                }
              };
            }
            if (sel === '.content') {
              return {
                textContent: content,
                querySelectorAll(sub) {
                  if (sub === 'p') return [{ textContent: content }];
                  return [];
                }
              };
            }
            return null;
          }
        });
      }
      return {
        querySelector(sel) { return hasNext && sel.includes('pagination-next') ? {} : null; },
        querySelectorAll(sel) { return sel.includes('review-item') ? items : []; }
      };
    };
    env.sandbox.DOMParser = class {
      parseFromString(html) { return makeReviewDoc(String(html || '')); }
    };

    const pageHits = new Map();
    env.sandbox.fetch = (url) => new Promise((resolve) => {
      const u = String(url);
      const slug = u.includes('slugB') ? 'slugB' : 'slugA';
      const page = Number((u.match(/[?&]page=(\d+)/) || [0, 1])[1]);
      const pk = slug + '#' + page;
      pageHits.set(pk, (pageHits.get(pk) || 0) + 1);
      setTimeout(() => {
        if (slug === 'slugA' && page === 1) {
          resolve({ ok: true, status: 200, url: u, text: async () => '<div data-id="1" data-user="U1" data-time="2026-12-20">p1</div><a class="pagination-next" href="?page=2">next</a>' });
        } else if (slug === 'slugA' && page === 2) {
          resolve({ ok: true, status: 200, url: u, text: async () => '<div data-id="2" data-user="U2" data-time="2026-12-21">p2</div>' });
        } else if (slug === 'slugB' && page === 1) {
          resolve({ ok: true, status: 200, url: u, text: async () => '<div data-id="10" data-user="UB" data-time="2026-12-22">b1</div><a class="pagination-next" href="?page=2">next</a>' });
        } else {
          resolve({ ok: false, status: 429, url: u, text: async () => 'Too Many Requests' });
        }
      }, 15);
    });

    vm.runInNewContext(instrumentJavdb('window.__RM = ReviewListInfiniteManager;'), env.sandbox);
    const RM = env.sandbox.__RM;
    assert.strictEqual(typeof RM.fetchAllReviews, 'function');

    // 1. 两个调用方同时带 onProgress 调用：同一页只请求 1 次，且双方均收到回调
    const progA = [];
    const progB = [];
    const [resA, resB] = await Promise.all([
      RM.fetchAllReviews('slugA', { maxPages: 3, onProgress: (p, t, m) => progA.push({ p, t, m }) }),
      RM.fetchAllReviews('slugA', { maxPages: 3, onProgress: (p, t, m) => progB.push({ p, t, m }) })
    ]);
    assert.strictEqual(pageHits.get('slugA#1'), 1);
    assert.strictEqual(pageHits.get('slugA#2'), 1);
    assert.ok(progA.length >= 2 && progA[progA.length - 1].p === 2 && progA[progA.length - 1].t === 2);
    assert.ok(progB.length >= 2 && progB[progB.length - 1].p === 2 && progB[progB.length - 1].t === 2);
    assert.deepStrictEqual(Array.from(resA.map(r => r.id)), ['1', '2']);
    assert.deepStrictEqual(Array.from(resB.map(r => r.id)), ['1', '2']);
    assert.strictEqual(resA._partial, false);
    assert.strictEqual(resB._partial, false);

    // 2. 第 2 页返回 429 失败时保留第 1 页并标记 _partial === true
    const partialRes = await RM.fetchAllReviews('slugB', { maxPages: 3, concurrency: 1 });
    assert.strictEqual(pageHits.get('slugB#1'), 1);
    assert.ok(pageHits.get('slugB#2') >= 1);
    assert.deepStrictEqual(Array.from(partialRes.map(r => r.id)), ['10']);
    assert.strictEqual(partialRes._partial, true);
    assert.strictEqual(partialRes._failedAtPage, 2);
  });

  await test('[JavdbFusion/v7.450] LTX 正则紧贴变体 + safeCssUrl 防 Gfriends 双重 URL 编码', () => {
    const pickFn = (name) => {
      const m = javdbSrc.match(new RegExp(`(^|\\n)( +)function ${name}\\([^)]*\\)\\s*\\{`));
      assert.ok(m, `cannot find ${name}`);
      const indent = m[2];
      const start = m.index + m[1].length;
      const tail = javdbSrc.slice(start);
      const endMatch = tail.match(new RegExp(`\\n${indent}\\}`));
      assert.ok(endMatch, `cannot find end of ${name}`);
      return tail.slice(0, endMatch.index + endMatch[0].length);
    };
    const ctx = vm.createContext({ String, encodeURI });
    ['jfIsLtxText', 'safeImgUrl', 'safeCssUrl'].forEach((fn) => vm.runInContext(pickFn(fn), ctx));

    // LTX 紧贴变体命中
    for (const s of ['FHDLTX', 'LTXHD', '4KLTX', 'LXT4K', 'SSIS-123lxt破解', '2160pLTX', 'UHDLTXPRO', 'vr_ltx']) {
      assert.strictEqual(ctx.jfIsLtxText(s), true, `expected LTX hit for: ${s}`);
    }
    // 普通英文单词不误杀
    for (const s of ['voltx', 'defaultX', 'adultex', 'ltxword', 'contextltx']) {
      assert.strictEqual(ctx.jfIsLtxText(s), false, `expected LTX miss for: ${s}`);
    }

    // safeCssUrl：已编码 %E5%B0%8F 不二次编码
    const gfEncoded = 'https://cdn.jsdelivr.net/gh/gfriends/gfriends/Content/z-Derekhsu/%E5%B0%8F%E8%8A%B1.jpg';
    assert.strictEqual(ctx.safeCssUrl(gfEncoded), gfEncoded);
    assert.strictEqual(ctx.safeCssUrl(gfEncoded).includes('%25E5%25B0%258F'), false);

    // 未编码中文 / 空格 / 括号 / 引号安全编码与转义
    assert.strictEqual(
      ctx.safeCssUrl('https://cdn.example.com/a/小 花(1).jpg'),
      'https://cdn.example.com/a/%E5%B0%8F%20%E8%8A%B1\\(1\\).jpg'
    );
    assert.strictEqual(
      ctx.safeCssUrl("https://cdn.example.com/a'b(c).jpg"),
      "https://cdn.example.com/a\\'b\\(c\\).jpg"
    );
    assert.strictEqual(ctx.safeCssUrl('   '), '');
    assert.strictEqual(ctx.safeCssUrl(null), '');
  });

  await test('[JavdbFusion/v7.460] CompanionClient: 本地秒拖流注册 + 115 守护队列优先入队 + no_cookie/离线自动降级 + Token 零泄漏', async () => {
    const TOKEN = 'tok_secret_123';
    const makeCompanionEnv = (modeState) => {
      const reqs = [];
      const env = createMockEnv({
        pathname: '/v/companion-test',
        gmStorage: {
          jf_115_auto_silent_archive: false,
          jf_115_auto_organize: false
        },
        xhrHandler(opt) {
          reqs.push({
            method: opt.method || 'GET',
            url: String(opt.url || ''),
            headers: Object.assign({}, opt.headers || {}),
            data: opt.data,
            anonymous: Boolean(opt.anonymous)
          });
          const url = String(opt.url || '');
          if (url.includes('127.0.0.1:18755/api/115/enqueue')) {
            if (modeState.enqueue === 'ok') {
              const body = JSON.stringify({ ok: true, job: { id: 'j1' }, deduplicated: false });
              setTimeout(() => opt.onload && opt.onload({ status: 200, responseText: body }), 2);
            } else if (modeState.enqueue === 'no_cookie') {
              const body = JSON.stringify({ ok: false, error: 'no_cookie' });
              setTimeout(() => opt.onload && opt.onload({ status: 200, responseText: body }), 2);
            } else {
              setTimeout(() => opt.onerror && opt.onerror(new Error('ECONNREFUSED')), 2);
            }
            return { abort() {} };
          }
          if (url.includes('127.0.0.1:18755/api/media/register')) {
            const body = JSON.stringify({ ok: true, streamUrl: 'http://127.0.0.1:18755/api/media/stream/abc123' });
            setTimeout(() => opt.onload && opt.onload({ status: 200, responseText: body }), 2);
            return { abort() {} };
          }
          if (url.includes('115.com/?ct=offline&ac=space')) {
            const body = JSON.stringify({ state: true, sign: 'sig_fallback', time: 1700002000, user_id: 9527 });
            setTimeout(() => opt.onload && opt.onload({ status: 200, responseText: body }), 2);
            return { abort() {} };
          }
          if (url.includes('115.com/web/lixian/?ct=lixian&ac=add_task_url')) {
            const body = JSON.stringify({ state: true, info_hash: 'fallback_ok' });
            setTimeout(() => opt.onload && opt.onload({ status: 200, responseText: body }), 2);
            return { abort() {} };
          }
          setTimeout(() => opt.onload && opt.onload({ status: 200, responseText: '{"ok":true}' }), 2);
          return { abort() {} };
        }
      });
      vm.runInNewContext(instrumentJavdb('window.__F = FUSION;'), env.sandbox);
      return { env, reqs, F: env.sandbox.__F };
    };

    const assertNoTokenInLocalStorage = (lsMap) => {
      for (const [k, v] of lsMap.entries()) {
        assert.strictEqual(String(k).includes(TOKEN), false, 'token leaked in localStorage key');
        assert.strictEqual(String(v).includes(TOKEN), false, 'token leaked in localStorage value');
        assert.strictEqual(String(k).includes('jf_companion_token'), false, 'jf_companion_token key leaked in localStorage');
        assert.strictEqual(String(v).includes('jf_companion_token'), false, 'jf_companion_token value leaked in localStorage');
      }
    };

    // 1. 默认态 isActive() === false；配置 enabled + token 后为 true，且 localStorage 零泄漏
    const state = { enqueue: 'ok' };
    const ctx1 = makeCompanionEnv(state);
    assert.strictEqual(ctx1.F.companion.isActive(), false);
    ctx1.F.companion.setConf(ctx1.F.companion.KEYS.enabled, true);
    ctx1.F.companion.setConf(ctx1.F.companion.KEYS.token, TOKEN);
    assert.strictEqual(ctx1.F.companion.isActive(), true);
    assert.strictEqual(ctx1.env.gmMap.get('jf_companion_token'), TOKEN);
    assertNoTokenInLocalStorage(ctx1.env.lsMap);

    // 2. 伴侣返回 ok 时直接走 /api/115/enqueue（带 X-JF-Token），零请求发往 115.com
    const magOk = 'magnet:?xt=urn:btih:1111111111111111111111111111111111111111';
    const resOk = await ctx1.F.push115(magOk, { silent: true });
    assert.strictEqual(resOk.ok, true);
    assert.strictEqual(resOk.companion, true);
    assert.strictEqual(resOk.deduplicated, false);
    assert.strictEqual(resOk.job && resOk.job.id, 'j1');
    const enqReqs = ctx1.reqs.filter(r => r.url.includes('/api/115/enqueue'));
    assert.strictEqual(enqReqs.length, 1);
    assert.strictEqual(enqReqs[0].method, 'POST');
    assert.strictEqual(enqReqs[0].headers['X-JF-Token'], TOKEN);
    assert.strictEqual(ctx1.reqs.some(r => r.url.includes('115.com')), false);
    assertNoTokenInLocalStorage(ctx1.env.lsMap);

    // 3. 伴侣返回 no_cookie 时自动无缝降级回浏览器原生 115.com（GET space + POST add_task_url）
    state.enqueue = 'no_cookie';
    ctx1.reqs.length = 0;
    const magNoCookie = 'magnet:?xt=urn:btih:2222222222222222222222222222222222222222';
    const resNoCookie = await ctx1.F.push115(magNoCookie, { silent: true });
    assert.strictEqual(resNoCookie.ok, true);
    assert.ok(!resNoCookie.companion);
    assert.strictEqual(ctx1.reqs.filter(r => r.url.includes('/api/115/enqueue')).length, 1);
    assert.strictEqual(ctx1.reqs.filter(r => r.method === 'GET' && r.url.includes('115.com/?ct=offline&ac=space')).length, 1);
    assert.strictEqual(ctx1.reqs.filter(r => r.method === 'POST' && r.url.includes('115.com/web/lixian/?ct=lixian&ac=add_task_url')).length, 1);

    // 4. 伴侣网络失败时触发离线冷却并无缝降级回浏览器原生推送，不抛出未捕获异常
    const ctxOff = makeCompanionEnv({ enqueue: 'error' });
    ctxOff.F.companion.setConf(ctxOff.F.companion.KEYS.enabled, true);
    ctxOff.F.companion.setConf(ctxOff.F.companion.KEYS.token, TOKEN);
    const magOffline = 'magnet:?xt=urn:btih:3333333333333333333333333333333333333333';
    const resOffline = await ctxOff.F.push115(magOffline, { silent: true });
    assert.strictEqual(resOffline.ok, true);
    assert.ok(!resOffline.companion);
    assert.strictEqual(ctxOff.F.companion.isActive(), false);
    assert.strictEqual(ctxOff.reqs.filter(r => r.url.includes('/api/115/enqueue')).length, 1);
    assert.strictEqual(ctxOff.reqs.filter(r => r.method === 'GET' && r.url.includes('115.com/?ct=offline&ac=space')).length, 1);
    assert.strictEqual(ctxOff.reqs.filter(r => r.method === 'POST' && r.url.includes('115.com/web/lixian/?ct=lixian&ac=add_task_url')).length, 1);
    // 冷却期内再次调用 enqueue115 直接返回 offline_cooldown，不再发网络请求
    const reqCountBeforeCooldown = ctxOff.reqs.length;
    const coolRes = await ctxOff.F.companion.enqueue115({ link: magOffline });
    assert.strictEqual(coolRes.ok, false);
    assert.strictEqual(coolRes.error, 'offline_cooldown');
    assert.strictEqual(coolRes.offline, true);
    assert.strictEqual(ctxOff.reqs.length, reqCountBeforeCooldown);

    // 5. registerMedia 正确发送 POST /api/media/register 并返回 streamUrl
    const ctxReg = makeCompanionEnv({ enqueue: 'ok' });
    ctxReg.F.companion.setConf(ctxReg.F.companion.KEYS.enabled, true);
    ctxReg.F.companion.setConf(ctxReg.F.companion.KEYS.token, TOKEN);
    const regRes = await ctxReg.F.companion.registerMedia({ url: 'https://tencc3001.dmm.co.jp/pv/a.mp4', code: 'SSIS-001' });
    assert.strictEqual(regRes.ok, true);
    assert.strictEqual(regRes.streamUrl, 'http://127.0.0.1:18755/api/media/stream/abc123');
    const regReq = ctxReg.reqs.find(r => r.url.includes('/api/media/register'));
    assert.ok(regReq, 'expected POST /api/media/register request');
    assert.strictEqual(regReq.method, 'POST');
    assert.strictEqual(regReq.headers['X-JF-Token'], TOKEN);
    const regBody = JSON.parse(regReq.data);
    assert.strictEqual(regBody.url, 'https://tencc3001.dmm.co.jp/pv/a.mp4');
    assert.strictEqual(regBody.code, 'SSIS-001');
    assert.strictEqual(regBody.referer, 'https://www.dmm.co.jp/');
    assertNoTokenInLocalStorage(ctxReg.env.lsMap);
  });

  await test('[JavdbFusion/v7.470] cURL Cookie 预清洗 + LTX 发现库联动 + 空白警告条隐藏规则 + 顶栏防误触', async () => {
    const src = javdbSrc;
    // 1. 确保 .jf-ltx-hub-warn[hidden] 显式 display:none!important 防止空白橙框常显
    assert.ok(/\.jf-ltx-hub-warn\[hidden\][^{]*\{[^}]*display:\s*none\s*!important/i.test(src), 'missing .jf-ltx-hub-warn[hidden] display:none rule');
    // 2. 确保 Apple TV 顶栏不再硬编码居中压在详情页页签上方
    assert.strictEqual(/#emby-topbar\s+\.emby-topnav\{[^}]*left:50%/.test(src), false, 'appletv topnav should not be centered at left:50%');
    // 3. 验证 extract115CookieFromInput 正确提取 Copy as cURL / Cookie 头 / 裸串
    const mExt = src.match(/function extract115CookieFromInput\([\s\S]*?\n      \}/);
    assert.ok(mExt, 'extract115CookieFromInput not found');
    const fn = vm.runInNewContext(`(function(){ ${mExt[0]}; return extract115CookieFromInput; })()`);
    assert.strictEqual(
      fn("curl 'https://115.com/?ct=offline' \\\n  -H 'cookie: UID=1_A1; CID=abc; SEID=xyz'"),
      'UID=1_A1; CID=abc; SEID=xyz'
    );
    assert.strictEqual(
      fn("curl 'https://115.com/' -b 'UID=2_B2; CID=def; SEID=999'"),
      'UID=2_B2; CID=def; SEID=999'
    );
    assert.strictEqual(
      fn('Cookie: UID=3_C3; CID=ghi; SEID=000'),
      'UID=3_C3; CID=ghi; SEID=000'
    );
    // 4. 验证 LTX 实测发现库持久化键与回写函数存在
    assert.ok(src.includes("LTX_DISCOVERED_KEY = 'jf_ltx_discovered_v1'"), 'missing LTX_DISCOVERED_KEY');
    assert.ok(src.includes('function ltxRecordDiscovered('), 'missing ltxRecordDiscovered');
  });

  await test('[JavdbFusion/v7.480] applyRatingHeatmap 不误判标题「15分」 + ltxlib.dpdns.org 协议/路由隔离检查', async () => {
    const src = javdbSrc;
    // 1. 验证 applyRatingHeatmap 严格仅从 .score 节点读取评分，不扫标题的 "15分付き"
    const mHeat = src.match(/function applyRatingHeatmap\([\s\S]*?\n   \}/);
    assert.ok(mHeat, 'applyRatingHeatmap not found');
    assert.ok(mHeat[0].includes("item.querySelector('.score .value, .score')"), 'applyRatingHeatmap must scope regex to .score element');
    const scoreRe = /(?:^|[^\d.])([0-5](?:\.\d+)?)\s*分(?:[^\d]{0,16}(?:由\s*)?([\d,]+)\s*(?:人|則|条|條|票|評價|评价|votes?))?/i;
    // 标题 "【限定特典映像15分付き】" 即使不小心传入也不应被错切 15 里的 5
    assert.strictEqual(scoreRe.exec('【限定特典映像15分付き】'), null);
    const mReal = scoreRe.exec('  4.35分, 由832人評價');
    assert.ok(mReal);
    assert.strictEqual(parseFloat(mReal[1]), 4.35);
    assert.strictEqual(parseInt(mReal[2], 10), 832);
    // 2. 验证 ltxlib 元数据与协议严格兼容 JSON 字符串 detail + clouddownload.115.com/web/
    assert.ok(/\/\/\s*@match\s+https:\/\/ltxlib\.dpdns\.org\/\*/.test(src), 'missing @match ltxlib.dpdns.org');
    assert.ok(/\/\/\s*@connect\s+clouddownload\.115\.com/.test(src), 'missing @connect clouddownload.115.com');
    assert.ok(src.includes("url: 'https://clouddownload.115.com/web/'"), 'must POST to clouddownload.115.com/web/');
    assert.ok(src.includes("new URLSearchParams({ ac: 'add_task_urls' })"), 'must pass ac=add_task_urls in form body');
    assert.ok(src.includes("new CustomEvent('ltx115:result', { detail: JSON.stringify(obj)"), 'ltx115:result must serialize JSON string detail');
  });

  await test('[JavdbFusion/v7.481] ltxlib CSP 播控模式不挂页内 video + Gfriends 启动避让 IS_LTXLIB_SITE', async () => {
    const src = javdbSrc;
    // 1. GfriendsAvatarService ensureLoaded 与启动 setTimeout 必须避让 IS_LTXLIB_SITE
    const gfIdx = src.indexOf('const GfriendsAvatarService =');
    assert.ok(gfIdx >= 0, 'GfriendsAvatarService not found');
    const gfSlice = src.slice(gfIdx, gfIdx + 7000);
    assert.ok(
      /function ensureLoaded\(\)\s*\{\s*if\s*\(IS_LTXLIB_SITE\)\s*return Promise\.resolve\(null\);/.test(gfSlice),
      'GfriendsAvatarService.ensureLoaded must guard IS_LTXLIB_SITE'
    );
    assert.ok(
      /setTimeout\(function\s*\(\)\s*\{\s*if\s*\(IS_LTXLIB_SITE\)\s*return;\s*if\s*\(isPluginEnabled\('gfriendsAvatar'\)\)/.test(gfSlice),
      'GfriendsAvatarService startup timer must guard IS_LTXLIB_SITE'
    );

    // 2. openTrailerPlayer 在 IS_LTXLIB_SITE 下启用 CSP 播控分支，不向页内 <video> 赋值
    const otIdx = src.indexOf('function openTrailerPlayer(code)');
    assert.ok(otIdx >= 0, 'openTrailerPlayer not found');
    const otEnd = src.indexOf('const MAG_ICONS =', otIdx);
    const otSrc = src.slice(otIdx, otEnd > otIdx ? otEnd : otIdx + 30000);
    assert.ok(otSrc.includes('const isCspMode = IS_LTXLIB_SITE === true;'), 'openTrailerPlayer must derive isCspMode from IS_LTXLIB_SITE');
    assert.ok(otSrc.includes("'jf_companion_player'"), 'CSP mode must reuse named window jf_companion_player');
    assert.ok(otSrc.includes("'jf_ltxlib_auto_iina'"), 'CSP mode must persist jf_ltxlib_auto_iina');
    assert.ok(otSrc.includes("window.open(s.url, '_blank', 'noopener,noreferrer')"), 'CSP mode must provide new-tab noopener fallback');
    assert.ok(otSrc.includes("raw.replace(/\\/media\\/stream(?=\\/|\\?|#|$)/, '/player')"), 'CSP mode must fallback /media/stream -> /player');
    assert.ok(otSrc.includes("if (isCspMode) {\n          cspSelected = true;"), 'selectSource must short-circuit before applying <video> src in CSP mode');
    assert.ok(otSrc.indexOf('if (isCspMode) {\n          cspSelected = true;') < otSrc.indexOf('applyVideoSource('), 'CSP return must precede applyVideoSource');
    // 真实提取并验证 buildCompanionPlayerUrl 兜底逻辑
    const mBuilder = otSrc.match(/const buildCompanionPlayerUrl = (function\s*\([\s\S]*?\n      \};)/);
    assert.ok(mBuilder, 'buildCompanionPlayerUrl not found');
    const buildPlayerUrl = vm.runInNewContext(`(${mBuilder[1].replace(/;$/, '')})`);
    assert.strictEqual(
      buildPlayerUrl('http://127.0.0.1:18755/media/stream?id=abc&exp=123&sig=xyz', 'SSIS-001'),
      'http://127.0.0.1:18755/player?id=abc&exp=123&sig=xyz&code=SSIS-001'
    );
    assert.strictEqual(
      buildPlayerUrl('http://127.0.0.1:18755/media/stream?id=abc&code=OLD', 'SSIS-001'),
      'http://127.0.0.1:18755/player?id=abc&code=OLD'
    );
  });

  await test('[JavdbFusion/v7.483] ltxlib /movie/<CODE> 详情页适配 + registerMedia 透传 fallbackUrls + initGalleryCollect 避让 ltxlib', async () => {
    const src = javdbSrc;
    const readmeSrc = fs.readFileSync(path.join(repoRoot, 'README.md'), 'utf8');

    // 1. 版本号同步 >= 7.483-appletv-pro（当前版本校验见 v7.490 单测）
    assert.ok(/\/\/\s*@version\s+7\.(48[3-9]|49\d|5\d\d)-appletv-pro\b/.test(src), 'userscript @version must be >= 7.483-appletv-pro');
    assert.ok(/: '7\.(48[3-9]|49\d|5\d\d)-appletv-pro';/.test(src), 'VERSION fallback must be >= 7.483-appletv-pro');
    assert.ok(/7\.(48[3-9]|49\d|5\d\d)-appletv-pro/.test(readmeSrc), 'README.md must sync version >= 7.483-appletv-pro');

    // 2. initGalleryCollect 入口第一行避让 IS_LTXLIB_SITE
    const gcIdx = src.indexOf('function initGalleryCollect()');
    assert.ok(gcIdx >= 0, 'initGalleryCollect not found');
    const gcSlice = src.slice(gcIdx, gcIdx + 240);
    assert.ok(
      /function initGalleryCollect\(\)\s*\{\s*if\s*\(IS_LTXLIB_SITE\)\s*return;/.test(gcSlice),
      'initGalleryCollect must guard IS_LTXLIB_SITE on its first line'
    );

    // 3. CompanionClient.registerMedia 透传 fallbackUrls（过滤空值、最多 6 条）
    const rmIdx = src.indexOf('function registerMedia(payload, timeoutMs)');
    assert.ok(rmIdx >= 0, 'registerMedia not found');
    const rmEnd = src.indexOf('function purgeMediaCache', rmIdx);
    const rmSrc = src.slice(rmIdx, rmEnd);
    assert.ok(rmSrc.includes('fallbackUrls: Array.isArray(p.fallbackUrls) ? p.fallbackUrls.filter(Boolean).slice(0, 6) : []'), 'registerMedia must forward sanitized fallbackUrls');
    let capturedBody = null;
    const rmFn = vm.runInNewContext(`(${rmSrc.trim()})`, {
      req: (_m, _p, body) => { capturedBody = body; return Promise.resolve({ ok: true }); },
      guessReferer: () => 'https://www.dmm.co.jp/',
      navigator: { userAgent: 'UnitTestUA' }
    });
    await rmFn({
      url: 'https://tencc3001.dmm.co.jp/a.mp4',
      fallbackUrls: ['', 'https://cc3001.dmm.co.jp/1.mp4', null, 'https://cc3001.dmm.co.jp/2.mp4', '3', '4', '5', '6', '7'],
      code: 'DASS-254'
    });
    assert.deepStrictEqual(Array.from(capturedBody.fallbackUrls), ['https://cc3001.dmm.co.jp/1.mp4', 'https://cc3001.dmm.co.jp/2.mp4', '3', '4', '5', '6']);
    await rmFn({ url: 'https://tencc3001.dmm.co.jp/a.mp4', code: 'DASS-254' });
    assert.deepStrictEqual(Array.from(capturedBody.fallbackUrls), []);

    // 4. openTrailerPlayer: collectFallbackUrls 优先级 + 全部 4 处 registerMedia 均透传 fallbackUrls
    const otIdx = src.indexOf('function openTrailerPlayer(code)');
    assert.ok(otIdx >= 0, 'openTrailerPlayer not found');
    const otEnd = src.indexOf('const MAG_ICONS =', otIdx);
    const otSrc = src.slice(otIdx, otEnd > otIdx ? otEnd : otIdx + 36000);
    const regMatches = otSrc.match(/CompanionClient\.registerMedia\(\{[\s\S]*?\}/g) || [];
    assert.strictEqual(regMatches.length, 4, `expected 4 registerMedia calls in openTrailerPlayer, got ${regMatches.length}`);
    for (const m of regMatches) {
      assert.ok(m.includes('fallbackUrls: collectFallbackUrls(s)'), `registerMedia call missing fallbackUrls: ${m}`);
    }
    const cfMatch = otSrc.match(/const collectFallbackUrls = (function\s*\([\s\S]*?\n      \};)/);
    assert.ok(cfMatch, 'collectFallbackUrls not found');
    const cur = { url: 'https://tencc3001.dmm.co.jp/main.mp4', alt: 'https://cc3001.dmm.co.jp/alt-main.mp4' };
    const sampleSources = [
      cur,
      { url: 'https://unverified.example/u1.mp4', unverified: true },
      { url: 'https://cc3001.dmm.com/dead.mp4', _dead: true },
      { url: 'https://hls.example/master.m3u8', isHls: true },
      { url: 'http://127.0.0.1:18755/media/stream?id=1' },
      { url: 'https://cc3001.dmm.co.jp/alt-main.mp4' }, // duplicate
      { url: 'https://cc3001.dmm.com/v1.mp4', alt: 'https://cc3001.dmm.co.jp/v1-alt.mp4' },
      { url: 'https://cc3001.dmm.com/v2.mp4', alt: 'https://cc3001.dmm.co.jp/v2-alt.mp4' },
      { url: 'https://cc3001.dmm.com/v3.mp4', alt: 'https://cc3001.dmm.co.jp/v3-alt.mp4' }
    ];
    const collectFn = vm.runInNewContext(`(${cfMatch[1].replace(/;$/, '')})`, {
      sources: sampleSources,
      isHlsUrl: (u) => /\.m3u8(\?|#|$)/i.test(u || ''),
      CompanionClient: { isLocalLoopbackUrl: (u) => /^https?:\/\/127\.0\.0\.1(?::|\/|$)/i.test(u || '') }
    });
    assert.deepStrictEqual(Array.from(collectFn(cur)), [
      'https://cc3001.dmm.co.jp/alt-main.mp4',
      'https://cc3001.dmm.com/v1.mp4',
      'https://cc3001.dmm.co.jp/v1-alt.mp4',
      'https://cc3001.dmm.com/v2.mp4',
      'https://cc3001.dmm.co.jp/v2-alt.mp4',
      'https://cc3001.dmm.com/v3.mp4'
    ]);

    // 5. initLtxLibAdapter: /movie/<CODE> 详情页适配 + handleAdd115 回退 + 样式 + Observer
    const ltxIdx = src.indexOf('function initLtxLibAdapter()');
    assert.ok(ltxIdx >= 0, 'initLtxLibAdapter not found');
    const ltxEnd = src.indexOf('function init()', ltxIdx);
    const ltxSrc = src.slice(ltxIdx, ltxEnd);
    assert.ok(ltxSrc.includes("const DETAIL_ROUTE_RE = /^\\/movie\\/([^\\/?#]+)/i;"), 'missing DETAIL_ROUTE_RE');
    assert.ok(ltxSrc.includes('.jf-ltxlib-detail-bar{'), 'missing dark .jf-ltxlib-detail-bar CSS');
    assert.ok(ltxSrc.includes('html.jf-ltxlib-light .jf-ltxlib-detail-bar{'), 'missing light .jf-ltxlib-detail-bar CSS');
    assert.ok(ltxSrc.includes('extractDetailPageMeta()'), 'missing extractDetailPageMeta');
    assert.ok(
      /const card = findCardForLink\(u, detail && detail\.code\);\s*const meta = card \? extractCardMeta\(card\) : \(isMovieDetailRoute\(\) \? extractDetailPageMeta\(\) : extractCardMeta\(null\)\);/.test(ltxSrc),
      'handleAdd115 must fallback to extractDetailPageMeta on detail page'
    );
    assert.ok(
      /function scanPage\(\)\s*\{[\s\S]*?decorateMovieDetailPage\(\);\s*\}/.test(ltxSrc),
      'scanPage must invoke decorateMovieDetailPage()'
    );
    assert.ok(ltxSrc.includes("n.classList.contains('jf-ltxlib-detail-bar')"), 'MutationObserver must skip .jf-ltxlib-detail-bar');
    assert.ok(ltxSrc.includes("window.addEventListener('popstate', schedule);"), 'must listen for popstate on SPA navigation');

    // 6. 运行时验证 extractDetailPageMeta & decorateMovieDetailPage（幂等 + SPA 切换更新 + 离页清理）
    const extractSrcMatch = ltxSrc.match(/(function isMovieDetailRoute\(\)[\s\S]*?\n    \})/);
    const metaSrcMatch = ltxSrc.match(/(function extractDetailPageMeta\(\)[\s\S]*?\n    \})/);
    const decSrcMatch = ltxSrc.match(/(function decorateMovieDetailPage\(\)[\s\S]*?\n    \})/);
    assert.ok(extractSrcMatch && metaSrcMatch && decSrcMatch, 'detail helper functions must be extractable');

    const makeEl = (tag) => {
      const children = [];
      const el = {
        tagName: tag.toUpperCase(),
        className: '',
        textContent: '',
        title: '',
        href: '',
        target: '',
        rel: '',
        dataset: {},
        parentNode: null,
        children,
        listeners: {},
        appendChild(c) { c.parentNode = el; children.push(c); return c; },
        insertBefore(node, ref) {
          node.parentNode = el;
          const idx = ref ? children.indexOf(ref) : -1;
          if (idx >= 0) children.splice(idx, 0, node);
          else children.push(node);
          return node;
        },
        remove() {
          if (!el.parentNode) return;
          const arr = el.parentNode.children;
          const i = arr.indexOf(el);
          if (i >= 0) arr.splice(i, 1);
          el.parentNode = null;
        },
        addEventListener(ev, fn) { el.listeners[ev] = fn; },
        get nextSibling() {
          if (!el.parentNode) return null;
          const arr = el.parentNode.children;
          const i = arr.indexOf(el);
          return (i >= 0 && i + 1 < arr.length) ? arr[i + 1] : null;
        },
        get previousElementSibling() {
          if (!el.parentNode) return null;
          const arr = el.parentNode.children;
          const i = arr.indexOf(el);
          return i > 0 ? arr[i - 1] : null;
        }
      };
      return el;
    };
    const rootBox = makeEl('div');
    const quickActs = makeEl('div');
    quickActs.className = 'quick-acts';
    rootBox.appendChild(quickActs);

    let mockState = {
      pathname: '/movie/DASS-254',
      codeText: 'DASS-254',
      titleText: 'DASS-254 Sample Title',
      actors: ['Actor A', 'Actor B'],
      makerText: 'DAS!',
      javdbHref: 'https://javdb580.com/v/abc123'
    };
    const discovered = [];
    const openedTrailers = [];
    const openedPanels = [];

    const mockDoc = {
      createElement: makeEl,
      querySelector(sel) {
        if (sel === 'button.code-pill') return mockState.codeText ? { textContent: mockState.codeText } : null;
        if (sel === 'h1.detail-title') return mockState.titleText ? { textContent: mockState.titleText } : null;
        if (sel === 'button.meta-link') return mockState.makerText ? { textContent: mockState.makerText } : null;
        if (sel === 'a[href*="/v/"]') return mockState.javdbHref ? { getAttribute: () => mockState.javdbHref } : null;
        if (sel === '.quick-acts') return rootBox.children.includes(quickActs) ? quickActs : null;
        if (sel === '.resource-acts') return null;
        if (sel === '.detail-title') return mockState.titleText ? {} : null;
        if (sel === '.quick-acts, .resource-acts') return rootBox.children.includes(quickActs) ? quickActs : null;
        if (sel === '.jf-ltxlib-detail-bar') return rootBox.children.find((c) => c.className === 'jf-ltxlib-detail-bar') || null;
        return null;
      },
      querySelectorAll(sel) {
        if (sel === 'button.actor-chip') return mockState.actors.map((t) => ({ textContent: t }));
        return [];
      }
    };
    const ctx = vm.createContext({
      DETAIL_ROUTE_RE: /^\/movie\/([^\/?#]+)/i,
      location: { get pathname() { return mockState.pathname; } },
      document: mockDoc,
      queueDiscoveredRecord: (slug, code) => discovered.push({ slug, code }),
      FUSION: {
        normalizeCode: (c) => String(c || '').trim().toUpperCase(),
        openTrailer: (c) => openedTrailers.push(c),
        lookupMediaLocal: (c) => c === 'DASS-254'
          ? { hit: true, server: { type: 'jellyfin', name: 'JF' }, url: 'http://jf/item/1', names: ['JF'] }
          : { hit: false, server: { type: 'emby', name: 'Emby' }, url: 'http://emby/search?q=' + c, names: [] },
        pan115: {
          hasCachedHit: (c) => c === 'DASS-254',
          openPanel: (c) => openedPanels.push(c)
        }
      }
    });
    vm.runInContext(`${extractSrcMatch[1]}\n${metaSrcMatch[1]}\n${decSrcMatch[1]}`, ctx);

    const meta1 = JSON.parse(JSON.stringify(ctx.extractDetailPageMeta()));
    assert.deepStrictEqual(meta1, {
      code: 'DASS-254',
      title: 'DASS-254 Sample Title',
      actor: 'Actor A Actor B',
      maker: 'DAS!',
      slug: 'abc123'
    });

    ctx.decorateMovieDetailPage();
    let bar = mockDoc.querySelector('.jf-ltxlib-detail-bar');
    assert.ok(bar, 'detail bar must be injected');
    assert.strictEqual(bar.dataset.jfCode, 'DASS-254');
    assert.strictEqual(bar.previousElementSibling, quickActs);
    assert.deepStrictEqual(bar.children.map((c) => c.textContent), ['▶ 预告片', '▶ 在 Jellyfin 播放', '115 已存']);
    assert.deepStrictEqual(discovered, [{ slug: 'abc123', code: 'DASS-254' }]);
    bar.children[0].listeners.click({ preventDefault() {}, stopPropagation() {} });
    bar.children[2].listeners.click({ preventDefault() {}, stopPropagation() {} });
    assert.deepStrictEqual(openedTrailers, ['DASS-254']);
    assert.deepStrictEqual(openedPanels, ['DASS-254']);

    // 幂等：重复调用不重建节点
    const barRef = bar;
    ctx.decorateMovieDetailPage();
    assert.strictEqual(mockDoc.querySelector('.jf-ltxlib-detail-bar'), barRef);

    // SPA 切到另一部影片：自动更新按钮与 data-jf-code，且 URL 兜底生效
    mockState = {
      pathname: '/movie/ssis-999',
      codeText: '',
      titleText: 'SSIS-999 Another',
      actors: ['Actor Z'],
      makerText: 'S1',
      javdbHref: 'https://javdb580.com/v/xyz999'
    };
    ctx.decorateMovieDetailPage();
    bar = mockDoc.querySelector('.jf-ltxlib-detail-bar');
    assert.ok(bar && bar !== barRef);
    assert.strictEqual(bar.dataset.jfCode, 'SSIS-999');
    assert.deepStrictEqual(bar.children.map((c) => c.textContent), ['▶ 预告片', '🔍 媒体库搜索']);
    assert.deepStrictEqual(discovered[discovered.length - 1], { slug: 'xyz999', code: 'SSIS-999' });

    // SPA 返回列表页：自动清理旧详情操作条
    mockState = { pathname: '/', codeText: '', titleText: '', actors: [], makerText: '', javdbHref: '' };
    ctx.decorateMovieDetailPage();
    assert.strictEqual(mockDoc.querySelector('.jf-ltxlib-detail-bar'), null);
  });

  await test('[JavdbFusion/v7.490] CompanionClient: defaultIina 与 playerOnTop 透传 + openPlayer 请求体校验', async () => {
    const src = javdbSrc;
    const readmeSrc = fs.readFileSync(path.join(repoRoot, 'README.md'), 'utf8');

    // 1. 版本号同步 (>= 7.490-appletv-pro)
    const verM = src.match(/\/\/\s*@version\s+7\.(\d+)-appletv-pro\b/);
    assert.ok(verM && Number(verM[1]) >= 490, 'userscript @version must be >= 7.490-appletv-pro');
    const fallbackM = src.match(/:\s*'7\.(\d+)-appletv-pro';/);
    assert.ok(fallbackM && Number(fallbackM[1]) >= 490, 'VERSION fallback must be >= 7.490-appletv-pro');
    assert.ok(/7\.(?:49\d|5\d\d)-appletv-pro/.test(readmeSrc), 'README.md must sync version >= 7.490-appletv-pro');

    // 2. 运行真实 CompanionClient 校验 KEYS / 默认值 / openPlayer 请求体 onTop 透传
    const captured = [];
    const env = createMockEnv({
      pathname: '/v/ontop',
      xhrHandler(opt) {
        captured.push({ method: opt.method, url: opt.url, body: opt.data ? JSON.parse(opt.data) : null });
        setTimeout(() => {
          if (opt.onload) opt.onload({ status: 200, statusText: 'OK', responseText: JSON.stringify({ ok: true }) });
        }, 1);
        return { abort() {} };
      }
    });
    vm.runInNewContext(instrumentJavdb('window.__F = FUSION;'), env.sandbox);
    const comp = env.sandbox.__F ? env.sandbox.__F.companion : null;
    assert.ok(comp && comp.KEYS, 'FUSION.companion must be exposed');
    assert.strictEqual(comp.KEYS.defaultIina, 'jf_companion_default_iina');
    assert.strictEqual(comp.KEYS.playerOnTop, 'jf_companion_player_ontop');
    assert.strictEqual(comp.conf().defaultIina, false, 'defaultIina must default to false');
    assert.strictEqual(comp.conf().playerOnTop, true, 'playerOnTop must default to true');

    comp.setConf(comp.KEYS.enabled, true);
    comp.setConf(comp.KEYS.token, 'tok_ontop_test');
    const r1 = await comp.openPlayer({ url: 'http://127.0.0.1:18755/media/stream?id=1', player: 'iina', title: 'SSIS-001' });
    assert.strictEqual(r1.ok, true);
    assert.strictEqual(captured[0].url, 'http://127.0.0.1:18755/api/player/open');
    assert.strictEqual(captured[0].body.onTop, true, 'openPlayer must default onTop to true');

    comp.setConf(comp.KEYS.playerOnTop, false);
    assert.strictEqual(comp.conf().playerOnTop, false);
    await comp.openPlayer({ url: 'http://127.0.0.1:18755/media/stream?id=2', player: 'mpv', title: 'SSIS-002' });
    assert.strictEqual(captured[1].body.onTop, false, 'openPlayer must reflect playerOnTop=false');
    assert.strictEqual(captured[1].body.player, 'mpv');

    await comp.openPlayer({ url: 'http://127.0.0.1:18755/media/stream?id=3', onTop: true, title: 'SSIS-003' });
    assert.strictEqual(captured[2].body.onTop, true, 'explicit payload.onTop must override conf');

    // 3. openTrailerPlayer 守卫：defaultIina 自动拉起且避免网页 <video> 双重出声 + 现场快捷开关 + 设置页开关
    const otIdx = src.indexOf('function openTrailerPlayer(code)');
    assert.ok(otIdx >= 0, 'openTrailerPlayer not found');
    const otEnd = src.indexOf('const MAG_ICONS =', otIdx);
    const otSrc = src.slice(otIdx, otEnd > otIdx ? otEnd : otIdx + 40000);
    assert.ok(otSrc.includes('const isGlobalDefaultIina = function ()'), 'missing isGlobalDefaultIina');
    assert.ok(otSrc.includes('CompanionClient.conf().defaultIina'), 'isGlobalDefaultIina must check CompanionClient.conf().defaultIina');
    assert.ok(otSrc.includes('onTop: c.playerOnTop'), 'launchExternalPlayer must forward onTop: c.playerOnTop');
    assert.ok(otSrc.includes('const effOpts = autoExt ? Object.assign({}, opts, { play: false, skipPreload: true }) : opts;'), 'must skip <video> autoplay and preload when autoExt is active');
    assert.ok(otSrc.includes('play: (isCspMode || autoToExternal) ? false : (started || TrConf.autoplay)'), 'receiveSources must suppress <video> autoplay when defaultIina is active');
    assert.ok(otSrc.includes('id="jfTrailerDefaultIina"') && otSrc.includes('id="jfTrailerPlayerOnTop"'), 'trailer footer must expose quick toggles');
    assert.ok(otSrc.includes('id="jfTrailerLtxAutoIina"') && otSrc.includes('id="jfTrailerCspOnTop"'), 'CSP panel must expose quick toggles');
    assert.ok(otSrc.includes('置顶浮窗') && otSrc.includes('全片并发预读中'), 'toast copy must indicate on-top floating window and prefetch');

    // 4. renderCompanionTab 同步提供开关
    const rtIdx = src.indexOf('function renderCompanionTab()');
    assert.ok(rtIdx >= 0, 'renderCompanionTab not found');
    const rtEnd = src.indexOf('function ensureFusionStyle()', rtIdx);
    const rtSrc = src.slice(rtIdx, rtEnd > rtIdx ? rtEnd : rtIdx + 12000);
    assert.ok(rtSrc.includes('id="jfCompDefaultIina"'), 'renderCompanionTab missing #jfCompDefaultIina');
    assert.ok(rtSrc.includes('id="jfCompPlayerOnTop"'), 'renderCompanionTab missing #jfCompPlayerOnTop');
    assert.ok(rtSrc.includes('512KB 4 路并发全片预读'), 'renderCompanionTab description must mention 512KB 4-way prefetch');
  });

  await test('[JavdbFusion/v7.500] TrailerHlsRuntime (hls.js + GMHlsLoader) + 官方 /preview_url + 流畅优先/起播守卫/同步占坑小窗', async () => {
    const src = javdbSrc;
    const readmeSrc = fs.readFileSync(path.join(repoRoot, 'README.md'), 'utf8');

    // 1. 元数据与版本号同步
    assert.ok(/\/\/\s*@version\s+7\.5\d\d-appletv-pro\b/.test(src), 'userscript @version must be 7.5xx-appletv-pro');
    assert.ok(/: '7\.5\d\d-appletv-pro';/.test(src), 'VERSION fallback must be 7.5xx-appletv-pro');
    assert.ok(/\/\/\s*@require\s+https:\/\/cdn\.jsdelivr\.net\/npm\/hls\.js@1\.7\.2\/dist\/hls\.min\.js/.test(src), 'must @require hls.js@1.7.2');
    assert.ok(/\/\/\s*@connect\s+blxr5es\.com\b/.test(src), 'must @connect blxr5es.com');
    assert.ok(/\/\/\s*@connect\s+h1\.hnhr01\.com\b/.test(src), 'must @connect h1.hnhr01.com');
    assert.ok(readmeSrc.includes('7.500-appletv-pro') || readmeSrc.includes('7.510-appletv-pro'), 'README.md must mention 7.5xx-appletv-pro');

    // 2. 运行真实 TrailerHlsRuntime & fetchOfficialPreviewUrl
    const xhrCalls = [];
    const env = createMockEnv({
      pathname: '/v/hls500',
      xhrHandler(opt) {
        xhrCalls.push(opt);
        setTimeout(() => {
          const buf = new Uint8Array([0x47, 0x40, 0x11, 0x10]).buffer;
          if (opt.onload) opt.onload({ status: 200, statusText: 'OK', finalUrl: opt.url, response: opt.responseType === 'arraybuffer' ? buf : '#EXTM3U\n' });
        }, 1);
        return { abort() {} };
      }
    });
    // 注入 Mock Hls 类与详情页 preview_url DOM + fetch
    let destroyed = false;
    let lastLoadedUrl = '';
    class MockHls {
      static isSupported() { return true; }
      static Events = { MANIFEST_PARSED: 'manifestParsed', FRAG_BUFFERED: 'fragBuffered', ERROR: 'error' };
      static ErrorTypes = { NETWORK_ERROR: 'networkError', MEDIA_ERROR: 'mediaError' };
      static ErrorDetails = { FRAG_LOAD_ERROR: 'fragLoadError' };
      constructor(cfg) { this.cfg = cfg; this.handlers = {}; }
      on(ev, fn) { this.handlers[ev] = fn; }
      attachMedia(v) { this.media = v; }
      loadSource(u) { lastLoadedUrl = u; }
      startLoad() {}
      stopLoad() {}
      destroy() { destroyed = true; }
    }
    env.sandbox.Hls = MockHls;
    env.sandbox.window.Hls = MockHls;
    env.sandbox.fetch = async (url, init) => {
      assert.ok(String(url).includes('/v/hls500/preview_url'), 'must call /v/hls500/preview_url');
      assert.strictEqual(init.headers['X-CSRF-Token'], 'csrf-token-500');
      return {
        ok: true,
        async json() { return { url: 'https://cdn.blxr5es.com/preview_videos/demo/playlist.m3u8' }; }
      };
    };
    const origQS = env.sandbox.document.querySelector.bind(env.sandbox.document);
    env.sandbox.document.querySelector = (sel) => {
      if (sel.includes('preview-video[data-url]')) {
        return { getAttribute: (k) => (k === 'data-url' ? '/v/hls500/preview_url' : '') };
      }
      if (sel === 'meta[name="csrf-token"]') {
        return { getAttribute: (k) => (k === 'content' ? 'csrf-token-500' : '') };
      }
      if (sel.includes('first-block .value')) {
        return { textContent: 'SSIS-500' };
      }
      return origQS(sel);
    };

    vm.runInNewContext(instrumentJavdb('window.__F = FUSION;'), env.sandbox);
    const hlsRt = env.sandbox.__F.trailerHls;
    assert.strictEqual(hlsRt.canPlayHls(), true, 'canPlayHls must be true when Hls.isSupported()');
    assert.strictEqual(hlsRt.inferHlsHeaders('https://cc3001.dmm.com/hlsvideo/a.m3u8').Referer, 'https://www.dmm.co.jp/');

    // 测试 GMHlsLoader 拉取二进制 ts 分片
    const LoaderCls = hlsRt.createGmHlsLoader({ Referer: 'https://www.dmm.co.jp/' });
    const loader = new LoaderCls({});
    const loadedSeg = await new Promise((resolve, reject) => {
      loader.load(
        { url: 'https://cc3001.dmm.com/hlsvideo/seg0.ts', responseType: 'arraybuffer' },
        { maxLoadTimeMs: 5000 },
        { onSuccess: (resp) => resolve(resp), onError: (e) => reject(e) }
      );
    });
    assert.ok(
      Object.prototype.toString.call(loadedSeg.data) === '[object ArrayBuffer]' && loadedSeg.data.byteLength === 4,
      'GMHlsLoader must preserve cross-realm ArrayBuffer for .ts'
    );
    assert.strictEqual(xhrCalls[0].headers.Referer, 'https://www.dmm.co.jp/');

    // 测试 attach + teardownVideo 自动 destroy
    const fakeVideo = { pause() {}, removeAttribute() {}, load() {}, querySelectorAll() { return []; } };
    const att = hlsRt.attach(fakeVideo, 'https://cc3001.dmm.com/hlsvideo/playlist.m3u8', {});
    assert.strictEqual(att.mode, 'hlsjs');
    assert.strictEqual(lastLoadedUrl, 'https://cc3001.dmm.com/hlsvideo/playlist.m3u8');
    env.sandbox.__F.teardownVideo(fakeVideo);
    assert.strictEqual(destroyed, true, 'teardownVideo must destroy active hls.js instance');

    // 测试官方 /preview_url 动态接口
    const officialUrl = await env.sandbox.__F.fetchOfficialPreviewUrl('SSIS-500', null);
    assert.strictEqual(officialUrl, 'https://cdn.blxr5es.com/preview_videos/demo/playlist.m3u8');

    // 3. 关键播放器与 UI 源码守卫
    const otIdx = src.indexOf('function openTrailerPlayer(code)');
    const otEnd = src.indexOf('const MAG_ICONS =', otIdx);
    const otSrc = src.slice(otIdx, otEnd);
    assert.ok(otSrc.includes('preload="auto"'), 'trailer video must use preload="auto"');
    assert.ok(otSrc.includes('id="jfTrailerPrefer720"'), 'trailer footer must include #jfTrailerPrefer720');
    assert.ok(otSrc.includes('startupGuardTimer'), 'trailer must enforce startupGuardTimer');
    assert.ok(otSrc.includes("err.name === 'NotAllowedError'"), 'playCurrent must fallback to muted autoplay on NotAllowedError');
    assert.ok(otSrc.includes('jf_tr_pos_'), 'trailer must persist session playback position');
    assert.ok(otSrc.includes("preWin = window.open('', 'jf_companion_player'"), 'openCompanionWindow must pre-open named window synchronously');
    assert.ok(src.includes('id="jfTrPrefer720"'), 'renderTrailerTab must include #jfTrPrefer720');
  });

  await test('[JavdbFusion/v7.530] Pan115 列表直播按钮 + 伴侣代理流 resolveStreamInfo + 页内影院播放器 + reduced-motion', async () => {
    const src = javdbSrc;

    // 1. TrailerHlsRuntime header isolation for 115 proxy vs direct 115
    const apiCalls = [];
    const env = createMockEnv({
      pathname: '/rankings/movies',
      gmStore: {
        jf_115_list_play_btn: true,
        jf_115_card_play_mode: 'inline'
      },
      xhrHandler(opt) {
        apiCalls.push({ method: opt.method || 'GET', url: opt.url, data: opt.data || '', headers: opt.headers || {} });
        setTimeout(() => {
          if (String(opt.url).includes('/api/115/index/lookup')) {
            if (opt.onload) opt.onload({
              status: 200,
              responseText: JSON.stringify({
                ok: true,
                ready: true,
                hits: {
                  'SSIS-888': [
                    { fid: 'f1', cid: 'c1', parentCid: 'p1', name: 'SSIS-888.mp4', size: 5368709120, pickcode: 'pc888a', ext: 'mp4', isFile: true, isVideo: true },
                    { fid: 'f2', cid: 'c1', parentCid: 'p1', name: 'SSIS-888-B.mp4', size: 2147483648, pickcode: 'pc888b', ext: 'mp4', isFile: true, isVideo: true }
                  ]
                }
              })
            });
            return;
          }
          if (String(opt.url).includes('/api/115/stream')) {
            if (opt.onload) opt.onload({
              status: 200,
              responseText: JSON.stringify({
                ok: true,
                stream: { url: 'https://cpats01.115.com/live/pc888a/master.m3u8', userAgent: 'libmpv' },
                proxyUrl: 'http://10.0.0.1:18755/media/115/master.m3u8?pc=pc888a&exp=9999999999&sig=abcd'
              })
            });
            return;
          }
          if (String(opt.url).includes('https://115.com/api/video/m3u8/')) {
            if (opt.onload) opt.onload({
              status: 200,
              responseText: '#EXTM3U\n#EXT-X-STREAM-INF:BANDWIDTH=4000000\nhttps://115cdn.net/fallback/4m.m3u8\n'
            });
            return;
          }
          if (opt.onload) opt.onload({ status: 404, responseText: '{}' });
        }, 1);
        return { abort() {} };
      }
    });
    vm.runInNewContext(instrumentJavdb('window.__F = FUSION;'), env.sandbox);
    const F = env.sandbox.__F;
    F.companion.setConf(F.companion.KEYS.enabled, true);
    F.companion.setConf(F.companion.KEYS.url, 'http://10.0.0.1:18755');
    F.companion.setConf(F.companion.KEYS.token, 'tok-v7530-test');

    assert.strictEqual(
      Object.keys(F.trailerHls.inferHlsHeaders('http://10.0.0.1:18755/media/115/master.m3u8?pc=x')).length,
      0,
      'companion 115 HLS proxy must not leak JAVDB Referer'
    );
    assert.strictEqual(
      F.trailerHls.inferHlsHeaders('https://cpats01.115.com/foo/bar.m3u8').Referer,
      'https://115vod.com/',
      'direct 115 HLS must send 115vod Referer'
    );

    // 2. lookupIndexCodes batching & caching
    const res1 = await F.pan115.lookupIndexCodes(['ssis-888', 'SSIS-888', 'MIDV-999']);
    assert.strictEqual(res1.ready, true, 'lookupIndexCodes must return ready=true');
    assert.strictEqual(res1.hits['SSIS-888'].length, 2, 'must preserve multi-file hits sorted by size');
    assert.strictEqual(res1.hits['SSIS-888'][0].pickcode, 'pc888a', 'largest file must come first');
    assert.strictEqual(F.pan115.hasCachedHit('SSIS-888'), true, 'hasCachedHit must reflect index hit');
    assert.strictEqual(F.pan115.getCachedVideos('SSIS-888').length, 2, 'getCachedVideos must return cached items');
    const lookupCallsAfter1 = apiCalls.filter((c) => c.url.includes('/api/115/index/lookup')).length;
    assert.strictEqual(lookupCallsAfter1, 1, 'duplicate codes must coalesce into 1 batch call');

    const res2 = await F.pan115.lookupIndexCodes(['SSIS-888', 'MIDV-999']);
    assert.strictEqual(res2.hits['SSIS-888'].length, 2, 'second lookup must hit memory cache');
    const lookupCallsAfter2 = apiCalls.filter((c) => c.url.includes('/api/115/index/lookup')).length;
    assert.strictEqual(lookupCallsAfter2, 1, 'cached lookup must make 0 additional HTTP calls');

    // 3. resolveStreamInfo returns proxyUrl + directUrl via companion, and directUrl fallback when offline
    const sComp = await F.pan115.resolveStreamInfo('pc888a', 'iina');
    assert.strictEqual(sComp.via, 'companion');
    assert.ok(sComp.proxyUrl.includes('/media/115/master.m3u8'), 'resolveStreamInfo must expose proxyUrl');
    assert.ok(sComp.directUrl.includes('cpats01.115.com'), 'resolveStreamInfo must expose directUrl');
    assert.strictEqual(await F.pan115.resolveStreamUrl('pc888a', 'iina'), sComp.directUrl, 'resolveStreamUrl stays string compatible');

    F.companion.setConf(F.companion.KEYS.enabled, false);
    const sDirect = await F.pan115.resolveStreamInfo('pc888offline', 'web');
    assert.strictEqual(sDirect.via, 'direct');
    assert.strictEqual(sDirect.proxyUrl, '');
    assert.strictEqual(sDirect.directUrl, 'https://115cdn.net/fallback/4m.m3u8');

    // 4. Static UI, wiring, security & reduced-motion guardrails
    assert.ok(src.includes('function applyCard115Button('), 'must define applyCard115Button helper');
    assert.ok(src.includes("b115Btn.className = 'jf-rank-action jf-rank-pan115'"), 'list button must use .jf-rank-pan115');
    assert.ok(src.includes('actions.insertBefore(b115Btn, libBtn.nextSibling)'), '115 button must sit immediately next to .jf-rank-play');
    assert.ok(src.includes('function openWebPlayer(code, prefetchedVideos, opts)'), 'must define Pan115.openWebPlayer');
    assert.ok(src.includes('function playFromCard(code, prefetchedVideos)'), 'must define Pan115.playFromCard');
    assert.ok(src.includes("id=\"jf115ListPlayBtn\""), 'renderMagnetTab must include #jf115ListPlayBtn');
    assert.ok(src.includes("id=\"jf115CardPlayMode\""), 'renderMagnetTab must include #jf115CardPlayMode');
    assert.ok(src.includes('prefers-reduced-motion: reduce'), 'ensureFusionStyle must include prefers-reduced-motion: reduce');
    assert.ok(src.includes('.jf-rank-action.jf-rank-play.jf-lib-search'), 'must style unowned search pill neutrally');
    assert.ok(src.includes("ownUiSelector = '.jf-trailer-overlay, .jf-p115-overlay"), 'ownUiSelector must exclude .jf-p115-overlay');
    const owIdx = src.indexOf('async function openWebPlayer(code, prefetchedVideos, opts)');
    const owEnd = src.indexOf('async function playFromCard(code, prefetchedVideos)', owIdx);
    const owSrc = src.slice(owIdx, owEnd);
    assert.ok(!/\bonclick\s*=/i.test(owSrc), 'openWebPlayer must not contain inline onclick handlers');
    assert.ok(owSrc.includes('headers: playHeaders'), 'openWebPlayer must pass explicit playHeaders to TrailerHlsRuntime.attach');
    assert.ok(owSrc.includes('isCspMode'), 'openWebPlayer must handle ltxlib CSP mode safely');

    // 5. ltxlib v7.530 sync & style guardrails
    assert.ok(F.icons && F.icons.play && F.icons.search && F.icons.lib && F.icons.cloudPlay, 'FUSION.icons must expose all 4 inline SVGs');
    const ltxBlock = src.slice(src.indexOf('function initLtxLibAdapter()'));
    assert.ok(ltxBlock.includes('.jf-ltxlib-pill.is-115:hover'), 'ensureLtxLibStyle must style .jf-ltxlib-pill.is-115:hover');
    assert.ok(ltxBlock.includes('prefers-reduced-motion: reduce'), 'ensureLtxLibStyle must include prefers-reduced-motion: reduce');
    assert.ok(ltxBlock.includes("container.querySelector('.jf-ltxlib-pill.is-hit, .jf-ltxlib-pill.is-search')"), 'attachLtx115Button must insert right after media library pill');
    assert.ok(ltxBlock.includes('p115Conf.listPlayBtn !== false'), 'ltxlib refreshLtx115Batch/decorateCard must respect listPlayBtn');
  });

  console.log(`\nALL ${passed} UNIT TESTS PASSED!`);
  process.exit(0);
}

runAll();
