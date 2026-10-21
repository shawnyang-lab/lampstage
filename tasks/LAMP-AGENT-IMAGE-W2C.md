[待验收]

# 图片 Wave 2C：真实业务持久化、共享结算与不可变产物

依据用户已授权的本地整体实施。CORE-W2、IMAGE-W2 已经统筹验收；本文经独立只读审查定稿，收到统筹明确派发后执行，不以文件存在自动开始。

## 单一负责人及权限

- 负责人：原“Lampstage Agent｜图片任务”聊天。只写 `apps/web/lib/jobs/**`、`apps/web/scripts/tests/agent-image-*.test.ts`、本任务单及 `.codex-tmp/commerce-agent/image/`。
- 派发后接任本批唯一 schema 写入者，可在 `schema.prisma` 追加图片执行/slot/产物/幂等凭据的 sidecar 模型与必要反向关系，并新增 `20261016*_agent_image_jobs` migration。旧模型字段、旧 migration 及已验收 Agent 模型语义不改；不用修改必填的 `GenerationJob.uploaded_asset_id`。
- 可以用显式无凭据的测试配置 validate/generate。仅对本批新建的隔离 PostgreSQL 应用真实 migration；复用只读的 `scripts/tests/helpers/isolated-agent-postgres.ts`。不得迁移任何既有业务库。
- 不改 core、旧 generation/credits/providers/storage/image-content、现有 route/MCP、UI、视频、Expert、部署或 package/lock。可以导入无副作用的我方函数/类型；PrismaClient、对象存储读写和 provider 均显式注入，不能 import 生产 DB 单例或自动取环境密钥。
- 不执行真实媒体请求或对象存储网络操作，不启动常驻 Worker，不 commit/push/deploy。全局 typecheck 由统筹串行运行。

## 固定架构决策

### 1. 业务表与输入兼容

- 保留真实 `GenerationJob`、`OutputImage`、`CreditTransaction` 作为现有业务和计费记录；新增 sidecar 保存 durable 图片 job/slots、core 映射、lease/fence、唯一提交意图、固定输入与报价、产物凭据。不是再建一套独立积分账本。
- 当前 `ImageAssetReference` 只指向 `UploadedAsset`，人物图也通过此关系。按现有多参考生成语义，用 `references[0].asset_id` 的真实、已验证素材填 `GenerationJob.uploaded_asset_id`，`scene_kind=custom`。它只是兼容输入锚点，不赋予 product 角色；不重排、不丢弃参考角色、不伪造 asset。直接 OutputImage ID 不在本批契约中。
- 持久化规范化输入/逐张 prompt、模型、品牌版本、参考顺序/SHA/人物版本、报价版本和逐张积分；原 prompt 字节保持不变。公开元数据使用现有安全 manifest 约定；完整 prompt 不能混入公开事件或错误。
- 数据库唯一约束覆盖 user/idempotencyKey、run/step、父 core attempt→唯一业务 job、job/slot index、slot attempt、输出/产物凭据。外键和复合归属约束防止跨用户拼接；不得只靠进程 Map 或先查后写。

### 2. 唯一创建入口与同事务扣费

