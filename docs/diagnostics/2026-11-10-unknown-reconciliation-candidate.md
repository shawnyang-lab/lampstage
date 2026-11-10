# Unknown permit 只读诊断与隔离队列候选

时间：2026-11-10（Asia/Shanghai）
范围：生产只读 SQL、Permit/Job/Account 关联、离线候选实现

## 生产只读结果

- unknown permit：2 条。
- 两条均为 job status=attention、phase=render、stage=生成状态待核对，不会自动重投。
- 两条 account health=quarantined，未进入新任务选号。
- 一条账号仍 enabled=true，另一条 enabled=false。两者均保留原 permit，不释放、不换号、不重试。
- provider 仅记录为 runninghub。没有读取或输出 API key、Cookie、Authorization、密码或签名 URL。
- 队列汇总：VideoJob attention=3、review=6、completed=97、failed=21、cancelled=18。没有 queued、preparing、generating、assembling 任务。
- Permit 汇总：unknown=2、released=132。

## 脱敏识别

生产结果只保存 permit/job/account/backend 的 SHA256，不保存原始内部 ID。完整结果见 .codex-tmp/20261110-unknown-permits-readonly.json。

## 安全处置结论

- 不能把 unknown 当失败。
- 不能自动释放名额、换账号、重投或调用供应商。
- 原任务应进入独立 reconciliation 队列，由管理员先只读核查供应商原任务状态，再通过现有人工核清入口确认 released 或 charged。
- 新任务调度继续使用现有选号逻辑。quarantined 或有 unknown permit 的账号跳过，不占用全局新任务队列。

## 候选实现

新增 apps/web/lib/video/reconciliation-queue.ts，只做纯投影和 15 分钟超时升级。

新增 /api/admin/video-operations 返回字段 reconciliation、queue.execution_active_count 和 queue.reconciliation_count。接口只读，管理员可见，不改变任务、permit、账务或供应商调用。

## 验证

- npx tsx --test scripts/tests/reconciliation-queue.test.ts：3/3 通过。
- npx tsc --noEmit --incremental false -p tsconfig.production.json：通过。
- npm run lint：命令执行，但仓库已有 3 个 ESLint error，位于 lib/agent-model/sampler.ts、lib/agent-session/read/repository.ts、lib/desktop-auth/contracts.ts，与本候选无关。其余为既有 warning。
- git diff --check：通过。仅有既存 CRLF 提示。

## 明确未做

- 未修改两条历史任务。
- 未释放或改写 permit。
- 未创建授权、未 prepare、未 submit、未 generation、未 retry、未 download。
- 未迁移、未部署、未切换生产镜像。
- 未读取或输出任何秘密。

