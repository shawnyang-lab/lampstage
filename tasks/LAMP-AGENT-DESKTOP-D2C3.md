[执行中] LAMP-AGENT-DESKTOP-D2C3 — Host 身份、请求持久化与桌面模型接线

## 1. 顺序与本批释放

CONTROL59 已验收 C2 独立服务。本规格先完成 C3A 请求范围的 Host 私有身份能力，再完成 C3B 本地请求 journal/传输/adapter，最后 C3C 组合 fixture 与 Electron。每批须按实际结果单独验收；不得把 C3A 或 C3B 称为桌面模型贯通。现有真实模型、费用、生产部署/迁移、commit/push 和 worker 仍未授权，默认桌面仍为离线模型。

本批只释放 `apps/desktop-harness/packages/lampstage/desktop-auth/src/broker.ts`、`src/index.ts`，新增同包 `src/identity.ts`、`tests/identity.spec.ts`、`README.md`。主线程是 broker/index/identity/README 唯一写负责人；独立测试负责人只写新 identity.spec.ts。旧测试不改，C1/C2/B1/schema/依赖/包锁及其他桌面文件冻结。允许主线程运行受影响 auth 测试、必要 artifacts/check 及仓库要求的网站 typecheck；子代理不得运行全局或数据库验证。

## 2. C3A 私有身份能力

当前 broker.getAccess 返回裸token，但其返回之后无法约束业务请求与登出/刷新竞态。新增 Host 私有 `withIdentity<T>(requiredScopes, operation, signal?)` 和 `streamWithIdentity<T>(requiredScopes, operation, signal?)`；前者返回 Promise，后者返回 AsyncIterable。回调只在取得已验证身份且 scope 齐全时运行；scope 只来自可信Host代码。未提供signal表示仅由身份生命周期取消，提供时另受调用方取消。二者不加 Remote，不改五个现有远程方法，不向renderer返回身份能力或token。

回调接收只在本次操作有效的 `IdentityLease`：只读origin/accountId/familyId/epoch/expiresAt、signal、`assertCurrent(): Promise<void>`、`authorization(): Promise<string>`。Bearer字符串仅在authorization内部核对当前持久ready记录、epoch、family、account、scope、access与到期时间后返回给可信Host原生传输；不能序列化lease或将其放进journal。lease本身没有token数据属性。authorization只产生本次已验证access，不在业务执行中刷新、换账号或升级权限。

先复用现有单飞getAccess（包含/me与必要refresh），再读取/核对当前记录，epoch及本地revision在await后仍须一致；缺scope固定denied且不调用业务。旧account.read grant不能用于model.execute。身份开始刷新、登出、有效记录换代/失效或dispose时立即abort本进程已有lease；新登录不能使旧lease复活。到期定时器只触发取消，所有实际使用点仍按时间和持久记录校验，不靠timer准时性决定有效性。

每个回调/迭代器纳入broker任务生命周期。withIdentity在进入前和返回后检查身份，取消后不能发布迟到结果；如果回调不合作，dispose必须等待真实Promise结束，不能假称排空。streamWithIdentity在首个next前及每个输出前检查；取消、消费者return或dispose会abort并调用底层iterator.return，等待真实迭代器结束。暂停在yield的消费者也必须能由dispose关闭，不能永久占用broker。回调只能是可信Host代码，须遵守signal并清理自己的HTTP；本批不声称已取消任何远端模型。

scope能力检查是读取当前已验证principal，不改变持久grant格式，也不改当前浏览器申请account.read。同一Host立即失效；其他进程修改DPAPI记录在下一次assertCurrent/authorization或输出前检测，不能宣称跨进程零延迟撤销。未来长时间等待网络的transport需以有界周期调用assertCurrent；该周期只负责发现变更，不允许绕过发送/输出前检查。租约同时数量最多16，超过固定busy；结束后清理timer/listener/任务记录，dispose可重复调用。

## 3. C3B 预定协议（实施前补充准确文件清单）

新独立 `packages/lampstage/model-client/` 拥有业务模型adapter、HTTP传输、持久journal及测试，不修改官方llm/agent-loop。新包必须沿Host动态插件和既有构建扫描，正式接线前逐项列出package/tsconfig/aggregate/bundle依赖释放范围，不能先宽泛改所有共享文件。

journal必须在任何POST前耐久保存稳定operationId/requestKey、规范请求digest、authOrigin/modelOrigin/account/session/boundary。boundary由最后一条真实持久user或tool-result消息ID确定，排除runtime-context、临时one-shot、title/compaction；请求正文必须精确映射C2支持的块，不静默丢弃不支持内容。完整请求digest冲突应拒绝，同一boundary重入只GET旧operation/events，不再POST或生成新UUID。已落盘但尚未知道POST是否到达的请求，即使GET返回not_found也不自动补发；保守阻塞并给明确未知状态。