- 提供服务端注册的 `BusinessPreparer`，只使用 core 传入的 transaction；该回调内部不另开事务，不做文件/网络 IO。先根据已校验 step/approval/reservation 构造可信图片命令，核对冻结输入和当前本地定价，再原子创建真实 GenerationJob、sidecar/slots、一次 `consumeCredits()`、core slot 分配及 step 映射。
- 父 core attempt 对应一次业务 job，slot attempt 在该 job 下稳定且唯一。图片 worker 的 fence 独立于 core fence；二者不能互相代替。slot 分配通过 `allocateReservationSlotsInTransaction()`，复用现有父 reservation，不二次预留。
- core 的 canonical digest 与 image 的规范化 digest 算法不同：保存各自摘要并校验明确映射，不能直接比较两个不同算法的 hash。core `image_credit` 必须等于固定逐张图片报价总和，`pricingVersion` 一致；批准的 plan/action 与图像输入必须一致。
- 审批来自 core 可信记录，绑定实际 approval revision；不接受模型给的 userId、审批 ID、revision、价格、储存位置或 providerModel 覆盖。提交前再次检查撤销/过期/计划变化/取消及参考归属。
- 原图片 `createAtomic()` 是独立内存行为端口，不能在准备器中调用。真实 adapter 必须明确支持边界：新任务只从上述 core 事务准备器创建；若保留 `ImageRepositoryPort.createAtomic()`，它只可重放已存在且完全匹配的任务，未绑定准备器的创建应以固定错误拒绝，不暗中复制 core 授权逻辑或另建 reservation。现有同步图片 API 暂不切流。
- `credits_unlimited` 使用现有 consume/refund 规则；免费任务不产生负扣费或退款增币，预算约束仍存在。账本幂等由唯一业务/slot 凭据和同事务保证，不能依赖 `consumeCredits()` 自带幂等。
- 本批沿用 W1：共享 `image_credit` 表示授权的生成额度，成功按固定报价份额结算，即使 internal_test 的实际账本扣费为 0；失败按对应份额释放。账务 charged/refunded 独立记录实际数值，不能把授权额度称为实际扣费或供应商账单，也不能悄悄让免费账户绕过生成数量/预算限制。每步骤输出数来自已批准 prompts，不把 core `maxToolCalls` 当图片 outputLimit。
- 需保留同一步骤新幂等 key 的别名映射；原 key 不能被不同输入复用，不同用户同 key 互不冲突。唯一 output/artifact 关系避免重复作品；数据库检查覆盖正报价、合法 slot index 及 `0≤refunded≤charged`。

### 3. 持久执行与退款

- 实现 `get/findCreated/claim/beginSubmission/observe/failBeforeSubmission/attention/release` 的真实数据库行为。新建 repository/client 能恢复原 job/attempt；数据库可信时钟、单调 fence、唯一提交意图，拒绝旧 worker 写回/释放。恢复 submitting 变为 unknown 并查询原任务，不重发。
- 锁序固定为账户→core run/approval/step/reservation/slot→图片业务 job/slot→产物/账本/事件。所有会碰 core 结算和图片状态的事务都使用同一顺序，不能先锁图片再反向锁 core；可复用 core 导出的锁/结算入口。只读元数据预查可帮助取得 runId，但锁内必须重查归属和映射。
- `observe` 同事务保存终态/OutputImage、账本退款、slot 幂等凭据以及 `settleAgentReservationInTransaction()`。单张确定失败只退该张实际已扣款，unknown/pending 不退；已知 providerTaskId 与 not_submitted 矛盾时保持原未决状态。W1 的可信未提交证据语义保持有效。
- 成功、部分成功、全失败根据逐张可信状态投影到既有 GenerationJob；若旧枚举无法表达 attention/partial，sidecar 保留真实细分状态并采用不会误报完成的兼容投影，记录映射。不得把 pending/unknown 当成功或因为父 run 取消丢弃已提交任务的恢复责任。
- 兼容投影固定为：queued→created，running/attention→generating，全成功→completed，全失败→failed；仅在所有 slots 已确定结束时 partial→completed，并在私有 sidecar/安全元数据保留部分失败信息。未来 Agent 查询必须返回细分状态及逐张结果，旧页面沿用已有成功 OutputImage 展示；任何未决 slot 都不能进入 completed。
- core 的 jobId 是已创建业务任务：供应商未提交由图片领域退款/结算处理；回填 core 必须根据可信业务终态和实际共享结算，不能返回 core `not_submitted`、删除 jobId 或再次报价结算。

### 4. 引用、产物与 usage

