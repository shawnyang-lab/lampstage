# 模型授权访问前置层（MODEL-W5G）

本目录只组织授权审阅、授权与撤销，未挂载HTTP。构造和导入无IO；没有默认数据库、环境配置、网络客户端、凭据、worker或可变全局服务。金额预算尚未配置，返回值不代表已具备生产执行或费用封顶能力。

## 注入与服务接口

`createModelAccessService({ repository, ledger, policy, now })` 只捕获以下端口：

- `repository.load(actor, runId)`：仅检查run的id、owner、status、revision、planDigest。
- `ledger.authorize(actor, originalInput, signal?)`、`revoke(actor, runId, authorizationId, signal?)`、`readSnapshot(actor, runId)`。
- 可信固定policy与显式`now(): number`。policy包含provider/model/policyVersion、maxRequests/maxInputTokens/maxOutputTokens/maxLifetimeMs；构造时检查冻结ledger上界并复制冻结。宿主负责为策略变化分配正确版本。

服务只有三个方法：

| 方法 | 输入 | 结果 |
| --- | --- | --- |
| `review(actor, runId, signal?)` | 可信session actor、同owner run | `ModelAccessReview` |
| `authorize(actor, runId, key, confirmation, signal?)` | 独立`agent.model.authorize`权限、原key和七确认字段 | `{ authorization, created, validity }` |
| `revoke(actor, runId, authorizationId, signal?)` | 同上写权限、指定授权id | `{ authorization, validity: "revoked" }` |

actor只允许session。HTTP宿主必须注入真实session认证器与可信权限解析器；不得把API key身份、浏览器权限或旧工具审批改写成session模型权限。读不要求写权限，但仍检查同owner；授权不改变工具审批或attention状态。

七确认字段精确为`expectedRunRevision`、`planDigest`、`policyVersion`、`maxRequests`、`maxInputTokens`、`maxOutputTokens`、`expiresAt`。输入、actor及权限数组在首次await前按自有数据描述符复制并冻结；拒绝getter、非普通原型、动态或额外字段。新授权才验证ledger数值上界、当前policy及可信clock下的绝对到期时间；不截小额度，不重新计算expiresAt。最终owner/CAS/唯一性和数据库时间仍由冻结ledger原子验证，服务预读不是提交承诺。

同owner/run快照已有相同clientRequestId时，先逐项比较七确认字段。形状和基础类型正确但确认值改变（包括0或越全局额度）返回幂等冲突；一致则从原授权重建完整AuthorizeInput，保留原provider/model、policyVersion、原expectedRunRevision及原全部额度/期限。仍真实调用ledger.authorize并保留created=false与当前validity；不套用当前policy/clock。原授权撤销、到期、run closed或plan变化均不会新建、续期或复活grant。畸形JSON、缺失/额外字段、getter或错误类型仍为输入错误。跨run key冲突、同run不同key及并发由ledger决断，没有本地结果缓存。

## 公开字段

所有成功结果逐字段构造，再由HTTP进行同样的公开白名单验证；额外普通数据字段被丢弃，accessor或非法枚举、身份、时间、数字固定失败。

| 对象 | 公开字段 |
| --- | --- |
| run | id、status、revision、planDigest |
| policy | provider、model、policyVersion、三项limits、maxLifetimeMs、units、`monetaryBudget: "not_configured"` |
| authorization | id、runId、provider、model、policyVersion、planDigest、授权自身revision、三项limits、createdAt/expiresAt/revokedAt、ledger validity |
| accounting | requestAttempts、accountedInputTokensDecimal、accountedOutputTokensDecimal、unresolved、overage |

units明确区分requests与tokens。十进制计量是至多32位、无符号/前导零/小数/指数的规范整数字符串，保持原字符串精度；不转Number求和。它可能混合策略占用与provider报告值，并不是已付或已核实金额。公开数据不含userId、clientRequestId、requestDigest、attempt/turn信息、handle/worker/fence、evidence、模型文本或providerRequestId；本层不调用readAttempt。

review的core/ledger两次读取不是原子快照，只用于审阅。撤销成功只表示该授权已撤销；不能据此声称取消了在途transport、回滚此前事实或获得免费结果。

## 未挂载HTTP

`createModelAccessHandler({ origin, deadlineMs?, authenticate, permissions, service? })`返回`(request: Request) => Promise<Response>`，不修改生产route或dispatcher。origin须是可信配置中的严格http(s) origin；不从Host、请求URL或Origin头推导可信值。deadline默认10000ms，可配置整数1..30000ms。

| 路径 | 方法 | body / header |
| --- | --- | --- |
| `/api/agent/runs/:id/model-access` | GET | 无写入 |
| `/api/agent/runs/:id/model-access/authorize` | POST | 精确七确认字段，规范Idempotency-Key |
| `/api/agent/runs/:id/model-access/revoke` | POST | 精确`{ authorizationId }`，无需新key |

run路径id只接受`[A-Za-z0-9_-]{1,128}`，编码、尾斜线、额外段、任何query/hash（包括空分隔符）均拒绝。Idempotency-Key只接受`[A-Za-z0-9_.:-]{1,128}`，重复header合并后的逗号值也拒绝。方法错误返回405和准确Allow；三个成功端点均返回200、JSON及`Cache-Control: private, no-store`。

每请求先authenticate，随后重新permissions并构造session actor。写操作在准确Origin及写权限通过后才读取body；未装配service也先鉴权，再固定503。只接受application/json及可选UTF-8 charset，fatal UTF-8解码，按实际流字节限32KiB，不信Content-Length。每chunk先用原生TypedArray长度检查剩余额度，再分配有界副本；防止超大chunk先复制，也防producer复用缓冲。总空chunk最多64个，防止零进度流绕过资源边界和饿死deadline。超限/取消/流错误实际cancel并等待其Promise及reader收尾，清理监听器和锁。

请求signal与deadline合并传给认证/权限及服务，服务再传给ledger写操作。所有已开始的端口都真实await：无signal的load/readSnapshot或忽略signal的端口也必须最终settle。deadline只限制继续工作的条件，不保证端口已结束或事务已回滚；已进入commit后的abort/timeout可能已完成授权/撤销。HTTP在finally清除timer与父signal监听，不用超时race宣称整体完成。

## 固定错误契约

错误响应只有`{ error: code }`，没有原始cause、stack、URL、body或凭据。

| HTTP | code |
| --- | --- |
| 400 | invalid_query、invalid_idempotency_key、invalid_authorization、invalid_json |
| 401 | unauthorized |
| 403 | forbidden、invalid_origin |
| 404 | not_found |
| 405 | method_not_allowed（附Allow） |
| 409 | policy_changed、idempotency_conflict、authorization_conflict、revision_conflict、plan_changed、run_closed |
| 413 / 415 | body_too_large / json_required |
| 499 / 504 | request_aborted / request_timeout |
| 503 | service_unavailable；构造配置错误固定抛invalid_configuration，零端口调用 |

写入收到499/504/503时结果可能未知。未来客户端必须保留原key、原七字段及原绝对expiresAt供明确重试，不能自动换key、顺延时间、补发更大授权或宣称已撤回。撤销可明确重放指定authorizationId。本批不修改W5E客户端。

## 本批验证边界

专项使用真实Request/ReadableStream和注入fake core/ledger/clock，证明本层校验、转发、公开投影及可观察的实际Promise/cancel等待；fake并发不证明真实PG原子性，原ledger验收继续沿用。本批不运行DB、migration、generate、浏览器、全局typecheck或外网，不新增readAttempt/执行/resume/wake/enqueue/unknown解除、UI、生产装配、worker或金额定价。
