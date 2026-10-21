[待验收]

# 图片任务 Wave 1：创建/执行分离、幂等与故障恢复

依据：用户已批准自有 Agent 方案并要求统筹分派实施。先读 `AGENTS.md`、`tasks/LAMP-AGENT-CONTROL.md` 和总方案。当前只新增隔离的图片命令/执行模块，不替换现有 API。

## 独占范围

`apps/web/lib/jobs/**`、`apps/web/scripts/tests/agent-image-*.test.ts`、本任务单、`.codex-tmp/commerce-agent/image/`。不改现有 generation、credits、providers、MCP、route、schema、package 或 Expert 文件。

## 只读依据

`lib/generation.ts` 的 `createAndRunGenerationJob()`、`lib/credits.ts`、`lib/image-models.ts`、`image-reference-contract.ts`、`image-references.ts`、`providers/*`、`app/api/v1/image-jobs/route.ts`。当前已验证模型仅 1:1，1–6 参考、1–4 输出；当前 generation 仍同步等待。

## 任务

1. 新建 `lib/jobs/image-contracts.ts`、`image-service.ts`、`image-processor.ts` 及必要最小文件，明确 create、claim/execute、reconcile 的边界；所有外部行为通过 repository/provider port 注入。
2. 设计并实现原子 create port：同一用户/幂等键同输入返回同一 job，不同输入冲突；校验 owner、现有模型/比例/引用契约；job、一次扣费和调用步骤映射不能分两次事务。只创建另一用户同 key 不可串号。
3. Provider 执行必须固定 job 模型/输入，记录 attempt/fencing/唯一提交意图；不得在 recover 中再次调用 create 或 consume。结果未知进入 attention，不自动重试或切模型。
4. 明确部分成功、失败和退款的幂等结算边界：已有成功结果保留，退款不超过实际已扣部分，重复回调不重复退/扣。不要自己发明新的价格规则；费用通过注入的既有规则/明确整数输入传入。
5. 实现内存参考仓库/fake provider 测试所需最小实现，证明故障窗口；明确此实现不用于生产。
6. 交付一份提取清单：后续对 generation/credits/route/Prisma 需要的准确函数/字段/事务边界，以及必须保持的旧接口语义。写入本任务记录，不修改这些文件。

## 验证

相同 key 并发 10 次只创建1个 job/扣1次；同 key 不同输入409语义；跨用户无素材权限；非1:1拒绝；创建成功但响应丢失后返回原job；执行完成后重复回调只结算1次；部分失败保留成功图；超时结果不明不重发；lease过期旧Worker不重复提交；批准范围变化不提交。

测试名 `agent-image-*.test.ts`，使用现有 tsx，不连数据库/供应商。不要以 mock 通过声称真实 GenerationJob 已改为异步。

## 完成记录

提交实际代码、测试输出、导出接口、后续接线清单，任务改 `[待验收]`。内核工具由另一个对话负责；本批不写 `lib/agent`，双方由统筹在验收后接线。

## 执行记录（2026-10-16）

### 已实现与文件

仅写入下列独占文件；保留共享工作区既有改动，无分支切换、commit、push 或部署。

| 文件 | 交付 |
|---|---|
| `apps/web/lib/jobs/image-contracts.ts` | 服务端 Actor/命令、固定输入/逐张 attempt、报价/预算/账务快照、原子 repository 和 provider ports |
| `apps/web/lib/jobs/image-service.ts` | `createImageService()`、`normalizeImageInput()`、`imageInputDigest()`、`imageQuoteDigest()`、`validateImageQuote()`；报价前幂等重放，不执行 provider |
| `apps/web/lib/jobs/image-processor.ts` | `createImageProcessor()` 返回 `execute()` / `reconcile()`；只处理原 job，不包含 create/consume 依赖 |
| `apps/web/lib/jobs/image-memory-repository.ts` | `InMemoryImageRepository` 及 seed 类型；原子创建/预算/扣费/映射、fencing/提交意图、逐输出幂等结算参考实现 |
| `apps/web/lib/jobs/image-fake-provider.ts` | `FakeImageProvider`、`FakeImageReply`；模拟明确未提交、已提交后断连、pending 和原 attempt 查询 |
| `apps/web/scripts/tests/agent-image-jobs.test.ts` | 28 项离线行为测试（含下文 P1 修复） |
| `.codex-tmp/commerce-agent/image/validation-2026-10-16.md` | 首轮 22 项真实命令、退出码和完整 TAP 输出 |
| `.codex-tmp/commerce-agent/image/validation-2026-10-16-p1.md` | P1 修复后 28 项真实命令、退出码和完整 TAP 输出 |
| 本任务单 | 执行记录与下一批接线清单 |

