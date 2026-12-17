# 从参考片到完整成片

先确定用户有权使用的源片、商品/人物素材、目标时长、画幅、声音和动作要求。新视频只使用[客户工具合同](../../../references/mcp-contract.md)中的15工具；历史创建、prepare、render、assemble不能作为新工作入口或故障回退。

每个新任务以及阻塞后恢复，**首张生成图之前**先调用 `vrd_check_connection {}`。在已认证返回中核 `video_readiness.contract_version` 为 `lampstage-video-readiness@1`，`reference_video.available` 为 `true`。连接已认证仍可能视频通道未就绪；字段缺失、未知版本、旧服务、格式畸形或不可用都应停止新增图片/视频生成，保留已备素材，不转用历史工具。就绪只是当时的基础接单快照，后续仍须过 preview、预算、素材和最终受理。首图前也要明确图片张数、可重画次数、Token上限和视频尝试次数；`0Token` 标签不能证明上游免费，不无限抽图。用户本次明确授权的限额才是限额，下面的示例数字不自动适用。

## 建立项目与真实观察

以下命令从专家根目录执行，示例路径均须替换为任务已授权的实际绝对路径。输出目录必须新建，不覆盖旧作品。

```powershell
python scripts/vrd-customer/init_expert_project.py --dest "C:/work/project-v1" --reference "C:/work/source.mp4" --product "C:/work/product.png"
python scripts/vrd-customer/inspect_media.py --input "C:/work/source.mp4" --out "C:/work/inspection-v1" --every 1
python scripts/vrd-customer/detect_shots.py --project "C:/work/project-v1" --video "inputs/reference.mp4"
```

分镜用源片原始帧号，从 0 开始。区间含首帧、不含结束帧。保留首次生成的 `shots.json`，把相对路径和文件 SHA256 放进 `source.shots`。核对镜头时加 `--check-plan edit/production-plan.json`，不重写已绑定报告。遇到切点误检先复查原帧。新片、新版本另建项目，旧记录只读。

`source_review.access` 按实际能力选 `text`、`frames` 或 `playback`。只有最后一种且原速完整看过全片，才可填写 `visual_method=normal_playback`、观察范围和完成状态。附本项目核过的 `frames` 证据。有声且实际听过才写 `audio_result=heard`、`audio_played=true`。复制原声只做了技术检查时用 `source_copy_technical_verified` 并附 `technical_report`。不擅自调用付费转写。

首图前的 `vrd_check_connection {}` 同时提供认证检查；私有档案还需要认证响应中的归属合同，公开能力信息不是认证。对同源片调用 `vrd_find_analysis {library_root,source}`，两者均为绝对路径；核命中记录的源字节、完整观察范围、方法、证据及当前条件。不存在、过期或损坏则重新观察，不能把命中当作本次QA通过。

真实观察完成后，`vrd_store_analysis` 接收 `project,library_root,observation_file,observation_sha256,evidence_map_file,parameters_file`。全部文件参数为绝对路径；evidence_map_file 是证据名称到实际绝对文件路径的 JSON 映射，observation_sha256 绑定实际观察文件字节。参数文件记录本次条件。该工具校验并保存宿主提供的观察材料，不会从 JSON 或文件名自动看懂视频；无宿主模型调用回执时，模型调用数仍为 unknown，不能把库命中宣传成实测节省。

## 逐镜观察与导演决策

