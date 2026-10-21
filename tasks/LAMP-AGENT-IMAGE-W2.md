[待验收]

# 图片任务 Wave 2B：现有 provider 的持久任务适配

依据：用户已授权统筹整体落地。此任务与 core 的数据库工作文件独立，先经统筹确认 IMAGE-W1 审查问题关闭，再发送执行指令。先读 AGENTS、控制单及 IMAGE-W1 的接线清单。

## 独占范围

仅 `apps/web/lib/jobs/**`、`apps/web/scripts/tests/agent-image-*.test.ts`、本任务单和 `.codex-tmp/commerce-agent/image/`。不改 schema、package/lock、现有 providers/generation/credits/route/MCP/Expert；不得 import 并使用默认生产 Prisma 单例、自动加载凭据或调用真实服务。

## 任务

1. 实现 `ImageProviderPort` 的实际协议适配器，注入已有 `IGenerationProvider` 工厂/注册表、受归属约束的固定引用内容 loader、幂等 artifact writer 和可选 usage 记录端口。依赖显式注入，不提供会自动读取环境或发请求的默认实现。
2. `ImageProviderRequest` 补齐可信身份所需字段，由 processor 从已保存 job 注入；不能由模型传入 userId 或任意存储路径。loader 返回的所有引用需校验资产归属、内容 SHA-256、角色顺序/人物版本；不可直接把私有引用 URL 发给模型或当成公开 URL。
3. 从已固定 input 选择当前 imageModel/providerModel；每张只调用一次 `provider.generate`，`outputCount:1`，保留最终 prompt 字节、全部有序参考和当前比例。不得切模型、重新规划或隐藏重试。把 submission gate 贯通 `GenInput.beforeSend`，由既有 provider 在预处理后、唯一 POST 紧前执行；gate 失败绝不能继续发送。
4. 准确映射 `GenSingleResult.attempt`：本地有证据未提交才 not_submitted；unknown 或有响应但无法取得/确认产物时保持 unknown。HTTP 响应本身不证明没产生费用；不凭 4xx/5xx 或 error 文本自动退款。缺失 attempt 的失败也保守 unknown。provider 没有已核实查询 API 就不实现伪 query。
5. 成功 bytes 经真实 MIME/内容检查后写入注入的幂等 artifact writer，固定 user/job/attempt/outputIndex/inputDigest 与内容摘要；不接受任意外部 artifactId 或可跨用户路径。成功媒体存储在事务外；保存成功而返回丢失时可按同一 attempt 找回已写产物，不再次调用 provider。没有远端查询能力时，允许提供仅查询本方已验证产物的恢复方法；processor reconcile 必须先使用这条真实本地恢复路径。查不到仅能返回 unknown，不能据此推出未提交或再次生成。若上游可能完成但本地存储结果不明，保持 attention/unknown，不自发生成。
6. usage 仅保存供应商报告的 token 用量，不能推算成真实费用。日志、异常和公开结果不含原始 provider body、URL、key、输入 prompt/bytes。幂等存储端口必须明确原子提交/查找约定；内存 fake 不当作已部署存储。
7. 保持 IMAGE-W1 幂等、审批、fencing、结算和矛盾未提交证据修复。可小幅扩展必要 contracts，不跨改内核；后续由统筹连接数据库和对象存储。

## 验证

使用现有 `createOpenLuxImageProvider` 的显式 fake 依赖验证请求链路，传假 key、fake fetch、fake reference/resolveImage/log，确保测试不会落到默认网络/数据库。两种已有模型均覆盖：精确最终 prompt、1–6 引用顺序和摘要、固定模型、gate 拒绝无 POST、只有一次 POST、http/解析/下载失败的 unknown、缺失 attempt、存储前后崩溃、找回同一产物无重发、跨用户与 hash 变化拒绝、usage 缺失/安全错误、重复调用不重新提交。

额外断言：模型/请求 input 中的 userId、providerModel 或存储路径不能覆盖从持久 job 与注册表得到的可信字段。图片领域的 not_submitted 只处理供应商层证据；后续 core 已有 jobId 时按业务终态与实际结算回填，不删除业务任务映射。

运行全部 agent-image 独占测试和局部严格类型检查；全局检查由统筹执行。没有真实凭据/供应商/对象存储实测时仅称 adapter 离线验证完成。

## 交付

任务单改待验收，列导出、实际测试结果、引用 loader/artifact writer 的真实生产接线缺口、对数据库事务准备器的准确数据需求。未授权本任务改旧入口或启动图片 Worker。

## 执行记录（2026-10-16）

W2B adapter 离线实施完成，待统筹验收。本记录追加在 W2；IMAGE-W1 及其 P1 修复、验收记录保留。未依赖 W2A 未完成实现，也未跨写内核/schema/既有 provider/入口。

### 文件与导出

