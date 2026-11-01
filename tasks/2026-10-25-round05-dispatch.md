[执行中：A03-1与B02b-1均已派发]
# 长任务L2首批：同片档案基础与客户合同

本卡承接用户已授权的[持续长任务](2026-10-25-long-task.md)。01另行发送即开工；仅文件存在不代表已派发。先保存本批基线，不覆盖round04证据。R为项目根，S为C:/Users/boss0/.codex/skills/video-replica-director。共同规则沿用长任务；不部署、安装、付费、操作WorkBuddy、读取秘密、改schema/迁移或重试安全拒绝操作。

## 02：A03-1同片档案基础

前提：round04交付已冻结；本批独立于审核修补的复验。唯一业务范围为新增S/scripts/analysis_store.py及scripts/tests/test_analysis_store.py、修改references/expert-operations.md。严格按[A03设计§2、§7](2026-10-25-a03-a04-implementation-plan.md)实现save/find/load及重建索引，不改初始化、生成、审核或平台。

保存真实源和观察证据、流式内容SHA、不可变分析版本、原子发布及同namespace索引。未知schema/形状、缺失或不匹配证据、越界路径/外部链接、账号上下文缺失均结构化失败。文件名不是身份。重建索引只扫描显式授权本账号根，索引只是定位不能替代加载核验。不要将本地摘要说成防用户篡改签名。

owner_context只由受信适配层提供，禁止CLI/工具参数传字符串或trusted=true自证归属。客户适配器还未接通，本批公开CLI默认owner_context_unavailable；测试可用独立明确FakeOwner构造器。最终平台上下文将为已认证GET /api/v1/account/usage的connection_context={contract_version:"lampstage-connection@1",account_subject:<稳定不透明主体>}；本地namespace还须包含已确认Lampstage origin，不能只拿subject跨站命中。不将测试构造器作为客户产品接口。账号更换/退出后旧内存句柄失效，具体宿主接线留后批。

合成观察记录必须标明测试，不能伪造真实观看。验证：同字节改名hit/同名换字节miss、跨两进程命中、不同主体不透露记录、坏索引重建、证据/源失效、未授权持久保存时源丢失、父分析不可变、发布失败不留下可命中半成品。原数据和其它namespace不变；固定码不回显敏感绝对路径。仅使用临时目录和合成媒体；无网络、无pyc。相关新测试及必要完整Python回归，保存真实输出。交付A03-1-analysis-store.md和.codex-tmp/round05-A证据，再等待01接续A02a/b及复用接线；档案通过不能声称本次视频已生成。

## 03：B02b-1安全客户状态、输出与可信主体

前提：round04交付已冻结，恢复修补供05独立审；本批不再改worker/direct processor/store/production factory，避免改变被审行为。按[B02合同§4–5](2026-10-25-b02-contract-spec.md)及[接线决策](2026-10-25-long-task-integration-decisions.md)完成实际代码。

允许：apps/web/lib/video-calls/{contract,service,http}.ts；新增lib/video-calls/public-projection.ts；lib/video/{delivery-service,template-contracts,template-http}.ts；lib/video/direct/delivery.ts（仅统一已有身份验证与安全投影所需）；app/api/account/video-jobs/[id]/{media,delivery}/route.ts；app/api/v1/video-jobs/[id]/delivery/route.ts；app/api/v1/video-calls/[id]/output/route.ts；app/api/v1/account/usage/route.ts；新增lib/account/connection-context.ts。两个delivery路由和template-http仅增加可信服务端受众参数以选择正确下载入口，不能请求参数自选鉴权。/v1/jobs现已委托callView，无需顺手改整片投影。新增scripts/tests/video-call-public-projection.test.ts、account-connection-context.test.ts、video-call-delivery.test.ts；可补现有video-call-contract.test.ts、video-template-media-route.test.ts、account-usage-projection.test.ts的有意义回归，不删除旧断言。不改公共账本、账户组件、实际计费或schema。

