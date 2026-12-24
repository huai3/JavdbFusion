# JavdbFusion & 115Fusion

面向 **JAVDB** 与 **115 网盘** 的 Apple TV+ / tvOS 18 影院级双端联动 Tampermonkey 用户脚本套件：

- **`JavdbFusion.user.js`（当前版本：`7.500-appletv-pro`）**：运行于 JAVDB 及镜像站与 **`ltxlib.dpdns.org` 资源库**，融合 Apple TV+ 影院级 UI、Emby/Jellyfin 媒体库联动、115 云盘命中检测与 **IINA / PotPlayer / mpv / Infuse** 免 Cookie 专属 UA 签名原画直调（适配 `se=u,ua` 防盗链校验）、离线秒传自动归档（默认纯番号 `${code}` 洁净改名 + AV-Wiki 素人女优真名补全）、列表海报悬停内嵌直播预告片、多维净化黑名单、五源磁力聚合，以及可选的**本机 Go 伴侣代理（`127.0.0.1:18755`）无缝对接**。
- **`115Fusion.user.js`（当前版本：`1.1.1-appletv-pro`）**：独立运行于 `115.com`，提供 **Apple TV+ 海报墙**、光标横向滑动实时预览 10+ 张高清剧照与灯箱、本地播放器 `libmpv` / `Lavf` 专属 UA 签名原画直连（内置差分 UA 探测与 IINA `mpv.conf` 一键同步引导），以及存量番号视频与外挂字幕批量智能整理归档（**JAVDB + JavBus + AV-Wiki 三源女优识别**、拒绝生成「佚名」垃圾目录、纯番号洁净改名与同目录重名自动消歧，采用无限容量 `IndexedDB` + DMM 确定性直链零搜索预测 + 视口懒加载防风控队列，千部大目录永不失效）。

## 功能

### 界面与导航