- 实现 W2 adapter 所需的 Prisma 引用 loader、幂等 artifact writer/reader、usage recorder，所有媒体 IO 通过注入的窄对象存储 port。可以先用 fake bytes/store 验证真实 DB 凭据，不接环境配置。
- loader 从真实 UploadedAsset/ImageContent/人物关系核对 user、SHA、版本/归档状态并按输入顺序取固定原始字节。图片 adapter 现有解码/hash 校验继续有效；缺失/变化失败关闭。
- 产物先在事务外写不可变对象并可读回验证，再通过数据库唯一键发布完整 receipt。唯一 scope 至少 user/job/slot attempt/outputIndex/inputDigest/model；不同内容冲突，不能覆盖已有作品。数据库发布失败留下的孤儿对象不能被当成成功，但后续可以依赖可信、完整 receipt 找回。
- `find()` 只返回当前账户完整可读的原 attempt 产物。缺失不证明供应商未提交；写完 receipt 后 observe 崩溃，重启必须找回同一产物且只生成一个 OutputImage。媒体存储 key/URL 不从模型输入取得，公开读取时再生成可访问链接。
- 可将稳定 artifactId 作为唯一 OutputImage ID；成功 observe 才创建业务 OutputImage。保持旧下载路径的受控生成目录/存储域校验，禁止以任意外部 URL 冒充本方对象；旧 `putGeneratedImage()` 的覆盖写入不能直接当 `writeOnce`。本批用注入的不可覆盖存储 port，不改变旧 storage 行为。
- usage 按 scope 幂等保存供应商实际报告，重复不累计，未报告不能写成 0；不把估算金额记成实际账单。

## 隔离验收

使用真实全量 migration、新建隔离库、两个独立 PrismaClient 和注入 fake provider/store。测试日志不显示连接串/随机密码/字节/完整 prompt。至少实际覆盖：

1. core beginSubmission 经真实图片准备器创建一个 GenerationJob、一次消费、固定 slots 与唯一映射；10 次并发/重放不重复；同 key 不同输入拒绝。
2. 任一创建/账务/映射写入故障，预算、job、账本、step、事件全部回滚；余额不足也全部回滚。
3. 标准收费与 internal_test；4 张图 2 成功、1 确定未提交退款、1 unknown：保留成功、仅退一份、unknown 占用保留；重复回调/账户模式变化不增币。
4. 重启、并发 claim、lease 过期接管、旧 fence、审批撤销/过期/改计划/取消阻止新发送，已提交恢复仍可收敛且不重发。
5. 跨用户 job、run、approval、asset、character、artifact 拼接拒绝；输入或 hash/order/model/prompt 变化拒绝。
6. 存储完成后 receipt 发布失败、receipt 成功后 observe 失败、成功回包丢失、重复/冲突内容、读回损坏；只从可信产物恢复，OutputImage 和退款均不重复。
7. 原图片 73 项及 core 对接必要回归通过。新增 DB 测试必须真正执行，不能 skip 后标通过。

提交准确文件清单、schema/migration 差异、导出接口、实际命令/数量、清理结果与剩余接线点，本单改为 `[待验收]`。本批完成只说明真实数据库与注入媒体依赖闭环，不代表网站入口/真实供应商/生产上线验收。

## 执行记录（2026-10-16）

### 交付与冻结

已完成 core 事务准备器→真实 GenerationJob/消费账本→持久图片执行→不可变产物凭据→OutputImage/退款/共享 reservation 结算的本地闭环。媒体依赖使用显式注入的 fake provider/store，数据库测试实际执行全量 migration。原 W1、W2 交付记录保留。

schema 和已生成 Prisma client 自此冻结，交回统筹串行验收。本批没有修改 core、旧业务实现、Hypit 源码、route/MCP、UI、视频、Expert、package/lock 或旧 migration；未运行全局 typecheck、真实媒体请求、生产迁移、常驻 Worker、commit/push/deploy。

### 准确文件与接口

