# WorkBuddy 服装单次实测接续（统筹核定当前版）

2026-11-04：统筹已核当前候选包、实际客户工具schema及冻结输入，并补齐本文件。此版替代旧staging/workbuddy-instruction.txt的操作说明，冻结prompt仍从原pending文件读取。只用于已授权私有实测，不是商用发行或现用安装已验收。工程retry@2与全工作区整理不作为本次前置。

## 任务与已有效授权

完整复刻参考片看得见的动作、顺序、剪辑。三段输入画面用户已完整看完；音频unknown/本次非必需，不重新求听音或预算。总20 Token，每段最多10；seg-1六秒最多一次，真实动作/人物商品/切镜/末态合格才seg-2五秒最多一次；无自动重试，delivery_policy必须省略。unknown只查原请求，不重投。不得使用另一tz-huaping Pilot的素材ID/预算，不能使用历史create/prepare/render入口。

## 1. 核运行包与宿主入口

本节受 [WorkBuddy 与 Lampstage 稳定运行基线](../../coordination/WORKBUDDY-LAMPSTAGE-STABILITY-20261107.md) 约束。候选包的 `.mcp.json` 是声明文件，不是要求宿主新增连接的指令。默认复用长期 `lampstage-customer-video`，不因更换 Agent、分支或候选包创建新连接。只有当前活跃安装无法证明包身份，且用户单独批准临时隔离测试并写明删除时点时，才允许使用带 `-d2test` 后缀的临时连接。

使用下列已独立解包并逐项校验的本机私有运行目录；不会覆盖现用专家。PowerShell变量仅为本次指令简写：

```powershell
$R = 'C:/Users/boss0/Desktop/05-项目文件夹/网站制作/lamp-saas-mvp-next'
$E = "$R/.codex-tmp/orchestrator-a-acceptance-20261104T215856/verified-package/lampstage-creative-expert"
$C = "$E/scripts/vrd-customer"
$P = "$R/workbuddy-expert/projects/kids-clothing-source-visible-test-20261103"
$B = "$P/budget"
$F = "$R/workbuddy-expert/reports/source-visible-realtest-20261103"
```

原archive：`$R/.codex-tmp/opencode-rework-20261104/c3-staging-full/releases/lampstage-creative-expert-0.12.2-vrd-dev.1.zip`，SHA `53413fb3715746d42e751ec35b2cdf4c8a056ecb044b289bea1959a0a7b8c3ca`。旁置manifest SHA `39030e2ae3c361fa07c3171d81119b7886360a3998e2320da970ad48ceaf97ff`，67文件均匹配。版本0.12.2-vrd-dev.1，private_review/non_distributable；0.12.0仅为历史发行基线，不用旧白名单证明dev已商用。

先核当前客户连接实际运行路径/SHA。如果当前连接已经加载同一候选的必要代码，复用现连接。如果当前连接与候选包不一致，停止并报告具体的版本、路径和文件 SHA 差异，不能覆盖现用安装，不能直接把候选包当作已加载。声明的stdio启动命令仅用于宿主已经批准的连接入口：

```powershell
node "$C/lampstage-customer-stdio.mjs"
```

工作目录为`$E`；Node桥按本机已有Python启动邻接模块。API base按声明为`https://lampstage.com/api/v1`。凭据仅由宿主原生表单或已有secrets字段注入，不在终端/chat输入、打印或导出密钥。不要直接在无宿主的终端运行上述命令冒充工具已连接；不能猜WorkBuddy菜单或改未知配置。如果宿主不支持独立加载且现用代码不符，只报告此具体缺口，不覆盖现用安装。

退出/恢复：停止本次独立测试连接及它拥有的Node/Python进程，重新选择原连接；旧安装/原配置未改，无需覆盖恢复文件。不退出其他任务进程，不删除本项目或候选目录。实际连接应发现14项客户工具，包含prepare/submit/recover/download。

## 2. 已冻结输入的本地验证