- **启动优化**：设置/搜索弹窗改为首次打开时构建，首屏 DOM 减少约 23%；VIP 登录态卡片自动补 `.box`，不再落回原生蓝色标题。
- **默认只用 JAVDB 官方播放**：VIP 用户不再需要外部播放站跳转；详情页不再对 123AV/MissAV/Jable 等站点发可用性探测（详情页重复请求从 52 降到 12、重复 0）。可在「融合扩展设置 → 界面」重新开启外部播放。
- **Apple TV 风格皮肤（默认）**：支持 **自动 / 浅色 / 深色** 三种颜色模式；近黑或浅灰背景、扁平卡片、白色/黑色激活页签、系统字体、无毛玻璃/无渐变光效；另保留经典 / 毛玻璃 / 液态玻璃三套视觉，支持封面展现方式（裁切 / 全封面 / 融合 / 混合）与展示布局（标准网格 / 瀑布流 / 动态聚焦）。
- **详情页选项卡面板**：详情页内容切分为 `概览 / 磁力 / 短评 / 相关清单 / 磁力聚合` 五个页签，磁力 / 短评 / 相关清单直接驱动 JAVDB 原生的 movie-tab 组件，不与站点自身的 Stimulus 控制器冲突。
- **详情页锚点导航**：右侧边缘窄轨式导航，当前页签高亮，悬停展开文字。
- **首页视图切换栏**：`主页 / 收藏夹 / 预览画廊 / TOP250` 一级导航固定在内容列顶部并吸顶，与原生分类栏、筛选条保持同一左基线。
- **状态优先级统一**：卡片封面左上角只挂一枚状态角标，优先级 `已入库 > 已收藏 > 已观看 > 想看 > 有评分`，不再各模块各挂各的。
- **可读性**：卡片标题 / 评分 / 日期 / 标签的对比度均达到 WCAG AA（≥4.5:1），字号在 1440px 桌面上上调一档。
- **短评增强与 LTX 磁力双源汇总（v7.470 精修）**：LTX 磁力双源汇总默认直接挂载于概览页原「字幕搜索」位置（字幕搜索改为默认收起的 44px 紧凑条），采用清爽 Apple HIG 卡片与可见性感知防 429 快探（后台标签页不发请求、前台仅 1 页快探），修复 `[hidden]` 空白橙色警告条；详情页实测扫出的 LTX 资源自动写入跨标签页发现库 `jf_ltx_discovered_v1`，与列表页 `LTX` 筛选和角标（`LTX · N`）实时联动；短评回归独立页签，补齐 `复制全部` / `全部推送 115` / `验车` / `查看短评` 与可折叠兜底桶。
- **浅色模式与顶栏防误触重构（v7.470 升级）**：「融合扩展设置」建立深浅双模语义化 Design Tokens，彻底解决 `emby-light` 下白底白字与 Bulma 黑底红字 `<code>`，伴侣 Tab 新增 Token 显示切换与 115 **Copy as cURL** 自动提取；Apple TV 皮肤取消顶栏居中悬停，改为 Logo 右侧自然流布局（`每日排行` 独立直达胶囊 + `更多 ▾` 收纳低频入口），并加大详情页页签栏顶部呼吸间距，杜绝选「磁力」误触「每日排行」。
- **自动翻页排序根治与视觉精修（v7.480 修复）**：评分热度提取限定为 `.score .value, .score` 节点并收紧数字边界正则，彻底根治标题含「`15分/30分`」被误判成 `5.0分` 飞到第一排的问题；跨页加载强制默认 `native` 原站顺序，不再被 `localStorage` 锁死为评分排序；`InfiniteScrollManager` 改为同源 `fetch` 优先 + 逐张按 `/v/<slug>` 与番号去重尾追加；浅色模式下美化 `.jf-rating-tools` 圆角胶囊样式；演员/系列/标签页顶部预留 `calc(var(--e-header-h, 56px) + 18px)` 安全留白，并将 `.jf-ltx-badge` 左移至 `right: 36px` 避免与原生图标/媒体库角标重叠。
- **`ltxlib.dpdns.org` 资源库深度适配（v7.480 新增）**：独立零污染路由（绝不加载 JAVDB 皮肤或破坏 Vue 3 原生页面），原生接管 `ltx115:add` / `ltx115:test` / `ltx115:result` 协议（优先投递本机 Go 伴侣 115 守护队列并自动携带卡片元数据与归档模板，离线/无 Cookie 秒级降级浏览器 `clouddownload.115.com/web/` 分片批量直推，同时完整兼容 `qbit` 与 `aria2`）；为每张 `article.card[data-code]` 注入 Emby/Jellyfin 本地索引直跳、`115 已存` 徽章与 `▶ 预告片`（直连伴侣分片秒拖 + IINA）；自动将 `javdb.com/v/...` 重写为最近可用的镜像站域名，并防抖反向沉淀至 `jf_ltx_discovered_v1`；右下角提供自适应深浅双主题的 `⚡ 融合设置` 悬浮按钮。
- **`ltxlib.dpdns.org` CSP 友好播控与启动避让（v7.481 修复）**：针对 `ltxlib.dpdns.org` 响应头 `Content-Security-Policy: default-src 'none'` 禁止页内 `<video>` 加载的问题，`openTrailerPlayer` 在 `IS_LTXLIB_SITE` 下自动切换为「外部/伴侣秒拖播放面板」（绝不向页内 `<video>` 赋值，不触发 CSP 红错或污染 `dmmHostErrors`），提供「🗗 影院小窗秒拖播放」（复用 `jf_companion_player` 命名小窗，自动基于 `/media/stream` 兜底生成 `/player?...&code=`）、「▶ IINA/mpv 硬解播放」、「↗ 新标签直播原链」三键及 `jf_ltxlib_auto_iina` 自动直拉开关；同时阻止 `GfriendsAvatarService` 在 `ltxlib.dpdns.org` 预热下载 4.6MB `Filetree.json`。
- **`ltxlib.dpdns.org` 详情页深度适配与多 CDN 容灾（v7.483 增强）**：`CompanionClient.registerMedia` 全链路透传 `fallbackUrls`（最多 6 条去重备用流，优先 `curSrc.alt` 及其他已验证非 HLS 非回环线路），彻底根治单节点 `EOF` 黑屏；完整适配 `/movie/<CODE>` 单片详情页（幂等注入双模 `.jf-ltxlib-detail-bar`，支持 `▶ 预告片` / Emby·Jellyfin 播放或搜索 / `115 已存` 徽章，兼容 Vue SPA 切换自动刷新，反向沉淀 `/v/<slug>` 至 `jf_ltx_discovered_v1`，并在详情页推送 115 下载时通过 `extractDetailPageMeta()` 补全女优/标题/片商）；同时在 `initGalleryCollect()` 入口避让 `IS_LTXLIB_SITE`，消除漏网 `efav-gallery-collect` 按钮。
- **全站默认 IINA 置顶浮窗（v7.490 升级）**：`CompanionClient` 新增 `defaultIina`（`jf_companion_default_iina`，默认关闭）与 `playerOnTop`（`jf_companion_player_ontop`，默认开启），`openPlayer` 透传 `onTop` 对接伴侣 Go 端 `--mpv-ontop=yes` + `150MiB` 缓冲与 **512KB 4 路并发全片预读 + 边下边吐**；开启后全站（JAVDB + `ltxlib.dpdns.org`）点预告片自动跳过页内 `<video>` 播放并直调 IINA/mpv 置顶浮窗（伴侣离线 100% 降级回网页播），并在预告片弹窗页脚、CSP 播控面板与「伴侣服务」设置页提供双向同步开关。
- **内置 `hls.js` + `GMHlsLoader`、官方动态 HLS 与网页流畅播放升级（v7.500 升级）**：引入 `@require hls.js@1.7.2` 并内置基于 `GM_xmlhttpRequest` 的 `TrailerHlsRuntime`（自动绕过 CORS/防盗链、低延迟 MSE 分片缓冲与分片重试/媒体错误自愈），彻底解锁桌面 Chrome 直播 **DMM HLS** 与 **JAVDB 官方 `/v/<slug>/preview_url` 动态 HLS**；网页 `<video>` 升级为 `preload="auto"` + 4.5s/5.5s 起播超时自动降画质/切源 + `NotAllowedError` 静音起播兜底 + DMM 30 分钟会话熔断 +「流畅优先 ≤720p」一键开关 + 会话断点续播 + `←/→/↑/↓/F` 快捷键；`ltxlib.dpdns.org` 影院小窗改同步占坑 `window.open` 杜绝异步弹窗拦截。
- **LTX 标签**：详情页「LTX破解」類別高亮；在女优作品、搜索、榜单、TOP250 等列表页，顶部 `LTX` 按钮可同步标签索引后切换「只看 LTX」(Shift+点击强制更新；设置里也有「立即同步 LTX 索引」)，命中影片加红框 / LTX 角标（同步会自动使用当前站点域名，javdb580 等镜像站请在该站登录；索引缓存 7 天）。
- **收藏管理**、TOP250 / 热播榜入口、评论与清单加载、演员与影片信息、筛选、快捷搜索、无缝翻页等。

