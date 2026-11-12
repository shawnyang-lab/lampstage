# [待验收] 单镜头零生成准备：专家执行结果

日期：2026-11-03（Asia/Shanghai）。**Host PASS 沿用；当前为 BLOCKED / 未 prepared / 未生成。**

## 接单与边界

- 执行对话：`01a197b0-feb2-7241-9f5c-df8669ba630e`（WorkBuddy 专家｜执行与证据（新对话））；来源为统筹派工。
- 当前资料基线：`C:\Users\boss0\Desktop\05-项目文件夹\网站制作\lamp-saas-mvp-next`；分支 `codex/next-phase-20261103`，HEAD `6b4c2f4eaaa76449a13da6c749cd6f07bfc66b6c`。
- 本轮只新增本报告、同名JSON、专家owner回执及独立staging文件；不改网站/Skill源码、全局治理、原项目、预算、宿主运行包或生产。
- 独立staging：`C:\Users\boss0\Desktop\05-项目文件夹\网站制作\lamp-saas-mvp-next\.codex-tmp\workbuddy-pilot-preparation-20261103`。首次写入前已核角色表/任务/分支，保全专家5份既有未跟踪报告及专家空tracked diff；其他所有者文件保留。

## 接收的宿主事实

用户任务1报告SHA为 `197f810b621937b5731565a28b8f769eff942a0338e7b1e5e59a3e08daeef363`。Host层PASS按报告接收，没有重跑59文件全包检查、宿主工具发现或认证。已直接读取同机已存在的dry-run脱敏回执：authenticated=true、private_library=available、两模式ready，时间为原回执；这不是本轮新认证。当前公开能力9:16、720P、连续5–15秒沿用已保存快照；本轮不再联网读取。
可见投影没有connection_context不构成归属失败。max_images=0保持报告中的禁止生图/预留图片约束，可复用既有图片，不作为视频失败原因。

实际素材项目是 `tz-huaping-replica-v1`，不是旧kids-clothing项目。已定位路径：`C:\Users\boss0\WorkBuddy\2026-11-03-11-16-51\readiness\staging-project`。原项目ID `project-6f81ec63621543049be9e261af875687`，revision `revision-b7967b2e03f249cd85a9492afb3b4c4d`。

## 本机实际完成

1. 8项真实输入重新计算SHA/大小，全部匹配计划或guide正式记录；原片和两条guide的ffprobe均exit0/stderr空。guide的SHA在正式guide记录中原已存在，旧白名单未列，本轮重新实测后补入当前清单，没有回写原清单。
2. 复制20个计划绑定的输入/观察/guide依赖到独立input-snapshot，逐文件核SHA；在新目录restore-rehearsal恢复同一白名单并逐文件核SHA，20/20一致。真实恢复引用见 `input-restore-reference.json`，指向实际manifest及原始文件SHA。明确只恢复输入，不恢复预算/授权/账本，不是完整运行项目。
3. 原项目正式validate_plan只读运行：exit0、ok=true、ready_for_review=[seg-01,seg-02]、generation_authorized=false。输入快照故意没复制project.json/records账本，完整项目校验exit2，报project_identity_mismatch/source_binding_mismatch；该失败实录保留，未伪装通过。
4. 选择seg-01（6秒）：抱放婴儿、双手与衣物交互、首尾服装状态变化，风险高于5秒衣物整理。两段均是2个必需动作/2张参考图，未沿用“seg-01数量更多”的不准确理由。保持原prompt/参考顺序和媒体。
5. 记录12条停止条件，以及当前准确输入草案；未填报价/币种/计费模式或平台request_sha256。
6. 第一方离线preflight选中seg-01；输入、停止条件、输入快照rollback结构通过，ready=false/execution_ready=false；缺rights与budget，Provider仍为external-unverified警告。第一次草案把resolution写为显示标签720P，产生本地capability_mismatch；按该引擎要求改为数值[720,1280]后消失，旧结果保留，未改Skill实现。此失败不能解释为线上不支持9:16/720P。离线scene request_hash不是平台request_sha256，二者明确分开。

两条guide：

| 文件 | 实测SHA256 | 大小B | 时长/尺寸 |
|---|---|---:|---|
| `guide_seg-01.mp4` | `c183f27b994db4b9f75a42050a8574004dd339ff47f038910375fdc0dcc30631` | 3780635 | 6.000000s / 720×1280 |
| `guide_seg-02.mp4` | `3348e46ba5c7ee01b98bc671c8e38b41c96fe6f1b357f1889642fc45b616fb7e` | 3561041 | 5.000000s / 720×1280 |

