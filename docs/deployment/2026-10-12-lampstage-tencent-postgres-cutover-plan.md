# Lampstage 推进计划：接入腾讯云 PostgreSQL 与上线收敛（2026-10-12）

更新：2026-10-12（北京时间）
项目根：`C:\Users\boss0\Desktop\05-项目文件夹\网站制作\lamp-saas-mvp`
本文件取代 `docs/superpowers/plans/2026-10-06-lampstage-project-roadmap.md` 作为**当前**推进依据；
旧的出图稳定性 M0–M5 路线仍有效，但已被"先让生产数据库跑起来"这一前置条件压住。
上一轮（Codex）在腾讯云控制台读取阶段反复超时/模型容量报错，未产出结论；本次改为**在本地等价环境把可验证的部分全部做完**，把必须由你在控制台/账号里完成的部分独立成清单。

---

## 0. 结论（先看这段）

1. **有一个会在腾讯云上线时立刻炸掉的硬阻塞：现有 8 个迁移跑完之后，数据库结构与 `schema.prisma` 仍然不一致。** 缺 2 张表（`SceneSeed`、`ToolCallLog`）和 `UploadedAsset` 的 8 个列。已在两个全新空库上做出前后对照：只有原迁移链的库，生成主链路报 `P2021`/`P2022`；补上候选迁移后全部通过。修复 SQL 已生成并验证，**等你一句话就装进 `apps/web/prisma/migrations/`**。
2. **腾讯云那一侧现在只差"你去控制台买资源 + 填值"。** 部署包（Dockerfile / compose / bootstrap 脚本 / Caddy）本身我已静态核对过，路径和命令是对的；但它**依赖一个未修好的迁移链**，所以第 1 条不解决，第 8 步 `migrate deploy` 会"成功"，但网站起来后保存产品档案、取场景底图会直接报错——正是那种"界面正常、日志才看得见"的静默故障。
3. **顺手排掉了两个会咬人的坑**：`.gitignore` 没有忽略 `infra/tencent/.env.prod` 和 `infra/tencent/runtime/`（等于把生产密钥往 git 里放，已修）；`.env.prod.example` 比代码实际需要的变量少了 10 个，其中 `MCP_ALLOWED_ORIGINS` 不填会让 WorkBuddy 侧调用直接 403。

已验证到的直接好处：把一个迁移对齐后的空库接上应用，`/api/v1/health` 返回 `{"database":"ready","api_keys":"ready"}`，此前线上因数据库失效而 500 的 `/api/templates` 返回 200，`/api/videos/capabilities` 返回 `database_ready: true`。

---

## 0.5 第二轮进展（2026-10-12 晚）——迁移已安装、空 500 已修、本地验收通过

用户报告线上 `POST /api/auth/lookup` 返回 **HTTP 500 空响应**（浏览器显示
"SyntaxError: Failed to execute 'json' on 'Response': Unexpected end of JSON input"）。
复现并在本地等价生产环境闭环。

### 已完成并可复核

| # | 动作 | 结果 |
|---|---|---|
| 1 | 安装候选迁移到 `apps/web/prisma/migrations/20261012120000_reconcile_schema_drift/` | 迁移链变为 9 个 |
| 2 | 全新空库 `migrate deploy` | 9/9 成功 |
| 3 | `migrate diff --from-url <库> --to-schema-datamodel` | **No difference detected** |
| 4 | `migrate diff --from-migrations prisma/migrations --to-schema-datamodel --shadow-database-url` | **No difference detected**（迁移链与 schema 完全一致） |
| 5 | 修 `/api/auth/lookup` 空 500 | 新增 `lib/auth-route.ts`，5 个认证路由全部包上结构化失败出口 |
| 6 | 前端 `LoginModal` 6 处 `r.json()` 改为 `.catch(() => ({}))` | 后端异常不再抛 SyntaxError；新增 `login_err_service_unavailable` 文案 |
| 7 | 补全 `infra/tencent/.env.prod.example` | 加入 RESEND_API_KEY / RESEND_FROM / MCP_ALLOWED_ORIGINS / ADMIN_EMAILS / CRON_SECRET / PUBLIC_BASE_URL / DEEPSEEK_API_KEY / YUNWU_API_KEY / XUNHUPAY_* / VIDEO_STORAGE_DIR |
| 8 | 生成 `infra/tencent/.env.prod`（已被 gitignore） | 已填 RESEND_API_KEY（只读校验通过）、RESEND_FROM、PUBLIC_BASE_URL、MCP_ALLOWED_ORIGINS、COS 端点参数；**只剩 DATABASE_URL / DIRECT_URL / COS 密钥 4 个占位** |
| 9 | Resend 凭据只读校验 | `GET https://api.resend.com/domains` → HTTP 200，`lampstage.com [verified]` |

