[实施卡：B03与B02b-R已冻结，01发送后执行]
# B04：原创图片输入的本地平台闭环

目标是让已审原创脚本通过明确图片模式走同一受理、账本、一次提交意图、原ID恢复及输出链；不伪造参考视频。依据原创与账本SPEC§2–4、§9 O1–O6及COORD-original-video-capability。01采纳可空VideoJob.source方案，不新造第二套任务/收费状态机；默认关闭，未认证/输出事实仍待外部验收。

B03/B02b-R已交付、01全文读报告与关键源并冻结259文件供05复验；两批尚未最终独立接受。05只用冻结源及固定生成客户端，因此本批可接续不同工作版本，不能覆盖原报告或删旧失败证据。03唯一写本卡业务范围，C06只改账户组件，D08/D09只读。

原创纯profile由独立原生子任务交付后01接管修正，已限定接受，详见COORD-original-profile-review.md。即日起将original-profile.ts与video-original-profile.test.ts交03独占接入；最终SHA分别da77b6539fe220eaa2f5c5d03309a0d164d3eef9dd3f9665c6befa343f972d9d、f0f3cc60a644948a6bba99bc9ac2430c9c23d0e19449281b1f9d20ecc3d85b05。7测试通过及两文件根类型检查零诊断；包含稀疏数组和完整数值步进网格修补，保留这些断言。不得以旧子任务初版覆盖。此profile不证明认证/实际输出或已经启用。

## 明确协议

原无mode参考v1的parse/inputDigest/callIdentity黄金字节不变。新`input_contract=video-call-input@2, mode=original_images`，singleCall.version=2判别联合；source_mode=original_images/source=null。同owner/request仍同call ID，跨mode/输入/审核/费用上限变化409，不能借mode换ID绕开幂等。新source_mode默认reference_video且非空，历史ID/外键保留。模板source继续必填。

v2须3张不同内容的已授权有序图片（JPEG/PNG/WebP现有限制）、已审prompt、5/6/8秒、max_credits及review_binding白名单。不能复制同图凑数、传motion/内部原始script/自选provider app/node。首图作为现有product_asset_id兼容指针仅是技术指针，不冒称语义一定是产品。图片角色/label按实际脚本绑定。

review_binding字段由03先写精确合同并交01/02同步：project/revision/script/plan安全摘要与不自引用的frozen_input_digest。preview须返回冻结真实服务器图片SHA、模式/提示词/时长的规范输入摘要供本地审核；最终digest包含请求及review。旧@1摘要不变。重放已有任务用已冻结原输入身份比较，不因上传源随后变化而生成新任务；新受理按当前字节验证。平台仅验证绑定和已认证资产，不伪称已进行语义创意审核。

01核A02a实际合同后明确：review_binding使用`version:1, project_id, revision_id, script_digest, plan_digest, frozen_input_digest`，project_id/revision_id均为当前@2计划的1–128位ASCII安全标识字符串。不能采用新文档初版的正整数revision冒充已有随机revision_id；未发布新v2可直接纠正，旧v1不变。三个digest仍小写64hex，冻结摘要不包含review_binding/request/max_credits，最终摘要按真实解析顺序固定。具体字节合同由03更新B04-1记录后供02消费。

## 运行与恢复

新增独立original-profile、backend/config/quote/enabled/capability与就绪摘要，缺配置无受理/扣款/上传。3 IMAGE+prompt+比例/时长/尺寸依据已保存官方匿名schema独立实现；不读/复制media_tools或上游实现，不把公开schema当认证。尺寸32步进并作为显式输出验收要求，不声称供应商真实承诺。默认关闭的配置仅代码声明，不写任何真实.env。

统一worker与permit队列：claim/sweep/CAS/heartbeat全部明确支持两个合法组合，未知mode/version拒绝；原参考心跳不能证明原创就绪。prepare原创不下载/探测/上传motion，不造source_duration。所有新提交锁内复核模式/配置/冻结输入/quote/授权；文件/上游IO在事务外。账本调用B03同一helper/结算版本，旧扣退算法不改。

已受理后的原ID恢复用冻结原app/mapping/input/account/attempt/task；关闭新原创或改变新profile仍可在原认证与合法存储条件下query/collect，禁止新upload/submit/attempt/换账号或二次扣款。unknown含ID、仅intent、身份冲突均manual_review；不可把无source当恢复失败后重投理由。