素材清单：`C:\Users\boss0\Desktop\05-项目文件夹\网站制作\lamp-saas-mvp-next\.codex-tmp\workbuddy-pilot-preparation-20261103\asset-manifest.json`；SHA `6a1c67edb70eade7aa8cbb74f8a54ac9d5a6cf502f7db3ede9196f4aa4a5bfb6`。准确单镜头草案：`C:\Users\boss0\Desktop\05-项目文件夹\网站制作\lamp-saas-mvp-next\.codex-tmp\workbuddy-pilot-preparation-20261103\single-shot-input-draft.json`。

## 脚本版本核对

只核两份磁盘脚本，不重跑宿主readiness。安装版为CRLF，仓库为LF；原始SHA不同，但归一换行后的完整字节一致。当前运行bridge实际加载路径尚未直接证明，不能将磁盘一致当运行中版本一致。

| 文件 | 仓库/LF SHA256 | 安装版原始SHA256 | 归一换行一致 |
|---|---|---|---|
| `lampstage_customer_calls.py` | `b26d19042725e7cacbf3d925650f19b545bd48c9778a9273e57130cdfcbbe870` | `b5a274b537d56b73b65e10514da2380053d3b3072f27052964bc5cb3bdfe1275` | true |
| `lampstage_customer_mcp.py` | `206ca65668386e42d16d6144ea43d12feb8a6d4f2858714b54dc851c15d5ad87` | `69d821431ec48e741f3f8a0bddd45cc51d0e69852642d95c546c3f97efccd85d` | true |

## 当前缺项与prepare边界

- `motion_asset_id_missing`：本次6秒guide没有可核对的现有平台motion_asset_id。已读本地guide记录仅有source_asset_id=asset-reference，这不是guide的远程ID；不上传、不猜ID。
- `current_owner_asset_binding_unverified`：计划中的两张图有历史平台ID及匹配SHA，但本轮未认证核验当前账户归属，不能仅凭本地ID当有效。
- `current_request_authorization_and_quote_unestablished`：本轮未读/改实际预算授权，未用旧10Token余额/历史0Token作为本次许可。缺本次准确输入/用途对应的有效授权证明和当前认证报价；计费单位/模式及平台request_sha256留空。
- `rights_binding_pending`：本轮未取得绑定本次素材与用途的权利证据，不代写rights_authorized=true，也不否定已有授权；交宿主按现有真实证据核对。
- `formal_parent_revision_not_present`：原项目mode=new_replication、parent=null、production-plan.revision_manifest=null；未假造accepted父候选或运行创建正式revision。已做真实20文件输入快照和恢复演练，但它不是完整运行项目/正式vrd-revision@1。
- `host_prepare_tool_not_exposed_here`：当前Codex工具清单未提供vrd_prepare_platform_video；不能用legacy prepare_video_job替代。磁盘脚本内容一致不证明当前运行的bridge加载了该路径。

本轮读取到宿主12:02已存在的pilot-preflight.json（不是新转来的授权）：其prepare.called=false，亦报告motion_asset_id缺失。它的restore_ref指向文件的raw SHA与所记SHA不同；所记SHA实际是嵌入revision_manifest列表的canonical SHA。保留原件并明确两种哈希语义；本轮新建独立、可逐文件恢复的输入快照，不修改其文件或冒称正式revision manifest。
正式本地revision CLI要求真实accepted父候选、QA/选择/反馈等证据；当前new_replication的parent=null，不能通过伪造accepted记录绕过。当前能核的上游版本是现有项目/revision及计划字节快照。
源码只读审查确认：prepare可发认证POST preview并写本地prepared/jobs/request记录；prepare路径本身不上传、不预留、不生成。它仍需真实已有asset ID、适用有效授权及当前原生工具。预算预留和submit为另一条路径，本轮不执行。实际引用：lampstage_call_core.py:324–400、lampstage_customer_calls.py:217–249、lampstage_customer_mcp.py:23–34、revision_creation.py:298–368/750–929。独立审查真实spawn参数gpt-6-sol/medium/fork_turns=none，任务pilot_prepare_contract_audit；主代理亦核源码和实际验证。
接口差异另记：专家validate_plan仍列4/5/6/8，Skill默认离线Provider仍有旧时长表；当前6秒不受影响，但不能据此把连续5–15全范围宣称专家离线已支持。本轮未修改两侧实现。

## 可直接转交同一个WorkBuddy对话的完整指令

