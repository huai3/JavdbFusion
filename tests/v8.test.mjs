import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';

import {
  buildTryCodes,
  extractCodeFromLink,
  extractCodeFromText,
  matchesMovieCode,
  normalizeCode,
} from '../src/shared/code.ts';
import { coreMd5 } from '../src/core/vip-bypass.ts';
import { escapeHtml, formatBytes, safeCssUrl, safeHref } from '../src/shared/dom.ts';
import { isExcludedFromMemo, isPoisonedResponse } from '../src/shared/net.ts';
import { extractLinksFromText, isLtxText, sortReviews } from '../src/services/reviews.ts';
import { CompanionClient, extract115CookieFromInput } from '../src/services/companion.ts';
import { buildExternalPlayerHref } from '../src/services/pan115.ts';
import {
  parseDmmBitrateEntry,
  pickPreferredSource,
  sortTrailerSources,
} from '../src/services/trailer.ts';
import { upgradeCoverUrl } from '../src/javdb/list-view.ts';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const repoRoot = path.resolve(__dirname, '..');

test('code parsing & normalization aligns with Go companion', () => {
  assert.equal(normalizeCode('waaa00395'), 'WAAA-395');
  assert.equal(normalizeCode('fc2-ppv-1234567'), 'FC2-1234567');
  assert.equal(extractCodeFromText('www.98T.la@WAAA-395.mp4'), 'WAAA-395');
  assert.equal(extractCodeFromText('hhd800.com@300MIUM-1024.mp4'), '300MIUM-1024');
  assert.equal(extractCodeFromText('FHD-1080P.mp4'), '');
  assert.equal(extractCodeFromText('1.mp4'), '');
  assert.equal(
    extractCodeFromLink('ed2k://|file|YUJ-011.mp4|7381222682|0123456789ABCDEF0123456789ABCDEF|/'),
    'YUJ-011',
  );
  assert.equal(
    extractCodeFromLink('ed2k://|file|hhd800.com%40SNOS-112-LTX.mp4|1000|0123456789ABCDEF0123456789ABCDEF|/'),
    'SNOS-112',
  );
  assert.equal(
    extractCodeFromLink('magnet:?xt=urn:btih:0123456789abcdef0123456789abcdef01234567&dn=SAME-710+1080p'),
    'SAME-710',
  );
  assert.equal(matchesMovieCode('SSIS-011.mp4', 'SSIS-01'), false);
  assert.equal(matchesMovieCode('FC2-PPV-1234567.mp4', 'FC2-1234567'), true);
  assert.ok(buildTryCodes('WAAA-395').includes('WAAA00395'));
});

test('dom safety helpers prevent XSS & double URL encoding', () => {
  assert.equal(escapeHtml('<img src=x onerror="1">'), '&lt;img src=x onerror=&quot;1&quot;&gt;');
  assert.equal(safeHref('javascript:alert(1)'), '#');
  assert.equal(safeHref('https://www.dmm.co.jp/'), 'https://www.dmm.co.jp/');
  assert.equal(safeCssUrl('https://cdn.example.com/%E5%A5%B3.jpg'), 'https://cdn.example.com/%E5%A5%B3.jpg');
  assert.equal(formatBytes(7381222682), '6.87 GB');
});

test('network memo excludes dynamic 115/companion APIs and poisoned CF pages', () => {
  assert.equal(isExcludedFromMemo('https://webapi.115.com/files/search?search_value=YUJ-011'), true);
  assert.equal(isExcludedFromMemo('http://10.0.0.1:18755/api/115/index/lookup'), true);
  assert.equal(isExcludedFromMemo('https://www.dmm.co.jp/service/digitalapi/-/html5_player/'), false);
  assert.equal(
    isPoisonedResponse('https://javdb.com/v/abc', { status: 200, responseText: '<title>Just a moment...</title>' }),
    true,
  );
  assert.equal(
    isPoisonedResponse('https://www.dmm.co.jp/test', { status: 200, responseText: 'このサービスはお住まいの地域からは' }),
    true,
  );
});

test('companion cURL cookie extractor cleans headers and quotes', () => {
  const curl = "curl 'https://115.com/' \\\n  -H 'cookie: UID=abc; CID=def; SEID=xyz' \\\n  -H 'accept: */*'";
  assert.equal(extract115CookieFromInput(curl), 'UID=abc; CID=def; SEID=xyz');
  assert.equal(extract115CookieFromInput('Cookie: UID=1; CID=2; UID=3'), 'UID=3; CID=2');
});

