[待验收]
# 原创视频模式与平台账本持久化设计

日期：2026-10-25。设计交付：round05 / 03 第二份交付。**仅设计，未实施、未执行迁移或测试DDL、未连接数据库。** 本文中的新字段、文件、接口版本和SQL均为后续专项源码卡的建议，不表示已具备原创生成或费用闭环能力。

依据：根AGENTS、[持续长任务](2026-10-25-long-task.md)、[round05派单](2026-10-25-round05-dispatch.md)、[接线决策](2026-10-25-long-task-integration-decisions.md)、[原创公开输入核对](reports/coordination-20261025/COORD-original-video-capability.md)、[B02合同§6–7](2026-10-25-b02-contract-spec.md)。只读当前第一方源码与schema；本地源码是脏工作区快照，不是生产事实。

## 1. 推荐与实施边界

推荐在现有 `VideoJob` 上将 `source_asset_id` 改为可空，增加显式 `source_mode=reference_video|original_images`；历史默认 `reference_video`，只有明确原创合同允许 `original_images + source_asset_id=null`。保留现有队列、租约、账户池、提交意图、原ID恢复与私有输出收取，新增独立原创profile和输入校验。禁止填假视频、空视频、借用素材、伪造motion/source_review。

平台账本采用 `CreditTransaction.related_video_job_id` 和 `refund_of_transaction_id` 的同owner类型化外键；保留原 `related_job_id → GenerationJob`。独立新增一张 `VideoCallSettlement` 当前事实表，保存平台结算状态、累计金额、扣退指针与revision。它不替代流水、不重新计算价格、不修改现行扣退金额算法。单独表比往JSON再塞revision多一个模型，但能把事实字段、同owner外键和版本约束放在数据库中，避免任务心跳/输出修改误写结算版本。

| 方案 | 收益 | 代价与风险 | 决定 |
| --- | --- | --- | --- |
| 可空source + 显式模式 | 保留VideoJob ID、队列、名额、恢复与查询；一个收费状态机 | 必须逐项收窄旧source读路径，旧worker不能处理新模式 | 推荐；新增分支默认关闭 |
| 独立OriginalVideoJob模型 | 旧source类型不变；模式结构天然隔离 | permit目前绑定job_id，需跨模型归属；新队列、额度计数、恢复、下载、费用/列表均需双实现或先抽公共执行层 | 不推荐首版；只有未来生命周期确实不同才另立架构卡 |

拆为两张后续源码卡：先做账本持久化与离线迁移验证，再做原创输入/profile/执行。它们可以共享schema设计审查，但不能因原创外部验证未完成而阻塞已获准的账本离线工作。本轮没有授权这两张源码卡，也不授权生产迁移。

## 2. 已核实的本地约束

- `apps/web/prisma/schema.prisma`：VideoJob.source_asset_id与source_asset关系均必填；VideoTemplate/VideoTemplateVersion另有source字段，不能一起改空。CreditTransaction.related_job_id只关联GenerationJob，现有索引为user/created_at和api_key/created_at。
- `apps/web/lib/video-calls/service.ts::acceptVideoCall`：先锁User，再按确定call ID判重，扣款后创建VideoJob，source来自call.motion.asset_id。新增立即校验的视频外键会与当前“先扣后建任务”顺序冲突，后续必须调整事务内写入顺序，见§5。
- `apps/web/lib/credits.ts`：videoCallLedgerId是SHA(userId, callId)派生，不能反向解析；消费/退款使用用户行锁和确定ID。退款归还原扣款的api_key_id额度；本设计保持此逻辑。现有refund使用Math.min限制，不在本任务更改；当前产品调用为全额退款。
- `apps/web/lib/video/direct/store.ts`：退款与任务JSON更新在事务中；锁序为需要退款时User → VideoPermitAccount → VideoJob。任务revision是执行CAS，不能当平台结算revision。旧 `video-calls/processor.ts` 也有退款写点，正式模式不能因此重新启用旧执行器。
- `apps/web/lib/billing/orders.ts::getBilling`：RepeatableRead读取最近20条流水；现有选择字段没有视频关联。20条限制不能作为任务是否扣费的依据。
- `video-calls/contract.ts`、`assets.ts`和`direct/production-factory.ts`：强制motion、下载/探测动作源、上传motion.mp4。现有profile的VIDEO输入不能被“optional”补丁改造成原创。
- `video/execution-policy.ts`：正式执行识别固定backend、singleCall.version=1、generationMode=single_call；新模式必须进入明确白名单，不能让所有未知version默认可执行。

派单所称“33处”是早先核对口径。本次在 `apps/web/lib/video` 与 `apps/web/lib/video-calls` 用 `rg -n source_asset_id` 得到30个匹配行、用 `rg -n -o source_asset_id` 得到41个字面出现；包括模板DTO、参数与同一行多次引用，不等于41处都要修改。schema与HTTP/MCP另列，避免用不同统计口径遗漏读路径。

### 2.1 source逐文件处置

以下均相对项目根；后续按函数和类型定位，行号会随并行客户投影交付变化。

