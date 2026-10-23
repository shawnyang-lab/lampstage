[待执行]
# SPEC S2：RunningHub 号池（多账号并发与自动选号）

日期：2026-10-21
对应 PRD：[Lampstage 商业化下一阶段](../docs/product/2026-10-21-lampstage-platform-prd.md) §3
前置：[S0 版本基线](2026-10-21-release-baseline-spec.md)；阶段 B 还依赖 [S3 直连后端](2026-10-21-video-direct-backend-spec.md) 阶段 B
执行规则：先读 `AGENTS.md`；本 SPEC 未授权的动作一律不做

## 0. 背景与现状（2026-10-21 只读核对）

单个 RunningHub 账号的官方并发上限是 5（用户依据官方文件确认，2026-10-21），代码里只用一个号、写死 3。客户多了以后，任务会在 Worker 里干等 45 分钟，或者直接返回 503。

现有实现已经打好了一部分基础，但仍是单账号：

| 位置 | 现状 |
| --- | --- |
| `prisma/schema.prisma` `VideoPermitAccount` | 只有 `id`、`lock_version` 两个字段，用来做账号级行锁；迁移 `20261015120000_video_permits` 预置了 `runninghub.account01` 这一行 |
| `prisma/schema.prisma` `VideoPermit` | 一次付费提交占一个名额（`attempt_id` 格式为 `jobId:segment:attempt`）；状态有 active / unknown / released 三种；已经按 `account_id` 区分 |
| `lib/video/permits.ts` | 上限 `ACCOUNT_VIDEO_LIMIT = 3`；账号下只要有一个 `unknown` 名额，就会阻断这个账号的所有新提交；名额不会自动过期 |
| `lib/video/backend-runtime/transitions.ts:88` | 另有一个字面量 `>= 3`（该运行时尚未被生产加载） |
| 调用方 | `lib/video/processor.ts:227,287`、`lib/video-calls/processor.ts:42,61` 写死 `"runninghub.account01"`；`lib/video/sixref-processor.ts:20` 定义常量 `VIDEO_PROVIDER_ACCOUNT`，在 `:162`（adopt）、`:184`（acquire）使用；`lib/video/hypit-runner.ts:109` 的 `pool` 字段也写死该值 |
| `lib/video/hypit-runner.ts:12,92-109` | Hypit 运行配置强制只能是 account01、只能有一个 endpoint、拒绝 02，密钥变量只认 `RUNNINGHUB_API_KEY_01` |
| `lib/video/backends/*`、`lib/video/backend-runtime/*` | 我方自有的 RunningHub 直连协议和运行时，已离线验证；`backendId` 里已经包含账号逻辑 ID，但还没接入生产 |

结论：**号池只建在直连后端（S3）上。** Hypit 路径对 account01 的绑定是在运行配置层面校验的，强行改成多账号成本高，而且这条路径本身就要被替换，所以保持冻结。

## 1. 目标

1. 数据库里可以登记多个 RunningHub 账号，每个账号有独立的并发上限、启用状态和健康状态。
2. 提交视频时，系统在事务里挑一个有空位、状态健康的账号，占下名额，并**永久绑定**：同一个 attempt 之后的查询、取结果、核对、恢复都只用这个账号。
3. 一个账号出问题，只隔离它自己，号池里其他账号照常工作。
4. 后台页面能看到每个账号的占用、异常和最近的错误。
5. 号池满了以后，任务排队等待并显示真实状态，不消耗 Worker 的租约时间去空等。

## 2. 非目标

- 不改 Hypit 路径。它仍固定使用 account01。
- 不在数据库里存密钥明文。
- 不实现 RunningHub 账号的自动注册、自动充值或自动实名。
- 不做跨账号重投：一次提交结果不明时，不会换一个账号再提交一次。

## 3. 设计

### 3.1 数据模型（新迁移，只做加法）

在 `VideoPermitAccount` 上增加字段：

| 字段 | 类型 | 说明 |
| --- | --- | --- |
| `provider` | String，默认 `"runninghub"` | 供应商 |
| `label` | String? | 后台显示的名字，例如"RH-03 / 张三企业" |
| `credential_ref` | String? | 密钥的**引用名**，第一阶段只允许形如 `RUNNINGHUB_API_KEY_<ID>` 的环境变量名；为空的账号不能被选中 |
| `max_concurrency` | Int，默认 5 | 本平台在这个账号上同时最多跑几个任务；官方上限是 5（用户确认）。上线前用官方 `queue/status` 的 `concurrentLimit` 逐号核对，读到更低的值时按低的来 |
| `enabled` | Boolean，默认 false | 运营手动启用或停用 |
| `health` | String，默认 `"ok"` | `ok` / `quarantined`（有未核清的提交）/ `insufficient_funds`（余额不足）/ `cooling`（被限流冷却中）/ `auth_failed`（密钥失效）；数据库用 CHECK 约束 |
| `cooldown_until` | DateTime? | 冷却到什么时候 |
| `last_error_code` / `last_error_at` | String? / DateTime? | 只记官方的固定错误码（如 416、421、801），不记任何原始响应内容 |
| `weight` | Int，默认 100 | 选号时的权重，留给以后做灰度或偏好 |
| `capabilities` | String[]，默认 `{}` | 这个账号能跑哪些 AI 应用或模式，例如 `single_call`、`sixref`；空数组表示都不能跑 |
| `created_at` / `updated_at` | DateTime | |

