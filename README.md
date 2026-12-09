# CET-6 词汇冲刺 Hub (`cet6-sync-hub`)

面向英语六级冲刺（2026-12-12 15:00，目标 450+）的核心高频词突击网页应用，支持闪卡、词汇列表、词性测验、故事剧场、PWA 离线缓存及跨端 LWW 实时同步。

## 快速运行

### 本机 / 局域网（Node 18+）
- Windows：双击 `start-windows.bat`
- 命令行：`node server.js`（默认端口 `3456`），浏览器访问 `http://localhost:3456`
- 手机在同一 Wi-Fi 下扫描页面右上角「📱 手机扫码同步」二维码（或访问终端输出的局域网 IP）即可互联。

## 永久公网部署（推荐，手机随时打开）

### 方式 1：GitHub Pages（最省事，免费永久 HTTPS）
将 `public/` 目录内容发布至 GitHub Pages 分支即可使用。内置 `ntfy.sh` SSE 实时双端同步 + 二维码全量快照，无需配置后端服务器。

### 方式 2：Cloudflare Pages（含永久 KV 云端房间）
1. 在 Cloudflare Pages 控制台选择 **Upload assets** 上传包含 `public/` 内容（根目录须含 `_worker.js`、`_routes.json`、`index.html`、`styles.css`、`app.js`、`data.js`、`qrcode.js`、`sw.js`、`manifest.json`）的压缩包。
2. 在 **Settings → Bindings** 添加 KV Namespace 绑定，变量名设为 `CET6_SYNC_KV`，然后重新部署。

### 方式 3：Vercel（含 Upstash KV）
1. 通过 Vercel CLI 或 `vercel.com/drop` 部署工程根目录。
2. 配置环境变量 `KV_REST_API_URL` 与 `KV_REST_API_TOKEN`。

## 测试

```bash
node -c server.js public/app.js public/data.js public/qrcode.js public/sw.js
node tests/sync.test.js
```