本次未为复刻目的触碰 Hypit 源码：**否**。未新增依赖，未读取/输出凭据，未连接数据库/供应商，未产生付费外部调用。

### 导出边界与状态

- 创建：服务端传 `ImageActor` 与 `ImageCreateCommand`，先校验现有模型/1:1/1–6 引用/1–4 输出，再进行 `findCreated()`。重放使用已保存报价，不依赖当前报价服务；未命中才调用注入的 `ImagePricingPort.quote()`。最终 `createAtomic()` 始终重查唯一性。同用户 key 或同 run/step 绑定原 job；不同输入/步骤/审批版本为 `image_idempotency_conflict`（409）。不同用户同 key 完全隔离。
- 原子创建同时校验 run/approval、输入/逐张报价摘要、素材归属/人物版本/摘要、余额与共享批准限额，写入 job、逐张稳定 attempt、积分预算占用、一次业务扣费与步骤映射。`outputCredits` 是既有规则注入的正整数数组，不自行定义图片售价；内部测试账户实际扣费为 0。
- `ImageInput.prompts` 保存每张最终 prompt，保持字节内容；模型及 providerModel 固定、引用保留原顺序与 SHA-256、人物版本/索引及可选 brandVersion。处理器从已保存 job 取值，不重新规划或切换模型。返回的对象是隔离快照，调用方修改不会修改仓库。
- 执行：`claim()` 领取租约并递增 fencing；provider 预处理结束后必须在唯一一次 POST 紧前 `await beforeSend()`，由 `beginSubmission()` 原子复查租约、输入引用、审批/报价/限额并保存唯一提交意图。每个输出固定一个 attempt，不允许内部 POST 重试。网络/文件操作均在事务外。
- 恢复：过期的 `submitting` 转 `unknown`；`execute()` 不执行 attention 或存在未解决提交的 job。`reconcile()` 只查询原 attempt/taskId，不创建任务、不再扣费；无查询能力保持 attention。明确的 `not_submitted` 才能按未提交结算；timeout/非法结果/提交 gate 未确认均保留占用。
- 结算：每张首个确定终态不可被重复或乱序回调覆盖；成功图保留，失败张仅退其实际已扣部分。输出、终态、预算 settled/released 和退款同一原子端口提交；累计退款不超过本 job 实际扣费。全成功 `completed`，部分成功 `partial`，全明确失败 `failed`，未知 `attention`。恢复查询已完成任务也不重复结算。
- 账务只含平台积分；`reservation` 为授权预算投影，不代表供应商 coins、人民币或第二份账本。`outputCount` 在此参考实现按创建的输出槽位累计约束，失败也不自动重新开放尝试次数。

### 首轮实际验证（P1 修复后的当前结果见文末）

工作目录：`apps/web`。

```text
npx --no-install tsx --test scripts/tests/agent-image-jobs.test.ts
退出码：0
1..22
# tests 22
# suites 0
# pass 22
# fail 0
# cancelled 0
# skipped 0
# todo 0
# duration_ms 628.7688
```

完整输出见 `.codex-tmp/commerce-agent/image/validation-2026-10-16.md`；`image_provider_submit_interrupted`、`image_worker_lease_lost`、`image_provider_observation_invalid` 是故障注入预期的固定安全日志，无原始异常或私密内容。

另运行仅本批文件与其纯契约依赖的严格检查（非项目全局 typecheck，不使用增量缓存）：

```text
node node_modules/typescript/bin/tsc --noEmit --strict --target ES2022 --module esnext --moduleResolution bundler --esModuleInterop --skipLibCheck --types node lib/jobs/image-contracts.ts lib/jobs/image-service.ts lib/jobs/image-memory-repository.ts lib/jobs/image-processor.ts lib/jobs/image-fake-provider.ts scripts/tests/agent-image-jobs.test.ts
退出码：0；输出为空。
```

初版 19 项通过；独占 tsc 初次发现 union 判别收窄问题，拆分 `failed` / `not_submitted` 分支后修正。只读审查发现重放依赖重新报价、明确未提交正常返回未结算，以及 gate 未确认后可再次执行的缺口，均已修复并补回归；后补最终 prompt 字节保留/6 引用与 4 输出边界，共新增至 22 项，未改既有测试。

