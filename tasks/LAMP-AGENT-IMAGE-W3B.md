[待验收]

# Agent 图片 Wave 3B：执行编排、取消收敛与不可覆盖存储

依据：用户已授权整体本地实施。W2C 图片持久化已验收，W3A session/API 正在最终验证；本单经统筹明确派发后执行。所有测试用新建隔离库、fake 模型/图片 provider 和临时本地对象，不能领取真实业务任务或访问真实云存储。

## 单一文件所有权

- 原图片聊天继续独占 `apps/web/lib/jobs/**`、`apps/web/scripts/tests/agent-image-*.test.ts`、本任务单、`.codex-tmp/commerce-agent/image/`。本批可在已有 jobs 中增加有界执行、心跳、取消等必要兼容增量，不做无关重构。
- 新文件建议：`image-agent-tool.ts`、`image-agent-runtime.ts`、`image-local-store.ts`、`image-s3-store.ts`，具体拆分可按职责调整。
- 只读导入已验收 core/session/provider/storage/图片模型契约；**不得改** `lib/agent/**`、`lib/agent-session/**`、API/UI、旧 storage/provider/credits/generation、视频代码、schema/migration/client/helper、package/lock、Expert/部署。不得 generate。
- 本批不实现全局扫描、常驻 worker 或生产依赖装配，只接受显式 user/run/job ID 的有界 wake。真实供应商、对象存储、生产/既有业务库、凭据读取、commit/push/deploy 均不授权。
- 可以先实现和纯测试；实际隔离 PostgreSQL 运行须待统筹明确释放（CORE-W3A 数据库阶段完成及代码冻结之后）。全局 tsc 由统筹串行执行。

## 1. core 工具与有界编排

1. 导出固定 `image.generate`、`requiresApproval=true` 的 ToolDefinition。validate/quote 使用已验收 `imageInputFromAction` 与同一实例/策略版本的本地 pricing；factory 同时提供对应 `createImageBusinessPreparer`，不能注册互不一致的报价来源。
2. Tool.execute 和 Tool.recover **只验证、读取、投影已经存在的 job**：core context.jobId 必须存在，按 actor owner 读取 core snapshot，核对 run/step/core attempt/inputDigest/step.jobId/业务管理标记和图片 job 的 run/step/规范化输入。禁止调用 createImageService、新建 GenerationJob、consumeCredits、provider.submit 或任何间接发送函数。不能把 core fence 当图片 fence。
3. ToolOutcome 复用可信图片业务状态及共享结算；job 已创建，不能回填 core `not_submitted` 或重复结算。partial 保留已有输出及对应 usage，unknown/未完成保持未决。现有 imageBusinessOutcome 可以复用；若细分 pending 状态，必须确保 nextCheckAt 有界且不忙循环，不改变已提交结果不明的语义。
4. 导出显式依赖的 `wakeImageAgent`（名字可调整），仅处理指定 owner/run：先一次有界 runAgent → 从持久 step 取图片 job → 一次有界图片处理 → 再一次 runAgent 回填。没有隐式默认模型、provider、存储、环境变量、队列扫描或常驻 interval。
5. 图片阶段先恢复 submitting/pending/unknown，再处理从未提交的 queued。必须解决“core 创建/扣费已提交，但 execute 前崩溃”以及“某张恢复后剩余 queued”两个窗口；不能只调用 reconcile 后永久留下 queued。只有无未决且授权仍有效时才允许通过现有 gate 发送 queued。若 attention 仍需人工处理，保持该状态，不能为了继续而清空它。
6. 原业务创建只由 core 事务准备器发生一次；本编排不重建 run/step/attempt/job/slot，不更换冻结模型、prompt、引用、价格或父/子 ID。重启从数据库恢复全部映射，不靠内存队列保正确性。
7. W3A planner 只生成 prompts；完整离线闭环还需显式 FakeModel 发冻结 action 并最终 finish，测试配置至少 2 次模型调用。HTTP WakeHint 是可重复提示；本编排不宣称已经有持久调度。并发 wake 必须通过 core/image 各自租约和唯一意图避免重复创建/发送。

## 2. 取消必须与 gate 原子竞争

