[执行中] LAMP-AGENT-DESKTOP-D2C — Harness 单次模型请求与隔离 fake 网关

## 1. 授权、目标与分段

依据用户已接受的桌面设计和 CONTROL57，先明确协议再实施常规隔离本地工作。Harness 保持唯一 AgentLoop；网关只接收一次模型请求，绝不构造旧 AgentRun、model turn、session actor 或执行模型返回的工具。真实收费调用、生产部署/迁移、commit/push、任务 worker 均未授权。默认桌面仍离线。

本规格分段交付：C1 为独立请求账本、可信配额、一次发送权与回执纯核心；C2 为持久 PG、HTTP 流与明确 fake provider；C3 为 Host 私有接线、持久请求 journal 与真实 Electron 验证。C1 仅释放第 7 节列出的新文件。C2/C3 的共享文件须由统筹追加精确清单及对应规格后才可修改；不得用 C1 验收代替流式贯通。

## 2. 已核对的真实 Harness 边界

固定桌面源码中的 `packages/llm/llm/src/types.ts` 定义 `GenerateOptions`：provider/model/messages、system、tools、toolHistory、signal、sessionId、purpose 等；没有可直接复用的请求 UUID 或 turn/step。`agent-loop/src/agent.ts` 构造冻结请求，消费一次流并自行执行工具；不能新增服务端循环。持久 message 有 id，runtime-context 不代表新的用户请求。辅助 title/compaction 没有同样的持久请求边界，首批网关明确不支持。

流为 block-start、text-delta、reasoning-delta、tool-call-delta、block-end、usage、finish；工具 arguments 为原始 JSON 字符串。usage 的 inputTokens 不含 cacheRead/cacheWrite，计量输入总量为三者之和；不再次叠加 totalTokens。finish 只能出现一次且是最后一帧。工具调用只传递给本地 Harness，网关不执行。首批限制文本、reasoning 与工具 JSON；图片/文件由 Harness 既有投影处理，未经规格不得上传原始文件或任意 URL。

LLM runtime 的默认 provider 重试可达 5 次，未来网关 adapter 必须显式 maxRetries=0；bundle 现有 retry 扩展保持关闭。错误事件也不得给 request-error waterfall 自动重采样。完成后的回放是同一存储结果，不是第二次 provider 请求。

## 3. C1 可信授权与账本

- 唯一 actor 来自冻结 DesktopAuthService.authenticate(access, ['model.execute'])，每次 admit/dispatch/read/cancel 都重新检查。account.read 不等于 model.execute。请求体不得含 owner、quota、上游 URL 或价格。
- 配额由服务端私有仓库预置的账户 policy 决定，测试只能用显式 fake policy。policy 包含固定 budgetId、revision、enabled、expiresAt、route、maxRequests/maxInputTokens/maxOutputTokens、单次固定 inputReservation/outputReservation。C1 不宣称金额预算或生产 token 估算有效。
- 同一账户只有一个未结清请求；prepared/submitting/unknown 及缺 usage 的 completed 均占用账户。额度行按 accountId + budgetId 永久累计；修改 policy revision 不重置额度，禁止删除/重建额度绕过占用。实际消耗超预留如实保存，超预算或异常 overage 阻止后续请求。
- 服务端规范化有界 JSON 请求后计算 SHA256；操作 UUID、幂等 UUID、请求 digest、账户共同绑定。相同 operationId 或 key 但任一绑定不同返回 conflict。相同完整绑定返回已有状态，不给新发送权。新消息需要新操作；不允许通过更换 key 给同一操作重发。
- admit 在同一逐记录事务中检查 policy、容量、占用与余额，写 prepared、增加请求次数和预留；请求次数永不返还，包括未发送取消。查询原请求无需有效 policy，但仍需当前有效 model.execute 身份。
- dispatch 在一次账户事务内再次检查当前 policy revision/budget/route/expiry/enabled、状态、取消标记，并把 prepared 改为 submitting。仅此首次成功调用返回随机私有 completionHandle；仓库仅存 handle SHA256。提交返回不确定或进程崩溃后，没有任何重领发送权/自动重试路径。原始 handle 只在服务器执行栈中持有，不能进入 renderer/HTTP 响应/日志。
- 预发送取消原子转 not_sent 并返还 token 预留；发送后的取消只写 cancelRequestedAt 并保持占用，由执行器实际发 AbortSignal。取消、断连、超时与进程重启都不等于 provider 未收到请求。
- 私有 recordEvidence(operation, handle, evidence) 不重新要求有效会话或 policy，因为迟到事实仍须结算。仅原 handle 可写；unknown 后允许同 handle 追加 completed/not_sent 事实；重复完全相同 evidence 幂等，终态冲突拒绝。completed 包含 finishReason、输出 digest 及 usage 或 null；not_sent 必须是执行器确认未跨发送边界的事实，不能由客户端指定。
- completed 有 usage 时按实际输入/输出计量并释放预留；缺 usage 保留全部预留/账户占用。unknown 保留预留与发送权消耗。已完成且缺 usage 可由同一 handle 补入相同 finishReason/outputDigest 的 usage；其余终态内容不得改变。错误文本统一固定 code，不暴露 prompt、token、provider 异常。
- C1 仓库端口为 accountId 作用域逐记录事务，禁止导出全局 state 作为生产协议。事务仅存储/纯计算，身份解析在外层；账户 policy 在事务内读取，dispatch 授权线性化于本次有效身份验证及随后的事务检查，跨服务撤销无法承诺零时间窗口。C2 必须加事务边界测试。内存实现仅供测试、全局容量有界、事务失败回滚。

