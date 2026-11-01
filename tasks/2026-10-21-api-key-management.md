[待验收]
# API Key 可重复使用与管理

> 需求对应[主PRD](../docs/product/2026-10-21-lampstage-platform-prd.md) CR06/CR08/CR09。当前页面补充见[C02](2026-10-25-c02-account-spec.md)，执行范围见[SPEC导航](README.md)。下方原批次授权与记录保留，不自动恢复数据库变更或生产操作；重复复制以服务器能力和copyable状态为准，重置不保证启用重复复制。

## 用户目标

账号页生成 API Key 后，用户可以再次复制；每个 Key 支持复制、重置、修改、停用、删除，并可设置名称、调用额度限额、显示已用额度和有效期。

## 授权范围

- 允许修改 `apps/web` API Key 模型、数据库迁移、鉴权、账号页及相关单测。
- 允许新增 `API_KEY_ENCRYPTION_SECRET` 配置说明；密钥值不得写入代码、测试输出、文档或聊天。
- “调用额度”按该 API Key 成功通过 Bearer 鉴权的请求次数统计，页面明确标注为调用次数；平台账户的图片/视频积分仍按现有账户账本结算，不伪造二者相等。
- 停用为可恢复的软停用；删除为永久删除；重置保留同一 Key 名称/限额/有效期但立即使旧密钥失效。

## 设计

服务端继续保存 SHA-256 哈希用于鉴权，并使用 AES-256-GCM 加密保存新生成密钥，只有已登录用户主动点击复制时通过无缓存接口取回。历史只有哈希的 Key 显示为“需重置后可复制”。API 鉴权检查停用、有效期和调用限额；成功鉴权后记录调用次数。所有管理接口按当前用户归属过滤。

## 执行记录

完成后追加改动文件、离线验证、数据库迁移限制、未做的生产迁移和用户验收事项。用于复刻目的触碰 Hypit 源码：否。

### 2026-10-21 执行记录（Claude，接续同日下午未完成的执行者）

**接手时状态**：schema、迁移、`lib/api-key.ts`（加解密与限额鉴权）、创建接口和新测试已有；复制／修改／重置／停用／启用接口不存在，DELETE 仍为软撤销，账号页未改，新测试因缺路由无法运行。用户确认原执行者已停止。改动前已把相关文件原样备份到会话工作目录（不在仓库内）。

**用户在本次拍板的三项**

1. 按 SPEC 修正两个既有测试（见下「测试改动」），每处改动在测试文件内注明原因。
2. 未配置 `API_KEY_ENCRYPTION_SECRET` 时：创建／重置照常成功，只存哈希、`copyable=false`、服务端 `console.warn` 留痕；配置后重置一次即可复制。
3. 原执行者已停，在其成果上继续，不推翻。

**做了什么**

- 接口（全部按当前登录用户 `user_id` 过滤，跨账号一律 404，所有响应 `Cache-Control: no-store, private`）：
  - `GET /api/account/api-keys/[id]`：返回明文供复制；只存哈希的旧 Key 返回 409 `secret_unavailable_reset_required`。
  - `PATCH /api/account/api-keys/[id]`：改名称／调用次数上限／有效期，未提供字段不变；空名、非法上限、过去时间、空请求 400。
  - `DELETE /api/account/api-keys/[id]`：改为**永久删除**，重复删除 404。
  - `POST …/[id]/reset`：换新密钥，旧密钥立即失效；保留名称、上限、有效期、停用状态和**已用次数**（防止重置绕过上限）。
  - `POST …/[id]/deactivate`：可恢复的软停用，重复停用不改首次时间。
  - `POST …/[id]/activate`：恢复启用，遵守每账号 10 个启用中 Key 的上限。
  - 非 GET 请求增加同源 Origin 校验（与 `lib/billing/http.ts` 约定一致），跨源 403 `invalid_origin`。
- `lib/api-key.ts`：新增共享字段校验、`tryEncryptApiKey`／`tryDecryptApiKey` 降级函数；`publicApiKey` 增加 `copyable`、`exhausted` 状态，密文永不下发；鉴权结果 `omit` 掉密文。
  - **鉴权行为调整（重要）**：下午版本对所有 Key 都同步 `updateMany` 计数，计数写入失败即拒绝请求，导致 5 个既有视频 HTTP 测试共 31 项回归（基线对照已确认由此引起）。现改为：**不限次数的 Key** 沿用原有异步写入，不阻塞、不因写入失败拒绝，计数为尽力而为；**有上限的 Key** 才走原子条件更新，并额外比对 `key_hash`，避免重置期间旧密钥的在途请求被计入。
