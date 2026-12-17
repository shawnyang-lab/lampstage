# 候选审核、完整剪辑与交付

## 穿脱动作复核

启用 product_scope 时，用 `--structure-segment` 输出区域逐帧图。每个 structure_reviews 项都要填与本镜 exclude_terms 原序相同的 `excluded_terms_checked`，给出具体所见和位置关系作为 reason。确认逐帧没有别处的标志或结构移入目标部位，才可写 `no_transfer: true`。框里同时出现前襟和袖身时，核对结构连接在哪一块布料上。只要无法确定，就不放行。

启用 sleeve.bridge 后，候选及剪辑成片按各自帧号复查。sleeve_timeline 中覆盖第三个动作点的区间必须是可见的 inside，逐项确认 same_view、forearm_visible、cuff_empty、supported 均为 true。看清衣边滑过手腕及前臂，不能用已穿好的画面代替。

使用 qa_media.py 的穿脱扫描，查 wear_scan[].camera。对固定区缩至 24×24，比较 RGB 平均绝对差。三张参考最大差超过 24 时先核对构图。实际帧与最近参考的差持续至少三帧高于 max(36, 2×最大差+12)，且进出两端相邻帧差均达到 30，会阻止验收。只在镜内比较。其他突变或持续偏离需逐帧查清，在对应 wear_reviews 项加入 camera_review，核对原始 jumps、drift_windows，填写 observed（至少六字），证实连续才可填 continuous 为 true。复核时从视频重新计算。强光和遮挡可能误报，相近颜色的切换可能漏报。没有告警仍须目检动作。

有 `hand_pose` 的穿袖镜头在每个看得清手部的区间逐段填 `hand_view`（palm、partial_palm、side、back）、`wrist_continuous` 和 `digits`。发现变化时拆分时间段，在 observed 里说明托点、手腕和衣边顺序。先核对起态。保持时不能突然翻面，转动时要看到中间侧面和计划中的终态。手在衣内、腕端只露指尖或被遮挡时，手面留空或写 hidden，不猜衣下姿态。查看衣边怎样从指尖越过手腕和前臂。检查原速与剪辑后的动作，前后审核分别绑定实际帧号。袖管跳过手掌、指头长短突变或下手消失时退回。

穿袖或露手的每条 `wear_reviews` 还要写 `sleeve_timeline`。先逐帧看，再按连续状态分段。每段填 `frames`（左闭右开）、`stage`、`side`、`arms`、`cuffs`、`connected`、`visibility`、`observed`（具体所见至少六字）。只数目标侧的一臂和唯一腕端，确认袖管与肩臂连贯才写 true。片段用片段帧号，成片用全片帧号，覆盖报告窗口的每一帧。

- 穿袖按 ready → entering → inside → tips → out 检查，到计划末态为止。露手按 inside → tips → emerging → out 检查，从计划起态开始。同态可拆分，不跳过、不倒退。visible 表示有证据看清该阶段，里面的手被袖身自然包住可以看见衣袖包覆状态。仅 entering 和 inside 允许部分区间被遮挡并标 occluded。入袖至少有一段必须看清。
- 将起态、接触、移动、完成四帧与各阶段核对。移动帧必须展示中间过程，完成帧必须看清末态，合成映射要实际保留四帧。若看不见手从何进入，或出现两处罗纹袖口、肢体增减，退回对应镜头。不能用可见的末态替代过程证据。