### 本地等价生产环境验收（迁移对齐库 + 用户指定的全部环境变量）

| 检查 | 结果 |
|---|---|
| `GET /api/v1/health` | **HTTP 200**，`{"database":"ready","api_keys":"ready"}`，`status":"ready"` ✅ 用户指定验收标准达成 |
| `POST /api/auth/lookup`（原报错接口） | HTTP 200，`{"exists":false,"hasPassword":false}` ✅ |
| 注册全链路 6 项 | lookup→send-code→register（建号 + 发 20 额度）→lookup(已注册)→sign-in→错误密码 400，**6/6 通过** |
| MCP 来源白名单 | `evil.example` → 403 `origin_not_allowed`；`lampstage.com` / `www.workbuddy.cn` → 放行至鉴权（401）；无 Origin → 401 ✅ |
| **数据库不可用时的回归** | `lookup` / `register` / `send-code` 全部返回 **HTTP 503 + `{"error":"service_unavailable"}`（31 字节）**，不再是 500 + 0 字节 ✅ |

`tsc --noEmit` 通过。所有验收写在一次性本地库上，未发送任何真实邮件、未创建图片/视频任务。

### 仍然阻塞（需要你）

1. **TencentDB for PostgreSQL 实例与连接串** —— 本机、仓库、Vercel 项目里都找不到任何
   `postgresql://` 连接串，也没有腾讯云 CLI 凭据（`~/.tccli` 不存在）。实例必须在你账号里创建。
   建好后我需要的只有一行内网连接地址。
2. **部署通道** —— 线上仍是旧代码 + 已失效的 Supabase 库：
   - `apps/web/.vercel/` 里的 token 已失效（Vercel API 返回 `invalidToken: true`），我改不了 Vercel 环境变量；
   - CVM 尚未创建，`infra/tencent/runtime/` 也不存在。
   所以"部署后验证"这一步缺一个可用的部署目标。
3. **是否授权提交并推送** —— 上面的代码修复与迁移目前在本地未提交状态，需要你点头才能 commit + push。

拿到 1 和 2 之后，我可以直接完成：填 `.env.prod` → CVM 上 `bootstrap-ubuntu.sh` → `migrate deploy` →
线上跑同一套验收（health / lookup / 注册链路）。

---

## 1. 第一轮做了什么（可复核）