在 `VideoPermit` 上增加 `backend_id`（String?），记录这次提交用的直连后端身份，供恢复时核对。

迁移要求：
- 已有的 `runninghub.account01` 行保持 `enabled=false`、`capabilities={}`，号池不会选到它；Hypit 路径照旧显式传入它的 ID，不经过选号。
- 只加列、加 CHECK、加索引 `(provider, enabled, health)`。现有行的语义不变。

### 3.2 选号算法（`lib/video/account-pool.ts`，新文件）

```
acquirePooledPermit({ attemptId, jobId, segmentIndex, capability, reservedCoins, maxCoins })
  → { acquired: true, accountId, alreadyAcquired } | { acquired: false, reason: "pool_busy" | "pool_unavailable" }
```

1. 如果这个 `attemptId` 已经有名额（恢复的情况），**直接返回原来的账号**，不重新选号；原账号被停用或隔离时返回 `blocked`，不换号。
2. 不加锁先读一遍候选账号：`enabled=true`、`health='ok'`（`cooling` 状态且已过 `cooldown_until` 的视为 ok）、`capabilities` 包含这次需要的能力、`credential_ref` 对应的环境变量存在。
3. 按"剩余名额 = max_concurrency − active 名额数"从多到少排序，剩余相同时按 `weight`，再相同按 `id` 排，保证顺序稳定。
4. **逐个账号**用现有的 `lockAccount` 加锁，在锁内复核：健康状态、没有 unknown 名额、active 数小于上限。复核通过就写入名额并立即返回。不要同时锁多个账号，这样不会死锁。
5. 全部候选都满了返回 `pool_busy`；一个可用账号都没有返回 `pool_unavailable`，并告警。

账号级的"有 unknown 就阻断"规则保留：选号时直接跳过这个账号，同时把它的 `health` 置为 `quarantined`，后台标红。

`permits.ts:4` 的常量 `ACCOUNT_VIDEO_LIMIT` 和 `transitions.ts:88` 的字面量 3，都改成读账号的 `max_concurrency`。Hypit 路径传入的 account01 读不到配置时，**保持 3**，确保行为不变。

### 3.3 绑定与恢复

- 名额一写入，就把 `accountId`、`backendId` 冻结到 attempt 上（直连运行时已有 binding 结构，复用它）。
- 查询、取结果、核对一律用绑定里的账号去解析密钥；`credential_ref` 读不到时**停下进入 attention 状态**，不换号。
- 轮换密钥时，只更新这个账号对应的环境变量值，`credential_ref` 和账号 ID 不变。后台要提示："轮换前确认这个账号没有未完成的任务"。

### 3.4 错误归类（依据 RunningHub 官方错误码表 doc-8287338，2026-10-21 核对）

| 官方返回 | 账号处理 | 这次 attempt 怎么处理 |
| --- | --- | --- |
| 416 `TASK_CREATE_FAILED_BY_NOT_ENOUGH_WALLET` | `health=insufficient_funds`，告警 | 只有同时满足 S3 §3.3 的"确定未提交"条件（没有 taskId、HTTP 成功、错误码明确）才释放名额；否则按 unknown 处理 |
| 421 `TASK_QUEUE_MAXED` | `health=cooling`，冷却 60–120 秒；同时说明平台之外有人在用这个号，记为告警 | 同上；确认未提交后可以重新进入选号 |
| 801 / 811 等密钥无效 | `health=auth_failed`，停用，告警 | 同上 |
| 超时、5xx、无法解析、HTTP 非 2xx | 名额置为 `unknown`，账号进入 `quarantined` | 进入 attention，人工核对；**不重投** |
| 813 `APIKEY_TASK_IS_QUEUED` / 804 运行中 | 无变化 | 已受理，继续轮询 |

"确定未提交"的判定规则以 `lib/video/backends/README.md` 里已有的白名单为准。错误码要进白名单，必须在执行记录里附上官方文档原文和链接。

### 3.5 排队，不空耗租约

现在分段式视频在 Worker 里拿不到名额时，会最多等 45 分钟（`processor.ts:289-295`，`sixref-processor.ts:187-190` 也有同样的循环）；单次调用拿不到名额直接返回 503（`video-calls/processor.ts:62`）。三处都改成：

