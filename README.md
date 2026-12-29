# JavdbFusion v8.0 & Go Companion v2.0

面向 **JAVDB** 与 **`ltxlib.dpdns.org`** 的全新模块化 **Cinema × Linear Hybrid** 用户脚本套件（`115Fusion.user.js` 已归档至 `archive/115Fusion.user.js`）。

## v8.0 核心升级一览

- **极致瘦身与工程化重构**：由 40,566 行 / 2.2 MB 单体脚本推翻重构为 `src/` 模块化 TypeScript + `esbuild` 构建链，产物 [JavdbFusion.user.js](./JavdbFusion.user.js) 仅 **~5,176 行 / 231.7 KB（体积缩减 89.5%）**，`@connect` 从 84 精简至 31，彻底移除旧 Emby/毛玻璃/液态玻璃/3D 倾斜、自建收藏夹、云同步、Gfriends、PurityFilter、qBittorrent/whatslink、五源磁力聚合等历史包袱。
- **全新视觉系统 · Cinema × Linear Hybrid**：深炭黑 `#0B0C0F` / 暖纸白 `#F7F6F2` 双模自适应、1px 细描边、充裕留白、**零 `backdrop-filter`**、精密语义状态圆点（`● Emby` / `● Jellyfin` / `● 115 播放` / `● LTX` / `★ TOP 250`）。
- **彻底根治 115 漏索引（Go Companion v2.0）**：
  - `pan115/index.go` 主同步切换为 **`type=4&show_dir=0&o=user_ptime&asc=0&limit=1150`** 全局视频流（661 部 1 次请求完成），对无番号文件名反查父目录名补全；
  - 新增后台 **10 分钟增量同步 + 6 小时全量对账**（WebUI `/ui` 可热调整间隔与一键增量/全量触发），单调递增 `indexVersion` 自动失效前端负缓存；
  - 修复 `ListDir` 短页提前截断与 `errNo=20130827` 排序受限（自动回退 `aps.115.com/natsort/files.php`），BFS 遇错重试并保留跳过目录旧条目；
  - `Enqueue` 自动从 `ed2k://` / `magnet:?dn=` 反推番号，推送成功后透传 `cid` 并按 **`4s → 15s → 45s → 120s`** 实时目录核验；
  - 前端负缓存缩短为 **20s**，**详情页（JAVDB + `ltxlib`）未命中时自动穿透 `/api/115/find`**，`ltxlib` 推送后 `6s/18s/45s` 自动复查点亮 `● 115 播放`。
- **完整保留的核心功能**：Emby/Jellyfin 联动、多源预告片（`hls.js` + `GMHlsLoader` + 伴侣秒拖 + IINA 置顶浮窗）、精简磁力工具（复制 + 推 115）、LTX 双源雷达与「只看 LTX」、`ltxlib.dpdns.org` 零污染独立入口、短评真·时间倒序、无限滚动、E3 原标题与可选 Google 译文、E5 默认隐藏式评分筛选漏斗、详情页荣誉金标、唯一 DMM 信息入口、F8 非 VIP 限制绕过、紧凑字幕搜索条。

## 开发与校验命令

```bash
# 安装构建依赖（仅 esbuild + typescript）
npm install

# 类型检查 + 打包 JavdbFusion.user.js + 单元测试 + 安全门禁
npm run ci

# Go 伴侣校验
cd companion && go vet ./... && go test -race ./...
```

## 目录结构

```text
├── src/
│   ├── entry.ts            # 域名硬隔离入口（ltxlib 零执行 JAVDB 代码）
│   ├── shared/             # 统一番号 / GM 存储 / NetScheduler / 安全 DOM / SVG 图标
│   ├── core/               # 防闪烁 / no-referrer / 年龄确认 / F8 非 VIP 绕过
│   ├── styles/             # Cinema × Linear Hybrid 深浅双模 CSS
│   ├── services/           # companion / pan115 / medialib / trailer / ltx-index / reviews
│   ├── javdb/              # 顶栏 / 列表(E2+E5) / 详情(荣誉金标+DMM+E1+E3) / 精简磁力 / 统一设置
│   └── ltxlib/             # ltxlib.dpdns.org 轻量独立适配器
├── tests/                  # esbuild + node:test 自动化单测
├── scripts/                # build.mjs / test.mjs
├── companion/              # Go 伴侣 v2.0（含内嵌 WebUI /ui）
├── archive/                # 已归档的 115Fusion.user.js
└── JavdbFusion.user.js     # 自动构建产物（Tampermonkey 无缝升级）
```