- 增加图片侧的明确取消收敛入口。它必须在既有 `withImageLock` 锁序内重新读取 core 状态，校验当前 owner/run/step/job 映射和图片 lease/fence；仅 `cancel_requested/cancelled` 可触发取消路径。不能在事务外读到 cancelled 后无条件调用 failBeforeSubmission 冒充原子判断。
- 只处理真正 `queued` 且 submission_fence/intent/providerTaskId/receipt 均不存在的 slots，以本地未发送证据结束、仅退实际已扣积分并释放该份授权。与 beginSubmission 争同一锁，取消先赢则零 POST；gate 先赢则保留意图、费用和未知占用，不能事后把它改成未提交。
- 已成功保持成功，已提交/unknown 继续 reconcile 与产物收取。未决尚在时 core 不得 cancelled；所有槽位可信收敛后，再由现有 core 取消流程结束。重复取消/并发取消最多一次退款，internal_test 不增加账户积分。
- 审批过期/撤销、报价/素材变化应阻止新发送并保留明确 attention；不能当用户取消，也不能自动更换绑定审批或为旧 job 追加新尝试。用户随后明确取消时才处理剩余 queued。

## 3. 图片独立心跳与发送窗口

1. 默认图片 lease 60 秒短于 provider 默认 180 秒，不能靠“通常很快”保证成功。增加图片专用 heartbeat 端口与 Memory/Prisma 行为：DB 可信时钟、同 worker+fence 且尚未过期才能续租，不增加 fence，不复活过期 lease，不延长别人的 lease。新 TTL 有上限并校验安全整数。
2. processor/有界 wake 可启用串行、可停止的心跳；不能叠加未完成的 heartbeat Promise。退出必须清理定时器并等待在途心跳，不能测试结束后继续访问已清理数据库。旧未启用选项的调用保持兼容。
3. heartbeat 失败/lease 丢失后停止新 slot 和 beforeSend 授权；即使旧 DB lease 暂时仍有效，本轮也必须以单调停止标记关闭发送和业务终态写入。在途调用结果只能按未知/同 attempt 产物恢复处理，晚到成功可保留可恢复 receipt，不自动退款、重发或直接继续下一张。可将 AbortSignal 经本批 provider request/adapter 传入现有 provider 已支持的 signal，但不得改旧 provider 文件，也不能把 abort 当未受理证据。
4. 每次 wake 有主动执行总时限及输出数/恢复次数上限，同时覆盖两次 runAgent 的注入模型等待，不能只限制图片请求。请求超时、媒体/存储 IO 和续租均有明确退出路径；通过本批依赖包装阻止超时后迟到模型结果启动新提交/下一阶段，不修改 core。即使注入模型/供应商依赖没有及时响应 abort，也不能发起后续工作；已在途的 core 数据库事务只能按既有映射在下一轮恢复。超时之后晚到 receipt 可作为同 attempt 的可恢复产物，旧 fence 不得写业务终态或释放新 lease。
5. 保留现有唯一 gate：preflight/引用验证完成后、真正 POST 紧前执行一次；gate 已提交后取消/网络失败都视为可能已发送。不得用 try/catch 吞持久化失败再重新提交。

统筹中期裁定：停止信号必须传入本批图片写事务，在入口、拿锁后调用 work 前，以及 await work 后事务 callback 返回前检查；锁等待或事务内 await 期间发生停止应回滚，不能只取消调用方等待。最后一次检查是本地停止与该事务提交的裁定点：检查前已停止必须回滚；检查后已经进入提交的事务可能落库，下一轮按原映射恢复，不能承诺 JS AbortSignal 可撤回已提交事务。晚到 artifact receipt 发布不绑定本轮停止信号，继续允许保存可恢复产物。

执行 deadline 与清理分开记录：deadline 后不开始新业务操作，退出前等待已经启动的图片续租/写事务完成清理；真实 Prisma 操作沿用 `maxWait=15s + timeout=15s` 的数据库级上限，收尾最坏另需该有界宽限，不宣称总返回时间严格等于执行 deadline。注入的数据库端口也须遵守有界结束及停止契约，不支持永不结束的事务实现；测试用可控 Promise 证明等待真实结束，不能只 race 后当作数据库已清理。未响应取消的模型/媒体迟到结果继续隔离，不因此开启后续工作。

