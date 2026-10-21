[待验收]

# Agent Wave 4A：显式依赖装配与一次性本地图片闭环

依据：用户已授权本地整体实施；CORE-W3A/W3C、IMAGE-W3B 已由统筹验收并冻结。本批把现有真实数据库、任务、媒体和 HTTP 工厂连接起来，提供可重复运行的一次性本地演示。当前仍没有真实模型/收费 planner 适配，也没有生产调度；本批不以离线演示冒充这些能力。

## 所有权、授权与不变量

- 由原图片专项聊天负责。仅新增 `apps/web/lib/agent-app/**`、`apps/web/scripts/agent-local-demo.ts`、`apps/web/scripts/agent-local-demo/**`、`apps/web/scripts/tests/agent-app-*.test.ts`、本任务单及 `.codex-tmp/commerce-agent/image/w4a/`。
- 已冻结 core/session/read/jobs/video 只读导入；不得修改这些模块、既有 routes、UI/账户/人物库/Expert、旧 provider/storage/credits/auth、schema/migration/client/helper、package/lock 或部署。不存在共享文件写入授权，遇到真实阻塞报告准确契约，不复制一份核心逻辑绕开。
- 统筹派发时明确释放本批隔离 PG 时段；只用原 `withIsolatedAgentPostgres` helper 和全量 migrations 新建临时库。禁止 generate、既有库/生产连接、真实外网/付费调用、环境凭据读取、commit/push。全局 typecheck 由统筹在交付冻结后串行运行。
- 产品装配代码不默认构造 fake、真实 SDK、Prisma 单例或环境依赖。fake planner/model/provider/auth/报价/种子数据只能存在于演示或测试文件，不能由生产 route、浏览器 header 或环境开关意外启用。

## 1. 产品级纯注入装配工厂

1. 新工厂接受调用方已创建的 Prisma client、同一个 ImmutableImageStore、ImageStorageConfig、同步 ImageLocalPricing、OfflineSessionPlanner、SessionCompilerPolicy、ModelClient、ImageProviderRegistration 列表、可选 usage recorder、显式 session authenticate/permissions，以及 WakeHint 和有界执行策略。所有账户身份、workerId、时限及策略来自可信服务器参数，不能从 request JSON/query 中选 endpoint、provider、userId 或 storage key。
2. 使用同一个 pricing 实例/语义连接 `createSessionCompiler`、`createImageAgentBinding` 与 `PrismaImageRepository`。同一个 storage 配置用于准备器、素材 resolver、引用 loader 和 read repository；同一个 store 用于引用读取、正式 artifact writer 与媒体读取。固定已支持图片模型与 1:1 契约，不改业务定价、不把离线演示积分叫供应商实付金额。
3. 将 binding.preparer 注册进 `PrismaAgentRepository` 的 `image.generate`；binding Tool 仍只读。provider 通过 `createImageProviderAdapter`，连接真实 Prisma references/artifacts。不能仅用 FakeImageProvider 成功回执伪造可下载作品；正式 bytes、receipt、OutputImage 三者须形成完整关系。
4. 用既有工厂组成 session service/handlers 与 read service/handlers。无需新增数据库或业务协议；返回可供宿主显式调用的这两组 handlers，以及 `wakeOwnedRun` 一类明确 owner/run 的后台方法。未启动任何事件循环或后台扫描；导入/构造工厂不产生 DB/对象 IO、模型、供应商或任务执行。
5. `wakeOwnedRun` 不暴露 HTTP endpoint，使用可信 actor、runId 和工厂固定执行策略。确认 session actor/权限及归属后复用 `wakeImageAgent`，保留超时、lease、heartbeat、取消、unknown 与恢复语义，不将 rejected/attention 解释成重建新 job。
6. WakeHint 仍只是可重复、可丢失的提示，不承诺至少一次交付。工厂不把 `enqueue` 偷换成同步执行、不自动 drain，不声称内存队列具备持久性。调用方显式控制唤醒，GET/SSE 永远不触发执行；重建装配后可凭原 owner/run 恢复。
7. 不新增不必要的公共 DTO、不输出 repository/private plan/receipt/provider 原文。不把传入依赖泄漏给 HTTP。工厂不拥有外部 client/store 生命周期，不能在一次请求或 wake 后 disconnect；一次性演示负责 finally 清理。
8. 能复用既有错误边界就复用。新增装配/路由错误必须是固定码，不能泄漏原异常、URL、假密钥样例或请求私有内容。配置不一致应在构造或原有提交门槛失败关闭，不能静默选另一种 pricing/store/provider。

## 2. 严格 HTTP 分发适配（只组合现有 handlers）

