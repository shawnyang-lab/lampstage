# [待验收] WorkBuddy 单镜头零生成准备

日期：2026-11-03（Asia/Shanghai）。所有者：WorkBuddy 专家执行，统筹复核。前置：[任务 1 回执复核](../workbuddy-expert/reports/2026-11-03-host-readiness.md)。

**最新结果：guide单次上传已成功，ID为 `cmw08u2v800s7o015twlc4wcz`；原WorkBuddy 13:48回执确认客户认证通过、14个客户工具可见，包括prepare，但本轮尚未调用。** 三资产在生产存在且同owner；与本次客户连接的归属和实际对象SHA由一次正式prepare验证。统筹已纠正自己造成的循环前置，不再要求用户猜连接账号。素材权利仍UNKNOWN，Pilot不能据此验收或生成；此次只做用户已批准的请求prepare。上传次数已用完，原工单/旧阻塞保留为历史，当前以文末13:48复核和最新裁定为准。

## 目标与范围

接续已通过的宿主 readiness，仅准备一个镜头的可审核请求与报价，不启动 Pilot 生成。原项目、历史任务、预算授权和账本保持完整；本地变更只在独立 staging 副本。可以复用既有图与素材 ID，`max_images=0` 不变。

## 可直接转给同一个 WorkBuddy 对话框的指令

以下保留最初派工指令；专家已交本地阶段结果，当前完整宿主接手指令与实际缺项以[准备结果报告](../workbuddy-expert/reports/2026-11-03-pilot-zero-generation-preparation.md)为准。`new_replication` 的 parent=null 如实保留，不为满足旧指令伪造 accepted 父修订。

```text
统筹已接收任务1：宿主加载、工具发现、素材解析和零生成dry-run通过。请继续完成单镜头零生成准备，不重复全套readiness。

先更正报告中的三点：
1. 当前video.single_call capabilities已声明视频9:16、720P、5–15秒，记录视频条目的新快照；平台声明不等于本次报价或供应商实测。
2. 当前ConnectionSession.check()的返回投影不含connection_context；private_library=available仅在内部归属验证通过后返回。核对实际加载的lampstage_customer_calls.py与lampstage_customer_mcp.py的路径/SHA，提供只保留状态/版本/时间的脱敏回执，不输出account_subject或凭据。版本不一致就如实说明，不改生产。
3. max_images=0保持不变，只复用已有图片，不生成或预留图片；它不是视频能力失败。

然后只在独立staging副本：
4. 给两条guide计算SHA并写入本次素材清单，保留原项目不变。
5. 记录不可变父版本、restore_ref、revision manifest与停止条件。采用现有正式契约，不编造恢复引用，不强改源码来让预检通过。
6. 为最高风险的一个镜头整理准确输入、用途/权利证据和预算授权来源。旧预算余额或历史0Token都不是新的生成授权；不得改写授权文件。
7. 检查素材是否已有属于当前账户、且SHA/审核绑定一致的平台asset ID。已有有效预算授权、素材和正式工具全部齐备时，允许调用一次vrd_prepare_platform_video取得当前认证preview报价与request_sha256，仅写staging中的prepared记录；确认实际宿主实现没有上传、预算预留、任务创建或供应商生成副作用。不添加delivery_policy，避免自动重试。
8. 任一前置缺失就列出精确缺项，不自动上传、不猜asset ID、不扩大预算、不用合成hash或旧报价代替。

最后返回：实际加载脚本SHA、脱敏连接状态、素材清单SHA、父版本/restore_ref、停止条件、报价和计费单位/模式、request_sha256、prepared或BLOCKED状态、生成次数=0、预算预留变化=0，以及下一步缺什么。不要输出私密账户主体、凭据或签名下载链接。

本次不执行submit/recover/download/upload/reserve_image_attempt，不重试历史任务，不修改生产，不启动真实生成。认证preview与本地prepared写入要单独记录，不能宣称全程network=false。
```

## 验收标准

- 视频能力和归属合同不再被错误判为缺失。
- 单镜头有真实本地输入 SHA、可核对的父版本与恢复引用、明确停止条件。
- 齐备时有当前认证报价和固定请求 SHA；不齐备时有具体缺项且无越权补造。
- 生成任务 0、供应商生成 0、预算预留变化 0；没有自动重试策略。
- 真实生成仍需统筹展示本次镜头、素材、准确报价、次数及重试边界，再按用户已有或新明确授权执行。

