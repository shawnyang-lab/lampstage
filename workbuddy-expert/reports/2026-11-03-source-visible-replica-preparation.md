# [待验收] 源片可见动作复刻输入准备

日期：2026-11-03（Asia/Shanghai）。来源：统筹派工 `tasks/2026-11-03-source-visible-replica.md`。用户已明确“完整复刻参考片能看到的动作、顺序和剪辑”，当前方案为A；上一轮建议B/目标待选只属历史，不要求补齐源片省略的连续穿袖、穿腿或逐颗穿扣。

本轮角色/thread：WorkBuddy专家 `01a197b0-feb2-7241-9f5c-df8669ba630e`，唯一输入草稿所有者。工作区 `lamp-saas-mvp-next` / `codex/next-phase-20261103`，HEAD `6b4c2f4eaaa76449a13da6c749cd6f07bfc66b6c`。只写本报告、`reports/source-visible-replica-20261103/`独立文本包及本人 `.codex-tmp/source-visible-replica-20261103/`；统筹验收并协调原Skill所有者只读交叉审查。接单已先落报告再实际成功回报统筹，isError=false。

## 冻结交付

**独立文本草稿已准备、草稿结构自检24/24通过；正式执行仍BLOCKED。** 未调用平台或生成，不宣称正式validate_plan通过。包身份 `local-draft-kids-clothing-source-visible-20261103-v1` 为本地草稿ID，非平台revision。

[文本包说明](source-visible-replica-20261103/README.md)和[manifest](source-visible-replica-20261103/manifest.json)包含14个payload文本文件，另有manifest自身，共15文件。manifest原始字节SHA256：`4c400563200a7365347884ab4bdda50b125f67a2cf8436df574f5dd1c41e3243`；canonical payload文件索引SHA：`fb86da41a63359d213d64120dfd263986d65b63b684202a078ac660528c0208a`。两者是不同摘要，都不是request_sha256或正式修订manifest。

旧项目 `kids-clothing-trad-20261101` / `project-486df5dfb4d6494ca1c69be391d8c903` / `revision-36eae35114dc4ec09135de33fb994398`仅作输入来历；未创建新平台project/revision，没有accepted父版本，不把拒收候选2升成父候选。旧三片内容仍整体拒收，候选2仅相对更好，人物仍UNKNOWN，技术completed不变。

## 实际文本修订

保留原seg-1=6秒、seg-2=5秒、9:16/720P、两条原guide字节。source-materials记录21项非敏感原件来历（包括14项既有白名单和原plan明确引用的7张参考图），不复制媒体、不把旧资产ID当新绑定。原人物、商品、灰蓝床单/成人手/帽袜等视觉要求沿用实际r2文本与参考记录；start_state只提供姿势/构图锚点，目标身份/场景仍须未来输出人审。

- [两段总计划](source-visible-replica-20261103/production-plan.draft.json)、同投影segment-plan和segments副本：E01–E10完整映射；E06仅以E06-S1/S2拆跨段连续动作，未重复两次演。
- [seg-1 prompt](source-visible-replica-20261103/prompts/seg-1.txt)：连体衣拿起/盖身→第一组扶臂/袖口→另一组扶臂/袖口→开襟整理→胸前近景。末端指尖在中间红条附近，不提前全身收尾、不跳末端后倒回。
- [seg-2 prompt](source-visible-replica-20261103/prompts/seg-2.txt)：同胸前近景承接向下→下腹/裆部开襟整理→翻开内侧/回拢→直接切全身→撤手后展示。移除胸前三盘扣逐颗扣合、无剪辑和连续拉远要求，不额外补源未显示的过程。
- [事件矩阵](source-visible-replica-20261103/event-matrix.json)、[7处切镜](source-visible-replica-20261103/cut-map.json)和[跨段判据](source-visible-replica-20261103/boundary-checklist.json)：源、guide本地和预期输出时间分列，实际输出观察全部unknown。未来审核模板没有产物SHA/审阅者/时间等虚构记录。

切镜实际核到：源1.933→1.967、2.700→2.733、3.300→3.333、4.067→4.100、4.700→4.733、5.500→5.533、9.267→9.300s。后者在guide2独立核为#103 3.433→#104 3.467s，未把guide时间直接加6；约1.167→1.200快速构图转移只记跟随guide，不冒称另一已证硬切。证据为本地源帧差分定位后实际看32帧/3页及guide2切镜4帧，未声称全片正常播放或听音，也不新增媒体分析范围。

## 实际校验与阻断

草稿自检命令为本机 `C:\Python314\python.exe -X utf8 -` 的只读检查，24项结果见[verification.json](../../.codex-tmp/source-visible-replica-20261103/verification.json)：12份JSON严格解析/无重复键，14payload/manifest SHA与字节、投影、E01–E10映射、两段连续时窗、两prompt绑定、7切镜、端点、证据路径、21原件、14白名单、28既有报告保护、全部unknown/无新许可均通过。`git diff --check -- workbuddy-expert`退出0。未修改运行代码，无新增测试或无关全套回归。