## 4. 真实本地不可覆盖对象实现

- 实现 `ImmutableImageStore`，root 必须由调用方显式传入的绝对路径；本批使用已核实任务临时目录，禁止默认使用生产/既有 public 目录。读只接受固定合法相对 key（uploads/ 或 generated/agent-images/），写仅接受本批 generated/agent-images 格式及匹配 MIME，不接受任意 URL、绝对路径、空段、`.`/`..`、编码绕过、反斜杠或 Windows 设备名。
- 最终路径必须解析并保持在 root 内。核对 root/父目录不经符号链接或 reparse/junction 逃出；在受控目录中执行。不能仅字符串 startsWith 判断路径安全。
- 使用同目录唯一临时文件，完整写入、同步、关闭后再用同文件系统原子“不覆盖发布”（如 fs.link）建立最终 key。不得以普通可覆盖 rename 或直接 final `wx` 写半文件替代。并发已有对象时比较完整 bytes/MIME，同内容为幂等成功，异内容报固定冲突且绝不覆盖。
- MIME 与允许后缀有固定映射，不用独立可错配 sidecar 伪装原子提交。返回前实际有界读回；实际读取累计字节受限，不能只信 stat 或 Content-Length。读到损坏/超限对象失败关闭。临时文件清理只限本次创建的已验证路径，不能递归删除用户目录；崩溃遗留临时文件不被当作已发布对象。
- 与 `createPrismaImageArtifactStore` 配合后，只有对象读回及 DB receipt 发布均成功才可报告成功。对象已写但 DB receipt 未发布是孤儿，不能假造成功；重复写相同 scope 可复用该对象。

## 5. 条件写入的 S3 接口实现（仅 fake 验证）

- 可使用已安装 AWS SDK，以显式注入的 client.send/bucket 实现独立 store，不能 import 旧 storage.ts 或读取环境凭据、自动建真实 client。依据 SDK 已有类型/正式契约，PutObject 必须带 `IfNoneMatch: "*"`，不能 fallback 无条件覆盖。
- 成功、412/已存在、回包不明都必须经 GetObject 有界读回核对完整 bytes 与 ContentType；匹配才幂等成功，异内容冲突，缺失/损坏/不确定则不发布 receipt。不能无限自动重试 PUT。读写超时/abort、真实读取长度和错误码需要固定边界，错误正文不外泄。
- 本批只验收注入 transport 的命令和故障语义，不验证真实 R2 兼容或认证，不真实调用云存储。生产装配继续关闭；只有后续服务行为验证后才能启用，不把 SDK 支持当作真实服务已经验收。

## 6. 必须验证

使用现有本地 PG helper 和全量 migrations，两个独立 client/runtime、fake provider/模型及本批临时本地 store，覆盖：

1. session service 建计划 → 人工批准 → core 准备器 → 图片输出/共享结算 → core 完成；一个业务 job/一次消费，每张输出唯一。同请求/重复/并发 wake 不增加 job、消费或 POST。
2. core 业务创建提交后 execute 前、tool 返回后驱动前、图片终态后 core 回填前崩溃；新 client 恢复原 job/attempt，只完成缺失步骤。
3. 4 张图中两成功、一 unknown、剩余 queued；unknown 未清不发剩余，找回原 receipt 后只发原 queued；partial、全失败、免费账户的输出/实际账务/授权份额准确。
4. gate 前、gate 后 POST 前、POST 后/回执落库前中断；提交不明无自动重发或退款；明确未提交可安全退款。已发布 receipt 与矛盾失败仍保持 W2C 保证。
5. 取消先于 gate 与 gate 先于取消的实际 DB barrier；queued 退一次，submitted/unknown 继续占用和恢复；取消后仍有未知时不进入 cancelled。并发反复取消不增币、不重复释放。
6. core/image 不同 lease 时长，真实/可控慢 fake provider 超过原 60 秒窗口的等价短时缩放验证；续租保持执行权，心跳丢失/到期接管、同 worker 字符串旧 fence、晚到 receipt、定时器清理。不能以整体加大 timeout 替代续租证明。
7. 本地并发同 key 同/异内容、半写故障、发布前崩溃/临时文件、读回损坏/超限、路径越界/符号链接、格式/MIME冲突，实际本地对象均不可覆盖；临时根安全清理。Windows 不能测试的机制明确记录，不能跳过后宣称通过。
8. S3 fake transport 检查真实 SDK command 的条件头/参数，412、PUT 回包丢失、Get 缺失/不符/超限/超时，永不无条件 PUT、不拉外部 URL。至少一次本地真实 store +真实图片 decode +实际 PG receipt/OutputImage贯穿，不能所有层都用 Map。
9. 全部原图片测试仍通过；定向加入已验收 core/session 的编排集成，不修改它们的代码或绕过权限/审批。公开输出/日志不含 credentials、provider 原文、私有 prompt 或对象地址。