## 4. C2 流、取消、恢复协议约束（未放行实现）

服务器 create 接收已规范化请求及稳定 operation/key，只返回安全 operation 投影。每账户互斥和 quota 计量必须持久化；采用新独立记录，不能借旧 run/turn 表。首次发送权只由服务端运行器持有。PG 事务不得包含 provider/文件 IO。

stream 为有界 NDJSON envelope {version, operationId, seq, chunk}。序号从 0 单调连续；限制单行 64KiB、单请求累计 2MiB、4096 帧。保存后的事件按 seq 回放；连接断开终止当前消费，执行器发取消并排空实际任务，未知结果保留占用。恢复读取 operation/receipt/已保存事件，绝不能 create 第二个 provider 请求。finish 发送前必须提交终态回执；持久化失败不伪造成功。事件保存、私有发送 handle 的进程生命周期、清理与孤儿 unknown 标记须在 C2 准确规格中锁定。

fake provider 固定 route `fixture-stream-v1`，不访问外部服务，不接受客户端指定上游。覆盖普通文本、reasoning、工具请求、usage、错误/未知、取消和提交后丢响应；不创建云端图片任务。真实 provider 的定价、tokenizer、金额预留和执行许可另行批准后实施。

## 5. C3 Host 接线约束（未放行实现）

现有 B2 scope 仅 account.read；必须显式修改精确 broker/IPC/browser intent/fixture policy 范围才可申请 model.execute。Host 需提供私有 identity lease：account/family/epoch、原生 authorization 和身份改变即 abort 的信号；不得向 renderer 返回 token。刷新、登出、切账号、重启与迟到响应必须有 CAS/epoch 验证。

发送前持久化 journal(operationId,key,digest,account,origin,session,boundary)。boundary 依据真实会话和最后一条持久用户/工具结果消息 id；忽略 runtime-context。相同 boundary 的重入只能查旧结果/报冲突，不能换 UUID 重采样。未完成请求先查云端，unknown 阻止新请求。Host adapter 将服务端有序事件映射为原始 StreamChunk；错误固定 code，无自动重试；完成回放与 replayState 只能引用已验证、同账号的存储结果。准确 journal/stream schema 和受影响文件须在 C3 规格中最终固定。

## 6. C1 验收

纯 fake 身份与可信 policy：无权限、跨账户隔离、并发 admit/dispatch 一次发送权、idempotency 冲突、原 key 查询、policy 过期/撤销/revision 修改、取消前后、unknown 阻塞、迟到 receipt、重复/冲突 receipt、缺 usage 补结算、cache token 计量、实际 overage、有限容量、事务回滚、固定错误/无敏感投影。测试不得运行外部服务、DB 或真实模型。随后统筹串行网站 typecheck，独立只读审查并保存实际证据。

