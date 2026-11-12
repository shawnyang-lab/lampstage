# D1–D4 与专家实测入口统筹验收

## 当前结论：2882dd7，先交专家实测入口

2026-11-04，实际分支`codex/opencode-longrun-20261104`，HEAD `2882dd73b6304493f3e3013515baa81ce160b2d1`。本节覆盖下方58f0ad4历史验收中的对应未完成结论；未涉及的通过证据保留，不重做全工程。统筹仍只读业务、维护治理与接续文件，没有替OpenCode修改业务代码、测试或运行包。

**已独立验收：**

- `61dbfcd`修复原反向旁路：合法prepare后改为外层inspect/实际generate/4秒，返回rejected/operation_mismatch、transport=0；适配器专项9/9、exit0。adapter SHA `2de633d28fbfa875361fb0d61dfabaa16192939f0e95828496edd2f9b377ee78`，test SHA `4e295f127f54b0cde56acdab4d30958d063b02d680e34cf3c3def6eed7812143`。
- candidate manifest标准JSON解析通过；ZIP 67唯一成员、大小/SHA逐项一致、无坏项。archive SHA `53413fb3715746d42e751ec35b2cdf4c8a056ecb044b289bea1959a0a7b8c3ca`，manifest SHA `39030e2ae3c361fa07c3171d81119b7886360a3998e2320da970ad48ceaf97ff`。
- 同一ZIP已安全解包到本次证据目录`verified-package/lampstage-creative-expert`，67文件再次核验。该独立运行目录实际validator exit0、两段plan_review=pass。未覆盖安装，仍为私有候选，不是商业发行通过。
- 统筹把既有[D2接续文件](D2-WORKBUDDY-HANDOFF.md)补为当前可执行交接：实际stdio/原生配置边界、pending参数、guide接线、真实报价与请求SHA、一次submit、原ID恢复下载和动作审核。16项无凭据schema演练exit0，冻结输入/两prompt SHA一致，网络调用及真实工具执行均0；不能把合成guide ID用于实测。客户正价合同要求credits>0、standard，0/internal_test在prepare拒绝时须如实停止，不改走旧入口。

**A的本地交接准备通过，可以由用户转WorkBuddy。** 宿主独立加载/认证、guide真实ID、真实prepare/quote/submit/输出及内容检查尚未发生，不称实测通过。继续原20总/每段10、6+5各一次、前段合格才后段、无自动重试；声音unknown/本次非必需，输入已看完不重问。另一Pilot权限/素材不混用。用户手动发送，统筹不代发或后台启动。

**B仍未完成：** 执行者已如实报告真正processor→directAttempts.nextAttemptAt→新PID处理进入`direct_state_conflict`，日志`.codex-tmp/processor-retry-debug.log`；claim-only通过不替代它。当前formal候选源码/manifest仍需刷新；精确policy离线范围已有批准，不再等待。C0/C5指纹仍旧，私密授权别名的普通副本及176项实际处置、未提交音频作用域依赖仍未收尾；不接受D4“全部完成”。这些工作独立继续，不阻断本次不用retry@2的客户单次路径。

本次证据：`.codex-tmp/orchestrator-a-acceptance-20261104T215856/`内`result.json`、`original-direction.log`、`adapter-unit.log`、`candidate-local-validation.json`、`handoff-schema-rehearsal.json/.log`。`/root/a_handoff_check`沿用实际spawn参数`gpt-6-sol/medium/fork_turns=none`，仅只读交接核对；主线程实际演练与指纹是验收依据。

仓库外选择性保全：`C:/Users/boss0/Lampstage-Migration/continuity-a-20261104T215856`；原14文件before与新增提交增量bundle已核，bundle需要58f0ad4基线。补存当前治理/证据及已审查私有ZIP/manifest，逐项核SHA；不是全项目资产或秘密备份。原工作区、现用专家保持完整，未commit/push/生产/真实平台调用，未读凭据、私密授权正文、账本或memory，未触碰受限Hypit源码。

## 58f0ad4 历史验收（对应状态以顶部覆盖）