实际运行现有校验器（使用独立包为project根，绝不指向旧项目补齐）:

```text
C:\Python314\python.exe -B workbuddy-expert/lampstage-creative-expert/scripts/vrd-customer/validate_plan.py --plan workbuddy-expert/reports/source-visible-replica-20261103/production-plan.draft.json --project workbuddy-expert/reports/source-visible-replica-20261103
exit 2 / ok=false / generation_authorized=false / 38 errors
project_identity_mismatch 1
source_binding_mismatch 1
reference_binding_mismatch 12
local_reference_unavailable 12
reference_review 12
```

完整准确命令、校验器SHA、stdout/stderr见[formal-validator-result.json](../../.codex-tmp/source-visible-replica-20261103/formal-validator-result.json)。独立包没有project.json、实际materials文件、新asset归属/ID、真实新审核，故如实阻断；不伪造或借旧项目/旧预算过门。现有validate_plan不检查预算，因此其结构通过与否都不授予付费权限。

[待取得字段/停止条件](source-visible-replica-20261103/pending-and-stops.json)列8组真实缺项与10条停止条件：新平台身份及正式修订关系、实际素材/归属/ID与新上下文绑定、本次输入审阅、全片源审阅绑定、明确新次数/段范围/额度及prepare/submit授权、正式prepare报价/request_sha、未来输出六层/人审接受、宿主版本。**P03已按统筹意见改为实际审阅本次输入并取得新真实记录，不要求预先付费生成；新输出六层仅列P07。**不读取预算授权正文，不继承tz-huaping权限。

## 精确payload清单

| 文件 | 字节 | SHA256 |
|---|---:|---|
| boundary-checklist.json | 2052 | `48f17f8e3b1ac5ab5881253ecd0c3a7db8feb38061cb5f64b17549cd42ecb00e` |
| cut-map.json | 5460 | `45b4f7921e22c23f72a0d07cf9293f7e758f6de793e2735fbbec51d9c62e0d94` |
| draft-identity.json | 1641 | `382d490c3bd5d7b08cf2a7f6d2b33f5c587bbdcfbcc7b07109402e95ecf74d77` |
| event-matrix.json | 17250 | `7a8b16b6422257c6bac0ef582e7d01f92f667ea78026e6db025966565ae54fc9` |
| output-review-template.json | 7414 | `0a2579713b41b22705545876c9b61f94cf3f646f0e82302736aeaee55ed20c83` |
| pending-and-stops.json | 4522 | `322cddeef76ee15ef1a9dbd8d31472831e83562f36176abc37a5bbc22ee35f81` |
| production-plan.draft.json | 15689 | `0e38056e4c19ef41409195eba02c9be3aead9f40f90eae0c31bb8a5b58d4623a` |
| prompts/seg-1.txt | 3706 | `dc2d072cbab74f8223d29443dfc3e5ab01c6d89d3e2c76dd6f225af414b9dd0d` |
| prompts/seg-2.txt | 3659 | `09f02d22ed22b1c9f5ae373e4dafe73a94f8ed3364a7e8978c0d805d0427076f` |
| README.md | 2707 | `67df1a43b1e0bdc8bcd5a179749bb10a19d13f6f46f7e59a914c65aaa85f05a8` |
| segment-plan.draft.json | 973 | `5d8577f94a2347a0ab991c8d44133c8312bef381b6ff258356c31de880e71fdf` |
| segments/seg-1.plan.json | 6053 | `c821fe159940e50035b399fbf0b7571f9b8c9ceaa5a2e0e975596939a425561c` |
| segments/seg-2.plan.json | 5895 | `77f8a59f6f00ee89c6b3902868332a502ad4e8c5738b3af7b7126e493ff52190` |
| source-materials.json | 10494 | `7f3a38893c17d15d1e6ed5ccc38c4d5d91a78be178631ffce9ee5a47b59ab1e7` |

## 执行边界与下一步

本轮平台/供应商/upload/prepare/submit/recover/download/生成/重投/预留均0；未安装、部署、commit或push，未改原项目/计划/prompt/guide/媒体/预算/accepted、旧报告、网站/Skill源码/测试、运行包或根治理，未读取env/凭据/真实授权正文/私密memory，Hypit受限源码触碰：否。所有原件SHA保护通过不代表媒体内容或未来模型执行已通过。

复用 `restored_action_input_audit` 做本地验证入口/语义风险只读辅助复核，原实际spawn参数gpt-6-sol/medium/fork_turns=none，本轮followup，不修改文件；不替代原Skill主研发审查。冻结包交统筹协调Skill原所有者交叉核，尚未声称其正式审查或统筹验收完成。缺少真实字段/授权时正式执行继续BLOCKED，不等待新tz-huaping prepare，也不自动进入生成。消息送达回执单独保存本人临时证据，发送前不声称交付已送达。
