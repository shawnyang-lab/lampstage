# Lampstage CVM 部署完成报告（2026-10-13）

> 状态：**十步全部完成，站点已上线**；随后又做了两轮安全/一致性修复并已上线（见 §9，HEAD `2d16afa`）。
> 域名 `lampstage.com` / `www.lampstage.com` 已从 Vercel 切到腾讯云 CVM。
> 本文档只记录"当前事实 + 证据 + 待办"，不含任何密钥值。

---

## 1. 部署形态

| 项 | 值 |
|---|---|
| 公网 IP | `<OLD_GZ_SERVER_IP>`（CVM `ins-fh3s0kh`，Ubuntu 22.04.5，2C4G/50G，标准型S5） |
| 内网 IP | `10.0.1.5/24`（网关 `10.0.1.1`，docker0 `172.17.0.1/16`） |
| 仓库路径 | `/srv/lampstage/repo`（分支 `master`，HEAD `04981a7`） |
| 运维脚本 | `/srv/lampstage/`：`fill-env-secrets.sh`、`set-db-url.sh`、`test-db-conn.sh`、`verify-deploy.sh` |
| 容器 | `tencent-web-1`（`lampstage-web:latest`）、`tencent-worker-1`、`tencent-edge-1`（`caddy:2-alpine`） |
| 数据库 | TencentDB PostgreSQL **16.15**，库 `lampstage`，账号 `lampstage_admin`，内网 `10.0.1.12:5432`，**未开 SSL** |
| 对象存储 | COS 广州；公有桶 `lampstage-prod-assets-1257701892`，私有桶 `lampstage-prod-videos-1257701892`；虚拟主机式寻址 |
| 反向代理 | Caddy v2.11.7，站点地址 `lampstage.com` + `www.lampstage.com`，自动 HTTP→HTTPS 308 |
| 邮件 | Resend，`RESEND_FROM = Lampstage <hello@lampstage.com>` |

---

## 2. 十步执行结果

| 步 | 内容 | 结果 |
|---|---|---|
| 1 | 提交认证路由修复 + 迁移漂移补齐 | `8cdefe3`（12 文件） |
| 2 | 库结构判定 | **分支 A（空库）** —— `_prisma_migrations` 不存在，2 表 + 8 列全缺 → 直接 `migrate deploy`，**禁止 `migrate resolve`** |
| 3 | 服务器环境就绪 | Ubuntu 22.04.5 / Docker 29.9.0 / Compose v5.6.0 |
| 4 | 镜像构建 | `lampstage-web:latest`（4.01GB），**333 秒**（改用腾讯内网源后，从 25 分钟超时降到 5.5 分钟） |
| 5 | `.env.prod` 配置 | **33/33 变量齐全**，与 `.env.prod.example` 完全一致 |
| 6 | runtime account01 | `account01.runtime.json` 661B + `.account.json` 185B（不含密钥值） |
| 7 | `bootstrap-ubuntu.sh` | **27 秒**，9 个迁移全部应用，三容器 Started |
| 8 | 部署验收 | ✅ 全绿（见 §3） |
| 9 | DNS 切换 + HTTPS | ✅ 完成（见 §4） |
| 10 | 注册 / API Key / v1 接口 | ✅ 完成（见 §5） |

---

## 3. 第 8 步验收证据

```
① 容器          3/3 Up（web / worker / edge）
② /api/v1/health
   {"ok":true,"service":"lampstage-api","version":"v1","status":"ready",
    "checks":{"database":"ready","api_keys":"ready"}}
③ /api/videos/capabilities
   database_ready/storage_ready/worker_ready/image_ready/video_ready = true
   ready=false，reason="视频费用预估尚未配置。"（VIDEO_H3_SEGMENT_QUOTE_COINS 为空，刻意的安全默认）
```

**COS 真实读写自检：15/15 通过**（`.codex-tmp/cos-selfcheck.cjs`）

覆盖应用真实调用路径：`ListObjectsV2` / `PutObject` / `GetObject` / `DeleteObject` /
`HeadObject`（取 ETag）/ `CopyObject`（带 `CopySourceIfMatch`，对应 `sealPrivateUpload`）/
预签名 GET 生成 + 实取 HTTP 200 / 预签名 PUT 生成 + 实传 HTTP 200。