| 当前文件 | source使用与后续处置 |
| --- | --- |
| apps/web/prisma/schema.prisma | 只改VideoJob的source字段/关系；模板模型保持必填 |
| apps/web/lib/video-calls/service.ts | 唯一正式单次创建点：参考分支用motion，原创分支明确null；同事务写模式 |
| apps/web/lib/video/backend-runtime/preparation.ts | PreparedJobView仍表示参考制作；入口先收窄reference_video及非空source，不把旧摘要默认算法改掉 |
| apps/web/lib/video/backend-runtime/prisma-runtime.ts | 校验旧prepared job时拒绝original_images；保持已有prepared摘要和源ID校验 |
| apps/web/lib/video/job-quota.ts | 旧draft输入source仍必填；正式停用门禁保留；不增加原创旧入口 |
| apps/web/lib/video/processor.ts | 旧处理器在查源前要求reference_video且非空；缺源结构化拒绝，绝不传undefined到Prisma过滤条件 |
| apps/web/lib/video/sixref-processor.ts | 同上；不能误将原创当六参考复刻 |
| apps/web/lib/video/template-service.ts | save的初查与锁内重读都先拒绝single_call/original/null，再计算源SHA；list/get来自模板自身必填字段，保持 |
| apps/web/lib/video/template-recipe.ts | 模板输入/recipe继续要求string；只接受已收窄的参考任务，禁止用空串过类型 |
| apps/web/lib/video/template-contracts.ts | 模板DTO的source继续string；与本轮客户delivery增量合并时不误改模板语义 |
| apps/web/lib/video/template-http.ts | 模板筛选source可选本来就是查询参数可选；不意味着模板来源可空，保持 |
| apps/web/app/api/v1/video-jobs/route.ts | 旧create source解析仍必填，正式写入口继续关闭 |
| apps/web/app/api/videos/projects/route.ts | 旧网页draft同上 |
| apps/web/lib/mcp-tools.ts | 旧create_video_job的source必填、模板查询可选均不变；不借旧工具偷偷开原创 |

另需审查不直接拼写source_asset_id的通路：`video/repository.ts` 的source_url、`video/types.ts` 的SingleCall联合类型、`video/reference-inputs.ts` 的旧generationMode解析、`video/direct/delivery.ts` 和各media入口。原创source媒体返回404或明确不存在；公开motion_asset为null，不生成无效source URL。旧generationMode解析器继续拒绝不属于旧整片的模式；单次必须先分流。

## 3. 原创输入、身份与执行

### 3.1 明确合同，不改变旧请求摘要

保留既有无mode的输入为参考动作v1，保持其parse输出、inputDigest和callIdentity逐字节算法。新增输入 `input_contract:"video-call-input@2", mode:"original_images"`，本地持久 `singleCall.version=2`。version=2是经过严格判别的联合类型，不是把v1.motion改成可选后到处非空断言。source_mode是数据库分支，input_contract是输入协议，两者必须匹配。

原创输入白名单：上述两个判别字段、request_id、reference_assets、prompt、duration、max_credits，以及明确版本的 `review_binding`。review_binding只包含已审计划/脚本revision、计划摘要、冻结输入摘要等安全标识；不把内部完整script、来源文档或客户端trusted=true发给供应商。平台只验证绑定形状和本次输入一致性，不能自称替专家验证创意质量。图片内容身份必须以服务器读入的字节SHA为准。参考顺序、角色/label、prompt、时长、mode、input_contract和review_binding均进入v2规范化摘要；字段顺序规范固定并用黄金样例测试。

摘要分层以避免自引用：review_binding.frozen_input_digest针对mode、输入协议、prompt、时长及按顺序的图片asset_id/真实SHA/角色/label，明确排除review_binding、request_id、max_credits；平台读入图片后重新计算验证。最终v2 input_digest再包含规范化完整请求（含request_id、max_credits、整个review_binding）及冻结图片身份。preview必须能返回前一层摘要供专家审阅；本地计划摘要与平台摘要是两个有域分隔的身份，不能直接假定相等。相同request重放先用原记录的冻结图片身份计算请求一致性，不为了找回旧记录再次读取可能已变化的上传源；新受理才读取当前资产并冻结。

首版产品策略建议固定**3张真实且已授权的有序图片**，不用None、重复图片或自动补图凑数；不足3张预检拒绝。角色可由已审脚本决定，product_asset_id继续填第一张真实参考图作为现有中性兼容指针，不能伪称首图一定是产品；权威语义是有序references。首版时长只开放5/6/8秒，尺寸/比例由独立profile固定，像素尺寸须符合32步进。它们是平台收窄策略，不是公开页面对真实输出的承诺；能力必须等实际核验后再开放。

callIdentity仍为同owner + request_id，**不把mode加进call ID以绕过旧键冲突**。同request跨模式、换图、顺序、prompt、审阅revision或费用上限不同：409，不新建、不扣款。模式包含在输入/配置/报价/就绪摘要中；真正新修订必须显式新request_id、新授权和新QA，不复用原ID。

### 3.2 profile及恢复门禁

候选profile依据已存公开核对中的3图+prompt应用，只引用已允许的公开输入结构和第一方后端契约，不复制个人media_tools实现。原文证据记录了4/19/20.image、6.aspect_ratio/duration_seconds/height/width、7.prompt；节点类型、枚举、输出位置、账户权限必须在将来获准环境用认证只读接口再次核对。公开页面无VIDEO不证明商业授权、账号可用、实际费用或实际成片。

新增原创backend/profile ID、配置摘要、价格配置键、启用键、账户能力 `original_images` 和就绪标识；默认关闭。现有reference模式心跳不能证明原创就绪，未配置不能回落旧profile或参考模式。保持统一worker队列/名额状态机，但runtime按已冻结mode/profile分派；只扩大枚举中的已实现组合。每次付费claim锁内复核mode、quote、配置、已冻结图片、审阅绑定和授权；所有本地文件IO及上游上传仍在数据库事务外。

