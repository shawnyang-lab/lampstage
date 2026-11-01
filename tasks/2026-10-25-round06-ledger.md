[实施卡：01发送后开工]
# B03-1：平台Token持久回执与有界账户关联

本卡承接用户批准的长任务第5项离线平台/费用连接。此前各批不改schema是01阶段性范围限制；本卡明确授权**本地schema源码、迁移SQL文件及新隔离测试数据库**，不授权现有/生产数据库迁移。03唯一写下列文件，01/05验收。B02b已冻结237文件；原B02a两项恢复修补经D05独立复验接受，报告的query/collect及跨runtime策略边界保留。

## 设计决定与范围

01采纳original-video-and-ledger-spec §5的稳定receipt设计：无持久版本或完整性异常为null/unavailable；GET不能写版本；已发布同revision事实不可改变。持久unknown金额及billing_mode可null，必须由受控核对事务写入。客户只见Token事实，供应商成本/凭据/账号/task均不外露。

本批只账本，**不改VideoJob.source_asset_id的非空性、不加source_mode、不实现原创profile**，将§6合并SQL拆成账本迁移，保持source已有约束原样。VideoJob仅加同owner复合唯一及账本/settlement关系。后续原创另卡，避免提前扩全仓nullable。

允许修改apps/web/prisma/schema.prisma；新增prisma/migrations/20261025150000_video_call_settlement/migration.sql（若已存在须报，不覆盖）。仅增加CreditTransaction.related_video_job_id/refund_of_transaction_id、同owner关系/唯一/索引及VideoCallSettlement；约束细节按规格，不动原image FK/金额算法/已有迁移。

业务允许：apps/web/lib/credits.ts（仅视频函数）；lib/video-calls/service.ts、public-projection.ts；lib/video/direct/store.ts；lib/video-calls/processor.ts（仅legacy-test退款一致性，不恢复正式可达）；新增lib/video-calls/settlement.ts及lib/billing/associations.ts；lib/billing/orders.ts、contract.ts；app/api/account/billing/route.ts及app/api/v1/account/usage/route.ts仅必要投影。不得改新旧身份/摘要/报价/受理恢复门禁、组件、构建或原profile。

01审阅实际调用关系后增补四个HTTP出口：app/api/v1/video-calls/route.ts、video-calls/[id]/route.ts、video-calls/[id]/reconcile/route.ts、jobs/[id]/route.ts；只把已鉴权owner/id交service新增readVideoCallView，在RepeatableRead内读取完整一致快照。纯callView继续服务旧投影测试；新helper附加经核验回执。入口鉴权/受理/恢复分支不改，保存新增基线并回归实际路由。

测试新增scripts/tests/video-settlement-postgres.test.ts、video-billing-associations.test.ts、video-settlement-contract.test.ts；扩展video-call-ledger.test.ts、video-call-postgres.test.ts、video-direct-pool-postgres.test.ts及helpers/direct-postgres.ts、helpers/isolated-video-postgres.ts。可同步实际涉及CreditTransaction默认select的image-references-postgres.test.ts/recharge-postgres.test.ts手写DDL，仅新增列/约束，不改原业务断言。其他mock新增方法可在明确失败定位后最小补充并记录，禁止宽放断言。

01确认新增严格身份校验需要合法正例：允许video-call-acceptance.test.ts把人工vc_test/vc_free及max_credits不一致改成既有parseCallInput/callIdentity生成的完整合成身份，并补真实需要的videoJob.update mock；保留原业务断言。video-direct-recovery-policy.test.ts仅补新增只读videoCallSettlement.findFirst=null/creditTransaction.findMany=[]，原禁止再次提交等断言保留。相关PG fixture通过既有规范解析器生成input摘要也在范围，不能改生产摘要算法配测试。

## 必须实现

1. 新受理同事务先建立不可对外见的job，再扣款，最后写冻结billing+settlement r1；任何失败全回滚。原幂等重放先查job且不受新资格变化影响，不把查无settlement当新扣款机会。User/Key/Permit/Job/settlement锁顺序统一规格，不能出现逆序锁。
2. 新真实consume/refund带类型化owner+call关联与原debit指针；同事实幂等、重复退款不增余额/额度/revision。免扣不造0流水，状态no_charge r1。所有当前视频退款writer同步，不留旧writer修改金额却不改回执。既有Math.min行为不改，异常半退以unknown处理且不补退。
3. receipt_id域分隔稳定，结算revision仅事实变化增加；任务心跳/GET/恢复/收取不改变。CAS失败回滚。GET在同一RR快照核job、settlement和最多两条owner+call账本，新旧billing一致。缺失/不一致返回null/unavailable；已发布事实异常不能临时拼相同revision unknown。GET无任何回填。
4. 历史核对helper只在明确已锁owner+call事务内调用并严格验证原确定性ID、金额、Key归属、JSON和单次身份。旧任务发生获准原退款时可以核对关联；不批量运行历史回填，不改历史金额/ID/时间/原输入。无法核对保守失败，无新金额动作。不要新增管理员核账HTTP入口。
5. 账户最近20条沿已有排序，关联查询有owner和最多20个ID，字段白名单；别的任务/缺证据为unknown，grant无关联none，禁止note猜关联或JSON全扫。不必本批新增游标/分页产品能力；保持当前固定20条接口，有界读验证足够。typed来源无论单次/旧合法job都按合同命名，非法双关联不泄露ID。
6. callView增加billing_receipt与billing_receipt_status；version仍video-call@2，缺省/nullable兼容。费用事实不得影响同ID只读恢复或输出权限。内部成本仍仅未来独立管理员路线，不用credits_unlimited作管理员权限。

## 验证、安全边界与交付

先保存独占文件基线、验证现有schema与迁移记录。使用已有Prisma/node/嵌入Postgres，不下载/安装。Prisma validate/generate须在不加载真实.env的隔离目录或最小runner上对新schema运行；生成客户端可以更新本地生成物，不手改，不以缺字段类型断言绕过。告知01具体生成时点，避免04 typecheck拿到半生成目录。

新随机ASCII目录、回环随机端口、显式测试datasource、最小环境，无继承DATABASE_URL、dotenv、真实worker或供应商。先最小基线应用账本SQL验证约束/旧行不变，再完整DDL运行真实事务。按规格S1/S3/S4、T1–T9、R1/R2相关项实施；source/original相关项后批。必须有并发同请求、重复退款、每个原子写失败、双owner与串call、receipt一致快照/稳定revision、免扣、历史unknown的实测，检查SQLSTATE及原状态不变。仅在新库验证空增量逆迁移；有settlement禁止物理降级。新数据与测试口令均合成，不输出口令。

运行必要第一方回归/typecheck，受限vendor尾部不执行；不启动Docker/Next/生产，不操作WorkBuddy，不commit/push。并行formal_build_scope拥有构建/worker-loop/next.config/package等文件，C05拥有两组件，不归入本批。schema变更导致他方类型临时变化应通报01，不让他方补账本。

报告tasks/reports/coordination-20261025/B03-1-platform-ledger.md，证据.codex-tmp/round06-B。提供实际增量/哈希/SQL应用和回滚记录/事务日志/旧断言保留/完整限制。此为实际实现卡，交付后冻结给05，不自行继续原创或内部成本。