journal须跨进程防重复、有限容量、不可变绑定、事件序号与字节上限、明确提交/响应不确定语义，拒绝损坏/不兼容版本；不得用普通KV upsert冒充CAS事务。恢复不通过重新采样重建输出。云端缺终态/unknown/缺usage保持占用；完整输出回放只来自当前同账户、同origin绑定，任何replayState不赋予发送权。SQLite原生事务与现有存储接口已经盘点，具体DDL/事务及媒体路径须在C3B细则固定后实施。

adapter固定fixture route，不提供用户上游URL/key。provider retryPolicy.maxRetries=0，继续禁用llm-retry；即使另一个request-error listener要求retry，重复boundary也只能读旧记录，不能发第二次。Harness仍是唯一AgentLoop，模型返回工具由其既有工具链决定；新网关不执行工具。暂不支持辅助title/compaction、动态工具更新、原始图片/文件或真实模型计费。

## 4. C3C 预定装配与验收（尚未释放）

scope授权必须成组变更Host browser URL、Electron私有intent验证和可信fixture allowedScopes；B1已支持model.execute，无需据此修改B1核心。预定精确位置为desktop-auth/src/broker.ts、apps/desktop/src/lampstage-auth.ts及其测试，以及新 `apps/web/scripts/desktop-model-fixture.ts`。优先新组合fixture复用冻结B2/C2工厂，不改旧身份fixture；需明确隔离PG、5张新表和policy初始化、双动态origin、正常关闭次序及资源证据。

model origin只能通过Electron可信启动参数传到Host，不来自renderer或任意环境继承。正式释放前核对Start/desktop mode/环境净化/Host传参的真实文件。默认无明确模型fixture参数时仍离线；有参数仍必须当前model.execute身份，不能自动登录、自动升级scope或回退重发。bundle新adapter注册与默认模型选择仅由该显式本地模式启用。

最终需真实Electron发送一次文本请求，持久事件显示相同operation，正常退出重启后同请求恢复不增加provider次数；断连/取消/切账号后旧响应不可进入当前会话；用Harness实际AgentLoop验证工具回合的独立boundary与自动retry拒绝。所有进程/端口/本批PG清理，历史保留目录不动。没有这些真实结果前，不能宣称C3或完整桌面模型贯通。

## 5. C3A 验收

fake transport与合成grant：scope缺失拒绝、并发单飞、租约私有字段、授权取用前后账号/epoch变化、登出/刷新/失效/到期/caller abort/dispose、迟到Promise不发布、暂停iterator关闭、真实异步settle前dispose不返回、存储故障拒绝、release后能力不可复用。原broker/transport/loopback及Remote生成面聚焦回归，证明没有扩大renderer方法。主线程串行实跑、独立只读复核、记录源码SHA和实际build结果；不创建PG或付费工作来验证身份。

## 执行记录

2026-10-17：C3A实现已由主线程完成本地验收，保留本完整C3任务为执行中，C3A待用户/Hermes验收。新增私有IdentityLease及单次Promise/stream生命周期；取消、换代、权限、实际排空和容量有专项回归。仅改本规格释放的5个auth文件；当前浏览器仍account.read，C3B/C3C尚未放行。

主线程最终identity/broker/service.client三文件45/45通过，0失败/0跳过，1.47秒；受影响完整artifacts7项/74.11秒、随后check2项/30.67秒均通过；网站typecheck退出0。生命周期与Promise迟到输出均保留实际红灯日志后修复，未改旧测试求绿。首次check因新测试可选return的TS2532失败，修正可选链保留原断言后最终全绿。客户端及Host RPC调用表仍为原5方法，客户端无私有方法或凭据字段。

两项盘点和新测试实际spawn为gpt-6-sol/medium/fork_turns=none；复用审查代理原spawn为gpt-6-astra/high/fork_turns=none。主线程掌握关键实现及最终验证，独立局部复核无剩余可证实P1/P2。C1清单7项、C2清单11项SHA未变，B2清单59项仅明确释放的broker/index改变。未重复未变化旧阶段测试。

全仓README格式检查实跑仍退出1，最终只剩冻结的其他Lampstage README欠项；本批新auth README已无错误，未扩大授权修其他文件，也未宣称文档全仓通过。后续规格明确释放再处理。报告`docs/superpowers/reports/2026-10-17-lampstage-desktop-d2c3a.md`，证据`.codex-tmp/commerce-agent/desktop/d2c3a/acceptance-manifest.json`。

没有新增依赖/格式迁移/PG或浏览器/真实模型或费用/生产操作/commit/push/真实worker；历史保留目录未动。为复刻目的触碰Hypit受限源码：否。无新增用户拍板项，C3B先补精确文件和journal事务细则后继续。