## 统筹准备记录

已核对客户端 prepare 与服务器 preview 路径并提供上述工单；尚未在 WorkBuddy 宿主执行本工单。没有调用 prepare/submit 或修改生产。Hypit 受限源码触碰：否。

2026-11-03 已实际发送既有专家对话 `01a197b0-feb2-7241-9f5c-df8669ba630e`，turn `01a19fb5-cb0b-7e42-b0cd-dbb4b5391454` 回应核对新基线、分工及本工单，明确零上传/预留/生成，当前先核本机可执行范围。实际宿主准备仍待回执，不将 Codex 对话回应当作 WorkBuddy 已执行。报告由专家所有者在其隔离范围交付，统筹只复核。

## 专家阶段交付与统筹登记

已收到上述专家原对话主动发入统筹的 `[执行回报][规则确认] WorkBuddy专家单镜头零生成准备阶段交付`，不是仅从文件推定送达。所有者先通过 read_thread 核验用户长期回报授权；本人回执为[owner-receipt](../workbuddy-expert/reports/2026-11-03-owner-receipt.md)，详细结果见[准备报告](../workbuddy-expert/reports/2026-11-03-pilot-zero-generation-preparation.md)及同名JSON，发送回执位于 staging/report-delivery.json。

本地已交：8项素材清单、两guide SHA、20文件输入快照与恢复副本、最高风险seg-01/6秒输入草案和12停止条件。项目为tz-huaping-replica-v1，不混用kids-clothing；原计划只读validate_plan通过，generation_authorized=false。原项目/预算/生产无本轮变更，prepare/upload/submit/生成均0、预算预留变化0。

统筹实际复核：报告JSON可解析；asset-manifest与input-snapshot-manifest两份哈希匹配；input-snapshot和restore-rehearsal各20个文件大小/SHA全部一致（合计40份）；prepared=false，current_quote=null，request_sha256=null。第一次只读核对在发现白名单还含source-probe、inspection、prompts、references时保守停止，核清文件名和目录边界后再核完，未改源文件或报告以通过检查。仅核输入快照，不冒充运行项目、完整解码或成片内容验收。

本地准备阶段最初登记为 BLOCKED_NOT_PREPARED：本次guide的真实已有motion_asset_id、当前图资产归属与素材用途/权利及适用授权、认证报价/平台request_sha256、真实客户prepare工具仍缺。下节用户直派报告已更新缺项关系与预算门禁证据，以最新复核为准。parent=null和revision_manifest=null不补造；20文件输入恢复不能替代正式运行修订。真实WorkBuddy后续按报告内完整指令核前置，齐备时至多一次零生成prepare，不上传、不生成或预留。磁盘脚本归一换行一致不等于实际运行bridge加载路径已核实。

专家报告另发现本地validate_plan与Skill默认离线能力仍有旧时长表；本次6秒不受影响，不将网站5–15的上线事实写成专家/Skill全范围已验。该差异记录为后续对应所有者核查项，本轮统筹不实施修复、不因此发无意义确认回信。

## 用户直派报告主动回传与当时阻塞（2026-11-03）

本轮角色：统筹 `01a18812-e080-7762-af86-076dbd40a3ff`；实施所有者仍为原专家对话。工作区 `lamp-saas-mvp-next` / `codex/next-phase-20261103`；统筹仅更新全局治理与本工单、只读核验，不修改专家报告/业务实现。专家执行，统筹验收。

用户在专家对话直接转交 WorkBuddy 12:02 报告，专家完成只读复核后，已实际主动向统筹发送 `[执行回报][关键变化] 用户直派转交单镜头零生成报告`；详细证据见[复核报告](../workbuddy-expert/reports/2026-11-03-host-zero-generation-receipt-review.md)及[同名JSON](../workbuddy-expert/reports/2026-11-03-host-zero-generation-receipt-review.json)。统筹已核对用户直派来源和报告，不再要求用户转述，不给执行对话发送仅确认收到的消息。