- 片段使用 `qa_media.py --project P --video candidates/A/clip.mp4 --wear-segment A`。已有商品结构区时同传 `--structure-segment A`。整片运行常规 QA 时使用合成映射自动确定各镜范围。无计划的旧片可加 `--wear-range 69 92` 单独诊断，帧号从零开始且不含结束帧。独立诊断不能替代正式审核。
- 逐一查看 `report.json` 中 `wear_scan` 每个镜头的所有图页。第 1 组看全幅数量和遮挡，第 2 组看接触关系，第 3 组看下缘。每组逐帧检查。下四分之一出现持续两帧以上的新增浅色块可能触发 `alert_windows`。深色、多指、穿模、画面其他位置及单帧错误仍靠看图。正常手臂和内搭也可能触发提示。
- 独立观察保留原字段，增加 `wear_reviews` 数组，顺序与报告一致。每项写 `segment`、`frames`、`result`、`contact`、`periphery`、`visible_results`、`alerts`。接触与外围分别写具体所见。按动作顺序在 `visible_results` 中逐项记录 `action_id`、`frame`、`visible`、`what`。帧号必须对应本动作四个节点中的末帧，合成后使用 `output_steps` 的末帧。结果可见才填 true。逐项解释每个提示的 `frames`、`reason`。只有实看能确认是正常内容才填 `result=explained`，无提示填空数组。发现异常或遮挡无法验证，按失败流程记明原因，不得填 pass。
- 将图页逐张作为 frames 证据。整片的 visual 事件也须提供 observation 引用并列入 evidence，观察文件含该审片员的 `observer`、成片的 `candidate_sha256` 与上述数组。检查重编后实际画面，不能搬用候选的判断。
- 修复顺序为先查同单已有可用连续动作，再判断能否只调整取景。外围问题可以试裁，保住规定动作、商品及支撑。接触错误、核心动作不可见或必须保留全身时，不用裁切掩盖。回到对应分镜规划，优先重选现有素材。仅在有授权和新方案时考虑付费。任何提示都不触发重投。

平台completed、下载成功和技术解码都不能代替实际审片。对每段候选播放、观察动作先后与覆盖，检查人物、商品结构、背景、文字、画幅及接续。**复用原片音轨（`source_copy`）时，禁止调用宿主付费“音频转文字”工具读取 `.wav` 产生额外费用；只用本地 `ffprobe` / 电平检测验证音轨流、时长与有效信号，实际听音验收交给用户亲自播放成片确认。** 没有对应观察能力时保留待审，不将合成材料写成真人验收。

## 对照本段要求审片

- **主体与质感。** 在候选中选取角度可比、细节清楚的画面，与指定参考并排核对本段已锁定的特征；跨镜头再看一次。明确不符记为失败。遮挡、模糊或视角差异使特征无法判断时，先查本段其他画面，仍看不清就记待核。身份或款式是否一致、画面是否达到用户要求的质感，分别给出结论。
- **动作与结果。** 正常速度播放每项必需动作，再在发生处定位候选帧窗。逐项确认正确对象、规定的操作过程、次数、顺序和结果。例如要求展示两个卡扣依次压紧，就分别指出它们各自锁紧的时刻。若只看见最后都已锁紧，要求展示的压紧过程仍然缺失。把缺项及位置写入对应的动作审核记录。
- **镜头与接续。** 连播动作前后及剪辑接缝，核对已完成的状态是否按计划延续，是否因额外跳切而丢失操作。以已审源片或原创分镜为准：计划中的切镜照常保留；若切到同一事件的另一个视角，仍要检查切前切后状态相接。用户允许的转场、时间跳跃或重置按计划判定。

必需项有明确错误时，该段审核失败；缺少判断依据时保持待审。用对应候选和帧窗说明原因，返修后在新候选上复核。
## 独立观察

每次复核使用新证据文件。不能复用制作人身份、旧评语、旧通过记录。独立观察者先看匿名源片和候选，记下每次接触与变化，再对照商品和本单要求。先记观察，再按同义归一。不能把生成计划直接当作观察结果。看不清时注明镜号、帧号和缺什么，保留待审。角色、独立性、实际观看均须如实声明，脚本只能检查记录的一致性。

两类 `--observation` 文件均在项目证据目录保存 JSON 对象。`observer` 对应命令的复核人，`segment_id` 指当前镜头，`source_sha256` 指原片。`isolated` 仅在独立上下文中为 true。`access` 取 `frames` 或 `playback`。`source_events` 与 `observed_events` 是先后独立写下的两组事件，逐项包含 `id` 和 [源动作的八个观察字段](customer-workflow.md)。前一组描述原片，后一组描述最终提示词或候选画面。`changes` 列本镜授权变更。`additional_events` 和 `uncertainties` 分别列新增动作与疑点，存在任何一项就不能通过。