1. 客户响应增加contract_version和execution安全code/reason_code/next_action，依据结构化事实，不匹配自由文本。明确同任务只读poll、原IDreconcile、manual_review和download；无确认受理/未知状态/旧路停用不能建议新提交。现有字段兼容，不公开供应商信息。若缺结构化原因暂用保守manual_review，不为显示好看伪造原因或扩大执行能力。
2. 统一单次output为generated_clip/pending_local_review，真实size/mime/SHA/检测媒体来源，不从请求推断帧率/声音。callView旧output字段也必须经过相同有效性判定。专用API、账户media及delivery-service的单次输出都使用同一singleCallDeliveryKey验证，拒绝不符的绑定、路径、状态、哈希；candidate出口不得成为绕过单次output校验的替代路径。合法旧记录按既定历史只读兼容，不改原身份。账号/Key的URL各自可用，不给Key客户端cookie-only fallback，不泄露供应商链接。
3. delivery增加kind及安全output元数据；单次can_feedback/template_save_supported固定false，不以后台完成冒充本地QA。旧整片继续原合同。人物保存与既有权限不变。带Key的/v1交付如仍指向账户URL，在报告明确修复所需文件，并先完成允许范围。
4. GET account/usage只从requireApiUser认证结果生成connection_context。contract_version固定lampstage-connection@1；account_subject用稳定域分隔SHA256对服务端用户ID生成不透明值（例如前缀las_），无新秘密配置，不回显原ID/邮箱/Key/角色。同用户换Key不变，不同用户不同，不接受请求指定主体。它是本地缓存归属标识，不是可被服务器接受的鉴权凭据；本地还须核当前连接origin和成功认证。401不返回上下文，所有响应private/no-store；不要读取真实Key来测试。

验证用实际纯helper/路由注入假鉴权和假存储，网络全拒绝；覆盖原ID可恢复/未知不推荐恢复、完成但坏输出无download、账户及Key下载身份、candidate绕行拒绝、无归属404、历史兼容、主体Key轮换与不同用户和401。typecheck及相关第一方测试，按现有隔离runner执行所需全套第一方video测试；不执行video:test的受限vendor尾部，不启动真实worker。保存增量diff/哈希/日志，交付B02b-1-customer-contract.md。

### 03第二份设计交付：原创模式与账本持久化

本批只写tasks/2026-10-25-original-video-and-ledger-spec.md，不修改schema。基于公开无motion输入证据、当前33处source关联和账本结构，给出最小schema源码变更清单/迁移SQL草案/测试DDL/向后兼容/回滚。比较可空source显式原创模式与独立模型，给确定推荐；不填假原片。将类型化VideoJob账本关联及稳定平台结算revision一起设计，现有扣退算法不改、内部成本表与客户流水分离。有界owner查询、唯一索引、并发幂等、历史unknown、原ID恢复均需可执行测试方案。01审定后才另立源码卡，生产迁移始终不在授权范围。

本批不先输出没有稳定事实版本的billing_receipt而宣称账单闭环。可独立的客户状态/输出/主体完成后即交付，不为等设计拖延证据冻结。

## 04 / 05接续

04的C04交付冻结后，本批先等待03合同，01将给精确C05组件卡；不得先用拟定字段编造上线能力。05先按round04冻结快照完成独立复验，01随后另送A03/B02b固定交付。报告与业务文件均独占，不能多窗口同时修同一文件。

## 01验收出口

检查真实派发/开工，收实现不只收设计；核同源跨进程档案和可验证主体合同、所有下载出口、旧整片兼容与供应商隐藏。本卡不代表整个L2完成，A02a/b、分析复用接线、费用持久关联及C05仍需后续卡。

## 派发记录

2026-10-25：A02c-R的47份Python源码/测试已冻结于.codex-tmp/round04-review/A02c-R，C04三源码/测试及报告已冻结于同级C04；B02a-R的226份源码/测试/配置声明/报告已冻结于同级B02a-R，最终修改SHA与交付清单逐项相同。05已收到C/A/B固定版本复验任务。02、03已分别收到本卡A03-1及B02b-1并确认inProgress；04的C04已completed/idle，后续接合同再派。
