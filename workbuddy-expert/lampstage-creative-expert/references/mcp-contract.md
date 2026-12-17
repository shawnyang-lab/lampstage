# 实际连接与工具合同

新视频只走客户连接。远程MCP可能仍列出历史视频创建/prepare/render/assemble工具；不得用它们进行新制作或在客户连接失败时回退。已有旧ID只按实际合同安全读取/回收。此规则不声称远程工具已删除或被宿主过滤。

## 保留的远程与上传能力

远程图片 `create_image_job` 必填custom_prompt与image_count（1–4输出）；来源为asset_id或有序reference_assets二选一，数组1–6项。可选image_model、aspect_ratio（支持`1_1`与`9_16`，使用前先核线上`capabilities`是否已开启`native_portrait.enabled`）、platform_style及标准模型image_size:"2K"。省略aspect_ratio不能宣称可稳定得到竖图，实际尺寸、裁切和主体安全区要验收。人物绑定只在character角色使用成对character_version_id与image_index（0–5），普通图省略两字段，不能传null。必须先核实际远程schema/能力；本地脚本已实现不证明未升级的私有部署已启用。详见[图片规则](../skills/image-generation/references/multi-reference-images.md)。

远程人物六工具为list_characters、get_character、save_character、save_character_version、update_character、list_character_assets，按[人物规则](../skills/character-library/references/character-workflow.md)固定版本、资产归属及幂等请求。get_account_usage用于认证只读账户检查；get_job读取实际图片任务。工具可用性以真实远程发现为准，不通过付费探针验证。

本地上传连接以 `--local-upload-only` 只注册upload_local_asset和check_local_upload_connection；保留三份JS及精确路径校验。详见[本地素材](../skills/jobs-and-assets/references/local-media-and-endpoints.md)。三个连接分别认证，[凭据只能在原生配置入口填写](connector-setup.md)。

## 客户连接15工具

下表为所附客户模块实际schema。路径字段project、budget_root、library_root、source和各外部材料文件均要求绝对路径；准备引用中的file/motion_file绑定项目实际素材。未知工具/多余字段会被拒绝。

| 工具 | 必填参数 | 可选参数/效果 |
| --- | --- | --- |
| vrd_check_connection | 无，传{} | 认证只读usage；核connection_context后启用私有档案；返回经验证的video_readiness，按模式检查基础接单门禁 |
| vrd_upload_media | file_path, kind | kind=image或video；写入明确选定媒体并返回真实远端 asset ID；prepare 亦兼容同一账号通过本地上传桥或历史会话上传的远端 asset ID，但会拒绝未上传的本地占位 ID（`motion_asset_not_uploaded`）或内容变更（`motion_asset_content_mismatch`） |
| vrd_prepare_platform_video | project, budget_root, request_id, segment_id, prompt, plan_origin, reference_assets, max_platform_credits | reference_analysis须motion_file及motion_asset_id，支持可选replication_style（默认full_restyle全场景重绘1–4图，前3槽常规参考、第4槽仅可为可选`end_state`尾帧锁；preserve_scene原场景保留局部替换1–2图，并可附带英文target_subject）；original_script须恰好3参考且禁motion/replication_style/target_subject字段；可选delivery_policy仅接受bounded_retry@1，需显式预算剩余3个视频尝试名额；本地准备不生成 |
| vrd_submit_platform_video | project, budget_root, request_id, reserve_evidence | 一次提交已准备请求，可能付费 |
| vrd_follow_platform_video | project, budget_root, request_id, max_polls | max_polls为1–100；轮询跟踪已提交原任务并在完成后下载校验单份输出，绝不新建提交或重试；queued/pool_unavailable 长时间无 revision 变化时返回 queue_stalled |
| vrd_recover_video | project, budget_root, request_id | reconcile可选boolean；原ID读取及有条件对账 |
| vrd_download_video | project, budget_root, request_id | 下载原输出并核SHA/解码，仍待审 |
| vrd_call_record | project, budget_root, request_id | 只读本地安全投影 |
| vrd_budget_status | budget_root | 读取认证账户余额；budget_root仅用于查看历史本地记录，图片计数预算仍单独读取 |
| vrd_project_status | project | 只读本地准备状态，不生成/接受 |
| vrd_reserve_image_attempt | budget_root, attempt_id, request_sha256, image_count | image_count为1–4；预留计数，不生成图片 |
| vrd_find_analysis | library_root, source | 当前认证归属下查找观察 |
| vrd_store_analysis | project, library_root, observation_file, observation_sha256, evidence_map_file, parameters_file | 保存实际宿主观察材料，不执行语义观察 |
| vrd_assess_analysis_reuse | library_root, source, analysis_id, current_parameters_file, proposed_plan_file | 评估变化/补查，旧参数来自档案 |
| vrd_create_reuse_revision | library_root, source, analysis_id, current_parameters_file, dest, parent_project, change_file, run_directory | 可选recheck_materials_file、material_root；创建独立子项目 |

request_id、segment_id、asset_id、attempt_id、analysis_id均遵循实际标识符限制；SHA为64位小写十六进制。reference_assets每项只含asset_id/file/role/label，不接收图片专用绑定字段。对外费用统一为Token；max_platform_credits为不可改名的实际schema参数，未知/过旧回执不代表零费用。

省略delivery_policy保持单次上游尝试，视频Token只按认证账户余额和本次max_platform_credits上限检查。选用bounded_retry@1时，仍须显式设置max-video-attempts且至少剩余3个名额；本地只原子预留视频尝试次数，不再把本地Token余额当作视频费用来源。服务端负责有界重试，客户连接仅create一次，未知结果按原request_id恢复，不新建请求重投。

`video_readiness` 的合同版本为 `lampstage-video-readiness@1`，包含检查时间及独立的 `reference_video`、`original_images` 模式；按所走模式读取 `available` 和公开 `reasons`。缺字段、未知版本、旧服务和畸形结果保守视为不可用。每个新视频任务及恢复后，首张生成图前调用 `vrd_check_connection {}` 核该模式；已认证不等于可接视频。不可用时停止新增生成，保留已有素材，不调用历史视频链。此快照不替代prepare阶段的preview/报价、预算、素材或最终受理；客户端不展示供应商成本，未知费用不虚报0。15项工具名称与输入schema不因输出就绪字段改变。

预算显式CLI和参考片流程见[工作流](../skills/video-generation/references/customer-workflow.md)，三图原创见[原创](../skills/video-generation/references/customer-original.md)，QA/EDL命令见[审核](../skills/video-generation/references/customer-review.md)，同源库材料与新子项目见[修订](../skills/video-generation/references/customer-revision.md)。这些CLI不是MCP工具，不能编造相应远程名称。