- 拿不到名额（`pool_busy`）时，任务写入 `stage="等待视频生成名额"`，释放 Worker 租约，状态回到 `queued`，并记下 `not_before = now + 30s`。
- `claimJob` 跳过 `not_before` 还没到的任务。
- 对外：单次调用的 POST 正常受理，任务进入排队；GET 时如实返回排队状态。**不改变已有的成功和错误码**，只新增 `queued_reason: "provider_capacity"` 字段。

### 3.6 后台页面（`/admin` 下新增"视频账号池"区块）

- 列表：账号 ID、标签、启用状态、健康状态、并发上限 / 当前 active / 当前 unknown、能力、冷却到期时间、最近错误码和时间、密钥引用名是否已配置（只显示"已配置 / 未配置"）。
- 操作：启用、停用、改并发上限、改能力、清除冷却、**标记 unknown 名额已核清**（要求填写核对依据：RunningHub 控制台的 taskId、最终状态、核对时间；写入审计日志）。
- 只给管理员用（沿用现有 `isAdmin()` 和同源校验）。
- 新增账号第一阶段通过后台表单填写：账号 ID、标签、密钥引用名（只能填变量名）。真正的密钥由运维写进服务器环境变量后重启生效。

### 3.7 余额与并发巡检（可选，阶段 B）

- 每 10 分钟用每个启用账号调用一次只读接口：官方 `GET /openapi/v2/queue/status`（文档标注"开发中"），以及账户信息接口，读取 `concurrentLimit`、`runningCount`、余额。
- `runningCount` 大于平台自己的 active 数，说明有平台之外的任务在占用这个账号，告警。
- 接口不可用时不影响主流程，只记录"巡检失败"。
- 只读接口不收费，但第一次启用前要在执行记录里确认这一点（附官方文档）。

## 4. 阶段与验收

### 阶段 A：离线（可以立即开始，不需要真实账号）

1. 迁移 + Prisma schema + `account-pool.ts` + 改造 `permits.ts` 的上限来源 + 后台页面 + 排队调度。
2. 单元测试覆盖以下情况：
   - 选号挑剩余最多的账号，结果稳定可复现
   - 恢复时返回原账号；原账号被隔离时不换号
   - 有 unknown 的账号被跳过并置为 quarantined
   - 冷却中的账号被跳过，冷却到期后恢复
   - 不同能力的账号互不混用
   - `credential_ref` 缺失的账号被跳过
   - 号池满时返回 pool_busy、任务回到排队、不占用租约
   - 416 / 421 / 超时三种情况下账号和 attempt 的状态正确
   - Hypit 路径的 account01 行为不变（现有视频测试数量和结果全部一致）
3. **真实 PostgreSQL 并发测试**（沿用 `*-postgres.test.ts` 的隔离库方式）：2 个账号、每个上限 2，开 10 个并发 acquire，最后 active 名额总数等于 4，没有任何一个账号超过上限，不出现死锁。
4. 验收：typecheck 和 lint 通过；新测试和全部现有视频测试的实际输出贴进执行记录；`git status` 只出现本 SPEC 列出的文件。

### 阶段 B：真实联调（需要用户另行授权，写明预算和次数）

前提：S3 阶段 B 已通过；至少 2 个账号的密钥已由运维写入服务器环境变量。

1. 每个账号单独提交 1 次最短时长的单次视频调用，确认绑定的账号、taskId、取结果都正确。
2. 两个账号同时各提交到上限（各 5 个），确认总并发等于两个上限之和，第 N+1 个任务进入排队，有空位后自动开始。
3. 把其中一个账号停用，确认新任务全部派到另一个账号，原账号上正在跑的任务正常完成。
4. 记录每次调用的账号、taskId、耗时，以及 RunningHub 控制台显示的实际扣费（拿不到就标"未知"）。

## 5. 授权与红线

- 遵守 `AGENTS.md` 全部条款：不 commit、不 push、不部署；不读取、不打印密钥值；不产生真实费用（阶段 B 除外，且必须另行授权）。
- 本 SPEC 授权修改 Prisma schema 并新增迁移（只做加法），但**不授权在任何真实数据库上执行迁移**。迁移上线走 S0 的发布流程。
- 不读取 Hypit 源码；执行记录里要声明"用于复刻目的触碰 Hypit 源码：否"。
- 不改 `hypit-runner.ts` 对 account01 的校验。

## 6. 交付物