**认证接口探针：8/8 通过**（`.codex-tmp/auth-probe.cjs`）

原始 bug 确认修复：`POST /api/auth/lookup` → `200 application/json {"exists":false,"hasPassword":false}`，
不再是空 body 500。

**页面与端口**

- 13 个页面路由：`/`、`/developers`、`/help`、`/account`、`/privacy`、`/terms`、`/debug/email` → 200；
  `/workspace`、`/video-workspace`、`/cases`、`/my`、`/admin`、`/credits` → 307（未登录重定向，预期行为）
- `/login`、`/dashboard`、`/pricing` 的 404 属正常 —— 这几个页面**从来不存在**（登录是 `LoginModal` 模态框）
- 安全组 **80 / 443 均已放行**

---

## 4. 第 9 步：DNS 切换与证书

Cloudflare zone `7e115fbdb68c98a0daaf1828bd1b4f42`：

| 记录 | 改前 | 改后 |
|---|---|---|
| `A lampstage.com` | `76.76.21.21`（Vercel） | **`<OLD_GZ_SERVER_IP>`** |
| `CNAME www.lampstage.com` | `cname.vercel-dns.com` | **`lampstage.com`** |

两条都是 **proxied=false（DNS only）**，刻意不开 Cloudflare 代理 —— 否则会干扰 ACME 校验。

**回滚**：记录 id `00480b68b955c4d42538c27ead0436ee`（A）、`378d5578dd08ed0412cc8bdb464ad286`（CNAME），
原始值见 `.codex-tmp/dns-rollback.json`。

**证书**：`lampstage.com` 与 `www.lampstage.com` 均从 Let's Encrypt **生产**端点签发
（issuer = `acme-v02.api.letsencrypt.org-directory`），约 15 秒完成。

**外网实测**：

```
https://lampstage.com/api/v1/health       → status:ready, database:ready, api_keys:ready
https://www.lampstage.com/api/v1/health   → 同上
http://lampstage.com/...                  → 308 + Server: Caddy
apex / www / /developers / api/v1/capabilities / api/templates → 200，ssl_verify_result=0
```

**⚠️ 关键操作顺序**：切完 DNS 立刻 `compose restart edge`。Caddy 在出错时会自动回退到
Let's Encrypt **staging** 端点（设计行为，避免被限流），而重启会重置该退避状态、立刻走生产端点，
否则要等很长的退避间隔。

---

## 5. 第 10 步：注册 → API Key → v1 接口

**注册**（走公网 HTTPS，完整链路）

```
POST https://lampstage.com/api/auth/register
→ 200 {"ok":true,"user_id":"cmv69ezk40002s40kmj6qbjyj","credit_balance":20}
→ Set-Cookie: lamp_session=…; Max-Age=2592000; Secure; HttpOnly; SameSite=lax
```

库侧核对：`User.credit_balance=20`、`password_hash` 前缀 `$2b$10$`、`email_verified` 已写、
`CreditTransaction(grant, amount=20, note=new_user_signup_grant)`、`Session` 到期正好 30 天后、
`VerificationCode.consumed=true`。

**API Key**

```
POST /api/account/api-keys {"name":"WorkBuddy Expert"} → 201，返回 lmp_live_…（52 字符）
库侧：key_hash 为 64 位 sha256，last_used_at 已回写 → 证明密钥被真实匹配
```

**鉴权正反两面**

| 请求 | 结果 |
|---|---|
| `POST /api/v1/assets` 无密钥 | `401 invalid_api_key` |
| 伪造 `lmp_live_…` | `401 invalid_api_key` |
| 有效密钥 | `400 missing_file`（**通过鉴权**，仅缺文件） |
| MCP `Origin: https://www.workbuddy.cn` | `401`（来源放行，仅缺密钥） |
| MCP `Origin: https://evil.example.com` | **`403` 拦截** |

**MCP 端到端**

```
POST /api/mcp  initialize → 200，serverInfo = {name:"lampstage-mcp", version:"1.0.0"}
POST /api/mcp  tools/list → 9 个工具：
  health / capabilities / upload_asset / create_image_job / create_video_job /
  prepare_video_job / render_video_job / get_job / download_output
```

