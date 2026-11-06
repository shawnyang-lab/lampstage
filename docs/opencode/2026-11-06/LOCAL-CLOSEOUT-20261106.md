# 本地工程收尾执行报告（2026-11-06）

## 1. 范围与边界

- 唯一执行者：OpenCode；工作区：`codex/opencode-longrun-20261104`。
- 本轮目标：processor 跨 PID 恢复复核、C0 普通副本核验、C5 逐项当前对账、D4 candidate-only 复核。
- 未调用真实平台、未部署、未上传/提交/生成、未改生产数据库、Prisma schema/migration、Token、权限或 MCP 连接。
- 未修改 `infra/tencent/formal-input-policy.json`；当前 policy SHA 保持 `ce9494555d7db6db3b0be91bf246871f302661f24caf203f0a7ab88d203cc798`。
- 未触碰受限 Hypit 源码：否。

## 2. 现场与恢复点

- 执行起点 HEAD：`52e5f0a05dd163d282cf71f472b85e84aa1464eb`。
- 本轮前已有提交：设计 `7586db2`、实施计划 `52e5f0a`；未合并、未推送、未重置或清理。
- 起点快照：`.codex-tmp/opencode-rework-20261104/processor-retry-20261106/baseline-status.json`。
- 当前快照：`.codex-tmp/opencode-rework-20261104/processor-retry-20261106/closeout-command-index.json`。
- 起点：暂存 0、tracked diff 12、未跟踪 157；当前：暂存 0、tracked diff 12、未跟踪 159。新增未跟踪项为本轮 C5/closeout 文档，既有成果未覆盖。
- 接回 checkpoint：`.codex-tmp/opencode-rework-20261104/processor-retry-20261106/checkpoint.json`。

## 3. Processor 恢复

命令：

```text
ADMIN_RELEASE_FIXTURE_SCHEMA=1 ADMIN_RELEASE_FIXTURE_POOL=1 npx tsx --test scripts/tests/retry-v2-postgres.test.ts
```

- exit `0`；12 tests、12 pass、0 fail、0 skipped。
- 两个真实测试 worker PID：`33152` → `12224`，PID 不同。
- 第一个 worker 持久化 `current=1`、`queued/render`、无 lease；退避 `29.991s`。
- 第二个 worker 在持久 deadline 后继续到 `current=2`、`queued/render`、无 lease；退避 `119.992s`。
- task ID 仍为合成数字身份，provider calls 仅 synthetic backend；无退款、真实 provider 或生产写入。
- processor/direct 生产源码和测试源码 SHA 与回归前一致；本轮没有代码修改。
- 证据：
  - `.codex-tmp/opencode-rework-20261104/processor-retry-20261106/retry-regression.log`
  - `.codex-tmp/opencode-rework-20261104/processor-retry-20261106/true-processor-recovery-20261106-normalized.json`
  - `.codex-tmp/opencode-rework-20261104/processor-retry-20261106/source-fingerprints-after.json`

## 4. C0

- 原 1600 项受限副本仍保留，未删除或覆盖。
- 普通副本：`.codex-tmp/opencode-rework-20261104/c0-ordinary-recovery-20261105/`。
- 逐文件独立核验：1600 source、1599 copied、1 excluded、`copyOk=true`。
- 唯一排除路径：`workbuddy-expert/projects/kids-clothing-source-visible-test-20261103/evidence/human-budget-authorization.json`。
- 排除文件正文未读取，未复制进普通副本，未上传或入 Git。
- manifest SHA：`dabddc70347e3eecbfe6b49ef5882579dbc3ac105a36fb2c211af23b5d5e5ab3`。
- 证据：`.codex-tmp/opencode-rework-20261104/processor-retry-20261106/c0-verification-20261106.json`。

## 5. C5

