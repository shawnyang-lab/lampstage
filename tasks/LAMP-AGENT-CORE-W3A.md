[待验收]

# Agent 内核 Wave 3A：会话 API、请求幂等与人工审批

依据：用户已授权统筹继续本地实施。先读 AGENTS、控制单、CORE-W2 与 IMAGE-W2C 的验收记录。本批由原运行内核聊天独占执行；须经统筹明确派发。目标是可验证的站内 HTTP 边界，真实规划模型、媒体执行、UI 和生产开关后续另行接线。

## 范围与并行边界

- 新增 `apps/web/lib/agent-session/**`、`apps/web/app/api/agent/**`、`apps/web/scripts/tests/agent-session-*.test.ts`；本任务单与 `.codex-tmp/commerce-agent/core/`。
- 可对自己已维护的 `apps/web/lib/agent/**` 做本单列明的向后兼容最小增量，并新增/补充 `agent-core-*.test.ts`。不要重构 runner、共享结算、业务准备器或改变旧方法的无新参数行为。
- schema、所有 migration、生成客户端和隔离 PG helper 冻结；不得 generate。图片代码已验收冻结，视频 `backend-runtime` 由另一聊天实施；只能读取/导入这些模块，不能修改。不得动旧路由、auth、billing、credits、provider、UI、Expert、部署、package/lock。
- 无真实模型/图片/视频/存储网络调用，不读凭据或项目 `.env*`，不连接既有数据库，不启动常驻 Worker，不 commit/push/deploy。测试只用显式注入的 fake 与新建临时 PostgreSQL。
- 可先写实现和独占纯测试。隔离 DB 测试代码先准备，实际运行等统筹通知视频本批数据库验证已结束后释放；全局 typecheck 由统筹串行执行。

## 首版 HTTP 协议

| 路由 | 请求与结果 |
| --- | --- |
| `POST /api/agent/threads` | 空 JSON 对象，201 返回当前账户新 thread 的公开 ID；本版线程创建不宣称幂等。 |
| `GET /api/agent/threads/{id}` | 200 返回归属已验证的 thread ID/创建时间；本批不承诺完整历史列表。 |
| `POST /api/agent/threads/{id}/runs` | 必须有 `Idempotency-Key`；body 仅 `brief`、`reference_assets`、`image_count`。202 返回稳定 run ID 及当前公开状态；同 key 同需求重放，同 key 不同需求 409。 |
| `GET /api/agent/runs/{id}` | 公开状态、revision、planDigest、计划摘要、分单位预算、可执行动作；无私有快照。 |
| `GET /api/agent/runs/{id}/events` | 有界 SSE 重放，支持 `Last-Event-ID` 或 `after`，只有安全事件投影；读取/断连/重连不运行模型或工具。 |
| `POST /api/agent/runs/{id}/approve` | 必须有 `Idempotency-Key`；body 仅 `expectedRevision`、`planDigest`。只支持批准已展示的整份计划，范围及额度由服务器从该计划派生。 |
| `POST /api/agent/runs/{id}/cancel` | body 仅 `expectedRevision`；事务内 CAS，停止新派发，已提交任务仍可恢复和收敛。 |

`Idempotency-Key` 为 1–128 个 `[A-Za-z0-9_.:-]` 字符；无 body 别名，避免两套键冲突。brief 去首尾空白后 1–4000 字符；references 复用现有 `ImageAssetReference` 字段、顺序和角色，1–6 项；image_count 为 1–4。引用只能是当前用户的 UploadedAsset ID，角色人物仍按当前 character/version/image_index 契约校验，不接 OutputImage ID、裸 URL、base64 或上传字节。解析时可复用现有纯契约，但不能把 brief 当最终 prompt 直接执行。

## 认证、输入与公开输出

