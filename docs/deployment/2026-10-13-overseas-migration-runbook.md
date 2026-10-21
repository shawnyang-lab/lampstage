# 迁境外执行手册（广州 → 中国香港）

编制：2026-10-13。**状态：待执行 —— 缺一台香港服务器。**
配套成本测算：`docs/deployment/2026-10-13-overseas-migration-cost.md`。
数据库备份：`05-项目文件夹/网站制作/lampstage-db-backups/`（已完成并通过恢复演练）。

> **本手册与云厂商无关。** 除 Phase 0（购买）与 Phase 5（DNS）外，Phase 1–4 在**任何**能跑 Docker 的 Ubuntu 22.04/24.04 主机上都一样 —— 部署脚本只用 apt、Docker 官方源和 `git clone`，没有任何腾讯云专有依赖。换厂商只需要换 Phase 0 的采购清单。

---

## Phase 0 · 购买（只有你能做）

### 0.1 厂商可以换吗 —— 可以，但有三条硬约束

**地域比厂商重要。** 换厂商几乎不影响执行（`bootstrap-ubuntu.sh` 只用 apt + Docker 官方源 + `git clone`，是通用的），但下面三条不能破：

| # | 硬约束 | 为什么 | 排除了谁 |
|---|---|---|---|
| 1 | **必须能跑 Docker + docker compose**，有 root/sudo，系统是 **Ubuntu 22.04 / 24.04** | 应用是 `web` + 常驻视频 `worker`（要 ffmpeg）+ `edge`(Caddy) + `db` 四个容器 | ❌ Cloudflare Workers/Pages、Vercel、Netlify 这类 serverless —— 跑不了常驻 worker 和 ffmpeg |
| 2 | **地域选香港**（次选新加坡/东京） | 服务器既要服务内地客户端，又要调**中国境内**的上游 API（RunningHub / DeepSeek / 广州 COS）。放美国/欧洲 → 内地延迟 150ms+，调境内 API 更慢 | ❌ 美西、欧洲、Hetzner 等 |
| 3 | **内地跨境线路质量** | 这是真正的分水岭。同样"香港 2核4G"，不同厂商晚高峰表现能差好几倍 | ⚠️ 见下方对照 |

### 0.2 候选对照

| 厂商 / 产品 | 香港 2核4G | 内地线路 | 备注 |
|---|---|---|---|
| **腾讯云 轻量锐驰型** | ¥95/月 · 60G · 200Mbps · **无限流量** | 官方定位支持内地，明确说**入门型不保障跨境质量** | 当前方案，已有账号 |
| **阿里云 轻量（国际型）** | **¥78/月** · 50G · 200Mbps · **不限流量** | ⚠️ 标称 `BGP_NCO`，**不是**内地优化线路，须实测 | 更便宜，但线路存疑 |
| 阿里云 轻量（30M 版） | ¥67/月 · 80G · 3072GB 流量 | ⚠️ 同上，须实测 | 更便宜，带宽低 |
| AWS / GCP 香港 | 明显更贵 | 需 CloudFront / 专线优化 | 企业级，本负载不值 |
| Vultr / Linode 香港 | 便宜 | ⚠️ 波动大，晚高峰可能很差 | 个人玩具可以，生产慎用 |
| 恒创科技等 IDC | 中档 | 卖点就是 **CN2 直连**，标称内地优化 | 线路可能更好，但 SLA 要自己评 |

> **不做的判断**：我不能替任何厂商的线路背书 —— 同一家不同套餐、不同时段差别都很大。上面只标注「官方怎么定位」与「需实测」，不写推荐结论。

### 0.3 建议：先买一个月最低配实测，再定

符合你一贯的「信任但验证」。验收标准：

| 测什么 | 及格线 | 怎么测 |
|---|---|---|
| 内地 ping | **< 60ms** | 从你深圳的机器 `ping <IP>` |
| **晚高峰**稳定性 | 20:00–23:00 无丢包、带宽不塌 | 这时段跑 `curl -w '%{speed_download}'` 拉个大文件 |
| 能拉 Docker Hub | `docker pull node:22-bookworm-slim` 不超时 | 香港正常直连，应很快 |
| 能到 GitHub | `git clone` 顺畅 | 部署要用 |

四条都过 → 年付。有一条不过 → 换一家，损失只有一个月钱。

