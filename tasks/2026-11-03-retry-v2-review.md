[待验收]
# retry-v2 与管理员持久告警候选只读审查（2026-11-03）

## 审查范围与证据定位

- 规格：`tasks/2026-10-28-video-bounded-retry.md`、`tasks/2026-10-28-workbuddy-bounded-retry-acceptance.md`。
- 候选快照：`C:\Users\boss0\Desktop\05-项目文件夹\网站制作\lamp-saas-mvp\.codex-tmp\retry-v2-20261102`。
- 迁移归档中的候选补丁：`C:\Users\boss0\Lampstage-Migration\lampstage-20261102-175123\audit\worktree-09-working.patch`；该补丁包含 retry-v2 runtime、管理员 API/UI、策略和告警投影改动。
- `worktree-09-status.txt` 显示 16 个受跟踪运行文件改动，并新增 `retry-v2-policy.test.ts`、`retry-v2-postgres.test.ts`、`admin-retry-alerts.test.ts`、`admin-retry-alerts-ui.test.ts`。在指定 `.codex-tmp/retry-v2-20261102` 目录内未发现独立 candidate manifest、release receipt 或重启验收收据；因此以下结论依据源码/测试夹具和已有规格，不把快照当作可部署发布物。
- 本审查未改代码、未提交、未部署、未读取或输出密钥、未调用供应商。

## 逐项证据矩阵

| 事项 | 证据 | 结论 |
|---|---|---|
| A,A,A,B,B,B,B,B 账号切换 | `apps/web/scripts/tests/retry-v2-postgres.test.ts:135-160` 在隔离 PostgreSQL 对 reference_video 与 original_images 各跑 8 个内部循环；断言前 3 个 permit 属于 A、后 5 个属于 B，且最终 8 个 permit 全部释放。C 账号虽创建但未被使用。 | **有强证据**：覆盖两种模式和 A→B 切换；未覆盖三账号轮换、公平性或耗尽后的 C 选择。
| 未知结果不得重投 | 候选 `direct/store.ts`、`direct/attempts.ts`、`backend-runtime/transitions.ts` 对 unknown/active permit 保留和恢复门禁有代码路径；`retry-v2-postgres.test.ts` 的 fixture 有 `read_error` 模式字段，但该测试只执行默认 `failed` 路径，未把结果切到 `read_error`/`submission_unknown`。通用 `agent-core-runner.test.ts` 有 unknown/restart 测试，但不是 retry-v2 direct PG 链路。 | **仅代码/旁证，候选专项缺测试**；不能据此宣称 retry-v2 unknown 已验收。
| 第三方成功但下载失败 | fixture 的 collector 明确 `collect` 抛出 `unexpected download`，但 PG 测试没有切到 completed/results 收取分支；没有断言“供应商 completed、下载失败、保留真实成功观测且不重投”的组合。 | **缺关键测试证据**，为阻塞项。
| 计费与退款 | `retry-v2-postgres.test.ts:145-160` 断言 8 次耗尽前无 refund、最终只 1 次 refund、consume 只有 1 次、余额恢复、permit 全释放；WorkBuddy `test_customer_delivery_policy_v2.py:58-86` 断言一次预留 8 video units 和一次平台 credit，重复 submit 不再 POST。 | **有较强证据**：覆盖一次扣款、最终失败一次退款、一次 create；未覆盖“成功交付不退款”和下载失败后的账务分支。
| 持久告警与幂等 | PG 测试 `:157-161` 查询 `retry_exhausted:<job>`，断言 attempts=8、重复处理不增加 ledger/alert；`admin-retry-alerts.test.ts` 校验 action/id/attempt 数量/白名单字段及恶意字段过滤；`admin-retry-alerts-ui.test.ts` 校验告警独立于任务筛选并可展示。 | **有强证据**：数据库持久化、幂等投影和 UI 展示均有专项测试；未见真实生产告警收据。
| 重启恢复 | `reclaim()`（PG 测试 `:120-132`）只是人工改写 `nextAttemptAt` 和 lease 后再次调用处理器；WorkBuddy 测试的 `recover()` 是重复 submit 后 GET-only 的客户侧恢复。未见 worker 进程退出/重启后从持久状态续跑的 direct retry 测试或收据。 | **缺证据**，为阻塞项。
| 退避与开关门禁 | `direct/attempts.ts` 有 30/120 秒结构校验和 `VIDEO_DIRECT_BOUNDED_RETRY_ENABLED` 门禁；`retry-v2-postgres.test.ts` 用 `reclaim()` 平移时钟以避免等待，但未逐项断言真实 30/120 计算；`retry-v2-policy.test.ts` 只测策略解析/默认身份。 | **部分证据**：策略解析有测试，真实退避时间与关闭开关的 PG 行为未专项覆盖。
| 两种输入模式 | PG 测试外层明确对 `reference_video`、`original_images` 各执行同一耗尽/告警流程；WorkBuddy v2 对两个 kind 各测 preview/create、8-unit 预留和 GET-only recover。 | **有强证据**。
| 同 request_id 改策略冲突 | WorkBuddy v2 测试证明重复 submit 不再 POST，并测 frozen input digest 不随 policy 变化；但未看到 direct 服务端 PG fixture 对“已有 production-plan@2 后仅改策略而返回冲突”的独立断言。 | **部分证据**；服务端候选仍需独立冲突测试。

## 可继续验证项

1. 在隔离 PostgreSQL 增加 direct retry 专项：`submission_unknown`、status `read_error`、未知 task 状态；确认 permit 保持 unknown、账号隔离、worker 重启后只 GET 原 taskId。
2. 增加“第三方 completed + collector/download 抛错”测试，区分 provider success、收取失败、最终平台状态，且确认不自动重投和账务不误退。
3. 用真实 worker 进程重启/lease 失效夹具验 `nextAttemptAt` 持久恢复，覆盖 30/120 秒边界及开关关闭时不发送。
4. 补服务端同 request_id 改策略的 CAS/identity conflict 测试，以及 A→B→C 账号池选择和 unknown 名额阻塞测试。
5. 生成候选 manifest、运行文件哈希、构建收据和重启验收收据；当前只有外部 patch/status 与快照，无法独立追溯可部署产物。

## 阻塞项与生产建议

- **阻塞项**：未知结果专项 direct 测试缺失；第三方成功但下载失败组合缺失；worker 真实重启恢复缺失；候选没有独立 manifest/release receipt。
- A→B 切换、两种模式、一次扣款/最终退款、持久告警幂等和管理员 UI 的离线/隔离证据较完整，但不能替代上述边界。
- **建议：暂不进入生产。** 保持候选隔离，先完成阻塞项和可追溯构建收据；不得用真实供应商任务补测，也不得把通用 agent-core 测试或人工 `reclaim()` 叙述成 direct retry 的重启验收。

## Hypit clean-room 声明

本审查未触碰 `vendor/hypit/**` 源码用于复刻。