- `lib/mcp-auth.ts`：MCP 握手阶段同样拒绝已过期／次数用完的 Key（只检查、不计数）。每次 MCP 工具调用经 `/api/v1` 恰好计 1 次；`initialize`、`tools/list`、`ping`、`health`、`capabilities` 不计数。
- `prisma/schema.prisma`：`ApiKey.updated_at` 补 `@default(now())`，与迁移 SQL 的 `DEFAULT CURRENT_TIMESTAMP` 一致，避免下次 `migrate dev` 报漂移。迁移 SQL 未改。
- 账号页 `app/account/page.tsx` API 密钥区：创建时可设名称／调用次数上限／有效期；列表显示全部 Key（含停用、过期、次数用完）及状态标签、「已调用 X / 上限 Y 次」、有效期；每个 Key 有复制、修改、重置、停用／启用、删除；重置／停用／删除均二次确认，删除提示可改用停用；明确标注调用次数≠账户余额。剪贴板不可用时把密钥显示出来供手动复制。
- 根 `.env.example` 增加空的 `API_KEY_ENCRYPTION_SECRET=` 占位和说明，未写任何值。

**改了哪些文件**

修改：`apps/web/lib/api-key.ts`、`apps/web/lib/mcp-auth.ts`、`apps/web/app/api/account/api-keys/route.ts`、`apps/web/app/api/account/api-keys/[id]/route.ts`、`apps/web/app/account/page.tsx`、`apps/web/prisma/schema.prisma`（仅 `updated_at` 一行）、`apps/web/scripts/tests/account-api-key-lifecycle.test.ts`、`apps/web/scripts/tests/account-api-key-revoke.test.ts`、`.env.example`、本 SPEC、`PROJECT_CARD.md`（顶部部署状态一行）。
新增：`apps/web/lib/api-key-http.ts`、`apps/web/app/api/account/api-keys/[id]/reset/route.ts`、`…/deactivate/route.ts`、`…/activate/route.ts`。
迁移 `prisma/migrations/20261021140000_api_key_management/migration.sql` 沿用下午版本，未改。

**测试改动（用户已授权，原因逐条）**

- `account-api-key-lifecycle.test.ts`：复制接口断言由「对返回值再解密」改为「返回值即明文 + no-store」——原写法要求客户端自行解密，与 SPEC「主动点击复制时取回」不符。所有写请求补同源 `origin` 头（模拟浏览器真实行为）。新增 5 项：缺加密密钥时降级、跨账号五种操作均 404、非法参数 400、不限次数 Key 在计数写入失败时仍放行、跨源请求 403。
- `account-api-key-revoke.test.ts`：原「DELETE = 软撤销并保留审计行」与 SPEC「删除为永久删除」冲突。原断言语义（重复停用幂等、并发、跨账号 404、未登录 401、停用后鉴权失效且保留行）平移到 `POST /deactivate`；新增 1 项永久删除用例。fixture 补 `update` 存根。

**验证结果（实际输出）**

环境说明：仓库 `node_modules` 为 Windows 版，挂载目录在 Linux 沙箱中极慢；验证在沙箱内的项目副本上进行，依赖另装 Linux 版（排除 playwright、embedded-postgres、tailwind 等），Prisma client 按当前 schema 重新生成。未改动仓库的 `node_modules`。

