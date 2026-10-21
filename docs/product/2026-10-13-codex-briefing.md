# 给 Codex 的交接简报：Lampstage 项目现状 + 待解问题

日期：2026-10-13 19:46
交接方：WorkBuddy 主开发会话
工作区：`C:/Users/boss0/Desktop/05-项目文件夹/网站制作`
仓库：`lamp-saas-mvp/`（远端 `boss007jie-ui/lampstage`，分支 `master`）

---

## 0. 一句话说清这是什么

**Lampstage（创境）是一个收费的 AI 内容创作 API 平台** —— 图片生成、参考视频复刻、电商文案。
**消费者入口是 WorkBuddy 专家「创境内容创作专家」，不是网页。** 网页端只负责发 API key 和计费。

---

## ⚠️ 1. 你的上下文可能已过期：服务器**不在广州了**

这是本次交接最重要的一节。如果你还认为生产跑在广州 CVM + 托管 TencentDB，请以本节为准。

### 已完成的大迁移：广州 → 中国香港（2026-10-13 18:40 起已上线）

| | 旧（已废弃） | 新（现役） |
|---|---|---|
| 服务器 | 腾讯云 CVM `<OLD_GZ_SERVER_IP>`（`ap-guangzhou-6`） | **腾讯云轻量 `<PROD_SERVER_IP>`**（`ap-hongkong`，锐驰型 2核4G/60G/200Mbps/无限流量） |
| 数据库 | 托管 TencentDB PG 16.15（内网 `10.0.1.12`） | **同机自建容器 `postgres:16-alpine`**，compose 服务名 `db` |
| 域名解析 | Cloudflare A → `<OLD_GZ_SERVER_IP>` | **Cloudflare A → `<PROD_SERVER_IP>`**，保持 **DNS only 灰云** |
| 公网状态 | ❌ 被腾讯云备案拦截 | ✅ HTTPS 正常，Let's Encrypt 证书（至 2027-01-11） |

**为什么迁**：广州那台被腾讯云**备案拦截**。实测（同一 IP，只换 Host 头）：
`Host: <IP>` → **308**（Caddy 自己的重定向，应用是活的）；`Host: lampstage.com` / `www.` / **连 `example.com`** → 全部 **302 到 `dnspod.qcloud.com/static/webblock.html`**。拦截发生在 Caddy 之前。

而平台**向用户收费**（体验包/标准包/大包），按《互联网信息服务管理办法》第三条属**经营性互联网信息服务**、第四条实行**许可制度** ⇒ 需要的不是普通 ICP 备案，而是 **ICP 经营许可证**（企业主体 + 注册资本 + 专业人员社保，**40–60 天**）。**选境外部署，理由在合规不在延迟。**

### 关键提交

| commit | 内容 |
|---|---|
| `ad095e5` | 自建 PG 容器替代托管数据库（`docker-compose.yml` +35、`backup-db.sh` +86、`verify-backup.sh` +38） |
| `075ad2f` | MCP 认证修复（详见 §3） |

### 备份体系（自建库的"入场费"，已就位）

- **每日 04:00 CST**：容器内 `pg_dump` → 本地留 14 天 → 上传**私有 COS 桶** `db-backups/` 前缀
- 内建自证：`pg_restore -l | grep -c 'TABLE DATA'`，少于 1 段就中止且**不覆盖异地备份**
- **每月 1 日**恢复演练；logrotate 已配
- 匿名访问备份对象返回 **403**（已验证桶是私有的）

### 生产数据实况（迁移时实测，规模极小）

数据库 **8.5 MB**：`User`=1、`ApiKey`=4、`_prisma_migrations`=9，
而 **`VideoJob`=0、`VideoAsset`=0、`GenerationJob`=0、`SceneSeed`=0、`ToolCallLog`=0**。
两个 COS 桶 **各 0 对象**。
⇒ **没有任何真实业务数据；视频链路一次都没跑过。** 这一条对下面 §4 的决策很关键。

### 运维通道

- `ssh -i ~/.ssh/lampstage_deploy_ed25519 ubuntu@<PROD_SERVER_IP>`
  （`ubuntu` 免密 sudo，**不在 docker 组 ⇒ 一律 `sudo docker`**）
- 仓库 `/srv/lampstage/repo`，运维脚本 `/srv/lampstage/`
- **重新部署用 `/srv/lampstage/redeploy.sh`**（自包含：回滚点 → fetch → 探源 → build → migrate → up → 自证）
- ⚠️ `redeploy.sh` 自证里的 502 是**刚启动的正常现象**，必须**再单独跑一次探针**才算数

