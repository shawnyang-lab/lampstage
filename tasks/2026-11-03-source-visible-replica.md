# [待验收] 按源片可见动作、顺序和剪辑准备复刻输入

日期：2026-11-03（Asia/Shanghai）。用户对目标澄清的原话为“完整复刻参考片能看到的动作、顺序和剪辑”，明确选择上一轮方案A。该答复明确内容目标，不等于接受旧三片或授权新付费生成。

## 角色、现场与交付

- 统筹 `01a18812-e080-7762-af86-076dbd40a3ff`；只写本卡、STATUS/HANDOFF/DECISIONS及既有统筹卡，负责派工和验收，不代写业务源码/测试/运行包。
- 工作入口 `lamp-saas-mvp-next` / `codex/next-phase-20261103`，HEAD `6b4c2f4eaaa76449a13da6c749cd6f07bfc66b6c`。既有未提交现场保留。
- 专家唯一输入草稿所有者：`01a197b0-feb2-7241-9f5c-df8669ba630e`。仅写 `workbuddy-expert/reports/2026-11-03-source-visible-replica-preparation.md` 及 `workbuddy-expert/reports/source-visible-replica-20261103/` 的独立文本草稿/清单；本人临时证据放自己的.codex-tmp。旧项目、旧报告、原媒体、预算/accepted不改。
- Skill唯一验收映射审查者：`01a18f42-adff-7a71-b42e-d8a29a47ef60`。仅写 `video-production-director/docs/2026-11-03-source-visible-replica-acceptance.md`，先核已有E01–E10/QA契约，再对专家草稿交叉复核。不改实现/schema/测试/manifest或根治理。
- 统筹先核实际派发/接单；两方报告交付后审输入一致性与验收覆盖。无新代码，运行已有本地结构检查并核SHA/链接即可，不重跑无关全套网站测试。

## 输入和当前事实

只读[专家E01–E10方案](../workbuddy-expert/reports/2026-11-03-motion-revision-plan.md)、[原审片卡](2026-11-03-restored-video-human-review.md)、[QA门禁集成](../video-production-director/docs/2026-11-03-qa-evidence-guard-integration.md)及其明确白名单。旧项目为 `lamp-saas-mvp/workbuddy-expert/projects/kids-clothing-trad-20261101`，project-486df5dfb4d6494ca1c69be391d8c903 / revision-36eae35114dc4ec09135de33fb994398。

三条都是旧seg-1不同尝试；候选2仅相对较好仍拒收，不选作交付或accepted父版本。人物仍UNKNOWN；技术completed与内容审核分开。当前开发版QA已76项离线验证，未安装宿主，不能当作真实动作已通过。

## 专家准备要求

1. 明确方案A是当前目标，上一轮“建议B/目标待选”只属历史。以源片实际可见事件和切镜为依据，覆盖E01–E10；不要求补拍源片省略的连续穿手/穿腿/逐颗扣合，不编造实际扣合数量。
2. 准备两段独立计划/提示词草稿和事件覆盖清单。默认保留原6秒seg-1、5秒seg-2及两guide作为最小修订基线，不擅改时长/画幅/分段或重新制作媒体；若发现不能满足，列具体证据与阻断，不偷偷换路线。源时轴和guide本地时轴分列，不能把guide2时间直接加6，区间用已核锚点。
3. 修正A1物件为连体衣；前段包含两组袖口可见操作及开襟整理，停在前襟近景/手指位于中间红条附近；后段从相应近景承接，沿衣物向下进入下腹/裆部开襟操作、翻开内侧/回拢，最后全身展示。不得让前段提前演到终片、倒回开襟或与后段重复收尾。
4. 保留实际切换顺序/衣物人物场景要求；移除与guide冲突的“no cuts”，不把下方开襟误写成胸前三盘扣逐颗扣合，也不把直接切全身写成连续拉远。源片未展示的过程不额外列为本轮必需事件。实际人物与商品正确性仍须输出后审，不能因计划完整就标pass。
5. 草稿包应包括：新输入修订身份/原修订来源、两段计划、两份prompt、E01–E10到段/guide/切镜/预期终点的映射、素材路径与原SHA清单、两段衔接判据、待取得字段/停止条件和非敏感文件SHA。新草稿与旧执行记录隔离；不伪造平台project/revision/task/asset ID、accepted父版本、request_sha256、报价或预算授权。可复用已核的原始参考素材记录，不复用被拒输出当新已接受版本。
6. 使用现有本地结构验证检查能验证的部分，准确报告真实字段缺失导致的阻断。不得伪造授权文件让验证“通过”，不得从tz-huaping的段限额/项目总额或旧账本推导新许可。计划/提示词只为新修订草稿，禁止覆盖原plan/prompt/guide。

## Skill审查与验收清单