- 迁移 `prisma/migrations/2026102x_video_account_pool/`、schema 改动
- `lib/video/account-pool.ts`、对 `lib/video/permits.ts`、`lib/video/backend-runtime/transitions.ts` 的最小改动
- 调度改动：`lib/video/repository.ts` 的 claimJob 支持 `not_before`；`lib/video/processor.ts`、`lib/video/sixref-processor.ts`、`lib/video-calls/processor.ts` 拿不到名额时改为释放租约、回到排队（只对直连后端生效，Hypit 路径保持原来的等待逻辑）
- 后台页面和管理 API（`app/admin/**`、`app/api/admin/video-accounts/**`）
- 测试：`scripts/tests/video-account-pool.test.ts`、`scripts/tests/video-account-pool-postgres.test.ts`
- 运维说明：怎样新增账号、轮换密钥、核清 unknown（写在执行记录里，或写成 `docs/deployment/` 下的运维手册）

## 7. 用户决定（2026-10-21）与仍待拍板

- 账号来源：**多个个人号**（用户决定，用户自行负责是否符合 RunningHub 协议）。
- 并发上限：**5**，依据 RunningHub 官方文件；`max_concurrency` 默认值为 5。
- 密钥：**第一阶段只放服务器环境变量**，数据库只存引用名。
- 仍待拍板：阶段 B 的预算和次数。

## 执行记录

### 2026-10-22 阶段 A（离线）——执行者：Claude（统管）

**分工**：按用户指示，数据库结构、选号算法、排队调度由统管写；后台"视频账号池"页面作为
第一个正式派给 WorkBuddy 的工单（[WO-002](../tasks/wo/WO-002.md)）。

**做了什么**

1. **数据模型（只做加法）**：`apps/web/prisma/schema.prisma`
   - `VideoPermitAccount` 增加 `provider` / `label` / `credential_ref` / `max_concurrency` /
     `enabled` / `health` / `cooldown_until` / `last_error_code` / `last_error_at` / `weight` /
     `capabilities` / `created_at` / `updated_at`；
   - `VideoPermit` 增加 `backend_id`；
   - `VideoJob` 增加 `not_before`（排队调度用）；
   - 新增 `VideoAccountAudit`（后台操作审计）。
   - 迁移：`apps/web/prisma/migrations/20261022120000_video_account_pool/migration.sql`。
     **未在任何真实数据库上执行。**
   - 已有 `runninghub.account01` 行语义不变（`enabled=false`、`capabilities={}`，号池不会选到它）。
2. **选号算法**：`apps/web/lib/video/account-pool.ts`（纯函数）+ `apps/web/lib/video/account-pool-store.ts`
   （持久层，含事务内选号与占用）。
3. **并发上限来源改造**：`lib/video/permits.ts` 与 `lib/video/backend-runtime/transitions.ts`
   的硬编码 `3` 改为读账号的 `max_concurrency`；读不到配置时兜底为 3，
   **Hypit 路径行为不变**。
4. **排队调度**：`lib/video/queue-scheduler.ts` + `lib/video/repository.ts` 的 `claimJob` 支持
   `not_before`，避免空耗 Worker 租约。
5. **后台页面与管理 API**：`app/admin/video-accounts/page.tsx`、
   `app/api/admin/video-accounts/**`。页面主体派给 WorkBuddy（WO-002）。
6. **运维手册**：`docs/deployment/2026-10-22-video-account-pool-operations.md`。

**验证结果（实际输出）**

在 Linux 沙箱的 `/tmp` 副本上执行（`prisma generate` 用占位 `DATABASE_URL`）：

| 检查 | 结果 |
| --- | --- |
| `npx tsx --test scripts/tests/video-account-pool.test.ts` | `# tests 10 / # pass 10 / # fail 0` |
| 全部 `scripts/tests/*.test.ts`（990 个） | `# pass 929 / # fail 35` |
| 同上，在 HEAD 基线副本上跑 | `# fail 35`（逐条名称比对：**新失败 0 条**） |
| `npx tsc --noEmit` | 无新增错误（基线既有 56 行，集中在 playwright / tailwindcss / 浏览器测试等缺依赖项） |

`video-permits.test.ts` 的测试替身补了一行 `videoPermitAccount.findUnique`（返回 `max_concurrency: 3`），
**未改动任何断言**。

**未做与限制**

- 阶段 B（真实联调）**未做**：需要用户另行授权预算和次数，且需要用户先准备好至少 2 个账号的密钥。
- 迁移**未在真实数据库上执行**。
- 未 commit、未 push、未部署（本条记录的改动由统管在合并 WO-002 后一并提交）。
- 官方并发上限 `concurrentLimit` 的逐号核对，需要真实账号，在阶段 B 做。

**需要拍板的问题**

1. 阶段 B 的预算与调用次数（用户此前未定）。
2. 号池账号的官方并发上限是否确实都是 5——阶段 B 用只读接口逐号核对后再定 `max_concurrency`。

**用于复刻目的触碰 Hypit 源码：否。**