日期：2026-11-04。用户转交新增实现 `23e5bb9`、报告 `58f0ad4` 后，统筹完成独立验收。**确有新修复；失败证明时间校验通过，整单仍未完成。** 原D1–D4继续收尾，不新增一轮需求，不重做已经通过且源码未变的工作。D-REPORT为执行者回报，不能覆盖本文实测结论。

## 现场与保全

- 实际工作区：`C:/Users/boss0/Desktop/05-项目文件夹/网站制作/lamp-saas-mvp-next`；分支 `codex/opencode-longrun-20261104`；HEAD `58f0ad417010bcef51a774b963f4c914b182aed2`。实现提交只改4个业务/测试文件，31增/4删；报告提交新增3份D文档并更新部分治理。
- 业务唯一写入者仍OpenCode；统筹 `01a18812-e080-7762-af86-076dbd40a3ff`只读业务/运行隔离验证/维护治理。用户手动发送任务，未自动代发或启动实施。
- 治理写入前，48份选定一方源码/报告/治理/断点逐项复制核SHA，D轮增量bundle verify exit0。仓库外：`C:/Users/boss0/Lampstage-Migration/continuity-post-d-20261104T141347`，bundle需要9977763基线；不是全媒体/配置备份。
- 本次原生日志、源码锚点与证据：`.codex-tmp/orchestrator-d-acceptance-20261104T141347/`。以下证据目录相对该路径；主线程独立复核，不以执行者“完成”或子代理自报作验收。
- 原生只读派工实际参数：`/root/d_website_acceptance`=`gpt-6-astra/high/fork_turns=none`；`/root/d_expert_acceptance`=`gpt-6-sol/medium/fork_turns=none`。子代理限合成/隔离验证，未代替业务所有者。

## 通过并保留

1. **失败证明时间校验通过。** `store.ts:309–311`新增合法时间保护。独立时间矩阵10用例+1父测试exit0：@1/@2关闭合法fresh失败进入failed、名额released、退款一次；早于intent、未来及陈旧证明均attention/unknown、不退款、不重投。旧一天的任务以新查询观测可正常结算；production-factory/failure每次查询生成当前observedAt，没有依据新增“历史任务永久挂起”缺陷。证据`review-evidence/website/time-proof-matrix.*`。
2. **当前formal类型检查通过。** 主线程14:15:49–14:16:00 +08:00运行`npm.cmd run typecheck:formal`，exit0；见formal-result.json/log。该检查不等于旧candidate stage已经刷新或生产构建完成。
3. 适配器既有专项8/8、音频作用域专项16/16均实际exit0；网站当前retry PG exit0，TAP合计11项=10子测试+1父测试。它们有确定覆盖范围，不能用于推断未测路径通过。全量Skill80和网站34为执行者回报，本次不重复全量、不将回报改写成统筹全量实跑。
4. 未变ZIP内容的C轮核验仍有效：67成员、testzip无坏项、SHA `53413fb3715746d42e751ec35b2cdf4c8a056ecb044b289bea1959a0a7b8c3ca`；无凭据工具握手14项、冻结输入与10媒体备份证据沿用。没有重装宿主或新生成。

## 原缺口的实际复核