- 维持 **BLOCKED_NOT_PREPARED**。专家核宿主门禁数组实为13项：9 PASS / 2 FAIL / 2 UNKNOWN，原文首“10 PASS”合计错误。
- 缺 `motion_asset_id` 是直接参数阻塞；准确认证报价和平台 `request_sha256` 依赖后续正式prepare，不能以旧0价格或本地hash替代。素材权利 `rights_authorized` 仍UNKNOWN，当前资产归属待认证核实。
- 预算门禁PASS按宿主报告层接收；不再写为预算明确缺失，也不扩展为新生成授权。`max_images=0` 保留，不添加delivery_policy。
- `restore_ref` 的摘要对应21项内嵌清单canonical SHA，不是所指pilot-preflight.json原文件SHA，也不是正式vrd-revision@1；parent=null维持。不把两种摘要混用或虚构已验收父版本。
- 建议最小动作仅上传一次原seg-01 guide（3,780,635字节，SHA见专家报告），取得真实asset_id并核对SHA/归属。**该上传尚未授权，专家已在自己的对话向用户提问；统筹不重复提问、不代用户许可。** 原工单禁止upload仍有效，真实已有合格ID若被找到则可免上传。客户端上传代码审查不等于服务端费用或上传验收。
- 全部前置满足后仍只允许原范围内至多一次零生成prepare，记录实际报价/计费单位/模式/request_sha256后停止，不submit、生成、自动重试或改预算。当前回报的upload/prepare/submit/生成/重投均0，预算预留变化0。

本次统筹登记未改原素材、预算、专家报告、生产或业务代码，未执行上传/prepare/生成，未commit/push/部署；Hypit受限源码触碰：否。该回传验证“用户直派→执行者主动回报统筹”的流程，不代表Pilot或生成已通过验收。

登记验证：四份本轮治理文档55个本地链接全部存在；最新专家JSON门禁总数13、未授权上传及零调用字段一致；八份冻结候选文件SHA/大小与接收清单完全一致。`git diff --check`退出0，仅有既有Skill manifest换行提示。只读复核子代理 `reporting_governance_check` 的实际spawn参数为 `gpt-6-sol` / `medium`，确认规则覆盖接单/关键变化/交付及防回信循环边界；未授予写入或代替执行对话的权限。本次仅文档登记，未运行无关代码测试。

## 统筹协助选择上传路径（当时待用户决定）

专家对话用户turn `01a19fd6-9ed0-7452-a515-aae8a68a84ea` 直接要求“回报统筹对话框 让它协助我做决定”。统筹已通过read_thread核验原话，此次应向用户提供建议，区别于无新动作的状态确认回信。

统筹建议选择B：仅一次上传已核SHA/大小的原seg-01 guide，取得真实素材ID。A（找回既有ID）只有在真实记录存在且SHA/当前归属均能核对时才适用；当前记录未找到，不建议无限重复查找。上传只是取得素材编号，不是重新生成视频；客户端路径无生成/预算预留调用，不将此推导为已核实服务端零费用。

建议范围固定为专家报告中的一个文件、一次upload，核返回ID/SHA/归属，失败或响应不明立即停止、不自动重传。素材权利仍UNKNOWN，全部前置核清后才可按原授权至多一次prepare，取得实际报价与请求摘要后停止。不submit、不生成、不加重试、不扩大预算、不改生产。

在本节建议提出时，用户仅要求决策协助，尚未批准上传；建议本身不改变原工单禁止upload的规则。当时仍BLOCKED_NOT_PREPARED，统筹未调用上传/prepare/生成、未发执行许可。随后用户明确决定见下节。

## 单次上传授权（2026-11-03，已执行一次）

用户在统筹对话 `01a18812-e080-7762-af86-076dbd40a3ff` 回答“同意”，对应turn `01a19fd8-84b1-7911-9065-0aff89d83444` / userMessage `01a19fd8-86f3-7920-b8c3-940a59d29b0d`，统筹已通过read_thread核验。前一条建议为仅上传一次该guide、核对ID/SHA，全部前置满足后至多一次prepare取得报价后停止。此授权无须在执行对话再问用户一次。

本轮统筹角色/工作区/可写范围沿用上文；唯一执行所有者为专家对话 `01a197b0-feb2-7241-9f5c-df8669ba630e`。统筹只写本卡、STATUS/HANDOFF/DECISIONS，负责派发和验收，不代专家执行上传。

允许的一次实际上传：

```json
{
  "file_path": "C:\\Users\\boss0\\WorkBuddy\\2026-11-03-11-16-51\\readiness\\staging-project\\inputs\\guides\\revision-b7967b2e03f249cd85a9492afb3b4c4d\\guide_seg-01.mp4",
  "kind": "video"
}
```