1. 路由只接受现有 `getCurrentUser()` 验证的浏览器 session。Actor.userId/source/permissions 全由服务端构造；本批没有 API key/Bearer fallback。权限来自注入的服务端策略，HTTP/规划输出不得覆盖。
2. 所有写请求要求有效同源 Origin；缺失、`null`、不匹配都 403。采用现有站内严格同源语义，不信任转发头或请求 body 中的 origin。GET 不增加写副作用。请求 body 必须 JSON，按流限制 32 KiB，不能只检查 Content-Length；拒绝未知字段、非法 UTF-8、非对象、超深结构和不安全私有 JSON。
3. 路径/查询/key/Revision 校验固定并有上限。跨用户 thread/run/events/approval/cancel 一律固定 404；认证失败 401，版本/计划/幂等冲突 409，能力/依赖未配置 503。只输出固定错误码；不得回显请求、异常原文、SQL、连接 URL 或供应商响应。
4. 所有响应 `Cache-Control: private, no-store`，不设跨域放行，不缓存用户结果。DTO 白名单投影，禁止直接 spread run/snapshot/plan/approval。
5. run DTO 可以公开 ID、状态枚举、revision、planDigest、计划版本、动作/输出数量、固定工具类别、当前 1:1 能力、按单位分开的授权额度与已占用/已释放摘要、批准是否有效及固定等待原因。为使批准内容可核对，计划摘要白名单还包含目标素材 ID/角色/已验证 label、选定的公开模型 ID、输出数量/比例/平台规格；没有 UI 缩略图时不得声称已完成真人视觉验收。不能包含最终 prompts、brief 原文、私有 sessionRequest、品牌完整内容、模型文字、tool input/outcome、provider task ID、存储 key 或签名链接。报价/授权额度明确为上界，不能标为供应商实际费用。未知错误不推导成可重试生成。
6. SSE 使用现有 PublicEvent 白名单。推荐一次最多 100 条的有限流，按 event_seq 排序、写 `id`/固定 event type/JSON、提供合理 retry 后关闭，客户端靠 Last-Event-ID 续读；不需要长驻轮询。after 与 Last-Event-ID 均须是安全非负整数，同时存在时合法 Last-Event-ID 优先，使浏览器重连不会被初始 after 卡住。查询在 DB 层有 take 上限，不先 load 全部私有运行数据再切片。单次流写入前完成认证/归属，AbortSignal 中止后不再查询、写入或唤醒；不得把失败对象当 SSE 内容返回。

## 原始需求幂等与可信计划编译

1. 现有 core 的 creationDigest 是完整 Plan 摘要，不足以处理非确定规划。本批增加 owned `findRunByClientRequestId(actor,threadId,key)` 查询端口（Memory/Prisma 一致），先验证 thread 归属。请求 identity 是规范化公开需求：brief、引用有序列表及 image_count；包含协议版本，不包含会变化的模型输出、价格、资产当前 hash 或随机 ID。
2. 定义明确的私有 `sessionRequest` v1 类型，作为 Plan JSON 的可选字段持久化：规范化原始需求、requestDigest、compilerVersion。仅可信服务生成；验证大小/结构/安全 JSON；不接受模型或 HTTP 自带该字段。requestDigest 不包含 compilerVersion，部署编译器升级不能改变旧请求 identity。旧 Plan 无此字段保持旧语义。`replacePlan()` 必须保留最初完整 metadata：新计划没带则继承，带不一致值则原子拒绝，不能只比较来历未知的 requestDigest 字符串；继承后再计算新 planDigest。
3. 创建顺序：规范化/鉴权/owned thread → 按 key 查询原 run；若原 run 的 requestDigest 一致直接返回原 run，否则 409，旧无 metadata 的 run 不能猜为同请求。仅新请求做资产解析、规划和可信编译。两个实例同 key 竞争时，仍由数据库唯一键决定唯一 run；core `createRun` 的旧完整输入冲突语义保留。core 已将 P2002 消费并转为 `AgentError("idempotency_conflict")`，服务只捕获该业务码后重新 owned 查询原 run，按原始 requestDigest 判断返回赢家或 409，不能捕获任意 DB 异常冒充成功或复用他人 run。
4. 请求 replay 不因价格变化、资产后续删除、编译器输出不同而重建/改写已存在 run。实际执行时仍由原有业务准备器复验归属、hash、价格与审批。HTTP 幂等不代表规划调用恰好一次：本批仅注入离线规划器，禁止配置真实收费规划器；后批接真实 planner 前必须另加持久规划 claim/预算和崩溃恢复。
5. 首版只编译 `image.generate` 一个父动作，image_count 对应它的输出数量。规划器只返回逐张 prompts 的候选数据，不能提供 Actor、Plan、toolName、actionKey、报价、approval、model ID、权限或额度。候选输出严格校验，不可信字段直接拒绝。可信编译器显式注入 owned 资产解析器、离线 planner、允许的模型/平台策略、现有同步图片报价器，生成稳定服务端 actionKey，固定 references 的真实 SHA/顺序/人物版本、模型 ID、1:1 比例和最终 prompt 字节。品牌内容若未提供，保持不注入；不在本批重造品牌规划。
6. 资产解析器需有显式 PrismaClient 适配实现，只读新建测试库中的 UploadedAsset/ImageContent/人物关系，无网络。可复用图片侧已验收的检查逻辑或类型；它返回已验证字段，客户端提供的 SHA/ownership 字段一律拒绝。存储地址不进公开 DTO。
7. 使用已验收图片 normalize/quote 规则校验 plan action；image_credit 为逐输出积分之和，maxToolCalls=1，maxModelCalls 来自服务器有界策略，限额不得由 planner 决定。core 的 canonical digest 与图片 imageInputDigest 不相互替代。