prepare只读取并验证3张图片及prompt，没有motion下载、音轨校验、伪造sourceDuration或motion上传。preparedDigest、DirectBinding及permit能力绑定mode和profile；配置变化后新提交停止，原已受理任务仍可使用冻结原身份和原认证查询，不因新profile漂移要求重提。未识别模式只manual_review。

原ID恢复沿用同callId、attemptId=`callId:0:0`、原账户、原application/mapping/configuration、原inputDigest、原taskId。已确认受理才可查询/收取；仅有提交意图或未知受理不得submit，不增加attempt，不切换账户，不扣第二笔，不凭未找到输出退款。原profile查询端需要显式支持历史冻结身份；不能用当前配置重建旧task请求。恢复不依赖source存在，因原创本就没有source。

输出仍为 `generated_clip/pending_local_review`，哈希、尺寸、时长、mime、size来自收取的真实媒体；声轨/帧率未知则null，不能从输入推断。原始供应商链接/身份/成本继续隐藏。单段素材成功不等于脚本剪辑成片或商业验收。

## 4. 最小schema与精确后续文件清单

### 4.1 持久模型

| 模型 | 建议增量 | 约束目的 |
| --- | --- | --- |
| VideoJob | source_asset_id String?；source_asset VideoAsset?；source_mode String @default("reference_video")；@@unique([user_id,id])；反向video_transactions、settlement关系 | 历史保持；模式/source组合CHECK；owner可作为复合FK目标 |
| CreditTransaction | related_video_job_id String?；refund_of_transaction_id String?；关联VideoJob及自身退款原交易；@@unique([user_id,related_video_job_id,id])；@@unique([user_id,related_video_job_id,type]) | 类型化可查询；一个视频当前最多一扣一退；历史null不冲突 |
| VideoCallSettlement（新） | video_job_id为主键；user_id；revision Int；billing_mode String?；state String；charged/refunded Int?；debit_id/refund_id String?；created_at/updated_at | 独立事实版本，同owner同call扣退指针；unknown金额null |

`net`不另存，known时按charged-refunded计算。receipt ID用固定域 `lampstage-platform-receipt@1` + userId + videoJobId派生SHA，前缀pbr_；不依赖taskId/API Key/模式/时间，轮换Key与恢复不变。库内主键直接使用video_job_id，免重复保存派生ID。Prisma复合关系使用本表user_id + related_video_job_id（或video_job_id）映射复合键；CHECK在迁移SQL中显式维护，Prisma声明不能替代它。所有金额与已有Int一致，不引入浮点。

### 4.2 文件授权候选（后续源码卡必须复核并逐一批准）

**账本专项：**

- 修改 `apps/web/prisma/schema.prisma`；新增 `apps/web/prisma/migrations/<审定时间戳>_video_source_and_settlement/migration.sql`（这里只给命名模式，本轮不创建目录）。Prisma客户端用项目已有生成命令生成，不手改生成产物、不安装新版本。
- 修改 `apps/web/lib/credits.ts`：仅视频扣退的关联字段、幂等交叉核验与调用顺序适配；余额/Key额度/金额算法保持。
- 新增 `apps/web/lib/video-calls/settlement.ts`：纯投影、owner查询、事务写入/CAS与历史核对；新增 `apps/web/lib/billing/associations.ts`：有限列表关联。
- 修改 `apps/web/lib/video-calls/service.ts`、`apps/web/lib/video/direct/store.ts`：原子写入settlement。旧 `apps/web/lib/video-calls/processor.ts` 仅保持legacy-test退款一致性，不放入正式运行；若不纳入授权则必须阻断新版库上的该旧测试写路径，不能留下活跃旧writer。
- 修改 `apps/web/lib/billing/orders.ts`、`apps/web/lib/billing/contract.ts`；`apps/web/lib/video-calls/public-projection.ts`/`service.ts`接入回执。客户投影文件须等本轮主窗口交付冻结后再改。
- `apps/web/app/api/account/billing/route.ts`、`apps/web/app/api/my/credits/route.ts`、`apps/web/app/api/v1/account/usage/route.ts`只在专项卡明确是否扩展响应后纳入；不因有新表让所有旧API自动多返回字段。账户流水第一阶段只改已有billing出口。
- 新增 `apps/web/scripts/tests/video-settlement-postgres.test.ts`、`video-billing-associations.test.ts`、`video-settlement-contract.test.ts`；修改现有 `video-call-ledger.test.ts`、`video-call-postgres.test.ts`、`video-direct-pool-postgres.test.ts`中相关断言及DDL。

**原创专项：**

