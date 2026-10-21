[待验收] LAMP-AGENT-DESKTOP-D2C2 — 持久请求与 fake 流式网关

## 1. 目标与边界

依据已接受的桌面方案、CONTROL58 与 D2C 总规格，新增隔离 PostgreSQL 请求账本、一次 fake provider 调用、有界 NDJSON 与恢复读取。C1 已验收文件保持冻结，不改变其授权/发送权/计量规则。无第二 AgentLoop、旧 run/turn/session actor、云图片执行、真实模型费用、生产迁移、generate、部署或 commit/push。

先完成 C2A 持久 adapter，再完成 C2B 流执行器和 HTTP。可以分别验收，但任何分段不能宣称 C2/D2 或商家产品完成。仅在新 isolated PG 中显式执行本批独立 SQL；不改 Prisma schema/迁移目录、B1 固定 quota advisory 锁或原生成 client。正式生产 schema 另行批准。

## 2. 持久记录与事务

新增 DesktopModelPolicy/Budget/Operation/Stream/Event 五类独立表。policy 属于可信 accountId，预算按 accountId+budgetId，operation 按 accountId+UUID，key 唯一性在账户内；最多一个 unsettled 操作由部分唯一索引保证。User 删除级联本批表。事件按 accountId/operationId/seq 唯一且引用同账户操作。

仓库实现冻结 ModelRepository，另以新 GatewayRepository.transactStream 扩展相同逐记录事务。使用独立固定全局 advisory xact lock（与身份锁不同），覆盖 policy 写入、账户写入、全局 countOperations 与事件 append。接受此阶段串行吞吐限制；不能仅拿账户锁却声称全局容量原子。lock timeout 2秒，statement 5秒，transaction 10秒。事务中只做 SQL 与纯逻辑，禁止身份/网络/文件 IO；异常固定 backend_unavailable，不记录原始 SQL 参数/错误。

policy 只能由可信服务器装配调用 setPolicy：初次建立，之后 budgetId 不变、revision 严格增加，完全相同允许幂等。不能通过更新 policy 清零次数/实际用量。PG upsert 校验 account、key、requestDigest、request body、budget、policyRevision、reservations、createdAt 不可变；phase 不倒退、handleHash 一旦设置不可替换、unsettled=false 不可复活、budget 请求/已用量不倒退及 blocked 不可解除。测试通过两个独立 PrismaClient 证明跨连接一致性。

新 SQL 由测试/未来本地 fixture 显式加载。无内存回退、无全局 Map 序列化生产端口。C2A 可独立通过 PG 核心测试；新事件表同时提供接缝，未运行流链路前不得宣称流完成。

## 3. 流持久化与一次发送

新 GatewayRecords 继承冻结 ModelRecords，增加 getStream/readEvents/appendEvent。每帧为 {version:1,operationId,seq,chunk}，seq 从0连续。单帧连换行最多64KiB，单操作最多4096帧/2MiB；非终态最多4095帧并保留64KiB供终态。appendEvent 同事务插入事件并更新计数；禁止越序、终态后追加及变更已有事件。持久 events 只含严格验证的文本/reasoning/tool-call/usage/finish，不含私有 handle、原始异常或凭据。

运行器只调用一次冻结 beginDispatch。只有首次取得私有 handle 才调用 provider；重复 POST 可以读原状态，不得重领发送权。运行器用明确 tracked Promise 持有所有任务，服务关闭先停止 admission、abort，再等待实际工作 settle。并发运行数和 HTTP 活动连接有界；没有脱离 tracker 的后台任务。

每个非终态 chunk 验证后先持久化再提供读取。provider finish 暂存，确认 iterator 结束且没有后续 chunk 才完成。结束时在一个 transactStream 中以只绑定该事务/账户的 ModelRepository 调用冻结 recordEvidence，再 append finish；原证据提交与终态帧不可分离。不得先把 finish 发给客户端再写回执。该绑定仓库不启动第二事务，不做外部 IO。