test('reviews parser detects LTX variants, bare 40-hex hashes, and sorts chronologically', () => {
  assert.equal(isLtxText('FHDLTX 4K 资源'), true);
  assert.equal(isLtxText('LXT4K 破解'), true);
  const links = extractLinksFromText(
    'hash: 0123456789abcdef0123456789abcdef01234567 ed2k://|file|YUJ-011.mp4|100|0123456789abcdef0123456789abcdef|/',
  );
  assert.equal(links.magnets.length, 1);
  assert.equal(links.ed2ks.length, 1);

  const sorted = sortReviews(
    [
      { id: '1', author: 'a', date: '2026-12-01', likes: 99, score: '', content: '', magnets: [], ed2ks: [], isLtx: false },
      { id: '2', author: 'b', date: '2026-12-29', likes: 0, score: '', content: '', magnets: [], ed2ks: [], isLtx: false },
      { id: '5', author: 'c', date: '2026-12-29', likes: 1, score: '', content: '', magnets: [], ed2ks: [], isLtx: false },
    ],
    'newest',
  );
  assert.deepEqual(
    sorted.map((r) => r.id),
    ['5', '2', '1'],
  );
});

test('F8 MD5 implementation matches standard test vector', () => {
  assert.equal(coreMd5('abc'), '900150983cd24fb0d6963f7d28e17f72');
});

test('DMM trailer quality parsing handles suffix, string bitrates, sorting, and smooth preference', () => {
  const hhb = parseDmmBitrateEntry({ bitrate: '3000kbps', src: '//cc3001.dmm.co.jp/pv/tok/1start695_hhb.mp4' });
  assert.equal(hhb?.label, 'DMM 1080p');
  assert.equal(hhb?.quality, 1080);
  assert.equal(hhb?.url, 'https://cc3001.dmm.co.jp/pv/tok/1start695_hhb.mp4');

  const dmbW = parseDmmBitrateEntry({ bitrate: '1500kbps', src: '//tencc3001.dmm.co.jp/pv/tok/ssis00001dmb_w.mp4' });
  assert.equal(dmbW?.label, 'DMM 480p 宽');
  assert.equal(dmbW?.quality, 480);

  const mhbW = parseDmmBitrateEntry({ bitrate: '2000kbps', src: 'https://cc3001.dmm.co.jp/pv/tok/abc_mhb_w.mp4' });
  assert.equal(mhbW?.label, 'DMM 720p 宽');
  assert.equal(mhbW?.quality, 720);

  const hmb = parseDmmBitrateEntry({ bitrate: '2000kbps', src: 'https://cc3001.dmm.co.jp/pv/tok/abc_hmb.mp4' });
  assert.equal(hmb?.label, 'DMM 720p');
  assert.equal(hmb?.rank, 80);

  const mhb = parseDmmBitrateEntry({ bitrate: '1800kbps', src: 'https://cc3001.dmm.co.jp/pv/tok/abc_mhb.mp4' });
  assert.equal(mhb?.label, 'DMM 576p');

  const mmb = parseDmmBitrateEntry({ bitrate: '1000kbps', src: 'https://cc3001.dmm.co.jp/pv/tok/abc_mmb.mp4' });
  assert.equal(mmb?.label, 'DMM 432p');

  const dmS = parseDmmBitrateEntry({ bitrate: '500kbps', src: 'https://cc3001.dmm.co.jp/pv/tok/abc_dm_s.mp4' });
  assert.equal(dmS?.label, 'DMM 360p');

  const smS = parseDmmBitrateEntry({ bitrate: '300kbps', src: 'https://cc3001.dmm.co.jp/pv/tok/abc_sm_s.mp4' });
  assert.equal(smS?.label, 'DMM 240p');

  const fallbackBr = parseDmmBitrateEntry({ bitrate: '2800kbps', src: 'https://cc3001.dmm.co.jp/pv/tok/custom_stream.mp4' });
  assert.equal(fallbackBr?.label, 'DMM 1080p');
  assert.equal(fallbackBr?.quality, 1080);

  const dupHhb = parseDmmBitrateEntry({ bitrate: '3000kbps', src: 'https://tencc3001.dmm.co.jp/pv/tok/1start695_hhb.mp4' });
  const sorted = sortTrailerSources([smS, dmS, mmb, dmbW, mhb, mhbW, hmb, hhb, dupHhb].filter(Boolean));
  assert.deepEqual(
    sorted.map((s) => s.label),
    ['DMM 1080p', 'DMM 720p', 'DMM 720p 宽', 'DMM 576p', 'DMM 480p 宽', 'DMM 432p', 'DMM 360p', 'DMM 240p'],
  );

  assert.equal(pickPreferredSource(sorted, false).label, 'DMM 1080p');
  assert.equal(pickPreferredSource(sorted, true).label, 'DMM 720p');
});