- 修改 `apps/web/lib/video-calls/{contract,assets,service,public-projection}.ts`、`apps/web/lib/video/types.ts`，新增 `apps/web/lib/video-calls/original-contract.ts`；按§2.1守卫 `video/{processor,sixref-processor,template-service}.ts`、`video/backend-runtime/{preparation,prisma-runtime}.ts`。旧模板recipe/DTO保持必填；若类型收窄足够不必改其源码。
- 修改 `apps/web/lib/video/direct/{contracts,store,processor,production-factory,production-config,production-transport,route}.ts`；新增 `apps/web/lib/video/direct/original-profile.ts`。保留 `production-profile.ts` 旧模式映射与摘要；共享传输只接受服务器选择的显式profile，不允许客户传app/node ID。
- 修改 `apps/web/lib/video/execution-policy.ts`、`apps/web/scripts/video-worker-direct.ts`及必要 `video/{repository,queue-scheduler}.ts`；扩展同一领取/过期扫描/CAS范围，不能仅在HTTP支持。
- 单次 `app/api/v1/video-calls/route.ts`、`preview/route.ts`、`[id]/route.ts`、`[id]/reconcile/route.ts`仅在调用签名/输入错误投影需要时改；`[id]/output/route.ts`、`app/api/account/video-jobs/[id]/media/route.ts`、`video/direct/delivery.ts`和`video/delivery-service.ts`必须做模式与原身份兼容回归，不额外绕过已有单次输出校验。
- 新增 `apps/web/scripts/tests/video-original-contract.test.ts`、`video-original-profile.test.ts`、`video-original-postgres.test.ts`、`video-original-recovery.test.ts`；扩展已有 `video-direct-production.test.ts`、`video-formal-postgres.test.ts`。
- 同步DDL来源：`apps/web/scripts/tests/helpers/direct-postgres.ts`、`helpers/isolated-video-postgres.ts`、`video-call-postgres.test.ts`；只读定位到 `image-references-postgres.test.ts`还有CreditTransaction手写DDL，若新客户端默认select触及新列则同步。`recharge-postgres.test.ts`同理；不能为过编译修改无关断言。

以上是精确路径清单，不是本轮可写清单。内部成本模型不混入这次最小平台迁移，见§8。

## 5. 结算事实、并发与读取

### 5.1 同事务写入顺序

新受理保持User行锁 → 查询同owner确定call ID → 重放/冲突判定 → 当前准入/额度校验。新建时在**同一事务**先建VideoJob（冻结输入、模式及临时billing初值，但事务外不可见），再调用原扣款函数写真实流水，最后把现有SingleCall.billing及VideoCallSettlement写为最终一致快照。任一失败整事务回滚；没有排队可见窗口、孤立扣款或库外worker启动。不能靠删除FK避开顺序问题。

standard实际扣款：settlement revision=1、state=charged、charged为实际金额、refunded=0、debit_id为原确定ID。服务端免扣：revision=1、state=no_charge、billing_mode=internal_test、0/0、指针null，不造0额流水。免扣资格冻结自该受理事务锁内账户策略；以后用户资格变化不能改旧回执。

确认失败退款沿用现有User → PermitAccount → VideoJob顺序，在同一事务内锁/检查现有settlement，调用原退款函数、保存原api_key_id关联和refund_of、更新SingleCall.billing、settlement revision+1、任务状态及permit释放。追加顺序settlement在VideoJob锁之后；其他结算writer也遵守User → VideoJob → settlement（需要账号池时把其锁置于VideoJob前），防死锁。无供应商/文件IO入事务。

结算revision仅在事实tuple `(billing_mode,state,charged,refunded,debit_id,refund_id)`改变时递增；相同tuple重入不递增。任务heartbeat/lease/输出下载/GET/reconcile排队/内部成本修订均不改它。更新用 `WHERE video_job_id,user_id,revision=expected` 的CAS；count!=1回滚再重读，禁止盲目覆盖，Int溢出失败关闭。首次插入依赖主键唯一；撞唯一键后事务回滚，重新验证已有事实，不吞冲突。

原ledger ID算法保持不变；新版幂等分支同时验证owner、类型、金额、related_video_job_id和refund_of。退款必须同owner同VideoJob、唯一consume、原api_key_id相同、原扣款负数、退款金额与现行函数结果匹配。数据库负责owner/存在/唯一/符号，业务负责consume/refund类型对应、相同api_key_id、JSON金额及退款原金额一致。关系字段不能当作金额真相。

当前产品只支持一次全额退款；若历史Math.min结果导致部分退款，已有金额原样保留，新receipt为unknown，不自动补退或改成refunded。未来部分退款须另扩状态和多退款索引，不能在现有唯一索引下静默支持。

新版writer遇到历史任务尚无settlement时，不把“查不到表行”当成可以再次扣款。只在同一既定锁序下先按§5.3核对并关联原扣退事实，再执行已获授权的原终态退款并保存首个一致快照；可直接形成refunded revision=1，不能虚构曾发布charged revision=1。证据冲突则整事务失败并进入核查，不做新金额动作；原记录、原ID和原账本保留。

### 5.2 有界同owner查询

调用GET先 `VideoJob WHERE id=:id AND user_id=:owner`，未命中404。随后在同一RepeatableRead快照读取该owner/call的settlement和由类型索引定位的最多2条ledger；不得单独findUnique视频后再在内存“授权”。核对冻结JSON、确定性ledger ID、指针、金额、状态；新旧billing字段来自同一核验快照，不能一边读JSON一边读新版本退款。

账户列表仍先取同owner最近20条；新增列用select白名单读取。收集至多20个video ID、20个image ID以及20个原扣款ID，分别 `WHERE user_id=:owner AND id IN (...)` 批量读取；settlement/视频相关ledger都带owner和上述有限ID集合。不要逐笔做全库JSON搜索，不解析note，不用SHA逆查。现有 `(user_id,created_at)`可服务限量排序；建议同批加 `(user_id,created_at,id)`支持稳定游标；请求页大小最大50，未知或非法游标拒绝。

typed video linkage校验成功：single_call判别有效则video_call，其他合法视频任务则video_job；图像/充值沿既有owner关联；双关联、缺任务或不匹配为unknown、所有对象ID为null。grant/manual_adjustment无关联为none。refund_of只在原consume同owner同关联且金额/Key归属核验后公开。公开字段不含note、api_key_id、内部profile/账号/taskId/成本。

按call_id/request_id过滤未来如开放，必须先owner定位call，再按typed索引查账本；不从最近20条反推“免费”。GET不写回填，不改变任务或财务状态。