**未创建任何生成任务**（遵守约束）：`generationJob=0`、`outputImage=0`、`videoJob=0`、`videoAsset=0`、
`uploadedAsset=0`。仅 `user=1`、`apiKey=1`、`session=1`、`creditTransaction=1`、`verificationCode=2`。

---

## 6. 接入 WorkBuddy Expert

| 项 | 值 |
|---|---|
| 环境变量名 | `LAMPSTAGE_API_KEY`（`/api/v1/capabilities` 里自报的 `authentication.env`） |
| 值 | `lmp_live_…`，存在 `.codex-tmp/lampstage-api-key.txt`（未跟踪） |
| 测试账号 | `<OWNER_EMAIL>`，临时口令见 `.codex-tmp/test-account-password.txt`（**建议登录后立即改**） |
| MCP 入口 | `https://lampstage.com/api/mcp` |
| 来源白名单 | 已含 apex / www / `www.workbuddy.cn` / `workbuddy.cn` / `staging.workbuddy.cn` |

---

## 7. 待办与已知问题

### 7.1 优先级高 —— ✅ 均已修复并上线（2026-10-13，见 §9）

1. ~~**`POST /api/debug/email` 无任何鉴权**（`apps/web/app/api/debug/email/route.ts`）
   直接调 Resend 给任意 `to` 发信 → 公开的邮件发送入口，可被滥用消耗配额/发垃圾邮件。~~
   **已修复**：生产环境（`NODE_ENV=production`）整体关停，不解析请求体，返回 **404 `not_found`**
   （不是 403，避免暴露"这里曾经有个接口"）。本地/开发环境保留。
   页面 `/debug/email` 同口径关停（`notFound()`），否则等于给这个接口打广告。
2. ~~**邮件文案与实现不一致**：`lib/email.ts` 写「expires in 10 minutes」，但 `lib/auth.ts`
   的 `CODE_TTL_MS = 5 * 60 * 1000`（**5 分钟**）。~~
   **已修复**：`CODE_TTL_MINUTES = 10` 作为唯一来源，`sendVerificationEmail(id, code, ttlMinutes)`
   由调用方传入，文案与实现不再可能漂移。线上 DB 实测新旧记录 `ttl_s` 分别 300 → 600（见 §9）。

### 7.2 优先级中

3. ~~**`yunwu` 路径剔除**~~ **已修复**：5 个调用点全部改走 DeepSeek（新增 `apps/web/lib/deepseek.ts`
   作为唯一配置入口），默认模型 `deepseek-flash`，密钥统一 `DEEPSEEK_API_KEY`。
   原先 `YUNWU_API_KEY` 为空导致的实际后果一并消除（`scene-quality` 恒 `passed:false`、
   `suggest-scenes` throw → 502 等）。注意 `DEEPSEEK_API_KEY` 此前已填（len=35），
   所以这次是**修复了 4 条原本已经坏掉的链路**，不只是"改个默认值"。
4. **`CRON_SECRET` 为空**。`/api/cron/weekly-scenes` 的 `authorized()` 会回退到 `isAdmin()`。
   该链路会烧 OpenLux credits，创建前请确认触发方与鉴权方式。

### 7.3 优先级低

5. `ADMIN_EMAILS` 曾被截断成 `531973620@qq.c`（**已修复**，备份 `.env.prod.bak.adminfix.20261013-130713`）。
   根因是手工录入漏字，`fill-env-secrets.sh` 的 `read -rs` 无长度上限，其余 32 个变量长度均吻合。
6. `fill-env-secrets.sh` 里 `TOTAL=16`，实际只有 **15** 个 prompt（末项显示成 `[15/16]`）。
7. `.env.prod.bak.*` 已积累 **9 个**备份待清理。
8. 工作区与 `.git` 属主混杂（17 个 root 属主文件）。
9. 暂存区仍有 14 项 `workbuddy-expert/**` rename（上一轮遗留，**刻意未提交**）。
10. 生产 CAM 策略 `QcloudCOSDataFullControl` 是全量 COS 权限，建议收窄为限定这两个桶的自定义策略。

---

## 8. 运维速查

