# [待验收] WorkBuddy 宿主 readiness 回执复核

日期：2026-11-03（Asia/Shanghai）。检查窗口：11:16–11:22。

## 统筹结论

任务 1 的宿主加载、工具发现、白名单素材解析及零生成 dry-run 已按用户转交报告完成，结论为 **Host PASS（报告证据）**。Pilot 尚不具备启动条件；这不等于本次宿主检查失败，也不证明已完成真实视频生成。

证据来源为用户附件 `70132591-e458-459a-ba21-7e8a7be2f35d/Pasted text.txt`，SHA-256 为 `197f810b621937b5731565a28b8f769eff942a0338e7b1e5e59a3e08daeef363`。统筹已读取全文，尚未直接复核宿主的原始 manifest 核验日志和 `dry-run-receipt.json`，因此保留报告证据层级；附件 SHA 只标识这份报告，不验证远端执行过程。

## 宿主报告的已完成项

- 专家包 `lampstage-creative-expert`，版本 `0.12.2-vrd-dev.1`，私有审阅用途，`distribution_authorized=false`。
- 59/59 个 manifest SHA-256 匹配，入口及 6 个 Skill 识别通过。
- 远程工具 27 个、本地上传工具 2 个、客户视频工具 14 个均可发现；生成工具调用数为 0。
- 只读调用 `vrd_project_status`、`vrd_budget_status`、`vrd_check_connection`；认证检查报告 `authenticated=true`，参考和原创模式就绪。
- 白名单素材 8/8 存在，媒体魔数 6/6 通过，ffprobe 0 失败；两条 guide 尚未在清单声明 SHA，应在本地副本计算后记录。
- 计划校验 `ok=true`，两段待审核；`generation_authorized=false`。
- 预算状态 max 10 Token、images 0、reserved 0、remaining 10；这是已读到的状态，不是统筹新授予的费用或次数许可。
- dry-run 记录 `network=false`、`paid_service=false`、`task_created=false`、`acceptance=unverified`。这些字段描述 dry-run 本身；整个检查包含已报告的远程认证只读调用，不能描述为全程未联网。

## 统筹独立核实的更正

2026-11-03 11:34（GMT+8）通过 `mcp__lampstage_endpoint_test__capabilities({})` 读取当前能力目录：`video.single_call.status=available`，明确声明视频 `output_aspect_ratio=9:16`、`output_resolution=720P`，连续整数时长 5–15 秒，当前重试策略为 `bounded_retry@1` 最多 3 次。

因此原报告“竖屏视频能力未知、公开仅图片 1_1”的描述已被当前证据更新。该响应只证明平台声明，不能证明某个账户本次报价或真实供应商生成通过；认证 preview 仍是当前报价和就绪依据。视频实际输出继续按已上线的有效竖屏及目标 ±1 秒验收，不能把精确 720×1280 重新当作供应商原片唯一合格尺寸。

证据快照：[当前视频能力](2026-11-03-host-readiness-capabilities.json)。

`connection_context` 也不能按可见字段是否出现来判断。当前 `lampstage_customer_calls.py:68` 的 `ConnectionSession.check()` 先验证底层认证响应的归属合同，再返回脱敏投影；投影本来不含 `connection_context`，而 `private_library=available` 只在验证通过后返回。若宿主确实加载同版代码，报告中的 `private_library=available` 表明该合同已验证。下一步核对实际加载脚本 SHA 与脱敏回执即可，不应据此要求修改生产。

统筹核对源码的 SHA-256：

- `scripts/vrd-customer/lampstage_customer_calls.py`：`b26d19042725e7cacbf3d925650f19b545bd48c9778a9273e57130cdfcbbe870`。
- `scripts/vrd-customer/lampstage_customer_mcp.py`：`206ca65668386e42d16d6144ea43d12feb8a6d4f2858714b54dc851c15d5ad87`。

独立只读复核采用实际 spawn 参数 `model=gpt-6-sol`、`reasoning_effort=medium`、`fork_turns=none`，任务 `host_readiness_followup_review`；统筹随后直接核对上述函数及服务器 `previewVideoCall`，确认该结论与源码一致。

## Pilot 待补项

1. 本次不可变输入与请求 SHA，以及绑定该请求的当前认证报价；禁止沿用历史内测 0 Token 或虚填估算。
2. 父版本、恢复引用、revision manifest 和停止条件，应在 staging 副本中建立并核对来源，不能覆盖原项目或伪造已存在版本。
3. 素材权利授权记录仍需绑定本次素材与用途，不能从旧任务授权推导新生成许可。
4. 归属合同改为“待核对宿主脚本版本”；不从脱敏投影没有显示字段推断内部缺失。若实际回执为 `owner_context_unavailable`，才停用私有分析档案存取；它本身亦不是纯视频准备的 owner 门禁。
5. `max_images=0` 继续禁止图片生成；如复用既有图片，应保持 0，不为了通过检查增加预算；这不是纯视频 Pilot 的独立阻塞。

## 非生成报价准备的实际边界

当前 `vrd_prepare_platform_video` 在既有预算授权、已审核本地素材及已存在平台 asset ID 齐备时，可以取得认证 preview 报价，冻结请求 SHA，并写本地 prepared 记录。该路径不会上传素材，不预留预算，也不创建生成任务；不能称为纯离线，它包含认证网络请求与本地写入。生成和预算预留在独立 submit 路径，当前不执行。

输入尚缺 asset ID 或有效预算授权时只列缺项，不自动上传、不伪造 ID、不改写授权或账本。下一步交接见 [零生成准备工单](../../tasks/2026-11-03-workbuddy-pilot-preparation.md)。

## 本轮执行记录

仅复核用户回执、读取平台公开能力并更新本地文档。未创建/准备/提交/重试任务，未预留或修改预算，未上传下载媒体，未修改生产、数据库或原项目，未读取凭据；未 commit/push/部署。Hypit 受限源码用于复刻目的触碰：否。