| 文件 | 本批变化与可接线接口 |
| --- | --- |
| `apps/web/lib/jobs/image-business-preparer.ts` | 新增 `createImageBusinessPreparer(options): BusinessPreparer`；导出 `ImageLocalPricing`、`ImageBusinessOptions`、`imageInputFromAction`、`checkImageAuthorization`。同步本地定价显式注入，使用 core 传入 transaction。 |
| `apps/web/lib/jobs/image-prisma-repository.ts` | 新增 `PrismaImageRepository(client, options)`，实现完整 `ImageRepositoryPort`；导出 `imageBusinessOutcome(job)`，保留业务 jobId 与已实际共享结算的 usage。 |
| `apps/web/lib/jobs/image-prisma-shared.ts` | 新增共享锁、归属/映射复核、DB 时钟 lease/fence、行投影、scope 与固定错误辅助；核心入口为 `withImageLock`、`readImageRow`、`imageJobFromRow`、`assertImageLease`、`scopeForRow`、`assertArtifactScope`。 |
| `apps/web/lib/jobs/image-prisma-references.ts` | 新增 `checkImageReferenceRows`、`createPrismaImageReferenceLoader(client, store, config)` 与 `ImageReferenceLocation`；验证真实资产/内容/人物版本，事务外按顺序读取固定 canonical content。 |
| `apps/web/lib/jobs/image-storage-port.ts` | 新增 `ImmutableImageStore.read/putIfAbsent`、`ImageStorageConfig`、`originalImageKey`、`generatedImageKey`、`generatedImageLocation`；存储配置显式注入。 |
| `apps/web/lib/jobs/image-prisma-artifacts.ts` | 新增 `createPrismaImageArtifactStore(client, store)`（writer/find）与 `createPrismaImageUsageRecorder(client)`。 |
| `apps/web/lib/jobs/image-provider-adapter.ts` | 仅将已有图片校验与稳定 ID 辅助导出为 `inspectImageBytes`、`imageArtifactId` 并更新内部调用名，供真实持久化适配复用；未改变 provider 行为。 |
| `apps/web/prisma/schema.prisma` | 追加下述四个 sidecar、必要反向关系与两个复合唯一索引；无旧字段删除或改义。 |
| `apps/web/prisma/migrations/20261016200000_agent_image_jobs/migration.sql` | 新增建表、索引、复合外键与 CHECK；未修改任何旧 migration。 |
| `apps/web/scripts/tests/agent-image-postgres.test.ts` | 新增 21 个实际执行的 DB 子测试及 1 个父测试；复用原隔离 PostgreSQL helper，没有改 helper。 |
| `.codex-tmp/commerce-agent/image/` | 保存本批 schema 开工快照、schema diff、Prisma 隔离工具与 diff SQL、进度、最终测试日志和 `validation-2026-10-16-w2c.md`。局部类型检查沿用 `tsconfig.w2.json`。 |

### schema / migration 精确变化

- `AgentImageJob`：保存 core step/父 attempt/reservation/实际 approval revision、两套 input/quote digest、冻结输入/报价/参考位置、实际扣退额、图片状态及独立 lease/fence。`core_attempt_id`、`run_id/step_key` 唯一；业务 job/user、step/run/attempt/user、approval/run/user、reservation 以外键绑定。
- `AgentImageIdempotency`：`user_id/idempotency_key` 主键，复合 FK 绑定同账户 job；同一步骤新 key 只添加原 job 别名。
- `AgentImageSlot`：稳定 slot attempt 主键，`job_id/output_index` 唯一；完整父归属复合 FK、共享 reservation slot 复合 FK、OutputImage/job 复合 FK。提交意图、实际扣退、usage、唯一结算凭据和唯一 output 关系持久保存。
- `AgentImageArtifact`：稳定 artifact ID、attempt、job/index、storage key 的唯一约束与完整 slot 归属 FK；保存 scope、SHA、MIME、大小及本方 storage key，不保存供应商下载 URL。
- 旧模型只追加 `GenerationJob.agent_image_job`、`OutputImage.agent_image_slot`、`AgentApproval.image_jobs`、`AgentStep.image_job`、`AgentReservation.image_jobs`、`AgentReservationSlot.image_slot` 反向关系，以及为 FK 服务的 `GenerationJob(id,user_id)`、`OutputImage(id,job_id)` 唯一索引。旧必填字段和枚举保持原样。
- 新表 CHECK 覆盖图片 reservation 单位、合法状态、正审批 revision/报价、0–3 slot index、扣退额边界、lease/提交字段成对、终态与 output/settlement 一致，以及产物 ID/key/MIME/大小/SHA 格式。与开工快照的 diff 无删除行。

