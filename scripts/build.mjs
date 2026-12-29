import esbuild from 'esbuild';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const rootDir = path.resolve(__dirname, '..');
const pkg = JSON.parse(fs.readFileSync(path.join(rootDir, 'package.json'), 'utf8'));
const VERSION = String(pkg.version || '8.0.0');

const USER_SCRIPT_HEADER = `// ==UserScript==
// @name         JavdbFusion (Cinema × Linear Hybrid · 115 · Emby/Jellyfin · Trailer · LTX)
// @namespace    com.local.javdbemby
// @version      ${VERSION}
// @description  重构版 JavdbFusion v8.0：极简 Cinema × Linear Hybrid 深浅双模界面、115 + Go 伴侣 v2.0 极速索引与多端播放、Emby/Jellyfin 媒体库联动、多源预告片 (hls.js + 秒拖缓存 + IINA 置顶)、LTX 双源雷达、短评真时间排序与 ltxlib.dpdns.org 零污染独立适配。
// @author       huai3
// @homepageURL  https://github.com/huai3/JavdbFusion
// @supportURL   https://github.com/huai3/JavdbFusion/issues
// @downloadURL  https://raw.githubusercontent.com/huai3/JavdbFusion/main/JavdbFusion.user.js
// @updateURL    https://raw.githubusercontent.com/huai3/JavdbFusion/main/JavdbFusion.user.js
// @match        *://javdb.com/*
// @match        *://*.javdb.com/*
// @match        *://javdb*.com/*
// @match        *://*.javdb*.com/*
// @match        https://jdforrepam.com/*
// @match        https://*.jdforrepam.com/*
// @match        https://ltxlib.dpdns.org/*
// @include      *://*javdb*.com/*
// @include      *://*jdforrepam.com/*
// @connect      jdforrepam.com
// @connect      jdbstatic.com
// @connect      c0.jdbstatic.com
// @connect      blxr5es.com
// @connect      h1.hnhr01.com
// @connect      115.com
// @connect      webapi.115.com
// @connect      proapi.115.com
// @connect      115vod.com
// @connect      clouddownload.115.com
// @connect      dmm.co.jp
// @connect      dmm.com
// @connect      www.dmm.co.jp
// @connect      api.dmm.com
// @connect      cc3001.dmm.com
// @connect      cc3001.dmm.co.jp
// @connect      tencc3001.dmm.co.jp
// @connect      smovie.1pondo.tv
// @connect      smovie.caribbeancom.com
// @connect      www.heyzo.com
// @connect      my.cdn.tokyo-hot.com
// @connect      api.javspyl.eu.org
// @connect      translate.googleapis.com
// @connect      translate-pa.googleapis.com
// @connect      subtitlecat.com
// @connect      ltxlib.dpdns.org
// @connect      javdb.com
// @connect      javdb580.com
// @connect      127.0.0.1
// @connect      localhost
// @connect      *
// @grant        GM_xmlhttpRequest
// @grant        GM_getValue
// @grant        GM_setValue
// @grant        GM_registerMenuCommand
// @grant        GM_setClipboard
// @require      https://cdn.jsdelivr.net/npm/hls.js@1.7.2/dist/hls.min.js
// @run-at       document-start
// @license      MIT
// ==/UserScript==
`;

const outfile = path.join(rootDir, 'JavdbFusion.user.js');

await esbuild.build({
  entryPoints: [path.join(rootDir, 'src', 'entry.ts')],
  outfile,
  bundle: true,
  format: 'iife',
  target: ['chrome110', 'safari16'],
  platform: 'browser',
  charset: 'utf8',
  minify: false,
  legalComments: 'inline',
  loader: {
    '.css': 'text',
  },
  define: {
    __JF_VERSION__: JSON.stringify(VERSION),
  },
  banner: {
    js: USER_SCRIPT_HEADER,
  },
});

const stat = fs.statSync(outfile);
const lines = fs.readFileSync(outfile, 'utf8').split('\n').length;
console.log(`Built JavdbFusion.user.js v${VERSION}: ${lines} lines, ${(stat.size / 1024).toFixed(1)} KB`);