1. 在计划顶层写制作人 `creator_id` 和 `brief`。`mode` 取 `strict` 或 `adapt`。分别写明保留项 `keep`、不可改项 `protected`、画幅 `aspect`、声音 `audio`、交付 `delivery`。`changes` 只列本单已同意替换的内容，严格复刻为空数组。删片头前记录 `approved_lead_trim` 的依据，未决先停。两帧闪切不能扩成几秒静止画面。
2. 每镜以 `source_window_s` 和 `guide_spec.source_window_s` 绑定同一段，使用报告原值。打开首、中、末帧，再围绕每次接触看连续 4 至 6 帧，短于 4 帧全部看。按实际帧号运行 `inspect_media.py --input 源片 --out 新目录 --frames 109,110,111,112,137,164`。这只是命令示例，连续区间要跟随实际接触点。把看过的源帧去重升序写到 `observed_frames`。`source_fact` 只写画面事实，遮挡不补猜，`uncertainties` 未清空不得提交。
3. `required_actions` 的每项写稳定的 `id`、`description`、`source_window_s`。`observation` 写 `actor/object/before/contact/direction/after/support/occlusion`。`source_steps` 按起态、接触、过程、结果给四个源帧号。镜头写 `camera`、`before_state/action/after_state`，`required_action_ids` 按接触顺序排列。并行动作无法分清时转复核。镜头 `changes` 从本单授权中选。复核后更正需用 `record_review.py update-source-fact` 指定镜号、实际复看人、原因与新帧证据，再复核受影响的图和计划。
4. 每镜用 `method` 标明展示、入画、翻合、精细操作、遮挡或其他运动，对应 `display/entry/fold/detail/occlusion/motion`。`reason` 说明动作、取景、替换范围和取舍。实际静态展示才可走本地静帧，操作过程必须保留。按源片切点分镜，不跨切拼动作。
5. 局部替换先评估 `preserve_scene`。输入 1 至 2 图，第一张 `start_state`，显式写明 `target_subject`。重绘用 `full_restyle`，依次给 `start_state`、`character` 或 `product`、`product` 或 `product_detail`，可另给第四张 `end_state`。商品图短边至少 512 像素。第四图会启用尾帧锁定。先核对它的景别、方向、衣缘和主图案能否从动作自然到达。若已发现尾部跳变，保留原始失败记录，按授权单独比较移除第四图及其引用的三图版本，成片仍须满足原定末态。在三图试验中保留已确认尾图作人工比对，不能把它写进请求槽。图中核对操作者位置、主体占比、遮挡、开合、图案和构图。起态未闭合用开态图或清晰局部。入画镜头可先只见环境。逐项对照首尾图，列出状态不同的部位及对应的源动作。若某项变化需要原片没有的操作，先修图再审。婴幼儿穿衣镜头另按[穿衣指南](infant-clothing.md)核对两侧肢体、衣物结构和成人手部支撑。
6. 按 `recommended_request_duration_s`、`recommended_short_shot_mode`、`recommended_guide_retime` 填入请求秒数、`guide_spec.short_shot_mode` 和 `guide_spec.guide_retime`。上限 2.5 倍。定格只用于补齐请求长度。实际引导片要再看开头、动作与末帧，核对上传文件身份。
   - 若原片帽耳等外观反复混入新商品，先对照原片全帧确认上缘没有关键手势、接触或商品动作。仅在动作引导副本上选用 `guide_spec.motion_mask_top_pct`（1 至 35 的整数，表示从顶边起遮盖的高度百分比）。检查导出的引导与原片时序，遮挡越过手部或动作区域应撤回重做。保留原片与核准参考图，换引导后重新审计划、核价。
   - 如果固定上沿在推近时遮住眼睛，改用 guide_spec.motion_mask_top_permille。逐帧观察原片并填写整数数组，每项是从画面上沿起的高度千分比，范围 10 到 350。数组长度须等于切窗内的原始视频帧数，首项对应切窗第一帧。不能同时设置固定比例。遮挡在变速和尾帧停留之前应用。逐帧检查新引导的眼睛、手和商品动作，核对旧图案是否仍出现，不能只看首尾。
   - 对结构易变的商品，在生成前给分段设 `structure_regions`。每镜 1 至 9 个英文区域名，各填左、上、宽、高四个整数百分比。检查全程活动范围，如帽子、左右袖和左右拉链分别设区，手部接触另加局部复核。
   - 对需要手指、工具等接触后才变化的商品部件，逐件在分段 `part_states` 中写明规则。键名须对应 `structure_regions`，每条含 `count`（正整数）、`action_id`（触发动作编号，固定不变填 null）、`before` 和 `after`（固定部件两项相同），以及 `instruction`（实际提示词中的原句，写明数量、接触对象、起止状态）。举例，左拉头随手上行，右边保持敞开；特写只参考指定纹样，不得把特写里的终态指派给首帧。不要将画面看不清的时刻写成确切事实。
   - 已确认应保持素净的部位可单独列区，例如前片领边。核实原商品和实际参考图后，才能声明该处某类附加件的数量为零。此时 count 填 0，action_id 填 null，before 和 after 写同一外观，absent_part 写明要排除的部件，reveal_action_id 指使该处显露的动作。instruction 用简短的正向外观描述并原样写入指令。原图看不清就保留未决，不可推断。
   - 先从原片独立观察每个可动部件，复核者确认后在计划观察里写入经核对的同名 `part_states`。若原片无法确认手与部件的关系，记录未决项并回查接触局部。错动作编号、缺区域、状态不符或实际指令遗漏时重做输入审查。
   - 结构敏感的全替换镜头，按实际图序在商品对照的每张图、每个受控部件的 checks 项补充 phase 和 count。先看图，写清观察理由。活动部件首图和辅助图只允许 before，尾图只允许 after，固定部件只允许 fixed，且数量必须相符。看不见部件时填 not_visible、hidden、null。每件至少由一张非人物、非尾图的图片证明初态。商品图款式相符但部件已提前闭合时，保留原商品作为核对基准，改用状态相符的辅助图或仅展示无冲突部位的特写。part_reference_conflict 指出冲突图和部件，part_reference_unverified 表示初态证据不足。
   - 全替换镜头（`full_restyle`）若有易变部件、标志或数量要求，务必填写 `structure_regions`。初始素材登记时先保留用户原商品图，生成的上身图和特写只作辅助。计划通过前，由独立审阅者对照原商品逐一查看实际提交的每个图位，含人物图和可选尾图。把已确认的改编和遮挡写清楚。
   - 设有结构区域的全替换镜头须在独立计划观察里填写 `product_comparison`。用 `asset_id` 和 `sha256` 指向本项目登记的原始商品图。用 `features` 记录同名区域的实物事实，可增列数量等特征。按图序写 `slot_reviews`，每项填真实 `role`、`sha256` 和 `checks`。逐特征填写结论和具体理由，例如 `"chest_right":{"result":"match","reason":"右胸素面，没有第二个标志"}`。折下前片看不到图案时写 `not_visible` 和遮挡原因。每个特征须有非人物图能核实，每张非人物图须展示至少一项特征。
   - 发现冲突记 `conflict`，拿不准记 `pending`，两者都要在报价前处理。收到 `product_comparison_required` 时先核对图序、可见范围和原图。若旧计划缺逐图结论，补做独立观察，切勿自动补通过。换首尾图须重新确认，未决任务只按原号查询。
   - 对前片很快翻开、手刚接触拉头等只跨少量帧的动作，可在 3 秒 slow_motion 导引中选用 `guide_spec.motion_frame_counts`。先按原片逐帧确定翻折、接触和拉动，给这些位置更多导引帧。每个源帧对应一个正整数，总数为 3 乘导引 fps，不能漏帧、倒放或超过局部 2.5 倍慢放。只用于等间距源帧。导引音轨分段变速，交付保留原片原声。计划、引导、报价必须一起更新。核对生成帧率后，把同一数组写到剪辑段，in_frame 从零开始，out_frame 为数组之和，speed 仍填总时长比。原速保留每组首帧。不同帧率或额外动作不能硬套映射。
   - 需要图案逐渐露出时，用固定件 count 1、progressive true、reveal_action_id 指向展开动作。商品细节图核实图案位置，原片核实展开顺序。需要确认移动距离时，为单个可动件写 `travel` 两个有先后顺序的部位，例如髋部和颈侧。指令要交代抓住哪个部件、怎样移动和衣缘结果。白内搭取自上身图，空衣图只说明裁片和开口形状。不要让动作图移除或改变原商品结构。
   - 换装时若要演示双侧开襟、仅一侧拉合，在两侧的部件规则中各加 `"opening":{"reveal_action_id":"lift","lining":"白内搭"}`。按本单替换展开动作编号和内搭描述，指令中写明该内搭。两侧各一枚低位拉头，移动侧另写触发动作与 travel，另一侧始终敞开。第三张图用 product_detail，拍清起拉前两侧长开口、露出的内搭及低位拉头。保留原商品照片逐项核对，穿着图不代替原商品图。
   - 这类镜头要按 required_action_ids 顺序填写 `action_cues` 数组。每项包含 id、before、contact、after，说明起态、接触对象及动作、完成时的状态。依次交代翻衣片、向下扶腿、捏住拉片到领边，避免把扶腿图当尾帧。动作发生前后的状态应与原片对应。保留当前镜头的适配范围。