交付实际测试命令/输出/数量、独占修改清单、故障恢复证据与临时库/对象清理结果。声明未为复刻读取 Hypit 源码；最终改为待验收并冻结，等待统筹全局检查，不自行接 UI、生产 worker 或付费验证。

## 执行记录

2026-10-17：本批实施及定向验证完成，代码冻结，等待统筹全局验收。

- 完成固定仅读 image.generate Tool/同源 pricing 准备器、显式 owner/run 有界 wake、恢复后继续原 queued、同锁取消退款、图片独立串行心跳与单调停止、真实本地不可覆盖 store 和 S3 条件 PUT 注入实现。
- claim、gate、heartbeat、cancelQueued、observe、failBeforeSubmission、attention、release 全部传递停止信号至 Memory/Prisma；锁等待/事务内停止回滚，退出等待实际在途事务。最后检查后的提交仍按原映射恢复，迟到 receipt 可保留。
- 新增6个 jobs 源文件：image-agent-tool、image-agent-runtime、image-work-scope、image-heartbeat、image-local-store、image-s3-store；兼容修改6个 jobs 文件：image-contracts、image-memory-repository、image-prisma-repository、image-prisma-shared、image-provider-adapter、image-processor。新增4个 agent-image 测试文件：runtime、runtime-postgres、local-store、s3-store。未修改既有测试断言。
- 实际局部 TypeScript 检查：`npx --no-install tsc --noEmit -p ../../.codex-tmp/commerce-agent/image/tsconfig.w2.json`，退出0、无错误。全局 typecheck 留待统筹串行执行。
- 实际完整图片与已验收 core/session 定向串行回归：**236 tests / 236 pass / 0 fail / 0 cancelled / 0 skipped / 0 todo，duration 70736.4698ms，退出0**。新增50个计数（含新PG父测试），既有断言未放宽；精确命令及原始输出见下列报告。
- 真实全量 migration 新隔离 PG、多个独立 client、session 人工审批、两轮 FakeModel、临时真实本地 store/图片解码/receipt/OutputImage/结算全部贯穿。取消竞争确认真实 PostgreSQL 直接/间接锁等待；claim 超时不留迟到 lease；事务内 OutputImage/结算停止回滚；迟到 receipt 仅同 attempt 恢复。
- 完整回归暴露并修正 Windows 默认 number inode 丢精度问题，所有文件身份校验改用 BigIntStats，原替换文件保护断言通过。心跳清理、停止链路及测试屏障问题经独立只读复核已关闭，未发现新增可操作问题。
- 清理实查：本批临时对象根0、隔离 agent PG 目录0、postgres 进程0。
- 未做与限制：无全局扫描/常驻worker/生产装配；无真实provider或云存储验证。S3 fake命令通过不等于R2实际服务兼容；本地root须受控。deadline后等待有界DB清理，不能承诺严格deadline内返回。没有触碰禁止目录/模块，没有读取凭据、访问既有/生产库、真实付费调用、generate、commit/push/deploy。
- 为复刻目的读取 Hypit 源码：**否**。需用户拍板问题：无。

详细证据：`.codex-tmp/commerce-agent/image/validation-2026-10-17-w3b.md`；原始测试输出：同目录 `validation-2026-10-17-w3b-tests.log`；冻结文件摘要：`w3b-freeze-manifest.json`。