test('upgradeCoverUrl upgrades thumbs and small_covers to covers with safe fallback', () => {
  assert.deepEqual(upgradeCoverUrl('https://c0.jdbstatic.com/thumbs/ab/abc123.jpg'), {
    hd: 'https://c0.jdbstatic.com/covers/ab/abc123.jpg',
    fallback: 'https://c0.jdbstatic.com/thumbs/ab/abc123.jpg',
  });
  assert.deepEqual(upgradeCoverUrl('https://c0.jdbstatic.com/small_covers/ab/abc123.jpg'), {
    hd: 'https://c0.jdbstatic.com/covers/ab/abc123.jpg',
    fallback: 'https://c0.jdbstatic.com/thumbs/ab/abc123.jpg',
  });
  assert.equal(upgradeCoverUrl('https://c0.jdbstatic.com/covers/ab/abc123.jpg'), null);
  assert.equal(upgradeCoverUrl('data:image/png;base64,aaaa'), null);
  assert.equal(upgradeCoverUrl(''), null);
});

test('115 external player href and referer handle direct and loopback proxy URLs', () => {
  assert.equal(CompanionClient.guessReferer('https://cpats01.115.com/abc/test.m3u8'), 'https://115vod.com/');
  assert.equal(CompanionClient.guessReferer('https://cdn.115cdn.net/seg/1.ts'), 'https://115vod.com/');

  const directHref = buildExternalPlayerHref('iina', 'https://cpats01.115.com/a.m3u8', {
    userAgent: 'Mozilla/5.0 Test',
    referer: 'https://115vod.com/',
    title: 'BDA-082',
    onTop: true,
  });
  assert.ok(directHref.startsWith('iina://open?'));
  const directParams = new URLSearchParams(directHref.slice('iina://open?'.length));
  assert.equal(directParams.get('url'), 'https://cpats01.115.com/a.m3u8');
  assert.equal(directParams.get('mpv_user-agent'), 'Mozilla/5.0 Test');
  assert.equal(directParams.get('mpv_referrer'), 'https://115vod.com/');
  assert.equal(directParams.get('mpv_force-media-title'), 'BDA-082');
  assert.equal(directParams.get('mpv_ontop'), 'yes');
  assert.equal(directParams.get('mpv_cache'), 'yes');
  assert.equal(directParams.get('mpv_demuxer-max-bytes'), '150MiB');

  const localHref = buildExternalPlayerHref('iina', 'http://127.0.0.1:18755/media/115/master.m3u8?pc=x', {
    userAgent: 'libmpv',
    referer: 'https://115vod.com/',
    title: 'BDA-082',
  });
  const localParams = new URLSearchParams(localHref.slice('iina://open?'.length));
  assert.equal(localParams.get('mpv_user-agent'), null);
  assert.equal(localParams.get('mpv_referrer'), null);
  assert.equal(localParams.get('mpv_force-media-title'), 'BDA-082');
});

test('built JavdbFusion.user.js meets v8.0.2 architectural guarantees', () => {
  const bundle = fs.readFileSync(path.join(repoRoot, 'JavdbFusion.user.js'), 'utf8');
  assert.ok(bundle.includes('@version      8.0.2'));
  assert.ok(bundle.includes('https://www.dmm.co.jp/search/=/searchstr='));
  assert.ok(bundle.includes('indexVersion'));
  assert.ok(bundle.includes('detailFallback'));
  assert.ok(bundle.includes('extractCodeFromLink'));
  assert.ok(bundle.includes('jf-hide-native'));
  assert.ok(bundle.includes('jf-hide-soft'));
  assert.ok(bundle.includes('jf-pane-preview'));
  assert.ok(bundle.includes('parseDmmBitrateEntry'));
  assert.ok(bundle.includes('.movie-list.h'));
  assert.ok(bundle.includes('.movie-list.v'));
  assert.ok(bundle.includes('upgradeCoverUrl'));
  assert.ok(bundle.includes('object-position: right center'));
  assert.equal(/backdrop-filter\s*:/i.test(bundle), false);
  assert.ok(bundle.length < 350 * 1024, `expected slim bundle <350KB, got ${bundle.length}`);
});