## 人工审批和取消的原子语义

- 新增独立的 `grantSessionApproval` 端口，旧 grantApproval 无新参数行为不变。新端口在 core 的同一 atomic/锁内读取 run，先验证 session 身份和 run 所有权；按下条先处理历史重放，只有新建审批才检查当前计划摘要、权限、版本和状态。不能由 service 先查 revision 后普通 grantApproval 来伪装 CAS。
- 审批 ID 由结构化编码的 hash([namespace,userId,runId,clientRequestId]) 确定，namespace 用版本化常量，不存裸请求 key。事务内先做 owner/session 验证，再查这个 ID：如果已有审批的 planDigest 与请求一致，返回原记录和 created=false；即便该审批已过期/撤销、run 已结束或已换计划，也不得改 scope、续期、恢复审批或唤醒运行。相同 key 改 planDigest 为 409。expectedRevision 只约束首次创建，不是重放 identity。公开回执返回原 expiresAt、审批 planDigest、created 和当前有效性枚举，历史回执不能呈现成新授权成功；不直接暴露完整内部 Approval。
- 新审批检查 expectedRevision=current run.revision、planDigest=current run.planDigest、run 未取消/终结，并从当前 plan 计算去重 tools、父动作数和逐单位 quote 之和。每项都是安全整数且不超过 run.limits，tools 必须获当前 session 的服务端权限许可。scope 固定 full_plan，浏览器不传 budgets/tools/TTL/price。
- 新审批 expiresAt 使用原子操作中的可信数据库时间 + 固定服务端有效期策略；Memory 使用注入测试时钟。重放保持原 expiresAt/revision/revokedAt。无需增加表或 metadata：用户审批意图就是该 run 的完整 planDigest，审批表已有 scope/price/expiry。不得用进程内 Map 保证幂等。
- `cancelRun(actor,runId,expectedRevision?)` 可以增加可选 CAS 参数；本 API 必须传入。非负整数检查与首次状态修改在同一个 atomic 内；已 cancel_requested/cancelled 是同义重放，无副作用，不要求旧 revision 追上；completed/failed 按固定冲突响应。旧无可选参数调用保持兼容。取消不得清除 submission intent、job、unknown、费用记录或释放未决 reservation。
- 所有创建/审批/取消只提交持久状态；可在提交后调用显式注入的 WakeHint 端口，fake 测试只入队，不在 HTTP 内同步执行 runner。唤醒只是提示，不宣称持久调度已接通；提示失败不能回滚已提交状态或导致重复创建。新批准 created=true 才提示；过期/撤销审批的重放不可触发新执行。