- 可在新 `agent-app` 目录增加 Request→Response 分发器，以便独立本地宿主调用。仅映射现有 W3A/W3C 的路径和方法；动态 id 交给既有严格 handler 校验，不绕过 Origin、session、Idempotency-Key、revision 或 no-store。
- 不增加生产 route 或额外 wake/管理员端点。未知路径/不支持方法固定 404/405；不要让尾部垃圾路径、重复解码、编码斜杠或前缀匹配落到其他 endpoint。路径分发不接任意外部 URL。
- SSE 保持流式并转发 request abort，不能全量 buffer SSE；既有实现是最多 100 事件的有限页流，发完主动 close，重连以 after/Last-Event-ID 验证严格递增，不新增长轮询。只读/错误响应仍沿用 no-store。各 POST/GET 的既有响应契约原样保留，不重新实现一遍参数校验。
- Node→Request 桥接不能在交给 handler 前无界缓存请求体：流式转交或采用不高于既有 32 KiB 的实际字节上限，不能只信 Content-Length。使用固定宿主 origin 构造 URL，校验实际 Host，不能让任意 Host 与 Origin 配对绕过同源规则。桥接连接/读取均设时限；SSE 断开只取消该订阅，不取消 run 或触发重试。

## 3. 一次性演示脚本与 HTTP 贯穿

1. `agent-local-demo.ts` 默认只显示用途并退出，必须显式 `--offline-demo` 才创建临时库/存储并运行。禁止读取 dotenv、默认 DATABASE_URL、真实 auth/provider/storage 配置；未知参数失败关闭。不增加 package script，不把脚本连接到 production/start。
2. 每次运行均由原 helper 建独占 PG；在本批临时父目录建独占真实 local store，准备两个虚构账户和可解码 PNG 素材。演示报价、离线 planner、按 plan/history 响应的脚本模型和生成真实 PNG 字节的本地 provider 全部显式构造。使用已安装 sharp，零新增依赖。
3. 用 Node HTTP server 仅监听 `127.0.0.1` 和系统分配端口，应用层 origin/host 固定为实际 loopback origin。只在该隔离宿主中用测试身份认证；不读取真实 cookie/token，不信任任意 userId。自动客户端仅请求这个动态端口，拒绝 redirect/外部地址。不得绑定 0.0.0.0，不启动常驻服务或扫描真实任务的 worker。
4. 自动依次通过真实 HTTP：列素材→创建会话→提交需求→查看计划与报价→带当前 revision/digest 审批→显式后台 wake→读取进度/SSE→列作品→获取/下载校验后原始 bytes。固定最多 1–4 张离线输出；模型至少展示 tool call 和结果回填后的最终回合。准备原素材可直接测试 seed，不增加上传产品能力。
5. 在审批前不生成，不通过手写 grantApproval 绕过 HTTP；在 create/approve 后明确由宿主调用 wake，不因 GET/SSE 隐式执行。断开 SSE 后重连带 cursor，验证同一持久事件序号而不是重复任务。SSE 客户端设置明确 abort 与总时限，退出等待实际 server/client 资源关闭。
6. 一次性脚本必须在成功/失败/中断的 finally 中关闭 HTTP、停止自身在途工作、断开全部 client，随后让 helper 清理 PG。明确跟踪并等待已启动 HTTP handler、wake、演示故障 provider/媒体和晚回 receipt 的真实有界 Promise 结束；server.close/abort 本身不证明 DB 或晚回工作已结束，不能 race 返回就清库。删除目录前检查绝对父目录、固定前缀、真实路径及非链接身份。不得清理其他目录或停止未由自己创建的进程。
7. 输出和保存简洁 JSON 演示报告：offline 标识、各阶段 HTTP 状态、作品数量/校验通过、重复请求与恢复防重结论、耗时和清理结果。报告不包含连接串/凭据/私有 prompt/完整 request/对象地址，不把演示图称为商品效果验证。中途失败退出非零，不能只写成功总结。

## 4. 必须验证的行为

- 工厂导入/创建零执行副作用；显式注入依赖正确共享；缺失/错配依赖失败关闭；session/权限/owner 边界保留。两组 handlers 和分发器 GET/SSE 零 wake。
- 实际 PG+local store+HTTP 的完整创建/审批/执行/作品闭环，并用账本、job/step、模型回合、receipt/OutputImage 和 provider 调用次数证明真实连接。禁止只断言 fake response 状态。
- 10 次并发同 key 同请求 HTTP 创建只产生一个 run；相同 key 不同需求冲突，重复审批不扩授权；重复 hint、重复 wake、重建工厂恢复均不新建 job、不多扣费、不多调用 provider。允许提示重复，不能要求 enqueue 恰好一次。
- 丢失 wake hint 后显式用已知原 run 恢复；创建 job 后返回前故障、unknown 已提交故障分别复用现有可控 fake 故障端口，证明恢复原映射或保留 unknown，不能重新 POST 付费。无需重复冻结 jobs 的所有低层锁竞争用例。
- 双账户 HTTP 访问 run/events/asset/artifact 均保持 404/零对象读取/零执行；跨 origin POST 拒绝，API key 或测试 header 在生产 handlers 不能变成 session。生产 session/read 仍在认证通过后因未装配返回503；未认证/跨 Origin 保持401/403。测试不调用真实 auth 取 cookie 或连接数据库，以生产模块静态导入边界检查加未装配工厂注入认证验证，不新增生产测试开关。
- 一次性脚本实跑成功并核对清理；故意注入失败/中止的测试同样清理端口/连接/目录。不通过真实付费或真实 R2 验证依赖。
- 本批测试使用真实原 helper，单线程串行运行；执行记录写实际命令、测试计数、退出码与清理证据，区分 unit/PG/HTTP/demo。既有 core/session/image 回归按统筹要求最终串行执行，不让子代理并行占 DB。

