# 08386 成片失败与 Hypit 实际执行核查

2026-10-14。任务 `cmv829roe002grs0j8qdg533l`。用户已观看并拒绝成片。本次读取用户验收记录、原片接点／成片抽帧、产品与冻结参考图，以及生产数据库和本任务工作目录；未生成、上传、修改任务、重启服务或改变源码／专家包。

## 结论

本单不满足连续穿衣复刻要求。用户提出用首尾帧与参考图共同约束分段，方向合理：必须补上每段起止穿着状态和跨段连续性。但本轮没有做隔离变量的生成对照，不能把全部失败归因于缺少首尾帧，或宣称只要加首尾图就必然修复。

本次确实通过 Hypit Runtime 执行了四段 H3 请求；证据是数据库中的 buildId／RunningHub taskId、每段持久化的 Hypit 回执、SVML/SVRun 和导出视频。不是仅凭代码或项目命名判断。

## 实际执行证据

服务器 HEAD 与当前本地 HEAD 均为 `4f05055c3602b0f5de8ab48eeda22c30c09a71fd`。web 与 worker 使用同一镜像，均于北京时间 18:54:37 创建。本地 Expert manifest 当前为 0.3.1；未另外检查 WorkBuddy 的安装目录。

数据库：任务 completed / render，revision=33，direct_references，imageCalls=0；创建时间北京时间 20:03:26，最后更新 21:14:53。审计记录含 `mcp_prepare_video_job`、20:13:40 的 `mcp_render_video_job`、后续查询和下载。

| 段 | 源窗口／保留方式 | Hypit buildId | RunningHub taskId |
| --- | --- | --- | --- |
| 0 | 0–5s | bld_20261014T121349446Z_E68E2C911D | 2110343368386240514 |
| 1 | 5–10s | bld_20261014T122952852Z_DFE24F94D3 | 2110347390866382849 |
| 2 | 10–15s | bld_20261014T124532212Z_B5BEC1623F | 2110351392203042818 |
| 3 | 12.3–16.3s，生成后裁去前2.7s | bld_20261014T130155268Z_CBB6AD9A17 | 2110355467665633282 |

服务器目录 `/srv/lampstage/video-work/cmv829roe002grs0j8qdg533l/segment-0` 至 `segment-3` 均包含 `video.svml`、`video.svrun`、`hypit.runtime.json`、`hypit-submission-intent.json`、`hypit-build-receipt.json`、`.hypit/results/.../result.json` 和对应 `hypit-export-<buildId>.mp4`。本地回执的 buildId 与数据库逐段一致。

实际 runtime provider 为 `hypit-provider-runninghub-product-v6`，endpoint 为 `runninghub.account01`，instanceType 为 ultra。当前 provider 将三个图片输入映射到 RunningHub 节点 7/8/9，源视频映射到节点6，提交既有三图工作流 `2102537586127491074`。本次没有接入六图应用。

调用链为：WorkBuddy 专家 → Lampstage MCP/API → 视频 worker → Hypit check/plan/build 与回执查询／导出 → RunningHub H3 → 平台 FFmpeg 合成。证据确认 Runtime 的使用；不能由此推断专家本地读过 Hypit SKILL 或完成了 Hypit 所描述的全部导演、选段和审片工作。

## 确认的输入与规划缺口

四份实际 SVML 均传入 `reference-0.png`（产品）、`reference-1.png`（宝宝参考）、`reference-2.png`（妈妈参考）和 `source.mp4`，没有专用 firstFrame/lastFrame 输入。三张图的哈希分别与用户记录中的冻结图一致；四个源片段的文件哈希各不相同，ffprobe 显示 5/5/5/4 秒、150/150/150/120帧、720×1280。不能把失败解释成没有传参考图或四次上传了同一个片段。

**四段提示词完全相同。** 四份 SVML 的 direction 文本均为2972字符，SHA-256均为 `d93d30042892a3939ed8c4e5a9134f286dc97464aa65411caff3115a03bed8b6`。每段都包含完整的“举衣展示→铺上衣→穿袖→拉裤→扣合→完成展示”指令，而没有仅针对该段的前态、操作、后态与结束画面。

代码依据：[processor.ts](../../apps/web/lib/video/processor.ts:278) 每次调用同一 `referenceVideoDirection(refs, job.instructions)`；[reference-inputs.ts](../../apps/web/lib/video/reference-inputs.ts:93) 没有接收片段索引或动作状态。平台虽然串行执行四段，但没有把上一段成片或经确认的结束状态传入下一段。串行执行本身不建立画面连续性。

这是明确的规划缺口，也与第1、2段开头重新举衣展示的可见现象吻合；它是有证据支持的强解释，尚未经单变量对照证明是唯一原因。固定时间切片与没有穿着状态参考也同时存在，不能忽略。

## 如何理解“首尾帧＋参考图”

对于本单连续穿衣，起止画面应明确宝宝的姿势、衣物穿到哪一步、手在哪里、机位和场景如何接续；人物／产品参考则负责稳定外观。两类信息承担不同职责，不能仅用全片共用的三张静态参考替代阶段状态。

但当前三图 provider 明确拒绝专用 firstFrame/lastFrame；旧 legacy 的 opening/ending 也只是普通 ReferenceImage，并非硬性锁定首尾帧。直接恢复旧流程，会再次占用原本用于人物的槽位，而且不能凭“首尾”文件名保证首尾约束有效。

合理的后续验证是：先依据源片重建动作阶段；每段只描述自身操作；准备与源片动作对应的新人物／新产品起止状态图，并核对所选模型／工作流实际如何使用这些图。若同时传产品、宝宝、妈妈和两张状态图，至少需要五个图片位置，或经实测有效的场景组合参考方案。六图容量够不等于已证明具有专用首尾帧约束。

先验证两个相邻短片段，分别验收段内动作和跨段接点，再决定是否生成全片。此处只是验证设计，本轮没有执行新生成。已有不合格输出的尾帧不能不经检查就直接传给下一段，否则会沿用错误。

## 验收记录中需要收窄的表述

原记录：[REVIEW_08386.md](<C:/Users/boss0/WorkBuddy/2026-10-14-19-26-52/lampstage_08386/REVIEW_08386.md>)。本次不改写原记录。

- 接点与成片抽帧可确认重开场、画面跳位、旧图案残留和穿着状态不连续；但逐秒抽16帧不等于连续播放，不能仅据此证明“七个动作零个发生”。部分抽帧可见穿上的上衣／袖子和手部操作，需要与原片逐段对照。
- 489帧和接近原片的时长证明输出长度，不证明原动作完整保留。
- 音量均值、峰值相同不证明音频逐字节一致、无重复或同步。平台代码会重编码源音频，本轮也未实际听音。
- 商品图可见圆形扣件，而记录将衣物概括为系带式；动作说明与产品结构应重新对照，不应以概括替代逐动作核对。
- 一次失败证明本次素材、提示、分段和工作流组合失败，不能证明所有 H3 或所有多参考模式无法完成双人物＋产品替换。

历史获认可的案例包含按动作选段、穿着／场景状态参考、修正和选片，见[实际生成方式核对](../knowledge/video-replication/DIRECT_REFERENCE_EVIDENCE_2026-10-14.md)。将其简化成固定三图＋自动时间切片并直接跑完整片，缺少必要的分段和接点验收。本次需要修正的是制作方案，而不仅是接口是否成功。

实际费用仍未核实。记录保存的 maxCoins=100，estimatedCoins/perSegmentCoins=null，pricingBasis=unpriced_technical_cap；这些字段不是已扣费金额。