- `tsc --noEmit`：全项目 50 个错误，**本次改动的文件 0 个**；50 个全部位于 `scripts/agent-local-*`、`tailwind.config.ts` 等，原因是副本中未安装 `playwright`／`tailwindcss`（`TS2307 Cannot find module 'playwright'` 及其连带的 unknown／implicit any）。请在 Windows 上用完整依赖复跑确认。
- ESLint（项目 `.eslintrc.json`）：本次改动／新增的源码与 `account-api-key-revoke.test.ts` 0 问题。`account-api-key-lifecycle.test.ts` 有 2 处 `no-explicit-any`，来自下午版本原有的 fixture（基线同样报错），未顺手改。
- `prisma validate`：`The schema at prisma/schema.prisma is valid`。`migrate diff`（HEAD schema → 当前 schema）生成的 ApiKey 段与迁移 SQL 一致。
- API Key 测试：`account-api-key-lifecycle` **9 pass / 0 fail**；`account-api-key-revoke` **6 pass / 0 fail**。
- 变异检查：临时去掉加密降级、去掉删除的 user_id 过滤后，3 项测试按预期失败；恢复后全部通过。
- 依赖 Bearer 鉴权的回归：`video-lifecycle-http` 10/0、`video-reference-api` 10/0、`video-sixref-api` 11/0、`video-close-http` 5/0、`video-candidate-query` 4/0、`video-controls` 8/0、`provider-usage` 9/0。
- 其余单测（跳过 postgres／browser／integration 类）中 11 个文件有失败：`agent-app-cli`、`agent-image-local-store`、`agent-local-ui-build`、`agent-local-ui-cli`、`agent-model-ledger-locks`、`agent-upload-app-lifecycle`、`agent-upload-app-ui`、`character-library-mcp`、`desktop-model-gateway`、`image-model-selection`、`mcp`。**换回 HEAD 版 `api-key.ts`／`mcp-auth.ts` 后失败项完全相同**，与本次无关：`mcp`／`character-library-mcp` 是 MCP 工具数量断言（"twenty-six tools"）与当前工具清单不一致；`image-model-selection` 缺 `public/` 静态图（副本未复制）；其余为副本缺依赖或需本地运行时。
- 独立只读代码审查一轮：未发现越权或密钥泄露；据审查补了 MCP 过期／限额检查、schema 默认值、同源校验、鉴权结果去密文、重置期间在途请求比对哈希。

**未做与限制**

- **未在任何数据库执行迁移**，未 commit／push／部署，未读取或打印任何密钥，未产生外部费用。
- 未跑浏览器端 UI 实测（本地服务未启动）；账号页只经过类型检查和 Lint。
- ~~10 个启用中 Key 的上限是软限制~~ → 第二轮已改为严格限制。
- ~~次数用完、过期与无效 Key 无法区分~~ → 第二轮已增加 `reason` 字段。
- 不限次数 Key 的 `usage_count` 为尽力而为的异步计数，数据库瞬断时可能少计；有上限的 Key 计数精确。
- 创建时空名称沿用默认 "WorkBuddy"（原行为），修改接口则对空名返回 400。
- 工作区另有 9 个本地未进 HEAD 的迁移（2026-10-15～10-17），上线时需与本迁移一起按顺序处理，见下方上线说明。

**上线顺序与回退（交 WorkBuddy 在腾讯云香港执行，需负责人授权）**

1. 在服务器运行环境配置 `API_KEY_ENCRYPTION_SECRET`（随机长串，只放服务器密钥存储，不进仓库／聊天）。配置后不要更换，否则已保存的密钥都无法复制、需逐个重置。
2. 核对生产库已应用的迁移（`prisma migrate status`），先应用 2026-10-15～10-17 的既有本地迁移（若生产尚未应用），再依次应用 `20261021140000_api_key_management` 与 `20261021150000_api_key_credit_ledger`（第三轮新增）。两个迁移都只新增可空／带默认值的列和索引，对现有 Key 与账本无影响，旧 Key 照常可用。
3. 部署代码，重启 web 与 Worker。
4. 冒烟：`/api/v1/health` 200；账号页能列出旧 Key（显示「需重置后可复制」）；新建一把限 3 次、明日到期的测试 Key，复制、调用 4 次（第 4 次 401）、修改、停用、启用、重置（旧密钥 401）、删除；WorkBuddy 现有连接器的 Key 未受影响。Token 额度（需负责人另行授权真实扣费）：用一把额度 1 的 Key 提交 1 张图片任务应成功，第二次应返回 `reason: api_key_credit_limit_reached` 且余额不变；账号页显示「已用 Token 1 / 1」，账本该条 `api_key_id` 为该 Key。
5. 回退：代码回到上一版本即可，新增列对旧代码无影响，可保留不删；若必须回退 schema，删除这 5 列即可（会丢失次数／上限／有效期设置和可复制密文）。

**需要用户拍板**（2026-10-21 已答复，见下方第二轮）

- 并发下的 10 个上限是否需要改为严格（事务加锁），还是接受软限制。→ 改为严格。
- 是否希望「次数用完／已过期」对 API 调用方返回明确错误码。→ 用户交由执行者决定。
- `mcp`／`character-library-mcp` 测试的工具数量断言与当前 MCP 工具清单不一致，是否核对。→ 已核对，结论见下。