7. 用下方命令生成正向指令草稿。逐图核实 `<Picture 1>` 等标签，`<Video 1>` 仅控制节奏。最终文本存入项目并绑定其 SHA256。独立复核者先看原片和允许的替换，再看完整指令，逐项摘出原文并独立归纳事件。允许同义，新增动作、错对象、方向相反、支撑变化、提前出现终态均退回。复核格式见[独立观察](customer-review.md)。无独立视力或上下文时交人复核。

## 从观察到准备

```powershell
$p = "C:/work/project-v1"
python scripts/vrd-customer/detect_shots.py --project $p --video inputs/reference.mp4 --check-plan edit/production-plan.json
python scripts/vrd-customer/reference_review.py --project $p --segment-id A
python scripts/vrd-customer/record_review.py keyframe-grid --project $p
# 穿着图对照起拉动作的起始帧。用户确认该图后，给下方命令加 --include-worn-state。
# 展示返回的 grid_file，逐镜逐角色核对。实际批准后再填入本次路径、复核者及原意见。
python scripts/vrd-customer/record_review.py approve-keyframes --project $p --segment-id A --grid $grid --reviewer-id $human --approval-note $approval --include-end-state
python scripts/vrd-customer/validate_plan.py --project $p --plan "$p/edit/production-plan.json"
python scripts/vrd-customer/record_review.py plan-review --project $p --segment-id A --result pass --reviewer-kind agent --reviewer-id $observer --reviewer-method "visual_check" --evidence "evidence/source-grid.jpg:frames" --observation evidence/plan-A.json
python scripts/vrd-customer/cut_windows.py --project $p --only A
python scripts/vrd-customer/expert_status.py --project $p
```