**我的倾向**：如果不想折腾，继续用腾讯云锐驰型 —— 线路定位最明确、你有账号、脚本已按它调好。**想省钱就试阿里云 ¥78/月**，但务必先实测晚高峰。**不建议为了省几十块去用没有 SLA 的小厂** —— 这个站要承接付费客户的 API 调用。

---

### 0.4 买什么（以腾讯云轻量为例）

| 项 | 选什么 | 为什么 |
|---|---|---|
| 产品 | **轻量应用服务器** | 比 CVM 便宜约 38%，本负载绰绰有余 |
| 地域 | **中国香港** | 免备案；延迟对国内约 20–60ms |
| 套餐 | **锐驰型** 2核4G / 60G SSD / **200Mbps** / 无限流量 | **¥95/月** |
| 镜像 | **Ubuntu 22.04 LTS** | `bootstrap-ubuntu.sh` 只认 22.04 / 24.04 |
| 登录方式 | **SSH 密钥** | 见下方公钥 |

⚠️ **不要选「入门型」** —— 腾讯云官方明说入门型**不保障跨境（内地↔香港）公网质量**。省十几块钱，换来的是国内访问随机卡顿。

### 创建实例时粘贴这个公钥

```
ssh-ed25519 AAAAC3NzaC1lZDI1NTE5AAAAII76bW9B3o/RHyAgsSNG6BXsc/dpTTLR3Q0RuYUUpyrZ lampstage-deploy-2026-10-13
```

### 防火墙要放行的端口

`22`（SSH）、`80`（ACME 证书挑战 + 跳转）、`443`（HTTPS）。其余全关。

### 买完把这两个信息给我

1. **公网 IP**
2. 确认能否 `ping` 通（我这边会直接试 SSH）

---

## Phase 1 · 新机初始化（我来做）

香港到 `download.docker.com` / `registry-1.docker.io` / `github.com` 都是直连可用的，所以要**显式关掉**那套为国内 CVM 设计的内网镜像探测 —— 它 probe 内网地址会失败，虽然脚本能优雅回退，但显式置空更快也更干净：

```bash
scp -i ~/.ssh/lampstage_deploy_ed25519 infra/tencent/bootstrap-ubuntu.sh ubuntu@<新IP>:/tmp/
ssh ubuntu@<新IP> "sudo DOCKER_REGISTRY_MIRROR= DEBIAN_MIRROR= NPM_REGISTRY= \
  bash /tmp/bootstrap-ubuntu.sh"
```

**预期行为**：脚本会装 Docker、clone 仓库到 `/srv/lampstage/repo`，然后**在第 129 行因找不到 `.env.prod` 而 `exit 0`** —— 这是它的设计（"填好 env 再重跑"）。Phase 2 就是去填它。

---

## Phase 2 · 搬配置与运行时文件（我来做）

这两样**不在 git 里**，必须从广州机手工搬：

| 文件 | 广州位置 | 说明 |
|---|---|---|
| `.env.prod` | `/srv/lampstage/repo/infra/tencent/.env.prod` | root:root 600，3,471 B，全部密钥 |
| `account01.runtime.json` | `.../infra/tencent/runtime/` | **Hypit / RunningHub 账号运行时，丢了视频链路就跑不起来** |
| `account01.runtime.json.account.json` | 同上 | 配对文件，缺一不可 |

搬完**先不改内容**，下一步再改连接串。

---

## Phase 3 · 数据库（我来做）

### 3.1 生成新库密码

用**纯字母数字**的 32 位随机串 —— 避开 URL 百分号编码的坑（项目里踩过：`#` `@` `:` `/` 进连接串会让 URI 解析错位）。

### 3.2 给 `docker-compose.yml` 加 `db` 服务

```yaml
  db:
    image: postgres:16-alpine
    env_file: .env.prod
    environment:
      POSTGRES_USER: lampstage
      POSTGRES_DB: lampstage
      POSTGRES_PASSWORD: ${PG_PASSWORD:?PG_PASSWORD 未设置}
    volumes:
      - pgdata:/var/lib/postgresql/data
    healthcheck:
      test: ["CMD-SHELL", "pg_isready -U lampstage -d lampstage"]
      interval: 5s
      timeout: 5s
      retries: 12
    restart: unless-stopped
    networks: [lampstage]

volumes:
  pgdata:          # ← 新增
```