完成输出 digest 为规范化 chunk（含最终 finish）按顺序逐条加换行的 SHA256。正常 finish/usage 转 completed；缺 usage 仍 completed+unsettled，不解占用。provider 抛错、协议无效、超限、无 finish 或发送后取消转 unknown，并持久化固定 error/aborted finish。执行器明确尚未调用 provider 时可记 not_sent。原异常不进入事件。

服务/数据库提交响应不确定后只查询原记录，不重新发送。进程崩溃丢失私有 handle 时，持久 submitting 与已存事件保留，视为结果未确定；没有基于超时重领 handle、自动退款或强制把 submitting 改 completed 的路径。恢复 GET 最多返回已存前缀，若始终没有终态则在有界等待后结束为不完整流，客户端必须视为 unknown。此次不实现跨进程“猜测死进程”的 orphan 清算；这是一项保守限制，不是可重试许可。

## 4. 真实 Harness 子集与 fake provider

保持原 StreamChunk 形状；支持 block-start、text-delta、reasoning-delta、tool-call-delta、block-end、usage 和 finish。工具 arguments 保留原始 JSON 字符串，网关不执行工具。block index 单调建立、可以交错 delta；block-end 必须等于已收集内容。首批合法 provider finish 要求全部 block 已闭合，usage 最多一次且在 finish 前，finish 只能一次且其后无任何 chunk。不支持图片、文件、动态工具更新、辅助 title/compaction 或原始 replayState。

fake route 固定 fixture-stream-v1；provider 只能由服务器依赖注入，不能接受 HTTP 上游地址或密钥。fixture 可产生文本/reasoning、工具请求、错误、缺usage、取消及有限 gate。用户输入不改变 provider URL，也不能创建真实图片/视频任务。fake 数据的 token 数仅测试事实，不是金额账单。

## 5. HTTP 与生命周期

独立 Node loopback server，不复用 B2 的整包16KiB response桥。仅精确127.0.0.1 Host，拒绝 Origin/Cookie/Sec-Fetch-*、重复 Host/Authorization、不支持的压缩；Bearer 仅从原生 Authorization 头读取，长度有界，绝不日志记录。无 CORS。生产 HTTPS 入口未挂载。

固定路径：POST /desktop-model/operations 创建/重放；GET /desktop-model/operations/:id 返回安全operation与流进度；GET /desktop-model/operations/:id/events?after=N 返回已保存和后续 NDJSON（after=-1表示从0）；POST /desktop-model/operations/:id/cancel 请求取消。未知字段/额外query/非法UUID/错误method拒绝。POST input 256KiB，按chunk检查剩余预算再复制，body超时5秒；cancel body必须空对象。JSON/body/响应均固定错误码，不能暴露请求或私有字段。

每次入口及流周期重新校验当前 model.execute 身份；运行器定时检查身份与持久取消标记。取消和stream断连先写取消标记、发AbortSignal，再等待实际provider settle；不能把连接断开当作未发送事实。慢消费者受socket背压及有界写入等待限制；关服务停止接收、abort所有handler和job、等待tracker清空，再关闭socket/PG。所有监听器、timeout和interval应清理。

events GET 不启动 provider，不增加调用次数；跨账户返回not_found。没有终态的孤儿流等待有界后以不完整EOF结束，不伪造成功finish；客户端恢复仍只能读同操作。HTTP取消可重放；access过期不能返回新事件，私有迟到receipt仍可结算。

## 6. 文件唯一负责人

统筹负责本规格、新 `apps/web/lib/desktop-model-gateway/contracts.ts`、`runtime.ts`、原子finish组合、共享文档/control及最终验收。