| SHA-256 对象 | 值 |
| --- | --- |
| 开工 schema 快照 | `84BCE8F60A7D585968C508B11F806631F4287CE2B7270456216F797F747A0883` |
| 交付 schema | `F7ECDB5FFD45FD6C011A8117239FA8C65CBAC17F3800C1369627C0CC0A041895` |
| 新图片 migration | `0975DD3E5BBCA3089B93F226613396BD4FDB85E066EA43C9B6E0A9BD6D607755` |
| 原 `20261016160000_agent_runtime` migration（未变） | `1FEB0F32B62D065AF64BCEB841A6B70896FDB16C422BEAFBB5A45999331BB68B` |

### 事务、授权与结算边界

1. 唯一新建入口是注册给 core 的准备器。核对已持久 step、批准 action、实际 approval revision、父 reservation 和同步本地报价；同事务分配共享 slots、创建 GenerationJob、调用一次 `consumeCredits()`、建立 sidecar/幂等映射并由 core 保存 step.jobId。回调不另开事务、不做文件或网络 IO。
2. core canonical digest 与图片规范化 digest 分开保存与复核；工具输入采用严格字段白名单，不能提供身份/审批/价格/providerModel/存储路径覆盖。首参考真实资产只是旧 GenerationJob 的兼容锚点，角色、顺序和逐张 prompt 字节不变。
3. `createAtomic()` 仅对完全匹配的已存在 job 重放或添加别名；没有准备器绑定的新建返回固定 `image_preparer_required`。不同账户 key 独立，同 key 不同输入拒绝。报价版本和逐张金额由注入的同步本地定价提供，没有内置生产价格。
4. 所有变更沿账户→core run/approval/step/reservation/slot→图片 job/slot→receipt/账本顺序持锁。图片 lease/fence 独立，使用数据库时钟。旧 worker 不能写回/释放；接管 submitting 转 unknown，恢复原 attempt，不重发。
5. `beforeSend` 再检查撤销/过期/计划/取消/预算/输入/定价/素材和人物版本；已有占用按现有份额复核，支持 core 已处于 waiting_job。取消会阻止新 POST，但不会阻止已提交任务的产物恢复及结算。
6. 成功写 OutputImage、图片终态和共享份额结算在同一事务；确定失败退款、slot 终态和共享份额释放同事务。unknown/pending 保留占用。`internal_test` 实际扣退为 0，但仍按批准报价结算/释放授权额度。状态与账本幂等由数据库记录及事务保证。
7. 兼容投影遵循规格：queued→created，running/attention→generating，全成功及完全终结的 partial→completed，全失败→failed。元数据保留细分状态与成功/失败/未决数量；未决不标 completed。`imageBusinessOutcome` 始终保留业务 jobId，全失败使用业务终态 `failed/disposition: charged` 与已结算 usage，绝不以 core `not_submitted` 再次释放；此 disposition 不表示免费账户实际被扣款。

### 引用、不可变产物与审查修复

- 分别校验并冻结 UploadedAsset 与 canonical ImageContent 的本方路径；合法 SHA 去重允许两条 URL 不同。loader 读取固定内容位置后继续验证 SHA/MIME/大小及人物版本绑定。
- 产物在事务外写不可覆盖对象并读回校验，随后共同锁内发布完整 receipt；DB 发布失败留下的孤儿对象不能恢复为成功。OutputImage 只在可信成功 observe 时创建，稳定 ID 与 attempt 绑定。
- P1 已修复：receipt 已发布时，`failed/not_submitted` 在退款前以 `image_submission_evidence_conflict` 拒绝，processor 保持 unknown 和原恢复责任。测试覆盖 receipt 先提交与失败先提交两个顺序；后者拒绝迟到 receipt，不放宽 writer 对失败 attempt 的限制。
- P2 已修复：不再错误要求去重资产 URL 等于内容 URL，仍逐一验证同账户受控路径并冻结两者。
- usage 仅幂等保存供应商报告的有效 token 值，缺失留空，不累计重放、不估计实际金额。
- 独立只读接口盘点使用实际 spawn 参数 `task_name=w2_provider_audit, model=gpt-6-sol, reasoning_effort=medium, fork_turns=none`；实现审查及定向复核使用 `task_name=w2_adapter_review, model=gpt-6-astra, reasoning_effort=high, fork_turns=none`。子代理未改文件、未执行测试；主代理完成全部写入及验证。定向复核确认两处修复可关闭，未发现新增 P1/P2。