同时给 `web` / `worker` 加依赖，保证 DB 先就绪：

```yaml
    depends_on:
      db:
        condition: service_healthy
```

⚠️ **版本必须与源库一致**：源库是 **PostgreSQL 16.15**，所以用 `postgres:16-alpine`。用 17/18 还原可能因目录格式差异失败。

### 3.3 改 `.env.prod` 的两个连接串

```
PG_PASSWORD=<3.1 生成的>          # 新增
DATABASE_URL=postgresql://lampstage:<密码>@db:5432/lampstage?schema=public
DIRECT_URL=postgresql://lampstage:<密码>@db:5432/lampstage?schema=public
```

⚠️ **两个必须一起改**。Prisma 配了 `directUrl = env("DIRECT_URL")`，**缺 `DIRECT_URL` 会直接报错**，不是退回默认值。

### 3.4 起 db 容器并还原备份

```bash
docker compose --env-file infra/tencent/.env.prod -f infra/tencent/docker-compose.yml up -d db
# 等 healthy
docker cp lampstage-20261013-174653.dump lampstage-db-tmp:/tmp/d.dump   # 或挂载 backups 目录
pg_restore --no-owner --no-privileges -d 'postgresql://lampstage:<密码>@localhost/lampstage' /tmp/d.dump
```

**还原后必须逐表核对**，期望值：

```
_prisma_migrations = 9    ApiKey = 3     User = 1     VideoWorker = 4
VerificationCode   = 4    Session = 2    CreditTransaction = 1    其余 = 0
User.credit_balance = 20
ApiKey 哈希前缀: a144146e / d2c83989 / a0ddb4be
```

对不上就停下，不要继续。

---

## Phase 4 · 应用起起来，但**先不切 DNS**（我来做）

```bash
sudo bash /srv/lampstage/redeploy.sh
```

**关键**：这一步结束后，**在容器网络内**直接验 web，绕开 Caddy 与 DNS：

```bash
docker compose ... exec edge wget -qO- http://web:3000/api/v1/health
```

期望 `database: ready` + `api_keys: ready`。

**为什么先验这个**：Caddy 要拿证书就必须让 `lampstage.com` 解析到这台新机，而 DNS 一旦切过去就**回不来了**（广州被拦，切回去站点照样不可达）。所以把「应用 + 数据库」这两件事在新机上**内部验通**，DNS 切换那一刻的剩余风险就只剩「证书签发」一件事。

---

## Phase 5 · 切 DNS（只有你能做）

把 `lampstage.com` 与 `www.lampstage.com` 的 A 记录从 `<OLD_GZ_SERVER_IP>` 改成**新 IP**。

- TTL 建议先调到 300s 再切，切换生效快。
- 切换**不会造成损失** —— 广州那边本来就被腾讯云拦着，访问不了。

切完我验证：

| 检查 | 期望 |
|---|---|
| `https://lampstage.com/api/v1/health` | `database: ready`、`api_keys: ready` |
| `POST /api/debug/email` | **404**（不是 403） |
| `GET /debug/email` | **404** |
| `/` `/developers` `/help` `/account` | 200 |
| Caddy 证书 | 由 Let's Encrypt 自动签发，香港无需备案 |

---

## Phase 6 · 销毁广州数据库（你来点，我做前置）

**前置条件（缺一不可）**：

- [ ] Phase 4 容器内 health = ready
- [ ] Phase 5 公网 health = ready，页面正常
- [ ] 备份 dump 在本地与服务器各有一份，SHA256 已核对
- [ ] 新库**已开每日 `pg_dump` 定时备份**（自建库没有自动备份）

**顺序**：先确认新库有每日备份 → 再销毁旧库 → 再走退款。

**广州 CVM 先留着**。它现在承载不了公网访问，但留着它做回退参照与旧数据对照成本很低；等新库跑顺几天、确认没问题，再决定是否释放。

---

## 回退方案（必须承认它的局限）

| 情形 | 回退动作 | 有效吗 |
|---|---|---|
| Phase 4 内部验证不通过（未切 DNS） | 什么都不用做，广州那套原封不动 | ✅ **完全可回退**，这是把 DNS 放在后面做的全部意义 |
| Phase 5 之后发现问题 | DNS 改回 `<OLD_GZ_SERVER_IP>` | ❌ **无效** —— 广州被腾讯云拦着，切回去站点照样打不开 |
| Phase 5 之后发现问题（正解） | 在新机上 `git revert` 或 `redeploy.sh` 回滚镜像 | ✅ 镜像有 `lampstage-web:rollback-<imgid>` 回滚标签，`redeploy.sh` 自动建 |