```powershell
python -E -s -B "$C/validate_plan.py" --plan "$P/edit/production-plan.json" --project "$P"
Push-Location $C
python -E -s -B -c "import sys,json;from pathlib import Path;import source_bindings as s;import vrd_records as r;p=Path(sys.argv[1]);plan=r.read_json_object(p/'edit/production-plan.json');print(json.dumps({i:s.latest_plan_review(p,plan,i)['result'] for i in ['seg-1','seg-2']}))" "$P"
Pop-Location
```

两命令必须exit0，validator ok=true，seg-1/seg-2 plan_review均pass。本次统筹已从`$E`实际跑过；generation_authorized=false是本地工具保守投影，不取消用户20/10授权，也不是允许跳过预算或工具检查。不要改计划或重复追加人审记录来凑pass。

本地project=`project-6e5ad373465f46a9bd987c71d8f9d060`，revision=`revision-02b33c16f36e47b8923f04b41d465315`；它们不是远端ID。单次REST不要求先创建远端project/revision。

| 输入 | SHA256 |
|---|---|
| source inputs/reference.mp4 | 031af9a662abaa50d3e3c5fd27f9ed3f248dc164f0abd0f9441c64b02b20566f |
| guide seg-1 | 5f79563a4761bcd7b20e5a53a3c5eac826f563ae120ea6e1347dc51efcf3200c |
| guide seg-2 | e13c33d1e56763015c2029a5f4e9f8e3bf47ce173b7804dbcc6755e23d21aea4 |
| seg-1 prompt UTF-8原CRLF | dc2d072cbab74f8223d29443dfc3e5ab01c6d89d3e2c76dd6f225af414b9dd0d |
| seg-2 prompt UTF-8原CRLF | 09f02d22ed22b1c9f5ae373e4dafe73a94f8ed3364a7e8978c0d805d0427076f |

## 3. 认证、预算与原请求检查（客户MCP工具）

调用`vrd_check_connection {}`，核已认证且video_readiness合同为lampstage-video-readiness@1、reference_video.available=true。公开health不是认证。原生表单不出现时核宿主版本与本包声明，不索要聊天明文密钥。

调用`vrd_budget_status {"budget_root": B}`，核本项目既有20总Token、剩余额度与视频尝试次数能覆盖本段；不重建/改写旧预算/授权/账本，不把退款当次数重置。这里只使用受支持工具给出的预算投影，不直接打开授权或账本正文。

稳定request_id：seg-1=`kids-source-visible-20261103-seg-1-v1`，seg-2=`kids-source-visible-20261103-seg-2-v1`。先用`vrd_call_record {"project": P,"budget_root": B,"request_id": 当前ID}`核本地原请求。确实不存在则进入本段准备；prepared则核冻结输入/报价后接续；submitting/submission_unknown/running/completed等已有痕迹一律先原ID恢复，不能换ID或再提交。

## 4. 读取参数并接线guide（先仅seg-1）

```powershell
$a1 = (Get-Content -Raw -LiteralPath "$F/seg-1-prepare-arguments.pending.json" | ConvertFrom-Json).arguments
$a2 = (Get-Content -Raw -LiteralPath "$F/seg-2-prepare-arguments.pending.json" | ConvertFrom-Json).arguments
```

只使用arguments，不能把外层历史status/ready_for_execution/human_execution_authorization传给MCP。不要从终端复制长prompt重新拼接；保留解码后字符串的CRLF与原SHA、有序reference_assets原六项、motion_file/segment_id/request_id/max_platform_credits=10。pending的外层旧“审核未完成”标签已过时，当前以第2节实测为准。

六参考依次为start_state_seg-N、identity_01b_closeup、identity_01、product_01、product_02、identity_02；不重传它们、不换角色/顺序。两份arguments仅motion_asset_id为null，需填本段guide真实ID。

先查本次已有非敏感上传回执/已知资产ID；可认证核实同SHA的既有guide优先复用。确无可复用ID时，按用户既有授权每必要guide最多上传一次。本次先seg-1：

```text
vrd_upload_media {"file_path": P + "/" + a1.motion_file, "kind": "video"}
```

调用前在本次非敏感运行记录记guide SHA/意图；返回asset_id或id与sha256，必须与上表seg-1一致，然后令`a1.motion_asset_id=返回ID`。成功或unknown均不重传；unknown先核原回执，无法确定则停报。不批量上传其他素材；不使用独立Pilot的cmw08u2v800s7o015twlc4wcz。seg-2直到前段合格后才按同法接线。

