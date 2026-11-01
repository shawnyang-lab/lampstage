[实施卡：并入03当前批，独立标注两项修复]
# D06-B02b两项客户合同修补

01已读D06-B02b-review完整报告及关键源，接受两项P2。B02b整批尚不通过；稳定主体与正常路径证据保留。03唯一写入，本卡可在当前B03本地事务工作期间实施；共享service/public-projection在同一03窗口，不交并行写者。分别保存B03增量和本修复行为/精确源码版本，不把账本回归当本项已验。

允许：apps/web/lib/video-calls/service.ts、public-projection.ts、contract.ts（只新增boolean身份标记分类，不放宽有效SingleCall type guard）；lib/video/delivery-service.ts；app/api/account/video-jobs/[id]/media/route.ts；scripts/tests/video-call-public-projection.test.ts、video-call-delivery.test.ts。如必要同一分类可用于v1 output或反馈/模板入口先报01精确路径，不自改全平台public-vocabulary。

01进一步核源码确认反馈真正写入在lib/video/template-service.ts::submitVideoFeedback，目前锁内只核completed/segments/SHA；因此本卡另允许该函数在预读/锁内重读拒绝所有单次标记（包括损坏组合），防直接POST绕过界面资格。不要改template list/get、图像或其它业务。允许scripts/tests/video-templates-postgres.test.ts增加真实事务拒绝与合法旧整片正例（可与B03同一新隔离测试库），或新增video-feedback-single-call.test.ts用实际函数假DB先核边界。不得只测can_feedback显示。

账户列表的lib/video/job-lifecycle.ts::summarizeVideoJob同样公开stage且只凭singleCall字段判kind；允许只在单次标记分支使用相同固定安全stage与保守kind，原整片文案/配额算法保持。不引入带文件IO的public-projection到该轻量模块，可新增lib/video-calls/public-status.ts集中纯标记分类与安全文案，service/public-projection/生命周期共用。相应第一方生命周期测试可增回归，保留旧整片与正常单次断言。新模块须在后续正式构建policy显式登记，本批不改构建清单。

01读取实际代码后增补两个已证实出口：app/api/v1/jobs/[id]/route.ts用hasSingleCallMarker决定保守分支，无法得到有效readVideoCallView时404，不能继续旧整片签名URL投影；lib/video/direct/delivery.ts的共享singleCallDeliveryKey加入畸形对象最低完整性校验，拒绝仅version/kind/output残留而无真实input/billing/motion的对象。保留正常历史单次输出，不借此引入新生成权限。允许相应既有delivery/route测试增回归；依赖v1形态后续原创由B04显式拓展，不先写兼容万能分支。

1. 兼容stage/error只输出固定安全映射/通用错误或null，未知内部自由文本不能原样返回。新execution继续依据结构事实，不靠品牌词黑名单或从自由文本推断动作。保留兼容字段形状及正常合法提示；新测试应含无品牌内部诊断、URL及原始响应片段，不输出这些fixture正文到客户序列化结果。
2. 分开有单次标记与有效SingleCall对象。singleCall缺失/null/畸形但残留single_call mode、当前单次backend或directBinding时必须保守走无效单次分支：output/candidate拒绝，delivery无输出、segments空、can_feedback/template_save_supported=false，不能归为assembled_video。真正历史整片没有这些单次标记，原读合同保持。不要用扩大的typeguard断言缺失字段存在。
3. fake鉴权+合成存储验证专用Key output、账户output/candidate、交付四出口一致；包括残留标记逐一及组合、错角色路径、无归属/401、正常当前/历史单次和真正历史整片正例。前端类型门禁不代替后端拒绝。保留D06原见证和旧测试断言，先红后绿。

报告独占tasks/reports/coordination-20261025/B02b-R-customer-fixes.md，证据.codex-tmp/round06-B02b-R。只面向修复后离线范围，不重试旧安全拒绝任务；无外网/真实凭据/DB/worker/生成。相关路由与纯投影测试、typecheck足够，新账本有独立事务测试；无关全套不机械重复。交付后01冻结给05复查。