- 计划复核另填 `prompt_sha256`、按顺序的 `reference_sha256` 和逐事件的原文摘句 `instruction_excerpts`。核对起态、商品和支撑，分别写 `start_matches/product_matches/support_matches` 布尔值。先让用户逐镜看原片首帧与首图、末帧与尾图的对照，再批准确实看过的图。缺一组就不能代批。
- 熊标、扣件、袖口或托举接触点容易被全身缩略图掩盖。独立看完原速候选后，按实际位置在首次运行 `qa_media.py` 时追加一个或多个 `--detail-region X Y W H START END`。坐标为未旋转解码画面的像素，帧号从 0 开始，含 START、不含 END。每页最多 36 帧。按动作前、中、后分别覆盖目标位置。移动出界或被遮挡时回看整帧，不能当成图案消失或动作完整的证据。报告中 `detail_pages` 给出坐标、帧号和图表哈希。将核对过的局部图用 `--evidence 文件:frames` 绑定到审片记录。
- 已声明 `structure_regions` 时，首次质检同时传 `--structure-segment S07`（换成实际镜号）。核对 `structure_pages` 各区域从第 0 帧到末帧含停留段的每一页，每页均用 `--evidence 文件:frames` 绑定。独立观察文件的 `structure_reviews` 中按同名区域填写 `result` 与具体 `reason`，如 `{"hood":{"result":"fail","reason":"第 4 帧帽边出现耳朵"}}`。被遮挡时回看完整画面，证据不足记 pending。逐区通过后仍需独立核对动作、身份、商品和场景，再按原片速度查接点，技术解码通过不能代替验收。
- 声明了 `part_states` 的镜头，在独立候选观察的 `part_timeline` 中按同名部件填写连续区间数组，从第 0 帧到解码总帧数，左含右不含。每段记录 `frame_range`、`phase`、`count`、`contact` 与具体 `reason`，任一项变化时另起一段。先看全帧再查局部，记录实际所见。数量不符、无接触移动、状态提前变化都应拒收。
- 可动部件依次标为 `before`、`moving`、`after`，与动作四个帧号的起态、接触、过程、结果一一核对。接触帧和移动区间必须有接触，静止部件标 `fixed`。完全遮挡或出画用 `hidden`，数量和接触均填 null，理由注明遮挡来源。关键时刻被遮住时保留未决状态，不以相邻帧猜测。例：`{"frame_range":[20,29],"phase":"moving","count":1,"contact":true,"reason":"手指捏住唯一拉头上移，指尖下方衣缘合拢"}`。
- 固定部件也要在同镜受控动作的起始帧与过程帧可见。仅在起始时露出、手部动作中全程被遮住的，不能确认始终固定。收尾时出画按 hidden 如实记录。
- 对 progressive 图案，翻起前遮住填 hidden。接触后先看到图案局部才可填 partial、count 1，展开完成时必须为 fixed、count 1。若从背面直接跳到完整图案，保留帧号并退回。还原原速后至少留一帧局部和完成帧。
- 带 opening 的镜头先看原片，再查穿着图。将核实过的 action_cues 与 part_states 写入独立计划观察。在同一张 product_detail 图的左右部件 checks 中逐个记录 edge、lining、position_pct。只有从髋部敞开到领口、内搭相符、拉头位于起点时，才写 open、对应的内搭描述、0。髋部短缝或胸口已合上要退回。
- 候选片从翻片完成帧到片尾逐段检查。每侧在 part_timeline 中分别写 edge 和 lining，开口变化就分段。固定侧始终 open，移动侧依次 open、closing、closed。前两态须见指定内搭，闭合后 lining 填 null。固定拉头可见时 position_pct 为 0。遮挡时诚实记录 hidden，单独检查仍可见的开襟与内搭。
- 起拉后直到拉头到位须连续确认接触，无法观察时保留未决。按拉头在两端之间的位置核对前半程和后半程，两段都要直接可见，不能以手指或已合拢的下摆代替。按原速再查两段证据和展开完成帧是否还在。
- 对 travel 部件，用计划指定的两个商品部位为起点和终点。画面中可直接辨认时，分段填整数 position_pct。仍在起点填 0，移动时按沿衣边的相对位置填 1 到 99，到达终点填 100。位置不能倒退。镜头推近、手已上移、下方衣缘合拢都不能单独证明拉头位置。被遮挡时填 hidden，位置、数量与接触均为空。起态、触碰、移动、终点四帧都必须能直接核实并保留在原速成片内。
- 对指定为零件数的素净区域，只在区域清晰可见且没有指定附加件时登记 fixed 和 count 为 0。指尖、翻折或画外遮挡填 hidden，数量与接触填 null。显露动作结束帧及后续受控动作起始和过程帧都要可见。核对整段和还原片，记录异常首次、末次帧号。可见时出现多余件即拒绝；不要把链齿或被挡住的拉头误计为额外附件。
- 先独立看完单镜，再查 `qa_media.py` 输出的 `suspected_cut_frames`。每个值是新画面首帧，帧号从 0 开始。放大前后帧检查手、人物、图案、机位。真实跳切或无法判断均不得通过。检测误报时，把报告的 `cut_evidence.file` 用 `--evidence 文件:frames` 附上，独立观察文件的 `cut_reviews` 按帧序逐项写 `frame`、`result`（仅连续才填 `continuous`）和 `reason`（说明哪处细节证明连续）。没有检出切点仍要检查逐渐形变。
- 候选复核另填 `candidate_sha256`、实际盲审标记 `blind_first`、每项动作的 `steps` 四帧数组。`visual` 下 `product/identity/scene/support/continuity` 分别写 `pass`、`fail` 或 `pending`。遮挡前后复核同一商品、人物与背景。童装分支额外看图案、两侧结构、袖口、前片和承托。只见结果不能证明过程。

