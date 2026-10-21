# 持久模型执行（MODEL-W5D）

这是显式注入的离线验证执行模式。没有默认 fetch、SDK、环境变量、凭据配置、HTTP 模型授权入口或生产装配。模型与图片端口在测试中均为 fake；数据库、图片存储、回执与正式作品使用真实隔离资源。

## 模式选择

`runAgent`、`wakeImageAgent` 与 `createAgentApp` 的依赖必须恰好提供一种执行口：

- `model: ModelClient`：保持旧 `complete(request)` / `FakeModel` 与重采样计数语义。
- `persistentModel: PersistentModelExecutor`：调用 `execute(token, turnId, frozenRequest, { signal })`，结果为 `reply` 或固定原因的 `blocked`。两个口同时提供、没有口或口形状无效均固定配置错误，不隐式降级。

app 每次 wake 重新查询注入的权限 resolver，持久模式要求 `image.generate` 和 `agent.model.execute`。调用方传入的 permissions 不能替代这次查询。模型授权仍由独立 ledger 的 session `agent.model.authorize` 创建；工具 full_plan approval 不会自动授予模型额度，模型授权也不能替代工具审批。

`createPersistentModelExecutor({ repository, ledger, sampler, policy })` 只保留注入依赖与冻结策略，构造无 IO。repository 需要 `assertModelTurn`，sampler 需要 `PreparedJsonSampler`。运行期持久化失败使用 `model_repository_failure` / `model_receipt_persistence_failed` 等固定错误，不能当成模型 JSON 失败或普通停止吞掉。

## 同一请求与预留

`snapshotModelRequest` 先排除 getter、继承字段、稀疏数组、非法私有数据与不完整历史，再深度冻结。`compileModelRequest` 按稳定 object key 顺序生成固定 system 指令及完整计划/历史数据；数据不授予权限。超界直接拒绝，不截断动作或工具结果。

sampler 的 `prepare(messages)` 通过唯一请求序列化入口生成实际 UTF-8 body 的 SHA-256，返回冻结的摘要、版本、字节数、provider/model/maxTokens。body 与消息只存在私有内存，准备结果不含凭据。sampler 内部 WeakMap 仅用于绑定私有正文及该 sampler 的对象所有权；它不替代数据库防重。`samplePrepared` 只接受同 sampler 创建的原对象，使用已经密封的同一份 body；伪造、克隆及跨 sampler 对象在凭据/transport 前拒绝。旧 `sample` 也复用此入口。

ledger 的 requestVersion 为 `agent-model-compiler-v1:deepseek-json-v1`。policyVersion 独立记录可信预留策略。模型、消息、max_tokens 等 body 变化影响实际请求摘要；同 turn 的任一请求身份变化都拒绝，不覆盖旧 attempt。

输入预留 = `body.byteLength * policy.inputTokensPerByte + policy.fixedInputTokens`，同时要求 body 不超过 `policy.maxBodyBytes`；输出预留等于该 body 的 `max_tokens`。倍数与固定余量由可信服务显式给定，均有实现上界。这是保守策略契约，不是精确 tokenizer、供应商强制输入限制、金额预算或核实账单；实际超额仍由冻结 ledger 完整保存并阻止继续。

## 恢复顺序

1. 在首次 await 前冻结请求、编译并密封；通过 core 的只核验端口检查当前 owner/lease、DB clock、running、当前计划和最新 sampling turn。
2. 读取 ledger 快照及该 turn 的单 attempt，核对原完整身份。已存在的 `response_received` 直接从 `readAttempt` 验证并恢复，不再次调用 ledger `prepareAttempt` / `acquireDispatch`；之后授权撤销或过期不回滚已发生事实。纯 sampler.prepare 仅重算原请求身份，不读凭据、不发请求。
3. 无 attempt 或仍 prepared 才进入 ledger prepare/gate。只有本次返回 `dispatch` 与原句柄才调用 `samplePrepared`。existing、submitting、unknown、缺/坏 usage、overage 及未发送终态均不会自动重发、清零或建立 retry attempt。
4. 三类 sampler 结果映射为严格证据。已进入 transport 后的同步异常也只能未知。HTTP Response 独立保存合法 completion 或固定失败及用量；污染回复不得产生工具意图。
5. 原句柄的证据先持久化成功，再向 runner 返回合法 reply。runner 另做工具身份验证，并用自己的 signal/lease/plan 原子保存完整 model turn；只有保存之后才有工具意图。receipt 已存、core 保存前崩溃，下一有效 wake 读取原 receipt，模型请求和 run.modelCalls 均不增加。

新 `getOrBeginModelTurn` 只在创建 sampling turn 时增加 run.modelCalls，达到上限仍能恢复同 turn；旧 `beginModelTurn` 仍按每次采样计数。ledger.requestAttempts 是独立的保守请求次数，不能解释为费用。

attention 保持既有显式 `resumeRun` 门槛。晚回 receipt 不会自动解除 attention；显式恢复后条件仍不满足会再次安全暂停。原 run 仍 running 的 receipt→core 崩溃窗口可以直接下一 wake 恢复。终止、改计划或旧 fence 不能保存 core 或执行工具。

## 停止与实际排空

claim、新 turn、只核验、save、持久路径的状态/工具提交门均接受或传递可选 signal，在锁后及最后提交前检查；事务 maxWait/timeout 仍各 15 秒。检查之后进入 commit 不承诺 JS 撤回，恢复依靠持久记录。已经取得的 lease 在 runner finally 实际释放，停止不能丢弃晚到 claim token。

gate 后停止时，不启动新的 sampler/transport；若已经开始，等待 sampler 实际清理结束。原 dispatch handle 记录事实使用独立 `cleanupTimeoutMs` 控制的 AbortSignal，不复用已经 abort 的工作 signal，仍等待真实 ledger 事务结束。写事实失败保留未知占用并固定上抛，不能直接保存 core reply。

图片 wake 的持久分支直接 await 实际 core/协调器工作，不用旧 scope.wait 的提前 race 代替清理。app 显式追踪底层 execute 和整个 wake；`waitForIdle` 在迟到 transport、独立 receipt 与 lease 释放结束前不能完成。宿主仍需先停止新入口并发出自己的 abort，再 drain，最后关闭 DB/store。若已注入端口违反有界 settle 契约且永不返回，本层不能伪称资源已清理。

本批不启用真实模型或生产入口，不新增授权更新/人工消除未知、补写终态 usage、持久 worker 或调度器。测试通过仅证明上述注入模式及离线恢复边界。