## 上传、预算和单次提交

只重切一个已存在片段时使用 `--only A --force-segment A`；工具会把旧 guide、probe 和 record 归档到 `edit/guide-history/`，不会静默覆盖历史字节。

裁切需要FFmpeg/ffprobe，产出的动作guide仍须实际审核。保留项目中的真实素材字节、角色和顺序。通过 `vrd_upload_media {file_path,kind}`（或本地上传桥）上传明确选中的图片与各段 `inputs/guides/<revision>/guide_<id>.mp4` 视频，file_path 为绝对路径，kind 为 image 或 video；`motion_asset_id` 必须使用实际上传返回的远端资产 ID（支持跨进程/跨会话复用同一账号的真实远端资产 ID），prepare 会在本地拒绝明显的未上传占位 ID（`motion_asset_not_uploaded`）或内容漂移（`motion_asset_content_mismatch`），并在远端找不到资产时于 reasons 中返回 `motion_asset_not_found`；**禁止将本地 ID（如 `asset-reference`、`guide-A`）直接填入 `motion_asset_id`**。

视频Token由认证账户余额决定，`max_platform_credits` 只是本次请求的上限；`vrd_budget_status` 用于读取当前余额和历史记录。图片生成仍需独立本地预算，在首张生成图前把用户明确授权的图片数及重画上限写入证据并预留本次图片计数。下面CLI数值只是语法例子，不能当用户授权：