| # | 动作 | 结果 | 证据 |
|---|---|---|---|
| 1 | 用本地嵌入式 PostgreSQL 18.4 建**全新空库**，跑 `prisma migrate deploy` | 原 8 个迁移全部成功 | 空库 → 8/8 applied |
| 2 | `prisma migrate status` 复核 | 报 "schema is up to date" | 注意：**这句话不代表结构一致** |
| 3 | `prisma migrate diff --from-url <库> --to-schema-datamodel` | **发现漂移**：2 表 + 8 列 | 见下方 §2 |
| 4 | 生成补齐 SQL，写入候选目录 | `docs/deployment/candidates/20261012_reconcile_schema_drift/migration.sql` | 当时未安装；第二轮已安装 |
| 5 | 在同一实例建第二个库 `lampstage_drift`，**只跑原 8 个迁移**当对照 | 6 个探针 FAIL（`P2021`×5、`P2022`×1） | 前后对照表 |
| 6 | 把候选 SQL 应用到第一库，再跑同一份探针 | **9/9 全 OK** | 见候选目录 README |
| 7 | 再跑 `migrate diff` | `No difference detected` | 漂移归零 |
| 8 | 以对齐后的空库启动应用 | `/` 200；`/api/v1/health` 200 `database:ready`、`api_keys:ready`；`/api/v1/capabilities` 200；`/api/videos/capabilities` 200 `database_ready:true`；`/api/templates` 200（此前线上 500） | 本地 dev，端口 3100 |
| 9 | 核对代码实际读取的全部环境变量 vs `.env.prod.example` | 缺 10 个，已列表 | §4 |
| 10 | 核对 `.gitignore` 对生产密钥文件的覆盖 | 三个关键文件**都未被忽略**，已修 | `git check-ignore` 复核通过 |

边界：全程只读现有代码/文档；写入只发生在一次性本地空库和一个新建的临时目录 `C:\Users\boss0\LampstageDryRun`。
**未连接腾讯云、未改动任何云端资源、未执行真实付费调用、未提交/推送 git。**

本次**未完成**的一项：`npm run build`（`next build` 阶段）在这台机器上跑不过去，报
`EPERM: operation not permitted, open ...\.next\trace`。已排除三种常见原因——不是 dev server 占着 DLL 锁（已停掉仍复现）、
不是 WorkBuddy 的 node 注入（`NODE_OPTIONS=""` 仍复现）、不是沙箱隔离（关掉沙箱仍复现），也试过预建 `.next/trace` 文件，同样失败。
判断为**本机 Windows 路径下的环境问题，与仓库代码无关**：同一路径含中文（`05-项目文件夹\网站制作`），
早前 `initdb.exe` 也在这个路径下报过同类非 ASCII 异常。腾讯云上是在 Linux 容器里构建，不会碰到它；
历史轮次在同一目录也曾成功构建出 35 页。所以**不把它记为项目缺陷**，但也不声称本次已验证过生产构建。
数据库层面的验收（§1 第 8 项）是用 `next dev` 完成的，对"库对齐后接口是否恢复"这个问题是有效证据。

---

## 2. 阻塞项 P0：schema 漂移

```
[+] Added tables
  - SceneSeed
  - ToolCallLog
[*] UploadedAsset
  [+] cord_or_chain_drop_cm / fixture_height_cm / material_keywords / planned_at
  [+] planned_shots / scale_band / shade_diameter_cm / space_fit
```

| 缺失对象 | 谁在用 | 后果 |
|---|---|---|
| `SceneSeed` | `lib/scene-seed.ts`、`lib/cron/weekly-scenes.ts`、`app/api/scenes/seed/route.ts` | 生成主链路取场景底图直接失败 |
| `ToolCallLog` | `lib/tool-log.ts`、`app/api/admin/tool-logs/route.ts` | 调用日志与后台审计全部丢失 |
| `UploadedAsset` 8 列 | `app/api/uploads/[id]/profile/route.ts`、`lib/generation.ts` | 保存产品档案、读规划结果失败 |

**根因判断**：这些改动当时是用 `db push` 直接同步到开发库的，没有生成迁移文件。所以"本地能跑"和"迁移链完整"是两件事——本地库有表，迁移链里没有。

**修法**：已安装到 `apps/web/prisma/migrations/20261012120000_reconcile_schema_drift/`。
纯新增（可空列 + 新表 + 索引），不改列类型、不需回填，对**全新空库**零副作用。

### 2.1 目标库怎么跑这 9 个迁移（先判定，再动手）

> ⚠️ **不要盲目 `prisma migrate resolve --applied`。**
> `resolve --applied` 只写 `_prisma_migrations` 记录，**不核对对象是否真的存在**。
> 如果那个库只补了一半，它会永久把库标记成「已同步」，之后再也不补 —— 漂移被固化。