### 5.3 历史unknown与稳定revision

历史无settlement：返回 `billing_receipt:null, billing_receipt_status:"unavailable"`，直到授权核对事务持久化首个版本。不构造receipt ID/revision/state事实，也不生成revision=0占位回执；null只表示新版回执不可用，本身不是一个结算版本。旧billing保留既有兼容合同，不把它冒充新版已核验结算，客户端不能据此自动核销。不能依据当前credits_unlimited、页面没有记录、供应商失败或缺字段认定0。

后续单独授权的历史核对器，只接收明确owner及call ID清单，分批最多100个，按确定性debit/refund ID精确查询；交叉核验SingleCall.billing、原request身份、ledger类型/金额/api_key及现有image关联。已核实后仅补typed关联与首个settlement，同事务；不改ledger.id/amount/created_at/api_key_id、余额/Key额度、任务ID/状态或旧输入摘要。默认不处理无明确call证据的流水。无法核实保持unknown；同一历史JSON找出多个候选、半退、串owner或缺原扣款不得猜测。运行期间所有新writer版本必须一致，锁住原User/VideoJob后再核对。

持久unknown事实（人工核对确认仍不完整）可保存revision=1、金额null；后续证据确认才在事务中变为known并增加revision。客户按receipt ID+revision幂等更新累计净额，不能将每次快照相加；unknown不能释放未核实预留。

**需01审定的B02小补充：** 无持久版本与已发布版本完整性异常均返回 `billing_receipt:null, billing_receipt_status:"unavailable"`，但二者核对路径不同。前者只能由授权核对事务持久首版；后者不能在相同revision把金额或state换成unknown，也不能在GET发明新revision，只有独立修复事务能写一个更高revision的unknown事实。旧billing保留既有兼容合同，不将其升级为新版结算事实；调用状态和原ID恢复仍可读，客户端停止自动结算并标待核对。B02§6.1的“历史不一致→unknown”必须经授权核对事务持久化后才成为可发布的unknown回执，不能由GET临时构造。若不接受可空receipt，实施前必须另定等价的不制造版本、不改同revision事实合同，不可默默降级。持久unknown记录中未知billing_mode的null同样需纳入类型合同。

## 6. 迁移SQL草案（仅文本，不得在现有环境执行）

以下一次性PostgreSQL草案以当前schema为基线。正式迁移前必须比对实际数据库/Prisma迁移历史、约束名及数据量；本轮没有这些证据。普通CREATE INDEX会锁表，不能直接作为生产在线迁移方案。生产应用、备份/窗口/锁超时/发布由另卡处理；不使用当前DATABASE_URL。

```sql
BEGIN;

ALTER TABLE "VideoJob"
  ALTER COLUMN "source_asset_id" DROP NOT NULL,
  ADD COLUMN "source_mode" TEXT NOT NULL DEFAULT 'reference_video';
ALTER TABLE "VideoJob" ADD CONSTRAINT "VideoJob_source_mode_check" CHECK (
  ("source_mode" = 'reference_video' AND "source_asset_id" IS NOT NULL) OR
  ("source_mode" = 'original_images' AND "source_asset_id" IS NULL)
);
ALTER TABLE "VideoJob" ADD CONSTRAINT "VideoJob_user_id_id_key"
  UNIQUE ("user_id", "id");

ALTER TABLE "CreditTransaction"
  ADD COLUMN "related_video_job_id" TEXT,
  ADD COLUMN "refund_of_transaction_id" TEXT;
ALTER TABLE "CreditTransaction" ADD CONSTRAINT "CreditTransaction_video_shape_check" CHECK (
  ("related_video_job_id" IS NULL AND "refund_of_transaction_id" IS NULL) OR
  ("related_video_job_id" IS NOT NULL AND "related_job_id" IS NULL AND (
    ("type" = 'consume' AND "amount" < 0 AND "refund_of_transaction_id" IS NULL) OR
    ("type" = 'refund' AND "amount" > 0 AND "refund_of_transaction_id" IS NOT NULL)
  ))
);
ALTER TABLE "CreditTransaction" ADD CONSTRAINT "CreditTransaction_video_owner_fk"
  FOREIGN KEY ("user_id", "related_video_job_id")
  REFERENCES "VideoJob" ("user_id", "id") ON DELETE NO ACTION;
ALTER TABLE "CreditTransaction" ADD CONSTRAINT "CreditTransaction_video_identity_key"
  UNIQUE ("user_id", "related_video_job_id", "id");
ALTER TABLE "CreditTransaction" ADD CONSTRAINT "CreditTransaction_video_type_key"
  UNIQUE ("user_id", "related_video_job_id", "type");
ALTER TABLE "CreditTransaction" ADD CONSTRAINT "CreditTransaction_video_refund_fk"
  FOREIGN KEY ("user_id", "related_video_job_id", "refund_of_transaction_id")
  REFERENCES "CreditTransaction" ("user_id", "related_video_job_id", "id")
  ON DELETE NO ACTION;
CREATE INDEX "CreditTransaction_user_created_id_idx"
  ON "CreditTransaction" ("user_id", "created_at", "id");

CREATE TABLE "VideoCallSettlement" (
  "video_job_id" TEXT PRIMARY KEY,
  "user_id" TEXT NOT NULL,
  "revision" INTEGER NOT NULL CHECK ("revision" > 0),
  "billing_mode" TEXT,
  "state" TEXT NOT NULL,
  "charged" INTEGER,
  "refunded" INTEGER,
  "debit_id" TEXT,
  "refund_id" TEXT,
  "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updated_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "VideoCallSettlement_owner_fk"
    FOREIGN KEY ("user_id", "video_job_id")
    REFERENCES "VideoJob" ("user_id", "id") ON DELETE NO ACTION,
  CONSTRAINT "VideoCallSettlement_debit_fk"
    FOREIGN KEY ("user_id", "video_job_id", "debit_id")
    REFERENCES "CreditTransaction" ("user_id", "related_video_job_id", "id")
    ON DELETE NO ACTION,
  CONSTRAINT "VideoCallSettlement_refund_fk"
    FOREIGN KEY ("user_id", "video_job_id", "refund_id")
    REFERENCES "CreditTransaction" ("user_id", "related_video_job_id", "id")
    ON DELETE NO ACTION,
  CONSTRAINT "VideoCallSettlement_mode_check" CHECK (
    "billing_mode" IS NULL OR "billing_mode" IN ('standard', 'internal_test')
  ),
  CONSTRAINT "VideoCallSettlement_facts_check" CHECK (
    ("state" = 'unknown' AND "charged" IS NULL AND "refunded" IS NULL
      AND "debit_id" IS NULL AND "refund_id" IS NULL) OR
    ("state" = 'no_charge' AND "billing_mode" IS NOT NULL
      AND "billing_mode" = 'internal_test'
      AND "charged" IS NOT NULL AND "charged" = 0
      AND "refunded" IS NOT NULL AND "refunded" = 0
      AND "debit_id" IS NULL AND "refund_id" IS NULL) OR
    ("state" = 'charged' AND "billing_mode" IS NOT NULL
      AND "billing_mode" = 'standard'
      AND "charged" IS NOT NULL AND "charged" > 0
      AND "refunded" IS NOT NULL AND "refunded" = 0
      AND "debit_id" IS NOT NULL AND "refund_id" IS NULL) OR
    ("state" = 'refunded' AND "billing_mode" IS NOT NULL
      AND "billing_mode" = 'standard'
      AND "charged" IS NOT NULL AND "charged" > 0
      AND "refunded" IS NOT NULL AND "refunded" = "charged"
      AND "debit_id" IS NOT NULL AND "refund_id" IS NOT NULL
      AND "debit_id" <> "refund_id")
  )
);
CREATE INDEX "VideoCallSettlement_user_job_idx"
  ON "VideoCallSettlement" ("user_id", "video_job_id");
COMMIT;
```