### 尚未完成

1. **广州 TencentDB 还没销毁**（可全额退款；已全量备份并演练还原通过，等新库稳定后走退款）
2. 广州 CVM 暂留作对照
3. **WorkBuddy 里的 MCP 连接器还没连通**（§3）
4. **内地→香港延迟晚高峰待复测**（18:10 测：TCP 中位 89ms、ICMP 丢包 30%，但本机有 TUN 代理会干扰测量）

---

## 2. 项目形态与环境事实

- 专家包：`workbuddy-expert/lampstage-creative-expert/` —— **会安装到客户机器上**
- 认证：`Authorization: Bearer lmp_live_...`；SHA-256 存 `ApiKey.key_hash`；校验 `revoked_at`
- MCP 端点：`https://lampstage.com/api/mcp`（streamable-http），暴露 9 个工具
- 视频链路：`prepare`（生成参考帧）→ 用户审核 → `render`（真实调上游渲染）
- ⚠️ **视频链路当前完全不扣灯币**：全仓 `consumeCredits` 唯一调用点是 `lib/generation.ts:754`（图片生成）

---

## 3. 问题一（已修，待验证）：MCP 连接器连不上

**根因**：`/api/mcp` 返回 401 时带了 `WWW-Authenticate: Bearer`（且无 `resource_metadata`），
MCP 客户端据此按授权规范去 `/.well-known/*` 找 OAuth 元数据；这些路径落到应用的 **HTML 404 页**，
客户端拿 `<!DOCTYPE html>` 去 `JSON.parse` 就炸：

```
[MCP-ManagerAuth] failed id=custom-mcp:lampstage
error=HTTP 404: Invalid OAuth error response: SyntaxError: Unexpected token '<'
```

**真正的原因（没配 API Key）被彻底掩盖。**

**修法（`075ad2f`）**：401 不再发那个头；5 条 well-known 路径改返回 **JSON 404**
（经 `next.config.mjs` rewrite，因为 Next.js 对 `app/.well-known/` 点开头目录支持不可靠）。

**已上线并验证**：`health` ready、401 无 `WWW-Authenticate`、4 条 well-known 返回 `application/json`。

**⚠️ 但有一层还没验证**：用户本机原本有**两条注册路径**——
① 手工写在 `~/.workbuddy/mcp.json` 的条目（注册成 `custom-mcp:lampstage`，走标准 OAuth 发现）；
② 专家包 `.mcp.json` 用 `dependencies.mcpServers` + `x-workbuddy.auth` 声明的连接器（应弹 token 表单）。
**客户机器上只有 ②。** ① 已从本机清除，② 尚未验证通过。

---

## 4. 问题二（**需要你一起想的**）：对外信息防火墙 —— 别让客户看到我们的技术栈

### 用户的诉求（原话）

> 经 Hypit 提交付费渲染（走 RunningHub Minimax H3）。希望你可以从后台把这些内容藏起来，
> 而不是客户随便一问就把家底都交了。因为我们这个东西是用来卖钱的，不能说客户一问你用什么工具，
> 就把所有工具都和盘托出。得要有一道防火墙，不能让客户知道我们到底用了些啥，
> 笼统地表达一下就可以了，给一些堂而皇之的说法。

### 已完成的侦察

**🔴 最严重的泄漏不在服务端，在专家包** —— 它会安装到客户机器上，文件客户**可以直接读**：

| 文件 | 现在写的 |
|---|---|
| `skills/video-generation/SKILL.md:10` | `through Hypit's RunningHub Minimax H3 adapter` ← **这是给客户的 AI 读的** |
| `agents/lampstage-creative-expert.md:28` | `submits approved segments through Hypit to RunningHub Minimax H3` |
| `agents/lampstage-creative-expert.md:36` | `Reference-video analysis and H3 rendering` |
| `README.md:8` | `Hypit / RunningHub H3 rendering` |
| `scripts/lampstage-http.mjs:19` | 工具描述 `Submit reviewed reference frames to Hypit and RunningHub Minimax H3` |
| `references/connector-setup.md:12` | `Do not paste Hypit, RunningHub, image-model or language-model provider keys` |
| `references/mcp-contract.md:14` | `Hypit, RunningHub and provider credentials are never shipped` |

**🟠 服务端客户可见字符串**：

