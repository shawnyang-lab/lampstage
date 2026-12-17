# 从商品事实到原创视频

原创分镜同样适用[短段提示词和剪辑余量](customer-workflow.md#本次计划预算和单次提交)。用已审脚本的动作和转场确定切点，例如把“旋紧杯盖”的操作留在一个看得清盖沿的镜头，将独立的外观展示接在动作完成之后。

没有参考片时使用original_script路径，不伪造原片或动作分析。先按[商品理解](../../product-understanding/SKILL.md)核型号、结构、规格和证据，未知性能、认证或效果不能补写。

每个新原创任务及阻塞后恢复，**首张生成图之前**调用 `vrd_check_connection {}`，核已认证返回的 `video_readiness.contract_version` 为 `lampstage-video-readiness@1` 且 `original_images.available:true`。认证成功不等于原创视频可用；缺字段、未知版本、旧服务、畸形或不可用时停止新增图片/视频生成，保留已备素材，不转历史制作链。就绪快照不代替后续 preview、预算、素材与最终受理。首图前明确本次图片张数、重画次数、Token上限及视频尝试次数；`0Token` 不证明上游免费。

准备三份独立创作资产：product_brief（事实及型号范围）、concepts（创意假设及用户选择）、script（逐镜头动作、事实/卖点、口播、字幕、CTA及声音策略）。每份资产均绑定真实文件和SHA；concepts与script要记录作者和来源，不把结构校验当原创权利证明。逐项审核分别覆盖事实/证据/型号范围、创意事实使用与选择、脚本动作和声音等内容，缺选择或审核应保持needs_review。

已有本地创作目录与实际creation-spec后，从专家根执行：

```powershell
python scripts/vrd-customer/init_expert_project.py --dest "C:/work/original-v1" --original-project "C:/work/authored" --creation-spec "C:/work/creation-spec.json"
python scripts/vrd-customer/validate_plan.py --plan "C:/work/original-v1/edit/production-plan.json" --project "C:/work/original-v1"
python scripts/vrd-customer/expert_status.py --project "C:/work/original-v1"
```

creation-spec必有creation_assets、creation_reviews、segment_references、request_durations。creation_assets按product_brief/concepts/script分别提供 `{file,sha256,version}`，version须与对应JSON资产内版本一致。creation_reviews是审核数组文件的 `{file,sha256}` 绑定，不是直接内嵌的审核数组；该文件的每项使用 `vrd-creation-review@1`，记录资产种类、SHA、真实reviewer、时间、证据与各项checks。segment_references按segment_id映射实际图片引用列表，request_durations按相同segment_id映射请求秒数。初始化不会代写三份创作资产、审核记录或语义结论；实际字段校验失败须修正材料，不能关闭校验。

每段客户原创调用使用恰好3张已审核图片，区别于上面的3份创作文档。图片可按[多参考图片工作流](../../image-generation/references/multi-reference-images.md)制作；首图前建立本次明确授权的预算，每次图片生成有独立费用和输出数授权，预算预留不等于生成。图片接口支持 `"1_1"` 与 `"9_16"`：先核对线上 `capabilities` 的 `native_portrait.enabled`，启用后竖屏视频首/尾帧关键图优先用 `"9_16"`，白底商品标准全貌图用 `"1_1"`；**禁止通过省略 `aspect_ratio` 来碰运气**。检查实际图片的商品结构、人物、场景和动作状态，取得真实可用asset_id，不用output_id代替；哈希、解码与结构性ready不能代替这些语义检查或用户接受。

`vrd_prepare_platform_video` 的plan_origin必须为original_script，reference_assets恰好3项，每项仅asset_id/file/role/label；禁止motion_file或motion_asset_id。其余必填参数与[客户工作流](customer-workflow.md)相同。提示词、图片、时长、脚本与已审核创作资产必须一致，不能以历史six-reference/direct任务替代。

当前原创调用是分段的固定三图模式，本版逐段时长校验支持 3 至 15 的整数秒，线上可用性与价格另按已认证的就绪状态及预览确认；不支持零图、任意图数或混入参考视频；不提供一键自动撰写/观察/接受，也不保证口播、字幕、CTA与商品细节必然正确。脚本或接口暂不支持的音频、时长或字段要求应明确阻塞，不删用户要求伪装满足。Node/Python的离线验收不证明生产能力已开启。

明确本次独立Token预算后只提交一次，未知结果按[原任务恢复](customer-recovery.md)，先读本地call_record和原ID；不能换ID或重POST。只有确定未提交，才刷新preview/报价并在现有授权覆盖时提交一次。下载后按[审核流程](customer-review.md)核每段实际商品结构、动作、事实、口播、字幕、CTA、声音和完整EDL。任何后续变化按[修订规则](customer-revision.md)创建新审核与预算，不继承旧通过标记。