| 文件 | 交付 |
|---|---|
| `apps/web/lib/jobs/image-provider-adapter.ts` | 新增 `createImageProviderAdapter(deps): ImageProviderPort`，提供 `submit`、仅查本方产物的 `recoverArtifact`，不提供伪 `query` |
| `apps/web/lib/jobs/image-provider-adapter-contracts.ts` | 新增 `ImageArtifactScope`、`LoadedImageReference`、`ImageReferenceLoaderPort`、`ImageArtifactReceipt`、`StoredImageArtifact`、`ImageArtifactWriterPort`、`ImageProviderRegistration`、`ImageUsageRecorderPort`、`ImageProviderAdapterDependencies` |
| `apps/web/lib/jobs/image-contracts.ts` | `ImageProviderRequest` 增加 `userId/runId/stepKey`；`ImageProviderPort` 增加可选 `recoverArtifact`，结果限 succeeded/unknown |
| `apps/web/lib/jobs/image-processor.ts` | 从持久 job 构建可信请求；reconcile 优先核查本地产物，找回成功后不再远端查询；查不到不推定未提交 |
| `apps/web/scripts/tests/agent-image-provider-adapter.test.ts` | 新增 45 项离线测试，真实 OpenLux 工厂以全部五个 fake 依赖执行；未改 W1 的 28 项测试 |
| `.codex-tmp/commerce-agent/image/tsconfig.w2.json` | 继承应用 strict 配置，以 jobs 与图片独占测试为入口的局部 noEmit 检查 |
| `.codex-tmp/commerce-agent/image/validation-2026-10-16-w2.md` | 保存实际命令、完整输出、失败修复和审查记录 |

### 已实现行为

- 所有依赖显式注入。adapter 自身不 import 生产 db/provider factory，不读取环境或凭据。provider 工厂须由可信服务端注册，模型与 catalog 中的 providerModel 精确匹配，缺失/重复/不匹配均在调用前失败。
- 以账户范围读取保存的 job，再核对 user/run/step/slot/attempt/inputDigest/模型。最终输入从持久 job 规范化得到；请求中额外 userId、存储路径、私有 URL 不进入 loader/provider/artifact。引用需匹配顺序、角色、标签、asset、SHA、人物版本与索引；人物绑定还核对真实 owner/asset/hash/未归档状态。
- 引用逐一校验原始 SHA 与真实 MIME，使用 sharp 完整解码。仅支持静态 PNG/JPEG/WebP，单引用最多 5 MiB、产物最多 32 MiB，最多 4000 万像素。私有内容通过 bytes 传给 provider，legacy URL 字段为空，不公开引用 URL。
- 每个正常领取的 slot 使用固定最终 prompt 字节和已有模型，`outputCount:1`、当前 1:1 比例与平台风格；不重规划或切模型。现有工厂完成参考预处理后执行透传的 `beforeSend`，持久 gate 再检查授权/fence/唯一提交意图；拒绝时零 POST。并发 processor 和重复 execute 通过仓库 claim/intent 保证每 slot 只生成一次。
- 本地预检失败或可信 provider 明确报告 `not_submitted + http_status:null` 才走未提交证据路径。gate 后异常、缺少 attempt、401/429/500、解析/下载/无图/超时保持 unknown；HTTP 错误本身不触发退款。错误信息只输出固定安全代码；不输出原始 body、URL、prompt、bytes、key 或异常正文。
- 成功 bytes 验证后在事务外调用 `writeOnce`。artifactId 由可信 scope 确定性生成，回执必须匹配完整 scope、ID、MIME、大小与 SHA；供应方或存储方给出的其他 ID 不被采信。已发布产物后回执丢失仍为 unknown，reconcile 按原 attempt 找回并重新验证内容，无第二次生成。
- usage 仅白名单保存 `provider_reported` 非负安全整数 token 值；缺失不写成 0，无效值为 null，不推算总量、费用或价格。usage 记录失败不丢弃已验证产物，端口契约要求按同一 attempt 幂等保存。

### 实际验证

工作目录 `apps/web`：

```text
npx --no-install tsx --test --test-reporter=spec scripts/tests/agent-image-*.test.ts
退出码：0
tests 73 / pass 73 / fail 0 / cancelled 0 / skipped 0 / todo 0
duration_ms 2381.7823

node node_modules/typescript/bin/tsc -p ../../.codex-tmp/commerce-agent/image/tsconfig.w2.json
退出码：0；输出为空。
```

73 项由 W1 原 28 项与 W2 新 45 项组成。两种模型分别覆盖 1–6 引用、最终 prompt/模型/线缆请求内容、唯一 POST、gate 拒绝和各类响应失败；另外覆盖人物绑定、身份/模型/路径篡改、预处理撤权、并发三输出、三种真实图片格式、存储前后崩溃、错误回执/跨归属/坏摘要/损坏产物、本地产物优先恢复、usage 缺失/无效/失败和安全错误。

测试显式注入 `apiKey/fetch/readReferences/resolveImage/log`，仅使用假 key；全局 fetch 拒绝意外联网。真实工厂的传递 import 会经过旧 db.ts，因此导入前放入禁止任何数据库属性访问的测试 proxy，未构造或调用生产 client。初版 proxy 属性只读导致 hook 失败，修正为可赋值且仍禁止访问；初版 MIME string 类型收窄错误亦已修正。完整输出与经过见独占验证记录。