⇒ **DNS 之后没有"退回广州"这个选项**，只能在新机上往前修。所以 Phase 4 的内部验证是唯一的安全网，**不能跳过**。

---

## 已知需要在切换后另行处理的事（不阻塞切换）

1. **对象存储仍是广州 COS**（环境变量名叫 `R2_*`，实际是 `cos.ap-guangzhou.myqcloud.com`）。
   从香港访问会走跨境公网，出流量按广州价 ¥0.6/GB。**当前两个桶都是 0 对象，所以不紧急。**
   三个后续选项：① 不动（最省事）② 建香港桶（存储 0.156 元/GB/月，出流量 0.75 元/GB）③ 换成 Cloudflare R2（零出流量）—— 变量名本来就是为 R2 设计的。
2. **`R2_*` 变量名与 `lib/storage.ts` 注释的漂移**（注释写"Cloudflare R2"、实际是腾讯云 COS），建议一并修。
3. **视频链路完全不扣费**（`consumeCredits` 唯一调用点是图片生成）—— 见 `2026-10-13-expert-readiness-review.md` §6。
4. **两个 git worktree** `lamp-saas-mvp-c13` / `-c14` 已完成并可移除，等确认。

---

## 我需要的（汇总）

| # | 从你这来 | 用途 |
|---|---|---|
| 1 | 香港实例的**公网 IP** | 执行 Phase 1–4 |
| 2 | 确认已粘贴上方公钥 | SSH 登录 |
| 3 | 确认防火墙放行 22 / 80 / 443 | SSH 与 HTTPS |
| 4 | Phase 5 时改 **DNS A 记录** | 域名切到新机 |
| 5 | 最终确认销毁广州数据库 | 走退款 |

**Phase 1–4 全部我可以自己做，不需要你复述任何终端输出。**

---

## 排错：MCP 连接器在 Expert 会话里不可用

**症状**：专家说工具列表里没有 `lampstage`，`health` / `capabilities` 调不到，授权返回 `outcome: "skipped"`。

**根因**：`~/.workbuddy/mcp.json` 里**有** `lampstage` 的配置，但**配置文件本身不激活** —— 连接器另有一道独立的信任闸门。
三条判据（都可在本机核对）：

| 判据 | 位置 | 现象 |
|---|---|---|
| 连接器状态表 | `~/.workbuddy/connectors/<uid>/connector-states.json` 的 `connectors` | 无 `lampstage`，也无 `custom-mcp:lampstage` |
| 历史连接记录 | 同目录 `connector-states.v3.json` 的 `everConnected` | 不含 lampstage ⇒ **从未连接过** |
| 运行痕迹 | `~/.workbuddy/logs/mcp-runtime/` | 无 `lampstage` 目录 ⇒ **一次都没被拉起过**（对照组：已信任的 `builtin_ardot-*`、`custom-mcp_weixinpay-*` 都有目录） |

> 命名规律：自定义 MCP 在状态里记作 **`custom-mcp:<名字>`**（例如 `custom-mcp:ardot`）。

**修复**（照 WorkBuddy 连接器文档）：

左侧边栏 **「专家·技能·连接器」→「连接器」页签 → 页面右上角「自定义连接器」** → 找到 `lampstage` → **信任 / 添加**。

⚠️ **大概率要在授权弹窗里重新填一次 API Key**：状态文件里有
`headerOverridesBearerStripped: true` 与 `staleManagedAuthHeadersPurged: true`，
说明 WorkBuddy 会**把 Bearer 头从配置文件剥离、改由凭据库管理**，`mcp.json` 里那一行不会被采用。

> `connectors/default/mcp.json` 是**内置市场连接器**清单（27 个，全 `disabled: true`），
> lampstage 不在其中 —— 它是**自定义 MCP**，不是市场连接器，所以不会出现在「已安装连接器」那份列表里。

### 第二个坑：「连接」按钮点了没反应

补齐上面的信任后，`lampstage` 出现在「MCP 服务管理」里、开关也是开的，但显示 **「需要认证」**，点 **「连接」无反应**。