## 依赖装配与默认行为

服务、请求处理器、repository、planner、资产解析器、报价、策略、WakeHint 均显式注入。提供可测试的 handler 工厂；Next route 文件保持薄边界。生产装配未配置时固定 503（先认证和 Origin 验证），不得自动选 FakeModel/fake planner、读取真实模型凭据、注册媒体工具或接受请求后静默永远 queued。不得通过 NODE_ENV/test header/query 或可变全局给公网路由开启测试依赖。Fake 只在测试直接构造工厂。

## 必须验证并交付

- HTTP factory：401、写 Origin 缺失/跨源/null、伪造身份/Plan/预算/approval/URL、未知字段、无 Content-Length 超限 body、非法 UTF-8、头部/路径/游标、所有响应 no-store、固定错误不泄漏；实际薄 route 未配置依赖固定关闭。
- 两个独立 DB client/service 并发 10 次同 key、两个会产生不同随机 prompts 的 fake planner：一个 run，同请求都拿到同 ID；相同 key 不同 brief/refs/count 409，即便 planner 故意给相同计划。重建 service/client 后 replay 不再规划；替换计划后保留原始请求 identity。
- 当前用户素材/角色版本/hash 被服务器固定；跨用户/已删除/无真实 content/重复/非法版本拒绝；候选 planner 越权数据和价目溢出/改变能力不进入 run。引用顺序保持。
- 两个 client 并发同审批 key：只有一条审批、相同 expiry；同 key 不同 digest 冲突；重放过期/撤销记录不复活、不扩scope、不唤醒；新审批 stale revision、旧 plan 或无权限拒绝。审批与 replacePlan/cancel 在真实事务锁下竞争，不能产生越权新提交。
- CAS 取消竞争、重复取消和已提交 unknown 保持占用；旧 core 调用兼容。SSE 断连与重连只读、页数有界、跨用户拒绝、序号连续不丢不重复；私有 prompt/URL/error/metadata 不出 HTTP/SSE。
- fake WakeHint 手工取队列后调用现有 runner，证明创建→等待审批→批准→完成和取消流程；不能通过 GET/SSE 启动运行。至少一项用新建 PostgreSQL 贯穿服务流程，不冒充真实媒体生成。
- 实际跑全部 core 与本批 session 测试；全量 migration 只应用到 helper 新建临时库，记录清理结果。原图片/视频测试最终由统筹统一回归。最终给出文件清单、导出端口/DTO、实际测试数量、失败修复、未接线限制，状态改为待验收，不自行开始下一批。声明未为复刻触碰 Hypit 上游源码。

## 执行记录（本地实现及隔离 PostgreSQL 验证完成）

### 已实现的本地边界

- 七个薄路由覆盖 thread 创建/读取、run 创建/读取、有限 SSE、整份计划审批和 CAS 取消。生产装配仅使用现有 session，依赖未装配时先认证、检查写 Origin，再固定 503；无测试开关、自动 fake 或 HTTP 内 runner。
- handler 工厂严格校验路径、游标、唯一 Idempotency-Key、未知字段、JSON 对象、UTF-8 和按流 32 KiB 限制；输出固定错误码及 `private, no-store`。SSE 使用 DB 层最多 100 条公开列查询，Last-Event-ID 优先，断连不派发任务。
- 可信编译器只接受离线 planner 的逐张 prompts，服务端固定单一 `image.generate` 父动作、引用顺序/真实 SHA/人物绑定、模型/1:1/平台、同步本地报价和限额。现有图片契约仅导入复用，没有改动。
- 原始需求身份保存在私有 `Plan.sessionRequest` v1；先查 owned thread/key，再规划新请求。唯一键竞争只捕获 core 的 `idempotency_conflict`，重新 owned 查询后验证原始需求。完整 metadata 在换计划时继承，拒绝替换或伪造。
- `grantSessionApproval` 在同一原子操作处理确定 ID 历史重放、首次 CAS、整份 scope/预算/权限及可信时钟 15 分钟有效期。历史审批不续期、不恢复、不唤醒。
- 旧 `grantApproval` 的合法部分 scope 通过只读有效性判断显示为 `scope_insufficient`：必须覆盖当前计划全部工具、父动作数及各单位安全整数报价合计，才显示 active；不足时允许补批。旧审批创建和实际提交检查保持原行为。
- CAS 取消在锁内返回 `changed`，仅首次取消发送提示；旧两参数调用继续返回 `void`。重复取消不更改 revision 或发送提示；未决步骤和占用保留。