- 历史 JSON 摘要写 `176`，实际 `entries` 为 `183`；本轮按实际 183 条逐项对账，未篡改历史报告。
- 当前结果：
  - `selected_closure`：9
  - `local_candidate_preserved`：71
  - `local_evidence_preserved`：91
  - `sensitive_path_only`：10
  - `restricted_local_only`：2
  - `unresolved`：0
- 12 条敏感/受限记录均为 `contentRead=false`，未读取正文，未计算内容 SHA。
- 未使用 `git add .`，未删除未知成果；每项来源、当前 Git 状态、恢复位置和理由见：
  `docs/opencode/2026-11-06/C5-CLOSEOUT-DELTA-20261106.json`。
- 人类可读对账：`docs/opencode/2026-11-06/C5-CLOSEOUT-DELTA-20261106.md`。

## 6. D4 candidate-only

- 批准 policy SHA：`7babe363b1d82a9ad91196e220a5755ff07e7f008943f39ca0f6dd992ea19b0c`。
- 隔离输入：372 文件；371 个批准候选来源、1 个当前工作树 `store.ts` 来源。
- 批准集合独有：16；当前 policy 独有 stale route 未复制。
- 既有输出仍为 `ready`、`candidateOnly=true`、375 files、374 sources。
- 输出 manifest SHA：`c1477935b6d887ca6d7a85ce5a89778cbba17cf8fbb394d311b562a23d9c306a`。
- 372/372 输入逐文件 SHA、16 个批准独有文件、禁止 route 均复核通过。
- 本轮只审计现有输出，未重跑 staging、未部署、未替换 production policy。
- 证据：`.codex-tmp/opencode-rework-20261104/processor-retry-20261106/candidate-only-audit-20261106.json`。

## 7. 验证矩阵

| 命令/检查 | 结果 |
|---|---|
| Retry PG（隔离 fixture flags） | exit 0，12/12 |
| `npm.cmd run typecheck:formal` | exit 0 |
| `node apps/web/scripts/check-formal-stage.mjs --context-root .codex-tmp/opencode-rework-20261104/d4-formal-output-20261105` | exit 0，ready/candidate-only |
| C0 独立逐文件 bytes/SHA | pass，1599/1599 |
| C5 183 条逐项 delta | pass，0 unresolved；摘要 176 与实际 183 的差异已记录 |
| Candidate-only policy/output SHA | pass |
| 连接预算只读检查 | 本次 C1/C2/C3 pass；未改进程或连接。此前失败现场保留为历史证据 |
| `npm run lint` | 本轮未重跑；历史 baseline 仍单列 |
| 全量 test script | 未执行；`apps/web/package.json` 无 generic `test` script |

完整命令索引：`.codex-tmp/opencode-rework-20261104/processor-retry-20261106/closeout-command-index.json`。

## 8. 提交与未完成项

- 本轮计划和设计已分别提交：`7586db2`、`52e5f0a`。
- 本轮 C0/C5/D4 closeout 文档已按显式 allowlist 选择性提交为 `26fb7eb`；未提交媒体、私密/受限路径、连接配置或未知成果。
- candidate-only 仍不是发布或生产就绪；任何部署需网站负责人/runbook和用户手动任务。
- C5 历史摘要与实际 entries 的 176/183 差异是文档数据质量问题，已保留并记录，不擅自改历史原文。
- 唯一下一步：审查本报告、C5 delta、D4 报告的显式 staged allowlist；提交后重新核 Git 状态和 policy/candidate SHA。若发现任何生产/数据库/凭据/连接/真实平台需求，立即停止并保留 checkpoint。

## 9. Post-commit 复核

- closeout 提交：`26fb7eb docs: record local closeout and candidate audit`。
- 提交后 index 暂存为空；既有 tracked/untracked 工作区成果仍保留原位。
- 提交后 candidate policy/output SHA 复核通过；当前 shell 中数据库、Postgres 和 fixture 环境变量均为 unset。
- 当前唯一后续动作：由统筹/网站负责人审查 candidate-only 与 C5 处置；本地工程证据已可接回，仍不等于发布、真实宿主执行或内容验收。
