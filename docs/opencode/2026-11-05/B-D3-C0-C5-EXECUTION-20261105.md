# B / D3 / C0 / C5 本轮执行记录

执行日期：2026-11-05（Asia/Shanghai）
分支：`codex/opencode-longrun-20261104`
本轮选择性提交初始 commit：`d701230`；C5报告随后的引用修订单独记录。
本轮不调用供应商、不上传 guide、不生成、不改生产、schema、migration、policy 或权限。

## B / D3 真正 processor 跨进程恢复

### 结果

真实目标路径已通过：两个独立 Node worker PID 均经过
`claimJob → processDirectSingleCall → synthetic backend → directAttempts.nextAttemptAt`。

- PID `24788`：首次失败观测后持久化 `current=1`，`status=queued`、`phase=render`、租约释放，约30秒后续接。
- PID `49940`：新进程在 `nextAttemptAt` 到点后重新 claim，经过 `prepare → submit → status`，持久化 `current=2`，下一退避约120秒。
- 任务最终仍为 queued/render，未退款、未告警终态、未发生真实 provider 调用。
- 完整 PID/时间/修订号/租约/持久状态：`.codex-tmp/opencode-rework-20261104/processor-retry-20261105/true-processor-recovery.json`。

本轮没有修改 `apps/web/lib/video/direct/*.ts`：复现后确认先前 `direct_state_conflict` 证据来自不正确的测试夹具——共享 PG 中新 PID 领取了另一条 queued/reconcile 任务，且合成 task ID 一度不符合生产纯数字 task ID 合同。修正为独立 PG、合法数字 task ID 后，当前生产处理器路径无需放宽状态/CAS/lease 保护即可通过。

### 实际变更

- `apps/web/scripts/tests/helpers/retry-processor-worker-child.ts`：新增真实 queue claim + processor 子进程夹具；仅合成 backend。
- `apps/web/scripts/tests/retry-v2-postgres.test.ts`：新增双 PID、持久 nextAttemptAt、30/120退避回归，并写入脱敏状态证据。

## D3 候选输入与 manifest

- 当前七文件刷新输入：`.codex-tmp/opencode-rework-20261104/d3-current-seven-input-20261105/`
  - manifest SHA256：`d52583bb8afe4751e31bc1d036a024542b881c2ec9fa4230fde595432adee2e1`
  - 当前 `store.ts` SHA256：`5d12c52eef5e36ec1cda02c714fa5c86e68bad0729dc1e5201885c22c8a48fec`
- 使用统筹已批准离线 policy 的隔离候选输入：`.codex-tmp/opencode-rework-20261104/d3-approved-policy-seven-input-20261105/`
  - manifest SHA256：`6bc3752b6abc88c32557aa67fa00e7c9b0f3aad1dceef38290ded4eee9bbd736`
  - approved offline policy SHA256：`7babe363b1d82a9ad91196e220a5755ff07e7f008943f39ca0f6dd992ea19b0c`
  - 当前工作树 `infra/tencent/formal-input-policy.json` SHA256：`ce9494555d7db6db3b0be91bf246871f302661f24caf203f0a7ab88d203cc798`；两者字节不同，本轮未修改生产/工作树 policy，仅在候选输入中保留已批准副本并显式记录差异。

### 正式隔离 staging 尝试

命令 `node scripts/stage-formal-build.mjs --source-root . --output .codex-tmp/opencode-rework-20261104/d3-formal-output-20261105-2 --owner opencode-d3`：exit `1`。原生错误：`Missing approved file: apps/web/app/api/v1/video-calls/[id]/output/route.ts`。未伪造 policy、未补生产路由、未把类型检查冒充正式构建；失败输出保留在 `.codex-tmp/opencode-rework-20261104/d3-formal-output-20261105-2/stage-status.json`。

## C0 正确排除副本

- 原 `c0-recovery` 1600项副本保留不动。
- 新排除版：`.codex-tmp/opencode-rework-20261104/c0-ordinary-recovery-20261105/`
- 复制 `1599` 项，排除 `1` 项：`workbuddy-expert/projects/kids-clothing-source-visible-test-20261103/evidence/human-budget-authorization.json`。
- 逐项大小/SHA：`copyOk=true`；排除版 manifest SHA256：`dabddc70347e3eecbfe6b49ef5882579dbc3ac105a36fb2c211af23b5d5e5ab3`。
- 未读取排除文件正文；不上传、不删除原件。

## C5 逐项处置

- 当前逐项记录：`docs/opencode/2026-11-05/C5-DISPOSITION-20261105.json` / `.md`。
- 历史176项已按 73候选、91普通本地、10敏感本地、2受限本地逐项刷新当前存在性、SHA或“不读”状态、去向和恢复位置。
- 本轮明确选择性提交：retry 双 PID测试/夹具、音频作用域代码与16项测试、实施计划；其余71项候选保留原路径并标明未暂存的所有者/内容复核原因，不删除未知成果。
- 敏感/受限路径只记录路径和状态，不复制、不读正文、不入 Git。

## 实际验证

| 命令 | 退出码 | 结果 |
|---|---:|---|
| `ADMIN_RELEASE_FIXTURE_SCHEMA=1 ADMIN_RELEASE_FIXTURE_POOL=1 npx tsx --test scripts/tests/retry-v2-postgres.test.ts`（`apps/web`） | 0 | 12/12通过；含真实双PID子测试 |
| `C:/Python314/python.exe -m unittest discover -s workbuddy-expert/validation -p test_source_audio_scope.py -v` | 0 | 16/16通过 |
| `node scripts/stage-formal-build.mjs ...d3-formal-output-20261105-2` | 1 | 缺批准输入路由；未改 production policy |

原生日志与命令记录：`.codex-tmp/opencode-rework-20261104/processor-retry-20261105/`。未触碰受限 Hypit 源码：否。

## 未完成项与唯一下一步

未完成：正式 full staging 仍被批准输入与当前工作树不一致阻塞；当前 policy SHA 与历史批准 SHA 的差异需由统筹/网站维护负责人确认，不能自行改生产 policy；C5其余候选未暂存，保留可恢复路径。

唯一下一步：统筹核对 `C5-DISPOSITION-20261105` 与两个 D3 候选 manifest，决定是否接受本轮选择性提交；正式 staging 需先提供缺失的批准路由/一致的离线输入，之后才能重跑，不进行任何生产或供应商操作。