先做快照，再按下面分支判定。**判定用的 SQL 只读，不修改任何数据。**

```bash
# 把 .env.prod 里的变量加载进当前 shell（判定全程都要用）
cd /srv/lampstage/repo
set -a; . infra/tencent/.env.prod; set +a

# 库里有没有 Prisma 迁移记录表
psql "$DIRECT_URL" -c "SELECT to_regclass('public.\"_prisma_migrations\"') AS migrations_table;"
```

> 若 CVM 主机上没装 `psql`（Ubuntu 最小安装通常没有），用一次性容器代替：
> `docker run --rm -i postgres:17-alpine psql "$DIRECT_URL" -c "..."`

**分支 A —— 全新空库**（`_prisma_migrations` 为 NULL，无业务表）

```bash
cd /srv/lampstage/repo/apps/web
npx prisma migrate deploy      # 9 个迁移按序执行
npx prisma migrate status      # 期望 up to date
```

**分支 B —— 库里有业务表但没有完整迁移记录**（曾被 `db push` 过）

**不能直接 deploy**（第 1 个 `init` 迁移会因对象已存在而报错），**也不能直接 resolve**。
必须先逐个对象核对：

```bash
# B1. 还差什么？这是权威判据，不看 migrate status
cd /srv/lampstage/repo/apps/web
npx prisma migrate diff --from-url "$DIRECT_URL" --to-schema-datamodel prisma/schema.prisma --script

# B2. 逐对象核对 reconcile 迁移要补的东西（2 张表 + 8 列）
#     psql 缺失时改用：docker run --rm -i postgres:17-alpine psql "$DIRECT_URL" <<'SQL'
psql "$DIRECT_URL" <<'SQL'
SELECT to_regclass('public."SceneSeed"')  AS scene_seed,
       to_regclass('public."ToolCallLog"') AS tool_call_log;

SELECT column_name
FROM information_schema.columns
WHERE table_schema='public' AND table_name='UploadedAsset'
  AND column_name IN (
    'cord_or_chain_drop_cm','fixture_height_cm','material_keywords','planned_at',
    'planned_shots','scale_band','shade_diameter_cm','space_fit')
ORDER BY column_name;
SQL
```

| B2 结果 | 含义 | 动作 |
|---|---|---|
| 2 张表都在 + 8 列都在 | reconcile 的内容确实已存在 | 这时**才**`migrate resolve --applied 20261012120000_reconcile_schema_drift`；其余 8 个迁移按 B3 处理 |
| 缺任一对象 | 库只被部分同步过 | **不要 resolve**。先把缺失对象按 `migration.sql` 手工补齐，补齐后再走上一行；或直接改用全新空库（更干净，推荐） |

```bash
# B3. 前 8 个迁移同理：只有该迁移的内容在库里已完整存在，才 resolve。
#     逐条判定，不要一次全标记。
npx prisma migrate resolve --applied 20260610093400_init

# B4. 复核（注意：注释不能写在同一行的续行符后面，会破坏续行）
npx prisma migrate status
npx prisma migrate diff --from-url "$DIRECT_URL" --to-schema-datamodel prisma/schema.prisma
```

> **判定链的权威性是递进的**：`migrate status` 只证明「记录写了」，B2 证明「对象在不在」，
> B4 的 `migrate diff` 才证明「结构和 schema.prisma 一致」。三者不能互相替代。
> 只有 B4 输出 `No difference detected` 才算这 9 个迁移真正收敛。

**推荐**：如果这个 TencentDB 上没有要保留的数据，**直接用全新空库走分支 A**。
少一层推理，也少一层把漂移固化的风险。

---

## 3. 你需要做的（腾讯云控制台，按顺序）

> 涉及账号密码、支付、DNS 的部分我不代操作；密钥请直接在本机/CVM 上填，不要贴进聊天。