C1 入站固定为 ModelAdmission/ModelRequest 的精确字段。operationId/requestKey 为小写 UUID v4；请求最多 256KiB JSON、深度 12、8192 节点、单字符串原始 UTF8 128KiB、128 条消息、每条 64 个 block、16 个 tool；先检查预算再复制/序列化。拒绝 getter、Proxy、非 plain 对象、循环、非有限数字及危险属性。工具参数保留无损 JSON，工具调用 arguments 保留原始字符串。输入 snapshot 在首个 await 前生成。usage 非负安全整数且单项及总量不超过 1e9；reasoning 不得超过 output，total 必须与不相交输入/输出合计一致。时间戳使用正安全整数毫秒，不受 token 上限约束。operation/key 的唯一性限定在同一账户内。

## 7. 唯一负责人、文件范围与冻结

统筹负责协议、`apps/web/lib/desktop-model/contracts.ts`、`service.ts`、文档/任务/control/证据及最终验证。可委派独立实现：`validation.ts`（规范化输入）、`memory.ts`（测试仓库）；独立测试负责人仅修改新 `apps/web/scripts/tests/desktop-model-core.test.ts`。契约先冻结后委派，同文件不能并行写。独立审查只读。

本批只新增上述 `desktop-model/**` 与专项测试；无新依赖。`desktop-auth/**`、`desktop-auth-http/**`、全部 desktop-harness 文件、旧 Agent 三专项、schema、migration、package/lock、生产 route/环境/部署、Expert 均继续冻结。B1 固定 quota advisory 锁及容量不得更改。历史停止目录保持原样。不得读取 Hypit 受限源码。

## 执行记录

### 2026-10-17 C1 交付待验收，C2/C3 仍未实施

- 主线程完成真实 Harness/身份/旧 ledger 接缝核对、先写本规格，再写冻结契约与核心；新增 `contracts.ts/service.ts/validation.ts/memory.ts` 和 `desktop-model-core.test.ts`。未改 D1/B1/B2、旧 Agent、schema、依赖或任何生产入口。
- 两项只读接缝盘点、独立 validation/memory 实现及专项测试的实际 spawn 均为 `gpt-6-sol / medium / fork_turns=none`。规格与代码独立复核实际为 `gpt-6-astra / high / fork_turns=none`。主线程保留关键架构、核心、修正、最终实跑及验收权。
- 首次测试暴露 expiry 被错误按 token 上限截断，已修复毫秒时间戳；主线程另修复全局 key 唯一误设、入站字节检查前分配、排队 policy 可变引用、事务返回值克隆失败及事务外迟到写入。新测试中的三处 fixture 错误按冻结契约修正，没有更改既有测试断言或修改产品来迁就测试。
- 独立审查确认一个 P2：Proxy trap 可在鉴权前运行。主线程先实跑新回归红灯（trap 3 次而应为 0），随后在任何反射前拒绝 Proxy；原断言保持不变，最终通过。独立静态复核确认关闭，无剩余可证实 P1/P2。
- 主线程最终实际串行专项 **22/22 通过、0 失败、0 跳过、退出 0，464.8509ms**；随后 `apps/web npm run typecheck` **退出 0**。证据 `.codex-tmp/commerce-agent/desktop/d2c/core-tests-final.log`、`website-typecheck-final.log`、`proxy-regression-red.log` 及 `acceptance-manifest.json`。完整报告 `docs/superpowers/reports/2026-10-17-lampstage-desktop-d2c1.md`。
- 仅纯 fake 身份/内存账本测试，尚未有 PG 模型仓库、HTTP/NDJSON、provider 执行、Host adapter/journal 或 Electron 模型贯通。无金额预算承诺。C2/C3 下批需继续先写准确共享文件规格；确定性图片命令层另立规格。
- 无新增依赖、外网/付费调用、DB/浏览器进程、环境/真实凭据读取、生产迁移、部署、commit/push 或真实 worker。为复刻目的触碰 Hypit 受限源码：否。未重复未变 D1/B1/B2 验证。历史停止目录保持原样。当前无需用户拍板，常规本地推进继续。
- 临时目录相对路径多上一层，误建了仓库外 `C:/Users/boss0/Desktop/05-项目文件夹/网站制作/.codex-tmp/commerce-agent/desktop/d2c` 空目录。实际证据在仓库内正确路径。仅删除该空叶目录的命令被自动审批以 `blocked by policy` 拒绝，已保留并向用户说明，未换工具重试；不得在下一轮自行重试清理。