输出保持generated_clip/pending_local_review，复用已修B02b-R标记分类和统一singleCallDeliveryKey；完整哈希/产物参数来源真实保存，未知声音/fps仍null。媒体/交付source=null时显式无源，而不是id:undefined宽查或空串假源。旧模板/prepare/processor先收窄reference，原创拒绝旧入口，不复活受限执行链。

## 独占文件

03可修改apps/web/prisma/schema.prisma及新迁移20261025170000_video_original_source/migration.sql（source可空+source_mode约束）；仅新隔离库应用，已有账本迁移保持原字节。使用既有生成器离线生成客户端，报告时点与日志，绝不应用现有DB。

业务路径：lib/video-calls/{contract,assets,service,public-projection,public-status}.ts、新original-contract.ts；lib/video/types.ts；lib/video/direct/{contracts,store,processor,production-factory,production-config,production-transport,route,delivery}.ts、新original-profile.ts；lib/video/{execution-policy,repository,queue-scheduler,delivery-service}.ts、scripts/video-worker-direct.ts。旧source读守卫仅lib/video/{processor,sixref-processor,template-service}.ts、backend-runtime/{preparation,prisma-runtime}.ts必要窄化，不扩大旧执行能力。旧template-recipe/DTO保持非空结构。

01根据B03实际实现增补lib/video-calls/settlement.ts及lib/billing/associations.ts的模式判别/输入验证：verifiedSingleCall目前严格要求version=1且读取motion，必须改为受控v1/v2判别并调用各自既定摘要验证，保留同一receipt/账本算法。不能通过跳过verifiedSingleCall让原创取得回执；三图次序、角色、SHA与冻结输入/审核身份一并核验。新增原创正例及跨模式/破坏review绑定的receipt与账户关联负例。credits金额算法和B03迁移不改。

HTTP可为签名/判别/安全投影最小修改v1/video-calls/route.ts、preview/route.ts、[id]/{route,reconcile/route,output/route}.ts及account/video-jobs/[id]/media/route.ts。真实路径以目录中的route.ts命名为准，不能误建同名伪文件。全保持已有owner过滤和身份门禁。

01核实际空源调用后另批准scripts/video-preflight.ts在查VideoAsset前明确拒绝original/空source，以及lib/video-calls/processor.ts旧v1执行器的v2拒绝/类型收窄；只做最小守卫，不赋予旧执行器原创能力，不运行该会加载真实.env的preflight。S6跨批修正只允许scripts/tests/vendor-concealment.test.ts中未知单次stage的旧固定renderQueued期待改为本次明确安全通用值“处理中”；原供应商名称/内部任务号隐藏及历史内部任务号保留断言全部保留，并新增无品牌任意诊断也同一通用值的反例。不得恢复自由文本投射或削弱隐藏断言。

测试新video-original-contract/profile/postgres/recovery.test.ts，必要扩展video-direct-production、video-formal-postgres、video-call-delivery及B03 settlement/legacy正例。同步相关helpers/direct-postgres、isolated-video-postgres及本批实际用到的手写DDL；不能删旧断言或用非空断言/any掩盖null source。遇表外真实类型调用者先定位报01，不广泛重构。构建policy、组件/账户页、专家包由他方负责，本批不改。

01在C07跨批类型记录和实际调用核对后明确补足三条直接依赖范围：lib/video/account-pool.ts的VideoPoolCapability、lib/video/account-pool-store.ts的持久能力标签白名单可加入original_images；保留健康/unknown/冷却/并发与原单次选择全部门禁，原single_call账号不可凭旧标签自动获得原创资格。旧app/api/videos/projects/[id]/media/route.ts只增加原创/空source时404的最小保护，保持真正旧整片其余媒体行为；D09-R01整条旧项目拒绝仍按后续独立卡。禁止用类型any或空ID查询掩盖可空源。

## 验证出口

按O1–O6加参考v1黄金摘要、20并发同request、跨mode冲突0新扣款、免扣/退款receipt稳定、无原片误用入口与owner越权，真实新隔离PG验证新schema约束/旧行保留。FakeTransport显式计prepare/upload/query/collect/submit，原创三张IMAGE零VIDEO、停用新提交后只查原ID、unknown不投；无真实联网/Key/生成。合成媒体走真实本地探测/完整输出收取后仍待本地QA，不能把合成通过当真实模型成功。

交B04-original-platform.md及.codex-tmp/round07-B的基线/增量/SQL/实际输出/哈希；typecheck、相关事务与第一方回归无受限vendor尾部。01冻结给05并同步02精确原创公开合同，再接本地原创脚本流程。不得在此卡自行打开配置、部署、安装或实际付费核验。