### Emby / Jellyfin 联动

- 配置多个媒体服务器、同步本地媒体索引，在影片详情与列表中显示入库状态。
- 列表卡片支持预告片预览与媒体库搜索 / 播放。

### 预告片

- 整合 JAVDB 官方预告片、DMM/FANZA 多画质、厂商直链（加勒比 / 一本道 / HEYZO / 东京热）、javspyl 等来源，提供内嵌播放器、画质记忆与音量记忆。
- **多线路平铺**：所有片源按线路按钮展示，后台对每条线路做 1 字节探测并标记可用/失效。
- **默认停止播放**：打开播放器只预载片源、不自动出声；关掉弹窗解析仍继续，重开秒开。
- **后台预热**：详情页空闲时先解析好片源（可在设置里关闭）。
- 番号对应的 DMM content_id 采用多种补零形态并发试探（5 / 6 / 7 位 + 厂牌变体），命中率高。
- **解析失败分类诊断**：区分「DMM 拒绝请求（限流 / 需要 Cookie / 地区）」「该番号在 DMM 没有商品」「DMM 没有该作品的预览视频」「地区限制」「网络错误」「已找到片源但全部播放失败（防盗链）」，并给出可对症的建议与可展开的诊断明细。

### 磁力工具

- 复制精简磁力链接、qBittorrent 与 115 离线推送、whatslink 验车。
- **磁力聚合**：Sukebei / BT4G / BTDigg / U9A9 / BTSOW 五源并发聚合去重，标题标注来源，支持按大小 / 做种数 / 智能排序。
- **逐源增量渲染**：进入页签才加载，哪个源先回就先显示；顶部状态条实时显示每源成功数量/失败原因。
- **115 整理改名**：离线后整理面板，一键清理垃圾文件（0 字节 / 样片 / 广告 / readme）、按模板一键规范改名、按模板归入目录。模板支持 `${code}` `${actor}` `${maker}` `${series}` `${title}` `${suffix}` `${crack}` `${res}`。

