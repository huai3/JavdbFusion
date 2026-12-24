# javdb-companion

`javdb-companion` 是为 **JavdbFusion** 打造的本机 Go 伴侣服务（100% Go 标准库、零外部依赖），提供：

- **本地 LRU 视频缓存与 Range 流式代理**：加速预告片起播与拖动，支持防盗链 `Referer` 自动补齐
- **防盗链统一代理（`/api/proxy/fetch`）**：内置 SSRF 防护与自动 `Referer` / 桌面 UA
- **115 离线任务队列**：持久化队列、自动去重、Cookie 更新保存与系统通知
- **外部播放器调用**：优先通过 `iina-cli`（回退 `open -a IINA`）或 `mpv` 直接播放本地缓存流或公网 URL

---

## 快速启动（开发 / 手动运行）

要求：Go `>= 1.22`（本机 macOS arm64 / amd64 均可）。

```bash
cd companion
go run .
```

首次启动会自动生成配置文件与随机 64 位十六进制 Token：

- 配置文件：`~/.config/javdb-companion/config.json`（权限 `0600`）
- 缓存目录：`~/.cache/javdb-companion/media`（默认上限 `2048 MB`）
- 默认监听：`http://127.0.0.1:18755`

查看当前 Token（不启动服务）：

```bash
go run . --print-token
```

常用参数与环境变量：

- `--config <path>`：指定配置文件路径
- `--addr <host:port>`：临时覆盖监听地址
- `JF_COMPANION_ADDR`：环境变量覆盖监听地址
- `JF_COMPANION_PROXY`：覆盖上游代理（如 `http://127.0.0.1:7890`；留空则自动继承 `HTTP_PROXY`/`HTTPS_PROXY`）
- `JF_COMPANION_MAX_CACHE_MB`：覆盖最大缓存容量（MB）

---

## macOS 一键开机自启（launchd）

### 安装并启动

```bash
cd companion
./scripts/install-launchd.sh
```

脚本会完成：
1. 编译二进制至 `~/Library/Application Support/javdb-companion/javdb-companion`
2. 写入 `~/Library/LaunchAgents/com.huai.javdb-companion.plist`（`RunAtLoad=true`, `KeepAlive=true`）
3. 使用 `launchctl bootstrap` 加载服务并启动
4. 打印**服务地址**与 **API Token**（日志文件：`~/Library/Logs/javdb-companion.log`）

### 卸载

```bash
cd companion
./scripts/uninstall-launchd.sh
```

卸载只会移除 launchd 服务与二进制，会保留 `~/.config/javdb-companion` 与 `~/.cache/javdb-companion/media`。

---

## 在 JavdbFusion 设置中配置

1. 打开任意 JavDB 页面，进入 **JavdbFusion 设置面板**。
2. 填写：
   - **伴侣服务地址**：`http://127.0.0.1:18755`
   - **API Token**：执行 `~/Library/Application\ Support/javdb-companion/javdb-companion --print-token` 获取（或从安装脚本输出中复制）。
3. 点击健康检查/保存即可。

---

## 安全机制说明

- **默认仅监听回环地址**（`127.0.0.1:18755`），不暴露到局域网或公网。
- **随机 Token 鉴权**：除 `/api/health`（健康检查）与带 HMAC 签名的 `/media/stream` 外，所有 API 均校验请求头 `X-JF-Token`（常量时间比较）。
- **严格 CORS 白名单**：仅放行 `javdb*.com`、`jdforrepam.com`、`115.com`、`*.115.com`、`localhost`、`127.0.0.1`（精确解析 hostname，防止 `evil-javdb.com` 等后缀伪造）。
- **SSRF 防护**：`/api/media/register` 与 `/api/proxy/fetch`（含重定向每一跳）均拒绝内网、回环、链路本地与 ULA 地址。
- **敏感信息保护**：配置文件以 `0600` 原子写入，115 Cookie 绝不写入 stdout/stderr 日志。
- **播放器安全启动**：严格通过 `exec.Command(bin, args...)` 传参，绝不拼接 `sh -c`，并校验 URL 协议仅限 `http`/`https`。
