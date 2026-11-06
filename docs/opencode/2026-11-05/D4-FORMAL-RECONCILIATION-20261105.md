# D4 Formal 输入重建与对账（2026-11-05）

- 批准 policy SHA256：`7babe363b1d82a9ad91196e220a5755ff07e7f008943f39ca0f6dd992ea19b0c`
- 当前工作树 policy SHA256：`ce9494555d7db6db3b0be91bf246871f302661f24caf203f0a7ab88d203cc798`（未修改）
- 隔离输入目录：`C:\Users\boss0\Desktop\05-项目文件夹\网站制作\lamp-saas-mvp-next\.codex-tmp\opencode-rework-20261104\d4-formal-source-20261105`
- 隔离输出目录：`.codex-tmp/opencode-rework-20261104/d4-formal-output-20261105`

## 集合对账

- 批准集合：372 文件。
- 当前 policy 集合：357 文件。
- 共同：356。
- 批准集合独有：16。
- 当前集合独有：1（未复制）。

### 批准集合独有的 16 文件

- `apps/web/lib/image-aspect.ts`
- `apps/web/lib/image-output-media.ts`
- `apps/web/lib/image-portrait.ts`
- `apps/web/lib/providers/image-account.ts`
- `apps/web/lib/video-calls/delivery-policy.ts`
- `apps/web/lib/video-calls/readiness.ts`
- `apps/web/lib/video/admin-operations-query.ts`
- `apps/web/lib/video/admin-operations.ts`
- `apps/web/lib/video/direct/attempts.ts`
- `apps/web/lib/video/direct/digest.ts`
- `apps/web/lib/video/direct/failure.ts`
- `apps/web/lib/video/direct/output-errors.ts`
- `apps/web/lib/video/direct/production-storage-readiness.ts`
- `apps/web/lib/video/direct/recovery.ts`
- `apps/web/lib/video/duration.ts`
- `apps/web/lib/video/pool-credentials.ts`

### 当前集合独有且禁止补造的文件

- `apps/web/app/api/v1/video-calls/[id]/output/route.ts`（未复制/未补造）

## 来源与 SHA

- 371 个文件来自已批准候选；1 个文件来自当前工作树：`apps/web/lib/video/direct/store.ts`。
- 每个文件的 `origin`、`approvedCandidateSha256`、`currentWorktreeSha256`、`finalSha256` 和字节数见：`.codex-tmp/opencode-rework-20261104/d4-formal-input-ledger-20261105.json`。
- 当前 store SHA256：`5d12c52eef5e36ec1cda02c714fa5c86e68bad0729dc1e5201885c22c8a48fec`。

## Formal staging 结果

- ledger 独立对账：exit 0。
- `node scripts/stage-formal-build.mjs --source-root .codex-tmp/opencode-rework-20261104/d4-formal-source-20261105 --output .codex-tmp/opencode-rework-20261104/d4-formal-output-20261105 --owner opencode-d4`：exit 0，`status=ready`，`candidateOnly=true`。
- 输出 manifest SHA256：`c1477935b6d887ca6d7a85ce5a89778cbba17cf8fbb394d311b562a23d9c306a`；输入 372 文件，输出 375 文件（含派生文件）。
- `node apps/web/scripts/check-formal-stage.mjs --context-root .codex-tmp/opencode-rework-20261104/d4-formal-output-20261105`：exit 0。
- 输出审计：exit 0；批准 policy SHA、372 条输入、16 个批准独有文件和禁止 route 均一致。

## 边界

- 未修改 `infra/tencent/formal-input-policy.json`。
- 未复制当前 policy 独有 output route。
- 未部署、未改数据库、未调用真实平台。

## 交付前复核（2026-11-05 19:34）

- 分支保留：`codex/opencode-longrun-20261104`，HEAD `37e7152137d42224b8b975389dc34f7a885208c3`；未合并、未推送、未删除、未重置。
- Git 快照：暂存 0 个；12 个 tracked 修改、157 个未跟踪路径；D4 报告本身仍未提交。既有未提交成果未覆盖，完整快照见 `.codex-tmp/opencode-rework-20261104/processor-retry-20261105/delivery-precheck-git-status-after.txt`。
- `npm run typecheck:formal`：exit 0。
- Formal 输出复核：exit 0，`ready`、`candidateOnly=true`、375 文件，manifest SHA 仍为 `c1477935b6d887ca6d7a85ce5a89778cbba17cf8fbb394d311b562a23d9c306a`。
- Retry PG 在未设置夹具开关时的失败：exit 1，12 个 fixture 均在初始化时报告缺少 `admin_revoked`；这是已知测试环境配置缺口，不是 retry 断言失败。日志：`.codex-tmp/opencode-rework-20261104/processor-retry-20261105/delivery-precheck-retry-without-fixture-flags.log`。
- 按既有隔离命令设置进程级 `ADMIN_RELEASE_FIXTURE_SCHEMA=1`、`ADMIN_RELEASE_FIXTURE_POOL=1` 后复测：exit 0，12/12 pass、0 fail、0 skipped；日志：`.codex-tmp/opencode-rework-20261104/processor-retry-20261105/delivery-precheck-retry-with-fixture-flags.log`。未修改测试源码、生产环境变量或数据库。
- 当前 shell 中 `DATABASE_URL`、`DIRECT_URL`、Postgres 变量及两个夹具变量均为 unset；夹具开关仅存在于单次测试子进程。
- 连接预算只读检查：exit 1（C1/C2 pass，C3 fail：4 个存活 lampstage node 进程 > 1 个启用 stdio 条目）；进程均早于本次复测创建，未由本次测试清理或改动。未修改连接配置；该环境治理项仍是交付阻塞。

### 本次复核范围外

- 未重跑 `npm run lint`、全量测试套件（`apps/web/package.json` 没有 `test` script）；未做生产部署、数据库迁移、权限/连接修改或真实平台调用。
