[阶段B现已核定实施：D15最终恢复修补已接受并实际写回S]
# A04：产品事实到已审原创脚本及图片生成闭环

承接用户已批准的长任务。02唯一写S（video-replica-director）下列文件；此卡未发送前不实施。此前A03/A04设计中“必须先造motion”的限制已被01的官方公开输入调查和B04独立图片模式方案更新；不得把旧设计当作永久阻塞，也不得提前假定B04已经实现或真实认证。

## 范围

新增scripts/product_creation_plan.py、original_bindings.py及对应tests/test_product_creation_plan.py、test_plan_origins.py、test_original_bindings.py、test_product_creation_pipeline.py。修改init_expert_project.py、validate_plan.py、source_bindings.py、review_contract.py、revision_creation.py、variant_impact.py、expert_status.py、assemble.py、delivery_status.py中按来源明确分派的部分；lampstage_calls.py/transport仅增加被冻结B04合同支持所需部分，保留参考v1原请求字节。文档references/production-plan.md、expert-operations.md、expert-handoff.md。未列路径出现真实类型或fixture依赖先报01，禁止大范围重构。客户适配器和正式包后批。

## 本地创作

1. 沿用vrd-production-plan@2，plan_origin.kind明确为reference_analysis或original_script。原创必须有product-brief/concepts/script的路径、SHA、版本和审核证据；禁止虚构source、source_duration、source_review或analysis库命中。参考分支的源片观察、guide与覆盖校验保持。
2. 商品事实卡用fact_id、证据与适用型号将verified/uncertain/prohibited分开。未经证实价格、功效、销量和承诺不得进入生成prompt、口播或字幕。audience/hook是创意假设。选定创意记录选择人或有效委托，不能由默认第一项冒充用户选择。
3. 脚本逐镜头记录前态/动作/后态、人物/环境/相机、产品锁定点、引用事实、口播字幕、音频、时长、卖点与CTA。模型创意来自宿主实际撰写后交校验器；模块负责结构、依赖和审阅绑定，不以固定模板填充冒充AI策划完成。保存实际创作来源，离线FakeAuthor明确synthetic。
4. 使用script_window_s和target_duration_s，全部脚本镜头/必要动作/已确认卖点映射到required_actions和交付段。明确允许无口播或无CTA的项目，但必须在已审脚本声明；不能靠缺字段自动跳过完整性。时间轴覆盖、合法省略、候选reviewer/帧证据及最终五维/用户接受继续统一门禁。

## 图片生成与本地审核

仅消费B04已冻结原创v2合同；三张不同内容的有序授权图片绑定实际SHA/角色/label。使用平台preview返回的frozen_input_digest，连同当前project/revision/script/plan摘要形成review_binding；本地摘要与服务器冻结输入一一核对，不自引用。脚本、图片或prompt变化使原审核失效，prepare提交前再次复核，预览期间变化不能继续create或占预算。

原参考路线继续v1；原创输入不构造motion视频、假source_asset_id或空source。能力无声明/不可用时明确original_generation_unavailable并保留脚本资产，外部create为0。新生成关闭后原已受理ID仍按明确动作查询/收取，不换ID、不自动重新POST、不增加尝试或预算。

FakeTransport必须走真实prepare→durable intent→fake受理→query→下载合成媒体→实际解码/候选审核→完整EDL/FFmpeg→delivery_status。假素材通过只证明本地调度与门禁。商品结构、动作、口播、字幕、音轨各按实际脚本需要审核；无法从当前工具判断时是待审，不自动true。成片只能标creative_reviewed/performance_unverified，不能声称爆款、成交或真实模型质量通过。

## 修订及验证

脚本/商品事实变更使用A02b真实子修订，保留父快照、闭包、锁定、候选重审、预算隔离和unknown重复风险。事实卡一处变化必须影响所有引用镜头；无关脚本段可以保留证据但须重新绑定当前版本。原@1历史仍只读，不自动取得新制作资格。

至少验证：完整无参考正例；缺证据/未选创意/未审脚本/不存在fact引用/禁用事实/脚本漏段/混用源片字段；三图重复/顺序变化/preview期间图片变化；关闭能力外部0请求；有intent中断仅原ID恢复；脚本改动审核失效；商品动作/字幕或口播任一缺审不能qualified；原参考同缺陷照样拒绝；完整真实本地合成媒体管线；父文件不变和子无旧账本/QA资格。实际计数采用已验metrics，宿主无调用回执时API次数unknown。

交A04-original-skill.md及.codex-tmp/round08-A的基线、增量、合成素材、实际测试日志和哈希。运行本批与相关参考/修订/审核回归，必要完整第一方Python回归。来源与真实效果未验独立列出，不修改平台/专家包、不联网生成、不安装或操作WorkBuddy。01冻结给05独立复验，再开客户适配与候选集成。

## 2026-10-26设计准备后的核定（仍非实施派发）

纯合同模块已提前独立交付并经01修补/复验，详见COORD-original-python-contract-review。A04允许调用并最小扩展scripts/original_call_contract.py及其test_original_call_contract.py，两文件已转02；不得回退初版。最终SHA分别4d6051781c0d116162733f4296b171b03e92a900dba4dacfc59b21bc393b4288、1c5bd2f2c6db2b94330213a3979eff0fcbaa16b910da46da46dc8c9d2713e838。原original_bindings负责项目/脚本/素材审核，纯合同模块只负责公开输入规范化与摘要，避免重写两套算法。

