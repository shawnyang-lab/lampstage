# [待验收] 供应商终态至管理员诊断的信息贯通

日期：2026-11-03（Asia/Shanghai）。唯一实施所有者：Lampstage 网站｜发布与工作区治理（`01a187f7-cf98-7b61-a0d1-23e1fa2f9514`）；统筹负责需求、只读根因复核及最终验收。

## 用户反馈与目标

用户已在真实登录后台确认平台任务 ID 和第三方任务 ID 都可搜索；截图中失败任务为 `failed / reconcile`，但诊断仍显示“证据不足、unverified”。需要确认信息是否从供应商经 worker 和数据库传到管理页面，并修复可复现的后续证据丢失。

## 已核实根因

- 生产只读数据库核对三条截图对应第三方 ID：`2117461910722150401` 为 failed/rev39；`2117462279665713154` 为 completed/rev69；六秒 `2117123519786741761` 为 completed/rev61。
- 失败任务在 11:47:28（GMT+8）已保存 failed，当前尝试 failed，无产物；该终态和截图一致。没有独立失败时间、失败码或失败历史观测，无法追溯具体供应商原因。
- 生产 direct 查询只接受匹配原 taskId 的明确 FAILED；processor 的失败分支调用 finish，finish 会结算失败但不持久化该次失败观测。`adminDiagnosis` 因无独立证据回退“证据不足”。
- completed 可以与未保存独立供应商观测并存，不能因此否定平台产物。历史旧六秒拒收证据继续保留，不覆盖成新生成。
- “最老活跃任务”统计包含 attention；截图对应一条旧待核查任务，没有活动租约，不能解释为 worker 一直生成。
- 客户连接器 get_job 返回 not_found，不能据此认定数据库无记录；该接口有账户归属过滤。已改用授权管理员运维的生产只读事务核查，没有绕过客户接口权限或借用客户密钥。

## 最小实现与文件范围

- `apps/web/lib/video/direct/contracts.ts`：新增可选失败观测字段，兼容历史 JSON，不改 Prisma schema。
- `apps/web/lib/video/direct/processor.ts`、`store.ts`：明确供应商终态且本轮不重试时，将原 taskId 对应的失败时间及白名单原因与原结算同事务保存；未提交/网络未知不得伪装成供应商失败。
- `apps/web/lib/video/admin-operations.ts`：严格绑定当前尝试投影失败观测，历史无证据仍未知。
- `apps/web/app/admin/video-operations/page.tsx`：区分供应商失败、产物拒收及未保存观测；说明未结案计数包含待核查。
- 两份新增专项回归：纯投影与隔离 PostgreSQL 的 worker→持久化→投影。

不改变生成时长、质量门、重试次数、账号路由、费用或权限；不回填历史未知原因。账号池删除已由用户于 2026-11-03 随后明确确认亲自实际验收通过，详见[平台验收记录](2026-11-03-platform-acceptance-audit.md)，与本卡失败诊断候选的上线验收分开记录。

## 验证要求

先观察回归失败，再修复并通过；验证正式类型检查、相关第一方视频/管理专项及隔离数据库测试。真实供应商调用、生产写入、提交推送和部署均不在本卡范围。

## 执行记录

### 归属纠偏与接手要求

本卡已有代码实际由统筹及其临时子代理产生，未交既有网站对话实施；2026-11-03 用户指出违反分工。保留候选和既有验证，不继续由统筹修改运行文件或测试，交网站所有者在明确工作区接收复核。候选未提交/未上线，不能因本地测试通过跳过所有者复核。网站接单与交付分别记录，统筹再更新全局状态。

已实际发送原网站对话，turn `01a19fb5-c837-7fc3-986f-dacba8461b13` 明确接收候选复核/发布准备，先核路径和范围，不上线、不重投。接单不代表已完成复核。候选八文件（网站七份及 Skill manifest）的接手前 SHA/大小在 `.codex-tmp/coordination-20261103/candidate-before-owner-review.json`，网站只接手本卡七份；不得混入 Skill 文件。

### 实现与证据