### 文件清单与导出

- 新增 `apps/web/lib/agent-session/{assets,compiler,dto,http,production,service}.ts`。
- 新增 `apps/web/app/api/agent/threads/route.ts`、`threads/[id]/route.ts`、`threads/[id]/runs/route.ts`、`runs/[id]/route.ts`、`runs/[id]/events/route.ts`、`runs/[id]/approve/route.ts`、`runs/[id]/cancel/route.ts`。
- core 兼容增量：`apps/web/lib/agent/{contracts,policy,repository,repository-base,memory-repository,prisma-repository,prisma-state}.ts`。没有改动 runner、准备器或共享结算模块。
- 新增测试：`agent-core-session.test.ts`、`agent-session-assets.test.ts`、`agent-session-service.test.ts`、`agent-session-http.test.ts`、`agent-session-postgres.test.ts`，均位于 `apps/web/scripts/tests/`。
- 主要导出：`createAgentSessionService` / `WakeHint`、`createSessionCompiler` / `OfflineSessionPlanner`、`createPrismaSessionAssetResolver` / `OwnedSessionAssetResolver`、`createAgentSessionHandlers` / `SessionHttpDependencies`、`SessionRunDTO`；core 新增 `AgentSessionRepository`、`SessionInput`、`SessionRequestV1`、`SessionApprovalRequest/Result`、`CancelRunResult`。
- run DTO 白名单包含状态/revision/planDigest、计划动作/输出数量、公开模型/比例/平台、素材 ID/角色/label/人物版本，以及分单位授权上界/占用/已结算/已释放/未决额、审批有效性和可操作项。审批回执仅 created/full_plan/planDigest/expiresAt/validity。没有公开 brief、prompts、sessionRequest、SHA、provider/task/job/storage 或 outcome；视觉审阅固定 `not_performed`。

### 已实际验证与失败修复