## 对实际候选运行技术QA

从专家根执行，video使用项目内实际相对路径；reference仅在需要且确有已授权源片时提供，建议同时传入 `--reference-guide` 生成导引片与候选片首/中/尾对比图 `compare_guide_vs_cand.jpg`：

```powershell
python scripts/vrd-customer/qa_media.py --project "C:/work/project-v1" --video "candidates/A/actual-output.mp4" --reference-guide "inputs/guides/r1/guide_A.mp4"
python scripts/vrd-customer/expert_status.py --project "C:/work/project-v1"
```

技术报告保留真实SHA、解码帧数、`output_fps`（生成模型多为 `24/1` fps，而源片多为 `30/1` fps，写 EDL 与换算 `in_frame`/`out_frame` 必须以 `report.json` 中真实 `output_fps` 与 `frames_decoded` 为准，严禁硬按 30fps 估算）、时间戳和音频事实。可选 `--reference` 做实际音频比较；`--overwrite-evidence` 会改已有证据，不能为修复旧结论无理由覆盖。技术QA不声称商品事实/动作或声音语义已经正确。

**严禁橡皮图章式批过：** 若未打开 `grid_every4.jpg`、`head_tail.jpg` 与 `compare_guide_vs_cand.jpg` 逐帧核对身份、服装色块/印花/双侧结构与必需动作是否一致，严禁调用 `record_review.py segment-review --result pass`；只要发现人脸回归原片、无关帽子残留、颜色/结构违背计划、或缺失核心动作，必须如实标为 `fail` 并说明定位帧号，严禁将未过审候选写入 `edit/edl.json` 拼进成片。

逐段审核记录在项目 `records/qa.jsonl`，使用实际 `vrd-segment-review@2` 合同，绑定 `scope:segment_acceptance`、候选file/SHA、segment_id、当前plan_context_sha256、真实reviewer及证据。9:16 裁切前要确认主体和双手落在中心安全带（默认 `safe_width_ratio=0.92`，对应原方图居中约 `51.75%`）；商品细节参考图严禁复用 AI 首帧图，拉链/按扣开合状态必须与本段目标态一致。`qa_media.py` 仅生成技术检验报告与拼图；确认画面与动作全部达标后，使用官方 CLI `record_review.py segment-review`（严格校验技术解码报告、`required_action_ids` 帧窗与实体证据后写入 `records/qa.jsonl`）：

审片核对 `compare_guide_vs_cand.jpg`、`grid_every4.jpg`、`head_tail.jpg` 时，以下任一通用缺陷都必须判定 `fail`，禁止标记 `pass`：

1. 主体或肢体凭空闪现、消失或穿模；
2. 要求演示的物理状态变化（组装、开合、点亮或拿取）在前几帧瞬间抢跑完成，或全程未发生；
3. 支撑物或配件悬空变形、多手断指，或醒目标识串位到无关部位；
4. 源片中应被替换的旧人物、旧背景色块或旧配件回潮重现。

## 首段与逐镜复核

真实试片受本单明确授权、次数和报价限制。先只做已授权的代表镜头，合格并由用户确认后才推进后续镜头。失败请写 `--result fail --note`，注明时间、失真和证据。重新生成需要在授权范围内。

```powershell
python scripts/vrd-customer/record_review.py segment-review --project $p --segment-id A --video candidates/A/actual-output.mp4 --result pass --reviewer-kind agent --reviewer-id $observer --reviewer-method "independent_visual" --technical-report evidence/qa/report.json --observation evidence/candidate-A.json --action-check "action_1:12:30:pass:evidence/qa/grid_every4.jpg:frames"
```