## 5. 交付

- 提交可审阅的新文件、一次性运行命令、固定能力/限制说明及无秘密报告，状态改为待验收并冻结 hash 清单，等待统筹最终全局验证。
- 明确仍未完成：站内 UI/上传整合、真实 planner/LLM 与 token 成本策略、持久调度发现/队列、反馈版本、真实供应商/存储服务验收、生产装配与部署。不得因为演示成功宣称整体项目完成。
- 执行记录声明未为复刻读取或复制 Hypit 上游代码；本批不得接触其源码。

## 执行记录

2026-10-17：本批实施及验证完成，文件冻结，等待统筹全局验收。

- 新增纯注入 `createAgentApp`、在途 Promise 跟踪、严格 Request→Response 分发器、仅 loopback 的 Node HTTP 桥接。共享同一 pricing/storage/store，通过正式 Prisma references/artifacts 连接冻结 session/read/core/image；构造零执行，后台 wake 显式验证 owner/权限，GET/SSE 零执行。
- 新增一次性 `--offline-demo` 脚本与四个配套文件。默认只显示用途，未知参数失败关闭；真实临时 PG/全量 migration/local store/PNG/HTTP，离线 planner/model/provider/报价仅存在于演示和测试。无生产入口或环境开关。
- 实跑闭环：10 并发同 key 创建一个 run，冲突409，当前 revision/digest HTTP 审批及重放；明确宿主 wake，两个模型回合；两张正式 receipt/OutputImage 对应 PNG，原始下载字节 SHA-256 一致；SSE 断开/cursor 重连对应持久事件。重复 wake、新 client/重建工厂恢复均无新增 job/扣费/provider POST。
- 新增六个 `agent-app-*.test.ts`，共 **42 个 Node 测试计数**：unit/CLI/装配/分发13、真实 loopback18、真实隔离 PG/HTTP/故障清理11（含父测试）。覆盖提交后停止、unknown 防重、owner/Origin/Host、生产未装配401/403/503、晚回 provider/artifact/media 的实际 drain、失败/中断与清理回调异常。
- 最终实际串行执行全部 core/session/image/app 测试：**315 tests / 315 pass / 0 fail / 0 cancelled / 0 skipped / 0 todo，duration 161869.0773ms，退出0**。既有273项全部保留；没有修改冻结测试或实现。精确命令与原始日志位于下列交付报告。
- 局部 strict TypeScript：`npx --no-install tsc --noEmit --project ../../.codex-tmp/commerce-agent/image/w4a/tsconfig.json`，**退出0、无错误**。全局 typecheck 依控制单留待统筹串行运行。
- 最终实际 demo：`npx --no-install tsx scripts/agent-local-demo.ts --offline-demo`，**退出0**，耗时11482ms，2张原字节校验通过，全部清理字段true。故障/中断报告正确为失败，端口关闭、client断开、真实在途工作结束后才清 PG/store；报告唯一文件以 `wx` 写入，不覆盖旧文件或链接。
- 清理实查：本批临时 store目录0、隔离PG目录0、postgres进程0。W3B及W3C冻结清单各20文件全部匹配。独立最终只读审查未发现新的可复现P1/P2。
- 未完成：站内UI/上传整合、真实planner/LLM与token成本策略、持久调度发现/队列、反馈版本、真实供应商/存储服务验收、生产装配与部署。注入依赖须有界结束；执行deadline不等于清理完成，不支持永不settle的端口。冻结read内部sharp停止语义未改，本批可控媒体故障在外层wrapper验证。
- 未读取业务凭据、未访问既有/生产库或真实收费服务、未generate/commit/push/deploy；未修改CLIENT-W4B或其他并行范围。为复刻目的读取或复制Hypit上游源码：**否**。需要用户拍板的问题：无。

交付报告：`.codex-tmp/commerce-agent/image/w4a/delivery.md`；原始日志：`final-tests.log`、`scoped-types.log`、`final-demo.log`；最终演示JSON：`demo-report-d2d2989c-4b27-4be9-9fc1-bf6820450007.json`；清理证据：`final-cleanup.json`；冻结清单：`freeze-manifest.json`。