**根因：用户级 `~/.workbuddy/mcp.json` 的条目缺 `x-workbuddy.auth` 声明。**
对比两份配置：

| | 专家包 `.mcp.json` | 用户级 `~/.workbuddy/mcp.json` |
|---|---|---|
| `x-workbuddy.auth` | ✅ 有（`type: token` + `tokenSchema.fields`） | ❌ **缺** |
| `Authorization` | `Bearer ${LAMPSTAGE_API_KEY}` | 写死的 key |

没有 auth 声明，「连接」按钮就不知道该渲染什么表单 ⇒ 静默失败。

**修法**：把专家包的 `x-workbuddy` 块**原样搬到**用户级条目，并把写死的 Bearer 换成占位符
`Bearer ${LAMPSTAGE_API_KEY}`，让凭据库注入。

### 第三个坑：写死的那把 key 可能已被吊销

**判据**：把 `mcp.json` 里的 token 取出来算 `sha256`（与 `lib/api-key.ts` 的 `hashApiKey` 同口径），
拿前 8 位去 `ApiKey.key_hash` 里对号，再看那行的 `revoked_at`。
实测：配置里那把对应 08:11 创建的 key，`revoked_at = 2026-10-13 18:59:27` ⇒ 必然 401。
**注意 `authenticateMcp` 对「key 不存在」和「key 已吊销」返回同一个 `Invalid API key`**，
所以光看 401 分不出是哪种，必须查 `revoked_at`。

**key 从哪来**：库里只有 SHA-256 哈希，读不出明文。站点已上线，去 `https://lampstage.com/account` 新建一把即可。
（`ApiKey` 表里可以同时存在多把；`publicApiKey` 会返回 `key_prefix`，形如 `lmp_live_XXXXXXXX`，便于对号。）

### 第四个坑（最终根因）：「连接」在跑 OAuth，而不是等你填 key

**症状**：`state=unauthorized`，日志里写的是

```
[MCP-ManagerAuth] failed id=custom-mcp:lampstage
error=HTTP 404: Invalid OAuth error response:
       SyntaxError: Unexpected token '<', "<!DOCTYPE "...
```

**链路**：

1. `/api/mcp` 返回 401 时带了 `WWW-Authenticate: Bearer`（且无 `resource_metadata`）
2. MCP 客户端按授权规范去 `/.well-known/*` 寻找 OAuth 元数据
3. 这些路径落到应用的 **HTML 404 页**（`<!DOCTYPE html>`）
4. 客户端拿 HTML 去 `JSON.parse` → 炸
5. **真正的原因（没配 API Key）被彻底掩盖**

**修法**（commit `075ad2f`）：

| 改动 | 位置 |
|---|---|
| 401 不再发 `WWW-Authenticate: Bearer` | `apps/web/app/api/mcp/route.ts` |
| 5 条 OAuth 发现路径返回 **JSON 404** | 新增 `apps/web/app/api/well-known/[...path]/route.ts` |
| rewrite `/.well-known/:path*` → `/api/well-known/:path*` | `apps/web/next.config.mjs` |

⚠️ **Next.js 对点开头的 app 目录（`app/.well-known/`）支持不可靠**，所以走了 rewrite 而不是直接建目录。

**判据**（改完后可复核）：

```bash
# 1. 401 不应再出现 WWW-Authenticate
curl -sD - -o /dev/null -X POST https://lampstage.com/api/mcp -H 'Content-Type: application/json' -d '{}' | grep -i www-authenticate
# 2. well-known 必须是 application/json 而不是 text/html
curl -s -o /dev/null -w '%{content_type}\n' https://lampstage.com/.well-known/oauth-protected-resource
```

### ⚠️ 两条注册路径：本机有两条，客户只有一条

| | ① 本机调试（已清理） | ② 客户走的 |
|---|---|---|
| 来源 | `~/.workbuddy/mcp.json`（手工加的） | 专家包 `.mcp.json` 的 `dependencies.mcpServers` |
| 注册成 | `custom-mcp:lampstage` | 由 `x-workbuddy.auth` 声明的连接器 |
| 认证 | 标准 MCP OAuth 发现 | tokenSchema 表单 |

**客户机器上不会有 `~/.workbuddy/mcp.json` 里的 lampstage 条目。**
验证客户体验时必须先清掉它，否则测的是一条客户走不到的路。已清理，备份见 `mcp.json.bak.*`。