CHECK显式写IS NOT NULL，避免PostgreSQL把UNKNOWN当作通过。数据库FK不验证ledger的consume/refund角色或api_key相等；这些必须由§5事务helper核验并用负向集成测试证明。新表保存的是当前快照，金额来源仍是不可变ledger；不允许通用PATCH更新settlement或账本金额。updated_at在每次真正事实更新时由Prisma/服务端写入，不作revision。

SQL没有历史UPDATE、没有0额INSERT、没有成本表；旧ledger的新列全null，原图像FK及原source FK保留。source的属主继续由已有资产服务按user_id验证，本迁移没有声称修复所有历史source跨owner约束。新视频账本FK强制同owner，视频资产的跨owner负向验证仍必测。

### 6.1 一次性测试库DDL草案

后续专项先用已有嵌入PostgreSQL二进制、新随机ASCII临时目录、127.0.0.1随机端口、显式datasourceUrl；进程环境不继承DATABASE_URL，不加载dotenv，不打印测试口令。不下载二进制、不启动worker。下面最小基线只测SQL约束；在新空库执行后，再把§6草案逐句应用。业务集成另用既有direct-postgres完整DDL同步新字段，不能把极简表传给全Prisma默认select冒充通过。

```sql
CREATE TYPE "CreditTxType" AS ENUM ('grant','consume','refund','manual_adjustment');
CREATE TABLE "User" ("id" TEXT PRIMARY KEY);
CREATE TABLE "VideoAsset" (
  "id" TEXT PRIMARY KEY, "user_id" TEXT NOT NULL REFERENCES "User"("id")
);
CREATE TABLE "GenerationJob" (
  "id" TEXT PRIMARY KEY, "user_id" TEXT NOT NULL REFERENCES "User"("id")
);
CREATE TABLE "VideoJob" (
  "id" TEXT PRIMARY KEY, "user_id" TEXT NOT NULL REFERENCES "User"("id"),
  "source_asset_id" TEXT NOT NULL REFERENCES "VideoAsset"("id")
);
CREATE TABLE "CreditTransaction" (
  "id" TEXT PRIMARY KEY, "user_id" TEXT NOT NULL REFERENCES "User"("id"),
  "type" "CreditTxType" NOT NULL, "amount" INTEGER NOT NULL,
  "related_job_id" TEXT REFERENCES "GenerationJob"("id"),
  "note" TEXT, "api_key_id" TEXT,
  "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP
);
INSERT INTO "User" VALUES ('fixture_owner'), ('fixture_other');
INSERT INTO "VideoAsset" VALUES ('fixture_source','fixture_owner');
INSERT INTO "VideoJob" VALUES ('fixture_legacy','fixture_owner','fixture_source');
```

SQL执行器分别断言每条DDL返回成功；违规样例每次独立事务/savepoint，断言23503（外键）、23505（唯一）、23514（CHECK），而非只看终局rollback成功。迁移前后比较旧行ID/source/金额/时间摘要；不执行上游调用。

## 7. 兼容、发布顺序与回滚

