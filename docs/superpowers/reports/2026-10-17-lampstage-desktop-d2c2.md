# Lampstage D2C2 本地持久模型网关验收

2026-10-17。依据已接受桌面方案、CONTROL58及事先写明的`tasks/LAMP-AGENT-DESKTOP-D2C2.md`，本批完成独立逐记录PostgreSQL仓库、原生HTTP流与固定fake provider。C2本地服务验收通过；D2C、D2和商家产品仍未完成。

## 实际交付

- 新`apps/web/lib/desktop-model-postgres/`：独立SQL及参数化仓库，5张表；账户内operation/key唯一、单个unsettled约束、User级联、policy固定budget、计数及已用量不可倒退。跨账户全局容量由独立固定advisory事务锁覆盖，未修改B1锁。锁/语句/事务分别有2/5/10秒上限，接受本阶段串行吞吐限制。
- 新`apps/web/lib/desktop-model-gateway/`：契约、运行器、严格协议、明确fake provider及127.0.0.1原生HTTP。仅持有一次发送权的任务可以调用provider，重复创建或恢复不会重新采样；服务端policy不能由HTTP客户提供。
- 非终态先落事件再读取；最终证据与finish在同一PG事务内提交。单帧含换行64KiB、单流4096帧/2MiB，非终态保留1帧/64KiB给终态。恢复按游标读持久事件，不执行工具。保留原始tool arguments字符串。
- 原生入口拒绝浏览器来源头、Cookie、重复鉴权头和错误Host；body、连接、写入等待有界。首次事件握手先验证身份/所有权/游标，之后建立取消责任并发200。access已知到期前逐帧复核；取消、断连和close必须abort并等真实任务结束。

只在本批隔离数据库显式执行新SQL；没有修改或generate Prisma schema/client、生产迁移或生产HTTP挂载。C1既有账本与测试未改，其验收清单7项SHA全部一致。没有改Harness、B1/B2、旧三专项、Expert、网页设计、package或lock，没有新增依赖。

## 主线程实际验证

| 验证 | 实际结果 | 日志 |
| --- | --- | --- |
| 新PG专项，两个独立Prisma连接 | Node统计10通过，0失败/0跳过；9子项+父项；15083.2147ms，退出0 | `postgres-tests-first.log` |
| 协议+真实PG/HTTP网关最终运行 | Node统计21通过，0失败/0跳过；2协议项+18子项+父项；19871.8945ms，退出0 | `gateway-tests-final.log` |
| 后加的原生HTTP写入背压专项，按名字过滤单独运行 | 1通过，0失败/0跳过；570.4119ms，退出0 | `http-backpressure-final.log` |
| 最后网站`npm run typecheck` | 退出0 | `website-typecheck-final.log` |

上述日志及SHA清单位于`.codex-tmp/commerce-agent/desktop/d2c2/`。背压测试是在21项通过后新增的独立传输桩测试，因此如实分列；其高容量桩只用于使原生socket达到drain超时，不代表真实网关允许超过2MiB。未把历次重叠运行相加，也未重复未变化D1/B1/B2/C1验证。

PG验证涵盖并发admit/dispatch、账户隔离、全局容量、policy/预算不可重置、unknown迟到结算、不可变字段与终态、事务/克隆回滚、逃逸records关闭、事件大小/序号、回执与finish原子回滚及级联。

网关验证涵盖text/reasoning/tool-call/usage顺序、缺usage占用、provider抛错unknown、重放不重发、提交后丢响应只重复同事实、取消标记写故障仍abort/排空、丢失handle后仅返回不完整持久前缀、跨账户/无scope/撤销、恶意HTTP、access到期后不再输出、两种终态事务取消gate、握手期间和首帧后断连、未读完body关闭、真实任务settle前close不返回及close失败仍释放socket。

## 实跑发现及关闭的问题

PG作者初稿以线性状态序号阻止unknown到completed，主线程依据冻结C1契约诊断后由原作者修复。PG与协议的根字段检查误把所有合法chunk拒绝，主线程以协议实际红灯定位并修正。协议返回值也改为独立快照，不能由调用者反向修改内部状态。

网关初次完整运行14项中10通过、4失败（3子项失败及父项）。其中取消/finish竞态会误记成功；错误恢复游标先发200并可能取消原任务；body超限时IncomingMessage迭代器自动destroy将400变成503。均按真实行为修复，保留回归断言。原生测试助手补全带body时的Content-Length，避免把无长度GET当作真实传入body。

独立复核进一步发现：finish后等待iterator完成时、终态事务等待期间均可能遇到取消，已知access到期后暂停消费者可能继续取下一帧，首次事件鉴权/读取尚未建立订阅责任时断连会漏取消。主线程增加确定性gate与真实PG回归。终态事务取消新回归曾实际红灯，日志`final-cancel-race-red.log`记录`completed`与预期`unknown`不符；修复后两个gate通过。已提交terminal的同事实幂等重试继续允许，避免提交响应丢失后覆盖真实完成事实。

最终独立静态复核确认上述缺口闭合，无剩余可证实P1/P2；复核者未运行本批PG或最终全局检查。一个测试子代理曾超出“仅局部tsc”的派工范围自行跑网站typecheck，主线程已要求停止并冻结文件；该次结果未作为最终验收。全部DB时段由主线程串行执行，最终网站typecheck由主线程单独执行。

## 分工证据与资源收尾

本会话实际`spawn_agent`参数：PG盘点、PG实现、协议/fake实现、HTTP实现及两组测试均为`model=gpt-6-sol, reasoning_effort=medium, fork_turns=none`。复用的独立规格/安全审查代理创建参数为`model=gpt-6-astra, reasoning_effort=high, fork_turns=none`；其C2复核通过followup继续，未另行切换模型。主线程配置未变，负责架构、契约/runtime、关键修正及验收。

`http-cleanup.json`记录14个本批HTTP监听端口均已拒绝连接，close/disconnect失败均为0；故障关闭与独立背压专项另有端口拒绝连接断言。`pg-resources-after.json`确认当前或非预期PG目录0、postgres进程0。历史`lamp-agent-pg-adG8r9`保留；先前仓库外误建空目录的删除已被自动审批以`blocked by policy`拒绝，本批没有重试清理。

## 限制与下一阶段

本批是本机真实HTTP/PG与固定fake provider验证，没有实际模型网络请求、金额账单、图片/视频执行或商家凭据。未知结果继续占用；崩溃后丢失私有handle的submitting保留原前缀，不猜测退款、重领发送权或自动重新采样。数据库不可用且终态始终无法保存时close明确失败；不能假称此时完整持久化成功。没有生产迁移、部署、commit/push、真实worker、费用或Hypit访问。

下一批C3必须先写Host model.execute授权、私有identity lease、持久请求journal、精确GenerateOptions/StreamChunk映射及Electron演示的共享文件/唯一负责人。B2目前只请求account.read，不能视为已有model.execute；Harness没有提供业务UUID/turn/step，不能伪造旧run/turn或session actor。保持Harness唯一AgentLoop。确定性图片命令层另立规格；商家安装器仍未完成，默认仍离线。
