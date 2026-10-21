# 项目记录模板

项目目录保留：assets/、frames/、outputs/、.lampstage-trial/project.json、requests/、plan-vNNN.md、process-log.md、image-review-vNNN.md、video-review-vNNN.md。每次方案修改另存版本，不覆盖已提交模型请求对应的计划。

计划表：对象（人物／商品／场景／镜头）、保留／替换／新增、目标来源、参考用途、禁止继承的源片外观；动作表：源帧窗口、前态、接触过程、后态、完成与失败判据、真实依赖。成功案例参数仅供追溯。

`process-log.md` 每条包括：本地时间与时区、操作者/工具及版本、意图、输入文件SHA256/资产ID、有序参考和用途、源窗、目标时长与尺寸、动作完整要求、请求ID/任务ID、实际状态、输出文件SHA256、证据、下一步。图像/视频提示词可保存在私有项目，不进入专家分享包。

视频轮询另记：每次查询时间、原 status、trial_poll_action、任务ID、安全失败码、首次查询与截止时间、查询次数、是否调用过一次 reconcile。`failed`/`cancelled` 记终态失败，`attention`/`unknown` 或查询上限后的未决单独记录；没有任务ID的未知 POST 记原 request_id、最多3次恢复查询及最终结果。未决不写成失败，不重复生成。

恢复查询另分`recovery_not_found`和`api_unavailable`，保留`acceptance:unresolved`；记录提交的`rejected`/`unknown`、安全错误码与http_status。active仅是账户容量快照，不用于证明某请求是否受理。统筹恢复时另记原账户连续性、原ID、原参数摘要、恢复次数与新找回回执，不能抹掉旧unknown。

审阅记录：对象与hash；实际查看/播放的方法；首帧、末帧、关键中间动作的时点；身份/衣物/商品/场景/双手/姿态/镜头/停留/接缝/音轨逐项结论；通过或具体缺陷；谁判断；未知项。不要只写“符合预期”。没有播放就不得填播放通过。

0.1.6起视频另存原始工具参数与preview的effective_request_body/effective_prompt_sha256/ordered_reference_purposes。意图request_sha256按实际编译后付费body计算；该有效prompt与原prompt分列，不能把版本升级后的编译结果倒写进旧unknown。成功案回归控制与本次新商品候选分别列委托范围、复用来源和新生成ID，不能混充成果。

0.1.7图片另记实际HTTP和安全固定码。仅422/reference_image_unavailable为明确前受理拒绝；未列码/网络/503仍unknown。旧版本丢失详情的422保留unknown，不能凭本地代码或active计数倒改。当前素材读取诊断与历史受理对账分列；没有收费回执字段记unknown。原始可调用参数不得填OMITTED等哨兵，占位说明放metadata且保留真实出站body/hash。

分别记录整段候选结论、可用区间结论、可用参考帧结论；局部资产附候选任务ID、文件hash、帧号／时间点、选取理由和限制。整段失败不自动否定全部局部，局部可用也不代表整段通过。

费用表：request_id、job_id、模型/供应商路线、平台quoted_credits、charged_credits、refunded_credits、billing_mode、供应商成本及证据来源。区分工具调用次数、上传请求次数、模型受理次数和实际生成次数。未知回包单列，不以0替代。

分享前仅分享专家根目录，项目目录、素材、成片、日志、账号和凭据都在包外。