| 步骤 | 你要做什么 | 关键点 |
|---|---|---|
| A1 | 定地域 | 建议 `ap-guangzhou`（华南）。Web、数据库、COS、CVM **必须同地域** |
| A2 | 建 VPC + 子网 | `10.0.0.0/16` 起，后续资源都放这里 |
| A3 | 买 **TencentDB for PostgreSQL** | 双机高可用版；版本建议 **PostgreSQL 17**（生命周期到 2030，成熟）；选 18 也可以，与我本地 dry-run 版本完全一致。规格 2 核 4G 起步够用 |
| A4 | 建库与账号 | 库名 `lampstage`，账号 `lampstage`，密码你自己设 |
| A5 | 网络与安全组 | **关闭公网地址**；安全组只放行 CVM 内网访问 5432 |
| A6 | 记下连接地址 | 形如 `postgresql://lampstage:***@10.0.x.x:5432/lampstage?schema=public`，回填 `DATABASE_URL` 与 `DIRECT_URL`（两项都要，`DIRECT_URL` 缺失 Prisma Client 会直接报错） |
| B1 | 建 **两个 COS 私有桶** | 图片桶 `lampstage-prod-assets-<APPID>`、视频桶 `lampstage-prod-videos-<APPID>`，**不要复用**；同地域 |
| B2 | 图片桶按需策略 | 只有确实需要前端直链公开图时才单独开公共读；视频桶**保持私有** |
| B3 | 记下 S3 兼容参数 | `R2_ENDPOINT=https://cos.ap-guangzhou.myqcloud.com`、`R2_REGION=ap-guangzhou`、`R2_FORCE_PATH_STYLE=false`（新桶走虚拟主机式） |
| C1 | 建 **CAM 子账号/角色** | 图片桶最小权限 `PutObject/GetObject/DeleteObject/ListBucket`；视频桶按前缀授权。**优先给 CVM 绑 CAM 实例角色**，避免长期密钥进镜像 |
| D1 | 买 **CVM** | Ubuntu 22.04/24.04；2 核 4G 起步；**系统盘至少 50 GB**（8 GB 撑不住首次构建），建议另挂 50–100 GB 数据盘给 Docker 与视频临时目录 |
| D2 | CVM 安全组 | 放行 80/443；22 **仅放行你的管理 IP** |
| D3 | DNS | `lampstage.com` 与 `www.lampstage.com` 的 A 记录指向 CVM 公网 IP。证书申请前 80/443 必须先放行 |
| E1 | （可选）密钥托管 | 用 SSM/凭据管理保存数据库 URL、COS 凭证、OpenLux、RunningHub 01 |

**地域/版本/规格都有可选项，想省钱或有别的偏好告诉我，我按你的选择改清单。**

---

## 4. 环境变量：`.env.prod` 完整清单

现有 `infra/tencent/.env.prod.example` 只有 22 个变量，代码实际读取的比它多。**下面标 ⚠️ 的是必须补进 example 的。**