- 仅在独立工作区 `lamp-saas-mvp-next`、分支 `codex/next-phase-20261103` 修改；起始 HEAD `6b4c2f4eaaa76449a13da6c749cd6f07bfc66b6c`，本候选未提交、未推送、未部署。原工作区不改。
- 按本卡列出的五个运行文件和两份新测试实现。worker 的 status/results 明确失败分支保存白名单原因，store 严格校验原 taskId 和 accepted 绑定，与既有退款/释放名额同事务；已有 completed 观测不得改判失败。
- 管理员投影要求当前绑定和 `singleCall.provider_task_id` 严格匹配，原因/时间有效；缺失或非法 ID、错误 taskId、错误时间、未知原因不得显示明确供应商失败。质量拒收和收取诊断仍优先。
- 后台将 unverified 翻译为“未保存独立供应商观测”；历史失败明确说明“平台已记录失败；供应商终态与细因未留存”，不补造时间或原因。“最老活跃任务”改为“最早未结案任务（含待核查）”，统计和调度逻辑不变。
- 用户截图与生产 SELECT 的交叉证据保存于 [安全投影](../docs/diagnostics/2026-11-03-provider-status-readonly.json)，并更新[平台验收记录](2026-11-03-platform-acceptance-audit.md)、`docs/STATUS.md` 和根 `HANDOFF.md`。

### 实际验证

先在新 PostgreSQL 回归观察到三个预期失败：缺失失败观测两例、错误 taskId 未被拒绝一例，随后实现最小修复。投影测试同样先失败再通过；fixture 初始化约束失败与业务 RED 已分开记录，不以环境错误代替有效回归。

最终复验均在本地隔离环境；以下三组各自退出码为 0：

```text
cd apps/web
npm run typecheck:formal
> tsc --noEmit --incremental false -p tsconfig.production.json
（无类型错误）

npx tsx --test scripts/tests/admin-terminal-observation.test.ts scripts/tests/direct-output-acceptance.test.ts scripts/tests/direct-output-media-acceptance.test.ts scripts/tests/video-duration-range.test.ts
# tests 16
# pass 16
# fail 0
# skipped 0

npx next lint --file lib/video/admin-operations.ts --file lib/video/direct/contracts.ts --file lib/video/direct/processor.ts --file lib/video/direct/store.ts --file app/admin/video-operations/page.tsx
✔ No ESLint warnings or errors
```

以下两组使用既有隔离 PostgreSQL helper，PowerShell 先设置 `$env:ADMIN_RELEASE_FIXTURE_SCHEMA = '1'` 和 `$env:ADMIN_RELEASE_FIXTURE_POOL = '1'`，均非生产数据库：

```text
npx tsx --test scripts/tests/direct-terminal-observation-postgres.test.ts scripts/tests/direct-output-acceptance-postgres.test.ts
# tests 13
# pass 13
# fail 0
# skipped 0

npx tsx --test scripts/tests/direct-output-original-acceptance.test.ts scripts/tests/quality-output-recovery.test.ts
# tests 16
# pass 16
# fail 0
# skipped 0
```

合计 45 个 TAP 测试（包括父测试），涵盖 worker→数据库→管理投影、匹配失败证明、查询未知、退款/名额事务、两种模式的 ±1 秒竖屏验收及旧质量拒收恢复。未运行不存在的 `video:test`，不声称全量视频测试或全量 lint 通过。

本次文件 `git diff --check` 通过；四份更新文档的本地链接全部存在。确认 schema、依赖清单及 `infra/tencent` 无本次改动；原工作区 `git status --short` 与接手基线一致。

独立审查实际 spawn 参数：`terminal_evidence_review`，`model=gpt-6-sol`、`reasoning_effort=medium`、`fork_turns=none`，只读不改文件。最初提出的 SUCCESS/errorCode 误判风险经统筹沿真实装配复核后撤回：`production-factory.ts` 在通用解析前校验原 taskId 并将非 FAILED 的 errorCode 响应保守归为 read_error，不会经过本次失败结算。最终静态审查未留已确认问题，不能替代供应商实测或生产验收。

### 上线与验收边界

本地候选已可审查，生产仍为现有 `20261102-duration-diagnostics-01`。未改 Prisma schema、环境配置、依赖清单、生产记录或供应商任务；未新生成、重试、扣费或发起供应商原始查询。公开健康与 capabilities 不用于证明凭据有效。真实供应商失败状态来自用户反馈，与平台数据库及生产明确 FAILED 代码路径一致，未冒充独立读取供应商后台。

建议后续仅发布本卡五个运行文件及两份测试所对应的已验证提交，按 runbook 核 web/worker 同一产物、管理员鉴权、历史三条双 ID 搜索和后台中文说明。待自然发生且已有授权的失败任务出现时，核查新失败时间/原因字段；不得为了验收创建额外付费任务或回填本轮旧任务细因。无新增数据库迁移，可回退代码；已写观测为附加 JSON，旧版会忽略，不应为回退删除数据。

生产核查使用既有 SSH 原生身份及 `BEGIN READ ONLY`，禁止读取密钥内容，查询只投影任务状态、标识和证据存在性；未读取完整 data 或供应商原始响应。Hypit 受限源码触碰：否。
