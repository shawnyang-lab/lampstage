# 创境 Lampstage：Expert 可用性复核与后续处理

核对日期：2026-10-13。
原排查单：`C:/Users/boss0/WorkBuddy/2026-10-13-16-13-32/LAMPSTAGE_专家可用性排查单_20261013.md`。

## 当前结论

**公网 Expert 链路当前不可用。** 应用曾完成部署和服务器侧验收，不能替代当前公网、WorkBuddy 会话和实际素材工作流的验收。用户在本次复核中明确确认：**lampstage.com 没有 ICP 备案号**。

产品是「创境内容创作专家 + Lampstage API 平台」。验收入口是 WorkBuddy Expert，不是已移除的网页创作工作台；本次素材是童装创作素材，不能以旧灯具样例替代。

## 1. 已独立复现：腾讯云拦截响应

本机使用 `curl.exe --noproxy '*'`，不经过环境变量代理：

- HTTP `/api/v1/health` 返回 `302`，Location 为 `https://dnspod.qcloud.com/static/webblock.html?d=lampstage.com`。
- 固定域名解析到 `<OLD_GZ_SERVER_IP>` 后，同一 HTTP 请求仍返回该拦截页。
- HTTPS 在取得 HTTP 响应之前连接重置。

结合用户确认的无备案状态，现象符合腾讯云备案拦截。

已用**同一 IP、只换 Host 头**的对照实验把触发条件定位到决定性证据（本机 `curl.exe --noproxy '*'`）：

| Host 头取值 | 结果 |
|---|---|
| `<OLD_GZ_SERVER_IP>` | **308** → `https://<OLD_GZ_SERVER_IP>/api/v1/health`（Caddy 自己的重定向，应用正常） |
| `lampstage.com` | **302** → `https://dnspod.qcloud.com/static/webblock.html?d=lampstage.com` |
| `www.lampstage.com` | **302** → 同页，`d=www.lampstage.com` |
| `example.com`（完全无关域名） | **302** → 同页，`d=example.com` |
| 不设 Host（默认取 IP） | **308**（同第 1 行） |

结论：拦截由 **Host 头里"有没有域名"** 触发，**与是哪个域名无关**；拦截发生在 **Caddy 之前**（第 1 行能拿到 Caddy 的 308，说明应用与网关都正常）。

资源侧核对已完成：地域 **`ap-guangzhou`**，实例 **`ins-fhi35otk`**，80/443 由 `docker-proxy` 正常监听；在服务器本机请求 `http://<OLD_GZ_SERVER_IP>/api/v1/health` 返回 `308`（Host 是 IP，不触发拦截）。

保留中国大陆部署时，按腾讯云流程办理首次备案。放行条件不是"Host 里的域名是否已备案"这个抽象属性，而是"**该域名是否已在腾讯云完成接入备案、并指向该 IP**" —— 由 `Host: example.com` 同样被拦可以推出：把另一个已备案域名解析过来（接入商不是腾讯云、或未做腾讯云接入）**大概率仍然被拦**。

可解除路径实际只有三条：

1. 在腾讯云为 `lampstage.com` 完成首次备案 + 腾讯云接入；
2. 迁到境外地域（成本见下段）；
3. 直接用 IP 访问（放弃域名；Caddy 自动 HTTPS 与按域名的站点配置失效，仅适合内部临时验证，不适合作为 Expert 对外入口）。

**另需确认的合规前置**：本平台向用户收费（体验包 / 标准包 / 大包），按《互联网信息服务管理办法》属于典型的**经营性互联网信息服务**，通常需要 **ICP 经营许可证（增值电信业务经营许可证）**，而非仅 ICP 备案；该许可要求企业主体、注册资本与专业人员等条件，周期显著长于备案。此项须由用户结合主体资质与业务模式确认，本复核不构成法律意见。

**若选择路径 2（境外部署）**，应先提供完整迁移方案供选择：应用与 Worker、数据库连接、存储访问、域名、回退和费用。当前数据库使用 `10.0.1.12` 私网地址，不能假定新地域的服务器可直接访问。此复核不构成购买资源、迁移或改 DNS 的授权。