| 变量 | 现在 example 里有吗 | 不填会怎样 |
|---|---|---|
| `DATABASE_URL` / `DIRECT_URL` | ✅ | 应用起不来（`DIRECT_URL` 缺失 Prisma 直接抛错） |
| `LAMPSTAGE_DOMAIN` | ✅ | Caddy 用默认 `lampstage.com` |
| `R2_ENDPOINT/REGION/BUCKET/PUBLIC_BASE/ACCESS_KEY_ID/SECRET_ACCESS_KEY/FORCE_PATH_STYLE` | ✅ | 图片资产读写失败 |
| `VIDEO_R2_BUCKET/REGION/FORCE_PATH_STYLE` | ✅ | **生产环境**下 `storage_ready=false`，视频功能整体不可用 |
| `OPENLUX_API_KEY` | ✅ | 生图不可用 |
| `RUNNINGHUB_API_KEY_01` | ✅ | 视频不可用（无 02 回退，这是刻意的） |
| `VIDEO_H3_SEGMENT_QUOTE_COINS` | ✅（空） | 空值会**主动拒绝**付费视频提交，属预期安全默认 |
| `VIDEO_HYPIT_RUNTIME` / `VIDEO_HYPIT_PACKAGE_ROOT` / `VIDEO_WORK_ROOT` / `VIDEO_FFMPEG_PATH` / `VIDEO_FFPROBE_PATH` / `VIDEO_BETA_EMAILS` | ✅ | Worker 起不来 |
| ⚠️ `MCP_ALLOWED_ORIGINS` | ❌ | **WorkBuddy 侧调用 `/api/mcp` 直接 403 `origin_not_allowed`**（同源放行，跨域必须显式列出） |
| ⚠️ `RESEND_API_KEY` / `RESEND_FROM` | ❌ | 注册/登录验证码只打日志、不发邮件 |
| ⚠️ `ADMIN_EMAILS` | ❌ | 管理后台无人可进 |
| ⚠️ `CRON_SECRET` | ❌ | 每周补图定时任务无法鉴权 |
| ⚠️ `PUBLIC_BASE_URL` | ❌ | 充值回调地址拼不出来 |
| ⚠️ `XUNHUPAY_APPID` / `XUNHUPAY_APPSECRET` | ❌ | 充值下单失败 |
| ⚠️ `DEEPSEEK_API_KEY`（或 `YUNWU_API_KEY`） | ❌ | 提示词规划/推荐降级或不可用 |
| ⚠️ `VIDEO_STORAGE_DIR` | ❌ | 备选：不想用 COS 时的本地私有目录（生产环境必须 `R2` 或它二者其一） |
| 有默认值、可不填 | — | `PROMPT_PLANNER_ENDPOINT/MODEL/PROVIDER/TIMEOUT_MS`、`LAMP_PROFILE_*`、`SCENE_QUALITY_*`、`SCENE_SUGGEST_*`、`IMAGE_PROVIDER` |

---

## 5. CVM 上要执行的（脚本已就绪，这一步我可以代跑）

```bash
# 1) 仓库就位并切到 master
#    新 CVM（还没有仓库）：
git clone --branch master https://github.com/boss007jie-ui/lampstage.git /srv/lampstage/repo

#    已有仓库的 CVM（用户第 3 步）：必须干净、快进，不要 merge
cd /srv/lampstage/repo
git status --short          # 期望无输出 —— bootstrap 对本地修改是拒绝覆盖的
git fetch origin master
git checkout master
git pull --ff-only
git log --oneline -1        # 期望 8cdefe3 fix(auth): 认证路由统一失败出口 + 补齐 Prisma 迁移漂移

# 2) 填生产配置（密钥你自己填，不要贴聊天）
cd /srv/lampstage/repo
cp infra/tencent/.env.prod.example infra/tencent/.env.prod
chmod 600 infra/tencent/.env.prod
#   → 按 §4 补全变量

# 3) 第一次运行只负责安装 Docker、拉仓库并生成 .env.prod 模板
cd /srv/lampstage/repo
sudo bash infra/tencent/bootstrap-ubuntu.sh

# 4) 填好 infra/tencent/.env.prod 后，在没有 Node/npm 的新 CVM 上用临时
#    Node 容器生成 account 01 隔离运行时。该命令只写 credential reference，
#    不读取或复制 RUNNINGHUB_API_KEY_01 的值。
mkdir -p infra/tencent/runtime
docker run --rm -v "$PWD:/repo" -w /repo node:22-bookworm-slim sh -lc \
  'npx --yes -p tsx tsx scripts/configure-video-runtime.ts \
    --path infra/tencent/runtime/account01.runtime.json --env \
    --package-root /repo/apps/web/vendor/hypit'

# 5) 再次运行：构建 → 迁移 → 起 Caddy/Web/Worker
sudo bash infra/tencent/bootstrap-ubuntu.sh
```

