# 本地工程收尾、Processor 恢复与 Candidate-only 整理设计

日期：2026-11-06

工作区：`codex/opencode-longrun-20261104`

唯一执行者：OpenCode（用户已明确接管总工单的本地实现、测试、候选集成和整理范围）

## 1. 目标

在不触碰生产 policy、数据库、连接、凭据、真实平台或现用 WorkBuddy 安装的前提下，完成当前本地工程收尾：

1. 复核并保全真实 `claimJob → processDirectSingleCall → synthetic backend → directAttempts.nextAttemptAt` 跨 PID 恢复证据；只有新鲜回归证明缺陷时才修改 processor/direct 实现。
2. 以路径、来源、字节数和 SHA 重新核对 C0 普通恢复副本与 C5 逐项处置，不删除未知或敏感成果。
3. 继续维护批准 policy SHA `7babe363…` 的 candidate-only 输入/输出；不把 candidate-only 结果写成发布或生产就绪。

## 2. 范围与边界

### 允许写入

- `apps/web/`：仅在 processor 真实回归出现可复现缺陷时，修改直接相关实现或测试；无缺陷则不改。
- `docs/opencode/2026-11-06/`、相关现有执行报告和 C5/C0 证据：记录当前事实、命令、SHA、退出码和唯一下一步。
- `docs/superpowers/specs/` 与实施计划：记录本轮设计和可接回步骤。
- 明确核验通过的 closure 文件：按路径选择性暂存/本地提交，不使用 `git add .`。
- `.codex-tmp/opencode-rework-20261104/` 下新的隔离日志、manifest 和验证输出。

### 明确不做

- 不修改 `infra/tencent/formal-input-policy.json`，不伪造 `apps/web/app/api/v1/video-calls/[id]/output/route.ts`。
- 不修改 Prisma schema/migration、生产配置、生产数据、连接配置或权限。
- 不读取、复制或提交凭据、env、私密预算/授权正文、账本、memory、媒体或受限 Hypit 源码。
- 不调用真实供应商、上传/提交/生成视频、不覆盖现用 WorkBuddy、不部署、不 push、不合并 master。
- 不删除未知成果，不用清理动作制造“工作区干净”。

## 3. 工作流

### A. 现场保全

保存当前 branch/HEAD、staged/unstaged/untracked/必要 ignored 清单及 SHA。新日志使用本轮时间戳和独立步骤名，原报告与历史证据只读保留。

### B. Processor 恢复核验

使用隔离 embedded PostgreSQL、合成 backend 和两个测试 worker 进程，核验：

- child 1 经真实 processor 调度持久化 `current=1` 与约 30 秒 `nextAttemptAt`；
- child 2 在持久 deadline 后以新 PID claim 并继续到 `current=2` 与约 120 秒退避；
- CAS/lease、原 task ID、unknown/read_error、completed 后收取失败、账务和告警幂等保护不被削弱。

已有通过证据在源码未变化时复用；只有新鲜失败与目标路径直接相关时才做一个最小修复，并先增加独立回归。

### C. C0/C5 处置

- C0：保留原 1600 项受限副本；复核 1599 项排除版的文件数、大小和 SHA，预算/授权别名只核路径，不读正文。
- C5：以当前 HEAD 重算 tracked/untracked/ignored 逐项记录，区分 verified closure、local candidate、local evidence、sensitive path-only、restricted local-only 和 unresolved。每项保留恢复路径与理由；只有来源清楚、方向一致、验证通过的 closure 文件进入选择性提交。

### D. Candidate-only 后续

只使用批准 policy 副本 `7babe363…`：核对 372 个输入、371 个批准候选来源、1 个当前 `store.ts` 来源、16 个批准独有文件、禁止 stale route 未复制、输出 375 文件和 manifest SHA。当前工作树 policy `ce949455…` 必须保持字节不变。

## 4. 验收与交付

- 相关 retry PG：使用既有 fixture flags 的隔离命令，报告 pass/fail/skip 和环境前置。
- `npm run typecheck:formal`、formal stage/check、C0/C5 manifest/SHA 对账、`git diff --check`。
- 新执行报告：列实际文件、commit、SHA、命令、时间、退出码、未做项、阻塞和唯一下一步。
- 连接预算 C3 若失败，作为环境阻塞记录，不自行关闭进程或改连接。
- 选择性提交前只检查该批明确路径的 staged diff；所有未处理成果继续原路径保留并可恢复。

## 5. 恢复与停止条件

任何发现生产/数据库/凭据/真实平台/连接修改需求，立即停止该分支动作并记录准确解除条件；其他安全的本地审计继续。模型中断时以最新现场快照、步骤日志、源码/manifest SHA 和唯一下一步接回，不重复未知外部调用。