依据：腾讯云 [网站/APP 阻断相关](https://cloud.tencent.com/document/faq/243/20220)、[接入备案相关](https://cloud.tencent.com/document/faq/243/43878)。

## 2. MCP 配置存在，信任状态仍需客户端证据

已只输出非敏感配置状态，核实本机 `.workbuddy/mcp.json` 中存在 `lampstage`：

- `type=streamable-http`；URL 为 `https://lampstage.com/api/mcp`。
- `disabled=false`，timeout 为 90000。
- Bearer 鉴权头存在且非空；未输出密钥，也未据此声称密钥有效。

`reconnect_plugin` 不支持自定义 MCP、内置插件列表未出现 lampstage，均不足以单独证明用户尚未信任它。网络恢复后，应检查 WorkBuddy 自定义 MCP 总开关、连接器的启用/授权状态，以及当前会话是否实际完成 `initialize` 与 `tools/list`。以会话能调用工具为验收证据。

依据：[WorkBuddy 自定义连接器说明](https://www.codebuddy.cn/docs/workbuddy/From-Beginner-to-Expert-Guide/Function-Description/Connector)。

## 3. 本地素材上传：是入参缺口，不是功能缺口

服务端 `apps/web/lib/mcp-tools.ts` 和包内 `scripts/lampstage-http.mjs` 的 `upload_asset` 都只接受 `source_url`；下载器拒绝本地路径、`file:`、`data:` 和私网地址。

不能用 base64 塞进 JSON 代替：`apps/web/app/api/mcp/route.ts:28` 有 `readLimitedBody(request, 2 * 1024 * 1024)` —— **MCP 请求体硬上限 2 MiB**，base64 膨胀 4/3，实际可用二进制约 1.5 MiB，连一张 5 MiB 的图片都过不去，更不用说 150 MiB 的视频。这是硬限制，不是推测。

认证 REST 上传能力已经存在：

- `POST /api/v1/assets`：multipart `file`，图片，最多 5 MiB。
- `POST /api/v1/video-assets`：multipart `file`，视频，最多 150 MiB，私有视频存储。

**订正：这不是"功能缺口"，是"入参缺口"** —— multipart 上传在两层里**各自都已经实现**：

| 层 | 位置 | 现状 |
|---|---|---|
| 服务端 MCP 工具 | `apps/web/lib/mcp-tools.ts:52-55` | 已把下载到的字节装进 `new FormData()`，内部 POST 到 `/assets` / `/video-assets` |
| 本地桥接脚本 | `workbuddy-expert/lampstage-creative-expert/scripts/lampstage-http.mjs:90-93` | 已经 `const form = new FormData(); form.set("file", new Blob([Buffer.concat(chunks)], …))`，再 `callApi("/assets" \| "/video-assets", { method: "POST", body: form })` |

所以真实工作量是：在 `uploadAsset()` 里给 `checkedUrl(args.source_url)` 加一个**并列分支** —— `source_path` 存在时走 `fs.createReadStream` 读本地文件，跳过 URL / DNS / 重定向校验（那些校验是为**远端拉取**设计的，本地读文件不需要），然后复用后面同一段 `FormData` 代码；schema 加一个可选字段。**不需要新增服务端能力。**

关键前提：`lampstage-http.mjs` 是**在用户本机运行**的桥接脚本，所以它能读 `C:/...`；远程 MCP 服务器不能 —— 这一点原判断是对的，保留。

图片素材的私密性另需量化（**现有图片上传走公开资产存储**，不能把宝宝或人物素材的该路径描述为私有上传）：`apps/web/lib/storage.ts:76` 写入时带 `CacheControl: "public, max-age=31536000, immutable"`，key 形如 `${userId}/${uuid}.ext`（`app/api/v1/assets/route.ts:32`）。即**私密性依赖"私有桶 + 不可猜的 key"，不依赖服务端闸门；URL 一旦泄漏，一年内无法失效**。若不可接受，图片也需要一条 `privateWrite` 路径 —— 这属于需要拍板的产品取舍，不建议用公开图床作为默认接入方式。

## 4. 原排查单遗漏的创作契约限制

- **时长**：输入参考片 16.30 秒；`apps/web/lib/video/media.ts:44` 的准备流程仅接受 4–15 秒（`if (info.duration < 4 || info.duration > 15) throw`）。文件可能上传成功，但准备阶段会拒绝。需由用户选择合适片段，或另行扩展并验证时长支持；不能静默截去结尾。
- **人物锚点**：当前视频任务只有一个 `product_asset_id`，没有多个独立人物锚点的接口字段和处理链（`apps/web/lib/mcp-tools.ts:18` 的 `create_video_job` schema 只有 `source_asset_id` + `product_asset_id`）。不能宣称商品图、宝宝锚点、成年女性锚点都已作为独立参考锁定。人物方案与该能力扩展须单独落实。
- **准备阶段费用**：`prepare_video_job` 会生成首尾参考图，**确定**产生图片模型费用（每段 2 张，`apps/web/lib/video/processor.ts:94`；按当前分段时间线一段成片最多 3 段 = 6 张），并非只有最终 `render_video_job` 才产生费用。受控实测应覆盖准备与渲染两阶段预算。
- **交付分辨率口径不一致**：能力接口声明 `resolution: "768P"`（`apps/web/lib/video/types.ts:60`），送生成时也写死 `768P`（`apps/web/lib/video/hypit-runner.ts:134`），但 `apps/web/lib/video/media.ts:105` 交付校验的是 **`720×1280`**。即**按 768P 生成、按 720×1280 交付**。这直接影响 Expert 对客户的能力声明与验收口径，须在对外文案上对齐。

## 5. 原排查单需要订正的推论

1. 完整 HTTP 302 不能仅凭格式定位响应来自应用进程；链路中的网关也能返回 302。当前关键证据已更新为 §1 的 **Host 头对照实验**（`Host: <IP>` 得 308 证明应用正常，`Host: <任意域名>` 得拦截页证明与具体域名无关）；"用户确认无备案"是旁证，不是关键证据 —— 它无法区分"lampstage.com 单独没备案"和"该 IP 上所有域名都被拦"。
2. 「境内境外都打不开就不是拦截」不成立；入口侧拦截可以影响两边。但**出口对照本身是不必要的** —— 由 §1 的 Host 头对照即可定性，不需要境外出口；控制台侧也已核对（见 §1）。
3. 10 月 8 日 Downloads 中的成品对应先前本地验收，不能证明 10 月 13 日切到腾讯云的公网 MCP 链路以前已打通。
4. **Cloudflare/CDN 代理前置：从"未验证"升级为"默认配置下已证伪"** —— CF 回源时 Host 头仍是 `lampstage.com`，源站照样被拦。严格讲 CF 的 Origin Rules 可以把回源 Host 改写成 IP 从而绕过，但代价是 Caddy 不再按域名路由、自动 HTTPS 与站点配置全部失效，那等于"放弃域名、直接暴露 IP"，不是修复。

## 6. 视频链路当前不产生任何用户侧扣费（本次核查新增）

全仓（含 `apps/`、`scripts/`、`.mjs`，排除 `node_modules` 与 `.next`）搜索 `consumeCredits`，**唯一调用点是 `apps/web/lib/generation.ts:754`，即图片生成路径**；`refundCredits` 只在 `lib/generation.ts:944` 与 `scripts/local-recovery.ts:18`。

| 环节 | 是否扣灯币 |
|---|---|
| 图片生成 | 扣（`lib/generation.ts:754`） |
| 视频 `prepare`（生成首尾参考图，真实调用图片模型） | **不扣** |
| 视频 `render`（调用 H3，真实调用视频模型） | **不扣**（`app/api/v1/video-jobs/[id]/render/route.ts:39` 只返回 `estimated_coins`，不落账） |
| `apps/web/lib/video/*.ts` 全目录 | 全文**零** `credit` 匹配 |

影响：

1. §4「准备阶段费用」的结论要加重 —— prepare 阶段**确定**产生成本，且当前由服务商全额承担、不进用户灯币。
2. 定价方案里的"视频 N 灯币/条"目前**是一张价目表，不是一条扣费链路**。要让"计费有利润"成立，`prepare` 与 `render` 两条扣费都必须补上（视频还须按 `segmentTimeline()` 算出的段数"先算后扣"，否则会出现"用 4 秒短片换 15 秒长片"的套利）。
3. §7 验收流程第 4 步的"预算"目前只有**服务商成本**这一层，用户侧灯币扣减在这一步还测不出来。
4. 风险方向是**泄漏型而非亏损型**：用户反复调用 `prepare` 会直接烧服务商成本而不扣用户的币。补扣费之前，建议先给 `prepare` 加频率限制。

## 7. 按当前产品流程验收

1. 确定备案或完整部署迁移路线，恢复公网 HTTPS；从实际 WorkBuddy 所在环境验证 health。
2. WorkBuddy 当前会话实际列出并调用 MCP 工具。
3. 验证本地素材上传、账户归属与预期访问权限，取得可复用 asset_id。
4. 解决视频时长与人物参考输入的契约，再确定一次受控测试的输入与预算。
5. Expert 创建项目、准备参考帧、用户审核、确认渲染，完成后查询、预览及下载结果。

本次复核没有上传创作素材、调用付费模型、变更生产配置或开始迁移。
