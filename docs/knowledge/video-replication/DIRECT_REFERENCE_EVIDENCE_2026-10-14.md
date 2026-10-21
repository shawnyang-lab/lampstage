# 成功案例实际生成方式核对

核对日期：2026-10-14。目的：回应“成功案例是否用了首尾帧，以及能否改为原视频＋人物／产品／场景”的问题。以下依据本地实际提交记录，不是根据图片文件名推测。

| 案例 | 实际视频输入方式 | 与首尾帧的关系 |
| --- | --- | --- |
| 约 16 秒新品穿衣版，用户评价“基本 ok” | H3 通用 Ref2VA，三个普通 ReferenceImage＋一段原视频动作窗口。产品／开襟结构图、宝宝穿着与场景图、妈妈与场景图按镜头选用 | 未接专用 firstFrame/lastFrame。opening_product、ending_product_corrected 等文件名描述其来源或内容，提交时是外观参考；不要求逐段生成两张端点图 |
| v13b 身份替换与床色版，用户认可 | H3 Ref-FaceSwap 应用，每段一图＋一段原视频；A 段为整幅开场场景参考，B/C/D 为宝宝身份照；另做拼接与床面局部改色 | 未接专用 firstFrame/lastFrame，但 A 段确实预先制作过与原片首帧姿态匹配的场景图，不能说从未准备首帧参考 |

## 第一案例的可回溯输入

- [最终剪辑决策](</C:/Users/boss0/Desktop/05-项目文件夹/hypit/replicate_weixin_20261006/product_v7/method_full_edit_decision_v2.json>)引用 v7 首袖、v6 另一袖、v7 斜襟／下摆、v6 裤腰片段。
- [首袖提交 SVML](</C:/Users/boss0/Desktop/05-项目文件夹/hypit/replicate_weixin_20261006/product_v7/first_sleeve.svml>)使用开襟产品结构、宝宝与穿着状态、妈妈与场景三图，以及 first_sleeve_source.mp4。
- [斜襟／下摆提交 SVML](</C:/Users/boss0/Desktop/05-项目文件夹/hypit/replicate_weixin_20261006/product_v7/shirt_closure_hem.svml>)使用真实产品细节、开襟结构、宝宝与场景三图，以及相应原动作窗口。
- [另一袖记录](</C:/Users/boss0/Desktop/05-项目文件夹/hypit/replicate_weixin_20261006/product_v6/calibration.svml>)、[裤腰记录](</C:/Users/boss0/Desktop/05-项目文件夹/hypit/replicate_weixin_20261006/product_v6/inseam_ending_submitted.svml>)均使用产品／宝宝／妈妈三图与视频。旧提示中存在用户后来纠正的产品结构设定，不能直接照抄为新任务指令。
- [适配器](</C:/Users/boss0/Desktop/05-项目文件夹/hypit/replicate_weixin_20261006/product_v6/provider.js>)使用 workflow `2102537586127491074`，与平台现有通用三图工作流一致；普通图片接入节点 7/8/9，视频接入节点 6，并明确拒绝独立 firstFrame/lastFrame 端口。

这个案例证明该工作流曾以“产品／人物／场景的普通参考＋原动作视频”完成用户基本认可的剪辑。它包含人工选段、参考图整理、修正及后期，不能证明任意三张原始照片一次直出成功。

## 第二案例的可回溯输入

- [最终报告](</C:/Users/boss0/Desktop/05-项目文件夹/hypit/runninghub_trial/hypit_retry_20261004/VIDEO_GENERATION_FINAL_REPORT_20261006.md>)与[拼接脚本](</C:/Users/boss0/Desktop/05-项目文件夹/hypit/runninghub_trial/hypit_retry_20261004/segments_20261006/assemble_opening_repair.py>)指向 v13b：A 段开头取舍 0.2 秒，接已有 B/C/D，再改床面颜色。
- [A 段请求](</C:/Users/boss0/Desktop/05-项目文件夹/hypit/hypit_opening_scene_reference_20261006.svml>)使用 natural_scene_firstframe_candidate.png＋seg_A_0p0_4p0.mp4；这是普通身份／场景参考。
- [B 段请求](</C:/Users/boss0/Desktop/05-项目文件夹/hypit/hypit_action_retry_20261005_narrow.svml>)、[C/D 请求](</C:/Users/boss0/Desktop/05-项目文件夹/hypit/hypit_segments_C_D_20261006.svml>)使用 identity_face_reference.png 与各自源视频窗口。
- [单图适配器](</C:/Users/boss0/Desktop/05-项目文件夹/hypit/packages/hypit-provider-runninghub/provider.js>)提交 AI 应用 `2100248669772668929`。已核对文件没有建立底层 workflowId，不能把应用 ID 当作工作流 ID。该路线替换宝宝，妈妈主要沿用原视频；不构成双人物同时替换的验收依据。

## 用户新提供的六图应用

[附件说明](</C:/Users/boss0/.codex/attachments/a2c12062-6ee8-4163-a842-0cade731411e/Pasted text.txt>)对应 AI 应用 `2104148114306322433`，与上述两个应用／工作流不同。它提供六个图片槽与一个视频槽，示例图 1 有值、图 2–6 为 None。备注写有“动作迁移需要制作首帧图”。因此容量更大是事实，完全不需要场景首帧整理、质量更好或能稳定锁定两个人物均未验证。

其默认只加载 7 秒源视频，直接用默认值不能保留 16.3 秒全片。新 v2 run、上传响应及 taskId 层级也与当前 provider 不同，切换需要适配与测试，不是改 ID。六图应用本轮未提交付费任务，也未接入默认路径。

后续已读取其公开应用页和输入节点数据：确认应用自述为 H3 多参考双采样，并有作者发布的双人替换案例。针对四张独立参考的需求，建议将六图作为目标接入路线，验收通过后切换默认；完整内部连线与本项目画面效果仍未验证。详见[六图应用评估](SIX_REFERENCE_ASSESSMENT_2026-10-14.md)。

## 本次落实

取消平台固定的逐段首尾图生成；按已使用成功的通用三图模式增加角色引用、快照、预算确认与真实输入审阅。产品＋宝宝＋妈妈正好占三图；同时再加独立场景图超出本次合同。是否整理额外场景图应由实际缺陷和用户选择决定，不能自动变成开工前提。实现与上线边界见[实施记录](../../implementation/2026-10-14-direct-reference-video.md)。
