# 从参考片到完整成片

先确定用户有权使用的源片、商品/人物素材、目标时长、画幅、声音和动作要求。新视频只使用[客户工具合同](../../../references/mcp-contract.md)中的14工具；历史创建、prepare、render、assemble不能作为新工作入口或故障回退。

每个新任务以及阻塞后恢复，**首张生成图之前**先调用 `vrd_check_connection {}`。在已认证返回中核 `video_readiness.contract_version` 为 `lampstage-video-readiness@1`，`reference_video.available` 为 `true`。连接已认证仍可能视频通道未就绪；字段缺失、未知版本、旧服务、格式畸形或不可用都应停止新增图片/视频生成，保留已备素材，不转用历史工具。就绪只是当时的基础接单快照，后续仍须过 preview、预算、素材和最终受理。首图前也要明确图片张数、可重画次数、Token上限和视频尝试次数；`0Token` 标签不能证明上游免费，不无限抽图。用户本次明确授权的限额才是限额，下面的示例数字不自动适用。

## 建立项目与真实观察

以下命令从专家根目录执行，示例路径均须替换为任务已授权的实际绝对路径。输出目录必须新建，不覆盖旧作品。

```powershell
python scripts/vrd-customer/init_expert_project.py --dest "C:/work/project-v1" --reference "C:/work/source.mp4" --product "C:/work/product.png"
python scripts/vrd-customer/inspect_media.py --input "C:/work/source.mp4" --out "C:/work/inspection-v1" --every 1
```

完整播放源片，按目标听音，记录镜头、动作先后、时间范围、节奏、商品结构和不确定之处。抽帧、哈希、技术解码不代替语义观察。初始化只建立绑定和草稿，不代表已审或授权生成。没有真实宿主观察能力时标记待审；合成材料始终标为 synthetic。

首图前的 `vrd_check_connection {}` 同时提供认证检查；私有档案还需要认证响应中的归属合同，公开能力信息不是认证。对同源片调用 `vrd_find_analysis {library_root,source}`，两者均为绝对路径；核命中记录的源字节、完整观察范围、方法、证据及当前条件。不存在、过期或损坏则重新观察，不能把命中当作本次QA通过。

真实观察完成后，`vrd_store_analysis` 接收 `project,library_root,observation_file,observation_sha256,evidence_map_file,parameters_file`。全部文件参数为绝对路径；evidence_map_file 是证据名称到实际绝对文件路径的 JSON 映射，observation_sha256 绑定实际观察文件字节。参数文件记录本次条件。该工具校验并保存宿主提供的观察材料，不会从 JSON 或文件名自动看懂视频；无宿主模型调用回执时，模型调用数仍为 unknown，不能把库命中宣传成实测节省。

## 本次计划、预算和单次提交

完成 `edit/production-plan.json` 中当前源片、动作窗口、素材、提示词和审核绑定；计划审核须关联真实证据与当前字节，不能自动填pass。先执行：

```powershell
python scripts/vrd-customer/validate_plan.py --plan "C:/work/project-v1/edit/production-plan.json" --project "C:/work/project-v1"
python scripts/vrd-customer/cut_windows.py --project "C:/work/project-v1"
python scripts/vrd-customer/expert_status.py --project "C:/work/project-v1"
```

裁切需要FFmpeg/ffprobe，产出的动作guide仍须实际审核。保留项目中的真实素材字节、角色和顺序。通过 `vrd_upload_media {file_path,kind}` 上传明确选中的图片/视频，file_path 为绝对路径，kind 为 image 或 video；只用实际返回的资产ID。

视频Token由认证账户余额决定，`max_platform_credits` 只是本次请求的上限；`vrd_budget_status` 用于读取当前余额和历史记录。图片生成仍需独立本地预算，在首张生成图前把用户明确授权的图片数及重画上限写入证据并预留本次图片计数。下面CLI数值只是语法例子，不能当用户授权：

```powershell
$approvalSha = (Get-FileHash -LiteralPath "C:/work/approval.txt" -Algorithm SHA256).Hash.ToLowerInvariant()
python scripts/vrd-customer/customer_cost_report.py --root "C:/work/budget-v1" --authorization-id approval_v1 --max-credits 100 --max-images 3 --max-video-attempts 2 --evidence-file "C:/work/approval.txt" --evidence-sha256 $approvalSha
```

新预算根不得覆盖或迁移研究账本。证据文件只记录图片授权，不是身份认证。CLI的max-credits仅保留给历史本地记录；工具的max_platform_credits是本次视频请求上限，实际费用以认证账户余额和服务端回执为准；对用户费用统一表达为Token。CLI可选max-video-attempts设置bounded_retry的硬视频次数上限，按用户本次限额填写；内测0Token、失败、未知或结算0的已预占视频也计次数，不因退款重置。旧预算没有该字段不代表拥有无限重试授权，不能改旧授权头来伪造本次授权。`vrd_budget_status {budget_root}` 读取认证账户余额；`vrd_reserve_image_attempt {budget_root,attempt_id,request_sha256,image_count}` 只预留1–4张图片计数，不调用图片生成、不授予额外费用授权。图片走[现有图片流程](../../image-generation/references/multi-reference-images.md)。

准备单段调用 `vrd_prepare_platform_video`，必填 `project,budget_root,request_id,segment_id,prompt,plan_origin,reference_assets,max_platform_credits`。project和budget_root为绝对路径；reference_analysis还必填motion_file和motion_asset_id。reference_assets保持已审顺序，每项仅为 `{asset_id,file,role,label}`，file指向项目实际绑定文件；prompt必须与本段已审提示词相符。禁止把图片工具的人物版本/index或其他未知字段加进来。

可选 `delivery_policy: "bounded_retry@1"` 需用户明确授权最多3次上游尝试，且本地预算显式设置 `max-video-attempts` 并剩余至少3个名额。一次请求原子预留3个视频尝试名额，Token报价只预留一次；失败、退款或受理未知不返还次数。省略此字段为一次上游尝试。策略由服务端在其规定条件下执行，客户工具不自行重投。

准备成功只代表本地输入/审核、账户余额和请求上限检查，不启动视频生成。用户明确允许本次请求且余额足够时，调用 `vrd_submit_platform_video {project,budget_root,request_id,reserve_evidence}` 一次，保留稳定request_id。reserve_evidence记录本次授权依据，不含凭据。提交不明时按[恢复流程](customer-recovery.md)查原ID，不能换ID或回退旧工具。

`vrd_project_status {project}` 和 `vrd_call_record {project,budget_root,request_id}` 给出可核状态。恢复先查本地 `vrd_call_record` 和原ID，未知结果不换ID、不重POST；确定未提交后，刷新 preview/报价，并在现有授权覆盖时才提交一次。`vrd_recover_video` 查询原任务；完成后 `vrd_download_video` 下载原输出、核SHA并解码，候选仍待本地观察。按[逐段审核与交付](customer-review.md)完成全片；人物、商品、场景或计划变化进入[独立修订](customer-revision.md)。没有参考片时使用[原创流程](customer-original.md)。