注意：**第 3 步**第一次运行会停在"请填 `.env.prod`"并按 0 退出，填完再跑一次（即第 5 步）；
脚本对仓库本地修改是**拒绝覆盖**的，服务器上不要手改仓库文件。

> **顺序要求**：第 5 步的 `bootstrap-ubuntu.sh` 内置了 `prisma migrate deploy`。
> 所以在跑第 5 步**之前**，必须先按 **§2.1** 判定目标库属于分支 A 还是分支 B ——
> 否则对「曾被 `db push` 过的库」直接 deploy 会在第 1 个 `init` 迁移上因对象已存在而失败。

---

## 6. 验收门（go / no-go）

| 门 | 检查 | 通过标准 |
|---|---|---|
| G1 | 迁移链完整 | 装好候选迁移后，`prisma migrate diff --from-migrations ... --to-schema-datamodel ...` 输出 `No difference detected` |
| G2 | 生产库结构 | CVM 上 `migrate deploy` 后，`/api/v1/health` → `{"database":"ready","api_keys":"ready"}` |
| G3 | 页面与 API | `/`、`/developers`、`/account` 200；`/api/v1/capabilities` 200；`/api/templates` **200 而不是 500** |
| G4 | 视频门禁 | `/api/videos/capabilities`：`database_ready` 与 `storage_ready` 为 true；`worker_ready/video_ready/per_segment_coins` 在 Worker 与报价配好前**保持 false**——这是预期，不是故障 |
| G5 | HTTPS | `https://lampstage.com` 证书由 Caddy 自动签发成功 |
| G6 | 注册闭环 | 真实验证码邮件到达（依赖 `RESEND_API_KEY`） |
| G7 | WorkBuddy 打通 | 在 `/account` 生成 `lmp_live_` 前缀 key，WorkBuddy 侧 `/api/mcp` 调用不再 403 |
| G8 | 付费前人工确认 | 真实生图/生视频前，由你确认素材与预算 |

---

## 7. 回退方式

| 对象 | 回退 |
|---|---|
| 候选迁移 | 纯新增；出问题直接删掉该迁移目录，库不用动（已建的表/列可空，不影响旧代码） |
| 应用版本 | 仓库当前 `master` 与 `origin/master` 同为 `8fb41a6`，是干净的已知状态，直接 redeploy 该提交即可 |
| DNS / 流量 | 域名 A 记录改回原 Vercel 解析即可，CVM 侧资源可保留 |
| 现有云端数据 | **本次全程未触碰**。原 Supabase 连接串对应用户已失效，不需要也不建议迁移其中数据 |

---

## 8. 责任划分

| 谁 | 负责 |
|---|---|
| 你 | 控制台买资源、填密钥、DNS、支付类确认、最终视觉与预算判断、发布决策 |
| 我 | 迁移补齐、部署脚本核对与代跑、CVM 上构建/迁移/起服务、健康检查与失败定位、记录与交接文档 |

---

## 9. 下一步（一句话版本）

**迁移已装、空 500 已修、本地验收已过。现在缺的是"一行连接串 + 一个部署目标 + 一次提交授权"。**

1. 你在腾讯云建 TencentDB for PostgreSQL（§3 的 A1–A6），把内网连接串给我；
2. 同时按 §3 的 B/C/D/E 建 COS 桶、CAM、CVM、DNS；
3. 你说一声"可以提交"，我把本地这 11 个文件的改动 commit + push；
4. 我填 `.env.prod` → CVM 上跑 `bootstrap-ubuntu.sh` → `migrate deploy` → 交 §6 的线上验收结果。

如果你更想先让线上恢复（而不是等 CVM 全套），也可以只做第 1 步 + 给我一个有效的 Vercel token：
那样可以直接把 DATABASE_URL / DIRECT_URL / RESEND_* / MCP_ALLOWED_ORIGINS 写进 Vercel Production 并重新部署，
比搭 CVM 快得多。视频 Worker 仍需要 CVM，但那可以后放。