| 位置 | 现在写的 |
|---|---|
| `lib/mcp-tools.ts:20` | MCP 工具描述 `Render an approved video through Hypit` ← WorkBuddy 会把工具描述展示给客户 |
| `lib/video/http.ts:36` | 错误 `RunningHub 01 视频服务尚未就绪。` |
| `lib/video/http.ts:54` | 错误 `RunningHub 01 视频连接待配置。` |
| `lib/image-models.ts:3` | 客户显示名 `nano banana 2.1` ← **Google 的模型名** |
| `lib/image-models.ts:4` | 显示名 `image 2.5`，但 `apiModel: "gpt-image-2-c"` ← **OpenAI 的** |

**🟡 成本泄漏**：`lib/video/types.ts:61` 的 `pricing.per_segment_coins` 把**上游 RunningHub 的币数**
直接吐给前端，客户可反推我们的上游成本。

**🟢 内部代码标识符（客户看不到，暂不动）**：`hypit-runner.ts`、`H3_PROVIDER`/`H3_ENDPOINT`、
`vendor/hypit/`、`openlux-images.ts`、`NANO_21_ENDPOINT` 等。

已复核**干净**的：`plugin.json`、`avatars/`、`/api/v1/capabilities`（措辞本来就是平台级的）。

### 我方拟定的措辞方案（待用户拍板）

| 现在 | 建议改为 |
|---|---|
| `Hypit / RunningHub Minimax H3` | **Lampstage 云端渲染管线** / `Lampstage's managed rendering pipeline` |
| MCP 描述 `Render an approved video through Hypit` | `Render an approved video through Lampstage's managed pipeline` |
| `RunningHub 01 视频服务尚未就绪。` | `视频渲染服务尚未就绪。` |
| 显示名 `nano banana 2.1` | **创境·标准画质** / `Lampstage Standard` |
| 显示名 `image 2.5` | **创境·高保真** / `Lampstage High-Fidelity` |
| `RH coin estimate` | `render budget estimate` |

### 我方识别出的三个待决点

1. **模型的 `id` 要不要一起改？** 客户传 `{"image_model": "nano_banana_21"}`，API **原样回显** ——
   **slug 本身就泄漏模型名，只改显示名藏不住**。
   好消息：生产库 `GenerationJob = 0`，**无历史数据，现在改零成本**。我方倾向现在就改。
2. **视频计费脱敏**：`per_segment_coins`（上游币）→ 灯币 `estimated_coins`（与 `render` 已返回口径统一）。
3. **内部代码标识符**：我方倾向单独排期，不混进本次。

---

## 5. 想请你一起想的

1. **泄漏面还有遗漏吗？** 我只扫了 `apps/web/{lib,app}` 与专家包。请你自己在仓库里再扫一遍，
   特别是：**构建产物、错误堆栈、日志、`docs/`、`.env.prod.example`、Prisma schema、测试文件、
   以及任何会随专家包或镜像一起分发出去的东西**。有没有我漏掉的"客户能拿到"的面？
2. **措辞方案有没有更好的？** 用户要的是"堂而皇之的说法"——既不撒谎，又让客户问不出来。
   上面那套（"创境·标准画质"之类）是我临时想的，你觉得有更好的命名策略吗？
   有没有**成体系的对外词汇表**（把内部实现映射到一套平台自有术语）值得建？
   ——顺便：`nano_banana_21` 改名叫什么好？要考虑**客户看得懂、但不指向任何公开模型**。
3. **模型 id 重命名怎么做最稳？** 现在无历史数据是好时机，但请评估：
   改 id 会波及哪些地方（路由校验、DB metadata、`recordedImageModel`、测试、专家包文档、未来的兼容）？
   有没有比"直接改名"更稳的做法？
4. **要不要一道"构建期防火墙"？** 例如加一个 CI 检查 / 测试，扫描客户可见目录里的供应商黑名单
   （`hypit|runninghub|minimax|nano.?banana|gpt-image|openlux|deepseek|...`），
   命中就 fail。这样以后新增代码时不会又漏出去。你认为值得做吗？边界怎么划（哪些目录算"客户可见"）？
5. **成本泄漏怎么处理才不影响体验？** `per_segment_coins` 换成灯币预估后，
   客户在 render 前还能看到费用上限吗？会不会削弱"先审核后付费"那道闸门？

---

## 6. 约束

- **不要修改任何文件**（本次请你只做分析）。沙箱是只读的，请勿尝试写入。
- 仓库里 `docs/` 与 `HANDOFF.md`/`TASKS.md` **刻意未纳入 git 跟踪**，这是有意设计，不是遗漏。
- 结论请尽量**可执行**：给出文件路径 + 具体改法，别停在原则层面。