### 2026-10-21 第二轮

**严格上限**：新增 `withActiveKeySlot`（`lib/api-key.ts`），创建与启用都在同一事务内先 `SELECT … FROM "User" … FOR UPDATE` 锁用户行，再计数、再写入；同一用户的并发请求排队执行，不会超过 10 个。写法与 `lib/credits.ts`、`lib/characters/service.ts` 现有用户行锁一致。启用只更新仍处于停用状态的那一把，重复启用不占名额。上一轮「软限制」限制已解除。

**明确错误原因**：新增 `authenticateApiKeyDetailed`，区分 `invalid_api_key`／`api_key_disabled`／`api_key_expired`／`api_key_usage_limit_reached`／`auth_unavailable`；原 `authenticateApiKey` 保留为兼容包装。对外响应的选择：
- 401 时 `error` **仍固定为 `invalid_api_key`**，新增 `reason` 字段和中文 `message` 说明具体原因。原因：已分发的 WorkBuddy 专家包（如 `lampstage-local-video-trial/scripts/api-tools.mjs`）按固定错误码白名单判断，`invalid_api_key` 被视为「受理前拒绝、不会重复扣费」；改用新错误码会让旧包把它当成未知错误。
- 凭据库不可用时由原来的 401 改为 **503 `unavailable`**（同在白名单内），避免数据库瞬断被误报成密钥无效。
- MCP 握手沿用上一轮的 "API key expired"／"API key usage limit reached" 文案。

**MCP 工具数量测试**（只核对，未修改）：`lib/mcp-tools.ts` 当前声明 27 个工具，`mcp.test.ts` 与 `character-library-mcp.test.ts` 仍断言 26 个。与 2026-10-16 生产核验记录（`docs/deployment/2026-10-16-character-library-verification.json`，26 个）逐项对比，唯一新增的是 `close_video_job`，来自 2026-10-16 的视频任务关闭功能（`docs/implementation/2026-10-16-video-task-close.md`、Expert 0.9.0），对应测试 `video-lifecycle-mcp.test.ts` 4/4 通过；Expert 0.10+ 发布说明也已写明远端 27 个工具。结论：**是加了工具后两个旧测试没同步更新，不是功能缺陷**。修正方式是把两处 `26` 改为 `27`（并核对 `slice(-6)` 断言仍成立），按仓库「不为通过而改测试」规则，待用户确认后另行修改。

**第二轮改动文件**：`apps/web/lib/api-key.ts`、`apps/web/lib/public-api.ts`、`apps/web/app/api/account/api-keys/route.ts`、`apps/web/app/api/account/api-keys/[id]/activate/route.ts`、`apps/web/scripts/tests/account-api-key-lifecycle.test.ts`（fixture 支持事务／行锁与新查询条件；新增「严格上限」「失败原因」两项）。

**第二轮验证（实际输出）**：API Key 两个测试 **17 pass / 0 fail**；`video-lifecycle-http` 10/0、`video-reference-api` 10/0、`video-sixref-api` 11/0、`video-close-http` 5/0、`video-candidate-query` 4/0、`video-controls` 8/0、`provider-usage` 9/0、`video-template-mcp` 10/0、`video-quality-mcp` 3/0、`video-lifecycle-mcp` 4/0；tsc 全项目仍为同样 50 个与本次无关的环境错误，本次文件 0 个；ESLint 本次源码 0 问题。行锁只能在真实 PostgreSQL 上验证并发效果，单测仅验证上限逻辑。

### 2026-10-21 第三轮：按 Key 记录 Token 扣费与额度

**用户决定**：「使用量（限额）／已用额度」要按 Token（账户积分）计，图片和视频扣费都要记上是哪把 Key 扣的。调用次数上限保留为第二项可选限制。

**做了什么**

