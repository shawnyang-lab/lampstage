# 模型授权与提交账本（MODEL-W5B）

这是尚未接入运行链的服务端持久原语。显式注入 `PrismaClient` 创建 `PrismaModelLedger`，导入与构造不执行 IO、不读取环境变量、不创建 client。没有 HTTP/UI/SSE 入口，也没有 `ModelClient.complete`、sampler 包装或自动重试。旧 runner 的重复模型请求缺口仍需未来独立集成处理。

## 信任边界

- 已认证服务构造 `ActorContext`；授权/撤销要求 session 来源及 `agent.model.authorize`。prepare/gate/abandon/unknown/receipt 要求同 owner 的 `agent.model.execute`。这些权限不能从请求 body、旧工具审批或模型回复推导。
- 每个 run 只有一份不可修改的模型授权。完整创建请求摘要包含首次 `expectedRunRevision`；该 CAS 仅用于首次创建。相同客户端键回放原记录和当前有效性，不能续期、复活或增加额度；同 owner 的键不能嫁接到另一个 run。
- 调用方提供 SHA-256 `requestDigest`、版本及输入/输出 token 预留策略。本层不保存原始 messages、headers、URL 或凭据，也没有证明未来网络请求与该摘要一致。未来连接器必须完成该绑定。
- 预留属于可信策略上界，未通过供应商 tokenizer 验证。请求尝试次数、输入 token、输出 token 分别计量；`provider_reported` 是报告用量的来源，不能表示核实账单、金额或退款。

## 端口与状态

`authorize` / `revoke` 创建或撤销独立授权。`prepareAttempt` 要求当前 lease/fence、running run、最新 sampling turn、当前计划及授权 scope 一致；同 turn 只持久化一次，并从当时计划保存 actionKey/toolName/inputDigest。相同请求 prepare 回放没有发送权，旧/saved turn 拒绝 prepare。

`prepared → submitting` 仅由 `acquireDispatch` 完成。首次返回 `kind: dispatch` 及绑定原 worker/fence、请求与稳定 submissionId 的句柄；后续在合法当前 lease 下只返回 `kind: existing`，没有句柄或发送权。提交门提交后即属于可能已调用 transport 的事实，包括提交后、实际调用前崩溃的情况。事务内没有网络、凭据或可注入业务回调。

| 原状态 | 入口/证据 | 新状态 | token 计入 |
| --- | --- | --- | --- |
| prepared | abandonPrepared | abandoned | 释放全部预留 |
| submitting | markUnknown 或 unknown 证据 | unknown | 保留预留 |
| submitting / unknown | connector_preflight 的 not_submitted | not_submitted | 释放全部预留 |
| submitting / unknown | Response + 完整有效 usage | response_received | 记录完整实际值，释放正差额 |
| submitting / unknown | Response + 缺失/无效 usage | response_received | 保留预留，持续阻挡后续提交 |

任何 attempt 均永久消耗一个请求次数，明确未发送和 abandoned 也不回补。存在 submitting/unknown/usage 未知的 Response 时，新 dispatch 拒绝；任意实际值超预留或授权时完整保留事实并阻挡后续 prepare/gate。每个实际值保留为安全整数，跨 attempt 汇总使用 BigInt，快照以明确命名的十进制字符串返回，避免总和溢出。

`recordEvidence` 使用可信原句柄，不要求旧 lease 仍有效。新 fence 接管、取消、授权过期/撤销或改计划后仍可保存原请求事实；completion 按 prepare 时冻结的 action 摘要校验。无效/污染回复降级为固定失败码并独立保留用量，禁止保存思维链、原始 provider body 或异常对象。终态同规范摘要幂等，矛盾终态拒绝；缺 usage 的终态不能以后补写。unknown 可由原句柄收敛为确切 Response 或未发送证据。

`readSnapshot(actor, runId)` 只查询有界摘要/计量列；`readAttempt(actor, runId, attemptId)` 可恢复同 owner 的私有 completion。外人固定 not_found，读不写行。结果仅供内部服务恢复，不能直接进入公开日志或投影。

## 持久与停止

所有写入沿用 User → Run → 旧 approval/step/reservation/slot 锁序，再按稳定 ID 锁新授权/attempt。复合外键绑定 owner/run/turn，唯一索引约束单授权、单 turn attempt 和 submission 身份，CHECK 约束数值和状态相关占用；涉及可空字段的复合 CHECK 必须显式 `IS TRUE`。

有效期采用同事务 DB clock；事务 maxWait/timeout 各 15 秒。mutation 接受可选 AbortSignal，开始、全锁后、提交前检查，并等待真实事务结束。最后检查之后进入 commit，不承诺撤销已提交事实。新仓库不改变旧 run/turn/step/event 或模型调用计数。

验证使用 helper 新建的隔离 PostgreSQL、完整 migration 链、真实 core 顺序 turn、双 Prisma client 与实际 PG 锁等待屏障。没有真实模型/凭据/生产库请求。未来接线、真实凭据验收、供应商用量核对、授权更新/人工消除未知均不属于本批。
