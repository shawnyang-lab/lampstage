# 候选审核、完整剪辑与交付

平台completed、下载成功和技术解码都不能代替实际审片。对每段候选播放、观察动作先后与覆盖，检查人物、商品结构、背景、文字、画幅及接续；有音轨时听音。没有对应观察能力时保留待审，不将合成材料写成真人验收。

## 对实际候选运行技术QA

从专家根执行，video使用项目内实际相对路径；reference仅在需要且确有已授权源片时提供：

```powershell
python scripts/vrd-customer/qa_media.py --project "C:/work/project-v1" --video "candidates/A/actual-output.mp4"
python scripts/vrd-customer/expert_status.py --project "C:/work/project-v1"
```

技术报告保留真实SHA、解码帧数、时间戳和音频事实。可选 `--reference` 做实际音频比较；`--overwrite-evidence` 会改已有证据，不能为修复旧结论无理由覆盖。技术QA不声称商品事实/动作或声音语义已经正确。

逐段审核记录在项目 `records/qa.jsonl`，使用实际 `vrd-segment-review@2` 合同，绑定 `scope:segment_acceptance`、候选file/SHA、segment_id、当前plan_context_sha256、真实reviewer及证据。required_action_ids中的每项须有action_checks，记录实际候选帧窗、结论与证据；证据为项目内文件、SHA及kind。工具不会自动产生有效的语义审核，也没有单独的MCP“接受候选”工具。审核者缺观察或证据时不得造通过记录。

原创还要逐项核商品结构、事实、卖点、口播、字幕、CTA与音频的实际呈现；描述或计划声称有某项，不证明画面/音轨实现它。片段选择记录必须匹配被接受候选。旧审核只对其绑定的字节和上下文有效，更换素材/计划、接续尾帧或候选就须重新核验。

## 完整EDL与交付

在 `edit/edl.json` 明确输出、帧率、顺序、每段真实file、in_frame/out_frame、speed、action_items及audio策略。检查剪后范围确实覆盖已审动作，不能只核“每段都存在”。声音来源、时间窗和脚本关系须一致；静音要求在BRIEF明确为 `- 音频: none`，且EDL和实际媒体一致，不能用空字段推定无声。

```powershell
python scripts/vrd-customer/assemble.py --project "C:/work/project-v1" --edl edit/edl.json
python scripts/vrd-customer/qa_media.py --project "C:/work/project-v1" --video "final/customer-v1.mp4"
python scripts/vrd-customer/delivery_status.py --project "C:/work/project-v1" --video "final/customer-v1.mp4"
```

final文件名须与本次EDL真实输出一致。`--allow-unaccepted` 只用于明确标记的预览，不是交付门禁旁路。合成后完整播放并记录visual/action/playback/audio各范围的真实审核、媒体摘要和证据；不适用音频也要有可核原因，不能默认为通过。完整审核合同为 `vrd-review@2`；用户接受只允许实际human声明，agent或工具不能代用户接受。

交付时展示完整文件和分段材料，说明已完成、未通过和待审项，以及[已核Token事实](customer-recovery.md)。`qualified_delivery`是本地门禁结果，不等同用户接受或真实商业效果。合成测试只证明指定技术路径，不能据此宣称真实生成、质量、成交或提速已验收。