```bash
# 变量（只显示是否为空/长度，不显示值）
sudo awk -F= '/^[A-Z0-9_]+=/{v=substr($0,index($0,"=")+1); printf "%-40s %s\n",$1,(length(v)==0?"<空>":"len="length(v))}' \
  /srv/lampstage/repo/infra/tencent/.env.prod | sort

# 部署验收
sudo bash /srv/lampstage/verify-deploy.sh

# 拉取新代码（.git 内有 root 属主文件，必须 sudo；GitHub 偶发 HTTP/2 报错就加 -c http.version=HTTP/1.1）
sudo git -C /srv/lampstage/repo -c http.version=HTTP/1.1 fetch origin
sudo git -C /srv/lampstage/repo merge --ff-only FETCH_HEAD
```

**验证外部连通性必须绕过本机代理**：本机有 `http_proxy=http://127.0.0.1:52533`，
走代理时代理自己解析 DNS，会看到陈旧结果（曾误判 apex 仍是 Vercel）。
用 `curl --noproxy '*'`；注意 Git Bash 里 `NP="--noproxy *"` 会被 glob 展开，必须写成 `--noproxy '*'`。

---

## 9. 第 11–13 步：安全与一致性修复（2026-10-13 晚）

针对 §7.1 / §7.2 的三项，共两个提交，均已上线。

| 提交 | 内容 |
|---|---|
| `1e052c2` | 关停生产 `/api/debug/email`；验证码统一 10 分钟；5 个 LLM 调用点统一 DeepSeek（新增 `lib/deepseek.ts`） |
| `2d16afa` | `/debug/email` **页面**同口径关停（`notFound()`），与接口口径一致 |

### 9.1 部署过程与一次中间失败（重要教训）

1. 第一次部署：改脚本调用 `bootstrap-ubuntu.sh` 前先建回滚点，`bootstrap rc=0`，站点正常。
2. 第二次部署（`2d16afa`）：**`bootstrap rc=128` 失败**。原因是 `bootstrap-ubuntu.sh`
   内部会**再**做一次 `git fetch origin master`（不带 `http.version=HTTP/1.1`），
   而国内 CVM 到 `github.com:443` 很飘 —— 该次实测 **131 秒后 TCP 连接超时**：
   `fatal: unable to access '...': Failed to connect to github.com port 443 after 131059 ms`。
   注意此时**我自己的 fetch 刚刚成功**（HEAD 已到 `2d16afa`），所以是链路抖动而非配置错误。
   失败点在 fetch，**构建根本没开始**，因此旧容器未被触碰、站点无中断 —— 属于安全失败。
3. 处理：改用 `--no-fetch` 跳过抓取（仓库已在正确提交上），直接 build / migrate / up -d，成功。

**教训：不要让一次部署依赖两次 GitHub 抓取。** 已据此重写 `redeploy.sh`（见 §9.3）：
自己抓一次（带重试 + HTTP/1.1），抓完直接做构建，不再调 bootstrap。

### 9.2 验证证据（全部在 CVM 上用 `--resolve lampstage.com:443:127.0.0.1` 本地直连取得）

```
镜像：lampstage-web:latest = 1534ab148a17（本次构建）
容器：web / worker / edge 三容器 Up；web 日志 "✓ Ready in 846ms"，无报错

① POST /api/debug/email  → 404 {"error":"not_found"}      （部署前是 400 {"error":"missing_to"}，即接口活着）
② GET  /debug/email      → 404（Next 错误页 __next_error__） （部署前是 200 的调试表单）
③ GET  /api/v1/health    → status:ready, database:ready, api_keys:ready
④ / /developers /help /account /privacy /terms → 全部 200
⑤ POST /api/mcp (Origin: https://www.workbuddy.cn) → 401 "Bearer API key required"
   （401 而非 403 origin_not_allowed，说明来源白名单仍放行，MCP 入口未被这次改动影响）
```

**验证码 TTL：同一张表里的前后对比**（只读查询 `apps/web/../ttl-check.js` 探针）

| created_at (UTC) | `expires_at - created_at` | 结论 |
|---|---|---|
| 06:33:53 | **599.999 s** | 部署后新记录 → 10 分钟 ✅ |
| 05:45:54 | 300 s | 部署前 → 5 分钟 |
| 05:38:03 | 299.999 s | 部署前 → 5 分钟 |