### 实际验证与清理

以下三项 Prisma 工具命令在仓库根执行，均 exit 0；从无 `.env` 的 ASCII 临时目录使用显式无凭据占位配置运行，未连接既有数据库：

```text
node .codex-tmp/commerce-agent/image/prisma-tooling.cjs validate
node .codex-tmp/commerce-agent/image/prisma-tooling.cjs generate
node .codex-tmp/commerce-agent/image/prisma-tooling.cjs agent-sql
```

最终以下命令在 `apps/web` 执行，均 exit 0：

```text
node node_modules/typescript/bin/tsc -p ../../.codex-tmp/commerce-agent/image/tsconfig.w2.json
npx --no-install tsx --test --test-reporter=spec scripts/tests/agent-image-*.test.ts scripts/tests/agent-core-*.test.ts
```

局部严格类型检查无输出。最终 **152/152 pass，0 fail，0 skipped，0 cancelled**，耗时 19740.4718 ms；计数为原图片 73 + 新 DB 22（21 子测试及父测试）+ core 57。新 DB 测试真正执行全量 migration、至少两个独立 PrismaClient、断连后新 client 恢复和 fake 媒体闭环。覆盖并发/幂等、三处独立写故障与余额不足完整回滚、收费/免费四图混合状态、退款事务失败、lease/fence、撤权/变更后零 POST、跨账户拼接、不可变对象/receipt/observe 各阶段故障、响应丢失、冲突内容、读损坏与并发结算顺序。

早期验证发现并修正两项测试夹具问题：报价版本变化应预期 core 的 `quote_changed`；对白图 tint 未形成不同字节，改用确实不同尺寸/颜色并断言 SHA 不同。局部 tsc 曾发现安全 manifest 的联合类型需先收窄，已修正。之后复核轮 151/151 通过；补充三种真实写入故障断言后的最终轮为上述 152/152。未通过结果未计为验收成功。

完整最终输出见 `.codex-tmp/commerce-agent/image/w2c-final-tests.log`，包含 `agent_postgres_stopped_and_cleaned` 与 `image_postgres_stopped_and_cleaned`。最终只读检查：`lamp-agent-pg-*`、`lamp-image-prisma-*` 临时目录均为 0；所有测试 client 在 helper 清理前断连。生成客户端的 `relativeEnvPaths.rootEnvPath=null` 且未配置 schemaEnvPath；新增运行模块没有生产 DB 单例、自动环境读取或直接网络调用。

统筹串行复验补记：统筹已对当前最终 core+图片 8 文件复跑 152/152、0 fail/skip，并随后执行全局 `npm run typecheck` exit 0，确认 P1 关闭。主代理只读核对 `.codex-tmp/commerce-agent/validation/wave2c-core-image-tests.log`（152 pass，0 fail/skip/cancelled，18986.9767 ms）；全局 typecheck 是统筹执行结果，本聊天未重复运行。最终 repository SHA-256 为 `230C21F73E618D1D8DA790CF512BAB6D903F829EFE189871AC487B6D072407EB`，DB 测试为 `B28104201C3C8F0A2CFEF5FB208F49E3EABA9E1BA6559A8575B5F79D0AD1BE5A`，与统筹及复核版本一致。schema/client 已冻结，可释放后续串行验证。

### 剩余接线点与验收范围

后续入口负责显式注册准备器、提供实际同步本地定价/版本、注入 PrismaClient/受控存储配置/真正原子不可覆盖的对象存储实现/provider registry，并驱动持久执行与 core 结果回填。原同步 API 未切流；本站入口、真实供应商/对象存储、Worker 调度与生产部署仍由后续对应任务验收。本次通过只证明真实隔离数据库与注入媒体依赖的闭环。
