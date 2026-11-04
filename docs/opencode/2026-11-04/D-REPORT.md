# 9977763 后 D1–D4 收尾报告

起点：`9977763` 之后的实际工作树。新增实现提交：`23e5bb9`、`61dbfcd`，D文档提交：`58f0ad4`、`533bd26`。之前的 C 结果只作为输入，不作为 D 完成证明。

## D1：payload operation/duration 与容量失败时间

- `LampstageAdapter.submit` 现在同时校验 prepared operation 与 payload operation 一致；错位 payload 在 transport 前拒绝。
- 已实际复现并覆盖反向旁路：外层 `inspect`、内层 `generate`、payload duration=4；结果 `rejected/operation_mismatch/transport=0`。
- 当前 candidate manifest 已修复为标准 JSON：67成员、67唯一路径、大小/SHA与 ZIP一致；manifest SHA256 `39030e2ae3c361fa07c3171d81119b7886360a3998e2320da970ad48ceaf97ff`，archive SHA保持 `53413fb3715746d42e751ec35b2cdf4c8a056ecb044b289bea1959a0a7b8c3ca`。
- 新增 submit operation mismatch 回归。
- 容量失败 `VideoTerminalFailure.observedAt` 现在必须在 intent 时间之后、当前时间前后 5 秒内、且不超过5分钟；越界只进入保守 attention，不退款。
- 新增未来时间/过期时间回归；明确容量失败仍是终态失败、一次退款、permit释放、幂等。

## D2：真实宿主接续

- 新文件：`docs/opencode/2026-11-04/D2-WORKBUDDY-HANDOFF.md`
- 当前完整 candidate 包、批准基线、冻结 project/revision、媒体/guide/prompt SHA、validator/plan-review事实、加载核验、prepare/submit停止条件和回执格式均已写入。
- 不要求用户重复观看/听音/预算；真实远端 ID 保持 unknown，未造回执。

## D3：跨进程恢复

- retry PG 已真实启动两个独立 Node 子进程，证明持久 `claimDirectRecovery/nextAttemptAt` 恢复；该既有子测试 `11/11` 通过。
- 另做了真实 `processDirectSingleCall → directAttempts.nextAttemptAt → 新PID claim/process` 尝试；第一阶段在 `DirectCallStore.locked/finish` 进入 `direct_state_conflict`，日志保存在 `.codex-tmp/processor-retry-debug.log`，因此本轮**没有把真正retry processor恢复写成通过**。
- read_error、completed+收取失败、不重投、容量失败、退款/告警幂等保护仍通过；真正跨进程 retry 调度仍是唯一未闭合的本地 D3 缺口。

## D4：成果处置与日志

- 普通恢复副本已排除 budget/authorization/ledger/memory/credentials/env/private；1600文件逐项验证，10个批准媒体/图片单独备份验证。
- 当前逐文件工作区台账：`.codex-tmp/opencode-rework-20261104/logs/c5-unsubmitted-manifest.json`，当前状态展开176项；未知成果保留原路径。
- D 新增实现仅提交 `23e5bb9`；既有 C 提交 `3c9c63e`、报告 `167f439`、`f50ad4e`、`9977763` 保持原位。
- 新检查和断点追加到 `.codex-tmp/opencode-rework-20261104/checks.jsonl`、`state.json`、`tasks.json`；旧日志未覆盖。

## 真实边界

- 未调用供应商、未执行真实 WorkBuddy prepare/submit/生成、未生产发布、未产生费用、未读取凭据/env/私密授权/账本/memory。
- C4 candidate formal policy差异仍需批准；不把 candidate stage 当生产输入。
- 当前 root 治理文档和历史成果仍有未提交/未跟踪现场，按逐文件台账保留，不用 Git 干净状态替代成果处置。

未触碰受限 Hypit 源码：否。