调用 `vrd_upload_media` 前再次核本地文件3,780,635字节及SHA256 `c183f27b994db4b9f75a42050a8574004dd339ff47f038910375fdc0dcc30631`；上传一次，返回须有真实asset_id及一致SHA，当前账户归属按正式认证契约核验。失败/超时/响应不明立即停止，不盲重传；实际工具不可用时报告精确阻塞并准备同范围的宿主操作指令，不伪称已执行、不再请求同一授权。

上传许可不等于素材权利已确认。`rights_authorized`仍待独立核清，全部前置具备后仅按原工单至多一次prepare，记录真实认证报价、计费单位/模式及平台request_sha256后停止。`max_images=0`，不带delivery_policy、不submit、不生成、不重投、不改预算/生产；不读取或索要聊天明文凭据。

派发/执行状态：授权已登记，并已通过send_message_to_thread实际成功发至原专家对话（isError=false），包含可核验的人类授权来源、准确路径/SHA、一次调用与停止边界。专家turn `01a19fda-2409-7ef0-8e90-c705d230063e` 已明确接单并完成唯一上传，实际回传已收到；结果见下节，不把派发当执行。

本轮文档校验：STATUS/HANDOFF/DECISIONS/本卡四份文档49个本地链接全部存在；八份冻结候选文件SHA/大小未变；本轮四文档`git diff --check`退出0。未运行无关代码测试。

## 单次上传交付与统筹技术验收

已收到专家实际主动回传的 `[执行回报][关键变化/交付] seg-01 单次guide上传成功，prepare仍BLOCKED`。交付为[上传报告](../workbuddy-expert/reports/2026-11-03-seg01-authorized-upload.md)和[同名JSON](../workbuddy-expert/reports/2026-11-03-seg01-authorized-upload.json)。唯一上传于2026-11-03 13:24:19（GMT+8）开始，工具 `mcp__lampstage_endpoint_local_upload__upload_local_asset` 返回isError=false、status=ready；经专家契约复核，该正式入口与原客户上传同为 `/video-assets` 文件上传，未绕过凭据或使用临时transport。

统筹实际核验：执行对话记录只有一次upload_local_asset调用；脱敏回执的actual_upload_calls=1、真实asset_id=`cmw08u2v800s7o015twlc4wcz`、返回SHA与上文期望一致；重新读取本地guide核SHA/3,780,635字节一致。报告、回执、保护结果及宿主指令12项一致性检查全部通过，含未prepared、无报价/平台请求摘要、prepare/submit/生成/重试均0。保护报告记录原项目58项非敏感文件、20份既有报告无差异；统筹本轮未重读全部58/20文件，不夸大为逐项独立复验。

**上传子项技术验收通过；完整单镜头准备仍BLOCKED_NOT_PREPARED。** 原缺motion_asset_id已解除，不能继续写为ID缺失或授权待答。客户视频连接归属UNVERIFIED（不是FAILED）、素材rights UNKNOWN、当前Codex无vrd_prepare_platform_video仍待原WorkBuddy宿主接续。上传许可不改变权利判断，上传次数已用完，不自动再上传或申请相同许可。未发起预算预留，服务器账本差额未独立审计，供应商实际费用UNKNOWN。

可直接复制给原WorkBuddy的完整指令已保存于[host-continuation.txt](../.codex-tmp/workbuddy-pilot-preparation-20261103/authorized-upload/host-continuation.txt)，复用新ID，先核客户归属/权利/适用原预算，全部前置满足后至多一次正式prepare取认证报价/计费模式/单位/request_sha256后停止。当前Codex不能替原宿主完成prepare，未声称已在宿主执行；不submit、不生成、不重投、不带delivery_policy、不改预算或生产。统筹不对交付发送无新动作确认回信。

## 原WorkBuddy 13:48交接复核与循环前置纠正

用户直接交接[原宿主报告](C:/Users/boss0/WorkBuddy/2026-11-03-11-16-51/readiness/PILOT-HANDOFF-20261103T1348.md)，原文件SHA256 `a9265389fb97ba967763253b289b0c0abe33c9c0ba86b82ede38d83e6e2b78ba`。本轮统筹角色/文件范围沿用上文，只读审查与治理；专家和网站原所有者分别接回本轮证据复核，不代写实现。

宿主报告层已确认：13:48:59客户认证authenticated=true、private_library=available、参考模式ready，14个客户工具可见；原WorkBuddy有正式prepare，不能将Codex缺工具写成WorkBuddy缺工具。该轮upload=0、prepare=0、生成=0，与此前Codex已upload=1不冲突。guide/计划/参考/审核/预算摘要按宿主报告核对，统筹未读取真实预算正文或凭据。

