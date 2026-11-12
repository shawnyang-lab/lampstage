# 源片可见动作复刻：独立文本草稿 v1

当前目标是用户选择的A：“完整复刻参考片能看到的动作、顺序和剪辑”。旧报告建议B及目标待选已被替代。源片省略的连续穿手/穿腿/逐颗穿扣不增加为当前必需事件；未证过程仍不编造。三条旧片仍拒收，候选2仅诊断比较，不是accepted父版本。

这是未执行的本地文本包，不能直接提交工具。保留两段6秒/5秒、原9:16/720P及原guide媒体。原project/revision仅在draft-identity.json记来历；正式plan身份和asset ID均null，没有project.json、复制媒体、审核pass、预算文件或请求回执。source-materials.json的绝对路径/SHA是原件定位清单，formal plan内materials路径尚未落地，不能绕过正式绑定。旧记录asset_id仅来历，不冒充本次授权或归属。

- production-plan.draft.json及segment-plan.draft.json：两段总草案与相同投影。
- segments/：分段计划；prompts/：两份实际提示词草稿。
- event-matrix.json：E01–E10及源/guide/预期输出区间；E06-S1/S2仅拆跨段动作记账。
- cut-map.json：七处已核切镜（源相邻帧，guide2 C07独立核3.433→3.467s），及约1.2s快速构图变化。
- boundary-checklist.json：两段端点与整体覆盖，实际状态全unknown。
- pending-and-stops.json：真实缺项、正式BLOCKED与停止条件。
- output-review-template.json：未来观察映射模板，全部unknown，非六层实际QA通过报告。
- manifest.json：本包非敏感payload逐文件bytes/SHA；自身不自引用。只表示本地包完整性，不是平台request_sha256、正式revision_manifest或付费许可。

保留旧目标人物（儿童/成人）、商品和灰蓝床单等视觉约束；本轮只改动作对象、时序、镜头剪辑与端点。原start_state同时含源人物/场景，只提供姿势与画幅锚点，身份和场景仍由目标参考/提示词决定；这种输入并不保证输出人物或场景正确，未来须实际审核。

事件区间为草稿排程，实际观察时间/产物SHA/审阅者/时间/证据均待取得。source/guide2有retime，时间分列；guide2切镜由实际原生帧确认，不直接把本地时间加6。最后视频帧至容器尾部无新增可见动作。

本地JSON/路径/SHA/映射自检与现有validate_plan检查的结论须分开：后者检查正式项目/素材/审阅绑定，本包必然仍BLOCKED，不造许可/审核过门。本包不安装宿主、不调用任何平台、生成或预算工具；新验证范围/次数/预算待统筹决定。只读交叉审查由原Skill所有者执行、统筹协调。