独立只读分工的实际 spawn 参数：`w2_provider_audit` 为 `gpt-6-sol / medium / fork_turns:none`；`w2_adapter_review` 为 `gpt-6-astra / high / fork_turns:none`。后者复核实现与最终新增边界测试，未发现可复现 P1/P2、误断言或关键覆盖遗漏。测试和类型检查由本实施对话执行，审查者未写共享文件或运行测试。

### 生产接线缺口与原子存储要求

1. **真实 loader 尚未接入。** 需要用服务端 job manifest 查询归属，并从可信资产记录读取固定不可变内容；角色/人物绑定须来自真实人物版本关系，不能回显调用方字段。读取发生在事务外，提交 gate 内仍要复查授权和素材快照。`referenceImageUrl` 不用于定位私有对象。
2. **真实 writer 尚未接入。** 唯一键为 `(userId,jobId,attemptId,outputIndex)`；必须原子绑定完整 scope/生成 ID/SHA/MIME/大小与不可变 bytes。同内容重放返回同一 receipt，不同内容冲突，不能覆盖。完整对象可读回后才发布成功记录；已写对象但未发布记录的孤儿不能被 find 当成成功。find 必须限制 owner 与原 attempt，返回内容供 adapter 再验；不查供应商、不生成。测试 `MemoryArtifacts` 仅模拟契约，不能部署或证明跨进程持久性。
3. **真实 registry/usage/repository 尚未接入。** 现有工厂只读确认没有可靠任务查询 API，故本 adapter 无远端 query；本地找不到保持 unknown。生产配置需要显式 provider 工厂、可信日志和按 attempt 幂等的 usage sink、持久 `ImageRepositoryPort`。现有工厂的传递 DB import 与默认凭据入口由接线层明确配置，本批未改变其实现。
4. **既有业务链路未改变。** 未接 routes/MCP、旧 generation/credits、OutputImage、对象存储或常驻 Worker；没有真实供应商、凭据、数据库或存储验收。默认请求 timeout 180 秒、上限 300 秒；接线层需结合预处理/网络/存储耗时配置 lease/心跳，超出租约后只能恢复原 attempt，不能重发。

### 数据库事务准备器准确数据需求

以下为后批接线要求，本批不伪造 DB adapter，也不改 core/schema：

- **可信调用上下文：** 已鉴权 `userId`、固定 `runId/stepKey`、父 `coreAttemptId`、plan 版本/摘要、真实 `approvalId/approvalRevision`（不得以 run revision 替代）、已核对授权范围/有效期/限额、稳定共享 reservation 引用 `(runId,coreAttemptId,unit)`。模型不得提供这些授权事实。
- **不可变输入与报价：** `imageModel/providerModel`、`aspectRatio/platformStyle`、逐张最终 prompt 原字节、有序参考的 asset/SHA/角色/标签/人物版本与索引、品牌版本、`inputDigest`、逐张积分报价、`pricingVersion/quoteDigest`。私有不可变对象位置由服务端资产记录关联，不作为工具输入或公开结果；bytes 不存进 job 主表。
- **业务任务与执行权：** 服务端业务 `jobId`、user 范围 idempotencyKey 及别名、run/step 唯一映射、父 core attempt 与各独立稳定 slot attempt/outputIndex 的关联、slot 状态/单次 submissionIntent、lease owner/expiry/fence、已知 providerTaskId、输出 artifact/SHA 和证据引用。保存后 execute/reconcile 只复用这些 ID。
- **一次扣费与部分结算：** 保存实际 `chargedCredits/refundedCredits/billingMode` 与逐 slot 实际扣退账本；同一事务内原子创建/绑定业务 job、一次扣费和 step.jobId。准备器使用 core 传入 transaction，不能调用会另开事务的 `ImageRepositoryPort.createAtomic()`；媒体与网络 IO 永远在该事务外。
- **共享预算：** core `image_credit` 与图片 `platform_credits` 一对一映射，`ImageJob.reservation` 只是同一记录的视图，不额外预留。共享 reservation 的写入统一经 core 事务内结算操作，业务侧提交幂等 slot 证据；保留授权上界、已确认结算、已确认释放和剩余未决量，core 回填不得再算一遍。父/子尝试关联固定，退款不增加尝试次数。
- **层级语义：** step 已有业务 jobId 后，图片供应商层的 `not_submitted` 不可直接变成 core 同名业务结果，不能删除 job 映射或改回 planned。根据可信业务终态与实际扣退结算回填；unknown 保留其份额。多图部分成功/退款/unknown 都写同一父 reservation，不能释放全 job。
- **唯一性与复查：** 至少持久保障 user/idempotency、run/step、job/outputIndex、attempt/单提交意图、slot 结算与 artifact tuple 唯一；在 core 定义的账户/run/审批等锁顺序下复核归属、审批 revision、输入/报价摘要、固定资产和 fence。生产证据引用须对应真实私有审计记录，查询 404/空结果仍不能伪造未提交证据。

本轮未运行全局 typecheck 或视频回归（按控制单由统筹串行执行），未启动 Worker、真实付费调用或部署。当前仅可称 **图片 provider adapter 离线验证完成**。