示例帧窗 `[12,30)` 只适用于起态 12、结果 29 的观察。起态、接触、过程、结果按候选真实帧号写成 `steps=[[12,18,23,29]]`，每项动作单独给一次 `--action-check`。审核事件自动派生 `edit/action-matrix.json`。不得手改矩阵补过。旧项目没有证据时可取回原结果，不能追认为通过。

原创还要逐项核商品结构、事实、卖点、口播、字幕、CTA与音频的实际呈现；描述或计划声称有某项，不证明画面/音轨实现它。片段选择记录必须匹配被接受候选。旧审核只对其绑定的字节和上下文有效，更换素材/计划、接续尾帧或候选就须重新核验。

## 完整EDL与交付

下载后先看候选实际时长、帧时间戳和末尾画面。若尾部回跳到较早状态，从最后一个必需动作或停顿向后查到回跳的第一帧，把出点设在该帧之前（`out_frame` 为不包含的边界）。仅在有多余帧时裁剪；按真实动作和转场决定保留范围，勿按请求秒数或固定帧数统一截尾。若回跳侵入必需动作，或剪掉后会破坏台词、节奏或已审尾态，就将该问题交回分段审核。试接相邻段，核对接缝两侧状态、最终时长和声音同步，再确定 EDL。

`edit/edl.json` 逐段指定文件、`in_frame/out_frame`、`speed`、`action_items`，写明输出帧率、尺寸及 audio 策略。变慢至 3 秒的引导用 `speed=guide_retime` 还原。例如 1.2 秒拉至 3 秒，剪辑按 2.5 倍播放。剔除 `pad_hold_s`，核对实际节奏和接缝。静音须在 BRIEF 明示 `- 音频: none` 并与媒体一致。

```powershell
python scripts/vrd-customer/assemble.py --project "C:/work/project-v1" --edl edit/edl.json
python scripts/vrd-customer/qa_media.py --project "C:/work/project-v1" --video "final/customer-v1.mp4"
python scripts/vrd-customer/delivery_status.py --project "C:/work/project-v1" --video "final/customer-v1.mp4"
```

合成记录 `output_actions` 映射到实际输出帧。成片另记技术、视觉、动作、声音、原速播放五项和用户接受，逐项绑定当前成片 SHA256。视觉与动作复核独立于作者，附 `output_actions_sha256`（`vrd_records.canonical_hash`）。连续播放完整成片，再逐接缝回看，记录 `normal_playback`、`joins_checked` 与 `playback_log`。实际听清才写 `heard=true` 并附 `audio_review`。技术音轨无法替代听审。未播放、未听或有分歧都保留待审。

final文件名须与本次EDL真实输出一致。`--allow-unaccepted` 只用于明确标记的预览，不是交付门禁旁路。合成后完整播放并记录visual/action/playback/audio各范围的真实审核、媒体摘要和证据；不适用音频也要有可核原因，不能默认为通过。完整审核合同为 `vrd-review@2`；用户接受只允许实际human声明，agent或工具不能代用户接受。

交付时展示完整文件和分段材料，说明已完成、未通过和待审项，以及[已核Token事实](customer-recovery.md)。`qualified_delivery`是本地门禁结果，不等同用户接受或真实商业效果。合成测试只证明指定技术路径，不能据此宣称真实生成、质量、成交或提速已验收。

### 局部回剪和全片验收

使用 repair_cut.py 时，一段修片只对应一个明确的母片帧区间。可按时间顺序重复传入 --patch。起帧计入，结束帧不计入。脚本校验逐帧时间戳、帧数、画幅、音轨和输入完整性。只接收恒定帧率、单条 AAC 或无音轨的母片。修片声音丢弃，按母片保留。inspect_changes 是需要查看的变化帧，inspect_holds 是需要查看的低运动区间。两项仅定位疑点，输出始终需要实际看画面。

看每帧的掌心、指尖、袖缘和成人手臂关系，再正常速度连看前后各一镜。遮住的部分写明遮挡。检查衣身贴布、双侧拉链、连脚或露袜、帽型以及摄影距离，特别检查遮挡结束后的边缘。出现另一只袖口、凭空换手、脸部重影或硬切时退回修片。核对整条片子的每个镜头与声音，技术检查不能代替动作和商品复核。