- 按用户已选A核对E01–E10的动作对象、顺序、源切镜、guide区间及段间终态；指出缺失、冲突、重复或提前收尾，不能只根据prompt有“follow exactly”就判完整。
- 给可供后续输出使用的逐事件审核模板/映射；预期区间与真实输出观察区间分开，所有实际观察/层状态起始UNKNOWN。无输出时不虚填产物SHA、审阅者、reviewedAt或用户接受。
- 确认未来证据可映射QA v2所需当前产物/版本/SHA、实际事件区间、审阅者/时间/证据引用。模板不是实际六层pass，也不以本地JSON格式通过代替视频人审。
- 交叉复核专家最终冻结版本，报告精确文件SHA、发现与未做；需修正时给具体反馈，由专家修改自己的草稿，避免双写。

## 禁止与完成标准

本卡只授权本地文本输入/验收准备。不调用平台/供应商、upload/prepare/submit/recover/download、生成/重投/预留，不改生产、不commit/push/安装宿主、不读取凭据/env/预算授权正文/私密memory/Hypit受限源码。与新tz-huaping已授权的一次prepare完全分开。

完成标准：方案A的新修订草稿与事件审核映射互相一致，有文件清单/SHA/结构校验/原件保护证据，并经统筹核验；明确正式请求前仍缺的真实字段和授权。不保证模型会按草稿执行，也不自动启动付费验证。旧三片仍拒收，内容效果须新输出和用户审片另验。

## 执行记录

已通过send_message_to_thread分别成功派发原专家与Skill对话，两个结果均isError=false。两位所有者已实际主动回传接单：专家已落执行中准备报告并冻结14输入/28既有报告；Skill已落审查报告，先做独立验收映射、最终待专家冻结包。报告存在不等于已交付，后续按实际冻结与交叉审查登记。

统筹已用原生只读子代理核对本卡与五份相关根治理/工单的目标和授权表述，未发现当前矛盾；实际任务模型/推理沿用原spawn `gpt-6-sol` / `medium` / `fork_turns=none`（restored_qa_readonly_check的followup），只读且无业务测试/修改。该复核不代替专家输入包或Skill最终交叉验收。

### 冻结交付与统筹核验

本轮统筹仍为上述thread，仅维护本卡、STATUS、根HANDOFF与统筹临时验证记录；输入草稿及Skill审查均由原所有者交付，未代写业务文件。

- [专家冻结报告](../workbuddy-expert/reports/2026-11-03-source-visible-replica-preparation.md)与[独立输入包](../workbuddy-expert/reports/source-visible-replica-20261103/README.md)已交付：14项payload加manifest共15文件，原6秒＋5秒/两guide不变，E01–E10完整映射为11条分段记录（E06跨段），明确7处已核切镜及两段端点。两prompt已修正连体衣、两组袖口、下襟及直接切全身；没有补造源省略过程。
- [原Skill最终交叉审查](../video-production-director/docs/2026-11-03-source-visible-replica-acceptance.md)已实际收到：未发现实质覆盖、顺序、切镜、边界表达或引用冲突；读前后15文件摘要稳定。先期四点与最终C01/C05/C06/C07已对齐，guide2的C07独立核为3.433333→3.466667秒。
- 冻结manifest原字节SHA256为`4c400563200a7365347884ab4bdda50b125f67a2cf8436df574f5dd1c41e3243`，payload索引SHA为`fb86da41a63359d213d64120dfd263986d65b63b684202a078ac660528c0208a`；均不是平台request_sha256。
- 统筹实际运行只读Python检查，退出0：14payload精确覆盖/字节/SHA、12JSON严格解析无重复键、10父事件/11条分段记录、预期窗口不越6/5秒、两prompt绑定、实际观察全unknown、P03输入审阅与P07输出审核分开；21来源记录字节/SHA及canonical索引匹配。已核专家24/24结构检查证据与正式校验器exit2/38错误相符；后者由新身份、素材与审核绑定缺失导致，未记为正式通过。
- 统筹实际查看新增源切镜两页及guide2切镜页，确认新增袖口/构图变化与文本相符；仅静态观察，未声称正常播放或听音。网站/manifest原8项、QA集成11项、原14输入和28既有报告SHA保护通过。

统筹结论：**本卡限定的文本输入准备与验收映射已完成核验**，按工单流程保留待验收状态；真实模型动作、人物、商品、跨段连续性与最终成片均未验。`start_from_segment=null`不等于已绑定实际尾帧。P01–P08真实缺项保留，正式执行BLOCKED；下一阶段须明确本次执行/次数/预算范围，并实际取得素材/身份/输入审核等绑定后，才能按授权进入prepare或生成，不继承tz-huaping许可。

本轮无平台/供应商/生成/预留调用，无安装宿主、部署、commit或push；旧三片仍拒收、技术completed不变，原项目与既有未提交工作保持完整。Hypit受限源码触碰：否。

收尾校验：8份相关文档的87条本地链接全部存在，根治理差异检查退出0，HEAD未变，冻结manifest摘要未变；统筹验证记录为`.codex-tmp/coordination-20261103/source-visible-replica-verification.json`。两位原所有者最终交付消息均已实际收到，不对纯回报再发确认消息。