覆盖：十次并发幂等、跨用户同 key 与读权限、409 冲突、无素材权限、非法模型/比例/引用/输出、原子余额与预算拒绝、创建响应丢失、报价不可用重放、固定输入/attempt、重复成功/失败回调、部分退款/免费账户、超时停止后续输出、taskId 查询、无查询能力、提交意图落盘后崩溃、预处理租约过期旧 Worker 的 gate 拒绝、旧 Worker 写回拒绝、审批和素材变化、供应商完成但尚未保存、结算后响应丢失。

子代理均只读、未写共享文件：旧接口提取实际 spawn 参数 `gpt-6-sol / medium`；独立逻辑审查实际 spawn 参数 `gpt-6-astra / high`，其修复范围复核无新增可行动问题。测试和类型检查由本实施对话实际执行。

### 下一批准确接线清单（仅提取，本批未修改）

以下行号为本次读取时位置，接线前需重新核对磁盘。

1. **拆分 generation 的创建与执行。** `apps/web/lib/generation.ts:590` 的 `createAndRunGenerationJob()` 继续保留旧入口包装及 `{ok:true,jobId,creditBalance}` / `{ok:false,reason,status?}` 语义；`670–853` 为现有创建事务，`808–841` 创建 GenerationJob、调用 `consumeCredits()` 并写 billing。新增原子 adapter 应把 run/approval 锁、预算、step 映射和幂等唯一性放进这个同一事务。`734–760` profile 分支的 `generateScene()` 目前在事务内，提取时移至事务外并固定最终 prompt；任何外部规划或对象读取不能进新原子 create。
2. **持久化执行所需快照。** 现有 `promptList`、`compositionReferenceList`、prepared 引用 bytes 只经内存传递（`generation.ts:843–850,874–894`）。下一批需保存逐输出最终 prompt、引用资产/内容 SHA/私有不可变位置、角色顺序、人物版本与索引、品牌版本、模型/providerModel、platform/aspect、报价版本及摘要、实际 chargedCredits/billingMode，不能仅从 `prompt_text` 重建多个不同 prompt。bytes 不直接进 job 表；在 provider 预处理阶段按已保存位置读取并复核 SHA。
3. **保持现有引用检查。** `image-reference-contract.ts:20–53` 的 `parseImageReferences()` / `imageOutputCount()` 已被本模块复用；真实 adapter 仍必须用 `image-references.ts:41` 的 `prepareImageReferences()` 在事务外读取/固定内容，及 `:68` 的 `recheckImageReferences()` 在账户锁内复核资产、人物版本/归档、路径、内容摘要与位置。内存资产 registry 不替代真实存储和人物关系检查。旧单资产/模板/profile/composition 四路输入需在下一批 prepare 层转换为固定输入，本批新服务只接 prepared 多参考形式。
4. **一次业务扣费与幂等退款。** `credits.ts:25` 的 `consumeCredits(tx,userId,amount,jobId,note)` 已锁 User，标准账户写 consume 账本；内部测试账户返回 `chargedCredits:0,billingMode:internal_test`。直接复用，禁止 AgentStep 额外扣图片费。`credits.ts:64` 的 `refundCredits()` 按同 job 净账本封顶，仍需置于输出终态 CAS 的同一事务；逐输出结算唯一键阻止重复回调。现价只读证据为 `generation.ts:52–56` 的 `CREDIT_PER_IMAGE=1`，由统筹选择提取既有规则或注入明确整数报价，本模块不把测试用的 2/3/4 等数值当产品价。
5. **Agent 与图片共用一个预算占用。** 根据统筹补充，core 的 `image_credit` 与本模块 `platform_credits` 在 adapter 明确映射为同一平台积分单位；`ImageJob.reservation` 只投影同一个 `AgentBudgetReservation`，不能先 core reserve、再 image reserve 形成两份占用。若 core 已建立该 step/attempt 的占用，原子 create 应在持有 run/approval 锁的同一事务核对其归属、输入/报价摘要、版本、金额和单位后绑定/复用；若尚无占用则在该事务创建。业务 `consumeCredits()`、job 与 `AgentStep.job_id` 也必须在此事务一次完成。未知/待提交占用不能提前释放；成功/失败结算更新同一行。Wave 1 两个内存参考不能直接串联视为生产事务。
6. **审批信任边界。** `actor.userId`、runId、稳定 stepKey、approvalId/revision 均由服务端鉴权与持久计划/审批记录解析，`ImageCreateCommand` 不是模型可自由构造的工具 DTO。下一批 adapter 必须同时绑定 core 的 planDigest、图片 inputDigest、quoteDigest/pricingVersion 与限额；模型不得声明“已批准”或自行提供授权 ID。审批 revocation、过期、范围/报价/参考变化在创建及 `beforeSend` 处再次检查。
7. **provider 与存储 adapter。** 将 `runGenerationPipeline()`（`generation.ts:910` 起）每 prompt 一次 `provider.generate()`（`970–987`）提取到 port：固定 `outputCount:1`、job 模型及快照，经 `GenInput.beforeSend` 贯通真正 POST 前 gate；`providers/types.ts:50–75` 的 attempt 状态须准确区分 `not_submitted / response_received / unknown`。禁止 provider 内部隐藏 POST 重试。同步供应商若没有任务查询，不提供假 query，超时需停 attention。成功媒体先在事务外幂等存储，返回受本 job 归属控制的 artifactId/SHA，再由结算事务创建/绑定 OutputImage；储存失败但上游可能完成也保持未知。现有 `generation.ts:1023–1042` 的存储、OutputImage 写入和 job 完成分离需收敛；usage `jsonb_set` 写入（`920–925`）不得覆盖新 billing/reference/attempt 元数据。
8. **Prisma adapter 所需字段与唯一性。** 保留现有 GenerationJob 的 user_id/uploaded_asset_id/template_id/scene_kind/prompt_text/metadata/platform_style/aspect_ratio/credit_cost/status/stage_hint；新增或关联持久化 user 范围 idempotencyKey、runId/stepKey、inputDigest/quoteDigest、approvalId/revision、固定输入/逐张报价、actual charged/refunded、lease_owner/lease_expires_at/fencing_token、attemptId/outputIndex/submissionIntent/providerTaskId/slotStatus/outputRef。至少唯一 `(user_id,idempotency_key)`、`(run_id,step_key)`、`(job_id,output_index)`、`attempt_id`/单提交意图、逐输出结算，以及现有 Agent 预算唯一键；同一步骤改 key 的别名也要有持久映射。claim/begin/observe 使用执行权版本 CAS。精确表形与迁移只由下一批统筹串行批准，不在本批伪造 Prisma 类型。
9. **保持旧 route/MCP 语义。** `app/api/v1/image-jobs/route.ts:15–64` 身份来自 `requireApiUser`；保留 asset_id/uploaded_asset_id 别名冲突、reference_assets 与 legacy 模式互斥、默认 platform/aspect、默认输出 3、错误 `{error:code}` 与无额度 409/资产缺失 404。当前 POST 同步 await pipeline 后仍用 HTTP 202 回 `{id,job_id,type:'image',status,image_model,image_count,reference_count?}`，本批未改变返回时机。新异步 pending/unknown 不能映射 completed。旧至少一张成功为 completed，新模块 partial 的公开映射与部分失败退款语义需下一批 adapter 明确，不能顺手改变旧入口。保留 `/api/v1/jobs/[id]` 和站内 generation GET 各自字段名、同用户查询及 outputs；历史缺 image_model 返回 null，不能重标默认模型。