```text
任务1 Host PASS已接收，不重跑全套readiness。继续单镜头零生成准备，原项目/原媒体/预算授权/账本保持不变。
源项目：C:\Users\boss0\WorkBuddy\2026-11-03-11-16-51\readiness\staging-project
专家输入及停止条件：C:\Users\boss0\Desktop\05-项目文件夹\网站制作\lamp-saas-mvp-next\.codex-tmp\workbuddy-pilot-preparation-20261103\single-shot-input-draft.json
已核8项素材清单：C:\Users\boss0\Desktop\05-项目文件夹\网站制作\lamp-saas-mvp-next\.codex-tmp\workbuddy-pilot-preparation-20261103\asset-manifest.json
输入快照与真实恢复引用：C:\Users\boss0\Desktop\05-项目文件夹\网站制作\lamp-saas-mvp-next\.codex-tmp\workbuddy-pilot-preparation-20261103\input-restore-reference.json
执行报告：C:\Users\boss0\Desktop\05-项目文件夹\网站制作\lamp-saas-mvp-next\workbuddy-expert\reports\2026-11-03-pilot-zero-generation-preparation.md

1. 沿用Host PASS，按当前会话实际bridge入口核对正在加载的两脚本路径及SHA。CRLF/LF归一后应分别为 b26d19042725e7cacbf3d925650f19b545bd48c9778a9273e57130cdfcbbe870 和 206ca65668386e42d16d6144ea43d12feb8a6d4f2858714b54dc851c15d5ad87。仅回报路径、版本、状态、时间；不输出私密账户主体、凭据或环境变量值。不能确认运行加载路径就标待核，不改生产。
2. 最高风险镜头为seg-01，6秒；两张参考顺序start_state→product。已有图ID只作历史线索，逐个核当前归属/SHA/审核绑定；本轮缺guide的真实motion_asset_id，不得拿asset-reference冒充。只能从本次真实已有记录核对，不猜ID，不上传。无ID即BLOCKED并列明。
3. 只按真实现有证据核本次素材用途/权利及预算许可，不沿用旧余额/0报价作为新许可；max_images=0保持，不创建或修改授权。
4. parent=null如实保留。输入snapshot仅有20个绑定文件，不能当完整运行项目或accepted父修订；没有符合正式契约的父候选/修订证据就列缺项，不伪造restore_ref或records/revision.json。
5. 仅当以上真实前置、正式隔离运行项目、适用授权及客户原生工具全部齐备，且实现确认不上传/预留/创建任务时，才允许一次vrd_prepare_platform_video取得认证preview。参数采用当前正式签名：project、budget_root、request_id、segment_id=seg-01、原prompt全文、plan_origin=reference_analysis、原顺序reference_assets[asset_id,file,role,label]、本次授权上限max_platform_credits、motion_file和真实motion_asset_id；不添加delivery_policy。缺任何值就不要调用。
6. 本轮调用上限prepare一次、submit零次；一旦prepared即停止。禁止submit/recover/download/upload/reserve_image_attempt、生成、重试旧任务、生产改动和预算写入。认证preview是联网+本地prepared写入，不能记network=false。输入文件SHA变化、认证/preview失败、报价或模式不明、超本次上限立即停，不自动重试。
7. 返回脱敏回执：实际加载脚本路径/SHA；素材清单SHA；源project/revision和真实恢复引用的范围；当前quote、计费单位/模式和最终request_sha256（未prepare均null）；prepared或具体BLOCKED缺项；本轮生成/上传/预算预留变化均分别记录实际值。不要把本地scene hash当平台request_sha256。
```

## 执行记录与回报规则

新增文件：本报告、同名JSON、2026-11-03-owner-receipt.md及独立staging。原项目58个非敏感文件及5份既有专家报告SHA前后一致；预算/授权内容未读取、复制或改写。未运行真实WorkBuddy会话工具，未上传/prepare/submit/recover/download，媒体/平台/供应商网络请求为0，生成0、预留变化0，未commit/push/部署，未改全局治理或业务源码。Codex线程读取用于核对分工和授权，另与媒体/平台网络边界区分。Hypit受限源码触碰：否。
已通过read_thread直接核验用户在统筹turn `01a19fbc-fde9-7251-8131-5a598620669d` 的原话：“有些任务 我会直接发给执行对话框 她们也要能自觉向你反馈任务情况”。后续按接单/关键变化/交付事件主动回报统筹；本报告保存后实际发送，发送结果独立记录在staging/report-delivery.json，不提前宣称送达。