```powershell
$approvalSha = (Get-FileHash -LiteralPath "C:/work/approval.txt" -Algorithm SHA256).Hash.ToLowerInvariant()
python scripts/vrd-customer/customer_cost_report.py --root "C:/work/budget-v1" --authorization-id approval_v1 --max-credits 100 --max-images 3 --max-video-attempts 2 --evidence-file "C:/work/approval.txt" --evidence-sha256 $approvalSha
```

新预算根不得覆盖或迁移研究账本。证据文件只记录图片授权，不是身份认证。CLI的max-credits仅保留给历史本地记录；工具的max_platform_credits是本次视频请求上限，实际费用以认证账户余额和服务端回执为准；对用户费用统一表达为Token。CLI可选max-video-attempts设置bounded_retry的硬视频次数上限，按用户本次限额填写；内测0Token、失败、未知或结算0的已预占视频也计次数，不因退款重置。旧预算没有该字段不代表拥有无限重试授权，不能改旧授权头来伪造本次授权。`vrd_budget_status {budget_root}` 读取认证账户余额；`vrd_reserve_image_attempt {budget_root,attempt_id,request_sha256,image_count}` 只预留1–4张图片计数，不调用图片生成、不授予额外费用授权。图片走[现有图片流程](../../image-generation/references/multi-reference-images.md)。

准备单段调用 `vrd_prepare_platform_video`，必填 `project,budget_root,request_id,segment_id,prompt,plan_origin,reference_assets,max_platform_credits`。project和budget_root为绝对路径；reference_analysis还必填motion_file和motion_asset_id。reference_assets保持已审顺序，每项仅为 `{asset_id,file,role,label}`，file指向项目实际绑定文件；prompt必须与本段已审提示词相符。禁止把图片工具的人物版本/index或其他未知字段加进来。

准备请求前，打开本段实际列入 `reference_assets` 的图片，逐一指出上面哪处细节能支持已审要求。需要辨认人物的镜头，确认其中有已审且脸部清晰可辨的图；全身比例、商品细节或场景布局按本段需要补足。一张图能看清多项特征时可以共用。若所需细节只在制作起态图时见过、在本次视频输入中缺失或太小，先修正素材选择，重新审核受影响的计划和预览，再提交。

可选 `delivery_policy: "bounded_retry@1"` 需用户明确授权最多3次上游尝试，且本地预算显式设置 `max-video-attempts` 并剩余至少3个名额。一次请求原子预留3个视频尝试名额，Token报价只预留一次；失败、退款或受理未知不返还次数。省略此字段为一次上游尝试。策略由服务端在其规定条件下执行，客户工具不自行重投。

准备成功只代表本地输入/审核、账户余额和请求上限检查，不启动视频生成。用户明确允许本次请求且余额足够时，调用 `vrd_submit_platform_video {project,budget_root,request_id,reserve_evidence}` 一次，保留稳定request_id。reserve_evidence记录本次授权依据，不含凭据。提交不明时按[恢复流程](customer-recovery.md)查原ID，不能换ID或回退旧工具。

`vrd_project_status {project}` 和 `vrd_call_record {project,budget_root,request_id}` 给出可核状态。恢复先查本地 `vrd_call_record` 和原ID，未知结果不换ID、不重POST；确定未提交后，刷新 preview/报价，并在现有授权覆盖时才提交一次。`vrd_recover_video` 查询原任务；完成后 `vrd_download_video` 下载原输出、核SHA并解码，候选仍待本地观察。按[逐段审核与交付](customer-review.md)完成全片；人物、商品、场景或计划变化进入[独立修订](customer-revision.md)。没有参考片时使用[原创流程](customer-original.md)。

### 穿袖的对照方式

含 bridge 的全替换穿袖镜头可选 wear_guard.sleeve.take。默认方式保持原规则。compact 使用短提示词，按首态、人物、商品穿着细节、尾态提交四张图。free_end 只提交前三张，尾图移到该段的 end_target，仍须同组审阅并在本地比对。两种方式都保留中间图核对、手部方向、服装结构和关键帧确认要求。中图仅是穿着细节参考，不能保证它会在指定帧出现。