### 未做与限制

- 本交付是隔离新模块及内存参考，不是持久化 Worker、数据库事务/跨进程原子性验证、真实供应商验收或上线。内存对象退出即丢失；崩溃测试是在同一内存仓库保存状态下中断/重建处理器，不能证明机器重启后的持久化。
- 未改现有 generation/credits/providers/routes/MCP/schema/package/Expert/UI/部署文件；现有 GenerationJob 尚未变为异步。未实现自动领取队列、真实回调认证、持久对象存储 adapter、人工核账/取消入口和租约心跳。执行 leaseMs 必须由接线层结合有界预处理/请求/存储时间配置；超出租约时拒绝旧写入并停到恢复路径，不能自动再生成。
- attention 的 queued 槽位保持隔离，无自动重新授权或重试；唯一意图已经存在而结果不明时保留预算和业务扣费，等待可信查询/人工核对。固定安全日志不记录供应商原文、凭据、私有输入。`ImageJob` 是服务端内部对象，公共事件/路由只能投影安全摘要。
- 全局 `npm run typecheck`、视频回归按控制单由统筹串行运行，本对话未声称其通过。未运行生产数据库/第三方服务或付费链路。
- 本批需要用户拍板的问题：无；后续 schema/adapter/旧 API 时机与退款兼容策略由统筹按 Wave 2 分派，不能直接把两个独立内存仓库接成生产实现。