02只读设计 `.codex-tmp/round08-A/design-readiness.md` 已由01全文读取。事实卡/创意/脚本三个独立版本资产、original_script显式分派和无虚构source的结构可作为实施起点。最终基线须为D13两项修补后01接受的A02b版本，不沿当前r2。

B04已按COORD08限定接受，固定r3 manifest为 `8643b92ff3140271f611d4a740b2aea7643fdc2fe37c43bd073241ca2c6f94d4`。01另直接执行固定 `original-contract.ts` 产生 `.codex-tmp/coord-original-vectors/vectors.json`，SHA `f90c4711e2a2a1e3a47c228ed91664cd9d79e268dbd30e18fcb7b36e7374ead5`：6组摘要材料，覆盖ASCII、中英emoji及转义、可选字段缺省、Unicode分隔符、孤立代理项和图片次序，加4项UTF-16长度及控制字符接受边界。实际生成器、固定两模块SHA在同目录可复核；只是本地合同向量，不是网络或用户创作资产。Python实现应消费该固定向量核跨语言摘要，不能以同一Python算法自算期望值替代TS对照。

能力计数口径：本地显式禁用或已知不支持原创时，preview/create均0；若当前合同只有preview可返回服务端readiness，可作一次安全预检来得知available=false，但create须0，不把该预检写成“外部0请求”。不新增不存在的capabilities字段，不改变平台默认关闭。原ID恢复不受新任务开关误阻。

脚本音频/字幕必须显式：可声明无口播/无字幕并经审阅，不能默认豁免。需要音轨的项目必须绑定实际候选音轨或明确本地授权音频及裁切/时间对应，沿已有assemble允许范围实现；缺素材或当前未支持的混音/字幕方式要在准入明确待处理，不能先生成后静默删音或标完整。禁止本批联网TTS/安装依赖。若确需表外文件再列具体原因，由01核定；旧测试默认只读运行，新原创见证优先放本卡4个新测试文件。

## 01阶段A派发：独立创作资产模块

2026-10-26，D13修补31文件已固定并由05执行D14。为了推进不依赖修订状态的工作，现仅提前授权02新增 `scripts/product_creation_plan.py` 与 `scripts/tests/test_product_creation_plan.py` 两文件，并在 `.codex-tmp/round08-A` 记录设计与测试。此前“等D14才实施”在这两份新增文件的独立范围内由本节更新；其余既有S、E、平台和新增原创集成文件仍暂不修改。

模块实现本卡三份创作资产的严格结构、事实引用/适用型号、证据绑定、明确选择/委托、实际创作来源、镜头时间/动作/卖点/CTA/音频声明及可审查的计划草稿输出。只用标准库及已验且只读的中性记录/路径帮助函数；不导入revision/analysis/calls、不调用生成/观察/自动审阅，不读取研究供应商或个人配置。若与后续集成存在未定接口，可输出明确中间结果，不把未集成草稿写成已具备制作资格。

先覆盖完整合成三资产正例和缺事实证据、未选创意、无审核、引用不存在/禁止/型号不符事实、时间/镜头漏项、创作来源缺失，以及显式无口播/字幕/CTA与缺字段的区分。原始语义内容仍需宿主实际审阅；不可用简单关键词过滤冒充事实真实性或自由文本无虚假主张已证明。实际输入/校验失败都不得自动填pass。保持测试的合成来源标识。

本阶段完成后可继续纯只读规划，等待01的阶段B集成派发。D14若要求修补原有文件，仍按新卡单独核定；不在本阶段回改已冻结修订实现。A04整体验收仍遵循上方完整本地管线和独立复验要求。

## 01阶段B正式派发（2026-10-26）

阶段A三资产模块已按COORD10限定接受；D15-r3全部恢复修补已接受且01已将最终revision_creation.py和新test_d14_recovery.py写回S。固定32 manifest为227d03dec13a7b29aa69aa84629cfffe9fe60894d4d4d80029e3b9b4ddf78c44，应用记录coord-d15-fix/applied-to-S.json。实现SHA ffa6834f8c7a471faa0daafbc1fe585167823405d3b65fd0fdb9280dbe2c28b2。阶段B以此真实当前源为基线，不回退任何D13/D14原生首版或旧快照。

现在授权02实施本卡完整范围：original_script来源分派、已审三资产到真实项目、原创三图与B04预检/审核绑定、持久意图/原ID恢复、候选/音轨审核、完整EDL/FFmpeg交付、真实反馈子修订及参考兼容。允许对阶段A新增两文件作集成必需的最小扩展；原纯合同模块使用已接受版本。新增test_d14_recovery.py只读运行，不修改现有恢复断言。客户14工具与专家E仍留后批，不把这张卡扩大成同时两套接线。

先核当前基线、增量范围和真实闭包，再按实际正反场景自检；无需重复仅用于阶段A三文件的每轮历史全部测试。必须保留完整无参考本地媒体管线和有音轨/缺音轨、字幕/口播待审、脚本变更影响、原unknown恢复及参考主路径验证。若生产当前实现不支持字幕渲染或混音，准入明确能力待处理且不提交，不能删去用户已审要求来凑通过；同时须给出当前支持的完整正例和准确未支持范围。完成后冻结实际增量/闭包交报告，01/05独立复验，再派A02d。