先比原动作里上手和下手各从哪一边进入、托点在哪、袖身朝向和哪个部位被挡住。原片的两只手若和替换图在相反方向进入，先解决构图冲突。相同素材连续出现换机位、肩端多出腕口或动作缺失时，停止同方案重抽。若有使用授权和可分离的真实动作，可以逐帧跟踪合成并用 repair_cut.py 回剪。明确报告用了原动作及人工合成。

### 其他商品的复刻

先分别列出可迁移的切点、景别和动作，以及新商品必须独立证明的属性。已有目标视频时用 product_cuts.py，按[包首页](../../../README.md)的完整示例指定镜头边界并逐镜重选取景框。仅迁移节奏时，目标视频要实际包含需要的运动。不得把光色变化借给另一商品当成性能展示。只有产品照片时转入已授权的生成流程，先做真实动作难度最高的一镜。涉及精细指尖、铰链、开合或文字时单独核对，未通过不得扩展。

## 穿脱镜头

1. 看清原片动作从哪里进入、经过什么位置、结果在哪一帧可见。单独检查起态、接触、移动和完成四个时点。近景优先保住起点到终点及支撑的整个范围。原片要求全身或涉及腿部动作时保留全景。对每只手、每条腿和每个袖口说明可见数量、遮挡及重新出现的位置。商品外形和动作约束分开核实。
2. 在参考片对应的分段中填写 `wear_guard`。中文和英文常见穿脱动词会触发校验，规则无法识别全部说法，漏识别时也要主动填写。以下是头肩近景的基础字段。穿袖和露手还要补齐本节下方的 `sleeve`。
```json
{
  "framing": "close",
  "contact_xywh": [15, 23, 82, 50],
  "contact_rule": "小手沿袖管向画面右侧移动，袖身向肩部展开，唯一的针织袖口停在腕部",
  "periphery_rule": "全程拍摄头肩和两臂，双腿保持在画面下沿之外，成人的手从原侧退出"
}
```
将两条描述分别原文写入实际提示词。区域为左、上、宽、高的整数百分比，需覆盖接触全过程。宽景用 `wide` 并写清腿脚数目、支撑和运动。前置校验检查格式和文本绑定，语义由独立审片员确认。
3. 先确认首图没有把袖窿画成罗纹袖口。参考图与要求的构图不一致时先纠正，不靠提示词硬压。变更关键帧仍须按原流程确认。独立计划观察增加 `wear_check`，填写相同的 `framing`、`contact_xywh`，以及分别描述所见的 `contact` 与 `periphery`。不能确认时停止本镜付费准备，保留已下单的查询和取回。旧计划缺字段时走独立修订，不修改历史订单。
4. 生成后按[穿脱动作复核](customer-review.md#穿脱动作复核)执行。

### 局部商品镜头

先看原商品和实际构图，区分本镜有证据的部位与只在整件商品上成立的描述。全替换且填写了 `structure_regions` 的镜头可用 `product_scope`。固定机位的穿袖中间参考必须用。保留原始 brief、changes 和商品资产，在分段里写本镜不应主动引导的词，例如袖口近景可以写：

```json
{"product_scope":{"exclude_terms":["胸章","前襟双拉链","chest patch"]}}
```

依据实图选择词和别称，至少一个有效词。此处只约束本镜的文字和被核对的目标部位，前襟已有的拉链边可留在身前。生成提示词会省略含这些词的整条 changes，先核对 expert_status.py 的 product_scope.omitted，不能把必要的动作和商品事实跟着省掉。对被省略的混合描述，用图注准确说明画面中仍能核实的颜色、面料和位置。原片动作、图注、机位或手工改稿与排除词冲突会报错。匹配会折叠大小写、全半角、间隔和标点。程序无法推断所有同义词，也不识别图片内容。

独立观察中的 product_scope_review 填 `exclude_terms` 原序、`regions` 按名称排序的全部结构区，以及至少六字的 `observed`，说明各部位与原商品如何对应。product_comparison 的每个结构区都要有至少一张首图、尾图或已绑定穿着细节图作证。没有可见依据时先调整方案。新提示词须重新审阅，换图仍由用户确认。成片按区域核查其他部位的细节有没有移位。

### 固定机位的中间穿着参考

单镜穿袖跨度大、曾发生换景时，先比较原片接触和送臂之间的画面。只对近水平、固定视角、最终露指尖或手掌的全替换穿袖镜头启用。确认第三张图可改成穿着细节，原商品图要另存为本地 supplied 商品资产，逐项对照可见结构。若必须直传完整商品图、同槽已有拉链开口图或本来就有转场，不用这个模式。

1. 按首图 start_state、身份 character、过程 product_detail、尾图 end_state 设置四张不同的图。第三图提供动作意图，平台不保证精确时间。中间图只写入第三个 references 项与 sleeve.bridge。照常保留首尾 keyframes 和 hand_pose。定义 structure_regions 覆盖实际可比部位。
2. 以下仅为右侧示例。source_frame 用该项目原片的零起始帧号，必须在 observed_frames 内，并位于该动作接触至移动之间。edge 标出靠近肩的活动衣边，横坐标严格位于起止肩边之间。cuff 标同一个远端腕口，相对首尾各轴偏差不超过 8 个百分点。fixed_box 为画幅百分比 [左,上,宽,高]，宽高各至少 10，与接触区不重叠。选一块应始终入镜、不会被遮挡且有辨识度的区域。三张图的区域若明显不同，调整选区或重做构图。

```json
{"source_frame":6,"sha256":"替换成第三图的64位散列值","stage":"inside","side":"right","cuff_empty":true,"forearm_visible":true,"supported":true,"cuff":[94,50],"edge":[39,48],"fixed_box":[1,4,35,20]}
```

3. 重新生成提示词、对照图。核对三行的原片和替换图。用户看过并确认全组三图后，给 approve-keyframes 同时加 `--include-middle --include-end-state`。换图须重新审阅。独立审片在 wear_check.middle_review 中填实际 sha256、source_frame 和 observed（至少六字），并逐项核实 same_view、forearm_visible、cuff_empty、supported。看不清的部分写明遮挡。不能从静态遮挡推断实际穿行。

### 穿袖与露手

先看原片和下一镜。肩边的平滑袖窿是入口，远端针织袖口是出口。小手已在针织口时不要用它充当穿袖首图。先看到进入，接着衣袖包住同一只手臂，再按下一镜起态决定手留在里面、只露指尖或露出手掌。不能用下镜倒退的动作补齐。画面边缘的违规肢体也要否决。

将下例作为上面 `wear_guard.sleeve` 的填写示意。根据实际图片逐张测量，替换动作号和散列值。穿袖的 `full_restyle` 必须按首图、人物、商品或穿着细节、尾图排列，首尾必须不同，尾图是第四张。首尾外的图不填入 `keyframes`。

```json
{
  "kind":"insert", "action_id":"arm", "side":"right", "before":"ready", "after":"tips",
  "keyframes":{
    "start_state":{"sha256":"实际首图哈希","stage":"ready","side":"right","arms":1,"cuffs":1,"entry":"armhole","continuous":true,"shoulder":[43,36],"cuff":[92,50],"hand":[40,48]},
    "end_state":{"sha256":"实际尾图哈希","stage":"tips","side":"right","arms":1,"cuffs":1,"entry":"armhole","continuous":true,"shoulder":[33,38],"cuff":[88,53],"hand":[95,54]}
  }
}
```

- `side` 用画面左右 left / right。只数目标一侧。坐标为左上起算的整幅宽高整数百分比，全部落在接触区域内。黄框标肩部袖窿或已贴合的肩缝，青框标腕端，紫框标小拳或露出的手指。手在袖内时写 `hand: null`。穿袖需确认袖身从肩至腕连续，袖轴有足够的画面跨度。无法确认时改构图或重选原有素材，切勿挪动测点来通过。
- `insert` 从 ready 到 inside、tips 或 out。下一镜若是 `reveal`，从 inside 或 tips 到 out，腕端特写无需 shoulder、entry、continuous，仍需核对手和袖口。相邻两镜在同一计划会检查左右和状态。分工程时先对两边各自的新计划运行 `python sleeve_motion.py --project P --next-project Q`。该命令只检查末镜与首镜的标注衔接及文件绑定，缺失就暂停，不读订单。还要看真实角度、手位、运动和剪点。
- 运行 `expert_status.py --project P` 查看 `segments[].wear_review.sleeve`。按提示补齐关键帧后，使用 `reference_review.prompt_for` 生成提示词，或将返回的 `instruction` 原文并入。重新绑定提示词，再运行 `record_review.py keyframe-grid --project P`。彩框只在审阅副本上，提交图用无框原件。检查提示词与画面是否冲突，近景不要引入画外服饰细节。
- 独立审片员核验实际图片后，给 `wear_check` 补充状态输出的 `path_sha256` 和以角色名为键的 `sleeve_frames`。逐张写 `sha256`、`stage`、`geometry_matches` 和具体所见 `observed`（至少六字）。只有测点、开口、肢体和遮挡全部可以核对才写 true。图片或标注改动后重做对照和复核。程序只检查标注、绑定与一致性，不能自动认出手或袖窿。

#### 看清手朝哪一面再画首图

先看原片连续数帧，分清宝宝的手、成人的手和衣褶。记录画面一侧、掌根与指腹或手背、拇指方向、前臂走向以及成人实际托点。手指自然重叠时看相邻帧。看不清时留待复核，不反推被挡住的指头，也不要给所有宝宝套用同一手势。袖根藏在衣褶后面时标出大致位置，避免为方便辨认而画出圆孔。

`full_restyle` 穿袖必须在上例的 `sleeve` 内增加 `hand_pose`。下面仅示意原片可见部分掌心、近景掌心更清楚的一种情况。测点均为首图中的整幅百分比，与该图的 hand 同属一个动作区域。

```json
{
  "source_view":"partial_palm","view":"palm","source_thumb":"hidden","thumb":"head",
  "elbow":[14,61],"wrist":[31,52],"support":"wrist","contact":[30,54],
  "fingers":"curled","digits":"clear","fold":"draped","turn":"steady","wrist_continuous":true
}
```

- 原片与首图分别填 source_view 与 view。palm 是掌面，partial_palm 露出部分掌面，back 是手背，side 是手侧。前两者允许互接。看不清掌面方向时先找同一动作相邻画面。source_thumb 与 thumb 分别记录拇指靠头侧 head、脚侧 feet 或被挡 hidden，只按画面判断。
- elbow、wrist、hand 分别指目标臂的肘、腕、手心或手背中央。contact 指承托点。support 可为 wrist、forearm、hand、none，无承托时 contact 写 null。绿框指肘和腕，白框指承托处。检查前臂是否延续到手腕，托住位置是否符合原片。腕部连贯才能填 wrist_continuous。投影检查只能发现明显矛盾，不计算关节角度。
- fingers 可填 relaxed、curled、open。digits 填 clear 或经相邻帧核实的 natural_overlap。无法解释的缺指、粘连、腕部拧转均须重选或修图。fold 为 draped 或 visible_seam，分别表示自然披覆、可见肩缝。turn 为 steady、to_palm 或 to_back。只有原片确实转动且能看到过渡，才规划翻面。
- 独立复核者先读原片再看首图，在 `wear_check.hand_review` 另填 source_view、view、thumb、support、digits、wrist_continuous 和 observed（至少六字具体所见）。不可照抄计划。重新查看手部原图和无标记图，图上方框仅供定位。首图换版或观察点变化需重新复核。旧订单仍查原号，不补造旧记录。