触发方式：`POST /api/auth/send-code {"identifier":"<OWNER_EMAIL>"}` → `200 {"sent":true}`
（`sent:true` 表示 Resend 真的收下了这封信，邮件链路同时被验证）。
**邮件正文本身未读取**，但 HTML/text 两版文案都由同一个 `ttlMinutes` 参数插值，
而该参数就是 DB 实测为 600s 的那个常量，所以文案为 10 分钟是同一个常量推出的结论。
如需目视确认，看 `<OWNER_EMAIL>` 收到的那封即可。

**DeepSeek 配置冒烟测试**（只打 `api.deepseek.com`，不碰任务表，避免创建生成任务）

```
model=deepseek-flash + thinking:{"type":"disabled"} + max_tokens=64
  → content="pong", completion_tokens=2, finish_reason="stop"
model=deepseek-v4-flash（故意写错的 id）
  → 响应自报 "model":"deepseek-flash"       ← 静默回落坑仍在，别把 *_MODEL 填成别家模型名
GET /models → 只有两个 id：
  deepseek-flash    DeepSeek-V4.1-Flash  input_modalities:[text,image]
  deepseek-v4-pro   DeepSeek-V4-Pro      input_modalities:[text]   ← 不接受图片
```

`deepseek-flash` 必须支持图片输入，因为 `prompt-planner` 会把场景参考图一起送进去；
所以默认模型选它而不是 `deepseek-v4-pro`。

### 9.3 新增运维工具（均在 `/srv/lampstage/`，root 可执行）

| 脚本 | 用途 |
|---|---|
| `redeploy.sh [--no-fetch]` | 通用重新部署：建回滚点 → 抓代码（HTTP/1.1 + 3 次重试）→ 探测内网源 → build → migrate deploy → up -d → 部署后自证。**不再调 bootstrap，避免二次抓取** |
| `deepseek-smoke.sh` | DeepSeek 配置冒烟测试（验证 model id / thinking 关闭 / 列表），不碰数据库 |
| `ttl-check.js` | 只读查询 `VerificationCode` 的 `expires_at - created_at`，核对验证码有效期 |

用法：`sudo bash /srv/lampstage/redeploy.sh 2>&1 | tee /tmp/redeploy.log`

### 9.4 回滚

三个镜像都保留着，按构建顺序：

| tag | 对应 |
|---|---|
| `lampstage-web:rollback-325a452dc2f1` | 本次修复前（`04981a7`，debug 接口仍开放） |
| `lampstage-web:rollback-fa79199b2801` | 只含接口关停 + TTL + DeepSeek（`1e052c2`） |
| `lampstage-web:latest` = `1534ab148a17` | 当前线上（`2d16afa`，含页面关停） |

```bash
cd /srv/lampstage/repo
sudo docker tag lampstage-web:rollback-fa79199b2801 lampstage-web:latest
sudo docker compose --env-file infra/tencent/.env.prod -f infra/tencent/docker-compose.yml \
  up -d --force-recreate web worker
```

### 9.5 残留 / 未验证

- **5 个 DeepSeek 调用点没有端到端跑过**：它们都由「上传素材 / 创建生成任务」触发，
  而本次沿用了"不要先创建图片或视频任务"的约束，所以只做到
  「类型检查 + lint 通过 + 对真实 API 的模型/参数冒烟」，没有真实业务链路验证。
  下轮若要验证，建议在测试账号上走一次「上传一张灯具图 → 场景推荐」，观察
  `ToolCallLog` 里的 planner / 质量校验结果。
- `.env.prod`（CVM 上，root:600）里仍留着一行空的 `YUNWU_API_KEY=` 和一条旧注释
  「YUNWU_API_KEY 是 lamp-detect / lamp-profile 的旧回退路径」。**对运行没有任何影响**
  （代码已不读它），只是文案过期；因为它是 root:600 的生产配置，本轮刻意不改，避免手误。
  仓库里的 `.env.prod.example` 已同步清理干净。
- `CRON_SECRET` 仍为空；`ADMIN_EMAILS` 长度 60（上次截断问题已修）。
- 磁盘：`/` 50G 已用 15G（31%），三个 4GB 镜像共享层，暂不需要清理。