- 数据：`CreditTransaction` 新增可空 `api_key_id`（不设外键，删除 Key 后账本仍可核对）及索引；`ApiKey` 新增 `credit_limit`（可空，Token 额度上限）与 `credits_used`（经该 Key 扣除的净额）。新迁移 `20261021150000_api_key_credit_ledger`，只加列和索引；`prisma migrate diff` 与 schema 一致。历史账本 `api_key_id` 为 NULL，已有 Key 从 0 开始计。
- 记账（`lib/credits.ts`）：`consumeCredits`／`consumeVideoCallCredits` 新增可选归属参数。在已有用户行锁的同一事务中锁 Key 行，超额抛 `ApiKeyCreditLimitError`（继承 `InsufficientCreditsError`，未专门处理的调用方仍按额度不足回滚），否则累加 `credits_used` 并在账本写 `api_key_id`。`refundCredits`／`refundVideoCallCredits` 从原扣费记录取 Key，把实际退款额还给那把 Key（不减到 0 以下），退款账本同样记 `api_key_id`。内测无限额度账户不扣 Key 额度；其他账号的 Key ID 会被忽略。
- 接入点：`POST /api/v1/image-jobs` → `createAndRunGenerationJob({ apiKeyId })`；`POST /api/v1/video-calls` → `createVideoCall(..., { apiKeyId })`。MCP 工具调用经这两个接口，因此也会记到对应 Key。网页工作台（`/api/generation/jobs`）与 Agent 会话（浏览器登录）不经 Key，记为 NULL。退款由原扣费记录推导，后台 Worker 无需知道 Key。
- 对外错误：Key 额度不足时图片返回 409、视频返回 402，`error` 仍为 `insufficient_credits`（已分发专家包视为受理前拒绝、未扣费），新增 `reason: "api_key_credit_limit_reached"` 与中文说明。
- 管理接口与账号页：创建／修改可设「Token 额度」，列表显示「已用 Token X / 额度 Y」及「额度已用完」；说明文字区分 Token 额度与调用次数。

**改动文件**：`prisma/schema.prisma`、新迁移 `prisma/migrations/20261021150000_api_key_credit_ledger/migration.sql`、`lib/credits.ts`、`lib/generation.ts`（参数透传与错误映射）、`lib/video-calls/service.ts`、`lib/video-calls/http.ts`、`lib/public-api.ts`、`lib/api-key.ts`、`app/api/v1/image-jobs/route.ts`、`app/api/v1/video-calls/route.ts`、`app/api/account/api-keys/route.ts`、`app/api/account/api-keys/[id]/route.ts`、`app/account/page.tsx`；新增测试 `scripts/tests/account-api-key-credits.test.ts`。

**验证（实际输出）**：新测试 **8 pass / 0 fail**（扣费归属、超额在改余额前拒绝且兼容旧错误类型、退款归还并防重复、网页扣费不归属、无额度 Key 只受余额约束、跨账号 Key 被忽略、视频扣费／退款、内测账户）；变异检查：去掉超额判断与视频退款归还后 2 项按预期失败，恢复后全部通过。API Key 其余测试 11/0、6/0。扣费相关回归：`video-call-acceptance` 4/0、`video-call-contract` 6/0、`video-call-engine` 9/0、`video-call-ledger` 4/0、`video-call-motion` 2/0、`video-credit-snapshot` 2/0、`agent-image-jobs` 28/0、`agent-image-runtime` 14/0、`agent-image-provider-adapter` 45/0、`recharge-notify` 4/0、`recharge-provider` 11/0，以及第二轮列出的 10 组视频／MCP 测试全部通过；`image-model-selection` 9/1 为已知的副本缺静态图。tsc 仍为同样 50 个环境错误，本次文件 0 个；ESLint 本次文件 0 问题。`*-postgres` 类测试需要真实数据库，未运行——行锁并发与迁移需在真实 PostgreSQL 上验收。

**限制**：
- 旧版 `/api/v1/video-jobs`（准备／渲染）当前本身不扣用户 Token（见 2026-10-13 可用性复核 §6），因此不会出现在 Key 的已用额度中；补上该链路计费时需同样传入 Key。
- `credits_used` 是按 Key 的冗余汇总，账本 `api_key_id` 是明细来源；两者在同一事务中更新。如需对账，可按 `api_key_id` 汇总账本核对。
- 上线需先应用 `20261021140000` 再应用 `20261021150000`。

**与用户原始需求的对照**（用户原话：生成后本用户可反复复制使用；支持复制、重置、修改、停用、删除；可设置名称、使用量（限额），显示已用额度和有效期）：复制、重置、修改、停用、删除、名称、有效期均已实现，另补「启用」以配合停用。「使用量（限额）／已用额度」第三轮已按 Token 实现（Token 额度 + 已用 Token），调用次数上限作为另一项可选限制保留。