独立PG负责人仅新增 `apps/web/lib/desktop-model-postgres/schema.sql`、`repository.ts`；独立协议负责人仅新增 `apps/web/lib/desktop-model-gateway/protocol.ts`、`fake-provider.ts`；独立HTTP负责人仅新增 `apps/web/lib/desktop-model-gateway/node-server.ts`。同文件不能并行写，端口由统筹先冻结。测试负责人新增 `scripts/tests/desktop-model-postgres.test.ts`、`desktop-model-gateway.test.ts`；最终按实际阶段串行运行，不可自行占用PG时段。

允许读取并复用现有 isolated-agent-postgres helper 和冻结身份工厂/adapter，但不修改它们。允许新SQL在隔离库创建本批5表，不允许生产迁移或 Prisma generate。全部 desktop-harness、B1/B2、C1、旧 Agent 三专项、Expert、网站页面/route/环境、schema/migration、package/lock 仍冻结。无新增依赖。已被审批拒绝清理的历史PG及仓库外空目录保持原样。

## 7. 验收与交付

PG：双连接并发admit/dispatch、账户相同UUID/key隔离、quota/policy不重置、提交后丢响应、receipt终态不倒退、事务回滚、全局容量、事件序号/大小/终态原子、User级联。C1源码未改不重复原内存22项。C2B：真实原生HTTP+真实隔离PG+固定fake provider，普通/reasoning/tool-call/usage顺序、提交后丢响应只读恢复、断连/cancel、跨账户、无scope/撤销、未知/缺usage、恶意body/背压、close实际排空、端口及本批PG清理。最后网站typecheck与独立只读审查。

报告必须区分fake provider、真实HTTP/PG和未做的Electron模型接线；未跑验证不能宣称通过。SPEC完成后标待验收，控制单由统筹记录验收。保持正常推进安静，不再询问是否继续常规本地工作。

## 执行记录

2026-10-17：C2A/C2B 实施完成，交统筹验收；报告 `docs/superpowers/reports/2026-10-17-lampstage-desktop-d2c2.md`。仅新增本规格释放的7个实现文件及2个测试文件。C1清单7个文件SHA全部保持一致，未改Harness、B1/B2、Prisma schema/迁移或包/锁。

主线程最终串行验证：PG专项Node统计10/10通过（9子项+父项，15083.2147ms）；网关专项21/21通过（2协议项+18 PG/HTTP子项+父项，19871.8945ms）；随后追加独立原生HTTP背压专项1/1通过（570.4119ms），未重跑未变化的PG用例；网站`npm run typecheck`退出0。所有统计0失败/0跳过，分组与历次结果不叠加为一次全量运行。证据在`.codex-tmp/commerce-agent/desktop/d2c2/`。

实跑及复核修复：合法chunk根字段误拒、unknown迟到回执的PG状态转换、取消与finish提交竞态、错误游标误取消和过早200、已知access到期后的后续帧、body超限被iterator自动destroy误映射、首次订阅握手期间断连遗漏取消。终态事务读取后及append后检查取消signal；提交后丢响应只重试同事实写入，已有terminal幂等不覆盖。事件首次握手完成身份/所有权/游标判断后建立取消责任，HTTP预取首次next后才发200。坏游标不能取消合法活跃任务。

独立实现/测试实际spawn为`gpt-6-sol / medium / fork_turns=none`，安全审查为`gpt-6-astra / high / fork_turns=none`；主线程主导端口、运行器、缺陷诊断与最终实跑。最终静态复核无剩余可证实P1/P2。全部14个记录HTTP端口已拒绝连接，close与disconnect失败0，当前或非预期PG目录0、postgres进程0；两个历史保留目录未重试删除。

C2本地服务验收不包含C3 Host模型adapter、identity lease、持久journal或Electron模型会话。当前桌面默认仍离线；fake provider未调用实际模型、未执行工具或创建图片任务，商家安装器未完成。下一步先写C3精确共享文件/唯一负责人及恢复语义，继续保持Harness唯一AgentLoop和未知请求只读恢复。