- 初次代码阶段在 `apps/web` 使用本地 `node_modules/.bin/tsx.cmd --test` 运行八个纯测试文件：`agent-core-{policy,repository,runner,settlement,session}.test.ts`、`agent-session-{assets,service,http}.test.ts`，**70/70 通过，0 失败、0 跳过**。原始输出：`.codex-tmp/commerce-agent/core/w3-pure-tests.txt`；后续 P2 补测后的最终数量以下方全量结果为准。
- 局部严格类型检查 `node_modules/.bin/tsc.cmd -p ../../.codex-tmp/commerce-agent/core/tsconfig.w3.json` 已退出 **0**；仅包含本批/自身 core 源码和测试及必要导入，无增量缓存。**未自行运行全局 typecheck**，由统筹串行验收。
- 新边界的缺失实现先以回归暴露再实现。初次局部类型检查暴露资产空值收窄及测试 readonly 引用类型，已修正，未放宽运行断言。
- 独立复核发现重复取消会重复发送 WakeHint。新增 10 路并发回归实际先失败 `10 !== 1`，随后通过事务内 changed 结果修复；service 测试 **7/7 通过**，另定向 core session 测试 **6/6 通过**，检查 CAS 结果及旧 `void` 兼容。证据：`w3-cancel-red.txt`、`w3-cancel-green.txt`、`w3-core-session-final.txt`。
- 统筹确认视频 W2 数据库验证结束并明确释放后，实际执行 `node_modules/.bin/tsx.cmd --test --test-concurrency=1`，传入全部十个 `agent-core-*.test.ts` / `agent-session-*.test.ts` 文件。首次 **88/88** 通过；统筹派回下述 P2 修复后再次完整运行，最终 **91/91 通过、0 失败、0 跳过，退出码 0**，完整输出 `.codex-tmp/commerce-agent/core/w3-all-tests.txt`。最终数量构成：原 core 57（含隔离 DB 11）、新增 core session 7、session 纯测试 19、session 隔离 DB 8（7 子项及父项）。
- 两套 DB 测试均使用原 helper 新建临时库并应用仓库全量 migration。新套件实际通过两个 client/service 十路随机规划竞争、真实素材关系、审批/取消竞争、SSE、手工 fake WakeHint/runner 和共享结算。Prisma 查询参数捕获验证 take/游标，归属查询后 AbortController 中止验证无后续事件查询，账户行锁屏障覆盖两种审批竞争顺序，历史重放唤醒计数为零。
- 首次全量回归后只读核查：`lamp-agent-pg-*` 遗留目录 **0**，该隔离路径下 PostgreSQL 进程 **0**。P2 最终回归的两次 helper 也均正常完成 finally 中的停库和目录删除；以本轮日志结束时间为界，之前创建的遗留隔离目录为 **0**。复核时出现了测试结束后新建的并行隔离目录，未触碰或混入本轮清理结论，时间界定记录于 `w3-cleanup.json`。未连接既有数据库；没有通过放宽断言处理失败。
- 2026-10-17 统筹独立审查派回 P2：旧部分审批被公开投影为整份 active，导致补批入口关闭。新增 core/service 回归先实际失败 **2 项**（`active !== scope_insufficient`），修复后定向 **15/15** 通过。补充多工具、多父动作、多单位不可互抵、求和溢出、精确/较宽 scope、历史失效优先、DTO 只读、三种旧提交错误码不变、补批后提交成功及 created=false 零唤醒验证；数据库新增同样的旧 scope/补批回归。实际产品修改仅 `contracts.ts` 和 `policy.ts`，没有改旧 `grantApproval` / `beginSubmission` / DTO 结构；证据 `w3-scope-red.txt`、`w3-scope-green.txt`。最终只读复核确认修法及回归有效，局部严格类型检查再次退出 0。
- 最后只读复核确认 SSE 数据库查询/中止、两种锁顺序的精确冲突及重放唤醒计数三个测试缺口均已关闭，未发现新的确定性死锁或错误码缺陷。25 个产品/测试文件的冻结哈希在 `w3-freeze.sha256.json`，清理结果在 `w3-cleanup.json`，均位于本批 core 临时产物目录。
- 冻结文件只读复核：schema SHA256 `F7ECDB5FFD45FD6C011A8117239FA8C65CBAC17F3800C1369627C0CC0A041895`；既有 Agent migration SHA256 `1FEB0F32B62D065AF64BCEB841A6B70896FDB16C422BEAFBB5A45999331BB68B`，与已验收记录一致。

### 当前限制与剩余步骤

- 已按控制单的串行门槛收到明确释放并完成全部 core/session 测试，任务改为 `[待验收]`；本批产品代码和测试冻结，等待统筹独立审查及全局 typecheck，不自行开始下一批。
- 没有真实收费 planner、媒体/存储网络、生产依赖装配、持久调度、网站 UI 或生产 Worker。WakeHint 是提交后提示，fake 队列由测试显式手工驱动；不宣称真实图片生成或网站可用。
- 未更改 schema/migration、未 generate、未读取项目凭据或 `.env*`、未连接既有数据库，未 commit/push/deploy；未改旧业务路由/auth/billing/credits/provider/UI/Expert、已冻结图片或视频文件。
- 未新增第三方依赖。**为复刻目的触碰 Hypit 上游源码：否。** 当前无须用户额外拍板；剩余为统筹审查及全局验收。