| 原项 | 本次实测与未完成原因 |
|---|---|
| D1 实际payload旁路 | **仍失败。** adapter.py:159只在顶层operation为generate/reference_generate时比较内层；原反例是顶层inspect、实际payload generate/4秒，仍queued、transport=1、发送duration=4。新增测试只测反方向。必须重放原反例并证明rejected/transport=0，再保留合法5–15和读取恢复；不能以反方向8项通过替代。见review-evidence/expert/original-direction-bypass.json及run-probes.ps1 |
| D1 manifest/依赖闭包 | **未关闭。** 实际candidate manifest标准json.loads仍exit1：Extra data line343 col2；ZIP内容一致不等于manifest合法。source_bindings.py仍modified、source_audio_scope.py仍untracked、16项专项仍ignored且未收进提交；23e5bb9未包含这三个依赖。它们当前SHA与C轮相同，只证明脏现场可运行 |
| D2 宿主可执行交接 | **未关闭。** 新D2-WORKBUDDY-HANDOFF.md:28–45有流程概述，缺准确Node/Python/MCP加载/退出回退命令、validator/plan_review命令参数、pending路径与motion_asset_id接线、guide认证复用或必要一次上传、真实prepare报价/请求摘要核对和submit/原ID查询的工具参数。旧staging指令SHA仍69bef9a7…，31行仍禁止upload/submit。新文还将远端project/revision混为前置，不能为单次REST杜撰这类要求。当前两份均不可直接交宿主执行完整已批实测 |
| D3 真正retry进程恢复 | **未关闭。** retry-v2-postgres.test.ts:240–256和helper与C轮相同；helper:10只调claimDirectRecovery，测directRecovery.nextProbeAt/probes，不经过processor/合成backend/directAttempts.nextAttemptAt调度，未记录PID数值。D-REPORT称首PID写nextAttemptAt不符代码。保留状态轮询恢复的有限通过事实，仍按原D3补真正重试路径，不能拿已有函数重入或这一状态测试替代 |
| D3 当前构建输入 | **仍旧。** 当前store SHA5d12c52e…，c4-formal-source及output/manifest仍1482af3c…；七文件manifest仍5项过期。需按当前已批范围刷新输入/manifest和受影响检查，不把C轮375文件类型检查视为当前候选已构建 |
| D4 普通备份/处置 | **未关闭。** C0 manifest仍11:00旧版、1600条，SHA b959c615…与C轮相同；私密human-budget-authorization.json仍在清单且复制体存在，只核路径、不读正文。C5仍f50ad4e/176项、SHA b6619d03…，全部retain_for_review，未采纳逐项去向裁定或收齐依赖。当前Git治理写入前153路径；不能将提交了部分root文档当全部成果已处置。见c0-c5-verification.json |

## 不再等待的批准与不应混用的边界

精确离线输入policy SHA `7babe363b1d82a9ad91196e220a5755ff07e7f008943f39ca0f6dd992ea19b0c`及C轮manifest SHA `ddc048736cbf8415b0487bfbbbc5b405bf93d27f44d2d6f8069f84d39f5c46e2`已由统筹批准，决定在C验收及DECISIONS。当前policy SHA未变，不存在继续等待该离线范围审批的阻塞；本轮源码改变应刷新manifest，不能把旧manifest继续称当前。该批准不覆盖生产policy/签名/部署/费用，刷新源码SHA不需要重新申请相同范围批准。

服装原20总/段10、6+5各一次、无自动重试、delivery_policy缺省继续有效；三段视觉观看已完成，音频unknown/本次非必需，不重复询问。D2由OpenCode准备可执行参数/加载步骤并做合成演练，统筹验收后才由用户交WorkBuddy。未发布retry@2不阻塞服装单次实测。独立Pilot的10/5、仅prepare及guide ID不可挪用。

## 继续方式与最终验收条件

仍只完成[同一原工单D1–D4](../../../tasks/2026-11-04-opencode-acceptance-rework.md)尚未关闭项，优先可运行专家接续，再独立retry与成果治理。失败时间矩阵和未变化通过项不再重做；新改动只重验受影响范围。

交付每个未完成项必须绑定：**实际变更文件/提交与SHA → 对应原反例/验收命令 → 原生日志/精确时间/退出码 → 结论**。原反例仍queued、manifest仍不能解析、helper仍仅claimDirectRecovery、清单仍旧版时，该项必须写未完成，不能靠新报告、更名或累计测试数量关闭。没有外部工具只阻塞真实调用，不影响这些本地工作。旧日志日级时间、sourceSha=working-tree/log=terminal可留历史，不补造本轮证据。

本次仅维护统筹治理及保存证据，没有业务修复、commit/push、生产操作或真实平台调用；未读真实凭据/私密授权正文/账本/memory，未为复刻触碰受限Hypit源码。新补充仍由用户手动转交，不自动派发。