### 性能与无障碍

- **低特效模式**（设置 → 外观与显示）：关闭全部过渡动画与毛玻璃特效，显著降低滚动 / 切换的 GPU 与样式重算开销；系统开启「减少动态效果」时自动生效。
- 全局 GET 请求去重（并发合并 + 短期响应备忘），大体积索引只下载一次并跨会话持久化。

## 安装

1. 在 Chrome、Edge 或 Firefox 安装 Tampermonkey。
2. 点击直链安装双端脚本（`@updateURL` 已指向同一地址，后续自动接收更新）：
   - **JAVDB 主站端**：[安装 JavdbFusion.user.js](https://raw.githubusercontent.com/huai3/JavdbFusion/main/JavdbFusion.user.js)
   - **115 网盘伴侣端**：[安装 115Fusion.user.js](https://raw.githubusercontent.com/huai3/JavdbFusion/main/115Fusion.user.js)
3. 安装后访问 JAVDB 或 `115.com`，按需开启功能（两端默认均优先调用 **IINA** 免 Cookie 原画串流，Windows 用户可在设置中切换为 **PotPlayer** 或 **115 网页云播**）。

> 如果同时启用了另一款会重做 JAVDB 页面样式的用户脚本，可能出现界面冲突；遇到问题时请先停用重复的皮肤脚本。

## 配置

### Emby / Jellyfin

打开脚本的「融合扩展设置」→「媒体库」→「添加服务器」，选择服务器类型并填写服务器地址和 API Key。点击「测试连接」后可同步索引。API Key 请在自己的媒体服务器中创建，不要提交到仓库或公开分享。

### 磁力与 115

「融合扩展设置」→「磁力工具箱」中配置 qBittorrent WebUI、115 目录 CID，以及 115 整理的目录 / 文件名 / 文件夹名模板与「离线后整理」开关。磁力聚合的源站选择与排序在详情页磁力条上。

短评里的 ed2k 链接会直接带「推送 115」按钮；也可以在「融合扩展设置」→「界面」里把短评 / 磁力放到概览下方，并设置短评区块是否默认展开。

### 本机 Go 伴侣代理对接（v7.460 新增，可选）

在「融合扩展设置」→「⚡ 伴侣服务」中按需开启（**默认关闭、零侵入**；伴侣离线、超时或未配置 115 Cookie 时 **100% 自动秒级降级回纯油猴逻辑**）：

- **视频本地分片预读秒拖流**：预告片播放非 HLS 公网 MP4 时自动注册到本机 `http://127.0.0.1:18755/api/media/register`，提供磁盘分片预读缓存与 `⚡ 本地秒拖缓存` 标记；本地流意外中断会自动回退原始公网 URL。
- **一键 IINA / mpv 硬解播放**：预告片播放器顶栏新增 `▶ IINA`（可切换 `mpv`）按钮，优先传递本地缓存流直调 macOS 播放器。
- **115 持久化守护队列**：推送磁力/ed2k 时优先写入本机守护队列（关网页照跑，避免浏览器端重复触发自动归档）；支持在设置页实时查看队列状态、磁盘缓存命中率、清空缓存、单条重试与清理已完成任务。
- **安全与隐私**：顶部元数据仅新增 `@connect 127.0.0.1` 与 `@connect localhost`；伴侣安全 Token（`jf_companion_token`）仅存储在 Tampermonkey `GM_setValue` 沙箱，绝不写入 `localStorage` 或暴露给 `unsafeWindow`；同步的 115 Cookie 仅发往本机回环地址且不在浏览器留存。

```bash
# macOS 一键安装并启动本机伴侣服务（需 companion 目录）
cd companion && ./scripts/install-launchd.sh
```

### 其他服务

账号、密码、API Key 和令牌由用户脚本管理器在本机保存；不要将个人配置导出并上传。

## 权限与隐私

- 脚本需要在 JAVDB 页面运行，并通过用户脚本管理器的请求接口连接脚本功能所需的站点、已配置的媒体服务器及相关服务。
- 连接媒体服务器时，浏览器会向你配置的服务器发送影片番号查询或索引请求，并使用你填写的 API Key 鉴权。
- 不要把带有个人 API Key、密码、登录令牌、内网地址或个人媒体信息的配置文件、日志、截图发布到公开仓库。

## 常见问题

- **媒体库按钮显示搜索而不是播放**：确认服务器已启用、API Key 有效，并在设置中同步索引；列表页也会对屏幕附近的影片按需查询。
- **Jellyfin 详情链接无法打开**：先在媒体库设置中测试连接并确认服务器地址可从当前浏览器访问。
- **预告片提示「DMM 拒绝了请求」**：这是 DMM 侧限流或需要 Cookie，不是该番号没有片源；等几分钟重试，或改用其它网络出口。
- **预告片提示「已找到片源但全部播放失败」**：片源地址是对的，通常被防盗链（Referer）或地区限制挡住，可在源站打开再试。
- **页面滚动发涩**：在「设置 → 外观与显示」打开「低特效模式」，或系统开启「减少动态效果」。
- **更新后界面没有变化**：在 Tampermonkey 中确认脚本版本已更新，然后刷新 JAVDB 页面。

## 本仓库的改动与自动化验证

仓库内置零依赖静态安全门禁、回归单元测试与 GitHub Actions CI（`.github/workflows/ci.yml`），每次提交都会自动校验 `JavdbFusion.user.js` 与 `115Fusion.user.js`：

```bash
# 1. 语法 + 元数据 + CSS 模板求值 + 安全红线门禁（零依赖）
node tools/pw/lint-userscript.js

# 2. 双脚本沙箱回归单元测试（零依赖）
node tools/pw/test-unit.js

# 3. 完整 ESLint 检查（需安装 tools/pw 依赖）
npm --prefix tools/pw run lint
```

历史优化与测试报告归档在 `docs/reports/`：

| 文档 | 内容 |
|---|---|
| [`docs/reports/OPTIMIZATION-REPORT.md`](docs/reports/OPTIMIZATION-REPORT.md) | 性能 / 可读性 / 排布的实测与优化 |
| [`docs/reports/OPTIMIZATION-PHASE2.md`](docs/reports/OPTIMIZATION-PHASE2.md) | 预告片画质、详情页页签、磁力聚合、115 整理 |
| [`docs/reports/OPTIMIZATION-PHASE3.md`](docs/reports/OPTIMIZATION-PHASE3.md) | 重复请求去重、预告片解析诊断 |
| [`docs/reports/DEBUG-REPORT-2026-11.md`](docs/reports/DEBUG-REPORT-2026-11.md) | 2026-11 静态审计 + 动态复现（短评导航 / 预告片多路 / 磁力聚合 / 可读性） |
| [`docs/reports/FULL-TEST-REPORT-2026-11-12.md`](docs/reports/FULL-TEST-REPORT-2026-11-12.md) | 登录态全量测试 + 115 推送专项 + 压力/性能报告 |
| [`docs/reports/JavdbFusion_修改备忘.md`](docs/reports/JavdbFusion_修改备忘.md) | 早期 Trace 实测与修改备忘 |
| [`tools/pw/README-live.md`](tools/pw/README-live.md) | Playwright + GM 垫片动态自检（`live-check.js` / `review-mock.js`） |
| [`tools/pw/`](tools/pw/) | 静态体检、单元测试、ESLint 配置与 Playwright 动态验证套件 |

## 致谢

本脚本整合并改编了多个上游项目的代码与思路，具体来源及作者请以脚本头部和仓库中的来源说明为准。各部分版权与许可依其上游项目声明执行。

## 许可

脚本头部标注 MIT。涉及的上游代码仍受其各自许可与版权声明约束。