推荐顺序：冻结写入版本 → 独立库SQL/Prisma validate与generate → 第一方回归 → 专项审批后的扩展schema → 发布能识别新列且原创关闭的新web/worker → 完成全部费用writer切换与离线证据 → 另批认证只读与有限真实验收 → 最后明确打开原创。此处仅描述后续顺序，不执行生产或真实验证。

旧数据自动获得reference_video，source ID不变；无settlement时新版回执为null/unavailable，不生成结算版本。旧JSON输入摘要、callIdentity、ledger ID、request_id、输出私有key都不改。原参考合同保持原摘要。新的可空类型必须消除Prisma `id: undefined`的宽查询，不能用 `!` 或 `?? ''`掩盖；原片/模板入口明确拒绝不适用类型。旧客户端不支持原创mode时保守只读现有安全字段，不把motion_asset=null转为新提交授权。

迁移之后尚无原创/新费用写入时：可以停写后验证表空、新关联全null，再回滚新增表、关联列/索引及mode列；恢复source NOT NULL前必须确认所有行source非空。回滚SQL方向如下，**只能在上述空增量条件成立时由后续卡生成并测试完整命令**：先drop settlement及其FK，再drop ledger新FK/约束/索引和两列，再dropVideoJob模式CHECK/复合唯一，检查source非空后SET NOT NULL，最后drop source_mode。保留原source FK。

已有原创行、typed关联、settlement或对外发布revision之后，禁止物理降级/删列/删记录/造source填坑。使用兼容新版代码的功能回滚：关闭新受理，保留新schema及已发布回执，原ID只读查询/原身份恢复，缺能力进入manual_review；修复后前滚。旧二进制可能不能读取null source或更新新结算，不能随意回退旧worker。已知费用必须保留，不能用数据库回滚撤销真实扣退。

新FK采用NO ACTION，防删任务顺便丢账。已有User级删除原有级联语义须在独立库完整schema下验证；不在本规格偷偷改变账户删除/保留策略。若既有删除路径被阻断，保持账本并另报，不用CASCADE修成自动删账。

## 8. 内部供应商成本独立设计边界

平台Settlement不含provider、taskId、actual、estimated、单位转换、凭据引用。新客户回执的revision不因内部账单更新而变化。客户旧supplier_cost仍null/unknown占位；管理员使用普通Key/网页也只有客户投影。

B03后续独立成本模型建议 `ProviderCostItem`（稳定费用项身份）+ `ProviderCostRevision`（追加修订）。费用项主键从owner、VideoJob、attempt、call_kind、item_index确定，**发送前**与提交意图/permit同事务创建unknown占位；不是从后到taskId生成主键。唯一键为(owner,job,attempt,kind,item_index)，另在非空taskId上建立(provider,provider_account_id,provider_task_id,item_kind,item_index)唯一索引。item_kind/index必须是服务器枚举和固定顺序，不能由导入方随意改序绕过同任务唯一性。

原task身份后到只补已有费用项；冲突人工核查，不新建第二项。revision表唯一(cost_item_id,revision)，同来源证据摘要唯一并验证事实一致，CAS expected_revision；相同证据/相同金额幂等，相同证据不同金额拒绝；迟到旧revision不覆盖新值。decimal/受限十进制字符串保存真实单位与charged/refunded/net，估计和实际分列，不把历史快照求和。actual=0必须有账单依据，任务失败也可能正成本。

这两张表的精确字段、精度/单位范围、证据保管/审计、管理员CSRF/Origin与CSV列映射需B03专项审定，**不包含在§6迁移**。不要先建立一个普通Key可读成本API。只允许独立管理员会话核查，private/no-store，不接收客户端audience提权。密钥、原始响应、签名素材URL、prompt不进成本表/审计。内部核账不会触发平台扣退、恢复生成或释放客户预算；历史私有RH预留只按B02§7.3受控核销，不迁移为客户Token。

## 9. 可执行测试计划（本轮未运行）

测试均在下一张明确授权卡执行。已有TS运行器、Prisma与嵌入PG足够；不安装依赖，不使用真实媒体/Key/数据库。为副作用适配器注入本地fake并记录submit/upload/query/collect计数，外网默认拒绝；真实服务认证/费用/输出不属于这些测试的证明范围。