## 5. prepare、核精确报价、一次submit

用`vrd_prepare_platform_video`调用完整`a1`对象，必填字段为project,budget_root,request_id,segment_id,prompt,plan_origin,reference_assets,max_platform_credits,motion_file,motion_asset_id；**不要加duration或delivery_policy**，时长由已核本地plan的本段6秒取得。

该客户工具返回安全摘要，可能不直接带quote。准备记录在`$P/requests/lampstage/<request_id>.json`；只从本次请求记录白名单提取`preview.credits/unit/billing_mode`、`request_sha256`、`inputs`、body.duration/motion_asset_id/reference_assets/max_credits及prompt的UTF-8 SHA，核它们与当前冻结参数一致。不得打印整条记录、原始响应、授权ID、凭据或URL；此处不是读取预算授权/账本。request_sha256来自真实prepare绑定的请求，不用计划摘要或包SHA替代。

核本段实际quote为正整数且<=10、unit=platform_credits、billing_mode=standard、总已消耗加本段不超20、两段各最多一次，prompt/guide/六参考/SHA/时长正确、无delivery_policy。当前客户合同拒绝quote=0或internal_test；遇到时如实报告invalid_platform_quote并停在prepare，不改走旧入口或推断供应商免费。quote缺失/涨价超限/输入冲突同样停止；客户端submit还会核一次报价变化，不能绕过该保护。

前置真实满足且无已提交痕迹后调用一次：

```text
vrd_submit_platform_video {
  "project": P,
  "budget_root": B,
  "request_id": "kids-source-visible-20261103-seg-1-v1",
  "reserve_evidence": "用户原授权：本服装project-6e5ad373465f46a9bd987c71d8f9d060，合计20 Token、每段10，6+5各一次、前段合格才后段、无重试；依据为该项目evidence/human-budget-authorization.json（仅引用路径，不读取正文）"
}
```

reserve_evidence是本次已授予授权的依据字符串，不是密钥、金额、账单或request_sha256，不要求用户重新授权同一次请求。

## 6. 原ID恢复、下载、动作审核，再决定seg-2

```text
vrd_recover_video {"project": P,"budget_root": B,"request_id": 当前稳定ID}
vrd_download_video {"project": P,"budget_root": B,"request_id": 当前稳定ID}
```

recover省略reconcile，默认读取原请求；只有真实execution.next_action明确允许reconcile才按合同传reconcile=true，不能拿它重生成。submitted/unknown不再submit；无结果则保留原ID继续合理间隔查询或报告真实阻塞。completed后仅下载原结果，收取失败也不重新生成。

对工具实际下载到项目的输出运行`python -E -s -B "$C/qa_media.py" --project "$P" --video "实际候选项目内相对路径"`；不能用占位路径假造通过。完整正常速度播放实际输出，按冻结事件E01–E06-S1检查动作、先后、切镜、人物/商品与近景末态，并对照guide2/start_state确认无实质冲突。记录artifact/版本/真实SHA、逐事件证据和continue或stop；音频unknown/本次非必需，不伪写heard/pass/accepted，不借本次例外关闭全局交付QA。

如果专家无法完整播放/语义审阅，就呈现这条**新输出**给用户审阅后停在前段；已完成的三段输入不重看。前段缺动作、乱序、人物商品或末态明显错误/未知均停止，不消耗后段凑整片。前段真实合格且衔接无实质冲突时，按第4–6节使用a2和seg-2原ID执行一次；不用运行尾帧绑定强设新前置，记录“连续性未保证”，不增加上传或暗改计划。

最终回报非敏感摘要：实际运行包路径/版本/SHA、工具/认证与readiness、validator/plan_review结果、guide真实ID/SHA及上传次数、稳定request_id/平台任务ID、prepare/submit/收取是否发生、准确quote和request_sha、平台实际消耗、输出file/版本/SHA、逐事件/人物商品/切镜/末态证据、audio=unknown、continue/stop及具体原因。没有结果写unknown，不猜上游账单；用户最终内容接受独立记录。