原接续指令要求“prepare之前证明素材归属”，同时缺asset查询工具、禁止prepare完成该项验证，构成统筹自设的循环。**此处纠正指令，不要求用户口头猜测两个连接是否同账户。** 口头声明不替代服务器对认证用户与具体资产的校验。

网站所有者已交[生产只读核查](2026-11-03-guide-ownership-readonly.md)：guide和两张参考图存在、guide数据库SHA匹配、三资产同owner，均true；生产7个相关文件SHA与审查源码一致。统筹已读脱敏布尔/哈希证据；三资产同owner仍不能单独证明当前客户连接同owner，数据库SHA也不等于本轮重新下载对象核SHA。

统筹直接读核客户端及服务器，另由只读子代理 `prepare_boundary_readonly_review`（实际spawn：gpt-6-sol / medium / fork_turns=none）复核：正式prepare经认证POST `/video-calls/preview`，服务器按当前user_id检查guide/参考归属、实际对象SHA及媒体；客户端核返回ID/SHA，取得当前报价后写本地prepared。任务创建、预算预留和生成属于独立submit路径。API使用计数/last_used_at、临时下载解码和本地prepared落盘会正常发生，不能称零网络、纯只读或绝对零基础设施成本。没有新增任务/permit预留/平台Token扣款或供应商生成，不等于所有账单已经审计。

`rights_authorized` 不在正式prepare参数/代码门禁中；它仍是独立Pilot preflight的必填审核项。此次只准备已获授权的精确请求、验证归属和预计用量，不进入live Pilot或生成；保留rights=UNKNOWN、Pilot未通过，不代填true、不改源计划/审核/授权记录。不能为了不生成的请求准备额外要求用户作商用版权声明；真正进入生成/公开使用时仍须满足相应已确认范围和审核要求。

**最新执行裁定**：原WorkBuddy可沿用准确guide ID/原参考图/原prompt/seg-01/6秒及原适用预算，至多调用一次用户已批准的正式prepare，以这一次调用完成服务器资产归属/SHA/能力/预计用量校验。不得先另发preview“探针”，不得多次prepare，不带delivery_policy；失败、超时、结果不明、价格超原限或模式变化立即停止，不重传或重试。保持原稳定request_id；已有同一prepared记录则读记录，不另创请求。prepare成功后即停，不submit、不生成/重投、不预留或扩大预算、不改生产。授权仍来自上文用户“同意”，本裁定不新增权限。

纠正裁定已实际发送专家所有者；专家已交[最小修正版指令](../.codex-tmp/workbuddy-pilot-preparation-20261103/g1g2-review/host-prepare-corrected.txt)及[G1/G2复核](../workbuddy-expert/reports/2026-11-03-pilot-g1-g2-review.md)。统筹已读核指令复用原guide/request_id/参考顺序，禁止另发preview探针、重复上传/prepare或submit。旧指令保留追溯，现改用此新文件；实际原WorkBuddy本次prepare回执尚缺，不伪称已执行。只读子代理曾把PROGRESS.md的2026-10-26历史worker错误误认为新记录；统筹直接核日期后已排除，不以它判断本轮故障。

预算上限另核：非敏感BRIEF.md:23记载总10 Token、每段5；宿主13:48载荷把单镜头上限写成10，范围混用了。专家新指令保守采用 `max_platform_credits=5`，统筹已核BRIEF原文；不读取/修改真实预算授权文件，不提高原限。若正式客户端判定原适用授权不满足，则保留真实错误并停止，不代改预算以通过检查。权利UNKNOWN不被记为通过，正式Pilot仍待后续验收。

专家已实际主动回传 `[执行回报][接单/复核交付] 13:48宿主G1/G2与最小修正版指令`，统筹已登记；网站与专家两个既有所有者本轮均完成交付，不以文件存在冒充消息送达。专家报告的13项静态检查、22份旧报告及1份旧指令/10份来源保护结果属于所有者实测；统筹另核来源SHA、BRIEF每段限额、服务端7文件哈希/布尔结果、指令参数和明确停止边界。本轮没有新增平台任务、上传、prepare、生成、预留或生产修改；实际原WorkBuddy执行新指令及返回回执仍待，不能将文档纠正记成已经跑通。