| 编号 / 层 | 操作 | 必须断言 |
| --- | --- | --- |
| S1 / SQL | 最小基线→迁移→旧记录读取 | 旧source/ID不变，默认reference_video；原图像流水仍可插；历史结算不伪造 |
| S2 / SQL | 原创null、参考nonnull及相反组合 | 前两者成功，反向组合/未知mode均23514；原创填假source仍拒绝 |
| S3 / SQL | 别人job的ledger、串call退款/settlement、重复consume/refund、双image+video关联 | 分别23503/23505/23514；null关联旧账本不限一笔；CHECK null漏洞被拒 |
| S4 / SQL+Prisma | 完整测试DDL与客户端生成一致 | 新关系可select；旧手写DDL不缺列；先建job再扣款有效，先扣关联不存在job失败 |
| T1 / 受理事务 | 同owner同request20个并发请求，两个API Key | 一个VideoJob/consume/settlement；revision=1；余额只减一次，原接受Key只记一次；重放不改Key归属 |
| T2 / 身份 | 同request跨mode/输入/顺序/脚本revision，另owner同request | 本owner冲突409且无新扣款；另owner独立；v1黄金摘要不变，v2模式必入摘要 |
| T3 / 回滚 | 在创建job、扣款、JSON写入、settlement插入、permit释放各点注入失败 | 整事务回滚；无孤立账、无半版receipt、无孤立排队；外部submit=0 |
| T4 / 退款并发 | 两worker重复确认同一终态，含失租CAS失败 | 最多一refund、原debit指针/Key归属一致；余额/Key只返一次；正常r1→r2，重入保持r2 |
| T5 / 稳定版本 | GET多次、heartbeat、只读poll、reconcile、完成收取、内部成本变更 | receipt ID/revision/事实tuple不变；observed_at可变；执行job.revision可以变化 |
| T6 / 同快照 | GET读取与退款事务并发 | 只能完整r1或r2，旧billing与新receipt一致，不能混合扣款与新refund指针 |
| T7 / 免扣 | 受理免扣，再更改账户策略；失败恢复 | 零流水、no_charge r1、0/0/0；后续资格/任务终态不改旧金额；非免扣0报价仍拒绝 |
| T8 / 历史 | 无typed、缺debit、JSON不符、半退、错误Key、仅note可猜、重复候选 | unknown/null，不补0、不改余额；显式owner+call核对成功才关联并持久r1；重复核对无新rev |
| T9 / 权限与有界 | 20条混合ledger、页面外旧call、他人过滤、10000条他人JSON诱饵 | 查询全带owner和有限ID/take，无JSON全扫；外页call凭原ID正确读账；他人404且无标识泄漏 |
| O1 / 原创合同 | 缺mode、缺图、4张图、跨owner图、同ID字节变更、无审阅绑定 | 结构化拒绝；不补/丢图；无需motion且不读取VIDEO；未知mode不被旧分支接受 |
| O2 / profile | 3图有序上传、prompt映射、假认证/映射漂移/错就绪 | 只有三张IMAGE、零motion上传；不复用参考模式心跳/价格；未核验时不受理/不扣款 |
| O3 / 原ID恢复 | 接受后中断，禁用新生成/更改新profile，再恢复 | 原taskId/attempt/账号不变；query/collect可按冻结身份执行；submit/upload新输入=0；ledger不新建 |
| O4 / 未知受理 | 仅提交意图、unknown含taskId、身份冲突、原认证不可用 | manual_review、不重投、不换账号、不凭空退费/释放未知permit |
| O5 / 旧读路径 | 原创经旧模板save、source媒体、旧prepare/processor | 安全拒绝/404；不存在id:undefined宽查询；参考历史模板及输出仍可读 |
| O6 / 输出 | 候选与singleCall出口、错SHA/错call绑定、缺文件 | 复用统一校验，不能candidate绕行；无伪造音轨/帧率；结果仍pending_local_review |
| R1 / 回滚 | 无新数据时逆迁移；有原创/settlement时请求物理降级 | 前者恢复旧NOT NULL且旧数据不变；后者拒绝并保留全部财务/原ID数据 |
| R2 / 隔离 | ordinary Key、admin使用普通API、internal_test账户 | 均无成本字段/原note/凭据或供应商身份；专用管理员成本入口另卡验证 |

执行命令候选（在apps/web，需源码卡批准后，使用已有本地二进制；这里不表示已运行）：

```powershell
& .\node_modules\.bin\tsc.cmd --noEmit
& .\node_modules\.bin\tsx.cmd --test scripts/tests/video-original-contract.test.ts scripts/tests/video-original-profile.test.ts scripts/tests/video-original-recovery.test.ts scripts/tests/video-settlement-contract.test.ts scripts/tests/video-billing-associations.test.ts
& .\node_modules\.bin\tsx.cmd --test scripts/tests/video-settlement-postgres.test.ts scripts/tests/video-original-postgres.test.ts scripts/tests/video-call-postgres.test.ts scripts/tests/video-direct-pool-postgres.test.ts scripts/tests/video-formal-postgres.test.ts
```

这些新文件当前不存在；测试命令不能在本轮直接执行。Prisma validate/generate由后续测试runner注入仅指向新临时库的URL并确保不自动加载环境文件，不用裸migrate deploy或db push。之后依授权的隔离runner执行第一方video相关全套；不执行含受限vendor尾部的 `npm run video:test`。保存真实stdout/退出码/新增失败断言/临时库启动关闭记录；通过数量按实际记录，不能用计划数量冒充。

## 10. 待审定事项与执行记录

需要01审定：选择nullable source方案；批准§4的源码/迁移草案范围；确认§5.3无持久结算版本与已发布receipt完整性异常统一采用null/unavailable、GET不得生成revision、旧billing保持兼容且不冒充新版结算的合同，以及持久unknown记录的未知billing_mode；原创首版3图、5/6/8秒收窄策略及独立关闭配置。它们是后续实现入口，不阻塞本设计交付。

尚缺外部事实：原创profile当前认证/账号权益、真实输出节点/唯一性/尺寸/声音、真实费用与商业使用条款；公开页面不替代这些证据。现有来源pending状态不因本设计变成清权；本设计不批准商用分发包、不宣称真实原创成片已完成。内部成本schema/核账写接口另由B03定范围。

本轮实际：阅读授权文档、当前第一方source/ledger/队列/profile/测试DDL；唯一新增业务交付为 `tasks/2026-10-25-original-video-and-ledger-spec.md`。未修改业务代码、schema、迁移、环境文件或客户投影；未启动worker/数据库、安装依赖、联网、付费、commit/push。未运行SQL、typecheck或业务测试；验证限文档结构、引用文件定位与设计自检。Hypit受限源码触碰：**否**。真实认证、费用、输出核验：**均未进行**。主窗口复读后验收，本文件不自标已完成。