## P1 验收修复记录（2026-10-16）

统筹独立复现：先返回 `pending(taskId)` 或 `unknown(taskId)`，后续 reconcile 报 `not_submitted` 时，旧 observe 会将它当作确定失败退款并释放预算；仍在供应商运行的任务随后成功也会被终态保护忽略。本轮确认并修复，原 22 项不能证明该窗口正确。

### 修复内容与接线要求

- `image-memory-repository.ts` 的 `observe()` 分离 `failed` 和 `not_submitted`。已有 `providerTaskId` 时，一律拒绝矛盾的未提交声明（即便带 `authoritative_lookup`）；仓库不修改状态/账务/预算，抛 `invalid_submission_evidence`。已有处理器的安全降级将此转为 `unknown/attention`，保留 taskId、原 attempt、扣费及预算占用。后续可信成功仍能结算，禁止重发。
- `image-contracts.ts` 新增独立类型 `ImageSubmissionAbsenceEvidence`，字段 `source: local_preflight | authoritative_lookup`、`attemptId`、`reference`，通过 `not_submitted.noSubmissionEvidence` 传入。语义与内核 `SubmissionAbsenceEvidence` / `noSubmissionEvidence` 对齐，未跨目录 import 或写内核文件。
- 无 taskId 但已有提交意图时也不能凭“查不到”退款：必须有匹配原 attempt 的可信审计证据，reference 为非空安全记录 ID。`local_preflight` 仅限仍为 submitting 且原提交 fence 与当前执行权一致；接管或 unknown 恢复必须使用 `authoritative_lookup`。有效证据随槽位结算保存；既有 gate 尚未使用的 `failBeforeSubmission()` 保存由服务端生成的本地预检证据。
- 权威证据必须由可信 adapter 根据供应商能证明“原 attempt 未受理”的响应生成并保存审计记录。**查询 404、暂时看不到任务、超时和空结果均只能是 unknown，不能映射 not_submitted 或 failed。** 本内存仓库验证证据绑定/结构及状态，不伪称已经验证真实供应商；下一批持久 adapter 必须保证 reference 对应真实的私有审计记录，模型不得构造证据。
- 确定的供应商终态 `failed` 保持原结算语义，即使已有 taskId 也可按实际扣费退款；不能与 `not_submitted` 混同。仍使用同一业务账本及原预算占用，没有新增预留或重复扣费路径。

本轮只改 `lib/jobs/image-contracts.ts`、`lib/jobs/image-memory-repository.ts`、独占图片测试、本任务单及独占验证记录；未改 key 别名路径或其他公共模块。

### 当前实际验证

先写回归，原实现运行实际退出 1：27 项中 23 通过、4 失败；前三条失败复现 `failed` 而非 attention，第四条发现未保存证据。修复并补仓库直接边界测试后：

```text
npx --no-install tsx --test scripts/tests/agent-image-jobs.test.ts
退出码：0
1..28
# tests 28
# suites 0
# pass 28
# fail 0
# cancelled 0
# skipped 0
# todo 0
# duration_ms 420.2828
```

```text
node node_modules/typescript/bin/tsc --noEmit --strict --target ES2022 --module esnext --moduleResolution bundler --esModuleInterop --skipLibCheck --types node lib/jobs/image-contracts.ts lib/jobs/image-service.ts lib/jobs/image-memory-repository.ts lib/jobs/image-processor.ts lib/jobs/image-fake-provider.ts scripts/tests/agent-image-jobs.test.ts
退出码：0；输出为空。
```

完整当前输出：`.codex-tmp/commerce-agent/image/validation-2026-10-16-p1.md`。新增 6 项覆盖 pending/unknown 已知 taskId 的矛盾声明与随后成功恢复、无 ID 无证据/错 attempt/晚到本地证据、权威证据一次退款、已知任务确定 failed、仓库直接拒绝及原 fence 本地证明；原 22 项未删改断言。

独立只读复核：复用本对话先前实际以 `gpt-6-astra / high` spawn 的 `image_review` 子代理，对本 P1 修复范围复核，无新增可行动问题；测试及 tsc 均由本实施对话执行，不依赖审查者自报验证。

限制仍为离线参考实现；未运行全局 typecheck、未改 schema/路由/既有 generation、未触碰 Hypit 源码、未读取凭据或产生外部付费调用。无需用户额外拍板。
