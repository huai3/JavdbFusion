// ==UserScript==
// @name         JavdbFusion (Cinema × Linear Hybrid · 115 · Emby/Jellyfin · Trailer · LTX)
// @namespace    com.local.javdbemby
// @version      8.0.2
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

"use strict";
(() => {
  // src/styles/tokens.css
  var tokens_default = '/* Cinema × Linear Hybrid Design Tokens — zero backdrop-filter, zero 3D tilt */\n:root,\nhtml.jf-dark {\n  --jf-bg: #0b0c0f;\n  --jf-surface: #13151b;\n  --jf-surface-2: #191c24;\n  --jf-surface-hover: #212530;\n  --jf-border: rgba(255, 255, 255, 0.085);\n  --jf-border-strong: rgba(255, 255, 255, 0.17);\n  --jf-fg: #f3f2ee;\n  --jf-fg-2: #9ba1ae;\n  --jf-fg-3: #6c7280;\n  --jf-accent: #f3f2ee;\n  --jf-accent-fg: #0b0c0f;\n  --jf-emby: #34d399;\n  --jf-emby-bg: rgba(52, 211, 153, 0.11);\n  --jf-emby-bd: rgba(52, 211, 153, 0.28);\n  --jf-jf: #a78bfa;\n  --jf-jf-bg: rgba(167, 139, 250, 0.13);\n  --jf-jf-bd: rgba(167, 139, 250, 0.30);\n  --jf-115: #38bdf8;\n  --jf-115-bg: rgba(56, 189, 248, 0.12);\n  --jf-115-bd: rgba(56, 189, 248, 0.30);\n  --jf-ltx: #fb7185;\n  --jf-ltx-bg: rgba(244, 63, 94, 0.13);\n  --jf-ltx-bd: rgba(244, 63, 94, 0.34);\n  --jf-gold: #e8be6a;\n  --jf-gold-bg: rgba(217, 164, 65, 0.12);\n  --jf-gold-bd: rgba(217, 164, 65, 0.34);\n  --jf-warn: #fbbf24;\n  --jf-err: #f87171;\n  --jf-shadow: 0 12px 32px rgba(0, 0, 0, 0.42);\n  --jf-font: -apple-system, BlinkMacSystemFont, "SF Pro Text", "Inter", "PingFang SC", sans-serif;\n  --jf-mono: ui-monospace, "SF Mono", Menlo, Monaco, Consolas, monospace;\n}\n\nhtml.jf-light {\n  --jf-bg: #f7f6f2;\n  --jf-surface: #ffffff;\n  --jf-surface-2: #efede7;\n  --jf-surface-hover: #e6e3da;\n  --jf-border: rgba(24, 24, 22, 0.09);\n  --jf-border-strong: rgba(24, 24, 22, 0.18);\n  --jf-fg: #181816;\n  --jf-fg-2: #575650;\n  --jf-fg-3: #838179;\n  --jf-accent: #181816;\n  --jf-accent-fg: #f7f6f2;\n  --jf-emby: #15803d;\n  --jf-emby-bg: rgba(21, 128, 61, 0.08);\n  --jf-emby-bd: rgba(21, 128, 61, 0.25);\n  --jf-jf: #6d28d9;\n  --jf-jf-bg: rgba(109, 40, 217, 0.08);\n  --jf-jf-bd: rgba(109, 40, 217, 0.24);\n  --jf-115: #0369a1;\n  --jf-115-bg: rgba(2, 132, 199, 0.09);\n  --jf-115-bd: rgba(2, 132, 199, 0.26);\n  --jf-ltx: #be123c;\n  --jf-ltx-bg: rgba(225, 29, 72, 0.08);\n  --jf-ltx-bd: rgba(225, 29, 72, 0.25);\n  --jf-gold: #9a6708;\n  --jf-gold-bg: rgba(180, 125, 22, 0.09);\n  --jf-gold-bd: rgba(180, 125, 22, 0.28);\n  --jf-warn: #b45309;\n  --jf-err: #b91c1c;\n  --jf-shadow: 0 12px 28px rgba(24, 24, 22, 0.14);\n}\n\n.jf-ico {\n  display: block;\n  flex: 0 0 auto;\n}\n\n.jf-dot {\n  width: 6px;\n  height: 6px;\n  border-radius: 999px;\n  background: currentColor;\n  display: inline-block;\n  flex: 0 0 auto;\n}\n\n.jf-pill {\n  display: inline-flex;\n  align-items: center;\n  gap: 5px;\n  height: 26px;\n  padding: 0 9px;\n  border-radius: 6px;\n  font-size: 12px;\n  font-weight: 560;\n  line-height: 1;\n  font-family: var(--jf-font);\n  border: 1px solid var(--jf-border);\n  background: var(--jf-surface-2);\n  color: var(--jf-fg);\n  text-decoration: none;\n  cursor: pointer;\n  white-space: nowrap;\n  transition: background-color 0.14s ease, border-color 0.14s ease, color 0.14s ease;\n}\n\n.jf-pill:hover {\n  background: var(--jf-surface-hover);\n  border-color: var(--jf-border-strong);\n  color: var(--jf-fg);\n}\n\n.jf-pill:disabled {\n  opacity: 0.52;\n  cursor: not-allowed;\n}\n\n.jf-pill.is-primary {\n  background: var(--jf-accent);\n  color: var(--jf-accent-fg);\n  border-color: transparent;\n}\n\n.jf-pill.is-primary:hover {\n  opacity: 0.9;\n  color: var(--jf-accent-fg);\n}\n\n.jf-pill.is-ghost {\n  background: transparent;\n  border-color: transparent;\n  color: var(--jf-fg-2);\n}\n\n.jf-pill.is-ghost:hover {\n  background: var(--jf-surface-2);\n  border-color: var(--jf-border);\n  color: var(--jf-fg);\n}\n\n.jf-pill.is-outline {\n  background: transparent;\n  border-color: var(--jf-border);\n  color: var(--jf-fg-2);\n}\n\n.jf-pill.is-emby {\n  background: var(--jf-emby-bg);\n  border-color: var(--jf-emby-bd);\n  color: var(--jf-emby);\n}\n\n.jf-pill.is-jellyfin {\n  background: var(--jf-jf-bg);\n  border-color: var(--jf-jf-bd);\n  color: var(--jf-jf);\n}\n\n.jf-pill.is-115 {\n  background: var(--jf-115-bg);\n  border-color: var(--jf-115-bd);\n  color: var(--jf-115);\n}\n\n.jf-pill.is-115:hover {\n  background: #0284c7;\n  border-color: #0284c7;\n  color: #fff;\n}\n\n.jf-pill.is-ltx {\n  background: var(--jf-ltx-bg);\n  border-color: var(--jf-ltx-bd);\n  color: var(--jf-ltx);\n}\n\n.jf-pill.is-gold {\n  background: var(--jf-gold-bg);\n  border-color: var(--jf-gold-bd);\n  color: var(--jf-gold);\n}\n\n@media (prefers-reduced-motion: reduce) {\n  .jf-pill,\n  .jf-toast,\n  .movie-list .item .box {\n    transition: none;\n  }\n}\n';

  // src/styles/javdb.css
  var javdb_default = '/* Cinema × Linear Hybrid — JAVDB Theme Stylesheet */\nhtml,\nbody {\n  background: var(--jf-bg);\n  color: var(--jf-fg);\n  font-family: var(--jf-font);\n  margin: 0;\n}\n\nbody.jf-active {\n  padding-top: 52px;\n}\n\nbody.jf-active .navbar.is-fixed-top,\nbody.jf-active > nav.navbar,\nbody.jf-active .header,\nbody.jf-active .top-bar {\n  display: none;\n}\n\nbody.jf-active .section,\nbody.jf-active .container,\nbody.jf-active .hero,\nbody.jf-active .box,\nbody.jf-active .panel,\nbody.jf-active .message,\nbody.jf-active .message-body,\nbody.jf-active .tabs a {\n  background-color: transparent;\n  color: var(--jf-fg);\n}\n\nbody.jf-active .section {\n  padding-top: 20px;\n}\n\n/* ==================== Topbar ==================== */\n#jf-topbar {\n  position: fixed;\n  top: 0;\n  left: 0;\n  right: 0;\n  height: 52px;\n  z-index: 900;\n  background: var(--jf-bg);\n  border-bottom: 1px solid var(--jf-border);\n  display: flex;\n  align-items: center;\n  gap: 8px;\n  padding: 0 18px;\n}\n\n.jf-brand {\n  display: inline-flex;\n  align-items: center;\n  gap: 8px;\n  color: var(--jf-fg);\n  font-weight: 700;\n  font-size: 14px;\n  letter-spacing: -0.02em;\n  text-decoration: none;\n  white-space: nowrap;\n  margin-right: 6px;\n}\n\n.jf-brand:hover {\n  color: var(--jf-fg);\n}\n\n.jf-brand-ver {\n  font-family: var(--jf-mono);\n  font-size: 11px;\n  font-weight: 600;\n  color: var(--jf-fg-3);\n  border: 1px solid var(--jf-border);\n  background: var(--jf-surface-2);\n  border-radius: 4px;\n  padding: 1px 5px;\n}\n\n.jf-top-nav {\n  display: flex;\n  align-items: center;\n  gap: 4px;\n}\n\n.jf-more-wrap {\n  position: relative;\n}\n\n.jf-dropdown {\n  position: absolute;\n  top: calc(100% + 6px);\n  left: 0;\n  min-width: 152px;\n  background: var(--jf-surface);\n  border: 1px solid var(--jf-border-strong);\n  border-radius: 8px;\n  padding: 4px;\n  box-shadow: var(--jf-shadow);\n  display: none;\n  flex-direction: column;\n  z-index: 950;\n}\n\n.jf-dropdown.is-open {\n  display: flex;\n}\n\n.jf-dropdown.is-right {\n  left: auto;\n  right: 0;\n}\n\n.jf-dropdown a,\n.jf-dropdown button {\n  display: flex;\n  align-items: center;\n  gap: 8px;\n  width: 100%;\n  padding: 7px 10px;\n  border: 0;\n  border-radius: 5px;\n  background: transparent;\n  color: var(--jf-fg);\n  font-size: 12.5px;\n  text-align: left;\n  text-decoration: none;\n  cursor: pointer;\n}\n\n.jf-dropdown a:hover,\n.jf-dropdown button:hover {\n  background: var(--jf-surface-2);\n}\n\n.jf-top-right {\n  margin-left: auto;\n  display: flex;\n  align-items: center;\n  gap: 8px;\n}\n\n.jf-search-form {\n  display: flex;\n  align-items: center;\n  background: var(--jf-surface);\n  border: 1px solid var(--jf-border);\n  border-radius: 6px;\n  height: 30px;\n  padding: 0 8px;\n  gap: 6px;\n  width: 210px;\n}\n\n.jf-search-form:focus-within {\n  border-color: var(--jf-border-strong);\n}\n\n.jf-search-form input {\n  flex: 1;\n  min-width: 0;\n  background: transparent;\n  border: 0;\n  outline: none;\n  color: var(--jf-fg);\n  font-size: 12.5px;\n  font-family: var(--jf-font);\n}\n\n.jf-search-form input::placeholder {\n  color: var(--jf-fg-3);\n}\n\n.jf-kbd {\n  font-family: var(--jf-mono);\n  font-size: 10.5px;\n  color: var(--jf-fg-3);\n  border: 1px solid var(--jf-border);\n  border-radius: 4px;\n  padding: 0 4px;\n  line-height: 16px;\n}\n\n/* ==================== Movie Grid Cards ==================== */\nbody.jf-active .movie-list {\n  display: grid !important;\n  grid-template-columns: repeat(auto-fill, minmax(220px, 1fr)) !important;\n  gap: 14px !important;\n  margin: 12px 0 24px !important;\n}\n\n/* 大封面 (.movie-list.h): 完整横向大卡（1440px 下约 4 列） */\nbody.jf-active .movie-list.h {\n  grid-template-columns: repeat(auto-fill, minmax(275px, 1fr)) !important;\n  gap: 16px !important;\n}\n\n/* 小封面 (.movie-list.v): 紧凑竖版海报墙（1440px 下约 7 列） */\nbody.jf-active .movie-list.v {\n  grid-template-columns: repeat(auto-fill, minmax(168px, 1fr)) !important;\n  gap: 10px !important;\n}\n\nbody.jf-active .movie-list .item {\n  width: auto !important;\n  padding: 0 !important;\n  margin: 0 !important;\n}\n\nbody.jf-active .movie-list .item a.box,\nbody.jf-active .movie-list .item .box {\n  display: flex;\n  flex-direction: column;\n  height: 100%;\n  padding: 0;\n  background: var(--jf-surface);\n  border: 1px solid var(--jf-border);\n  border-radius: 10px;\n  overflow: hidden;\n  box-shadow: none;\n  transition: border-color 0.14s ease, transform 0.14s ease;\n}\n\nbody.jf-active .movie-list .item:hover .box {\n  border-color: var(--jf-border-strong);\n  transform: translateY(-1px);\n}\n\nbody.jf-active .movie-list .item.jf-ltx-hit .box {\n  border-color: var(--jf-ltx-bd);\n}\n\nbody.jf-active .movie-list.jf-ltx-only .item:not(.jf-ltx-hit) {\n  display: none;\n}\n\nbody.jf-active .movie-list .item .cover {\n  position: relative !important;\n  padding: 0 !important;\n  margin: 0 !important;\n  height: auto !important;\n  aspect-ratio: 3 / 2 !important;\n  overflow: hidden !important;\n  background: var(--jf-surface-2) !important;\n}\n\nbody.jf-active .movie-list.h .item .cover {\n  aspect-ratio: 3 / 2 !important;\n}\n\nbody.jf-active .movie-list.v .item .cover {\n  aspect-ratio: 5 / 7 !important;\n}\n\nbody.jf-active .movie-list .item .cover img {\n  position: static !important;\n  width: 100% !important;\n  height: 100% !important;\n  max-width: none !important;\n  object-fit: cover !important;\n  object-position: center !important;\n  display: block !important;\n}\n\nbody.jf-active .movie-list.v .item .cover img {\n  object-position: right center !important;\n}\n\nbody.jf-active .movie-list .item .video-title {\n  padding: 10px 11px 4px;\n  color: var(--jf-fg);\n  font-size: 12.5px;\n  line-height: 1.45;\n  display: -webkit-box;\n  -webkit-line-clamp: 2;\n  -webkit-box-orient: vertical;\n  overflow: hidden;\n}\n\nbody.jf-active .movie-list.v .item .video-title {\n  padding: 8px 9px 3px;\n  font-size: 12px;\n}\n\nbody.jf-active .movie-list .item .video-title strong {\n  font-family: var(--jf-mono);\n  font-size: 12px;\n  font-weight: 700;\n  color: var(--jf-fg);\n  margin-right: 4px;\n}\n\nbody.jf-active .movie-list .item .score,\nbody.jf-active .movie-list .item .meta {\n  padding: 0 11px 4px;\n  color: var(--jf-fg-2);\n  font-size: 11.5px;\n}\n\nbody.jf-active .movie-list.v .item .score,\nbody.jf-active .movie-list.v .item .meta {\n  padding: 0 9px 3px;\n  font-size: 11px;\n}\n\nbody.jf-active .movie-list .item .tags {\n  padding: 4px 11px 10px;\n  margin-top: auto;\n  display: flex;\n  flex-wrap: wrap;\n  gap: 5px;\n  align-items: center;\n}\n\nbody.jf-active .movie-list.v .item .tags {\n  padding: 3px 9px 8px;\n}\n\nbody.jf-active .movie-list.v .jf-card-actions .jf-pill {\n  height: 24px;\n  padding: 0 7px;\n  font-size: 11px;\n}\n\n.jf-ltx-badge {\n  position: absolute;\n  top: 7px;\n  right: 7px;\n  z-index: 4;\n  font-family: var(--jf-mono);\n  font-size: 10.5px;\n  font-weight: 700;\n  padding: 2px 6px;\n  border-radius: 5px;\n  background: rgba(190, 18, 60, 0.9);\n  color: #fff;\n  border: 1px solid rgba(255, 255, 255, 0.16);\n}\n\n.jf-card-actions {\n  display: flex;\n  flex-wrap: wrap;\n  align-items: center;\n  gap: 5px;\n  width: 100%;\n  padding-top: 7px;\n  margin-top: 4px;\n  border-top: 1px solid var(--jf-border);\n}\n\n/* ==================== E5 Hidden Funnel Filter ==================== */\n.jf-list-bar {\n  display: flex;\n  align-items: center;\n  justify-content: flex-end;\n  gap: 8px;\n  margin: 0 0 8px;\n  position: relative;\n}\n\n.jf-funnel-btn {\n  position: relative;\n  width: 28px;\n  height: 28px;\n  display: inline-flex;\n  align-items: center;\n  justify-content: center;\n  border-radius: 6px;\n  border: 1px solid transparent;\n  background: transparent;\n  color: var(--jf-fg-3);\n  cursor: pointer;\n}\n\n.jf-funnel-btn:hover,\n.jf-funnel-btn.is-active {\n  background: var(--jf-surface-2);\n  border-color: var(--jf-border);\n  color: var(--jf-fg);\n}\n\n.jf-funnel-dot {\n  position: absolute;\n  top: 4px;\n  right: 4px;\n  width: 6px;\n  height: 6px;\n  border-radius: 999px;\n  background: var(--jf-115);\n}\n\n.jf-filter-pop {\n  position: absolute;\n  right: 0;\n  top: calc(100% + 6px);\n  z-index: 600;\n  background: var(--jf-surface);\n  border: 1px solid var(--jf-border-strong);\n  border-radius: 10px;\n  padding: 12px;\n  min-width: 270px;\n  box-shadow: var(--jf-shadow);\n  display: none;\n  flex-direction: column;\n  gap: 10px;\n  font-size: 12px;\n}\n\n.jf-filter-pop.is-open {\n  display: flex;\n}\n\n.jf-filter-row {\n  display: flex;\n  flex-wrap: wrap;\n  gap: 5px;\n}\n\n.jf-filter-label {\n  font-size: 11.5px;\n  color: var(--jf-fg-3);\n  margin-bottom: 4px;\n}\n\n/* ==================== Detail Hero & Tabs ==================== */\n#jf-detail-hero {\n  background: var(--jf-surface);\n  border: 1px solid var(--jf-border);\n  border-radius: 12px;\n  padding: 18px;\n  margin-bottom: 16px;\n  display: grid;\n  grid-template-columns: minmax(260px, 42%) 1fr;\n  gap: 20px;\n  align-items: start;\n}\n\n@media (max-width: 820px) {\n  #jf-detail-hero {\n    grid-template-columns: 1fr;\n  }\n}\n\n.jf-hero-cover {\n  border-radius: 8px;\n  overflow: hidden;\n  border: 1px solid var(--jf-border);\n  background: var(--jf-surface-2);\n  aspect-ratio: 3 / 2;\n}\n\n.jf-hero-cover img {\n  width: 100%;\n  height: 100%;\n  object-fit: cover;\n  display: block;\n}\n\n.jf-hero-head {\n  display: flex;\n  flex-wrap: wrap;\n  align-items: center;\n  gap: 8px;\n  margin-bottom: 10px;\n}\n\n.jf-hero-code {\n  font-family: var(--jf-mono);\n  font-size: 20px;\n  font-weight: 700;\n  color: var(--jf-fg);\n  letter-spacing: -0.02em;\n}\n\n.jf-hero-title {\n  font-size: 15px;\n  font-weight: 560;\n  line-height: 1.5;\n  color: var(--jf-fg);\n  margin: 0 0 4px;\n}\n\n.jf-hero-trans {\n  font-size: 12.5px;\n  color: var(--jf-fg-3);\n  margin: 0 0 12px;\n}\n\n.jf-hero-meta {\n  display: grid;\n  grid-template-columns: repeat(2, minmax(0, 1fr));\n  gap: 7px 14px;\n  font-size: 12.5px;\n  color: var(--jf-fg-2);\n  margin-bottom: 10px;\n}\n\n.jf-hero-meta-full {\n  grid-column: 1 / -1;\n}\n\n.jf-hero-meta strong {\n  color: var(--jf-fg-3);\n  font-weight: 500;\n  margin-right: 4px;\n}\n\n.jf-meta-links {\n  display: inline-flex;\n  flex-wrap: wrap;\n  gap: 4px;\n  vertical-align: middle;\n}\n\n.jf-meta-link {\n  display: inline-flex;\n  align-items: center;\n  padding: 1px 7px;\n  border-radius: 5px;\n  background: var(--jf-surface-2);\n  border: 1px solid var(--jf-border);\n  color: var(--jf-fg);\n  font-size: 11.5px;\n  line-height: 1.5;\n  text-decoration: none;\n  transition: background-color 0.14s ease, border-color 0.14s ease, color 0.14s ease;\n}\n\n.jf-meta-link:hover {\n  background: var(--jf-surface-hover);\n  border-color: var(--jf-border-strong);\n  color: var(--jf-fg);\n}\n\n.jf-meta-link.is-male {\n  color: var(--jf-fg-3);\n}\n\n.jf-meta-link.is-tag {\n  background: transparent;\n  color: var(--jf-fg-2);\n  font-size: 11px;\n}\n\n.jf-hero-tags {\n  display: flex;\n  flex-wrap: wrap;\n  gap: 4px;\n  margin-bottom: 12px;\n}\n\n.jf-hero-acts {\n  display: flex;\n  flex-wrap: wrap;\n  align-items: center;\n  gap: 8px;\n  padding-top: 12px;\n  border-top: 1px solid var(--jf-border);\n}\n\n.jf-acts-spacer {\n  flex: 1 1 auto;\n}\n\n.jf-detail-tabs {\n  display: flex;\n  align-items: center;\n  gap: 4px;\n  border-bottom: 1px solid var(--jf-border);\n  margin-bottom: 14px;\n  overflow-x: auto;\n}\n\n.jf-dtab {\n  display: inline-flex;\n  align-items: center;\n  gap: 6px;\n  border: 0;\n  border-bottom: 2px solid transparent;\n  background: transparent;\n  color: var(--jf-fg-2);\n  font-size: 13px;\n  font-weight: 600;\n  padding: 9px 12px;\n  cursor: pointer;\n  white-space: nowrap;\n}\n\n.jf-dtab:hover {\n  color: var(--jf-fg);\n}\n\n.jf-dtab.is-active {\n  color: var(--jf-fg);\n  border-bottom-color: var(--jf-accent);\n}\n\n.jf-dtab-cnt {\n  font-family: var(--jf-mono);\n  font-size: 11px;\n  font-weight: 500;\n  color: var(--jf-fg-3);\n  background: var(--jf-surface-2);\n  border: 1px solid var(--jf-border);\n  border-radius: 999px;\n  padding: 0 6px;\n  line-height: 17px;\n}\n\n.jf-dtab.is-active .jf-dtab-cnt {\n  color: var(--jf-fg);\n  border-color: var(--jf-border-strong);\n}\n\n.jf-section-card {\n  background: var(--jf-surface);\n  border: 1px solid var(--jf-border);\n  border-radius: 10px;\n  padding: 14px;\n  margin-bottom: 12px;\n}\n\n/* ==================== LTX Dual-Source Hub ==================== */\n.jf-ltx-hub-head {\n  display: flex;\n  flex-wrap: wrap;\n  align-items: center;\n  justify-content: space-between;\n  gap: 8px;\n  margin-bottom: 10px;\n}\n\n.jf-ltx-hub-list {\n  display: flex;\n  flex-direction: column;\n  gap: 7px;\n}\n\n.jf-ltx-row {\n  display: flex;\n  flex-wrap: wrap;\n  align-items: center;\n  justify-content: space-between;\n  gap: 8px;\n  padding: 8px 10px;\n  background: var(--jf-surface-2);\n  border: 1px solid var(--jf-border);\n  border-radius: 7px;\n  font-size: 12px;\n}\n\n.jf-ltx-row-name {\n  font-family: var(--jf-mono);\n  font-weight: 600;\n  color: var(--jf-fg);\n  word-break: break-all;\n}\n\n.jf-ltx-row-meta {\n  color: var(--jf-fg-3);\n  font-size: 11.5px;\n  margin-left: 6px;\n}\n\n.jf-ltx-warn {\n  margin-top: 8px;\n  padding: 7px 10px;\n  border-radius: 6px;\n  background: rgba(217, 119, 6, 0.12);\n  border: 1px solid rgba(217, 119, 6, 0.3);\n  color: var(--jf-warn);\n  font-size: 12px;\n}\n\n.jf-ltx-warn[hidden] {\n  display: none;\n}\n\n/* ==================== Native Detail Hiding & Managed Panes ==================== */\nbody.jf-active .jf-hide-native {\n  display: none !important;\n}\n\nbody.jf-active .jf-hide-soft {\n  position: absolute !important;\n  left: 0 !important;\n  top: 0 !important;\n  width: 0 !important;\n  height: 0 !important;\n  overflow: visible !important;\n  opacity: 0 !important;\n  pointer-events: none !important;\n  z-index: 2147483000 !important;\n}\n\nbody.jf-active .jf-hide-soft .dropdown-menu,\nbody.jf-active .jf-hide-soft .modal,\nbody.jf-active .jf-hide-soft .modal-background,\nbody.jf-active .jf-hide-soft .modal-card {\n  pointer-events: auto !important;\n}\n\nbody.jf-active .jf-hide-soft:has(.is-active) {\n  opacity: 1 !important;\n  pointer-events: auto !important;\n}\n\nbody.jf-active #jf-detail-shell .columns[data-controller="movie-tab"] {\n  margin: 0 !important;\n  padding: 0 !important;\n}\n\nbody.jf-active #jf-detail-shell .columns[data-controller="movie-tab"] > .column {\n  padding: 0 !important;\n}\n\nbody.jf-active #jf-detail-shell .columns[data-controller="movie-tab"] .tabs {\n  display: none !important;\n}\n\n/* ==================== Preview Tab Grid (removes native white border) ==================== */\n.jf-preview-card .tile-images.preview-images {\n  display: grid !important;\n  grid-template-columns: repeat(auto-fill, minmax(210px, 1fr));\n  gap: 10px;\n  margin: 0 !important;\n  padding: 0 !important;\n}\n\n.jf-preview-card .tile-images.preview-images .tile-item,\n.jf-preview-card .tile-images.preview-images .preview-video-container {\n  display: block !important;\n  position: relative !important;\n  aspect-ratio: 16 / 10;\n  width: 100% !important;\n  height: auto !important;\n  padding: 0 !important;\n  margin: 0 !important;\n  background: var(--jf-surface-2) !important;\n  border: 1px solid var(--jf-border) !important;\n  border-radius: 8px !important;\n  overflow: hidden !important;\n  box-shadow: none !important;\n  cursor: zoom-in;\n}\n\n.jf-preview-card .tile-images.preview-images .preview-video-container {\n  cursor: pointer;\n}\n\n.jf-preview-card .tile-images.preview-images .tile-item img,\n.jf-preview-card .tile-images.preview-images .preview-video-container img,\n.jf-preview-card .tile-images.preview-images .preview-video-container .video-cover {\n  width: 100% !important;\n  height: 100% !important;\n  max-width: none !important;\n  object-fit: cover !important;\n  display: block !important;\n  transition: transform 0.18s ease;\n}\n\n.jf-preview-card .tile-images.preview-images .tile-item:hover img,\n.jf-preview-card .tile-images.preview-images .preview-video-container:hover img {\n  transform: scale(1.03);\n}\n\n.jf-preview-card .tile-images.preview-images .preview-video-container > span:not(.jf-pv-badge),\n.jf-preview-card .tile-images.preview-images .preview-video-container .play-button {\n  display: none !important;\n}\n\n.jf-pv-badge {\n  position: absolute;\n  left: 50%;\n  top: 50%;\n  transform: translate(-50%, -50%);\n  padding: 6px 13px;\n  border-radius: 999px;\n  background: rgba(11, 12, 15, 0.86);\n  border: 1px solid rgba(255, 255, 255, 0.24);\n  color: #f3f2ee;\n  font-size: 12px;\n  font-weight: 600;\n  white-space: nowrap;\n  pointer-events: none;\n  z-index: 3;\n}\n\n/* ==================== Native Magnet, Lists & Recommendations Contrast ==================== */\nbody.jf-active #magnets-content .item {\n  background: var(--jf-surface);\n  border: 1px solid var(--jf-border);\n  border-radius: 8px;\n  padding: 10px 12px;\n  margin-bottom: 8px;\n  color: var(--jf-fg);\n}\n\nbody.jf-active #magnets-content .item.jf-is-ltx {\n  border-color: var(--jf-ltx-bd);\n}\n\nbody.jf-active #magnets-content .name,\nbody.jf-active #magnets-content .meta,\nbody.jf-active .review-item,\nbody.jf-active .review-item p,\nbody.jf-active .review-title {\n  color: var(--jf-fg);\n}\n\nbody.jf-active #jf-pane-list [data-movie-tab-target="lists"],\nbody.jf-active #jf-pane-list .list-item,\nbody.jf-active #jf-pane-list .movie-list-item,\nbody.jf-active #jf-pane-list .box {\n  background: var(--jf-surface);\n  border-color: var(--jf-border);\n  color: var(--jf-fg);\n}\n\nbody.jf-active #jf-pane-list .list-item,\nbody.jf-active #jf-pane-list .movie-list-item,\nbody.jf-active #jf-pane-list .box {\n  border: 1px solid var(--jf-border);\n  border-radius: 8px;\n  padding: 10px 12px;\n  margin-bottom: 8px;\n}\n\nbody.jf-active #jf-pane-list .media,\nbody.jf-active #jf-pane-list .title,\nbody.jf-active #jf-pane-list a {\n  color: var(--jf-fg);\n}\n\nbody.jf-active #jf-pane-list a:hover {\n  color: var(--jf-115);\n}\n\nbody.jf-active .section h3.title,\nbody.jf-active .section h4.title {\n  color: var(--jf-fg);\n}\n\nbody.jf-active .app-desktop-banner,\nbody.jf-active .app-mobile-banner,\nbody.jf-active .moj-content,\nbody.jf-active .sda-content,\nbody.jf-active [class*="moj-"],\nbody.jf-active [class*="sda-"] {\n  display: none !important;\n}\n\nbody.jf-active .movie-meta-info,\nbody.jf-active .panel-block {\n  color: var(--jf-fg);\n  border-color: var(--jf-border);\n}\n\nbody.jf-active .jf-hidden-pane {\n  display: none;\n}\n\n/* Compact subtitle strip */\n.jf-sub-bar {\n  padding: 10px 14px;\n}\n\n.jf-sub-toggle {\n  width: 100%;\n  display: flex;\n  align-items: center;\n  justify-content: space-between;\n  background: transparent;\n  border: 0;\n  color: var(--jf-fg-2);\n  font-size: 12.5px;\n  font-weight: 560;\n  cursor: pointer;\n  padding: 0;\n}\n\n.jf-sub-body {\n  margin-top: 10px;\n  padding-top: 10px;\n  border-top: 1px solid var(--jf-border);\n  display: flex;\n  flex-wrap: wrap;\n  gap: 8px;\n  align-items: center;\n}\n\n.jf-sub-body[hidden] {\n  display: none;\n}\n\n.jf-mag-tools {\n  display: inline-flex;\n  align-items: center;\n  gap: 5px;\n  margin-left: 8px;\n  vertical-align: middle;\n}\n\n.jf-review-bar {\n  display: flex;\n  flex-wrap: wrap;\n  align-items: center;\n  justify-content: space-between;\n  gap: 8px;\n  margin-bottom: 10px;\n}\n\n.jf-review-card {\n  background: var(--jf-surface-2);\n  border: 1px solid var(--jf-border);\n  border-radius: 8px;\n  padding: 11px 13px;\n  margin-bottom: 8px;\n  font-size: 13px;\n  color: var(--jf-fg);\n}\n\n.jf-review-meta {\n  display: flex;\n  flex-wrap: wrap;\n  gap: 10px;\n  font-size: 11.5px;\n  color: var(--jf-fg-3);\n  margin-bottom: 6px;\n}\n\n.jf-review-body {\n  white-space: pre-wrap;\n  word-break: break-word;\n  line-height: 1.55;\n  color: var(--jf-fg);\n}\n\n.jf-review-acts {\n  display: flex;\n  flex-wrap: wrap;\n  gap: 6px;\n  margin-top: 8px;\n}\n\n.jf-scroll-status {\n  text-align: center;\n  font-size: 12px;\n  color: var(--jf-fg-3);\n  padding: 16px 0 28px;\n}\n\n@media (max-width: 720px) {\n  .jf-search-form {\n    width: 130px;\n  }\n  .jf-brand-ver {\n    display: none;\n  }\n}\n';

  // src/styles/overlays.css
  var overlays_default = "/* Shared Overlays: Trailer Player, 115 Cinema Player, Unified Settings Modal, Toast */\n.jf-toast {\n  position: fixed;\n  left: 50%;\n  bottom: 24px;\n  transform: translate(-50%, 10px);\n  z-index: 2147483500;\n  padding: 9px 15px;\n  border-radius: 8px;\n  background: var(--jf-surface);\n  color: var(--jf-fg);\n  border: 1px solid var(--jf-border-strong);\n  box-shadow: var(--jf-shadow);\n  font-size: 12.5px;\n  font-weight: 560;\n  font-family: var(--jf-font);\n  opacity: 0;\n  pointer-events: none;\n  transition: opacity 0.16s ease, transform 0.16s ease;\n  max-width: min(92vw, 520px);\n  text-align: center;\n}\n\n.jf-toast.is-show {\n  opacity: 1;\n  transform: translate(-50%, 0);\n}\n\n.jf-toast.is-err {\n  border-color: var(--jf-err);\n  color: var(--jf-err);\n}\n\n.jf-mask {\n  position: fixed;\n  inset: 0;\n  z-index: 2147483100;\n  background: rgba(6, 7, 10, 0.72);\n  display: flex;\n  align-items: center;\n  justify-content: center;\n  padding: 16px;\n}\n\n.jf-dialog {\n  width: min(760px, 100%);\n  max-height: 90vh;\n  display: flex;\n  flex-direction: column;\n  background: var(--jf-surface);\n  color: var(--jf-fg);\n  border: 1px solid var(--jf-border-strong);\n  border-radius: 12px;\n  box-shadow: var(--jf-shadow);\n  overflow: hidden;\n  font-family: var(--jf-font);\n}\n\n.jf-dialog.is-wide {\n  width: min(960px, 100%);\n}\n\n.jf-dialog-head {\n  display: flex;\n  align-items: center;\n  justify-content: space-between;\n  gap: 10px;\n  padding: 13px 16px;\n  border-bottom: 1px solid var(--jf-border);\n}\n\n.jf-dialog-title {\n  font-size: 14px;\n  font-weight: 650;\n  color: var(--jf-fg);\n  display: flex;\n  align-items: center;\n  gap: 8px;\n}\n\n.jf-dialog-tabs {\n  display: flex;\n  gap: 4px;\n  padding: 8px 16px 0;\n  border-bottom: 1px solid var(--jf-border);\n  overflow-x: auto;\n}\n\n.jf-dialog-body {\n  padding: 16px;\n  overflow-y: auto;\n  flex: 1;\n  display: flex;\n  flex-direction: column;\n  gap: 14px;\n}\n\n.jf-dialog-foot {\n  display: flex;\n  align-items: center;\n  justify-content: flex-end;\n  gap: 8px;\n  padding: 11px 16px;\n  border-top: 1px solid var(--jf-border);\n  flex-wrap: wrap;\n}\n\n.jf-field {\n  display: flex;\n  flex-direction: column;\n  gap: 5px;\n}\n\n.jf-field label {\n  font-size: 12px;\n  font-weight: 600;\n  color: var(--jf-fg-2);\n}\n\n.jf-inp,\n.jf-sel,\n.jf-ta {\n  background: var(--jf-bg);\n  color: var(--jf-fg);\n  border: 1px solid var(--jf-border-strong);\n  border-radius: 6px;\n  padding: 7px 10px;\n  font-size: 12.5px;\n  font-family: var(--jf-font);\n  outline: none;\n}\n\n.jf-inp:focus,\n.jf-sel:focus,\n.jf-ta:focus {\n  border-color: var(--jf-115);\n}\n\n.jf-ta {\n  min-height: 70px;\n  resize: vertical;\n  font-family: var(--jf-mono);\n  font-size: 12px;\n}\n\n.jf-row {\n  display: flex;\n  align-items: center;\n  gap: 8px;\n  flex-wrap: wrap;\n}\n\n.jf-row-between {\n  display: flex;\n  align-items: center;\n  justify-content: space-between;\n  gap: 8px;\n  flex-wrap: wrap;\n}\n\n.jf-grid-2 {\n  display: grid;\n  grid-template-columns: repeat(2, minmax(0, 1fr));\n  gap: 12px;\n}\n\n@media (max-width: 640px) {\n  .jf-grid-2 {\n    grid-template-columns: 1fr;\n  }\n}\n\n.jf-video-stage {\n  background: #000;\n  border-radius: 8px;\n  overflow: hidden;\n  border: 1px solid var(--jf-border);\n  aspect-ratio: 16 / 9;\n  display: flex;\n  align-items: center;\n  justify-content: center;\n  position: relative;\n}\n\n.jf-video-stage video {\n  width: 100%;\n  height: 100%;\n  display: block;\n  background: #000;\n}\n\n.jf-video-msg {\n  color: #d4d4d8;\n  font-size: 13px;\n  padding: 20px;\n  text-align: center;\n  line-height: 1.6;\n}\n\n.jf-src-list {\n  display: flex;\n  flex-wrap: wrap;\n  gap: 6px;\n}\n\n.jf-kv {\n  font-size: 12px;\n  color: var(--jf-fg-2);\n  padding: 8px 10px;\n  border-radius: 6px;\n  background: var(--jf-surface-2);\n  border: 1px solid var(--jf-border);\n}\n\n.jf-switch {\n  display: inline-flex;\n  align-items: center;\n  gap: 8px;\n  font-size: 12.5px;\n  color: var(--jf-fg);\n  cursor: pointer;\n}\n\n.jf-switch input {\n  accent-color: #0284c7;\n}\n";

  // src/shared/storage.ts
  var STORE_KEYS = {
    theme: "jf_theme_mode",
    translateOrig: "jf_block_javdb_translate",
    translateGoogle: "jf_translate_title",
    infiniteScroll: "jf_infinite_scroll",
    ratingFilterEnabled: "jf_rating_filter_enabled",
    ratingSort: "jf_rating_sort",
    ratingMin: "jf_rating_min",
    vipBypass: "jf_vip_bypass",
    appAuth: "jhs_appAuthorization",
    lastJavdbOrigin: "jf_last_javdb_origin",
    ltxEnabled: "jf_ltx_enabled",
    ltxFilterOn: "jf_ltx_filter_on",
    ltxIndex: "jf_ltx_index_v1",
    ltxDiscovered: "jf_ltx_discovered_v1",
    migratedV8: "jf_v8_migrated"
  };
  function gmGet(key, fallback) {
    try {
      if (typeof GM_getValue === "function") {
        const val = GM_getValue(key, fallback);
        return val === void 0 ? fallback : val;
      }
    } catch {
    }
    return fallback;
  }
  function gmSet(key, value) {
    try {
      if (typeof GM_setValue === "function") {
        GM_setValue(key, value);
      }
    } catch {
    }
  }
  function gmGetJson(key, fallback) {
    const raw = gmGet(key, null);
    if (raw === null || raw === void 0 || raw === "") return fallback;
    if (typeof raw === "string") {
      try {
        return JSON.parse(raw);
      } catch {
        return fallback;
      }
    }
    return raw;
  }
  function gmSetJson(key, value) {
    try {
      gmSet(key, JSON.stringify(value));
    } catch {
    }
  }
  function migrateLegacyStorage() {
    if (gmGet(STORE_KEYS.migratedV8, false) === true) return;
    try {
      const lsAuth = localStorage.getItem("jhs_appAuthorization") || localStorage.getItem("jb_appAuthorization");
      if (lsAuth && !gmGet(STORE_KEYS.appAuth, "")) {
        gmSet(STORE_KEYS.appAuth, lsAuth);
        try {
          localStorage.removeItem("jhs_appAuthorization");
        } catch {
        }
      }
      const oldDark = localStorage.getItem("javdbEmbyColorMode") || localStorage.getItem("jf_theme");
      if (oldDark === "light" || oldDark === "dark" || oldDark === "auto") {
        gmSet(STORE_KEYS.theme, oldDark);
      }
      const mapBool = (lsKey, gmKey) => {
        const v = localStorage.getItem(lsKey);
        if (v === "1" || v === "true") gmSet(gmKey, true);
        else if (v === "0" || v === "false") gmSet(gmKey, false);
      };
      mapBool("javdb_plugin_blockJavdbTranslate", STORE_KEYS.translateOrig);
      mapBool("javdb_plugin_translate", STORE_KEYS.translateGoogle);
      mapBool("javdb_plugin_infiniteScroll", STORE_KEYS.infiniteScroll);
      mapBool("javdb_plugin_ratingHeatmap", STORE_KEYS.ratingFilterEnabled);
      mapBool("javdb_plugin_reviewListInfinite", STORE_KEYS.vipBypass);
    } catch {
    }
    gmSet(STORE_KEYS.migratedV8, true);
  }
  function getThemeMode() {
    const mode = String(gmGet(STORE_KEYS.theme, "auto") || "auto");
    if (mode === "dark" || mode === "light") return mode;
    return "auto";
  }
  function setThemeMode(mode) {
    gmSet(STORE_KEYS.theme, mode);
  }
  function isLightResolved(mode) {
    const m = mode || getThemeMode();
    if (m === "light") return true;
    if (m === "dark") return false;
    try {
      return typeof window !== "undefined" && Boolean(window.matchMedia?.("(prefers-color-scheme: light)").matches);
    } catch {
      return false;
    }
  }
  function applyThemeClass(root) {
    const target = root || (typeof document !== "undefined" ? document.documentElement : null);
    if (!target) return;
    const light = isLightResolved();
    target.classList.toggle("jf-light", light);
    target.classList.toggle("jf-dark", !light);
  }
  function getBoolPref(key, defaultVal) {
    const v = gmGet(key, defaultVal);
    if (typeof v === "boolean") return v;
    if (v === "1" || v === "true") return true;
    if (v === "0" || v === "false") return false;
    return defaultVal;
  }
  function setBoolPref(key, value) {
    gmSet(key, Boolean(value));
  }
  function copyText(text) {
    const s = String(text ?? "");
    try {
      if (typeof GM_setClipboard === "function") {
        GM_setClipboard(s);
        return;
      }
    } catch {
    }
    try {
      if (navigator.clipboard?.writeText) {
        navigator.clipboard.writeText(s).catch(() => {
        });
        return;
      }
    } catch {
    }
    try {
      const ta = document.createElement("textarea");
      ta.value = s;
      ta.style.cssText = "position:fixed;top:-9999px;left:-9999px;opacity:0;";
      document.body.appendChild(ta);
      ta.select();
      document.execCommand("copy");
      ta.remove();
    } catch {
    }
  }

  // src/core/boot.ts
  var BOOT_STYLE_ID = "jf-boot-hide";
  function isLtxLibHost() {
    return /^ltxlib\.dpdns\.org$/i.test(location.hostname);
  }
  function isAllowedJavdbHost() {
    return /(?:^|\.)(?:javdb[a-z0-9]*|jdforrepam)\.com$/i.test(location.hostname);
  }
  function isAuthRoute() {
    return /^\/(login|user_sessions|users\/(?:sign_in|sign_up|new|password))/i.test(location.pathname);
  }
  function isDetailRoute() {
    return /^\/v\//.test(location.pathname);
  }
  function isCloudflareChallengePage() {
    try {
      if (document.querySelector(
        '#challenge-running, #challenge-stage, #challenge-form, .cf-turnstile, #turnstile-wrapper, iframe[src*="challenges.cloudflare.com"]'
      )) {
        return true;
      }
      const title = String(document.title || "");
      if (/Just a moment|Attention Required|请稍候|安全检查/i.test(title) && !document.querySelector("nav.navbar, .movie-list, .video-detail")) {
        return true;
      }
    } catch {
    }
    return false;
  }
  function beginSkinBoot() {
    try {
      const root = document.documentElement;
      if (!root) return;
      applyThemeClass(root);
      root.classList.add("jf-boot-pending");
      if (!document.getElementById(BOOT_STYLE_ID)) {
        const style = document.createElement("style");
        style.id = BOOT_STYLE_ID;
        style.textContent = "html.jf-boot-pending body{visibility:hidden!important}";
        (document.head || root).appendChild(style);
      }
      setTimeout(clearSkinBoot, 3500);
    } catch {
    }
  }
  function clearSkinBoot() {
    try {
      document.documentElement?.classList.remove("jf-boot-pending");
      document.getElementById(BOOT_STYLE_ID)?.remove();
    } catch {
    }
  }

  // src/core/guards.ts
  function ensureImageNoReferrer(scope) {
    try {
      const root = scope || document;
      if (!scope) {
        const meta = document.querySelector('meta[name="referrer"][content="no-referrer"]');
        meta?.remove();
      } else if (root instanceof Element && root.matches('meta[name="referrer"][content="no-referrer"]')) {
        root.remove();
      }
      const imgs = root instanceof Document ? Array.from(root.images || root.querySelectorAll("img")) : root instanceof HTMLImageElement ? [root] : Array.from(root.querySelectorAll("img"));
      for (const img of imgs) {
        if (img.classList.contains("rucaptcha-image") || img.closest(".rucaptcha-image, #rucaptcha")) continue;
        if (img.getAttribute("referrerpolicy") !== "no-referrer") {
          img.setAttribute("referrerpolicy", "no-referrer");
          img.referrerPolicy = "no-referrer";
        }
      }
    } catch {
    }
  }
  function tryClickAgeGate() {
    try {
      const modal = document.querySelector(".modal.is-active, .over18-modal, #over18-modal");
      if (modal) {
        const btn = modal.querySelector(
          'a[href*="over18"], button.is-success, a.button.is-success, [data-action*="over18"]'
        );
        if (btn) {
          btn.click();
          return true;
        }
      }
      const direct = document.querySelector('a[href*="/over18"][class*="button"], a[href*="over18=1"]');
      if (direct && !direct.closest(".movie-list, .video-detail")) {
        direct.click();
        return true;
      }
    } catch {
    }
    return false;
  }
  function bindSearchShortcut() {
    document.addEventListener("keydown", (e) => {
      if (e.key !== "/" || e.ctrlKey || e.metaKey || e.altKey) return;
      const tag = e.target?.tagName;
      if (tag === "INPUT" || tag === "TEXTAREA" || tag === "SELECT" || e.target?.isContentEditable) {
        return;
      }
      const searchInput = document.querySelector(
        '#jf-search-input, input[name="q"], input.input[type="search"], form[action*="/search"] input[type="text"]'
      );
      if (searchInput) {
        e.preventDefault();
        searchInput.focus();
        searchInput.select();
      }
    });
  }

  // src/shared/net.ts
  var NET_PRIORITY = {
    CRITICAL: 0,
    HIGH: 1,
    NORMAL: 2,
    LOW: 3
  };
  var BUCKET_LIMITS = {
    local_media: 4,
    pan115: 2,
    javdb: 3,
    dmm: 4,
    cdn_meta: 3,
    ext_probe: 3,
    default: 4
  };
  var COOLDOWN_BUCKETS = /* @__PURE__ */ new Set(["pan115", "dmm", "javdb"]);
  var MEMO_EXCLUDE = [
    "webapi.115.com",
    "115.com/proapi",
    "proapi.115.com",
    "115.com/web/lixian",
    "115.com/api/video/m3u8",
    "115.com/?ct=offline",
    "115vod.com",
    "clouddownload.115.com",
    "/api/115/",
    "/api/media/",
    "/api/player/",
    "/api/status",
    "/api/health"
  ];
  var MEMO_MAX = 120;
  var MEMO_TTL = 5 * 60 * 1e3;
  var MEMO_DMM_TTL = 2 * 60 * 1e3;
  var buckets = /* @__PURE__ */ new Map();
  var pendingKeys = /* @__PURE__ */ new Map();
  var cooldowns = /* @__PURE__ */ Object.create(null);
  var memoCache = /* @__PURE__ */ new Map();
  var inFlightGets = /* @__PURE__ */ new Map();
  var seqCounter = 0;
  var tabId = `tab_${Math.random().toString(36).slice(2, 10)}_${Date.now().toString(36)}`;
  var bc = null;
  try {
    if (typeof BroadcastChannel === "function") {
      bc = new BroadcastChannel("jf_net_coord_v1");
      bc.onmessage = (ev) => {
        const msg = ev?.data;
        if (!msg || msg.tabId === tabId) return;
        if (msg.type === "bucket-cooldown" && msg.bucket && typeof msg.until === "number" && msg.until > Date.now()) {
          const prev = cooldowns[msg.bucket] || 0;
          if (msg.until > prev) {
            cooldowns[msg.bucket] = msg.until;
            scheduleWake(msg.bucket, msg.until - Date.now() + 20);
          }
        }
      };
    }
  } catch {
    bc = null;
  }
  function isHidden() {
    try {
      return typeof document !== "undefined" && Boolean(document.hidden);
    } catch {
      return false;
    }
  }
  function makeAbortError() {
    const err = new Error("aborted");
    err.name = "AbortError";
    return err;
  }
  function inferBucket(url, explicit) {
    if (explicit && Object.prototype.hasOwnProperty.call(BUCKET_LIMITS, explicit)) return explicit;
    const u = String(url || "").toLowerCase();
    if (!u) return "default";
    if (/(?:^|\/\/|\.)(?:webapi\.|proapi\.|vod\.|clouddownload\.)?115(?:vod)?\.com\b/.test(u)) return "pan115";
    if (/javdb\w*\.com\b|jdforrepam\.com\b/.test(u)) return "javdb";
    if (/(?:^|\/\/|\.)(?:www\.|api\.|tencc3001\.|cc3001\.)?dmm\.(?:co\.jp|com)\b/.test(u)) return "dmm";
    if (/jsdelivr\.net|githubusercontent\.com/.test(u)) return "cdn_meta";
    if (/translate(?:-pa)?\.googleapis\.com|javspyl|subtitlecat/.test(u)) return "ext_probe";
    if (/\/\/(?:localhost|127\.0\.0\.1|192\.168\.|10\.|172\.(?:1[6-9]|2\d|3[01])\.)|\.local\b|\/emby\/|\/items\?/i.test(u)) {
      return "local_media";
    }
    return "default";
  }
  function getBucket(name) {
    const key = Object.prototype.hasOwnProperty.call(BUCKET_LIMITS, name) ? name : "default";
    let st = buckets.get(key);
    if (!st) {
      st = { name: key, limit: BUCKET_LIMITS[key], active: 0, queue: [], wakeTimer: null };
      buckets.set(key, st);
    }
    return st;
  }
  function scheduleWake(bucket, delayMs) {
    const st = getBucket(bucket);
    if (st.wakeTimer) clearTimeout(st.wakeTimer);
    st.wakeTimer = setTimeout(() => {
      st.wakeTimer = null;
      pump(bucket);
    }, Math.max(20, Math.min(delayMs || 1e3, 6e4)));
  }
  function triggerNetCooldown(bucket, ms) {
    if (!COOLDOWN_BUCKETS.has(bucket)) return;
    const dur = Math.max(1e3, Math.min(Number(ms) || 12e3, 3e4));
    const until = Date.now() + dur;
    const prev = cooldowns[bucket] || 0;
    if (until > prev) cooldowns[bucket] = until;
    try {
      bc?.postMessage({ type: "bucket-cooldown", tabId, bucket, until });
    } catch {
    }
    scheduleWake(bucket, dur + 20);
  }
  function pickNextIndex(st) {
    const hidden = isHidden();
    const now = Date.now();
    const coolUntil = cooldowns[st.name] || 0;
    const cooling = coolUntil > now;
    let bestIdx = -1;
    let bestPri = 999;
    let bestSeq = Infinity;
    for (let i = 0; i < st.queue.length; i++) {
      const item = st.queue[i];
      if (item.cancelled) continue;
      if (hidden && (item.priority >= NET_PRIORITY.LOW || item.pauseWhenHidden)) continue;
      if (cooling && item.priority > NET_PRIORITY.CRITICAL) continue;
      if (item.priority < bestPri || item.priority === bestPri && item.seq < bestSeq) {
        bestPri = item.priority;
        bestSeq = item.seq;
        bestIdx = i;
      }
    }
    if (bestIdx < 0 && cooling) {
      scheduleWake(st.name, coolUntil - now + 20);
    }
    return bestIdx;
  }
  function pump(bucketName) {
    const list = bucketName ? [getBucket(bucketName)] : Array.from(buckets.values());
    for (const st of list) {
      while (st.active < st.limit && st.queue.length > 0) {
        const idx = pickNextIndex(st);
        if (idx < 0) break;
        const [item] = st.queue.splice(idx, 1);
        if (!item || item.cancelled) continue;
        st.active++;
        const release = () => {
          st.active = Math.max(0, st.active - 1);
          pump(st.name);
        };
        let p;
        try {
          item.tries++;
          p = Promise.resolve().then(() => item.worker());
        } catch (err) {
          p = Promise.reject(err);
        }
        p.then(
          (v) => {
            if (item.settled) {
              release();
              return;
            }
            item.settled = true;
            item.cleanup();
            if (item.key) pendingKeys.delete(item.key);
            item.resolve(v);
            release();
          },
          (err) => {
            const msg = err?.message || String(err);
            const aborted = err?.name === "AbortError" || msg === "aborted" || Boolean(item.signal?.aborted);
            const isRate = err?.status === 429 || err?.status === 503 || /\bHTTP\s*(?:429|503)\b|Rate limit|Too Many/i.test(msg);
            if (!aborted && !item.cancelled && item.tries < item.maxTries && isRate) {
              if (COOLDOWN_BUCKETS.has(st.name)) {
                triggerNetCooldown(st.name, item.tries === 1 ? 1e4 : 2e4);
              }
              const delay = Math.round(800 * item.tries + Math.random() * 400);
              release();
              item.retryTimer = setTimeout(() => {
                item.retryTimer = null;
                if (item.cancelled || item.settled) return;
                st.queue.push(item);
                pump(st.name);
              }, delay);
              return;
            }
            if (!item.settled) {
              item.settled = true;
              item.cleanup();
              if (item.key) pendingKeys.delete(item.key);
              item.reject(err);
            }
            release();
          }
        );
      }
    }
  }
  try {
    if (typeof document !== "undefined") {
      document.addEventListener("visibilitychange", () => {
        if (!isHidden()) pump();
      });
    }
  } catch {
  }
  function netRun(key, worker, opt = {}) {
    const signal = opt.signal || null;
    if (signal?.aborted) return Promise.reject(makeAbortError());
    if (key && !signal && pendingKeys.has(key)) {
      return pendingKeys.get(key);
    }
    const bucketName = inferBucket(opt.url || key || "", opt.bucket);
    const priority = opt.priority ?? NET_PRIORITY.NORMAL;
    const pauseWhenHidden = opt.pauseWhenHidden ?? priority >= NET_PRIORITY.LOW;
    const maxTries = opt.maxTries ?? 2;
    const st = getBucket(bucketName);
    const p = new Promise((resolve, reject) => {
      const item = {
        key,
        worker,
        priority,
        pauseWhenHidden,
        signal,
        tries: 0,
        maxTries,
        seq: ++seqCounter,
        cancelled: false,
        settled: false,
        retryTimer: null,
        resolve,
        reject,
        onAbort: null,
        cleanup() {
          if (item.retryTimer) {
            clearTimeout(item.retryTimer);
            item.retryTimer = null;
          }
          if (item.signal && item.onAbort) {
            try {
              item.signal.removeEventListener("abort", item.onAbort);
            } catch {
            }
            item.onAbort = null;
          }
        },
        cancel() {
          if (item.cancelled || item.settled) return;
          item.cancelled = true;
          item.settled = true;
          item.cleanup();
          const qi = st.queue.indexOf(item);
          if (qi >= 0) st.queue.splice(qi, 1);
          if (item.key) pendingKeys.delete(item.key);
          item.reject(makeAbortError());
        }
      };
      if (signal) {
        item.onAbort = () => item.cancel();
        try {
          signal.addEventListener("abort", item.onAbort, { once: true });
        } catch {
        }
      }
      st.queue.push(item);
      pump(bucketName);
    });
    if (key && !signal) {
      pendingKeys.set(key, p);
      p.then(
        () => {
        },
        () => {
        }
      );
    }
    return p;
  }
  function isPoisonedResponse(url, resp) {
    if (!resp) return true;
    const txt = String(resp.responseText || "").slice(0, 4096);
    if (!txt) return false;
    if (/cf-browser-verification|Just a moment\.\.\.|\/cdn-cgi\/challenge-platform|Attention Required!\s*\|\s*Cloudflare/i.test(txt)) {
      return true;
    }
    if (/dmm\.(?:co\.jp|com)/i.test(url)) {
      if (txt.includes("このサービスはお住まいの地域からは") || txt.includes("お住まいの地域ではご利用いただけません")) {
        return true;
      }
      if (url.includes("api.dmm.com/affiliate/v3/ItemList") && /^\s*<(?:!doctype|html)/i.test(txt)) {
        return true;
      }
    }
    return false;
  }
  function headerSig(headers) {
    if (!headers) return "";
    const picked = [];
    for (const k of Object.keys(headers)) {
      const kl = k.toLowerCase();
      if (kl === "range" || kl === "authorization" || kl === "x-emby-token" || kl === "jdsignature" || kl === "user-agent" || kl === "accept") {
        picked.push(`${kl}:${String(headers[k] || "").slice(0, kl === "user-agent" ? 256 : 64)}`);
      }
    }
    return picked.length ? `|${picked.sort().join("|")}` : "";
  }
  function isExcludedFromMemo(url) {
    return MEMO_EXCLUDE.some((part) => url.includes(part));
  }
  function gmXhrRaw(details) {
    if (typeof GM_xmlhttpRequest === "function") {
      return GM_xmlhttpRequest(details);
    }
    const ctrl = typeof AbortController === "function" ? new AbortController() : null;
    const timer = details.timeout && details.timeout > 0 ? setTimeout(() => {
      ctrl?.abort();
      details.ontimeout?.();
    }, details.timeout) : null;
    fetch(details.url, {
      method: details.method || "GET",
      headers: details.headers,
      body: details.data,
      credentials: details.anonymous ? "omit" : "include",
      signal: ctrl?.signal
    }).then(async (resp) => {
      const asBin = details.responseType === "blob" || details.responseType === "arraybuffer";
      const bodyVal = details.responseType === "arraybuffer" ? await resp.arrayBuffer() : details.responseType === "blob" ? await resp.blob() : await resp.text();
      if (timer) clearTimeout(timer);
      details.onload?.({
        status: resp.status,
        statusText: resp.statusText,
        responseText: asBin ? "" : String(bodyVal),
        response: bodyVal,
        finalUrl: resp.url || details.url
      });
    }).catch((err) => {
      if (timer) clearTimeout(timer);
      details.onerror?.(err);
    });
    return {
      abort() {
        if (timer) clearTimeout(timer);
        ctrl?.abort();
      }
    };
  }
  function gmReq(opt) {
    const method = String(opt.method || "GET").toUpperCase();
    const rType = String(opt.responseType || "").toLowerCase();
    const hdr = headerSig(opt.headers);
    const isRange = hdr.includes("range:");
    const isBinary = rType === "blob" || rType === "arraybuffer";
    const excluded = isBinary || isRange || isExcludedFromMemo(opt.url);
    const bypass = opt.bypassCache === true;
    const canMemo = method === "GET" && !excluded && !bypass && !opt.signal;
    const memoKey = canMemo ? `${method} ${opt.url}${rType ? `[${rType}]` : ""}${opt.anonymous ? "|anon:1" : ""}${hdr}` : null;
    if (memoKey) {
      const ttl = /dmm\.(?:co\.jp|com)/i.test(opt.url) ? MEMO_DMM_TTL : MEMO_TTL;
      const hit = memoCache.get(memoKey);
      if (hit && Date.now() - hit.t < ttl) {
        return Promise.resolve(hit.resp);
      }
    }
    const runOnce = () => new Promise((resolve, reject) => {
      let settled = false;
      let handle = null;
      const timeoutMs = opt.timeout && opt.timeout > 0 ? opt.timeout : 15e3;
      const timer = setTimeout(() => {
        if (settled) return;
        settled = true;
        try {
          handle?.abort();
        } catch {
        }
        reject(new Error("timeout"));
      }, timeoutMs + 500);
      const onAbort = () => {
        if (settled) return;
        settled = true;
        clearTimeout(timer);
        try {
          handle?.abort();
        } catch {
        }
        reject(makeAbortError());
      };
      if (opt.signal?.aborted) {
        onAbort();
        return;
      }
      opt.signal?.addEventListener("abort", onAbort, { once: true });
      const finish = (ok, val) => {
        if (settled) return;
        settled = true;
        clearTimeout(timer);
        if (opt.signal) opt.signal.removeEventListener("abort", onAbort);
        if (ok) resolve(val);
        else reject(val);
      };
      const doReq = () => {
        handle = gmXhrRaw({
          method,
          url: opt.url,
          headers: opt.headers,
          data: opt.data,
          responseType: opt.responseType,
          timeout: timeoutMs,
          anonymous: opt.anonymous,
          nocache: opt.nocache,
          redirect: opt.redirect,
          overrideMimeType: opt.overrideMimeType,
          onload: (resp) => {
            if (memoKey && resp.status >= 200 && resp.status < 300 && !isPoisonedResponse(opt.url, resp)) {
              memoCache.set(memoKey, { t: Date.now(), resp });
              if (memoCache.size > MEMO_MAX) {
                const oldest = memoCache.keys().next().value;
                if (oldest !== void 0) memoCache.delete(oldest);
              }
            }
            finish(true, resp);
          },
          onerror: (err) => finish(false, err instanceof Error ? err : new Error("network_error")),
          ontimeout: () => finish(false, new Error("timeout")),
          onabort: () => finish(false, makeAbortError())
        });
      };
      if (memoKey) {
        let entry = inFlightGets.get(memoKey);
        const sub = {
          load: (r) => finish(true, r),
          error: (e) => finish(false, e instanceof Error ? e : new Error("network_error")),
          timeout: () => finish(false, new Error("timeout")),
          abort: () => finish(false, makeAbortError()),
          cancelled: false
        };
        if (entry) {
          entry.subs.push(sub);
          return;
        }
        entry = { subs: [sub], done: false, raw: null };
        inFlightGets.set(memoKey, entry);
        const fanout = (kind, payload) => {
          if (!entry || entry.done) return;
          entry.done = true;
          inFlightGets.delete(memoKey);
          if (kind === "load") {
            const resp = payload;
            if (resp.status >= 200 && resp.status < 300 && !isPoisonedResponse(opt.url, resp)) {
              memoCache.set(memoKey, { t: Date.now(), resp });
              if (memoCache.size > MEMO_MAX) {
                const oldest = memoCache.keys().next().value;
                if (oldest !== void 0) memoCache.delete(oldest);
              }
            }
          }
          for (const s of entry.subs) {
            if (s.cancelled) continue;
            if (kind === "load") s.load?.(payload);
            else if (kind === "error") s.error?.(payload);
            else if (kind === "timeout") s.timeout?.();
            else s.abort?.();
          }
        };
        entry.raw = gmXhrRaw({
          method,
          url: opt.url,
          headers: opt.headers,
          data: opt.data,
          responseType: opt.responseType,
          timeout: timeoutMs,
          anonymous: opt.anonymous,
          nocache: opt.nocache,
          redirect: opt.redirect,
          overrideMimeType: opt.overrideMimeType,
          onload: (r) => fanout("load", r),
          onerror: (e) => fanout("error", e),
          ontimeout: () => fanout("timeout"),
          onabort: () => fanout("abort")
        });
        handle = {
          abort() {
            sub.cancelled = true;
            if (entry && !entry.done && entry.subs.every((s) => s.cancelled)) {
              entry.done = true;
              inFlightGets.delete(memoKey);
              entry.raw?.abort();
            }
          }
        };
      } else {
        doReq();
      }
    });
    return netRun(memoKey, runOnce, {
      url: opt.url,
      bucket: opt.bucket,
      priority: opt.priority,
      pauseWhenHidden: opt.pauseWhenHidden,
      signal: opt.signal,
      maxTries: opt.maxTries ?? 1
    });
  }

  // src/core/vip-bypass.ts
  var API_BASE = "https://jdforrepam.com/api";
  var SALT = "71cf27bb3c0bcdf207b64abecddc970098c7421ee7203b9cdae54478478a199e7d5a6e1a57691123c1a931c057842fb73ba3b3c83bcd69c17ccf174081e3d8aa";
  var sigCache = null;
  function isVipBypassEnabled() {
    return getBoolPref(STORE_KEYS.vipBypass, false);
  }
  function isJavdbVipUser() {
    try {
      if (document.querySelector('.navbar .is-vip, .user-profile .is-vip, [title*="VIP"], .tag.is-warning')) {
        const txt = document.body?.textContent || "";
        if (/VIP\s*到期|尊貴會員|VIP\s*有效|已開通\s*VIP/i.test(txt)) return true;
      }
      const navbar = document.querySelector("nav.navbar, #jf-account-menu");
      if (navbar && /VIP/i.test(navbar.textContent || "") && !/開通\s*VIP|升級\s*VIP|Buy\s*VIP/i.test(navbar.textContent || "")) {
        return true;
      }
    } catch {
    }
    return false;
  }
  function maybeBypassPlansRedirect() {
    if (!location.pathname.startsWith("/plans")) return false;
    try {
      if (!isVipBypassEnabled() || isJavdbVipUser()) return false;
      const refAndSearch = `${document.referrer || ""} ${location.search || ""}`;
      if (!/\/rankings\/(?:top|playback)|top|playback/i.test(refAndSearch)) return false;
      const isTop = location.href.includes("top") || (document.referrer || "").includes("top");
      const target = isTop ? "/advanced_search?handleTop=1&handleType=all&type_value=&page=1" : "/advanced_search?handlePlayback=1&period=daily";
      clearSkinBoot();
      location.replace(target);
      return true;
    } catch {
      return false;
    }
  }
  function coreMd5(input) {
    const utf8 = unescape(encodeURIComponent(input));
    const words = [];
    for (let i = 0; i < utf8.length; i++) {
      words[i >> 2] = (words[i >> 2] || 0) | utf8.charCodeAt(i) << i % 4 * 8;
    }
    const bitLen = utf8.length * 8;
    words[bitLen >> 5] = (words[bitLen >> 5] || 0) | 128 << bitLen % 32;
    const totalWords = (bitLen + 64 >>> 9 << 4) + 14;
    while (words.length <= totalWords + 1) words.push(0);
    words[totalWords] = bitLen;
    const rl = (x, n) => x << n | x >>> 32 - n;
    const add = (x, y) => {
      const lsw = (x & 65535) + (y & 65535);
      const msw = (x >> 16) + (y >> 16) + (lsw >> 16);
      return msw << 16 | lsw & 65535;
    };
    const cmn = (q, a2, b2, x, s, t) => add(rl(add(add(a2, q), add(x, t)), s), b2);
    const ff = (a2, b2, c2, d2, x, s, t) => cmn(b2 & c2 | ~b2 & d2, a2, b2, x, s, t);
    const gg = (a2, b2, c2, d2, x, s, t) => cmn(b2 & d2 | c2 & ~d2, a2, b2, x, s, t);
    const hh = (a2, b2, c2, d2, x, s, t) => cmn(b2 ^ c2 ^ d2, a2, b2, x, s, t);
    const ii = (a2, b2, c2, d2, x, s, t) => cmn(c2 ^ (b2 | ~d2), a2, b2, x, s, t);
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
    const toHex = (n) => [0, 8, 16, 24].map((s) => (n >>> s & 255).toString(16).padStart(2, "0")).join("");
    return toHex(a) + toHex(b) + toHex(c) + toHex(d);
  }
  function getJdSignature() {
    const now = Math.floor(Date.now() / 1e3);
    if (sigCache && now - sigCache.ts <= 300) return sigCache.val;
    const sig = `${now}.lpw6vgqzsp.${coreMd5(`${now}${SALT}`)}`;
    sigCache = { val: sig, ts: now };
    return sig;
  }
  function getMobileToken() {
    return String(gmGet(STORE_KEYS.appAuth, "") || "").trim();
  }
  function setMobileToken(token) {
    gmSet(STORE_KEYS.appAuth, String(token || "").trim());
  }
  async function fetchMobileApi(path) {
    const headers = {
      Accept: "application/json",
      jdsignature: getJdSignature()
    };
    const tok = getMobileToken();
    if (tok) headers.Authorization = tok;
    const resp = await gmReq({
      url: `${API_BASE}${path}`,
      headers,
      timeout: 12e3,
      bucket: "javdb",
      priority: NET_PRIORITY.NORMAL,
      anonymous: true
    });
    if (resp.status < 200 || resp.status >= 300) return null;
    try {
      return JSON.parse(resp.responseText || "{}");
    } catch {
      return null;
    }
  }

  // src/shared/code.ts
  var IGNORE_PREFIX = /* @__PURE__ */ new Set([
    "FULLHD",
    "FHD",
    "UHD",
    "H264",
    "H265",
    "X264",
    "X265",
    "HEVC",
    "1080P",
    "720P",
    "2160P",
    "4K",
    "PART",
    "CD",
    "DISC",
    "10BIT",
    "MP4",
    "MKV",
    "AVI",
    "WMV",
    "AAC",
    "CHS",
    "CHT",
    "SUB",
    "VER"
  ]);
  var RE_SITE_PREFIX = /^[a-z0-9.-]+@/i;
  var RE_FC2 = /FC2[-\s_]?(?:PPV)?[-\s_]?(\d{5,9})/i;
  var RE_HEYZO = /HEYZO[-_\s]?(\d{3,5})/i;
  var RE_UNCENSOR = /(?:PACOPACOMAMA|1PONDO|CARIBBEANCOM|CARIB)?[-_\s]*(\d{6})([-_])(\d{2,3})(?:[^0-9]|$)/i;
  var RE_MGSTAGE = /(?:^|[^A-Z0-9])(\d{2,4}[A-Z]{2,10})[-_\s]?(\d{2,6})(?=[^0-9]|$)/gi;
  var RE_ALPHANUM = /(?:^|[^A-Z0-9])([A-Z]{2,15})[-_\s]([A-Z]{1,2}\d{2,10})(?=[^0-9]|$)/gi;
  var RE_STANDARD = /(?:^|[^A-Z0-9])([A-Z]{2,10}|[A-Z]\d{2})[-_\s](\d{2,6})(?:[-_](\d{1,3}))?(?=[^0-9]|$)/gi;
  var RE_COMPACT = /(?:^|[^A-Z0-9])([A-Z]{2,10})(\d{3,6})(?=[^0-9]|$)/gi;
  var RE_ED2K_NAME = /^ed2k:\/\/\|file\|([^|]+)\|/i;
  var RE_NON_ALNUM = /[^A-Z0-9]/g;
  function normalizeCode(raw) {
    const s = String(raw || "").trim();
    if (!s) return "";
    let upper = s.replace(/\s+/g, "-").toUpperCase();
    upper = upper.replace(/^FC2[-_]?PPV[-_]?/i, "FC2-");
    const unc = upper.match(RE_UNCENSOR);
    if (unc) return `${unc[1]}${unc[2]}${unc[3]}`;
    const compact = upper.match(/^([A-Z]{2,10})(\d{3,6})$/);
    if (compact) {
      let digits = compact[2].replace(/^0+/, "");
      if (digits.length < 3) {
        digits = compact[2];
        while (digits.length > 3 && digits.startsWith("0")) {
          digits = digits.slice(1);
        }
      }
      return `${compact[1]}-${digits}`;
    }
    const trimmed = upper.match(/^([A-Z0-9]{2,15}[-_]\d{2,9})/);
    if (trimmed) return trimmed[1];
    return upper;
  }
  function extractCodeFromText(raw) {
    let s = String(raw || "").trim();
    if (!s) return "";
    const atMatch = s.match(RE_SITE_PREFIX);
    if (atMatch && atMatch[0].length < 36) {
      s = s.slice(atMatch[0].length);
    }
    s = s.replace(/\.[a-z0-9]{2,5}$/i, "");
    const fc2 = s.match(RE_FC2);
    if (fc2) return normalizeCode(`FC2-PPV-${fc2[1]}`);
    const heyzo = s.match(RE_HEYZO);
    if (heyzo) return normalizeCode(`HEYZO-${heyzo[1]}`);
    const unc = s.match(RE_UNCENSOR);
    if (unc) return normalizeCode(`${unc[1]}${unc[2]}${unc[3]}`);
    for (const m of s.matchAll(RE_MGSTAGE)) {
      const pref = m[1].toUpperCase();
      if (IGNORE_PREFIX.has(pref)) continue;
      if (pref.endsWith("P") && pref.length >= 4 && /^\d/.test(pref)) continue;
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
    return "";
  }
  function unescapeLoose(value) {
    try {
      return decodeURIComponent(value.replace(/\+/g, " "));
    } catch {
      return value;
    }
  }
  function extractCodeFromLink(link) {
    const raw = String(link || "").trim();
    if (!raw) return "";
    const ed2k = raw.match(RE_ED2K_NAME);
    if (ed2k) {
      return extractCodeFromText(unescapeLoose(ed2k[1]));
    }
    if (/^magnet:\?/i.test(raw)) {
      try {
        const u = new URL(raw);
        const dn = u.searchParams.get("dn") || "";
        if (dn) return extractCodeFromText(unescapeLoose(dn));
      } catch {
        const dnMatch = raw.match(/[?&]dn=([^&]+)/i);
        if (dnMatch) return extractCodeFromText(unescapeLoose(dnMatch[1]));
      }
    }
    return "";
  }
  function matchCompactBoundary(haystack, needle) {
    if (!haystack || !needle) return false;
    let idx = 0;
    while (idx < haystack.length) {
      const pos = haystack.indexOf(needle, idx);
      if (pos < 0) return false;
      const end = pos + needle.length;
      const leftDigit = pos > 0 && haystack[pos - 1] >= "0" && haystack[pos - 1] <= "9";
      const rightDigit = end < haystack.length && haystack[end] >= "0" && haystack[end] <= "9";
      const needleStartsDigit = needle[0] >= "0" && needle[0] <= "9";
      if (!rightDigit && !(leftDigit && needleStartsDigit)) {
        return true;
      }
      idx = pos + 1;
    }
    return false;
  }
  function matchesMovieCode(text, targetCode) {
    const norm = normalizeCode(targetCode);
    if (!text || !norm) return false;
    const compactName = String(text).toUpperCase().replace(RE_NON_ALNUM, "");
    const cleanCode = norm.replace(RE_NON_ALNUM, "");
    if (matchCompactBoundary(compactName, cleanCode)) return true;
    if (norm.startsWith("FC2-")) {
      const digits = norm.slice(4).replace(RE_NON_ALNUM, "");
      if (digits && matchCompactBoundary(compactName, `FC2PPV${digits}`)) return true;
    }
    return false;
  }
  function buildTryCodes(code) {
    const norm = normalizeCode(code);
    if (!norm) return [];
    const out = /* @__PURE__ */ new Set([norm]);
    const m = norm.match(/^([A-Z0-9]+)-(\d+)$/);
    if (m) {
      const [, prefix, num] = m;
      out.add(`${prefix}${num}`);
      out.add(`${prefix}-${num.padStart(3, "0")}`);
      out.add(`${prefix}-${num.padStart(5, "0")}`);
      out.add(`${prefix}${num.padStart(5, "0")}`);
      const stripped = num.replace(/^0+(?=\d)/, "");
      if (stripped !== num) {
        out.add(`${prefix}-${stripped}`);
        out.add(`${prefix}${stripped}`);
      }
    }
    if (norm.startsWith("FC2-")) {
      const d = norm.slice(4);
      out.add(`FC2-PPV-${d}`);
      out.add(`FC2PPV-${d}`);
      out.add(`FC2PPV${d}`);
    }
    return Array.from(out);
  }

  // src/shared/dom.ts
  function escapeHtml(s) {
    return String(s ?? "").replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;").replace(/'/g, "&#39;");
  }
  function safeHref(url, fallback = "#") {
    if (typeof url !== "string") return fallback;
    const clean = url.trim();
    if (!clean || /^\s*(?:javascript|vbscript|data):/i.test(clean)) return fallback;
    if (/^(?:https?:\/\/|\/|#|magnet:|ed2k:\/\/|iina:\/\/|mpv:\/\/|vlc:\/\/|infuse:\/\/|potplayer:\/\/)/i.test(clean)) {
      return clean;
    }
    return fallback;
  }
  function formatBytes(bytes) {
    const b = Number(bytes || 0);
    if (!Number.isFinite(b) || b <= 0) return "0 B";
    if (b >= 1073741824) return `${(b / 1073741824).toFixed(2).replace(/\.00$/, "")} GB`;
    if (b >= 1048576) return `${Math.round(b / 1048576)} MB`;
    if (b >= 1024) return `${Math.round(b / 1024)} KB`;
    return `${Math.round(b)} B`;
  }
  function injectStyle(id, cssText) {
    if (typeof document === "undefined") return null;
    let el = document.getElementById(id);
    if (el) return el;
    el = document.createElement("style");
    el.id = id;
    el.textContent = cssText;
    (document.head || document.documentElement).appendChild(el);
    return el;
  }
  var toastTimer = null;
  function showToast(message, ok = true, durationMs = 2800) {
    if (typeof document === "undefined" || !document.body) return;
    let el = document.getElementById("jf-toast");
    if (!el) {
      el = document.createElement("div");
      el.id = "jf-toast";
      el.setAttribute("role", "status");
      document.body.appendChild(el);
    }
    el.className = `jf-toast is-show ${ok ? "is-ok" : "is-err"}`;
    el.textContent = message;
    if (toastTimer) clearTimeout(toastTimer);
    toastTimer = setTimeout(() => {
      el?.classList.remove("is-show");
    }, durationMs);
  }
  function memCacheSetCapped(map, key, val, maxSize = 500) {
    map.set(key, val);
    if (map.size > maxSize) {
      const oldest = map.keys().next().value;
      if (oldest !== void 0) map.delete(oldest);
    }
  }
  function parseBytesLabel(text) {
    const m = String(text || "").match(/([\d.]+)\s*(TB|GB|MB|KB|B)/i);
    if (!m) return 0;
    const n = parseFloat(m[1]);
    if (!Number.isFinite(n)) return 0;
    const unit = m[2].toUpperCase();
    if (unit === "TB") return n * 1024 ** 4;
    if (unit === "GB") return n * 1024 ** 3;
    if (unit === "MB") return n * 1024 ** 2;
    if (unit === "KB") return n * 1024;
    return n;
  }

  // src/services/medialib.ts
  var SERVERS_KEY = "jf_servers";
  var INDEX_TTL = 60 * 60 * 1e3;
  var CACHE_TTL = 24 * 60 * 60 * 1e3;
  var parsedIndexes = /* @__PURE__ */ new Map();
  var parsedCaches = /* @__PURE__ */ new Map();
  var checkInflight = /* @__PURE__ */ new Map();
  function getServers() {
    const list = gmGetJson(SERVERS_KEY, []);
    if (!Array.isArray(list)) return [];
    return list.filter((s) => s && s.id && s.baseUrl && s.apiKey);
  }
  function getEnabledServers() {
    return getServers().filter((s) => s.enabled !== false);
  }
  function saveServers(list) {
    gmSetJson(SERVERS_KEY, list);
    parsedIndexes.clear();
    parsedCaches.clear();
  }
  function apiUrl(s, path) {
    const base = s.baseUrl.replace(/\/+$/, "");
    return base + (s.type === "emby" ? "/emby" : "") + path;
  }
  function serverHeaders(s) {
    const headers = { Accept: "application/json" };
    if (s.type === "jellyfin") {
      headers.Authorization = `MediaBrowser Client="JavdbFusion", Device="Browser", DeviceId="javdbfusion", Version="2.0.0", Token="${String(s.apiKey || "").replace(/"/g, "")}"`;
    } else {
      headers["X-Emby-Token"] = s.apiKey;
    }
    return headers;
  }
  function indexKey(s) {
    return `jf_index_${s.id}`;
  }
  function cacheKey(s) {
    return `jf_cache_${s.id}`;
  }
  function getIndexLookup(s) {
    if (parsedIndexes.has(s.id)) return parsedIndexes.get(s.id);
    const blob = gmGetJson(indexKey(s), null);
    const compact = /* @__PURE__ */ Object.create(null);
    const entries = blob?.entries || {};
    for (const k of Object.keys(entries)) {
      const ck = k.replace(/[-_]/g, "");
      if (!compact[ck]) compact[ck] = entries[k];
    }
    const obj = { ts: blob?.ts || 0, entries, compact };
    parsedIndexes.set(s.id, obj);
    return obj;
  }
  function getCacheLookup(s) {
    if (parsedCaches.has(s.id)) return parsedCaches.get(s.id);
    const blob = gmGetJson(cacheKey(s), {});
    parsedCaches.set(s.id, blob && typeof blob === "object" ? blob : {});
    return parsedCaches.get(s.id);
  }
  function writeCache(s, data) {
    const now = Date.now();
    const keys = Object.keys(data).filter((k) => data[k] && (!data[k].ts || now - data[k].ts < CACHE_TTL));
    let out = {};
    if (keys.length > 1500) {
      keys.sort((a, b) => (data[b].ts || 0) - (data[a].ts || 0));
      for (const k of keys.slice(0, 1500)) out[k] = data[k];
    } else {
      for (const k of keys) out[k] = data[k];
    }
    parsedCaches.set(s.id, out);
    gmSetJson(cacheKey(s), out);
  }
  function buildJumpUrl(s, code, item) {
    const base = s.baseUrl.replace(/\/+$/, "");
    const isJf = s.type === "jellyfin";
    let raw = "";
    if (item?.Id) {
      const sid = item.ServerId || s.serverId || "";
      const sidParam = sid ? `&serverId=${encodeURIComponent(sid)}` : "";
      const idEnc = encodeURIComponent(item.Id);
      raw = isJf ? `${base}/web/index.html#/details?id=${idEnc}${sidParam}` : `${base}/web/index.html#!/item?id=${idEnc}${sidParam}`;
    } else if (s.jumpMode === "custom" && s.customTemplate) {
      raw = s.customTemplate.replace(/\{code\}/g, encodeURIComponent(code));
    } else {
      raw = isJf ? `${base}/web/index.html#/search?q=${encodeURIComponent(code)}` : `${base}/web/index.html#!/search.html?q=${encodeURIComponent(code)}`;
    }
    return safeHref(raw, "#");
  }
  function lookupMediaLocal(code) {
    const servers = getEnabledServers();
    if (!servers.length) return null;
    const norm = normalizeCode(code);
    if (!norm) return null;
    const aliases = buildTryCodes(norm).map(normalizeCode);
    const compact = norm.replace(/[-_]/g, "");
    const matched = [];
    let firstHit = null;
    for (const s of servers) {
      const idx = getIndexLookup(s);
      let ent = idx.entries[norm];
      if (!ent) {
        for (const a of aliases) {
          if (idx.entries[a]) {
            ent = idx.entries[a];
            break;
          }
        }
      }
      if (!ent) ent = idx.compact[compact];
      if (!ent) {
        const cached = getCacheLookup(s)[norm];
        if (cached && cached.id && Date.now() - cached.ts < CACHE_TTL) {
          ent = { id: cached.id, sid: cached.sid };
        }
      }
      if (ent?.id) {
        matched.push(s);
        if (!firstHit) firstHit = { s, id: ent.id, sid: ent.sid || s.serverId || "" };
      }
    }
    if (firstHit) {
      return {
        hit: true,
        server: firstHit.s,
        url: buildJumpUrl(firstHit.s, norm, { Id: firstHit.id, ServerId: firstHit.sid }),
        names: matched.map((s) => s.name || s.type)
      };
    }
    return {
      hit: false,
      server: servers[0],
      url: buildJumpUrl(servers[0], norm, null),
      names: []
    };
  }
  async function testServer(s) {
    try {
      const resp = await gmReq({
        url: apiUrl(s, "/System/Info"),
        headers: serverHeaders(s),
        timeout: 1e4,
        bucket: "local_media",
        priority: NET_PRIORITY.HIGH,
        bypassCache: true
      });
      if (resp.status < 200 || resp.status >= 300) {
        return { ok: false, error: `HTTP ${resp.status}${resp.status === 401 ? "（API Key 无效）" : ""}` };
      }
      const info = JSON.parse(resp.responseText || "{}");
      return { ok: true, name: info.ServerName || "", version: info.Version || "", serverId: info.Id || "" };
    } catch (err) {
      return { ok: false, error: err instanceof Error ? err.message : "连接失败" };
    }
  }
  async function syncMediaIndex(s, onProgress) {
    const pageSize = 2e3;
    let start = 0;
    let total = Infinity;
    const entries = {};
    while (start < total) {
      const url = apiUrl(
        s,
        `/Items?Recursive=true&IncludeItemTypes=Movie&Fields=Name,OriginalTitle,Path&StartIndex=${start}&Limit=${pageSize}&SortBy=SortName`
      );
      const resp = await gmReq({
        url,
        headers: serverHeaders(s),
        timeout: 6e4,
        bucket: "local_media",
        priority: NET_PRIORITY.NORMAL,
        bypassCache: true
      });
      if (resp.status < 200 || resp.status >= 300) {
        throw new Error(`索引同步失败（HTTP ${resp.status}）`);
      }
      const data = JSON.parse(resp.responseText || "{}");
      if (!Array.isArray(data.Items)) {
        throw new Error("索引响应缺少 Items 数组，已保留旧索引");
      }
      total = typeof data.TotalRecordCount === "number" ? data.TotalRecordCount : start + data.Items.length;
      for (const it of data.Items) {
        for (const src of [it.Name, it.OriginalTitle, it.Path]) {
          const code = extractCodeFromText(src || "");
          if (code) entries[normalizeCode(code)] = { id: it.Id, sid: it.ServerId || s.serverId || "" };
        }
      }
      start += data.Items.length;
      onProgress?.(Math.min(start, total), total);
      if (!data.Items.length) break;
    }
    gmSetJson(indexKey(s), { ts: Date.now(), entries });
    parsedIndexes.delete(s.id);
    return Object.keys(entries).length;
  }
  async function searchMediaApi(s, code) {
    const norm = normalizeCode(code);
    const candidates = buildTryCodes(norm);
    for (const c of candidates) {
      try {
        const resp = await gmReq({
          url: apiUrl(s, `/Items?Recursive=true&IncludeItemTypes=Movie&SearchTerm=${encodeURIComponent(c)}&Fields=Name,Id,ServerId&Limit=20`),
          headers: serverHeaders(s),
          timeout: 1e4,
          bucket: "local_media",
          priority: NET_PRIORITY.NORMAL
        });
        if (resp.status < 200 || resp.status >= 300) continue;
        const data = JSON.parse(resp.responseText || "{}");
        const items = data.Items || [];
        for (const it of items) {
          if (normalizeCode(extractCodeFromText(it.Name || "")) === norm) return it;
        }
      } catch {
      }
    }
    return null;
  }
  var lazyLookupMemo = /* @__PURE__ */ new Map();
  async function checkMediaExists(code) {
    const norm = normalizeCode(code);
    if (!norm) return null;
    const local = lookupMediaLocal(norm);
    if (local?.hit) return local;
    const servers = getEnabledServers();
    if (!servers.length) return null;
    const memoHit = lazyLookupMemo.get(norm);
    if (memoHit !== void 0) return memoHit || local;
    for (const s of servers) {
      const idx = getIndexLookup(s);
      if (idx.ts && Date.now() - idx.ts < INDEX_TTL && idx.entries[norm]) {
        return {
          hit: true,
          server: s,
          url: buildJumpUrl(s, norm, { Id: idx.entries[norm].id, ServerId: idx.entries[norm].sid || s.serverId }),
          names: [s.name || s.type]
        };
      }
      const key = `${s.id}|${norm}`;
      let p = checkInflight.get(key);
      if (!p) {
        p = searchMediaApi(s, norm).then((item) => {
          if (item?.Id) {
            const c = getCacheLookup(s);
            c[norm] = { id: item.Id, sid: item.ServerId || s.serverId || "", ts: Date.now() };
            writeCache(s, c);
            return { hit: true, id: item.Id, sid: item.ServerId || s.serverId || "" };
          }
          return { hit: false };
        }).finally(() => checkInflight.delete(key));
        checkInflight.set(key, p);
      }
      const res = await p;
      if (res.hit && res.id) {
        const hitObj = {
          hit: true,
          server: s,
          url: buildJumpUrl(s, norm, { Id: res.id, ServerId: res.sid }),
          names: [s.name || s.type]
        };
        memCacheSetCapped(lazyLookupMemo, norm, hitObj, 1e3);
        return hitObj;
      }
    }
    memCacheSetCapped(lazyLookupMemo, norm, false, 1e3);
    return local;
  }

  // src/shared/icons.ts
  var ICONS = {
    play: '<svg class="jf-ico" viewBox="0 0 24 24" width="12" height="12" fill="currentColor" aria-hidden="true"><path d="M8 5.14v13.72a1 1 0 0 0 1.52.85l11-6.86a1 1 0 0 0 0-1.7l-11-6.86A1 1 0 0 0 8 5.14Z"/></svg>',
    search: '<svg class="jf-ico" viewBox="0 0 24 24" width="12" height="12" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><circle cx="11" cy="11" r="7"/><path d="m20 20-3.5-3.5"/></svg>',
    lib: '<svg class="jf-ico" viewBox="0 0 24 24" width="12" height="12" fill="currentColor" aria-hidden="true"><path d="M4 5a2 2 0 0 0-2 2v10a2 2 0 0 0 2 2h16a2 2 0 0 0 2-2V7a2 2 0 0 0-2-2H4Zm6 4 5.5 3L10 15V9Z"/></svg>',
    cloudPlay: '<svg class="jf-ico" viewBox="0 0 24 24" width="13" height="13" fill="currentColor" aria-hidden="true"><path d="M19.35 10.04A7.49 7.49 0 0 0 12 4C9.11 4 6.6 5.64 5.35 8.04A5.994 5.994 0 0 0 0 14c0 3.31 2.69 6 6 6h13c2.76 0 5-2.24 5-5 0-2.64-2.05-4.78-4.65-4.96ZM10 17v-6l5 3-5 3Z"/></svg>',
    funnel: '<svg class="jf-ico" viewBox="0 0 24 24" width="14" height="14" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M3 5h18l-7 8v5l-4 2v-7L3 5z"/></svg>',
    copy: '<svg class="jf-ico" viewBox="0 0 24 24" width="12" height="12" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><rect x="9" y="9" width="13" height="13" rx="2"/><path d="M5 15H4a2 2 0 0 1-2-2V4a2 2 0 0 1 2-2h9a2 2 0 0 1 2 2v1"/></svg>',
    settings: '<svg class="jf-ico" viewBox="0 0 24 24" width="14" height="14" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><circle cx="12" cy="12" r="3"/><path d="M19.4 15a1.65 1.65 0 0 0 .33 1.82l.06.06a2 2 0 0 1-2.83 2.83l-.06-.06a1.65 1.65 0 0 0-1.82-.33 1.65 1.65 0 0 0-1 1.51V21a2 2 0 0 1-4 0v-.09A1.65 1.65 0 0 0 9 19.4a1.65 1.65 0 0 0-1.82.33l-.06.06a2 2 0 0 1-2.83-2.83l.06-.06a1.65 1.65 0 0 0 .33-1.82 1.65 1.65 0 0 0-1.51-1H3a2 2 0 0 1 0-4h.09A1.65 1.65 0 0 0 4.6 9a1.65 1.65 0 0 0-.33-1.82l-.06-.06a2 2 0 0 1 2.83-2.83l.06.06a1.65 1.65 0 0 0 1.82.33H9a1.65 1.65 0 0 0 1-1.51V3a2 2 0 0 1 4 0v.09a1.65 1.65 0 0 0 1 1.51 1.65 1.65 0 0 0 1.82-.33l.06-.06a2 2 0 0 1 2.83 2.83l-.06.06a1.65 1.65 0 0 0-.33 1.82V9a1.65 1.65 0 0 0 1.51 1H21a2 2 0 0 1 0 4h-.09a1.65 1.65 0 0 0-1.51 1z"/></svg>',
    external: '<svg class="jf-ico" viewBox="0 0 24 24" width="11" height="11" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M18 13v6a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V8a2 2 0 0 1 2-2h6"/><polyline points="15 3 21 3 21 9"/><line x1="10" y1="14" x2="21" y2="3"/></svg>',
    close: '<svg class="jf-ico" viewBox="0 0 24 24" width="14" height="14" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" aria-hidden="true"><path d="M18 6 6 18M6 6l12 12"/></svg>',
    trophy: '<svg class="jf-ico" viewBox="0 0 24 24" width="12" height="12" fill="currentColor" aria-hidden="true"><path d="M7 4V2h10v2h3a1 1 0 0 1 1 1v2a5 5 0 0 1-4.18 4.93A5.002 5.002 0 0 1 13 15.9V19h4v2H7v-2h4v-3.1a5.002 5.002 0 0 1-3.82-3.97A5 5 0 0 1 3 7V5a1 1 0 0 1 1-1h3Zm-2 2v1a3 3 0 0 0 2 2.83V6H5Zm14 0h-2v3.83A3 3 0 0 0 19 7V6Z"/></svg>'
  };

  // src/services/companion.ts
  var COMPANION_KEYS = {
    enabled: "jf_companion_enabled",
    url: "jf_companion_url",
    token: "jf_companion_token",
    videoProxy: "jf_companion_video_proxy",
    queue115: "jf_companion_115_queue",
    player: "jf_companion_player",
    defaultIina: "jf_companion_default_iina",
    playerOnTop: "jf_companion_player_ontop"
  };
  var OFFLINE_COOLDOWN_MS = 2e4;
  var offlineUntil = 0;
  var noCookieNotified = false;
  var lastHasCookie = null;
  var lastIndexVersion = 0;
  var indexVersionListeners = /* @__PURE__ */ new Set();
  function normalizeUrl(raw) {
    const s = String(raw || "").trim().replace(/\/+$/, "");
    return s || "http://127.0.0.1:18755";
  }
  function getCompanionConf() {
    const pl = String(gmGet(COMPANION_KEYS.player, "iina") || "iina").toLowerCase();
    return {
      enabled: gmGet(COMPANION_KEYS.enabled, false) === true,
      url: normalizeUrl(gmGet(COMPANION_KEYS.url, "http://127.0.0.1:18755")),
      token: String(gmGet(COMPANION_KEYS.token, "") || "").trim(),
      videoProxy: gmGet(COMPANION_KEYS.videoProxy, true) !== false,
      queue115: gmGet(COMPANION_KEYS.queue115, true) !== false,
      player: pl === "mpv" ? "mpv" : "iina",
      defaultIina: gmGet(COMPANION_KEYS.defaultIina, false) === true,
      playerOnTop: gmGet(COMPANION_KEYS.playerOnTop, true) !== false
    };
  }
  function setCompanionConf(key, value) {
    let v = value;
    if (key === COMPANION_KEYS.url) v = normalizeUrl(value);
    if (key === COMPANION_KEYS.token) v = String(value || "").trim();
    gmSet(key, v);
    if (key === COMPANION_KEYS.enabled || key === COMPANION_KEYS.url || key === COMPANION_KEYS.token) {
      offlineUntil = 0;
      noCookieNotified = false;
      lastHasCookie = null;
    }
  }
  function isCompanionConfigured() {
    const c = getCompanionConf();
    return Boolean(c.enabled && c.url && c.token);
  }
  function isCompanionActive() {
    if (!isCompanionConfigured()) return false;
    return Date.now() >= offlineUntil;
  }
  function isLocalLoopbackUrl(u) {
    const target = u ?? getCompanionConf().url;
    return /^https?:\/\/(?:127\.0\.0\.1|localhost|\[::1\])(?::\d+)?(?:\/|$)/i.test(String(target || ""));
  }
  function guessReferer(u) {
    const s = String(u || "");
    if (/dmm\.(?:co\.jp|com)/i.test(s)) return "https://www.dmm.co.jp/";
    if (/1pondo\.tv/i.test(s)) return "https://www.1pondo.tv/";
    if (/caribbeancom\.com/i.test(s)) return "https://www.caribbeancom.com/";
    if (/heyzo\.com/i.test(s)) return "https://www.heyzo.com/";
    if (/tokyo-hot\.com/i.test(s)) return "https://my.cdn.tokyo-hot.com/";
    if (/(?:^|\.)(?:115\.com|115vod\.com|115cdn\.(?:net|com))/i.test(s)) return "https://115vod.com/";
    return "";
  }
  function onIndexVersionChange(fn) {
    indexVersionListeners.add(fn);
    return () => indexVersionListeners.delete(fn);
  }
  function getLastIndexVersion() {
    return lastIndexVersion;
  }
  function recordIndexVersion(ver) {
    const n = Number(ver || 0);
    if (!Number.isFinite(n) || n <= 0) return;
    if (n !== lastIndexVersion) {
      const prev = lastIndexVersion;
      lastIndexVersion = n;
      if (prev > 0) {
        for (const fn of indexVersionListeners) {
          try {
            fn(n);
          } catch {
          }
        }
      }
    }
  }
  function extract115CookieFromInput(raw) {
    const s = String(raw || "").trim();
    if (!s) return "";
    let candidate = s;
    const isCurl = /^\s*curl(?:\.exe)?[\s\r\n]/i.test(s) || /(?:^|\s)(?:-b|--cookie|-H|--header)\s/i.test(s);
    if (isCurl) {
      const cleaned = s.replace(/\\\r?\n/g, " ");
      const cookieHeader = cleaned.match(/(?:-H|--header)\s+['"]\s*cookie\s*:\s*([^'"]+)['"]/i);
      const cookieFlag = cleaned.match(/(?:-b|--cookie)\s+['"]([^'"]+)['"]/i);
      candidate = cookieFlag?.[1] || cookieHeader?.[1] || "";
    }
    candidate = candidate.replace(/^['"]|['"]$/g, "").replace(/^cookie:\s*/i, "").replace(/[\r\n]+/g, " ").trim();
    const seen = /* @__PURE__ */ new Map();
    for (const part of candidate.split(";")) {
      const idx = part.indexOf("=");
      if (idx <= 0) continue;
      const k = part.slice(0, idx).trim();
      const v = part.slice(idx + 1).trim();
      if (!k || /\s/.test(k)) continue;
      seen.set(k, v);
    }
    return Array.from(seen.entries()).map(([k, v]) => `${k}=${v}`).join("; ");
  }
  function companionReq(method, path, body, timeoutMs = 2e3, opts = {}) {
    const c = getCompanionConf();
    const base = opts.forceUrl ? normalizeUrl(opts.forceUrl) : c.url;
    if (!base) return Promise.resolve({ ok: false, error: "no_url", offline: true });
    if (!opts.force && !c.enabled) return Promise.resolve({ ok: false, error: "disabled" });
    const tok = opts.forceToken !== void 0 ? String(opts.forceToken || "").trim() : c.token;
    if (!tok && !opts.allowNoToken) return Promise.resolve({ ok: false, error: "no_token" });
    if (!opts.bypassCooldown && Date.now() < offlineUntil) {
      return Promise.resolve({ ok: false, error: "offline_cooldown", offline: true });
    }
    const headers = { "Content-Type": "application/json" };
    if (tok) headers["X-JF-Token"] = tok;
    return new Promise((resolve) => {
      let settled = false;
      const done = (val) => {
        if (settled) return;
        settled = true;
        resolve(val);
      };
      try {
        gmXhrRaw({
          method: method || "GET",
          url: base + path,
          headers,
          data: body !== void 0 && body !== null ? JSON.stringify(body) : void 0,
          timeout: Math.max(400, Number(timeoutMs || 2e3)),
          anonymous: true,
          onload: (res) => {
            const status = Number(res?.status || 0);
            let parsed = null;
            try {
              parsed = JSON.parse(res?.responseText || "{}");
            } catch {
              parsed = null;
            }
            if (status >= 200 && status < 300) {
              offlineUntil = 0;
              if (parsed && typeof parsed === "object") {
                if (parsed.ok === void 0) parsed.ok = true;
                done(parsed);
              } else {
                done({ ok: true, raw: res?.responseText || "" });
              }
            } else if (status === 401 || status === 403) {
              if (!opts.noCooldown) offlineUntil = Date.now() + OFFLINE_COOLDOWN_MS;
              done({ ok: false, status, error: String(parsed?.error || "unauthorized") });
            } else {
              done({
                ok: false,
                status,
                error: String(parsed?.error || parsed?.message || `http_${status}`),
                data: parsed
              });
            }
          },
          onerror: () => {
            if (!opts.noCooldown) offlineUntil = Date.now() + OFFLINE_COOLDOWN_MS;
            done({ ok: false, error: "network_error", offline: true });
          },
          ontimeout: () => {
            if (!opts.noCooldown) offlineUntil = Date.now() + OFFLINE_COOLDOWN_MS;
            done({ ok: false, error: "timeout", offline: true });
          }
        });
      } catch {
        if (!opts.noCooldown) offlineUntil = Date.now() + OFFLINE_COOLDOWN_MS;
        done({ ok: false, error: "exception", offline: true });
      }
    });
  }
  var CompanionClient = {
    KEYS: COMPANION_KEYS,
    conf: getCompanionConf,
    setConf: setCompanionConf,
    isConfigured: isCompanionConfigured,
    isActive: isCompanionActive,
    isLocalLoopbackUrl,
    guessReferer,
    getLastHasCookie: () => lastHasCookie,
    getLastIndexVersion,
    onIndexVersionChange,
    shouldNotifyNoCookie() {
      if (noCookieNotified) return false;
      noCookieNotified = true;
      return true;
    },
    health(opts) {
      return companionReq("GET", "/api/health", null, 1500, { bypassCooldown: true, force: true, allowNoToken: true, ...opts });
    },
    async status(opts) {
      const r = await companionReq("GET", "/api/status", null, 2500, { bypassCooldown: true, force: true, ...opts });
      if (r.ok) {
        const p = r.pan115;
        if (p && typeof p.hasCookie === "boolean") lastHasCookie = p.hasCookie;
        const idx = r.pan115Index;
        if (idx) recordIndexVersion(idx.indexVersion);
      }
      return r;
    },
    registerMedia(payload, timeoutMs = 5e3) {
      return companionReq(
        "POST",
        "/api/media/register",
        {
          url: String(payload.url || ""),
          fallbackUrls: Array.isArray(payload.fallbackUrls) ? payload.fallbackUrls.filter(Boolean).slice(0, 6) : [],
          referer: payload.referer !== void 0 ? String(payload.referer || "") : guessReferer(payload.url),
          userAgent: String(payload.userAgent || (typeof navigator !== "undefined" ? navigator.userAgent : "")),
          code: String(payload.code || ""),
          async: true
        },
        timeoutMs,
        { noCooldown: true }
      );
    },
    purgeMediaCache() {
      return companionReq("POST", "/api/media/purge", {}, 3e3, { force: true, bypassCooldown: true });
    },
    openPlayer(payload) {
      const c = getCompanionConf();
      const rawUrl = String(payload.url || "").trim();
      if (!rawUrl) return Promise.resolve({ ok: false, error: "missing_url" });
      const pl = String(payload.player || c.player || "iina").toLowerCase();
      const onTop = payload.onTop !== void 0 ? Boolean(payload.onTop) : Boolean(c.playerOnTop);
      const ref = payload.referer !== void 0 ? String(payload.referer || "").trim() : guessReferer(rawUrl);
      if (!isLocalLoopbackUrl(c.url)) {
        let href = "";
        if (pl === "mpv") {
          href = `mpv://${rawUrl}`;
        } else {
          const qs = [`url=${encodeURIComponent(rawUrl)}`, "mpv_cache=yes", "mpv_demuxer-max-bytes=150MiB"];
          if (onTop) qs.push("mpv_ontop=yes");
          if (ref) qs.push(`mpv_referrer=${encodeURIComponent(ref)}`);
          if (payload.userAgent) qs.push(`mpv_user-agent=${encodeURIComponent(payload.userAgent)}`);
          if (payload.title) qs.push(`mpv_force-media-title=${encodeURIComponent(payload.title)}`);
          href = `iina://open?${qs.join("&")}`;
        }
        try {
          const a = document.createElement("a");
          a.href = href;
          a.style.display = "none";
          document.body.appendChild(a);
          a.click();
          setTimeout(() => a.remove(), 600);
          return Promise.resolve({ ok: true, player: `${pl}-scheme`, remote: true });
        } catch (err) {
          return Promise.resolve({ ok: false, error: err instanceof Error ? err.message : "scheme_failed" });
        }
      }
      return companionReq(
        "POST",
        "/api/player/open",
        {
          url: rawUrl,
          player: pl,
          onTop,
          referer: ref,
          userAgent: String(payload.userAgent || ""),
          title: String(payload.title || "")
        },
        3e3,
        { force: true, bypassCooldown: true }
      );
    },
    async sync115Cookie(rawCookie) {
      const cleaned = extract115CookieFromInput(rawCookie);
      const r = await companionReq("POST", "/api/115/cookie", { cookie: cleaned }, 3e3, { force: true, bypassCooldown: true });
      if (r.ok) lastHasCookie = cleaned.length > 0;
      return r;
    },
    check115Cookie() {
      return companionReq("GET", "/api/115/check", null, 1e4, { force: true, bypassCooldown: true });
    },
    enqueue115(payload) {
      return companionReq("POST", "/api/115/enqueue", payload, 3e3);
    },
    async find115ByCode(code, force = false) {
      const q = `/api/115/find?code=${encodeURIComponent(String(code || "").trim())}${force ? "&force=1" : ""}`;
      const r = await companionReq("GET", q, null, 8e3, { noCooldown: true });
      if (r.error === "no_cookie") lastHasCookie = false;
      else if (r.ok) lastHasCookie = true;
      return r;
    },
    async resolve115Stream(pickcode, player = "iina") {
      const q = `/api/115/stream?pickcode=${encodeURIComponent(pickcode)}&player=${encodeURIComponent(player)}`;
      const r = await companionReq("GET", q, null, 1e4, {
        noCooldown: true
      });
      if (r.error === "no_cookie") lastHasCookie = false;
      else if (r.ok) lastHasCookie = true;
      return r;
    },
    async lookup115Index(codes) {
      const list = codes.filter(Boolean).slice(0, 400);
      if (!list.length) return { ok: true, ready: false, hits: {} };
      const r = await companionReq("POST", "/api/115/index/lookup", { codes: list }, 2500, { noCooldown: true });
      if (r.ok) {
        recordIndexVersion(r.indexVersion);
      }
      return r;
    },
    sync115Index(rootCid = "", mode = "full") {
      return companionReq("POST", "/api/115/index/sync", { rootCid: rootCid.trim(), mode }, 3e3, {
        force: true,
        bypassCooldown: true
      });
    },
    list115Jobs(limit = 20) {
      return companionReq("GET", `/api/115/jobs?limit=${Math.max(1, Math.min(100, limit))}`, null, 2500, {
        force: true,
        bypassCooldown: true
      });
    },
    retry115Job(id) {
      return companionReq("POST", "/api/115/retry", { id }, 2500, { force: true, bypassCooldown: true });
    },
    clear115Jobs() {
      return companionReq("POST", "/api/115/clear", {}, 2500, { force: true, bypassCooldown: true });
    }
  };

  // src/services/pan115.ts
  var PAN115_KEYS = {
    dirTpl: "jf_115_dir_tpl",
    fileTpl: "jf_115_file_tpl",
    folderTpl: "jf_115_folder_tpl",
    cid: "jf_mag_115_cid",
    autoSilentArchive: "jf_115_silent_archive",
    autoClean: "jf_115_auto_clean",
    listPlayBtn: "jf_115_list_play_btn",
    defaultPlayer: "jf_115_default_player",
    cardPlayMode: "jf_115_card_play_mode"
  };
  var SIGN_CACHE_KEY = "jf_115_sign_cache_v1";
  var SIGN_CACHE_TTL = 12e4;
  var POS_CACHE_TTL = 5 * 6e4;
  var NEG_CACHE_TTL = 2e4;
  var STREAM_CACHE_TTL = 4 * 6e4;
  var HIT_CODES_KEY = "jf_115_hit_codes_v1";
  var videoHitMem = /* @__PURE__ */ new Map();
  var videoHitInFlight = /* @__PURE__ */ new Map();
  var detailFallbackTried = /* @__PURE__ */ new Map();
  var streamCache = /* @__PURE__ */ new Map();
  var gmUaOverrideSupported = null;
  var hitCodeSet = null;
  var signMem = null;
  var signInFlight = null;
  var activeWebClose = null;
  CompanionClient.onIndexVersionChange(() => {
    for (const [k, v] of videoHitMem.entries()) {
      if (!v.items.length) videoHitMem.delete(k);
    }
    detailFallbackTried.clear();
  });
  function invalidateCode115(code) {
    const norm = normalizeCode(code);
    if (!norm) return;
    videoHitMem.delete(norm);
    detailFallbackTried.delete(norm);
  }
  function getPan115Conf() {
    const rawMode = String(gmGet(PAN115_KEYS.cardPlayMode, "inline") || "inline");
    const cardPlayMode = ["inline", "default", "iina", "115vod"].includes(rawMode) ? rawMode : "inline";
    const rawDir = gmGet(PAN115_KEYS.dirTpl, "云下载/${actor}");
    const rawFolder = gmGet(PAN115_KEYS.folderTpl, "${code}");
    return {
      cid: String(gmGet(PAN115_KEYS.cid, "") || "").trim(),
      dirTpl: rawDir === null || rawDir === void 0 ? "云下载/${actor}" : String(rawDir),
      fileTpl: String(gmGet(PAN115_KEYS.fileTpl, "${code}") || "${code}"),
      folderTpl: rawFolder === null || rawFolder === void 0 ? "${code}" : String(rawFolder),
      autoSilentArchive: gmGet(PAN115_KEYS.autoSilentArchive, false) === true,
      autoClean: gmGet(PAN115_KEYS.autoClean, true) !== false,
      listPlayBtn: gmGet(PAN115_KEYS.listPlayBtn, true) !== false,
      defaultPlayer: String(gmGet(PAN115_KEYS.defaultPlayer, "iina") || "iina").toLowerCase(),
      cardPlayMode
    };
  }
  function setPan115Conf(key, val) {
    gmSet(key, val);
  }
  function getHitSet() {
    if (hitCodeSet) return hitCodeSet;
    hitCodeSet = /* @__PURE__ */ new Set();
    try {
      const raw = gmGet(HIT_CODES_KEY, "[]");
      const arr = Array.isArray(raw) ? raw : JSON.parse(String(raw || "[]"));
      if (Array.isArray(arr)) {
        for (const c of arr) {
          const n = normalizeCode(String(c || ""));
          if (n) hitCodeSet.add(n);
        }
      }
    } catch {
    }
    return hitCodeSet;
  }
  function markHitCode(code, hit) {
    const norm = normalizeCode(code);
    if (!norm) return;
    const s = getHitSet();
    const had = s.has(norm);
    if (hit && !had) {
      s.add(norm);
      const arr = Array.from(s);
      if (arr.length > 5e3) arr.splice(0, arr.length - 5e3);
      gmSet(HIT_CODES_KEY, JSON.stringify(arr));
    } else if (!hit && had) {
      s.delete(norm);
      gmSet(HIT_CODES_KEY, JSON.stringify(Array.from(s)));
    }
  }
  function hasCachedHit115(code) {
    const norm = normalizeCode(code);
    return norm ? getHitSet().has(norm) : false;
  }
  function getCachedVideos115(code) {
    const norm = normalizeCode(code);
    if (!norm) return null;
    const hit = videoHitMem.get(norm);
    if (!hit) return null;
    const ttl = hit.items.length > 0 ? POS_CACHE_TTL : NEG_CACHE_TTL;
    if (Date.now() - hit.ts >= ttl) return null;
    return hit.items;
  }
  function mapCompItem(it) {
    return {
      id: String(it.fid || it.id || ""),
      fid: String(it.fid || it.id || ""),
      cid: String(it.cid || ""),
      parentCid: String(it.parentCid || "0"),
      name: String(it.name || ""),
      size: Number(it.size || 0),
      pickcode: String(it.pickcode || ""),
      ext: String(it.ext || ""),
      dir: Boolean(it.dir),
      isFile: it.isFile !== false,
      isVideo: it.isVideo !== false,
      isSub: Boolean(it.isSub)
    };
  }
  function mapRaw115Item(it) {
    const isFile = Boolean(it.fid);
    const name = String(it.n || it.file_name || "");
    const size = Number(it.s ?? it.size ?? 0);
    const pickcode = String(it.pc || it.pick_code || "");
    const ext = (name.match(/\.([a-z0-9]{2,5})$/i)?.[1] || String(it.ico || "")).toLowerCase();
    const isVideo = isFile && (it.iv === 1 || /^(mp4|mkv|avi|wmv|mov|ts|m2ts|iso|flv|webm|rmvb|m4v)$/i.test(ext));
    const isSub = isFile && /^(srt|ass|ssa|vtt|sub|idx)$/i.test(ext);
    return {
      id: String(isFile ? it.fid : it.cid || it.file_id || ""),
      fid: isFile ? String(it.fid) : "",
      cid: String(isFile ? it.cid || "0" : it.cid || ""),
      parentCid: String(isFile ? it.cid || "0" : it.pid || "0"),
      name,
      size: Number.isFinite(size) ? size : 0,
      pickcode,
      ext,
      dir: !isFile && Boolean(it.cid),
      isFile,
      isVideo,
      isSub
    };
  }
  async function lookupIndexCodes(codes) {
    const out = { ready: false, hits: {} };
    const norms = [];
    const seen = /* @__PURE__ */ new Set();
    for (const c of codes) {
      const n = normalizeCode(c);
      if (!n || seen.has(n)) continue;
      seen.add(n);
      norms.push(n);
    }
    if (!norms.length) return out;
    const missing = [];
    for (const n of norms) {
      const cached = getCachedVideos115(n);
      if (cached !== null) {
        if (cached.length) out.hits[n] = cached;
        continue;
      }
      missing.push(n);
    }
    if (!missing.length || !CompanionClient.isActive()) return out;
    const CHUNK = 400;
    for (let i = 0; i < missing.length; i += CHUNK) {
      const part = missing.slice(i, i + CHUNK);
      const r = await CompanionClient.lookup115Index(part);
      if (!r.ok || !r.ready) continue;
      out.ready = true;
      const map = r.hits || {};
      const now = Date.now();
      for (const n of part) {
        const arr = Array.isArray(map[n]) ? map[n].map(mapCompItem).filter((v) => v.pickcode) : [];
        arr.sort((a, b) => b.size - a.size);
        memCacheSetCapped(videoHitMem, n, { ts: now, items: arr }, 2e3);
        markHitCode(n, arr.length > 0);
        if (arr.length) out.hits[n] = arr;
      }
    }
    return out;
  }
  var batchTimer = null;
  var batchQueue = [];
  function queryIndexBatched(norm) {
    return new Promise((resolve) => {
      batchQueue.push({ norm, resolve });
      if (batchTimer) return;
      batchTimer = setTimeout(async () => {
        batchTimer = null;
        const batch = batchQueue.splice(0, batchQueue.length);
        const uniq = Array.from(new Set(batch.map((b) => b.norm)));
        try {
          const r = await CompanionClient.lookup115Index(uniq);
          if (r.ok && r.ready) {
            const hits = r.hits || {};
            for (const b of batch) {
              const arr = Array.isArray(hits[b.norm]) ? hits[b.norm].map(mapCompItem).filter((v) => v.pickcode) : [];
              arr.sort((a, b2) => b2.size - a.size);
              b.resolve({ ready: true, items: arr });
            }
            return;
          }
        } catch {
        }
        for (const b of batch) b.resolve({ ready: false, items: [] });
      }, 50);
    });
  }
  async function findVideosByCode(code, opts = {}) {
    const norm = normalizeCode(code);
    if (!norm) return [];
    const force = Boolean(opts.force);
    if (!force) {
      const cached = getCachedVideos115(norm);
      if (cached !== null) {
        if (cached.length > 0 || !opts.detailFallback) return cached;
        const lastTry = detailFallbackTried.get(norm) || 0;
        if (Date.now() - lastTry < 3 * 6e4) return cached;
      }
      const inflight2 = videoHitInFlight.get(norm);
      if (inflight2) return inflight2;
    }
    const task = (async () => {
      if (CompanionClient.isActive()) {
        if (!force) {
          const idxRes = await queryIndexBatched(norm);
          if (idxRes.ready && idxRes.items.length > 0) {
            memCacheSetCapped(videoHitMem, norm, { ts: Date.now(), items: idxRes.items }, 2e3);
            markHitCode(norm, true);
            return idxRes.items;
          }
          if (idxRes.ready && !opts.detailFallback) {
            memCacheSetCapped(videoHitMem, norm, { ts: Date.now(), items: [] }, 2e3);
            markHitCode(norm, false);
            return [];
          }
        }
        if (CompanionClient.getLastHasCookie() !== false) {
          if (opts.detailFallback) detailFallbackTried.set(norm, Date.now());
          const cr = await CompanionClient.find115ByCode(norm, force);
          if (cr.ok && Array.isArray(cr.items)) {
            const videos2 = cr.items.map(mapCompItem).filter((v) => v.pickcode);
            videos2.sort((a, b) => b.size - a.size);
            memCacheSetCapped(videoHitMem, norm, { ts: Date.now(), items: videos2 }, 2e3);
            markHitCode(norm, videos2.length > 0);
            return videos2;
          }
        }
      }
      const resp = await gmReq({
        url: `https://webapi.115.com/files/search?search_value=${encodeURIComponent(norm)}&offset=0&limit=60&format=json`,
        timeout: 12e3,
        bucket: "pan115",
        priority: NET_PRIORITY.HIGH,
        headers: { Accept: "application/json", Referer: "https://115.com/" }
      });
      const txt = resp.responseText || "{}";
      if (txt.trim().startsWith("<")) throw new Error("115 未登录");
      const json = JSON.parse(txt);
      if (json.state === false) throw new Error(json.error || "115 搜索失败");
      const items = (json.data || []).map(mapRaw115Item);
      const videos = items.filter((v) => v.isVideo && v.pickcode && matchesMovieCode(v.name, norm)).filter((v) => !(v.size > 0 && v.size < 40 * 1048576 && /sample|preview|trailer/i.test(v.name))).sort((a, b) => b.size - a.size);
      memCacheSetCapped(videoHitMem, norm, { ts: Date.now(), items: videos }, 2e3);
      markHitCode(norm, videos.length > 0);
      return videos;
    })().finally(() => {
      if (videoHitInFlight.get(norm) === task) videoHitInFlight.delete(norm);
    });
    if (!force) videoHitInFlight.set(norm, task);
    return task;
  }
  async function getSign(force = false) {
    const now = Date.now();
    if (!force) {
      if (signMem && now - signMem.ts < SIGN_CACHE_TTL) {
        return { sign: signMem.sign, time: signMem.time, uid: signMem.uid, cached: true };
      }
      try {
        const stored = JSON.parse(String(gmGet(SIGN_CACHE_KEY, "") || "null"));
        if (stored?.sign && stored?.time && now - Number(stored.ts || 0) < SIGN_CACHE_TTL) {
          signMem = stored;
          return { sign: stored.sign, time: stored.time, uid: stored.uid, cached: true };
        }
      } catch {
      }
      if (signInFlight) return signInFlight;
    } else {
      signMem = null;
      gmSet(SIGN_CACHE_KEY, "");
    }
    const task = (async () => {
      const r = await gmReq({
        url: `https://115.com/?ct=offline&ac=space&_=${Date.now()}`,
        timeout: 8e3,
        bucket: "pan115",
        priority: NET_PRIORITY.CRITICAL,
        pauseWhenHidden: false,
        headers: { Accept: "application/json", Origin: "https://115.com", Referer: "https://115.com/?tab=offline&mode=wangpan" }
      });
      if (r.status === 429 || r.status === 503 || r.status === 405) {
        triggerNetCooldown("pan115", r.status === 405 ? 2e4 : 12e3);
        throw new Error(`115 签名接口限流（HTTP ${r.status}）`);
      }
      const txt = String(r.responseText || "").trim();
      if (txt.startsWith("<")) throw new Error("请先登录 115 账户");
      const j = JSON.parse(txt);
      if (!j.sign || !j.time || j.state === false) throw new Error("115 登录失效或签名失败");
      signMem = { sign: j.sign, time: String(j.time), uid: j.user_id, ts: Date.now() };
      gmSet(SIGN_CACHE_KEY, JSON.stringify(signMem));
      return { sign: signMem.sign, time: signMem.time, uid: signMem.uid, cached: false };
    })().finally(() => {
      if (signInFlight === task) signInFlight = null;
    });
    if (!force) signInFlight = task;
    return task;
  }
  var recentPushGuard = /* @__PURE__ */ new Map();
  async function pushLinkTo115(link, meta = {}) {
    const cleanLink = String(link || "").trim();
    if (!cleanLink) return { ok: false, message: "推送链接为空" };
    const code = normalizeCode(meta.code || extractCodeFromLink(cleanLink) || extractCodeFromText(meta.title || ""));
    const conf = getPan115Conf();
    const cid = String(meta.cid || conf.cid || "").trim();
    const guardKey = `${cleanLink.slice(0, 120)}|${cid}`;
    const prev = recentPushGuard.get(guardKey) || 0;
    if (Date.now() - prev < 3e3) {
      return { ok: true, dup: true, message: "刚刚已提交该链接（3s 防连点）" };
    }
    recentPushGuard.set(guardKey, Date.now());
    if (CompanionClient.isActive() && CompanionClient.conf().queue115 && CompanionClient.getLastHasCookie() !== false) {
      const r = await CompanionClient.enqueue115({
        link: cleanLink,
        code,
        title: meta.title || "",
        actor: meta.actor || "",
        maker: meta.maker || "",
        series: meta.series || "",
        cid,
        autoArchive: conf.autoSilentArchive,
        dirTpl: conf.dirTpl,
        folderTpl: conf.folderTpl,
        fileTpl: conf.fileTpl,
        cleanJunk: conf.autoClean
      });
      if (r.ok) {
        if (code) invalidateCode115(code);
        const msg = r.deduplicated ? `伴侣队列已存在该任务${code ? ` (${code})` : ""}` : `已入 115 守护队列${code ? ` (${code})` : ""} · 后台自动追踪`;
        showToast(msg, true);
        return { ok: true, dup: Boolean(r.deduplicated), companion: true, message: msg };
      }
      if (r.error === "no_cookie" && CompanionClient.shouldNotifyNoCookie()) {
        showToast("伴侣未配置 115 Cookie，已自动降级浏览器直推", true);
      }
    }
    try {
      const s = await getSign(false);
      const body = new URLSearchParams({ url: cleanLink, sign: s.sign, time: s.time });
      if (cid && cid !== "0") body.set("wp_path_id", cid);
      const r = await gmReq({
        method: "POST",
        url: "https://115.com/web/lixian/?ct=lixian&ac=add_task_url",
        timeout: 12e3,
        bucket: "pan115",
        priority: NET_PRIORITY.CRITICAL,
        pauseWhenHidden: false,
        headers: {
          "Content-Type": "application/x-www-form-urlencoded; charset=UTF-8",
          Accept: "application/json",
          Origin: "https://115.com",
          Referer: "https://115.com/?tab=offline&mode=wangpan",
          "X-Requested-With": "XMLHttpRequest"
        },
        data: body.toString()
      });
      const j = JSON.parse(r.responseText || "{}");
      if (j.state) {
        if (code) invalidateCode115(code);
        const msg2 = `已推送 115 离线${code ? ` (${code})` : ""}`;
        showToast(msg2, true);
        return { ok: true, message: msg2 };
      }
      const ec = Number(j.errcode || j.errno || 0);
      const em = String(j.error_msg || j.msg || "未知错误");
      if (ec === 10008 || /已存在|重复/.test(em)) {
        if (code) invalidateCode115(code);
        const msg2 = "115 中已存在该任务";
        showToast(msg2, true);
        return { ok: true, dup: true, message: msg2 };
      }
      recentPushGuard.delete(guardKey);
      const msg = `115 推送失败：${em}`;
      showToast(msg, false);
      return { ok: false, message: msg };
    } catch (err) {
      recentPushGuard.delete(guardKey);
      const msg = `115 推送失败：${err instanceof Error ? err.message : "网络异常"}`;
      showToast(msg, false);
      return { ok: false, message: msg };
    }
  }
  function uaForPlayer(player) {
    const p = String(player || "iina").toLowerCase();
    if (p === "iina" || p === "mpv") return "libmpv";
    if (p === "vlc") return "VLC/3.0.21 LibVLC/3.0.21";
    if (p === "potplayer") return "Lavf/60.16.100";
    return typeof navigator !== "undefined" ? navigator.userAgent : "libmpv";
  }
  async function resolveStreamInfo(pickcode, player = "iina") {
    const pc = String(pickcode || "").trim();
    if (!pc) throw new Error("缺少 pickcode");
    const ua = uaForPlayer(player);
    const key = `${pc}|${ua}`;
    const hit = streamCache.get(key);
    if (hit && Date.now() - hit.ts < STREAM_CACHE_TTL) return hit.info;
    if (CompanionClient.isActive() && CompanionClient.getLastHasCookie() !== false) {
      const cr = await CompanionClient.resolve115Stream(pc, player);
      const streamObj = cr.stream;
      if (cr.ok && (streamObj?.url || cr.proxyUrl)) {
        const info2 = {
          directUrl: String(streamObj?.url || ""),
          proxyUrl: String(cr.proxyUrl || ""),
          userAgent: String(streamObj?.userAgent || ua),
          via: "companion"
        };
        memCacheSetCapped(streamCache, key, { ts: Date.now(), info: info2 }, 200);
        return info2;
      }
    }
    const resp = await gmReq({
      url: `https://115.com/api/video/m3u8/${encodeURIComponent(pc)}.m3u8`,
      timeout: 12e3,
      bucket: "pan115",
      priority: NET_PRIORITY.CRITICAL,
      headers: { Accept: "*/*", Referer: "https://115vod.com/", "User-Agent": ua }
    });
    const txt = String(resp.responseText || "").trim();
    if (!txt.includes("#EXTM3U")) {
      throw new Error("115 未返回有效视频流（请确认 Cookie 有效且已完成转码）");
    }
    const lines = txt.split(/\r?\n/).map((l) => l.trim()).filter(Boolean);
    let bestUrl = "";
    let bestBw = -1;
    for (let i = 0; i < lines.length; i++) {
      if (lines[i].startsWith("#EXT-X-STREAM-INF")) {
        const bw = Number(lines[i].match(/BANDWIDTH=(\d+)/i)?.[1] || 0);
        const next = lines[i + 1] || "";
        if (/^https?:\/\//i.test(next) && bw >= bestBw) {
          bestBw = bw;
          bestUrl = next;
        }
      } else if (!bestUrl && /^https?:\/\//i.test(lines[i])) {
        bestUrl = lines[i];
      }
    }
    if (!bestUrl) throw new Error("未能从 M3U8 清单提取有效地址");
    let effectiveUa = ua;
    if (ua === "libmpv" && /se=[^&]*ua/i.test(bestUrl)) {
      if (gmUaOverrideSupported === null) {
        try {
          const probe = await gmReq({
            url: bestUrl,
            timeout: 5e3,
            anonymous: true,
            bypassCache: true,
            bucket: "pan115",
            priority: NET_PRIORITY.CRITICAL,
            pauseWhenHidden: false,
            headers: { "User-Agent": "JfUaDiffProbe/1.0", Referer: "https://115vod.com/" }
          });
          if (probe.status === 200) gmUaOverrideSupported = false;
          else if (probe.status === 401 || probe.status === 403) gmUaOverrideSupported = true;
        } catch {
        }
      }
      if (gmUaOverrideSupported === false) {
        effectiveUa = typeof navigator !== "undefined" ? navigator.userAgent : ua;
      }
    }
    const info = { directUrl: bestUrl, proxyUrl: "", userAgent: effectiveUa, via: "direct" };
    memCacheSetCapped(streamCache, key, { ts: Date.now(), info }, 200);
    return info;
  }
  function buildExternalPlayerHref(player, streamUrl, opts = {}) {
    const p = String(player || "iina").toLowerCase();
    if (p === "iina") {
      const qs = [
        `url=${encodeURIComponent(streamUrl)}`,
        "mpv_cache=yes",
        "mpv_demuxer-max-bytes=150MiB"
      ];
      if (opts.onTop) qs.push("mpv_ontop=yes");
      if (!CompanionClient.isLocalLoopbackUrl(streamUrl)) {
        if (opts.referer) qs.push(`mpv_referrer=${encodeURIComponent(opts.referer)}`);
        if (opts.userAgent) qs.push(`mpv_user-agent=${encodeURIComponent(opts.userAgent)}`);
      }
      if (opts.title) qs.push(`mpv_force-media-title=${encodeURIComponent(opts.title)}`);
      return `iina://open?${qs.join("&")}`;
    }
    if (p === "mpv") return `mpv://${streamUrl}`;
    if (p === "vlc") return `vlc://${streamUrl}`;
    if (p === "potplayer") return `potplayer://${streamUrl}`;
    if (p === "infuse") return `infuse://x-callback-url/play?url=${encodeURIComponent(streamUrl)}`;
    return streamUrl;
  }
  async function launchExternalPlayer(player, pickcode, label) {
    try {
      const mode = player === "copy" || player === "copy-proxy" ? getPan115Conf().defaultPlayer : player;
      showToast(`正在获取 ${mode.toUpperCase()} 原画串流…`, true);
      const info = await resolveStreamInfo(pickcode, mode);
      if (player === "copy" || player === "copy-proxy") {
        const copyUrl = player === "copy-proxy" ? info.proxyUrl || info.directUrl : info.directUrl || info.proxyUrl;
        copyText(copyUrl);
        showToast(player === "copy-proxy" && info.proxyUrl ? "已复制伴侣 HLS 代理流" : "已复制 115 M3U8 直链", true);
        return;
      }
      const playUrl = info.proxyUrl || info.directUrl;
      const onTop = CompanionClient.conf().playerOnTop;
      const referer = "https://115vod.com/";
      const title = label || pickcode;
      if ((player === "iina" || player === "mpv") && CompanionClient.isActive()) {
        const or = await CompanionClient.openPlayer({
          url: playUrl,
          player,
          title,
          userAgent: info.userAgent,
          referer,
          onTop
        });
        if (or.ok) {
          showToast(`已通过伴侣唤起 ${player.toUpperCase()}`, true);
          return;
        }
      }
      const a = document.createElement("a");
      a.href = safeHref(
        buildExternalPlayerHref(player, playUrl, {
          userAgent: info.userAgent,
          referer,
          title,
          onTop
        }),
        "#"
      );
      a.style.display = "none";
      document.body.appendChild(a);
      a.click();
      setTimeout(() => a.remove(), 600);
      showToast(`已唤起 ${player.toUpperCase()} 播放`, true);
    } catch (err) {
      showToast(`播放器唤起失败：${err instanceof Error ? err.message : "未知错误"}`, false);
    }
  }
  async function openWebPlayer115(code, prefetched) {
    if (activeWebClose) activeWebClose();
    document.querySelectorAll(".jf-p115-mask").forEach((n) => n.remove());
    const isCspSite = isLtxLibHost();
    const mask = document.createElement("div");
    mask.className = "jf-mask jf-p115-mask";
    mask.innerHTML = `
    <div class="jf-dialog is-wide" role="dialog" aria-modal="true" aria-label="115 云盘播放">
      <div class="jf-dialog-head">
        <div class="jf-dialog-title">
          ${ICONS.cloudPlay}
          <span>${escapeHtml(code || "115 云播")}</span>
          <span class="jf-pill is-115" id="jfP115Stat">检索中…</span>
        </div>
        <div class="jf-row">
          <button type="button" class="jf-pill is-115" id="jfP115Iina" disabled>IINA</button>
          <button type="button" class="jf-pill is-outline" id="jfP115Infuse" disabled>Infuse</button>
          <button type="button" class="jf-pill is-outline" id="jfP115Copy" disabled>复制代理流</button>
          <button type="button" class="jf-pill is-ghost" id="jfP115Close">${ICONS.close}</button>
        </div>
      </div>
      <div class="jf-dialog-body">
        <div class="jf-video-stage" id="jfP115Stage">
          <div class="jf-video-msg" id="jfP115Msg">正在查询 115 视频资源…</div>
        </div>
        <div class="jf-src-list" id="jfP115Files"></div>
      </div>
    </div>`;
    document.body.appendChild(mask);
    let hlsInst = null;
    let closed = false;
    const close = () => {
      if (closed) return;
      closed = true;
      try {
        hlsInst?.destroy();
      } catch {
      }
      mask.remove();
      if (activeWebClose === close) activeWebClose = null;
    };
    activeWebClose = close;
    mask.querySelector("#jfP115Close")?.addEventListener("click", close);
    mask.addEventListener("click", (e) => {
      if (e.target === mask) close();
    });
    const statEl = mask.querySelector("#jfP115Stat");
    const msgEl = mask.querySelector("#jfP115Msg");
    const stageEl = mask.querySelector("#jfP115Stage");
    const filesEl = mask.querySelector("#jfP115Files");
    const btnIina = mask.querySelector("#jfP115Iina");
    const btnInfuse = mask.querySelector("#jfP115Infuse");
    const btnCopy = mask.querySelector("#jfP115Copy");
    let videos = prefetched && prefetched.length ? prefetched : [];
    if (!videos.length) {
      try {
        videos = await findVideosByCode(code, { detailFallback: true });
      } catch (err) {
        if (!closed) {
          statEl.textContent = "查询失败";
          msgEl.textContent = err instanceof Error ? err.message : "未知错误";
        }
        return;
      }
    }
    if (closed) return;
    if (!videos.length) {
      statEl.textContent = "未找到";
      msgEl.textContent = `115 网盘暂未找到 ${code} 对应正片。`;
      return;
    }
    let current = videos[0];
    const loadVideo = async (vid) => {
      current = vid;
      statEl.textContent = vid.size > 0 ? formatBytes(vid.size) : "已命中";
      btnIina.disabled = false;
      btnInfuse.disabled = false;
      btnCopy.disabled = false;
      btnIina.onclick = () => launchExternalPlayer("iina", vid.pickcode, code || vid.name);
      btnInfuse.onclick = () => launchExternalPlayer("infuse", vid.pickcode, code || vid.name);
      btnCopy.onclick = () => launchExternalPlayer("copy-proxy", vid.pickcode, code || vid.name);
      const vodUrl = `https://115vod.com/?pickcode=${encodeURIComponent(vid.pickcode)}&share_id=0`;
      if (isCspSite) {
        stageEl.innerHTML = `
        <div class="jf-video-msg">
          <div style="margin-bottom:10px">当前站点受 CSP 限制禁播页内视频，请选择外部方式原画播放：</div>
          <div class="jf-row" style="justify-content:center;flex-wrap:wrap;gap:8px">
            <button type="button" class="jf-pill is-115" id="jfP115CspIina">▶ IINA 原画播放</button>
            <button type="button" class="jf-pill is-outline" id="jfP115CspInfuse">Infuse</button>
            <button type="button" class="jf-pill is-outline" id="jfP115CspCopy">复制代理/直链</button>
            <a class="jf-pill is-outline" href="${escapeHtml(vodUrl)}" target="_blank" rel="noopener">打开 115 云播 ↗</a>
          </div>
        </div>`;
        stageEl.querySelector("#jfP115CspIina")?.addEventListener("click", () => launchExternalPlayer("iina", vid.pickcode, code || vid.name));
        stageEl.querySelector("#jfP115CspInfuse")?.addEventListener("click", () => launchExternalPlayer("infuse", vid.pickcode, code || vid.name));
        stageEl.querySelector("#jfP115CspCopy")?.addEventListener("click", () => launchExternalPlayer("copy-proxy", vid.pickcode, code || vid.name));
        if (CompanionClient.conf().defaultIina) {
          launchExternalPlayer("iina", vid.pickcode, code || vid.name);
        }
        return;
      }
      msgEl.textContent = "正在解析 115 原画 HLS 流…";
      try {
        const info = await resolveStreamInfo(vid.pickcode, "iina");
        if (closed || current.pickcode !== vid.pickcode) return;
        const playUrl = info.proxyUrl || info.directUrl;
        stageEl.innerHTML = '<video id="jfP115Vid" controls autoplay playsinline></video>';
        const vEl = stageEl.querySelector("#jfP115Vid");
        if (vEl.canPlayType("application/vnd.apple.mpegurl")) {
          vEl.src = playUrl;
        } else if (typeof Hls !== "undefined" && Hls.isSupported?.()) {
          hlsInst?.destroy();
          const inst = new Hls({ maxBufferLength: 30 });
          inst.loadSource(playUrl);
          inst.attachMedia(vEl);
          hlsInst = inst;
        } else {
          vEl.src = playUrl;
        }
        statEl.textContent = `${info.via === "companion" ? "代理流" : "直链"}${vid.size > 0 ? ` · ${formatBytes(vid.size)}` : ""}`;
      } catch (err) {
        if (!closed) {
          stageEl.innerHTML = `<div class="jf-video-msg">流解析失败：${escapeHtml(err instanceof Error ? err.message : "未知错误")}</div>`;
        }
      }
    };
    if (videos.length > 1) {
      filesEl.innerHTML = "";
      for (const v of videos) {
        const btn = document.createElement("button");
        btn.type = "button";
        btn.className = `jf-pill ${v.pickcode === current.pickcode ? "is-115" : "is-outline"}`;
        btn.textContent = `${v.name} (${formatBytes(v.size)})`;
        btn.onclick = () => {
          filesEl.querySelectorAll(".jf-pill").forEach((p) => {
            p.classList.remove("is-115");
            p.classList.add("is-outline");
          });
          btn.classList.remove("is-outline");
          btn.classList.add("is-115");
          loadVideo(v);
        };
        filesEl.appendChild(btn);
      }
    }
    loadVideo(current);
  }
  async function playFromCard115(code, prefetched) {
    const conf = getPan115Conf();
    const mode = conf.cardPlayMode;
    if (mode === "inline") {
      await openWebPlayer115(code, prefetched);
      return;
    }
    const list = prefetched && prefetched.length ? prefetched : await findVideosByCode(code, { detailFallback: true });
    if (!list.length) {
      showToast(`115 暂未找到 ${code}`, false);
      return;
    }
    const v = list[0];
    if (mode === "115vod") {
      window.open(`https://115vod.com/?pickcode=${encodeURIComponent(v.pickcode)}&share_id=0`, "_blank", "noopener");
      return;
    }
    await launchExternalPlayer(mode === "iina" ? "iina" : conf.defaultPlayer, v.pickcode, code || v.name);
  }
  var Pan115 = {
    KEYS: PAN115_KEYS,
    conf: getPan115Conf,
    setConf: setPan115Conf,
    hasCachedHit: hasCachedHit115,
    getCachedVideos: getCachedVideos115,
    invalidateCode: invalidateCode115,
    lookupIndexCodes,
    findVideosByCode,
    pushLink: pushLinkTo115,
    resolveStreamInfo,
    launchExternalPlayer,
    openWebPlayer: openWebPlayer115,
    playFromCard: playFromCard115,
    formatBytes
  };

  // src/services/reviews.ts
  function isLtxText(text) {
    return /(?:^|[^A-Z0-9])(?:FHD|UHD|HD|4K)?L(?:TX|XT)(?:HD|4K|FHD)?(?:[^A-Z0-9]|$)/i.test(String(text || ""));
  }
  function extractLinksFromText(text) {
    const s = String(text || "");
    const magnets = /* @__PURE__ */ new Set();
    const ed2ks = /* @__PURE__ */ new Set();
    for (const m of s.matchAll(/magnet:\?[^\s"'<>]+/gi)) {
      magnets.add(m[0]);
    }
    for (const m of s.matchAll(/ed2k:\/\/\|file\|[^|\s"'<>]+\|\d+\|[0-9a-f]{32}\|\/?/gi)) {
      ed2ks.add(m[0].endsWith("/") ? m[0] : `${m[0]}/`);
    }
    for (const m of s.matchAll(new RegExp("(?<![0-9a-fA-F])([0-9a-fA-F]{40})(?![0-9a-fA-F])", "g"))) {
      const hash = m[1].toLowerCase();
      if (/^(.)\1+$/.test(hash)) continue;
      magnets.add(`magnet:?xt=urn:btih:${hash}`);
    }
    return { magnets: Array.from(magnets), ed2ks: Array.from(ed2ks) };
  }
  function parseReviewHtml(html) {
    const doc = new DOMParser().parseFromString(html || "", "text/html");
    const items = [];
    doc.querySelectorAll(".review-item").forEach((el) => {
      const idAttr = el.getAttribute("data-review-id") || el.id.replace(/\D+/g, "") || el.querySelector('a[href*="/reviews/"]')?.getAttribute("href")?.match(/(\d+)/)?.[1] || "";
      const titleEl = el.querySelector(".review-title");
      const author = titleEl?.querySelector("a, strong")?.textContent?.trim() || "";
      const dateMatch = (titleEl?.textContent || el.textContent || "").match(/\d{4}-\d{2}-\d{2}/);
      const date = dateMatch ? dateMatch[0] : "";
      const likesTxt = el.querySelector(".like-count, .likes, [data-count]")?.textContent?.trim() || "0";
      const likes = parseInt(likesTxt.replace(/\D+/g, ""), 10) || 0;
      const scoreEl = el.querySelector(".score-stars");
      const score = scoreEl ? String(scoreEl.querySelectorAll(".is-full, .icon-star").length || "") : "";
      const content = el.querySelector(".content")?.textContent?.trim() || "";
      const { magnets, ed2ks } = extractLinksFromText(content);
      const isLtx = isLtxText(content);
      items.push({ id: idAttr || `${date}-${author}-${content.slice(0, 16)}`, author, date, likes, score, content, magnets, ed2ks, isLtx });
    });
    let maxPage = 1;
    doc.querySelectorAll(".pagination-list a, a.pagination-link").forEach((a) => {
      const n = parseInt((a.textContent || "").trim(), 10);
      if (Number.isFinite(n) && n > maxPage) maxPage = n;
    });
    return { items, maxPage };
  }
  function sortReviews(items, mode) {
    const arr = items.slice();
    if (mode === "newest") {
      arr.sort((a, b) => {
        if (a.date !== b.date) return b.date.localeCompare(a.date);
        const idA = parseInt(a.id, 10) || 0;
        const idB = parseInt(b.id, 10) || 0;
        return idB - idA;
      });
    } else if (mode === "hottest") {
      arr.sort((a, b) => b.likes - a.likes || b.date.localeCompare(a.date));
    }
    return arr;
  }
  var cache = /* @__PURE__ */ new Map();
  var inflight = /* @__PURE__ */ new Map();
  var CACHE_TTL2 = 5 * 6e4;
  async function fetchAllWebReviews(slug, opts = {}) {
    const key = slug.trim();
    if (!key) return { items: [], partial: false, totalPages: 0 };
    if (!opts.bypassCache) {
      const hit = cache.get(key);
      if (hit && Date.now() - hit.ts < CACHE_TTL2) return hit.data;
    }
    const running = inflight.get(key);
    if (running) {
      if (opts.onProgress) running.listeners.add(opts.onProgress);
      return running.promise;
    }
    const listeners = /* @__PURE__ */ new Set();
    if (opts.onProgress) listeners.add(opts.onProgress);
    const emit = (r) => {
      for (const fn of listeners) {
        try {
          fn(r);
        } catch {
        }
      }
    };
    const maxCap = Math.max(1, Math.min(opts.maxPages ?? 6, 12));
    const promise = (async () => {
      const seen = /* @__PURE__ */ new Map();
      let partial = false;
      let totalPages = 1;
      try {
        const firstUrl = `${location.origin}/v/${encodeURIComponent(key)}/reviews/lastest?page=1`;
        const firstResp = await gmReq({ url: firstUrl, timeout: 1e4, bucket: "javdb", priority: NET_PRIORITY.NORMAL });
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
      if (totalPages > 1) {
        const pages = [];
        for (let p = 2; p <= totalPages; p++) pages.push(p);
        let cursor = 0;
        const worker = async () => {
          while (cursor < pages.length) {
            const p = pages[cursor++];
            try {
              const resp = await gmReq({
                url: `${location.origin}/v/${encodeURIComponent(key)}/reviews/lastest?page=${p}`,
                timeout: 1e4,
                bucket: "javdb",
                priority: NET_PRIORITY.LOW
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
      if (seen.size === 0 && isVipBypassEnabled()) {
        const mob = await fetchMobileApi(
          `/v1/movies/${encodeURIComponent(key)}/reviews?sort_by=recently&limit=20&page=1`
        );
        for (const r of mob?.data?.reviews || []) {
          const content = String(r.content || "");
          const { magnets, ed2ks } = extractLinksFromText(content);
          const item = {
            id: String(r.id || Math.random()),
            author: String(r.user?.username || ""),
            date: String(r.created_at || "").slice(0, 10),
            likes: Number(r.likes_count || 0),
            score: "",
            content,
            magnets,
            ed2ks,
            isLtx: isLtxText(content)
          };
          seen.set(item.id, item);
        }
        if (seen.size > 0) partial = false;
      }
      const result = { items: Array.from(seen.values()), partial, totalPages };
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

  // src/services/trailer.ts
  var TRAILER_KEYS = {
    preferSmooth: "jf_tr_prefer_smooth",
    useDmm: "jf_tr_dmm",
    useStudio: "jf_tr_studio",
    useJavspyl: "jf_tr_javspyl",
    ltxAutoIina: "jf_ltxlib_auto_iina"
  };
  var DMM_QUALITY_OPTIONS = [
    { suffix: "4ks", text: "4K60", quality: 2160, rank: 120 },
    { suffix: "4k", text: "4K", quality: 2160, rank: 110 },
    { suffix: "hhbs", text: "1080p60", quality: 1080, rank: 100 },
    { suffix: "hhb", text: "1080p", quality: 1080, rank: 90 },
    { suffix: "hmb", text: "720p", quality: 720, rank: 80 },
    { suffix: "mhb_w", text: "720p 宽", quality: 720, rank: 70 },
    { suffix: "mhb", text: "576p", quality: 576, rank: 55 },
    { suffix: "dmb_w", text: "480p 宽", quality: 480, rank: 45 },
    { suffix: "dm_w", text: "480p 宽", quality: 480, rank: 42 },
    { suffix: "dmb_s", text: "480p", quality: 480, rank: 40 },
    { suffix: "mmb", text: "432p", quality: 432, rank: 30 },
    { suffix: "sm_w", text: "360p 宽", quality: 360, rank: 25 },
    { suffix: "dm_s", text: "360p", quality: 360, rank: 20 },
    { suffix: "sm_s", text: "240p", quality: 240, rank: 10 }
  ];
  var DMM_SUFFIX_RE = /(4ks|4k|hhbs|hhb|hmb|mhb_w|mhb|dmb_w|dmb_s|dm_w|dm_s|mmb|sm_w|sm_s)\.(?:mp4|m3u8)(?:[?#].*)?$/i;
  var DMM_SUFFIX_MAP = new Map(DMM_QUALITY_OPTIONS.map((o) => [o.suffix, o]));
  function parseDmmBitrateEntry(item) {
    const raw = String(item?.src || "").trim();
    if (!raw) return null;
    let url = raw.startsWith("//") ? `https:${raw}` : raw.replace(/^http:/i, "https:");
    if (!/^https:\/\//i.test(url)) return null;
    let text = "";
    let quality = 0;
    let rank = 0;
    const sm = url.match(DMM_SUFFIX_RE);
    if (sm) {
      const spec = DMM_SUFFIX_MAP.get(sm[1].toLowerCase());
      if (spec) {
        text = spec.text;
        quality = spec.quality;
        rank = spec.rank;
      }
    }
    if (!text) {
      const br = parseInt(String(item.bitrate ?? "").replace(/[^\d]/g, ""), 10) || 0;
      if (br >= 6e3) {
        text = "4K";
        quality = 2160;
        rank = 110;
      } else if (br >= 2500) {
        text = "1080p";
        quality = 1080;
        rank = 90;
      } else if (br >= 1400) {
        text = "720p";
        quality = 720;
        rank = 80;
      } else if (br >= 800) {
        text = "480p";
        quality = 480;
        rank = 40;
      } else if (br >= 400) {
        text = "360p";
        quality = 360;
        rank = 20;
      } else if (br > 0) {
        text = "240p";
        quality = 240;
        rank = 10;
      } else {
        text = "HD";
        quality = 720;
        rank = 60;
      }
    }
    return {
      url,
      label: `DMM ${text}`,
      quality,
      rank,
      source: "dmm",
      hls: isHlsUrl(url),
      referer: "https://www.dmm.co.jp/"
    };
  }
  function sortTrailerSources(list) {
    const sorted = [...list].sort((a, b) => (b.rank ?? b.quality) - (a.rank ?? a.quality));
    const seenUrl = /* @__PURE__ */ new Set();
    const seenLabel = /* @__PURE__ */ new Set();
    return sorted.filter((s) => {
      if (!s.url || seenUrl.has(s.url)) return false;
      const labelKey = `${s.source}|${s.label}`;
      if (seenLabel.has(labelKey)) return false;
      seenUrl.add(s.url);
      seenLabel.add(labelKey);
      return true;
    });
  }
  var sourceCache = /* @__PURE__ */ new Map();
  var resolveInFlight = /* @__PURE__ */ new Map();
  var CACHE_TTL3 = 10 * 6e4;
  var DMM_TRIP_MS = 30 * 6e4;
  var dmmTrippedUntil = 0;
  var activeClose = null;
  function isHlsUrl(u) {
    return /\.m3u8(?:$|\?)/i.test(u);
  }
  function buildDmmMirrors(url) {
    const out = [url];
    if (/\/\/tencc3001\.dmm\.co\.jp\//i.test(url)) {
      out.push(url.replace("//tencc3001.dmm.co.jp/", "//cc3001.dmm.co.jp/"));
      out.push(url.replace("//tencc3001.dmm.co.jp/", "//cc3001.dmm.com/"));
    } else if (/\/\/cc3001\.dmm\.co\.jp\//i.test(url)) {
      out.push(url.replace("//cc3001.dmm.co.jp/", "//cc3001.dmm.com/"));
      out.push(url.replace("//cc3001.dmm.co.jp/", "//tencc3001.dmm.co.jp/"));
    } else if (/\/\/cc3001\.dmm\.com\//i.test(url)) {
      out.push(url.replace("//cc3001.dmm.com/", "//cc3001.dmm.co.jp/"));
    }
    return Array.from(new Set(out));
  }
  function studioDirectSources(code) {
    const norm = normalizeCode(code);
    const out = [];
    const heyzo = norm.match(/^HEYZO-(\d+)$/i);
    if (heyzo) {
      out.push({
        url: `https://www.heyzo.com/contents/3000/${heyzo[1]}/sample.mp4`,
        label: "HEYZO 官方直链",
        quality: 720,
        source: "studio",
        referer: "https://www.heyzo.com/"
      });
    }
    const unc = norm.match(/^(\d{6})([-_])(\d{2,3})$/);
    if (unc) {
      const id = `${unc[1]}${unc[2]}${unc[3]}`;
      out.push({
        url: `https://smovie.1pondo.tv/sample/movies/${id}/1080p.mp4`,
        label: "1Pondo 1080p",
        quality: 1080,
        source: "studio",
        referer: "https://www.1pondo.tv/"
      });
      out.push({
        url: `https://smovie.caribbeancom.com/sample/movies/${id}/720p.mp4`,
        label: "Carib 720p",
        quality: 720,
        source: "studio",
        referer: "https://www.caribbeancom.com/"
      });
    }
    return out;
  }
  function buildDmmCandidates(code) {
    const m = normalizeCode(code).match(/^([A-Z0-9]{2,10})-(\d{2,6})$/i);
    if (!m || /^FC2$/i.test(m[1])) return [];
    const raw = m[1].toUpperCase();
    const maker = raw.toLowerCase();
    const num = m[2];
    const pad5 = num.padStart(5, "0");
    const map = {
      START: "1start",
      STARS: "1stars",
      SDDE: "1sdde",
      SDJS: "1sdjs",
      SDAB: "1sdab",
      SDNM: "1sdnm",
      SDAM: "1sdam",
      SDMM: "1sdmm",
      SDMU: "1sdmu",
      SDTH: "1sdth",
      FSDSS: "1fsdss",
      NHDTB: "1nhdtb",
      RCTD: "1rctd",
      SVDVD: "1svdvd",
      SW: "1sw",
      DANDY: "1dandy"
    };
    const out = /* @__PURE__ */ new Set();
    if (map[raw]) {
      out.add(map[raw] + num.padStart(3, "0"));
      out.add(map[raw] + pad5);
    }
    out.add(maker + pad5);
    out.add(`1${maker}${num.padStart(3, "0")}`);
    out.add(`1${maker}${pad5}`);
    out.add(maker + num);
    out.add(maker + num.padStart(6, "0"));
    return Array.from(out).slice(0, 6);
  }
  async function fetchDmmPlayerSources(cid) {
    try {
      const htmlUrl = `https://www.dmm.co.jp/service/digitalapi/-/html5_player/=/cid=${encodeURIComponent(cid)}/mtype=AhRVShI_/service=digital/floor=videoa/mode=/`;
      const resp = await gmReq({
        url: htmlUrl,
        timeout: 8e3,
        bucket: "dmm",
        priority: NET_PRIORITY.HIGH,
        headers: {
          Referer: "https://www.dmm.co.jp/",
          "accept-language": "ja-JP,ja;q=0.9",
          Cookie: "age_check_done=1"
        }
      });
      if (resp.status === 403 || resp.status === 429) {
        dmmTrippedUntil = Date.now() + DMM_TRIP_MS;
        return [];
      }
      const txt = resp.responseText || "";
      if (txt.includes("このサービスはお住まいの地域からは")) {
        dmmTrippedUntil = Date.now() + DMM_TRIP_MS;
        return [];
      }
      const match = txt.match(/const\s+args\s*=\s*(\{[\s\S]*?\});/);
      if (!match) return [];
      const args = JSON.parse(match[1]);
      const out = [];
      if (Array.isArray(args.bitrates) && args.bitrates.length) {
        for (const b of args.bitrates) {
          const parsed = parseDmmBitrateEntry(b);
          if (parsed) out.push(parsed);
        }
      } else if (args.src) {
        const parsed = parseDmmBitrateEntry({ src: args.src });
        if (parsed) out.push(parsed);
      }
      return out;
    } catch {
      return [];
    }
  }
  async function resolveDmmSources(code) {
    if (Date.now() < dmmTrippedUntil) return [];
    const cids = buildDmmCandidates(code);
    const found = [];
    for (let i = 0; i < cids.length; i += 3) {
      if (Date.now() < dmmTrippedUntil) break;
      const batch = cids.slice(i, i + 3);
      const batchRes = await Promise.all(batch.map((cid) => fetchDmmPlayerSources(cid)));
      for (const arr of batchRes) found.push(...arr);
      if (found.length) break;
    }
    return sortTrailerSources(found);
  }
  function currentDetailPageCode() {
    const blocks = document.querySelectorAll(".movie-panel-info .panel-block, .video-meta-panel .panel-block");
    for (const b of Array.from(blocks)) {
      const lbl = b.querySelector("strong")?.textContent?.trim() || "";
      if (/番號|番号|ID/i.test(lbl)) {
        const val = b.querySelector(".value")?.textContent?.replace(/\s+/g, " ").trim() || "";
        if (val) return normalizeCode(val);
      }
    }
    const h2 = document.querySelector(".video-detail h2.title")?.textContent || "";
    const m = h2.match(/\b([A-Z0-9]{2,10}-\d{2,6})\b/i);
    return m ? normalizeCode(m[1]) : "";
  }
  async function resolveJavdbOfficialPreview(code) {
    if (isLtxLibHost()) return [];
    const slugMatch = location.pathname.match(/^\/v\/([^/?#]+)/);
    if (!slugMatch) return [];
    const pageCode = currentDetailPageCode();
    if (pageCode && normalizeCode(code) && pageCode !== normalizeCode(code)) return [];
    const slug = slugMatch[1];
    const out = [];
    document.querySelectorAll("#preview-video source, .preview-video-container video source").forEach((el) => {
      const src = el.getAttribute("src") || "";
      if (src) {
        const abs = src.startsWith("//") ? `https:${src}` : src;
        out.push({ url: abs, label: "官方预览", quality: 720, rank: 75, source: "official", hls: isHlsUrl(abs) });
      }
    });
    try {
      const resp = await gmReq({
        url: `${location.origin}/v/${slug}/preview_url`,
        timeout: 7e3,
        bucket: "javdb",
        priority: NET_PRIORITY.HIGH,
        headers: { Accept: "application/json" }
      });
      if (resp.status >= 200 && resp.status < 300) {
        const j = JSON.parse(resp.responseText || "{}");
        const u = j.url || j.preview_url || "";
        if (/^https?:\/\//i.test(u)) {
          out.push({ url: u, label: "官方动态 HLS", quality: 720, rank: 76, source: "official", hls: isHlsUrl(u), referer: `${location.origin}/` });
        }
      }
    } catch {
    }
    return out;
  }
  async function resolveJavspyl(code) {
    try {
      const resp = await gmReq({
        url: `https://api.javspyl.eu.org/search?code=${encodeURIComponent(normalizeCode(code))}`,
        timeout: 7e3,
        bucket: "ext_probe",
        priority: NET_PRIORITY.LOW
      });
      if (resp.status < 200 || resp.status >= 300) return [];
      const data = JSON.parse(resp.responseText || "{}");
      const u = data.url || data.video || data.trailer || "";
      if (/^https?:\/\//i.test(u)) {
        return [{ url: u, label: "javspyl 兜底", quality: 720, source: "javspyl", hls: isHlsUrl(u) }];
      }
    } catch {
    }
    return [];
  }
  async function resolveTrailerSources(code) {
    const norm = normalizeCode(code);
    if (!norm) return [];
    const cached = sourceCache.get(norm);
    if (cached && Date.now() - cached.ts < CACHE_TTL3) return cached.sources;
    const inflight2 = resolveInFlight.get(norm);
    if (inflight2) return inflight2;
    const useDmm = gmGet(TRAILER_KEYS.useDmm, true) !== false;
    const useStudio = gmGet(TRAILER_KEYS.useStudio, true) !== false;
    const useJavspyl = gmGet(TRAILER_KEYS.useJavspyl, true) !== false;
    const p = (async () => {
      const results = [];
      const [official, dmm] = await Promise.all([
        resolveJavdbOfficialPreview(norm),
        useDmm ? resolveDmmSources(norm) : Promise.resolve([])
      ]);
      results.push(...dmm, ...official);
      if (useStudio) results.push(...studioDirectSources(norm));
      if (!results.length && useJavspyl) {
        results.push(...await resolveJavspyl(norm));
      }
      const dedup = sortTrailerSources(results);
      memCacheSetCapped(sourceCache, norm, { ts: Date.now(), sources: dedup }, 200);
      return dedup;
    })().finally(() => resolveInFlight.delete(norm));
    resolveInFlight.set(norm, p);
    return p;
  }
  function createGmHlsLoader() {
    return class GMHlsLoader {
      aborted = false;
      handle = null;
      stats = { trequest: 0, tfirst: 0, tload: 0, loaded: 0, total: 0, retry: 0, bwEstimate: 0, aborted: false, loading: { start: 0, first: 0, end: 0 }, parsing: { start: 0, end: 0 }, buffering: { start: 0, first: 0, end: 0 } };
      context = null;
      destroy() {
        this.abort();
      }
      abort() {
        this.aborted = true;
        this.stats.aborted = true;
        this.handle?.abort();
      }
      load(context, _config, callbacks) {
        this.context = context;
        const headers = { ...context.headers || {} };
        const ref = CompanionClient.guessReferer(context.url);
        if (ref && !headers.Referer) headers.Referer = ref;
        this.stats.loading.start = performance.now();
        this.handle = gmXhrRaw({
          method: "GET",
          url: context.url,
          headers,
          responseType: context.responseType === "arraybuffer" ? "arraybuffer" : "text",
          timeout: 15e3,
          onload: (resp) => {
            if (this.aborted) return;
            this.stats.loading.first = performance.now();
            this.stats.loading.end = performance.now();
            if (resp.status >= 200 && resp.status < 300) {
              const data = context.responseType === "arraybuffer" ? resp.response : resp.responseText;
              callbacks.onSuccess({ url: resp.finalUrl || context.url, data }, this.stats, context);
            } else {
              callbacks.onError({ code: resp.status, text: `HTTP ${resp.status}` }, context);
            }
          },
          onerror: () => {
            if (!this.aborted) callbacks.onError({ code: 0, text: "network_error" }, context);
          },
          ontimeout: () => {
            if (!this.aborted) callbacks.onTimeout(this.stats, context);
          }
        });
      }
    };
  }
  function pickPreferredSource(sources, preferSmooth) {
    const smooth = typeof preferSmooth === "boolean" ? preferSmooth : gmGet(TRAILER_KEYS.preferSmooth, false) === true;
    const sorted = [...sources].sort((a, b) => (b.rank ?? b.quality) - (a.rank ?? a.quality));
    if (smooth) {
      const le720 = sorted.filter((s) => s.quality <= 720 && !s.hls);
      if (le720.length) return le720[0];
      const anyLe720 = sorted.filter((s) => s.quality <= 720);
      if (anyLe720.length) return anyLe720[0];
    }
    const mp4 = sorted.find((s) => !s.hls);
    return mp4 || sorted[0];
  }
  async function openTrailerPlayer(code) {
    if (activeClose) activeClose();
    document.querySelectorAll(".jf-trailer-mask").forEach((n) => n.remove());
    const norm = normalizeCode(code);
    const isCspSite = isLtxLibHost();
    const cConf = CompanionClient.conf();
    let reservedPopup = null;
    if (isCspSite && cConf.enabled && !cConf.defaultIina && !gmGet(TRAILER_KEYS.ltxAutoIina, false)) {
    }
    const mask = document.createElement("div");
    mask.className = "jf-mask jf-trailer-mask";
    mask.innerHTML = `
    <div class="jf-dialog is-wide" role="dialog" aria-modal="true" aria-label="预告片播放">
      <div class="jf-dialog-head">
        <div class="jf-dialog-title">
          ${ICONS.play}
          <span>${escapeHtml(norm || code)} · 预告片</span>
          <span class="jf-pill is-outline" id="jfTrStat">解析中…</span>
        </div>
        <div class="jf-row">
          <button type="button" class="jf-pill is-115" id="jfTrIina" disabled>▶ IINA</button>
          <button type="button" class="jf-pill is-ghost" id="jfTrClose">${ICONS.close}</button>
        </div>
      </div>
      <div class="jf-dialog-body">
        <div class="jf-video-stage" id="jfTrStage">
          <div class="jf-video-msg" id="jfTrMsg">正在并发解析多源预告片…</div>
        </div>
        <div class="jf-src-list" id="jfTrSources"></div>
      </div>
      <div class="jf-dialog-foot" style="justify-content:space-between">
        <div class="jf-row">
          <label class="jf-switch"><input type="checkbox" id="jfTrDefIina" ${cConf.defaultIina ? "checked" : ""}>默认直调 IINA</label>
          <label class="jf-switch"><input type="checkbox" id="jfTrOnTop" ${cConf.playerOnTop ? "checked" : ""}>IINA 置顶浮窗</label>
          <label class="jf-switch"><input type="checkbox" id="jfTrSmooth" ${gmGet(TRAILER_KEYS.preferSmooth, false) ? "checked" : ""}>流畅优先 ≤720p</label>
        </div>
        <span style="font-size:11.5px;color:var(--jf-fg-3)" id="jfTrVia"></span>
      </div>
    </div>`;
    document.body.appendChild(mask);
    let hlsInst = null;
    let closed = false;
    const close = () => {
      if (closed) return;
      closed = true;
      try {
        hlsInst?.destroy();
      } catch {
      }
      mask.remove();
      if (activeClose === close) activeClose = null;
    };
    activeClose = close;
    mask.querySelector("#jfTrClose")?.addEventListener("click", close);
    mask.addEventListener("click", (e) => {
      if (e.target === mask) close();
    });
    mask.querySelector("#jfTrDefIina")?.addEventListener("change", (e) => {
      CompanionClient.setConf(CompanionClient.KEYS.defaultIina, e.target.checked);
    });
    mask.querySelector("#jfTrOnTop")?.addEventListener("change", (e) => {
      CompanionClient.setConf(CompanionClient.KEYS.playerOnTop, e.target.checked);
    });
    let switchSourceBySmooth = null;
    mask.querySelector("#jfTrSmooth")?.addEventListener("change", (e) => {
      const checked = e.target.checked;
      gmSet(TRAILER_KEYS.preferSmooth, checked);
      switchSourceBySmooth?.(checked);
    });
    const statEl = mask.querySelector("#jfTrStat");
    const viaEl = mask.querySelector("#jfTrVia");
    const stageEl = mask.querySelector("#jfTrStage");
    const srcListEl = mask.querySelector("#jfTrSources");
    const iinaBtn = mask.querySelector("#jfTrIina");
    const sources = await resolveTrailerSources(norm);
    if (closed) return;
    if (!sources.length) {
      statEl.textContent = "无片源";
      stageEl.innerHTML = `<div class="jf-video-msg">未找到 ${escapeHtml(norm)} 的可用预告片。<br>提示：DMM 预告片 CDN 需日本出口网络。</div>`;
      return;
    }
    let current = pickPreferredSource(sources);
    const registerCompanionStream = async (src) => {
      if (src.hls || !CompanionClient.isActive() || !CompanionClient.conf().videoProxy) return {};
      const fallbacks = Array.from(
        /* @__PURE__ */ new Set([
          ...buildDmmMirrors(src.url).slice(1),
          ...sources.filter((s) => s.url !== src.url && !s.hls).map((s) => s.url)
        ])
      ).slice(0, 6);
      const r = await CompanionClient.registerMedia({
        url: src.url,
        fallbackUrls: fallbacks,
        referer: src.referer ?? CompanionClient.guessReferer(src.url),
        code: norm
      });
      if (r.ok && r.streamUrl) {
        return {
          streamUrl: String(r.streamUrl),
          playerUrl: String(r.playerUrl || "")
        };
      }
      return {};
    };
    const launchIina = async (src) => {
      const reg = await registerCompanionStream(src);
      const targetUrl = reg.streamUrl || src.url;
      const or = await CompanionClient.openPlayer({
        url: targetUrl,
        title: `${norm} · ${src.label}`,
        referer: src.referer ?? CompanionClient.guessReferer(src.url),
        onTop: CompanionClient.conf().playerOnTop
      });
      if (or.ok) {
        showToast(`已唤起 IINA 播放 ${norm}`, true);
      } else {
        const a = document.createElement("a");
        a.href = `iina://open?url=${encodeURIComponent(targetUrl)}&mpv_ontop=${CompanionClient.conf().playerOnTop ? "yes" : "no"}`;
        a.style.display = "none";
        document.body.appendChild(a);
        a.click();
        setTimeout(() => a.remove(), 500);
      }
    };
    const playSource = async (src) => {
      current = src;
      statEl.textContent = src.label;
      iinaBtn.disabled = false;
      iinaBtn.onclick = () => launchIina(src);
      if (CompanionClient.conf().defaultIina) {
        stageEl.innerHTML = `<div class="jf-video-msg">已开启「默认直调 IINA」，正在唤起外部播放器…</div>`;
        await launchIina(src);
        return;
      }
      if (isCspSite) {
        stageEl.innerHTML = `
        <div class="jf-video-msg">
          <div style="margin-bottom:10px">ltxlib 受 CSP 策略限制禁播页内视频，请选择外部方式秒播：</div>
          <div class="jf-row" style="justify-content:center">
            <button type="button" class="jf-pill is-115" id="jfTrWinBtn">🗗 伴侣影院小窗秒拖</button>
            <button type="button" class="jf-pill is-primary" id="jfTrExtIina">▶ IINA 硬解播放</button>
            <a class="jf-pill is-outline" href="${escapeHtml(safeHref(src.url, "#"))}" target="_blank" rel="noopener">↗ 新标签直开</a>
          </div>
        </div>`;
        stageEl.querySelector("#jfTrExtIina")?.addEventListener("click", () => launchIina(src));
        stageEl.querySelector("#jfTrWinBtn")?.addEventListener("click", async () => {
          const win = reservedPopup && !reservedPopup.closed ? reservedPopup : window.open("about:blank", "jf_companion_player", "width=960,height=600");
          reservedPopup = win;
          const reg2 = await registerCompanionStream(src);
          const url = reg2.playerUrl || src.url;
          if (win && !win.closed) win.location.href = url;
        });
        return;
      }
      const reg = await registerCompanionStream(src);
      if (closed || current.url !== src.url) return;
      const playUrl = reg.streamUrl || src.url;
      viaEl.textContent = reg.streamUrl ? "伴侣 512KB 秒拖缓存" : "直连 CDN";
      stageEl.innerHTML = '<video id="jfTrVid" controls autoplay playsinline preload="auto"></video>';
      const vEl = stageEl.querySelector("#jfTrVid");
      if (src.hls && !vEl.canPlayType("application/vnd.apple.mpegurl") && typeof Hls !== "undefined" && Hls.isSupported?.()) {
        hlsInst?.destroy();
        const inst = new Hls({
          loader: createGmHlsLoader(),
          maxBufferLength: 20
        });
        inst.loadSource(src.url);
        inst.attachMedia(vEl);
        hlsInst = inst;
      } else {
        vEl.src = playUrl;
        vEl.addEventListener(
          "error",
          () => {
            if (playUrl !== src.url) {
              viaEl.textContent = "本地流异常，已回退直连";
              vEl.src = src.url;
              vEl.play().catch(() => {
              });
            }
          },
          { once: true }
        );
      }
      vEl.play().catch(() => {
        vEl.muted = true;
        vEl.play().catch(() => {
        });
      });
    };
    const syncSourceButtons = (activeUrl) => {
      srcListEl.querySelectorAll(".jf-pill").forEach((p) => {
        const isAct = p.dataset.srcUrl === activeUrl;
        p.classList.toggle("is-primary", isAct);
        p.classList.toggle("is-outline", !isAct);
      });
    };
    srcListEl.innerHTML = "";
    for (const s of sources) {
      const btn = document.createElement("button");
      btn.type = "button";
      btn.dataset.srcUrl = s.url;
      btn.className = `jf-pill ${s.url === current.url ? "is-primary" : "is-outline"}`;
      btn.textContent = s.label;
      btn.onclick = () => {
        syncSourceButtons(s.url);
        playSource(s);
      };
      srcListEl.appendChild(btn);
    }
    switchSourceBySmooth = (checked) => {
      const next = pickPreferredSource(sources, checked);
      if (next && next.url !== current.url) {
        syncSourceButtons(next.url);
        playSource(next);
      }
    };
    await playSource(current);
  }

  // src/services/ltx-index.ts
  var LTX_TAG_PATH = "/tags?c7=390";
  var LTX_INDEX_TTL = 7 * 24 * 60 * 60 * 1e3;
  var LTX_DISCOVERED_MAX = 2e3;
  var indexCache = null;
  var discoveredCache = null;
  function normLtxCode(v) {
    return normalizeCode(String(v || "")) || String(v || "").replace(/\s+/g, "").toUpperCase();
  }
  function isLtxEnabled() {
    return getBoolPref(STORE_KEYS.ltxEnabled, true);
  }
  function isLtxFilterOn() {
    return getBoolPref(STORE_KEYS.ltxFilterOn, false);
  }
  function setLtxFilterOn(on) {
    setBoolPref(STORE_KEYS.ltxFilterOn, on);
  }
  function readLtxDiscovered() {
    if (discoveredCache) return discoveredCache;
    const raw = gmGetJson(STORE_KEYS.ltxDiscovered, null);
    discoveredCache = raw && typeof raw === "object" && raw.items && typeof raw.items === "object" ? { items: raw.items } : { items: {} };
    return discoveredCache;
  }
  function recordLtxDiscovered(slug, code, count) {
    const n = Math.max(0, Math.floor(Number(count) || 0));
    const s = String(slug || "").trim();
    const c = normLtxCode(code);
    if (n <= 0 || !s && !c) return false;
    const db = readLtxDiscovered();
    const key = s || c;
    const prev = db.items[key];
    const now = Date.now();
    if (prev && prev.count === n && now - (prev.ts || 0) < 10 * 60 * 1e3) return false;
    db.items[key] = { code: c, slug: s, count: n, ts: now };
    const keys = Object.keys(db.items);
    if (keys.length > LTX_DISCOVERED_MAX) {
      keys.sort((a, b) => (db.items[a].ts || 0) - (db.items[b].ts || 0));
      for (const drop of keys.slice(0, keys.length - LTX_DISCOVERED_MAX)) {
        delete db.items[drop];
      }
    }
    gmSetJson(STORE_KEYS.ltxDiscovered, db);
    return true;
  }
  function batchRecordLtxDiscovered(records) {
    if (!records.length) return;
    const db = readLtxDiscovered();
    const now = Date.now();
    let changed = false;
    for (const rec of records) {
      const s = String(rec.slug || "").trim();
      const c = normLtxCode(rec.code);
      const n = Math.max(1, Math.floor(Number(rec.count || 1)));
      if (!s && !c) continue;
      const key = s || c;
      const prev = db.items[key];
      if (!prev || prev.code !== c || prev.slug !== s || prev.count < n) {
        db.items[key] = { code: c || prev?.code || "", slug: s || prev?.slug || "", count: Math.max(n, prev?.count || 0), ts: now };
        changed = true;
      }
    }
    if (!changed) return;
    const keys = Object.keys(db.items);
    if (keys.length > LTX_DISCOVERED_MAX) {
      keys.sort((a, b) => (db.items[a].ts || 0) - (db.items[b].ts || 0));
      for (const drop of keys.slice(0, keys.length - LTX_DISCOVERED_MAX)) delete db.items[drop];
    }
    gmSetJson(STORE_KEYS.ltxDiscovered, db);
  }
  function readLtxIndex() {
    if (indexCache) return indexCache;
    const raw = gmGetJson(STORE_KEYS.ltxIndex, null);
    if (!raw || !Array.isArray(raw.ids)) return null;
    indexCache = {
      ts: Number(raw.ts || 0),
      ids: new Set(raw.ids),
      codes: new Set((raw.codes || []).map(normLtxCode))
    };
    return indexCache;
  }
  function matchLtxItem(slug, code) {
    const idx = readLtxIndex();
    const s = String(slug || "").trim();
    const c = normLtxCode(code);
    const official = Boolean(idx && (s && idx.ids.has(s) || c && idx.codes.has(c)));
    const db = readLtxDiscovered().items;
    let disc = s && db[s] || c && db[c] || null;
    if (!disc && c) {
      for (const k of Object.keys(db)) {
        if (db[k].count > 0 && normLtxCode(db[k].code) === c) {
          disc = db[k];
          break;
        }
      }
    }
    const discoveredCount = disc?.count || 0;
    return { hit: official || discoveredCount > 0, official, discoveredCount };
  }
  async function syncLtxIndex(maxPages = 20, onProgress) {
    const ids = /* @__PURE__ */ new Set();
    const codes = /* @__PURE__ */ new Set();
    const origin = location.origin;
    for (let page = 1; page <= maxPages; page++) {
      const url = `${origin}${LTX_TAG_PATH}&page=${page}`;
      const resp = await gmReq({
        url,
        timeout: 15e3,
        bucket: "javdb",
        priority: NET_PRIORITY.LOW,
        bypassCache: page === 1
      });
      if (resp.status < 200 || resp.status >= 300) break;
      const doc = new DOMParser().parseFromString(resp.responseText || "", "text/html");
      const items = doc.querySelectorAll(".movie-list .item");
      if (!items.length) break;
      items.forEach((it) => {
        const a = it.querySelector('a.box[href*="/v/"], a[href*="/v/"]');
        const href = a?.getAttribute("href") || "";
        const sm = href.match(/\/v\/([^/?#]+)/);
        if (sm) ids.add(decodeURIComponent(sm[1]));
        const codeEl = it.querySelector(".video-title strong, .video-number");
        const code = normLtxCode(codeEl?.textContent || "");
        if (code) codes.add(code);
      });
      onProgress?.(page, ids.size);
      const hasNext = Boolean(doc.querySelector("a.pagination-next[href]:not(.is-disabled)"));
      if (!hasNext) break;
    }
    if (ids.size > 0 || codes.size > 0) {
      const payload = { ts: Date.now(), ids: Array.from(ids), codes: Array.from(codes) };
      gmSetJson(STORE_KEYS.ltxIndex, payload);
      indexCache = { ts: payload.ts, ids, codes };
    }
    return ids.size;
  }

  // src/javdb/magnet-ltx.ts
  function extractHashKey(link) {
    const s = String(link || "").trim();
    const btih = s.match(/xt=urn:btih:([A-Za-z0-9]{32,40})/i);
    if (btih) return `btih:${btih[1].toLowerCase()}`;
    const ed2k = s.match(/^ed2k:\/\/\|file\|[^|]*\|\d+\|([0-9a-f]{32})\|/i);
    if (ed2k) return `ed2k:${ed2k[1].toLowerCase()}`;
    return s.toLowerCase();
  }
  function cleanMagnetLink(link) {
    const s = String(link || "").trim();
    const btih = s.match(/xt=urn:btih:([A-Za-z0-9]{32,40})/i);
    if (btih) return `magnet:?xt=urn:btih:${btih[1].toLowerCase()}`;
    return s;
  }
  function collectNativeMagnets(root = document) {
    const out = [];
    const seen = /* @__PURE__ */ new Set();
    const rows = root.querySelectorAll("#magnets-content .item, .magnet-name");
    rows.forEach((row) => {
      const linkEl = row.querySelector('a[href^="magnet:"], a[href^="ed2k://"]');
      const link = linkEl?.getAttribute("href") || "";
      if (!link) return;
      const hashKey = extractHashKey(link);
      if (seen.has(hashKey)) return;
      seen.add(hashKey);
      const name = row.querySelector(".name")?.textContent?.trim() || linkEl?.textContent?.trim() || "";
      const meta = row.querySelector(".meta")?.textContent?.trim() || "";
      const sizeMatch = meta.match(/[\d.]+\s*(?:TB|GB|MB|KB|B)/i);
      const sizeText = sizeMatch ? sizeMatch[0] : "";
      const dateMatch = row.textContent?.match(/\d{4}-\d{2}-\d{2}/);
      const isLtx = isLtxText(`${name} ${row.textContent || ""}`);
      out.push({
        link,
        hashKey,
        name: name || hashKey.slice(0, 16),
        sizeText,
        sizeBytes: parseBytesLabel(sizeText),
        date: dateMatch ? dateMatch[0] : "",
        source: "magnet",
        isLtx
      });
    });
    return out;
  }
  function mergeLtxEntries(nativeMagnets, reviews) {
    const map = /* @__PURE__ */ new Map();
    const push = (e) => {
      if (!e.hashKey) return;
      if (!map.has(e.hashKey)) map.set(e.hashKey, e);
    };
    for (const m of nativeMagnets) {
      if (m.isLtx) push(m);
    }
    for (const r of reviews) {
      const links = extractLinksFromText(r.content);
      const allLinks = [...links.magnets, ...links.ed2ks];
      for (const l of allLinks) {
        if (!r.isLtx && !isLtxText(l)) continue;
        let label = "";
        const ed2kName = l.match(/^ed2k:\/\/\|file\|([^|]+)\|/i);
        if (ed2kName) {
          try {
            label = decodeURIComponent(ed2kName[1]);
          } catch {
            label = ed2kName[1];
          }
        }
        push({
          link: l,
          hashKey: extractHashKey(l),
          name: label || `${r.author || "短评"} 分享`,
          sizeText: "",
          sizeBytes: 0,
          date: r.date,
          source: "review",
          isLtx: true
        });
      }
    }
    return Array.from(map.values()).sort((a, b) => b.sizeBytes - a.sizeBytes || b.date.localeCompare(a.date));
  }
  function enhanceNativeMagnetRows(code, meta) {
    const rows = document.querySelectorAll("#magnets-content .item");
    rows.forEach((row) => {
      if (row.querySelector(".jf-mag-tools")) return;
      const linkEl = row.querySelector('a[href^="magnet:"], a[href^="ed2k://"]');
      const rawLink = linkEl?.getAttribute("href") || "";
      if (!rawLink) return;
      if (isLtxText(row.textContent || "")) row.classList.add("jf-is-ltx");
      const tools = document.createElement("span");
      tools.className = "jf-mag-tools";
      const copyBtn = document.createElement("button");
      copyBtn.type = "button";
      copyBtn.className = "jf-pill is-outline";
      copyBtn.innerHTML = `${ICONS.copy}<span>复制</span>`;
      copyBtn.onclick = (e) => {
        e.preventDefault();
        e.stopPropagation();
        copyText(cleanMagnetLink(rawLink));
        showToast("已复制精简链接", true);
      };
      const pushBtn = document.createElement("button");
      pushBtn.type = "button";
      pushBtn.className = "jf-pill is-115";
      pushBtn.innerHTML = '<span class="jf-dot"></span><span>推 115</span>';
      pushBtn.onclick = async (e) => {
        e.preventDefault();
        e.stopPropagation();
        pushBtn.disabled = true;
        const r = await Pan115.pushLink(rawLink, { code, ...meta });
        pushBtn.disabled = false;
        if (r.ok) pushBtn.innerHTML = '<span class="jf-dot"></span><span>已推送</span>';
      };
      tools.append(copyBtn, pushBtn);
      const target = row.querySelector(".buttons, .magnet-name") || row;
      target.appendChild(tools);
    });
  }
  function buildLtxHubCard(code, slug, meta, onOpenReviewsTab) {
    const card = document.createElement("div");
    card.className = "jf-section-card";
    card.id = "jf-ltx-hub";
    card.innerHTML = `
    <div class="jf-ltx-hub-head">
      <div class="jf-row">
        <span class="jf-pill is-ltx"><span class="jf-dot"></span>LTX 双源汇总</span>
        <span style="font-size:12px;color:var(--jf-fg-2)" id="jfLtxSummary">扫描磁力表与短评…</span>
      </div>
      <div class="jf-row">
        <button type="button" class="jf-pill is-outline" id="jfLtxToReviews">看短评</button>
        <button type="button" class="jf-pill is-outline" id="jfLtxCopyAll" disabled>复制全部</button>
        <button type="button" class="jf-pill is-115" id="jfLtxPushAll" disabled>全部推 115</button>
      </div>
    </div>
    <div class="jf-ltx-hub-list" id="jfLtxList"></div>
    <div class="jf-ltx-warn" id="jfLtxWarn" hidden></div>`;
    card.querySelector("#jfLtxToReviews")?.addEventListener("click", onOpenReviewsTab);
    let currentEntries = [];
    const render = (entries, partial) => {
      currentEntries = entries;
      const summaryEl = card.querySelector("#jfLtxSummary");
      const listEl = card.querySelector("#jfLtxList");
      const warnEl = card.querySelector("#jfLtxWarn");
      const copyAllBtn = card.querySelector("#jfLtxCopyAll");
      const pushAllBtn = card.querySelector("#jfLtxPushAll");
      if (entries.length) {
        summaryEl.textContent = `磁力表 + 短评去重 · ${entries.length} 条可用`;
        copyAllBtn.disabled = false;
        pushAllBtn.disabled = false;
        recordLtxDiscovered(slug, code, entries.length);
        listEl.innerHTML = "";
        for (const it of entries) {
          const row = document.createElement("div");
          row.className = "jf-ltx-row";
          const srcTag = it.source === "review" ? "短评" : "磁力表";
          const protocol = /^ed2k:/i.test(it.link) ? "ed2k" : "magnet";
          row.innerHTML = `
          <div style="min-width:0;flex:1">
            <span class="jf-ltx-row-name">${escapeHtml(it.name)}</span>
            <span class="jf-ltx-row-meta">${escapeHtml(protocol)}${it.sizeText ? ` · ${escapeHtml(it.sizeText)}` : ""} · ${srcTag}${it.date ? ` · ${escapeHtml(it.date)}` : ""}</span>
          </div>
          <div class="jf-row">
            <button type="button" class="jf-pill is-outline" data-act="copy">复制</button>
            <button type="button" class="jf-pill is-115" data-act="push"><span class="jf-dot"></span>推 115</button>
          </div>`;
          row.querySelector('[data-act="copy"]')?.addEventListener("click", () => {
            copyText(cleanMagnetLink(it.link));
            showToast("已复制链接", true);
          });
          row.querySelector('[data-act="push"]')?.addEventListener("click", async (ev) => {
            const btn = ev.currentTarget;
            btn.disabled = true;
            const r = await Pan115.pushLink(it.link, { code, ...meta });
            btn.disabled = false;
            if (r.ok) btn.innerHTML = '<span class="jf-dot"></span>已推送';
          });
          listEl.appendChild(row);
        }
      } else {
        summaryEl.textContent = partial ? "暂未扫到 LTX（部分短评未拉全）" : "暂未发现 LTX 资源";
        copyAllBtn.disabled = true;
        pushAllBtn.disabled = true;
        listEl.innerHTML = "";
      }
      if (partial) {
        warnEl.hidden = false;
        warnEl.textContent = "部分短评页请求失败或被限流，当前结果可能不完整。";
      } else {
        warnEl.hidden = true;
        warnEl.textContent = "";
      }
    };
    card.querySelector("#jfLtxCopyAll")?.addEventListener("click", () => {
      if (!currentEntries.length) return;
      copyText(currentEntries.map((e) => cleanMagnetLink(e.link)).join("\n"));
      showToast(`已复制 ${currentEntries.length} 条 LTX 链接`, true);
    });
    card.querySelector("#jfLtxPushAll")?.addEventListener("click", async (ev) => {
      const btn = ev.currentTarget;
      if (!currentEntries.length) return;
      btn.disabled = true;
      let ok = 0;
      for (const it of currentEntries) {
        const r = await Pan115.pushLink(it.link, { code, ...meta });
        if (r.ok) ok++;
      }
      btn.disabled = false;
      showToast(`已批量提交 ${ok}/${currentEntries.length} 条到 115`, ok > 0);
    });
    const nativeMags = collectNativeMagnets();
    render(mergeLtxEntries(nativeMags, []), false);
    if (slug && !document.hidden) {
      fetchAllWebReviews(slug, {
        maxPages: 4,
        onProgress: (res) => {
          if (card.isConnected) render(mergeLtxEntries(collectNativeMagnets(), res.items), res.partial);
        }
      }).then((res) => {
        if (card.isConnected) render(mergeLtxEntries(collectNativeMagnets(), res.items), res.partial);
      }).catch(() => {
      });
    }
    return card;
  }

  // src/javdb/title-translate.ts
  function isBlockJavdbTranslateEnabled() {
    return getBoolPref(STORE_KEYS.translateOrig, true);
  }
  function isGoogleTranslateEnabled() {
    return getBoolPref(STORE_KEYS.translateGoogle, true);
  }
  function extractOriginalTitle(doc = document) {
    const originEl = doc.querySelector(".title .origin-title, .video-detail .origin-title");
    if (originEl?.textContent?.trim()) return originEl.textContent.trim();
    const titleEl = doc.querySelector(".video-detail h2.title strong.current-title, h2.title .current-title");
    return titleEl?.textContent?.trim() || "";
  }
  function applyBlockJavdbTranslate(doc = document) {
    if (!isBlockJavdbTranslateEnabled()) return;
    try {
      const titleEl = doc.querySelector(".video-detail h2.title");
      const originEl = titleEl?.querySelector(".origin-title");
      const curEl = titleEl?.querySelector(".current-title");
      if (originEl?.textContent?.trim() && curEl) {
        const orig = originEl.textContent.trim();
        if (curEl.textContent?.trim() !== orig) {
          curEl.textContent = orig;
        }
        originEl.style.display = "none";
      }
    } catch {
    }
  }
  async function translateToZhCN(text) {
    const q = String(text || "").trim();
    if (!q || !isGoogleTranslateEnabled()) return "";
    try {
      const url = `https://translate.googleapis.com/translate_a/single?client=gtx&sl=auto&tl=zh-CN&dt=t&q=${encodeURIComponent(q)}`;
      const resp = await gmReq({
        url,
        timeout: 8e3,
        bucket: "ext_probe",
        priority: NET_PRIORITY.LOW
      });
      if (resp.status < 200 || resp.status >= 300) return "";
      const data = JSON.parse(resp.responseText || "[]");
      if (!Array.isArray(data?.[0])) return "";
      return data[0].map((seg) => seg?.[0] || "").join("").trim();
    } catch {
      return "";
    }
  }

  // src/javdb/detail-view.ts
  function parseAwards(root = document) {
    const out = [];
    const seen = /* @__PURE__ */ new Set();
    const nodes = root.querySelectorAll(
      '.ranking-tags a, a.tags.has-addons, .panel-block a[href*="/rankings/"]'
    );
    nodes.forEach((a) => {
      const href = a.getAttribute("href") || "";
      const dark = a.querySelector(".tag.is-dark")?.textContent?.trim() || "";
      const warn = a.querySelector(".tag.is-warning")?.textContent?.trim() || "";
      let rankTxt = dark;
      let name = warn || a.textContent?.trim() || "";
      if (!rankTxt) {
        const m = name.match(/No\.?\s*(\d+)/i);
        if (m) rankTxt = `No.${m[1]}`;
      }
      if (rankTxt) name = name.replace(rankTxt, "").trim();
      const key = `${href}|${name}|${rankTxt}`;
      if (!key || seen.has(key) || !name && !rankTxt) return;
      seen.add(key);
      out.push({ name: name || "荣誉榜", rankTxt, href });
    });
    return out;
  }
  function findPanelBlock(root, labelRe) {
    const blocks = root.querySelectorAll(".movie-panel-info .panel-block, .video-meta-panel .panel-block");
    for (const b of Array.from(blocks)) {
      const lbl = (b.querySelector("strong")?.textContent || "").replace(/[:：\s]/g, "");
      if (labelRe.test(lbl)) return b;
    }
    return null;
  }
  function extractMetaField(root, labelRe) {
    const b = findPanelBlock(root, labelRe);
    if (!b) return "";
    return b.querySelector(".value")?.textContent?.replace(/\s+/g, " ").trim() || "";
  }
  function extractMetaLink(root, labelRe) {
    const b = findPanelBlock(root, labelRe);
    if (!b) return null;
    const a = b.querySelector(".value a[href]");
    if (a) {
      const text2 = a.textContent?.trim() || "";
      const href = a.getAttribute("href") || "";
      if (text2) return { text: text2, href };
    }
    const text = b.querySelector(".value")?.textContent?.replace(/\s+/g, " ").trim() || "";
    return text ? { text, href: "" } : null;
  }
  function extractActors(root) {
    const b = findPanelBlock(root, /演員|演员/);
    if (!b) return [];
    const out = [];
    b.querySelectorAll('a[href^="/actors/"]').forEach((a) => {
      const text = a.textContent?.trim() || "";
      const href = a.getAttribute("href") || "";
      if (!text) return;
      const sym = a.nextElementSibling;
      const isMale = Boolean(sym && (sym.classList.contains("male") || /♂/.test(sym.textContent || "")));
      out.push({ text, href, isMale });
    });
    return out;
  }
  function extractCategories(root) {
    const b = findPanelBlock(root, /類別|类别|標籤|标签/);
    if (!b) return [];
    const out = [];
    const scope = b.querySelector(".value") || b;
    scope.querySelectorAll("a[href]").forEach((a) => {
      const text = a.textContent?.trim() || "";
      const href = a.getAttribute("href") || "";
      if (text) out.push({ text, href });
    });
    return out.slice(0, 10);
  }
  function extractDetailCode(root) {
    const codeBlock = extractMetaField(root, /番號|番号|ID/i);
    const fromBlock = normalizeCode(extractCodeFromText(codeBlock) || codeBlock);
    if (fromBlock) return fromBlock;
    const h2 = root.querySelector("h2.title")?.textContent || "";
    return normalizeCode(extractCodeFromText(h2));
  }
  function parseTabCount(link) {
    if (!link) return "";
    const m = (link.textContent || "").match(/[（(]\s*(\d+)\s*[)）]/);
    return m ? m[1] : "";
  }
  function renderLinkOrText(item) {
    if (!item) return "-";
    if (item.href) {
      return `<a class="jf-meta-link" href="${escapeHtml(safeHref(item.href, "#"))}">${escapeHtml(item.text)}</a>`;
    }
    return escapeHtml(item.text);
  }
  function buildNativeActionProxies(detailRoot) {
    const candidates = [
      {
        key: "wishlist",
        label: "想看",
        findEl: () => Array.from(detailRoot.querySelectorAll(".review-buttons a, .review-buttons button, .panel-block .buttons a, .panel-block .buttons button")).find(
          (el) => /想看|取消想看/.test(el.textContent || "")
        ) || null
      },
      {
        key: "watched",
        label: "看过",
        findEl: () => Array.from(detailRoot.querySelectorAll(".review-buttons a, .review-buttons button, .panel-block .buttons a, .panel-block .buttons button")).find(
          (el) => /看過|看过|已看/.test(el.textContent || "")
        ) || null
      },
      {
        key: "list",
        label: "存入清单",
        findEl: () => detailRoot.querySelector('.button-collect, .button-uncollect, [data-target="#modal-save-list"], a[href*="/lists/"]') || Array.from(detailRoot.querySelectorAll(".review-buttons a, .review-buttons button, .panel-block .buttons a, .panel-block .buttons button")).find(
          (el) => /存入清單|存入清单|收藏清單|清單|清单/.test(el.textContent || "")
        ) || null
      }
    ];
    return candidates.filter((c) => c.findEl() !== null);
  }
  function teardownHiddenVideos(container) {
    container.querySelectorAll("video").forEach((v) => {
      try {
        v.pause();
        v.removeAttribute("src");
        v.querySelectorAll("source").forEach((s) => s.remove());
        v.load();
      } catch {
      }
    });
  }
  function initDetailView() {
    const detailRoot = document.querySelector(".video-detail");
    if (!detailRoot || document.getElementById("jf-detail-shell")) return;
    applyBlockJavdbTranslate();
    const code = extractDetailCode(detailRoot);
    const slug = location.pathname.match(/^\/v\/([^/?#]+)/)?.[1] || "";
    const origTitle = extractOriginalTitle() || detailRoot.querySelector("h2.title")?.textContent?.trim() || code;
    const coverImg = detailRoot.querySelector(".column-video-cover img, .video-cover")?.src || "";
    const actors = extractActors(detailRoot);
    const actorText = actors.map((a) => a.text).join(", ") || extractMetaField(detailRoot, /演員|演员/i);
    const makerLink = extractMetaLink(detailRoot, /片商|製作|制作/i);
    const makerText = makerLink?.text || "";
    const directorLink = extractMetaLink(detailRoot, /導演|导演/i);
    const seriesLink = extractMetaLink(detailRoot, /系列/i);
    const categories = extractCategories(detailRoot);
    const date = extractMetaField(detailRoot, /日期/i);
    const duration = extractMetaField(detailRoot, /時長|时长/i);
    const score = extractMetaField(detailRoot, /評分|评分/i);
    const awards = parseAwards(detailRoot);
    const dmmUrl = `https://www.dmm.co.jp/search/=/searchstr=${encodeURIComponent(code)}/`;
    const nativeActions = buildNativeActionProxies(detailRoot);
    const nativePreview = detailRoot.querySelector(".tile-images.preview-images") || document.querySelector(".tile-images.preview-images");
    const nativeMovieTab = detailRoot.querySelector('.columns[data-controller="movie-tab"]');
    const previewCount = nativePreview ? nativePreview.querySelectorAll(".tile-item, .preview-video-container").length : 0;
    const reviewCount = parseTabCount(nativeMovieTab?.querySelector("a.review-tab"));
    const listCount = parseTabCount(nativeMovieTab?.querySelector("a.list-tab"));
    const shell = document.createElement("div");
    shell.id = "jf-detail-shell";
    const hero = document.createElement("section");
    hero.id = "jf-detail-hero";
    const actorsHtml = actors.length ? actors.slice(0, 14).map(
      (a) => `<a class="jf-meta-link${a.isMale ? " is-male" : ""}" href="${escapeHtml(safeHref(a.href, "#"))}">${escapeHtml(a.text)}</a>`
    ).join("") : escapeHtml(actorText || "-");
    const tagsHtml = categories.length ? `<div class="jf-hero-tags">${categories.map((c) => `<a class="jf-meta-link is-tag" href="${escapeHtml(safeHref(c.href, "#"))}">${escapeHtml(c.text)}</a>`).join("")}</div>` : "";
    hero.innerHTML = `
    <div class="jf-hero-cover">
      ${coverImg ? `<img src="${escapeHtml(coverImg)}" referrerpolicy="no-referrer" alt="${escapeHtml(code)}">` : ""}
    </div>
    <div>
      <div class="jf-hero-head">
        <span class="jf-hero-code">${escapeHtml(code || "DETAIL")}</span>
        ${awards.slice(0, 3).map(
      (w) => `<a class="jf-pill is-gold" href="${escapeHtml(safeHref(w.href, "#"))}">${ICONS.trophy}<span>${escapeHtml(
        `${w.name}${w.rankTxt ? ` ${w.rankTxt}` : ""}`
      )}</span></a>`
    ).join("")}
        <a class="jf-pill is-outline" href="${escapeHtml(dmmUrl)}" target="_blank" rel="noopener">DMM 信息 ${ICONS.external}</a>
      </div>
      <h1 class="jf-hero-title">${escapeHtml(origTitle)}</h1>
      <p class="jf-hero-trans" id="jfHeroTrans" hidden></p>
      <div class="jf-hero-meta">
        <div class="jf-hero-meta-full"><strong>演员：</strong><span class="jf-meta-links">${actorsHtml}</span></div>
        <div><strong>片商：</strong>${renderLinkOrText(makerLink)}</div>
        <div><strong>导演：</strong>${renderLinkOrText(directorLink)}</div>
        ${seriesLink ? `<div><strong>系列：</strong>${renderLinkOrText(seriesLink)}</div>` : ""}
        <div><strong>发行：</strong>${escapeHtml(date || "-")}</div>
        ${duration ? `<div><strong>时长：</strong>${escapeHtml(duration)}</div>` : ""}
        <div><strong>评分：</strong>${escapeHtml(score || "-")}</div>
      </div>
      ${tagsHtml}
      <div class="jf-hero-acts" id="jfHeroActs">
        <button type="button" class="jf-pill is-primary" id="jfHeroTrailer">${ICONS.play}<span>播放预告片</span></button>
      </div>
    </div>`;
    shell.appendChild(hero);
    const tabsBar = document.createElement("div");
    tabsBar.className = "jf-detail-tabs";
    const tabBadge = (cnt) => cnt !== "" && cnt !== 0 ? `<span class="jf-dtab-cnt">${escapeHtml(String(cnt))}</span>` : "";
    tabsBar.innerHTML = `
    <button type="button" class="jf-dtab is-active" data-dtab="overview">概览</button>
    <button type="button" class="jf-dtab" data-dtab="magnet">磁力链接</button>
    <button type="button" class="jf-dtab" data-dtab="review">短评 · 真最新${tabBadge(reviewCount)}</button>
    <button type="button" class="jf-dtab" data-dtab="list">相关清单${tabBadge(listCount)}</button>
    ${previewCount > 0 ? `<button type="button" class="jf-dtab" data-dtab="preview">预览图${tabBadge(previewCount)}</button>` : ""}`;
    shell.appendChild(tabsBar);
    const overviewPane = document.createElement("div");
    overviewPane.id = "jf-pane-overview";
    const magnetPane = document.createElement("div");
    magnetPane.id = "jf-pane-magnet";
    magnetPane.hidden = true;
    const reviewPane = document.createElement("div");
    reviewPane.id = "jf-pane-review";
    reviewPane.hidden = true;
    const listPane = document.createElement("div");
    listPane.id = "jf-pane-list";
    listPane.hidden = true;
    const previewPane = document.createElement("div");
    previewPane.id = "jf-pane-preview";
    previewPane.hidden = true;
    shell.append(overviewPane, magnetPane, reviewPane, listPane, previewPane);
    if (nativePreview && previewCount > 0) {
      const pvCard = document.createElement("div");
      pvCard.className = "jf-section-card jf-preview-card";
      pvCard.appendChild(nativePreview);
      previewPane.appendChild(pvCard);
      nativePreview.querySelectorAll(".preview-video-container").forEach((pvBox) => {
        if (!pvBox.querySelector(".jf-pv-badge")) {
          const badge = document.createElement("span");
          badge.className = "jf-pv-badge";
          badge.textContent = "▶ 预告片";
          pvBox.appendChild(badge);
        }
        pvBox.addEventListener(
          "click",
          (e) => {
            e.preventDefault();
            e.stopPropagation();
            openTrailerPlayer(code);
          },
          true
        );
      });
    }
    if (nativeMovieTab) {
      magnetPane.appendChild(nativeMovieTab);
    }
    Array.from(detailRoot.children).forEach((ch) => {
      if (ch === nativeMovieTab || ch.matches?.('.columns[data-controller="movie-tab"]')) return;
      if (ch.classList.contains("modal")) return;
      if (ch.querySelector(".panel-block .buttons, .review-buttons")) {
        ch.classList.add("jf-hide-soft");
      } else {
        ch.classList.add("jf-hide-native");
      }
      teardownHiddenVideos(ch);
    });
    detailRoot.parentElement?.insertBefore(shell, detailRoot);
    translateToZhCN(origTitle).then((zh) => {
      if (!zh || zh === origTitle) return;
      const el = hero.querySelector("#jfHeroTrans");
      if (el) {
        el.textContent = zh;
        el.hidden = false;
      }
    }).catch(() => {
    });
    const acts = hero.querySelector("#jfHeroActs");
    acts.querySelector("#jfHeroTrailer")?.addEventListener("click", () => openTrailerPlayer(code));
    const media = lookupMediaLocal(code);
    if (media) {
      const a = document.createElement("a");
      a.target = "_blank";
      a.rel = "noopener";
      a.href = media.url;
      if (media.hit) {
        const isJf = media.server.type === "jellyfin";
        a.className = `jf-pill ${isJf ? "is-jellyfin" : "is-emby"}`;
        a.innerHTML = `<span class="jf-dot"></span><span>${isJf ? "Jellyfin 播放" : "Emby 播放"}</span>`;
      } else {
        a.className = "jf-pill is-outline";
        a.innerHTML = `${ICONS.search}<span>媒体库搜索</span>`;
      }
      acts.appendChild(a);
    }
    if (nativeActions.length) {
      const sep = document.createElement("span");
      sep.className = "jf-acts-spacer";
      acts.appendChild(sep);
      for (const act of nativeActions) {
        const btn = document.createElement("button");
        btn.type = "button";
        btn.className = "jf-pill is-outline";
        btn.textContent = act.label;
        btn.onclick = () => {
          const real = act.findEl();
          if (real) real.click();
          else showToast(`未找到原站「${act.label}」按钮`, false);
        };
        acts.appendChild(btn);
      }
    }
    if (code) {
      Pan115.findVideosByCode(code, { detailFallback: true }).then((videos) => {
        if (!videos.length || !acts.isConnected) return;
        const v0 = videos[0];
        const sz = v0.size > 0 ? ` · ${formatBytes(v0.size)}` : "";
        const b115 = document.createElement("button");
        b115.type = "button";
        b115.className = "jf-pill is-115";
        b115.innerHTML = `<span class="jf-dot"></span>${ICONS.cloudPlay}<span>115 播放${escapeHtml(sz)}</span>`;
        b115.onclick = () => Pan115.openWebPlayer(code, videos);
        const trailerBtn = acts.querySelector("#jfHeroTrailer");
        if (trailerBtn && trailerBtn.nextSibling) {
          acts.insertBefore(b115, trailerBtn.nextSibling);
        } else {
          acts.appendChild(b115);
        }
        const bIina = document.createElement("button");
        bIina.type = "button";
        bIina.className = "jf-pill is-outline";
        bIina.textContent = "IINA 直播";
        bIina.onclick = () => Pan115.launchExternalPlayer("iina", v0.pickcode, code);
        b115.insertAdjacentElement("afterend", bIina);
      }).catch(() => {
      });
    }
    const metaObj = { title: origTitle, actor: actorText, maker: makerText };
    enhanceNativeMagnetRows(code, metaObj);
    let reviewLoaded = false;
    let reviewSort = "newest";
    let reviewOnlyMag = false;
    let cachedReviews = [];
    const renderReviews = () => {
      const filtered = reviewOnlyMag ? cachedReviews.filter((r) => r.magnets.length || r.ed2ks.length || r.isLtx) : cachedReviews;
      const sorted = sortReviews(filtered, reviewSort);
      reviewPane.innerHTML = `
      <div class="jf-section-card">
        <div class="jf-review-bar">
          <div class="jf-row">
            <button type="button" class="jf-pill ${reviewSort === "newest" ? "is-primary" : "is-outline"}" data-rs="newest">真·最新</button>
            <button type="button" class="jf-pill ${reviewSort === "hottest" ? "is-primary" : "is-outline"}" data-rs="hottest">最热</button>
            <button type="button" class="jf-pill ${reviewSort === "native" ? "is-primary" : "is-outline"}" data-rs="native">原站顺序</button>
            <button type="button" class="jf-pill ${reviewOnlyMag ? "is-ltx" : "is-outline"}" id="jfRevOnlyMag">只看磁力 / LTX</button>
          </div>
          <span style="font-size:12px;color:var(--jf-fg-3)">${sorted.length} 条短评</span>
        </div>
        <div id="jfRevList"></div>
      </div>`;
      reviewPane.querySelectorAll("[data-rs]").forEach((b) => {
        b.onclick = () => {
          reviewSort = b.dataset.rs;
          renderReviews();
        };
      });
      reviewPane.querySelector("#jfRevOnlyMag")?.addEventListener("click", () => {
        reviewOnlyMag = !reviewOnlyMag;
        renderReviews();
      });
      const listEl = reviewPane.querySelector("#jfRevList");
      if (!sorted.length) {
        listEl.innerHTML = '<div style="font-size:12.5px;color:var(--jf-fg-3);padding:12px 0">暂无符合条件的短评。</div>';
        return;
      }
      for (const r of sorted) {
        const card = document.createElement("div");
        card.className = "jf-review-card";
        const links = extractLinksFromText(r.content);
        const allLinks = [...links.magnets, ...links.ed2ks];
        card.innerHTML = `
        <div class="jf-review-meta">
          <strong>${escapeHtml(r.author || "匿名")}</strong>
          <span>${escapeHtml(r.date || "")}</span>
          <span>👍 ${r.likes}</span>
          ${r.isLtx ? '<span class="jf-pill is-ltx" style="height:18px;font-size:10.5px;padding:0 5px">LTX</span>' : ""}
        </div>
        <div class="jf-review-body">${escapeHtml(r.content)}</div>
        ${allLinks.length ? '<div class="jf-review-acts"></div>' : ""}`;
        if (allLinks.length) {
          const actEl = card.querySelector(".jf-review-acts");
          for (const l of allLinks.slice(0, 4)) {
            const bCopy = document.createElement("button");
            bCopy.type = "button";
            bCopy.className = "jf-pill is-outline";
            bCopy.textContent = /^ed2k:/i.test(l) ? "复制 ed2k" : "复制磁力";
            bCopy.onclick = () => {
              copyText(l);
              showToast("已复制链接", true);
            };
            const bPush = document.createElement("button");
            bPush.type = "button";
            bPush.className = "jf-pill is-115";
            bPush.innerHTML = '<span class="jf-dot"></span>推 115';
            bPush.onclick = () => Pan115.pushLink(l, { code, ...metaObj });
            actEl.append(bCopy, bPush);
          }
        }
        listEl.appendChild(card);
      }
    };
    const switchTab = (tab) => {
      tabsBar.querySelectorAll(".jf-dtab").forEach((b) => {
        b.classList.toggle("is-active", b.dataset.dtab === tab);
      });
      overviewPane.hidden = tab !== "overview";
      magnetPane.hidden = tab !== "magnet";
      reviewPane.hidden = tab !== "review";
      listPane.hidden = tab !== "list";
      previewPane.hidden = tab !== "preview";
      if (tab === "magnet") {
        if (nativeMovieTab) {
          if (nativeMovieTab.parentNode !== magnetPane) magnetPane.appendChild(nativeMovieTab);
          const firstTab = nativeMovieTab.querySelector(".tabs li:first-child a");
          const firstLi = firstTab?.closest("li");
          if (firstTab && !firstLi?.classList.contains("is-active")) {
            try {
              firstTab.click();
            } catch {
            }
          }
        }
        enhanceNativeMagnetRows(code, metaObj);
        setTimeout(() => enhanceNativeMagnetRows(code, metaObj), 300);
      } else if (tab === "list") {
        if (nativeMovieTab) {
          if (nativeMovieTab.parentNode !== listPane) listPane.appendChild(nativeMovieTab);
          const listTabLink = nativeMovieTab.querySelector("a.list-tab");
          if (listTabLink) {
            try {
              listTabLink.click();
            } catch {
            }
          }
        }
      } else if (tab === "review") {
        if (!reviewLoaded && slug) {
          reviewLoaded = true;
          reviewPane.innerHTML = '<div class="jf-section-card" style="font-size:12.5px;color:var(--jf-fg-3)">正在并发抓取短评并按真时间倒序整理…</div>';
          fetchAllWebReviews(slug, { maxPages: 6 }).then((res) => {
            cachedReviews = res.items;
            renderReviews();
          }).catch(() => {
            reviewPane.innerHTML = '<div class="jf-section-card" style="font-size:12.5px;color:var(--jf-err)">短评抓取失败，请稍后重试。</div>';
          });
        }
      }
    };
    tabsBar.querySelectorAll(".jf-dtab").forEach((b) => {
      b.addEventListener("click", () => switchTab(b.dataset.dtab));
    });
    const hub = buildLtxHubCard(code, slug, metaObj, () => switchTab("review"));
    overviewPane.appendChild(hub);
    const subCard = document.createElement("div");
    subCard.className = "jf-section-card jf-sub-bar";
    const subUrl = `https://subtitlecat.com/index.php?search=${encodeURIComponent(code)}`;
    subCard.innerHTML = `
    <button type="button" class="jf-sub-toggle" id="jfSubToggle">
      <span>字幕搜索（SubtitleCat · ${escapeHtml(code)}）</span>
      <span id="jfSubArrow">展开 ▼</span>
    </button>
    <div class="jf-sub-body" id="jfSubBody" hidden>
      <a class="jf-pill is-outline" href="${escapeHtml(subUrl)}" target="_blank" rel="noopener">打开 SubtitleCat 搜索 ${escapeHtml(code)} ${ICONS.external}</a>
    </div>`;
    subCard.querySelector("#jfSubToggle")?.addEventListener("click", () => {
      const body = subCard.querySelector("#jfSubBody");
      const arrow = subCard.querySelector("#jfSubArrow");
      body.hidden = !body.hidden;
      arrow.textContent = body.hidden ? "展开 ▼" : "收起 ▲";
    });
    overviewPane.appendChild(subCard);
    switchTab("overview");
  }

  // src/javdb/settings-modal.ts
  function openSettingsModal(initialTab = "companion") {
    document.querySelectorAll(".jf-settings-mask").forEach((n) => n.remove());
    let activeTab = initialTab;
    const mask = document.createElement("div");
    mask.className = "jf-mask jf-settings-mask";
    mask.innerHTML = `
    <div class="jf-dialog" role="dialog" aria-modal="true" aria-label="JavdbFusion 设置">
      <div class="jf-dialog-head">
        <div class="jf-dialog-title">
          ${ICONS.settings}
          <span>JavdbFusion 设置</span>
          <span class="jf-brand-ver">v${escapeHtml("8.0.2")}</span>
        </div>
        <button type="button" class="jf-pill is-ghost" id="jfSetClose">${ICONS.close}</button>
      </div>
      <div class="jf-dialog-tabs">
        <button type="button" class="jf-dtab" data-stab="appearance">外观</button>
        <button type="button" class="jf-dtab" data-stab="companion">伴侣与 115</button>
        <button type="button" class="jf-dtab" data-stab="media">媒体库</button>
        <button type="button" class="jf-dtab" data-stab="trailer">预告片</button>
        <button type="button" class="jf-dtab" data-stab="enhance">浏览增强</button>
      </div>
      <div class="jf-dialog-body" id="jfSetBody"></div>
    </div>`;
    document.body.appendChild(mask);
    const close = () => mask.remove();
    mask.querySelector("#jfSetClose")?.addEventListener("click", close);
    mask.addEventListener("click", (e) => {
      if (e.target === mask) close();
    });
    const bodyEl = mask.querySelector("#jfSetBody");
    const renderTabs = () => {
      mask.querySelectorAll("[data-stab]").forEach((b) => {
        b.classList.toggle("is-active", b.dataset.stab === activeTab);
      });
    };
    const renderBody = () => {
      renderTabs();
      if (activeTab === "appearance") {
        const mode = getThemeMode();
        bodyEl.innerHTML = `
        <div class="jf-kv">视觉系统：<strong>Cinema × Linear Hybrid</strong>（深炭黑 #0B0C0F / 暖纸白 #F7F6F2 · 零毛玻璃 · 零 3D 倾斜）。</div>
        <div class="jf-field">
          <label>颜色模式</label>
          <div class="jf-row">
            ${["auto", "dark", "light"].map(
          (m) => `<button type="button" class="jf-pill ${mode === m ? "is-primary" : "is-outline"}" data-theme-pick="${m}">${m === "auto" ? "跟随系统" : m === "dark" ? "深色" : "浅色"}</button>`
        ).join("")}
          </div>
        </div>`;
        bodyEl.querySelectorAll("[data-theme-pick]").forEach((btn) => {
          btn.onclick = () => {
            setThemeMode(btn.dataset.themePick);
            applyThemeClass();
            renderBody();
          };
        });
        return;
      }
      if (activeTab === "companion") {
        const c = CompanionClient.conf();
        const p = Pan115.conf();
        bodyEl.innerHTML = `
        <div class="jf-row-between">
          <label class="jf-switch"><input type="checkbox" id="jfCpOn" ${c.enabled ? "checked" : ""}>启用 Go 伴侣代理 v2.0</label>
          <span class="jf-pill is-outline" id="jfCpStatus">未检测</span>
        </div>
        <div class="jf-grid-2">
          <div class="jf-field">
            <label>伴侣地址（Mac 本机或 xc-wrt）</label>
            <input class="jf-inp" id="jfCpUrl" value="${escapeHtml(c.url)}" placeholder="http://10.0.0.1:18755">
          </div>
          <div class="jf-field">
            <label>安全 Token（仅存 GM 沙箱）</label>
            <div class="jf-row">
              <input class="jf-inp" style="flex:1" type="password" id="jfCpTok" value="${escapeHtml(c.token)}" placeholder="64 位十六进制 Token">
              <button type="button" class="jf-pill is-outline" id="jfCpTokEye">显示</button>
            </div>
          </div>
        </div>
        <div class="jf-row">
          <button type="button" class="jf-pill is-primary" id="jfCpSave">保存并检测</button>
          <button type="button" class="jf-pill is-115" id="jfCpSyncInc">⚡ 115 增量快扫</button>
          <button type="button" class="jf-pill is-outline" id="jfCpSyncFull">📚 全量对账</button>
          <a class="jf-pill is-ghost" href="${escapeHtml(c.url)}/ui" target="_blank" rel="noopener">打开控制台 ↗</a>
        </div>
        <div class="jf-kv" id="jfCpInfo">同步策略：优先使用 115 全局 <code>type=4</code> 视频流（默认每 10 分钟自动增量同步）。</div>
        <div class="jf-field">
          <label>更新伴侣 115 Cookie（支持直接粘贴 Chrome Copy as cURL）</label>
          <textarea class="jf-ta" id="jfCpCookie" placeholder="curl 'https://115.com/...' -H 'cookie: UID=...; CID=...; SEID=...'"></textarea>
          <div class="jf-row">
            <button type="button" class="jf-pill is-outline" id="jfCpPushCookie">同步 Cookie 到伴侣</button>
            <button type="button" class="jf-pill is-outline" id="jfCpCheckCookie">体检 Cookie</button>
          </div>
        </div>
        <div class="jf-grid-2">
          <div class="jf-field">
            <label>115 默认保存目录 CID</label>
            <input class="jf-inp" id="jfP115Cid" value="${escapeHtml(p.cid)}" placeholder="留空表示根目录">
          </div>
          <div class="jf-field">
            <label>列表卡「115 播放」点击行为</label>
            <select class="jf-sel" id="jfP115CardMode">
              <option value="inline" ${p.cardPlayMode === "inline" ? "selected" : ""}>页内影院播放器（推荐）</option>
              <option value="iina" ${p.cardPlayMode === "iina" ? "selected" : ""}>直调 IINA</option>
              <option value="default" ${p.cardPlayMode === "default" ? "selected" : ""}>默认外部播放器</option>
              <option value="115vod" ${p.cardPlayMode === "115vod" ? "selected" : ""}>115 官方云播</option>
            </select>
          </div>
          <div class="jf-field">
            <label>自动归档目录模板</label>
            <input class="jf-inp" id="jfP115Dir" value="${escapeHtml(p.dirTpl)}">
          </div>
          <div class="jf-field">
            <label>自动归档文件名模板</label>
            <input class="jf-inp" id="jfP115File" value="${escapeHtml(p.fileTpl)}">
          </div>
        </div>
        <div class="jf-row">
          <label class="jf-switch"><input type="checkbox" id="jfCpVidProxy" ${c.videoProxy ? "checked" : ""}>预告片秒拖缓存</label>
          <label class="jf-switch"><input type="checkbox" id="jfCpQueue" ${c.queue115 ? "checked" : ""}>115 守护队列</label>
          <label class="jf-switch"><input type="checkbox" id="jfP115ListBtn" ${p.listPlayBtn ? "checked" : ""}>列表显示 115 播放</label>
          <label class="jf-switch"><input type="checkbox" id="jfP115Arch" ${p.autoSilentArchive ? "checked" : ""}>离线完成自动归档</label>
        </div>`;
        const statusBadge = bodyEl.querySelector("#jfCpStatus");
        const infoEl = bodyEl.querySelector("#jfCpInfo");
        const refreshStatus = async () => {
          statusBadge.textContent = "检测中…";
          const st = await CompanionClient.status();
          if (!st.ok) {
            statusBadge.textContent = `离线 (${st.error || "err"})`;
            return;
          }
          const ver = String(st.version || "?");
          const idx = st.pan115Index || {};
          const media = st.media || {};
          statusBadge.textContent = `在线 v${ver}`;
          infoEl.textContent = `索引：${idx.uniqueCodes || 0} 番号 / ${idx.totalVideos || 0} 部 (${idx.syncMode || "-"}) · 自动增量 ${idx.autoSyncIntervalMin ?? 0}m · 缓存 ${formatBytes(media.diskBytes || 0)}${idx.skippedDirs ? ` · 跳过 ${idx.skippedDirs} 目录` : ""}`;
        };
        bodyEl.querySelector("#jfCpTokEye")?.addEventListener("click", () => {
          const inp = bodyEl.querySelector("#jfCpTok");
          inp.type = inp.type === "password" ? "text" : "password";
        });
        bodyEl.querySelector("#jfCpSave")?.addEventListener("click", () => {
          CompanionClient.setConf(CompanionClient.KEYS.enabled, bodyEl.querySelector("#jfCpOn").checked);
          CompanionClient.setConf(CompanionClient.KEYS.url, bodyEl.querySelector("#jfCpUrl").value);
          CompanionClient.setConf(CompanionClient.KEYS.token, bodyEl.querySelector("#jfCpTok").value);
          CompanionClient.setConf(CompanionClient.KEYS.videoProxy, bodyEl.querySelector("#jfCpVidProxy").checked);
          CompanionClient.setConf(CompanionClient.KEYS.queue115, bodyEl.querySelector("#jfCpQueue").checked);
          Pan115.setConf(Pan115.KEYS.cid, bodyEl.querySelector("#jfP115Cid").value.trim());
          Pan115.setConf(Pan115.KEYS.dirTpl, bodyEl.querySelector("#jfP115Dir").value);
          Pan115.setConf(Pan115.KEYS.fileTpl, bodyEl.querySelector("#jfP115File").value);
          Pan115.setConf(Pan115.KEYS.cardPlayMode, bodyEl.querySelector("#jfP115CardMode").value);
          Pan115.setConf(Pan115.KEYS.listPlayBtn, bodyEl.querySelector("#jfP115ListBtn").checked);
          Pan115.setConf(Pan115.KEYS.autoSilentArchive, bodyEl.querySelector("#jfP115Arch").checked);
          showToast("伴侣与 115 设置已保存", true);
          refreshStatus();
        });
        bodyEl.querySelector("#jfCpSyncInc")?.addEventListener("click", async () => {
          const r = await CompanionClient.sync115Index("", "incremental");
          showToast(r.ok ? "已触发 115 增量快扫" : `同步失败：${r.error || "err"}`, r.ok);
          setTimeout(refreshStatus, 1500);
        });
        bodyEl.querySelector("#jfCpSyncFull")?.addEventListener("click", async () => {
          const r = await CompanionClient.sync115Index("", "full");
          showToast(r.ok ? "已触发 115 type=4 全量对账" : `同步失败：${r.error || "err"}`, r.ok);
          setTimeout(refreshStatus, 2e3);
        });
        bodyEl.querySelector("#jfCpPushCookie")?.addEventListener("click", async () => {
          const raw = bodyEl.querySelector("#jfCpCookie").value.trim();
          if (!raw) return showToast("请先粘贴 Cookie 或 cURL", false);
          const r = await CompanionClient.sync115Cookie(raw);
          if (r.ok) {
            bodyEl.querySelector("#jfCpCookie").value = "";
            showToast("115 Cookie 已清洗并同步到伴侣", true);
            refreshStatus();
          } else {
            showToast(`同步失败：${r.error || "err"}`, false);
          }
        });
        bodyEl.querySelector("#jfCpCheckCookie")?.addEventListener("click", async () => {
          const r = await CompanionClient.check115Cookie();
          const chk = r.check;
          showToast(chk?.message || (r.ok ? "检测完成" : "检测失败"), Boolean(chk?.valid));
        });
        if (CompanionClient.isConfigured()) refreshStatus();
        return;
      }
      if (activeTab === "media") {
        const servers = getServers();
        bodyEl.innerHTML = `
        <div id="jfSrvList" style="display:flex;flex-direction:column;gap:8px"></div>
        <div class="jf-kv">
          <div class="jf-grid-2">
            <div class="jf-field"><label>名称</label><input class="jf-inp" id="jfSrvName" placeholder="Home Emby"></div>
            <div class="jf-field"><label>类型</label><select class="jf-sel" id="jfSrvType"><option value="emby">Emby</option><option value="jellyfin">Jellyfin</option></select></div>
            <div class="jf-field"><label>服务器地址</label><input class="jf-inp" id="jfSrvUrl" placeholder="http://10.0.0.3:8096"></div>
            <div class="jf-field"><label>API Key</label><input class="jf-inp" type="password" id="jfSrvKey" placeholder="填入 API Key"></div>
          </div>
          <div class="jf-row" style="margin-top:10px">
            <button type="button" class="jf-pill is-primary" id="jfSrvAdd">添加服务器</button>
          </div>
        </div>`;
        const listEl = bodyEl.querySelector("#jfSrvList");
        if (!servers.length) {
          listEl.innerHTML = '<div class="jf-kv">暂未配置 Emby / Jellyfin 服务器。</div>';
        } else {
          for (const s of servers) {
            const row = document.createElement("div");
            row.className = "jf-ltx-row";
            row.innerHTML = `
            <div>
              <span class="jf-pill ${s.type === "jellyfin" ? "is-jellyfin" : "is-emby"}"><span class="jf-dot"></span>${escapeHtml(s.type)}</span>
              <strong style="margin-left:6px">${escapeHtml(s.name)}</strong>
              <span class="jf-ltx-row-meta">${escapeHtml(s.baseUrl)}</span>
            </div>
            <div class="jf-row">
              <button type="button" class="jf-pill is-outline" data-act="test">测试</button>
              <button type="button" class="jf-pill is-115" data-act="sync">同步索引</button>
              <button type="button" class="jf-pill is-ghost" data-act="del">删除</button>
            </div>`;
            row.querySelector('[data-act="test"]')?.addEventListener("click", async () => {
              const res = await testServer(s);
              showToast(res.ok ? `连接成功：${res.name} v${res.version}` : `连接失败：${res.error}`, res.ok);
            });
            row.querySelector('[data-act="sync"]')?.addEventListener("click", async () => {
              showToast(`正在同步 ${s.name}…`, true);
              try {
                const cnt = await syncMediaIndex(s);
                showToast(`同步完成：共索引 ${cnt} 个番号`, true);
              } catch (err) {
                showToast(err instanceof Error ? err.message : "同步失败", false);
              }
            });
            row.querySelector('[data-act="del"]')?.addEventListener("click", () => {
              saveServers(getServers().filter((x) => x.id !== s.id));
              renderBody();
            });
            listEl.appendChild(row);
          }
        }
        bodyEl.querySelector("#jfSrvAdd")?.addEventListener("click", () => {
          const name = bodyEl.querySelector("#jfSrvName").value.trim();
          const type = bodyEl.querySelector("#jfSrvType").value;
          const baseUrl = bodyEl.querySelector("#jfSrvUrl").value.trim().replace(/\/+$/, "");
          const apiKey = bodyEl.querySelector("#jfSrvKey").value.trim();
          if (!baseUrl || !apiKey) return showToast("地址与 API Key 不能为空", false);
          const srv = { id: `srv_${Date.now()}`, name: name || type.toUpperCase(), type, baseUrl, apiKey, enabled: true };
          saveServers([...getServers(), srv]);
          showToast("已添加媒体服务器", true);
          renderBody();
        });
        return;
      }
      if (activeTab === "trailer") {
        const c = CompanionClient.conf();
        bodyEl.innerHTML = `
        <div class="jf-row" style="flex-direction:column;align-items:flex-start;gap:10px">
          <label class="jf-switch"><input type="checkbox" id="jfTrDef" ${c.defaultIina ? "checked" : ""}>默认跳过网页播，直接唤起 IINA/mpv</label>
          <label class="jf-switch"><input type="checkbox" id="jfTrTop" ${c.playerOnTop ? "checked" : ""}>IINA 置顶浮窗模式</label>
          <label class="jf-switch"><input type="checkbox" id="jfTrSm" ${gmGet(TRAILER_KEYS.preferSmooth, false) ? "checked" : ""}>流畅优先（优先 ≤720p MP4）</label>
          <label class="jf-switch"><input type="checkbox" id="jfTrD" ${gmGet(TRAILER_KEYS.useDmm, true) !== false ? "checked" : ""}>启用 DMM/FANZA 高清源</label>
          <label class="jf-switch"><input type="checkbox" id="jfTrS" ${gmGet(TRAILER_KEYS.useStudio, true) !== false ? "checked" : ""}>启用厂商直链（1Pondo / Carib / HEYZO）</label>
          <label class="jf-switch"><input type="checkbox" id="jfTrJ" ${gmGet(TRAILER_KEYS.useJavspyl, true) !== false ? "checked" : ""}>启用 javspyl 兜底</label>
        </div>`;
        bodyEl.querySelector("#jfTrDef")?.addEventListener("change", (e) => CompanionClient.setConf(CompanionClient.KEYS.defaultIina, e.target.checked));
        bodyEl.querySelector("#jfTrTop")?.addEventListener("change", (e) => CompanionClient.setConf(CompanionClient.KEYS.playerOnTop, e.target.checked));
        bodyEl.querySelector("#jfTrSm")?.addEventListener("change", (e) => gmSet(TRAILER_KEYS.preferSmooth, e.target.checked));
        bodyEl.querySelector("#jfTrD")?.addEventListener("change", (e) => gmSet(TRAILER_KEYS.useDmm, e.target.checked));
        bodyEl.querySelector("#jfTrS")?.addEventListener("change", (e) => gmSet(TRAILER_KEYS.useStudio, e.target.checked));
        bodyEl.querySelector("#jfTrJ")?.addEventListener("change", (e) => gmSet(TRAILER_KEYS.useJavspyl, e.target.checked));
        return;
      }
      bodyEl.innerHTML = `
      <div class="jf-row" style="flex-direction:column;align-items:flex-start;gap:10px">
        <label class="jf-switch"><input type="checkbox" id="jfEnhOrig" ${getBoolPref(STORE_KEYS.translateOrig, true) ? "checked" : ""}>[E3] 屏蔽机翻，还原日文原标题</label>
        <label class="jf-switch"><input type="checkbox" id="jfEnhTrans" ${getBoolPref(STORE_KEYS.translateGoogle, true) ? "checked" : ""}>[E3] 详情页附 Google 中文译文</label>
        <label class="jf-switch"><input type="checkbox" id="jfEnhInf" ${getBoolPref(STORE_KEYS.infiniteScroll, true) ? "checked" : ""}>[E2] 列表页无限滚动自动翻页</label>
        <label class="jf-switch"><input type="checkbox" id="jfEnhRate" ${getBoolPref(STORE_KEYS.ratingFilterEnabled, true) ? "checked" : ""}>[E5] 启用右上角隐藏式评分筛选漏斗</label>
        <label class="jf-switch"><input type="checkbox" id="jfEnhVip" ${isVipBypassEnabled() ? "checked" : ""}>[F8] 启用非 VIP 限制绕过（/plans 跳转 + 移动端 API）</label>
      </div>
      <div class="jf-field">
        <label>移动端 Token（F8 可选，仅存 GM 沙箱）</label>
        <div class="jf-row">
          <input class="jf-inp" style="flex:1" type="password" id="jfMobTok" value="${escapeHtml(getMobileToken())}" placeholder="非 VIP 抓评/清单可选填入">
          <button type="button" class="jf-pill is-outline" id="jfSaveMobTok">保存</button>
        </div>
      </div>
      <div class="jf-row">
        <button type="button" class="jf-pill is-ltx" id="jfSyncLtx">同步官方 LTX 标签索引</button>
      </div>`;
      bodyEl.querySelector("#jfEnhOrig")?.addEventListener("change", (e) => setBoolPref(STORE_KEYS.translateOrig, e.target.checked));
      bodyEl.querySelector("#jfEnhTrans")?.addEventListener("change", (e) => setBoolPref(STORE_KEYS.translateGoogle, e.target.checked));
      bodyEl.querySelector("#jfEnhInf")?.addEventListener("change", (e) => setBoolPref(STORE_KEYS.infiniteScroll, e.target.checked));
      bodyEl.querySelector("#jfEnhRate")?.addEventListener("change", (e) => setBoolPref(STORE_KEYS.ratingFilterEnabled, e.target.checked));
      bodyEl.querySelector("#jfEnhVip")?.addEventListener("change", (e) => setBoolPref(STORE_KEYS.vipBypass, e.target.checked));
      bodyEl.querySelector("#jfSaveMobTok")?.addEventListener("click", () => {
        setMobileToken(bodyEl.querySelector("#jfMobTok").value);
        showToast("已保存移动端 Token", true);
      });
      bodyEl.querySelector("#jfSyncLtx")?.addEventListener("click", async () => {
        showToast("正在同步官方 LTX 标签页…", true);
        const n = await syncLtxIndex(20);
        showToast(`LTX 官方索引同步完成：${n} 部`, n > 0);
      });
    };
    mask.querySelectorAll("[data-stab]").forEach((btn) => {
      btn.addEventListener("click", () => {
        activeTab = btn.dataset.stab;
        renderBody();
      });
    });
    renderBody();
  }

  // src/javdb/header.ts
  function buildHeader(onLtxToggle) {
    if (document.getElementById("jf-topbar") || !document.body) return;
    const bar = document.createElement("header");
    bar.id = "jf-topbar";
    const curQuery = new URLSearchParams(location.search).get("q") || "";
    const ltxOn = isLtxFilterOn();
    bar.innerHTML = `
    <a href="/" class="jf-brand">
      <span>JAVDB</span>
      <span class="jf-brand-ver">v${escapeHtml("8.0.2")}</span>
    </a>
    <nav class="jf-top-nav" aria-label="主导航">
      <a href="/rankings/movies?p=daily&t=censored" class="jf-pill is-primary">每日排行</a>
      <div class="jf-more-wrap">
        <button type="button" class="jf-pill is-ghost" id="jfMoreBtn">更多 ▾</button>
        <div class="jf-dropdown" id="jfMoreMenu">
          <a href="/">首页</a>
          <a href="/uncensored">无码</a>
          <a href="/western">欧美</a>
          <a href="/actors">演员</a>
          <a href="/rankings/top">TOP 250</a>
          <a href="/users/collection_videos">原生收藏夹</a>
          <a href="/users/lists">我的清单</a>
        </div>
      </div>
      <button type="button" class="jf-pill ${ltxOn ? "is-ltx" : "is-ghost"}" id="jfLtxTopBtn" title="点击切换只看 LTX；Shift+点击强制同步官方 LTX 索引">
        <span class="jf-dot" style="${ltxOn ? "" : "opacity:.45"}"></span>
        <span>只看 LTX</span>
      </button>
    </nav>
    <div class="jf-top-right">
      <form class="jf-search-form" action="/search" method="get">
        ${ICONS.search}
        <input id="jf-search-input" type="search" name="q" value="${escapeHtml(curQuery)}" placeholder="搜索番号 / 演员…" autocomplete="off">
        <span class="jf-kbd">/</span>
      </form>
      <button type="button" class="jf-pill is-outline" id="jfCompPill" hidden title="伴侣 115 本地索引状态">
        <span class="jf-dot" style="background:var(--jf-emby)"></span>
        <span id="jfCompCount">--</span>
      </button>
      <button type="button" class="jf-pill is-ghost" id="jfSetBtn" title="打开设置">${ICONS.settings}</button>
    </div>`;
    document.body.prepend(bar);
    const moreBtn = bar.querySelector("#jfMoreBtn");
    const moreMenu = bar.querySelector("#jfMoreMenu");
    moreBtn.addEventListener("click", (e) => {
      e.stopPropagation();
      moreMenu.classList.toggle("is-open");
    });
    document.addEventListener("click", () => moreMenu.classList.remove("is-open"));
    const ltxBtn = bar.querySelector("#jfLtxTopBtn");
    ltxBtn.addEventListener("click", async (e) => {
      if (e.shiftKey) {
        showToast("正在强制同步官方 LTX 索引…", true);
        const n = await syncLtxIndex(20);
        showToast(`LTX 索引已更新：${n} 部`, n > 0);
        onLtxToggle(isLtxFilterOn());
        return;
      }
      const next = !isLtxFilterOn();
      setLtxFilterOn(next);
      ltxBtn.className = `jf-pill ${next ? "is-ltx" : "is-ghost"}`;
      const dot = ltxBtn.querySelector(".jf-dot");
      if (dot) dot.style.opacity = next ? "1" : "0.45";
      onLtxToggle(next);
    });
    bar.querySelector("#jfSetBtn")?.addEventListener("click", () => openSettingsModal("companion"));
    if (CompanionClient.isConfigured()) {
      const compPill = bar.querySelector("#jfCompPill");
      const compCount = bar.querySelector("#jfCompCount");
      compPill.onclick = () => openSettingsModal("companion");
      CompanionClient.status().then((st) => {
        if (!st.ok) return;
        const idx = st.pan115Index || {};
        if (typeof idx.uniqueCodes === "number") {
          compCount.textContent = String(idx.uniqueCodes);
          compPill.hidden = false;
        }
      }).catch(() => {
      });
    }
  }

  // src/javdb/list-view.ts
  function upgradeCoverUrl(src) {
    const s = String(src || "").trim();
    if (!s || /^data:/i.test(s) || /\/covers\//i.test(s)) return null;
    if (!/\/(?:thumbs|small_covers)\//i.test(s)) return null;
    return {
      hd: s.replace(/\/(?:thumbs|small_covers)\//i, "/covers/"),
      fallback: s.replace(/\/small_covers\//i, "/thumbs/")
    };
  }
  function upgradeCardCover(item) {
    const img = item.querySelector(".cover img");
    if (!img || img.dataset.jfHdFailed === "1") return;
    const rawDataSrc = img.getAttribute("data-src") || "";
    const rawSrc = img.getAttribute("src") || "";
    const target = upgradeCoverUrl(rawDataSrc) || upgradeCoverUrl(rawSrc);
    if (!target) return;
    img.dataset.jfFallbackSrc = target.fallback;
    if (img.dataset.jfHdBound !== "1") {
      img.dataset.jfHdBound = "1";
      img.addEventListener("error", () => {
        if (img.dataset.jfHdFailed === "1") return;
        img.dataset.jfHdFailed = "1";
        const fb = img.dataset.jfFallbackSrc;
        if (fb && img.src !== fb) img.src = fb;
      });
    }
    img.referrerPolicy = "no-referrer";
    img.setAttribute("referrerpolicy", "no-referrer");
    if (rawDataSrc) {
      const upData = upgradeCoverUrl(rawDataSrc);
      if (upData) img.setAttribute("data-src", upData.hd);
    }
    if (rawSrc) {
      const upSrc = upgradeCoverUrl(rawSrc);
      if (upSrc && img.getAttribute("src") !== upSrc.hd) {
        img.src = upSrc.hd;
      }
    } else {
      img.src = target.hd;
    }
  }
  var originalOrder = /* @__PURE__ */ new WeakMap();
  var currentSort = "native";
  var currentMinScore = 0;
  function parseCardScore(card) {
    const scoreEl = card.querySelector(".score .value, .score");
    if (!scoreEl) return { score: 0, reviews: 0 };
    const txt = String(scoreEl.textContent || "").replace(/\s+/g, " ").trim();
    const sMatch = txt.match(/([0-5](?:\.\d{1,2})?)\s*(?:分|stars?|\/)/i) || txt.match(/^([0-5]\.\d{1,2})\b/);
    const score = sMatch ? parseFloat(sMatch[1]) : 0;
    const rMatch = txt.match(/(\d[\d,]*)\s*(?:人|評價|评价|reviews?)/i);
    const reviews = rMatch ? parseInt(rMatch[1].replace(/,/g, ""), 10) : 0;
    return { score: Number.isFinite(score) && score <= 5 ? score : 0, reviews: Number.isFinite(reviews) ? reviews : 0 };
  }
  function applyRatingFilter(list) {
    const items = Array.from(list.querySelectorAll(":scope > .item"));
    items.forEach((it, idx) => {
      if (!originalOrder.has(it)) originalOrder.set(it, idx);
    });
    for (const it of items) {
      const { score } = parseCardScore(it);
      const hidden = currentMinScore > 0 && score < currentMinScore;
      it.style.display = hidden ? "none" : "";
    }
    const sorted = items.slice().sort((a, b) => {
      if (currentSort === "native") {
        return (originalOrder.get(a) ?? 0) - (originalOrder.get(b) ?? 0);
      }
      const sa = parseCardScore(a);
      const sb = parseCardScore(b);
      if (currentSort === "score") return sb.score - sa.score || sb.reviews - sa.reviews;
      if (currentSort === "reviews") return sb.reviews - sa.reviews || sb.score - sa.score;
      const ha = sa.score * Math.log10(Math.max(10, sa.reviews + 10));
      const hb = sb.score * Math.log10(Math.max(10, sb.reviews + 10));
      return hb - ha;
    });
    for (const node of sorted) {
      list.appendChild(node);
    }
  }
  function buildHiddenFunnelBar(list) {
    if (!getBoolPref(STORE_KEYS.ratingFilterEnabled, true)) return;
    if (list.previousElementSibling?.classList.contains("jf-list-bar")) return;
    currentSort = "native";
    currentMinScore = 0;
    const bar = document.createElement("div");
    bar.className = "jf-list-bar";
    bar.innerHTML = `
    <button type="button" class="jf-funnel-btn" id="jfFunnelBtn" title="评分与热度筛选（默认收起）" aria-label="评分与热度筛选">
      ${ICONS.funnel}
      <span class="jf-funnel-dot" id="jfFunnelDot" hidden></span>
    </button>
    <div class="jf-filter-pop" id="jfFilterPop">
      <div class="jf-row-between">
        <strong style="color:var(--jf-fg)">评分热度筛选</strong>
        <button type="button" class="jf-pill is-ghost" id="jfFilterReset" style="height:22px;padding:0 6px">重置</button>
      </div>
      <div>
        <div class="jf-filter-label">排序方式（默认遵循原站顺序）</div>
        <div class="jf-filter-row">
          ${["native", "heat", "score", "reviews"].map(
      (m) => `<button type="button" class="jf-pill ${m === "native" ? "is-primary" : "is-outline"}" data-sort="${m}">${m === "native" ? "原站" : m === "heat" ? "热度" : m === "score" ? "评分" : "评价数"}</button>`
    ).join("")}
        </div>
      </div>
      <div>
        <div class="jf-filter-label">最低评分</div>
        <div class="jf-filter-row">
          ${["0", "4.0", "4.5", "4.8"].map(
      (v) => `<button type="button" class="jf-pill ${v === "0" ? "is-primary" : "is-outline"}" data-min="${v}">${v === "0" ? "不限" : `≥ ${v}`}</button>`
    ).join("")}
        </div>
      </div>
    </div>`;
    list.parentElement?.insertBefore(bar, list);
    const btn = bar.querySelector("#jfFunnelBtn");
    const pop = bar.querySelector("#jfFilterPop");
    const dot = bar.querySelector("#jfFunnelDot");
    const syncUi = () => {
      const active = currentSort !== "native" || currentMinScore > 0;
      btn.classList.toggle("is-active", active || pop.classList.contains("is-open"));
      dot.hidden = !active;
      pop.querySelectorAll("[data-sort]").forEach((b) => {
        b.className = `jf-pill ${b.dataset.sort === currentSort ? "is-primary" : "is-outline"}`;
      });
      pop.querySelectorAll("[data-min]").forEach((b) => {
        b.className = `jf-pill ${parseFloat(b.dataset.min || "0") === currentMinScore ? "is-primary" : "is-outline"}`;
      });
    };
    btn.addEventListener("click", (e) => {
      e.stopPropagation();
      pop.classList.toggle("is-open");
      syncUi();
    });
    pop.addEventListener("click", (e) => e.stopPropagation());
    document.addEventListener("click", () => {
      if (pop.classList.contains("is-open")) {
        pop.classList.remove("is-open");
        syncUi();
      }
    });
    pop.querySelectorAll("[data-sort]").forEach((b) => {
      b.onclick = () => {
        currentSort = b.dataset.sort || "native";
        applyRatingFilter(list);
        syncUi();
      };
    });
    pop.querySelectorAll("[data-min]").forEach((b) => {
      b.onclick = () => {
        currentMinScore = parseFloat(b.dataset.min || "0") || 0;
        applyRatingFilter(list);
        syncUi();
      };
    });
    bar.querySelector("#jfFilterReset")?.addEventListener("click", () => {
      currentSort = "native";
      currentMinScore = 0;
      applyRatingFilter(list);
      syncUi();
    });
  }
  function cardIdentity(item) {
    const a = item.querySelector('a.box[href*="/v/"], a[href*="/v/"]');
    const href = a?.getAttribute("href") || "";
    const sm = href.match(/\/v\/([^/?#]+)/);
    const slug = sm ? decodeURIComponent(sm[1]) : "";
    const codeEl = item.querySelector(".video-title strong, .video-number");
    const code = normalizeCode(extractCodeFromText(codeEl?.textContent || item.getAttribute("data-code") || ""));
    return { slug, code };
  }
  function attach115Button(actionsEl, code, videos) {
    let btn = actionsEl.querySelector(".jf-btn-115");
    if (!btn) {
      btn = document.createElement("button");
      btn.type = "button";
      btn.className = "jf-pill is-115 jf-btn-115";
      actionsEl.appendChild(btn);
    }
    btn.innerHTML = `<span class="jf-dot"></span>${ICONS.cloudPlay}<span>115 播放</span>`;
    btn.onclick = (e) => {
      e.preventDefault();
      e.stopPropagation();
      Pan115.playFromCard(code, videos);
    };
  }
  var mediaObserver = null;
  function ensureMediaObserver() {
    if (typeof IntersectionObserver !== "function") return null;
    if (mediaObserver) return mediaObserver;
    mediaObserver = new IntersectionObserver(
      (entries) => {
        for (const entry of entries) {
          if (!entry.isIntersecting) continue;
          const card = entry.target;
          mediaObserver?.unobserve(card);
          const code = card.dataset.jfCode || "";
          const btn = card.querySelector(".jf-btn-media");
          if (!code || !btn || btn.dataset.jfHit === "1") continue;
          checkMediaExists(code).then((res) => {
            if (!res?.hit || !btn.isConnected) return;
            const isJf = res.server.type === "jellyfin";
            btn.className = `jf-pill jf-btn-media ${isJf ? "is-jellyfin" : "is-emby"}`;
            btn.href = res.url;
            btn.dataset.jfHit = "1";
            btn.innerHTML = `<span class="jf-dot"></span><span>${isJf ? "Jellyfin" : "Emby"}</span>`;
          }).catch(() => {
          });
        }
      },
      { rootMargin: "400px 0px" }
    );
    return mediaObserver;
  }
  function decorateListItems(items) {
    const show115 = Pan115.conf().listPlayBtn;
    const ltxOn = isLtxEnabled();
    const batch115 = [];
    const obs = ensureMediaObserver();
    for (const item of items) {
      if (!(item instanceof HTMLElement)) continue;
      upgradeCardCover(item);
      const { slug, code } = cardIdentity(item);
      if (!code) continue;
      item.dataset.jfCode = code;
      if (ltxOn) {
        const m = matchLtxItem(slug, code);
        item.classList.toggle("jf-ltx-hit", m.hit);
        const cover = item.querySelector(".cover");
        if (cover) {
          let badge = cover.querySelector(".jf-ltx-badge");
          if (m.hit) {
            if (!badge) {
              badge = document.createElement("span");
              badge.className = "jf-ltx-badge";
              cover.appendChild(badge);
            }
            badge.textContent = m.discoveredCount > 0 ? `LTX·${m.discoveredCount}` : "LTX";
          } else {
            badge?.remove();
          }
        }
      }
      const box = item.querySelector("a.box, .box") || item;
      let tagsEl = box.querySelector(":scope > .tags");
      if (!tagsEl) {
        tagsEl = document.createElement("div");
        tagsEl.className = "tags has-addons";
        box.appendChild(tagsEl);
      }
      let actionsEl = tagsEl.querySelector(".jf-card-actions");
      if (actionsEl) continue;
      actionsEl = document.createElement("div");
      actionsEl.className = "jf-card-actions";
      const trBtn = document.createElement("button");
      trBtn.type = "button";
      trBtn.className = "jf-pill is-outline";
      trBtn.innerHTML = `${ICONS.play}<span>预告片</span>`;
      trBtn.onclick = (e) => {
        e.preventDefault();
        e.stopPropagation();
        openTrailerPlayer(code);
      };
      actionsEl.appendChild(trBtn);
      const mediaLocal = lookupMediaLocal(code);
      if (mediaLocal) {
        const a = document.createElement("a");
        a.target = "_blank";
        a.rel = "noopener";
        a.href = mediaLocal.url;
        if (mediaLocal.hit) {
          const isJf = mediaLocal.server.type === "jellyfin";
          a.className = `jf-pill jf-btn-media ${isJf ? "is-jellyfin" : "is-emby"}`;
          a.dataset.jfHit = "1";
          a.innerHTML = `<span class="jf-dot"></span><span>${isJf ? "Jellyfin" : "Emby"}</span>`;
        } else {
          a.className = "jf-pill is-outline jf-btn-media";
          a.innerHTML = `${ICONS.search}<span>媒体库</span>`;
          obs?.observe(item);
        }
        a.onclick = (e) => e.stopPropagation();
        actionsEl.appendChild(a);
      }
      if (show115) {
        const cached = Pan115.getCachedVideos(code);
        if (cached && cached.length) {
          attach115Button(actionsEl, code, cached);
        } else if (Pan115.hasCachedHit(code)) {
          attach115Button(actionsEl, code, null);
        }
        batch115.push({ code, actionsEl });
      }
      tagsEl.appendChild(actionsEl);
    }
    if (show115 && batch115.length) {
      Pan115.lookupIndexCodes(batch115.map((b) => b.code)).then((res) => {
        for (const b of batch115) {
          if (!b.actionsEl.isConnected) continue;
          const vids = res.hits[b.code];
          if (vids && vids.length) {
            attach115Button(b.actionsEl, b.code, vids);
          } else if (res.ready && !Pan115.hasCachedHit(b.code)) {
            b.actionsEl.querySelector(".jf-btn-115")?.remove();
          }
        }
      }).catch(() => {
      });
    }
  }
  function applyLtxOnlyClass(on) {
    document.querySelectorAll(".movie-list").forEach((list) => {
      list.classList.toggle("jf-ltx-only", on);
    });
  }
  function setupInfiniteScroll(list) {
    if (!getBoolPref(STORE_KEYS.infiniteScroll, true)) return;
    if (list.dataset.jfInfInit === "1") return;
    list.dataset.jfInfInit = "1";
    const seen = /* @__PURE__ */ new Set();
    list.querySelectorAll(".item").forEach((it) => {
      const id = cardIdentity(it);
      if (id.slug) seen.add(`s:${id.slug}`);
      if (id.code) seen.add(`c:${id.code}`);
    });
    const sentinel = document.createElement("div");
    sentinel.className = "jf-scroll-status";
    sentinel.textContent = "";
    list.parentElement?.appendChild(sentinel);
    let loading = false;
    let nextUrl = document.querySelector("a.pagination-next[href]:not(.is-disabled)")?.getAttribute("href") || "";
    if (!nextUrl) return;
    const loadNext = async () => {
      if (loading || !nextUrl) return;
      loading = true;
      sentinel.textContent = "正在加载下一页…";
      try {
        const resp = await fetch(nextUrl, { credentials: "same-origin" });
        if (!resp.ok) throw new Error(`HTTP ${resp.status}`);
        const html = await resp.text();
        const doc = new DOMParser().parseFromString(html, "text/html");
        const incoming = Array.from(doc.querySelectorAll(".movie-list .item"));
        const added = [];
        for (const el of incoming) {
          const id = cardIdentity(el);
          const dup = id.slug && seen.has(`s:${id.slug}`) || id.code && seen.has(`c:${id.code}`);
          if (dup) continue;
          if (id.slug) seen.add(`s:${id.slug}`);
          if (id.code) seen.add(`c:${id.code}`);
          const imported = document.importNode(el, true);
          list.appendChild(imported);
          added.push(imported);
        }
        if (added.length) decorateListItems(added);
        const nextA = doc.querySelector("a.pagination-next[href]:not(.is-disabled)");
        nextUrl = nextA?.getAttribute("href") || "";
        sentinel.textContent = nextUrl ? "" : "已到底部";
      } catch {
        sentinel.textContent = "加载失败，稍后滚动重试";
      } finally {
        loading = false;
      }
    };
    if (typeof IntersectionObserver === "function") {
      const io = new IntersectionObserver(
        (entries) => {
          if (entries.some((e) => e.isIntersecting)) loadNext();
        },
        { rootMargin: "600px 0px" }
      );
      io.observe(sentinel);
    }
  }
  function initListView() {
    const lists = Array.from(document.querySelectorAll(".movie-list"));
    if (!lists.length) return;
    const ltxOn = isLtxFilterOn();
    for (const list of lists) {
      list.classList.toggle("jf-ltx-only", ltxOn);
      buildHiddenFunnelBar(list);
      decorateListItems(Array.from(list.querySelectorAll(".item")));
      setupInfiniteScroll(list);
      if (list.dataset.jfModeObs !== "1" && typeof MutationObserver === "function") {
        list.dataset.jfModeObs = "1";
        new MutationObserver(() => {
          list.querySelectorAll(".item").forEach((it) => upgradeCardCover(it));
        }).observe(list, { attributes: true, attributeFilter: ["class"] });
      }
    }
  }

  // src/styles/ltxlib.css
  var ltxlib_default = "/* ltxlib.dpdns.org lightweight adapter styles — zero JAVDB theme contamination */\n.jf-ltxlib-bar {\n  display: flex;\n  align-items: center;\n  gap: 6px;\n  flex-wrap: wrap;\n  margin-top: 8px;\n  padding-top: 8px;\n  border-top: 1px solid rgba(255, 255, 255, 0.085);\n}\n\nhtml.jf-ltxlib-light .jf-ltxlib-bar {\n  border-top-color: rgba(24, 24, 22, 0.09);\n}\n\n.jf-ltxlib-detail-bar {\n  display: flex;\n  align-items: center;\n  gap: 8px;\n  flex-wrap: wrap;\n  margin: 10px 0 6px;\n  padding: 9px 12px;\n  border-radius: 10px;\n  border: 1px solid rgba(255, 255, 255, 0.1);\n  background: rgba(255, 255, 255, 0.04);\n}\n\nhtml.jf-ltxlib-light .jf-ltxlib-detail-bar {\n  border-color: rgba(24, 24, 22, 0.1);\n  background: rgba(24, 24, 22, 0.03);\n}\n\n#jf-ltxlib-fab {\n  position: fixed;\n  right: 18px;\n  bottom: 18px;\n  z-index: 2147482900;\n  display: inline-flex;\n  align-items: center;\n  gap: 6px;\n  height: 36px;\n  padding: 0 14px;\n  border-radius: 8px;\n  border: 1px solid var(--jf-border-strong);\n  background: var(--jf-surface);\n  color: var(--jf-fg);\n  font-size: 12.5px;\n  font-weight: 600;\n  font-family: var(--jf-font);\n  box-shadow: var(--jf-shadow);\n  cursor: pointer;\n}\n\n#jf-ltxlib-fab:hover {\n  background: var(--jf-surface-hover);\n}\n";

  // src/ltxlib/adapter.ts
  var DEFAULT_JAVDB_ORIGIN = "https://javdb580.com";
  var DETAIL_ROUTE_RE = /^\/movie\/([^/?#]+)/i;
  var handledEvtIds = /* @__PURE__ */ new Set();
  var pendingDiscovered = /* @__PURE__ */ new Map();
  var flushTimer = null;
  function isMovieDetailRoute() {
    if (DETAIL_ROUTE_RE.test(location.pathname || "")) return true;
    return Boolean(document.querySelector(".detail-title") && document.querySelector(".quick-acts, .resource-acts"));
  }
  function getJavdbOrigin() {
    const raw = String(gmGet(STORE_KEYS.lastJavdbOrigin, "") || "").trim().replace(/\/+$/, "");
    return /^https?:\/\/[a-z0-9.-]+(?::\d+)?$/i.test(raw) ? raw : DEFAULT_JAVDB_ORIGIN;
  }
  function syncThemeClass() {
    const root = document.documentElement;
    if (!root) return;
    const dt = String(root.dataset.theme || root.getAttribute("data-theme") || "").toLowerCase();
    const isLight = dt === "light" || dt === "" && root.classList.contains("light");
    root.classList.toggle("jf-ltxlib-light", isLight);
    root.classList.toggle("jf-light", isLight);
    root.classList.toggle("jf-dark", !isLight);
  }
  function extractCardMeta(card) {
    if (!card) return { code: "", title: "", actor: "", maker: "", slug: "" };
    const rawCode = String(card.dataset.code || "").trim();
    const code = normalizeCode(rawCode) || rawCode.toUpperCase();
    const titleEl = card.querySelector("a.title-btn, .title, .card-title, h3, h4");
    const actorNodes = card.querySelectorAll("button.tag-name, .actor, .actors, [data-actor]");
    const actors = [];
    for (let i = 0; i < actorNodes.length && actors.length < 3; i++) {
      const t = String(actorNodes[i].textContent || "").replace(/\s+/g, " ").trim();
      if (t && !actors.includes(t)) actors.push(t);
    }
    const makerEl = card.querySelector("button.maker, .maker, .studio, [data-maker]");
    const detailA = card.querySelector('a.detail[href*="/v/"], a[href*="/v/"]');
    const sm = (detailA?.getAttribute("href") || "").match(/\/v\/([^/?#]+)/);
    return {
      code,
      title: titleEl ? String(titleEl.textContent || "").replace(/\s+/g, " ").trim() : "",
      actor: actors.join(" "),
      maker: makerEl ? String(makerEl.textContent || "").replace(/\s+/g, " ").trim() : "",
      slug: sm ? decodeURIComponent(sm[1]) : ""
    };
  }
  function extractDetailPageMeta() {
    const codeBtn = document.querySelector("button.code-pill");
    let rawCode = String(codeBtn?.textContent || "").replace(/\s+/g, " ").trim();
    if (!rawCode) {
      const pm = location.pathname.match(DETAIL_ROUTE_RE);
      if (pm) {
        try {
          rawCode = decodeURIComponent(pm[1]).trim();
        } catch {
          rawCode = pm[1].trim();
        }
      }
    }
    const code = normalizeCode(rawCode) || rawCode.toUpperCase();
    const titleEl = document.querySelector("h1.detail-title");
    const actorNodes = document.querySelectorAll("button.actor-chip");
    const actors = [];
    for (let i = 0; i < actorNodes.length && actors.length < 5; i++) {
      const t = String(actorNodes[i].textContent || "").replace(/\s+/g, " ").trim();
      if (t && !actors.includes(t)) actors.push(t);
    }
    const makerEl = document.querySelector("button.meta-link");
    const detailA = document.querySelector('a[href*="/v/"]');
    const sm = (detailA?.getAttribute("href") || "").match(/\/v\/([^/?#]+)/);
    return {
      code,
      title: titleEl ? String(titleEl.textContent || "").replace(/\s+/g, " ").trim() : "",
      actor: actors.join(" "),
      maker: makerEl ? String(makerEl.textContent || "").replace(/\s+/g, " ").trim() : "",
      slug: sm ? decodeURIComponent(sm[1]) : ""
    };
  }
  function findCardForLink(url, preferredCode) {
    const codeNorm = normalizeCode(preferredCode || "");
    const cards = document.querySelectorAll("article.card[data-code]");
    if (codeNorm) {
      for (let i = 0; i < cards.length; i++) {
        if (normalizeCode(cards[i].dataset.code || "") === codeNorm) return cards[i];
      }
    }
    const s = String(url || "");
    if (s) {
      const btih = s.match(/xt=urn:btih:([a-f0-9]{32,40})/i)?.[1]?.toLowerCase() || "";
      const ed2k = s.match(/^ed2k:\/\/\|file\|[^|]+\|\d+\|([a-f0-9]{32})\|/i)?.[1]?.toLowerCase() || "";
      for (let i = 0; i < cards.length; i++) {
        const links = cards[i].querySelectorAll('a[href^="magnet:"], a[href^="ed2k://"], [data-url], [data-link]');
        for (let j = 0; j < links.length; j++) {
          const h = String(links[j].getAttribute("href") || links[j].getAttribute("data-url") || links[j].getAttribute("data-link") || "");
          if (h === s || btih && h.toLowerCase().includes(btih) || ed2k && h.toLowerCase().includes(ed2k)) {
            return cards[i];
          }
        }
      }
    }
    return null;
  }
  function attach115Button2(container, code, videos) {
    let b115 = container.querySelector(".jf-pill.is-115");
    if (!b115) {
      b115 = document.createElement("button");
      b115.type = "button";
      b115.className = "jf-pill is-115";
      const mediaBtn = container.querySelector(".jf-btn-media");
      if (mediaBtn?.nextSibling) container.insertBefore(b115, mediaBtn.nextSibling);
      else container.appendChild(b115);
    }
    b115.dataset.jfCode = code;
    b115.innerHTML = `<span class="jf-dot"></span>${ICONS.cloudPlay}<span>115 播放</span>`;
    if (videos?.length) {
      const v0 = videos[0];
      const sz = v0.size > 0 ? ` (${Pan115.formatBytes(v0.size)})` : "";
      b115.title = `115 已存：${v0.name}${sz}`;
    }
    b115.onclick = (e) => {
      e.preventDefault();
      e.stopPropagation();
      Pan115.playFromCard(code, videos);
    };
  }
  function schedulePostPushRecheck(code) {
    const norm = normalizeCode(code);
    if (!norm) return;
    Pan115.invalidateCode(norm);
    for (const delayMs of [6e3, 18e3, 45e3]) {
      setTimeout(async () => {
        try {
          const videos = await Pan115.findVideosByCode(norm, { detailFallback: true });
          if (!videos.length) return;
          document.querySelectorAll(".jf-ltxlib-bar, .jf-ltxlib-detail-bar").forEach((bar) => {
            if (bar.dataset.jfCode === norm) attach115Button2(bar, norm, videos);
          });
        } catch {
        }
      }, delayMs);
    }
  }
  async function push115BrowserBatch(urls, cid) {
    let added = 0;
    let dup = 0;
    let failed = 0;
    for (let i = 0; i < urls.length; i += 50) {
      const chunk = urls.slice(i, i + 50);
      const form = new URLSearchParams({ ac: "add_task_urls" });
      chunk.forEach((u, idx) => form.set(`url[${idx}]`, u));
      if (cid) form.set("wp_path_id", cid);
      try {
        const resp = await gmReq({
          method: "POST",
          url: "https://clouddownload.115.com/web/",
          timeout: 15e3,
          bucket: "pan115",
          priority: NET_PRIORITY.CRITICAL,
          pauseWhenHidden: false,
          bypassCache: true,
          headers: {
            "Content-Type": "application/x-www-form-urlencoded; charset=UTF-8",
            Accept: "application/json",
            Origin: "https://115.com",
            Referer: "https://115.com/?tab=offline&mode=wangpan"
          },
          data: form.toString()
        });
        const json = JSON.parse(resp.responseText || "{}");
        if (Array.isArray(json.result) && json.result.length) {
          for (const it of json.result) {
            if (it.state) added++;
            else if (Number(it.errcode || it.errno || 0) === 10008 || /已存在|重复/.test(String(it.error_msg || it.msg || ""))) dup++;
            else failed++;
          }
        } else if (json.state) {
          added += chunk.length;
        } else {
          failed += chunk.length;
        }
      } catch {
        failed += chunk.length;
      }
    }
    const ok = (added > 0 || dup > 0) && failed === 0;
    return { ok: ok || added > 0, added, dup, failed, message: `115 离线：成功 ${added}，已存在 ${dup}，失败 ${failed}` };
  }
  function resolveMetaForUrl(url, detail) {
    const preferredCode = String(detail.code || "");
    let card = findCardForLink(url, preferredCode);
    const inferredFromLink = extractCodeFromLink(url);
    if (!card && inferredFromLink) {
      card = findCardForLink(url, inferredFromLink);
    }
    const meta = card ? extractCardMeta(card) : isMovieDetailRoute() ? extractDetailPageMeta() : extractCardMeta(null);
    const code = normalizeCode(meta.code || preferredCode || inferredFromLink);
    return {
      code,
      title: meta.title || String(detail.title || ""),
      actor: meta.actor,
      maker: meta.maker
    };
  }
  function replyLtxEvent(detail) {
    const obj = { ...detail };
    if (!obj.msg && obj.message) obj.msg = obj.message;
    if (!obj.message && obj.msg) obj.message = obj.msg;
    document.dispatchEvent(new CustomEvent("ltx115:result", { detail: JSON.stringify(obj), bubbles: true }));
  }
  function rememberEvt(id) {
    if (!id) return true;
    const k = String(id);
    if (handledEvtIds.has(k)) return false;
    handledEvtIds.add(k);
    if (handledEvtIds.size > 200) {
      const oldest = handledEvtIds.values().next().value;
      if (oldest !== void 0) handledEvtIds.delete(oldest);
    }
    return true;
  }
  function queueDiscovered(slug, code) {
    if (!slug && !code) return;
    const key = slug || code;
    if (pendingDiscovered.has(key)) return;
    pendingDiscovered.set(key, { slug, code });
    if (flushTimer) clearTimeout(flushTimer);
    flushTimer = setTimeout(() => {
      const batch = Array.from(pendingDiscovered.values());
      pendingDiscovered.clear();
      batchRecordLtxDiscovered(batch);
    }, 800);
  }
  function rewriteJavdbLinks() {
    const origin = getJavdbOrigin();
    document.querySelectorAll('a[href*="javdb.com/"]').forEach((a) => {
      const href = a.getAttribute("href") || "";
      if (!/^https?:\/\/(?:www\.)?javdb\.com\//i.test(href)) return;
      const next = href.replace(/^https?:\/\/(?:www\.)?javdb\.com/i, origin);
      if (next !== href) a.setAttribute("href", next);
    });
  }
  function buildActionPills(code, isDetail) {
    const bar = document.createElement("div");
    bar.className = isDetail ? "jf-ltxlib-detail-bar" : "jf-ltxlib-bar";
    bar.dataset.jfCode = code;
    const trBtn = document.createElement("button");
    trBtn.type = "button";
    trBtn.className = `jf-pill ${isDetail ? "is-primary" : "is-outline"}`;
    trBtn.innerHTML = `${ICONS.play}<span>预告片</span>`;
    trBtn.onclick = (e) => {
      e.preventDefault();
      e.stopPropagation();
      openTrailerPlayer(code);
    };
    bar.appendChild(trBtn);
    const media = lookupMediaLocal(code);
    if (media) {
      const a = document.createElement("a");
      a.target = "_blank";
      a.rel = "noopener";
      a.href = media.url;
      if (media.hit) {
        const isJf = media.server.type === "jellyfin";
        a.className = `jf-pill jf-btn-media ${isJf ? "is-jellyfin" : "is-emby"}`;
        a.innerHTML = `<span class="jf-dot"></span><span>${isJf ? "Jellyfin" : "Emby"}</span>`;
      } else {
        a.className = "jf-pill is-outline jf-btn-media";
        a.innerHTML = `${ICONS.search}<span>媒体库</span>`;
      }
      a.onclick = (e) => e.stopPropagation();
      bar.appendChild(a);
    }
    const cachedVids = Pan115.getCachedVideos(code);
    if (cachedVids?.length) {
      attach115Button2(bar, code, cachedVids);
    } else if (Pan115.hasCachedHit(code)) {
      attach115Button2(bar, code, null);
    }
    return bar;
  }
  function scanPage() {
    syncThemeClass();
    rewriteJavdbLinks();
    const cards = Array.from(document.querySelectorAll("article.card[data-code]"));
    const codes = [];
    for (const card of cards) {
      const rawCode = String(card.dataset.code || "").trim();
      const code = normalizeCode(rawCode) || rawCode.toUpperCase();
      if (!code) continue;
      const detailA = card.querySelector('a.detail[href*="/v/"], a[href*="/v/"]');
      const sm = (detailA?.getAttribute("href") || "").match(/\/v\/([^/?#]+)/);
      queueDiscovered(sm ? decodeURIComponent(sm[1]) : "", code);
      const old = card.querySelector(":scope > .jf-ltxlib-bar");
      if (old && old.dataset.jfCode === code) {
        codes.push(code);
        continue;
      }
      old?.remove();
      card.appendChild(buildActionPills(code, false));
      codes.push(code);
    }
    if (isMovieDetailRoute()) {
      const anchor = document.querySelector(".quick-acts") || document.querySelector(".resource-acts");
      const meta = extractDetailPageMeta();
      if (anchor?.parentNode && meta.code) {
        queueDiscovered(meta.slug, meta.code);
        const existing = document.querySelector(".jf-ltxlib-detail-bar");
        if (!existing || existing.dataset.jfCode !== meta.code || existing.previousElementSibling !== anchor) {
          existing?.remove();
          anchor.parentNode.insertBefore(buildActionPills(meta.code, true), anchor.nextSibling);
        }
        Pan115.findVideosByCode(meta.code, { detailFallback: true }).then((vids) => {
          const dBar = document.querySelector(".jf-ltxlib-detail-bar");
          if (dBar?.isConnected && dBar.dataset.jfCode === meta.code && vids.length) {
            attach115Button2(dBar, meta.code, vids);
          }
        }).catch(() => {
        });
      }
    }
    if (codes.length && Pan115.conf().listPlayBtn && CompanionClient.isActive()) {
      Pan115.lookupIndexCodes(codes).then((res) => {
        for (const card of cards) {
          const bar = card.querySelector(":scope > .jf-ltxlib-bar");
          if (!bar?.isConnected) continue;
          const vids = res.hits[bar.dataset.jfCode || ""];
          if (vids?.length) attach115Button2(bar, bar.dataset.jfCode || "", vids);
        }
      }).catch(() => {
      });
    }
  }
  function initLtxLibAdapter() {
    if (window.__jfLtxLibInited) return;
    window.__jfLtxLibInited = true;
    injectStyle("jf-tokens-css", tokens_default);
    injectStyle("jf-overlays-css", overlays_default);
    injectStyle("jf-ltxlib-css", ltxlib_default);
    syncThemeClass();
    if (document.documentElement) {
      document.documentElement.dataset.ltx115 = "3";
    }
    document.addEventListener(
      "ltx115:add",
      async (ev) => {
        const raw = ev.detail;
        const detail = typeof raw === "string" ? JSON.parse(raw) : raw;
        if (!detail || !rememberEvt(detail.id)) return;
        const urls = (Array.isArray(detail.urls) ? detail.urls : detail.url ? [detail.url] : []).map((u) => String(u || "").trim()).filter(Boolean);
        if (!urls.length) {
          replyLtxEvent({ id: detail.id, ok: false, msg: "没有可推送的链接" });
          return;
        }
        const target = detail.target || {};
        const cid = String(target.cid || target.wp_path_id || detail.cid || Pan115.conf().cid || "").trim();
        const useComp = CompanionClient.isActive() && CompanionClient.conf().queue115 && CompanionClient.getLastHasCookie() !== false;
        if (useComp) {
          let added = 0;
          let dup = 0;
          const fallback = [];
          const touchedCodes = /* @__PURE__ */ new Set();
          for (const u of urls) {
            const meta = resolveMetaForUrl(u, detail);
            if (meta.code) touchedCodes.add(meta.code);
            const pConf = Pan115.conf();
            const r = await CompanionClient.enqueue115({
              link: u,
              code: meta.code,
              title: meta.title,
              actor: meta.actor,
              maker: meta.maker,
              cid,
              autoArchive: pConf.autoSilentArchive,
              dirTpl: pConf.dirTpl,
              folderTpl: pConf.folderTpl,
              fileTpl: pConf.fileTpl,
              cleanJunk: pConf.autoClean
            });
            if (r.ok) {
              if (r.deduplicated) dup++;
              else added++;
            } else {
              fallback.push(u);
            }
          }
          for (const c of touchedCodes) schedulePostPushRecheck(c);
          if (!fallback.length) {
            const msg = `115 守护队列：入队 ${added}${dup ? `，已存在 ${dup}` : ""}`;
            showToast(msg, true);
            replyLtxEvent({ id: detail.id, ok: true, added, dup, failed: 0, companion: true, msg });
            return;
          }
          const fb = await push115BrowserBatch(fallback, cid);
          showToast(fb.message, fb.ok);
          replyLtxEvent({ id: detail.id, ...fb, added: added + fb.added, dup: dup + fb.dup });
          return;
        }
        const res = await push115BrowserBatch(urls, cid);
        for (const u of urls) {
          const meta = resolveMetaForUrl(u, detail);
          if (meta.code) schedulePostPushRecheck(meta.code);
        }
        showToast(res.message, res.ok);
        replyLtxEvent({ id: detail.id, ...res });
      },
      true
    );
    document.addEventListener(
      "ltx115:test",
      async (ev) => {
        const raw = ev.detail;
        const detail = typeof raw === "string" ? JSON.parse(raw) : raw;
        if (!detail || !rememberEvt(detail.id)) return;
        if (CompanionClient.isConfigured()) {
          const h = await CompanionClient.health();
          if (h.ok) {
            replyLtxEvent({ id: detail.id, ok: true, msg: `伴侣 v${String(h.version || "?")} 在线` });
            return;
          }
        }
        replyLtxEvent({ id: detail.id, ok: false, msg: "伴侣未连接或未配置" });
      },
      true
    );
    if (document.body && !document.getElementById("jf-ltxlib-fab")) {
      const fab = document.createElement("button");
      fab.id = "jf-ltxlib-fab";
      fab.type = "button";
      fab.textContent = "⚡ 融合设置";
      fab.onclick = () => openSettingsModal("companion");
      document.body.appendChild(fab);
    }
    try {
      GM_registerMenuCommand("⚡ 融合设置（伴侣 / 媒体库 / 115）", () => openSettingsModal("companion"));
    } catch {
    }
    let timer = null;
    const schedule = () => {
      if (timer) clearTimeout(timer);
      timer = setTimeout(scanPage, 220);
    };
    if (document.body) {
      new MutationObserver((muts) => {
        for (const m of muts) {
          for (const n of Array.from(m.addedNodes)) {
            if (!(n instanceof Element)) continue;
            if (n.classList.contains("jf-ltxlib-bar") || n.classList.contains("jf-ltxlib-detail-bar") || n.id === "jf-ltxlib-fab") continue;
            if (n.matches("article.card[data-code], .quick-acts, .resource-acts, .detail-title") || n.querySelector("article.card[data-code], .quick-acts")) {
              schedule();
              return;
            }
          }
        }
      }).observe(document.body, { childList: true, subtree: true });
    }
    if (document.documentElement) {
      new MutationObserver(syncThemeClass).observe(document.documentElement, { attributes: true, attributeFilter: ["data-theme", "class"] });
    }
    window.addEventListener("popstate", schedule);
    scanPage();
  }

  // src/entry.ts
  (function main() {
    if (window.__jfBooted) return;
    window.__jfBooted = true;
    window.__jfVersion = "8.0.2";
    const onLtxLib = isLtxLibHost();
    if (!onLtxLib && !isAllowedJavdbHost()) return;
    migrateLegacyStorage();
    if (!onLtxLib && isAuthRoute()) {
      document.querySelector('meta[name="referrer"][content="no-referrer"]')?.remove();
      return;
    }
    if (onLtxLib) {
      const startLtx = () => initLtxLibAdapter();
      if (document.readyState === "loading") {
        document.addEventListener("DOMContentLoaded", startLtx, { once: true });
      } else {
        startLtx();
      }
      return;
    }
    if (document.documentElement) beginSkinBoot();
    else document.addEventListener("readystatechange", beginSkinBoot, { once: true });
    ensureImageNoReferrer();
    const startJavdb = () => {
      if (window.__jfJavdbInited) return;
      window.__jfJavdbInited = true;
      try {
        gmSet(STORE_KEYS.lastJavdbOrigin, location.origin);
      } catch {
      }
      if (isCloudflareChallengePage()) {
        clearSkinBoot();
        return;
      }
      if (maybeBypassPlansRedirect()) return;
      tryClickAgeGate();
      applyThemeClass();
      injectStyle("jf-tokens-css", tokens_default);
      injectStyle("jf-javdb-css", javdb_default);
      injectStyle("jf-overlays-css", overlays_default);
      document.body?.classList.add("jf-active");
      bindSearchShortcut();
      buildHeader((ltxOn) => applyLtxOnlyClass(ltxOn));
      if (isDetailRoute()) {
        applyBlockJavdbTranslate();
        initDetailView();
      } else {
        initListView();
      }
      if (document.body) {
        new MutationObserver((muts) => {
          for (const m of muts) {
            for (const n of Array.from(m.addedNodes)) {
              if (n instanceof Element) ensureImageNoReferrer(n);
            }
          }
        }).observe(document.body, { childList: true, subtree: true });
      }
      try {
        GM_registerMenuCommand("⚙️ JavdbFusion 设置", () => openSettingsModal("companion"));
        GM_registerMenuCommand("🎨 外观与主题切换", () => openSettingsModal("appearance"));
      } catch {
      }
      clearSkinBoot();
    };
    if (document.readyState === "loading") {
      if (isDetailRoute()) applyBlockJavdbTranslate();
      document.addEventListener("DOMContentLoaded", startJavdb, { once: true });
    } else {
      startJavdb();
    }
  })();
})();
