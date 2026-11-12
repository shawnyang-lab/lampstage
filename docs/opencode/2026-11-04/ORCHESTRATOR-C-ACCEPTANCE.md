# C0–C5 统筹验收（9977763）

日期：2026-11-04。用户告知“这轮修整也完成了”后独立复核。结论：**部分通过，整单尚未完成；只补本文列出的剩余项，不重做已通过工作。** 本文取代83c4baf时点的当前验收结论，原报告保留历史。

## 现场、角色与保全

- 工作区：`C:/Users/boss0/Desktop/05-项目文件夹/网站制作/lamp-saas-mvp-next`；分支 `codex/opencode-longrun-20261104`；HEAD `9977763c386d501eaa1020fb3f1ae5203d08ee7f`。本轮实现 `3c9c63e`，报告 `167f439/f50ad4e/9977763`。
- 统筹 `01a18812-e080-7762-af86-076dbd40a3ff` 仅只读业务、运行隔离检查及维护治理；OpenCode继续是本工单业务唯一写入者。新补充由用户手动发送，未代发/启动。
- 写入治理前，43份选定一方源码/报告/治理/断点已复制并逐项核SHA；增量Git bundle verify exit0。仓库外位置：`C:/Users/boss0/Lampstage-Migration/continuity-post-c-20261104T124709`。bundle需要83c4baf基线；这不是媒体/配置全备份。
- 原生日志与本次锚点：`.codex-tmp/orchestrator-c-acceptance-20261104T124709/`；下文证据相对于该目录。未读真实凭据、私密授权正文、账本或memory，未触碰用于复刻的受限Hypit源码，未生产操作/付费生成/提交/push。
- 原生只读复核实际参数：网站子代理 `/root/rework_retry_acceptance` 为 `gpt-6-astra/high/fork_turns=none`；专家子代理 `/root/rework_expert_acceptance` 为 `gpt-6-sol/medium/fork_turns=none`。主线程核验并承担最终裁定，不以子代理自报模型作证。

## 本轮通过并保留的成果

| 范围 | 实际证据及通过边界 |
|---|---|
| 明确容量失败结算 | @1与@2关闭时的合法model_capacity失败均failed、释放名额、一次退款；重复处理幂等。不是把unknown/read_error/成功后下载失败改退款 |
| 管理员诊断 | 非空attempts的中文展示只出现一次，双ID与历史信息保留 |
| 网站回归与类型检查 | 六文件32/32 exit0；主线程 `npm.cmd run typecheck:formal` exit0，12:47:54–12:48:16 +08:00。见formal-result.json与review-evidence/website |
| formal隔离输入 | ready、375文件、verify exit0、隔离typecheck passed/diagnostics=[]；仅是输入和类型检查，不是Linux npm/Prisma/Next构建或生产发布 |
| 完整专家候选 | ZIP 67文件，testzip无损坏；无凭据独立staging真实Node→Python initialize/tools/list exit0，14工具含prepare。不是现用宿主已加载验证 |
| 冻结输入 | validator exit0、ok=true、两段ready_for_review；source_review complete、两条当前上下文plan_review有效。generation_authorized=false，不能当真实调用权限/输出验收凭据 |
| prompt字节 | 当前指令CRLF 68/68；两段原prompt逐字节嵌入且与pending参数一致，SHA保持原值 |
| 已批媒体保全 | source-visible共10个源片/guide/参考图片，副本与原件大小/SHA逐项一致，不入Git |
| C5清点覆盖 | 176行涵盖本次治理写入前全部155个Git展开路径，另21条ignored历史日志；没有漏当前路径。清点覆盖不等于处置完成 |

## 剩余可复现问题

### 1. 实际发送payload仍可绕过校验（P1）

`video-production-director/adapters/lampstage/adapter.py:157`按prepared顶层operation决定是否校验，但176行发送payload。合成合法generate/5秒prepared后，将顶层operation改为inspect、payload换成generate/4秒，submit仍queued且transport调用1次，发送duration=4。证据：`review-evidence/expert/c2-submit-bypass.jsonl`。应校验实际发送的操作、顶层/内层一致性和实际payload，再接触transport；不能只补同一路径的duration测试。

### 2. 包清单格式与接续指令未闭合（P1/P2）

当前ZIP SHA `53413fb3715746d42e751ec35b2cdf4c8a056ecb044b289bea1959a0a7b8c3ca`。与之配套的manifest第343行末尾有字面反斜线n，标准JSON解析报Extra data；仅在内存去掉这两个字符后67文件大小/SHA全部匹配、无额外成员。因此接受ZIP内容闭包，**不接受实际manifest可供工具使用**。修真实生成出口并验证实际文件，不靠手工阅读或改版本白名单放行。0.12.2-vrd-dev.1继续private_review/non_distributable，不冒称商业发行。

`docs/opencode/2026-11-04/staging/workbuddy-instruction.txt`已修输入审核事实，但两pending参数motion_asset_id仍空；指令31行笼统禁止upload/submit，缺已批guide接线、pending参数加载/填入真实ID、真实prepare报价/request_sha核对、每段submit一次、前段动作/末态通过再后段的具体步骤。加载候选包、版本/SHA和回退命令也缺。它仍不能直接交WorkBuddy执行完整已批实测。

本地project/revision不能冒充远端回执；同时不能虚构单次REST流程必须创建远端project/revision的前置。未知guide ID只按实际客户工具处理：可认证核实的既有ID复用，确无可复用ID则按原实测授权每个必要guide至多上传一次，结果不明不重传。不能挪用独立Pilot的guide ID。OpenCode本轮只准备、离线演练指令，不执行真实调用/安装。

### 3. 失败证明的时间绑定不全（P2）

`apps/web/lib/video/direct/store.ts:309`通用终态分支校task/state/intentAt，但只有第八次耗尽分支313行检查observedAt。本次合成@1证明observedAt分别为2020-01-01（早于intent）和2100-01-01（未来），均被接收后退款/释放；两条负例exit1。见`review-evidence/website/capacity-time-probe.mts/log`。补原C1合法task/time证明要求，时间界限依已有合同处理；不声称真实供应商已经返回这类错误时间。

### 4. retry@2进程恢复证据覆盖了另一条路径（P1，独立收尾）

新测试确有两个真实子进程，但 `retry-v2-postgres.test.ts:228` → `helpers/retry-worker-child.ts:10` 调claimDirectRecovery，核的是directRecovery.nextProbeAt状态轮询。它没有经过处理器/合成backend的directAttempts.nextAttemptAt重试调度，也未在跨进程恢复中核30/120退避、开关、原ID/unknown、成功后收取失败、计费/告警幂等。须按原C4补真正重试链；已有普通PG测试和状态恢复测试保留，不要求真实供应商/生产/8次付费。**未发布retry@2不作为服装实测接续的额外前置。**

### 5. C0排除与C5处置尚未完成（P2）

C0普通副本1600路径唯一，1599个允许普通文件大小/SHA无差异；清单仍包含`workbuddy-expert/projects/kids-clothing-source-visible-test-20261103/evidence/human-budget-authorization.json`。仅核路径、未读正文；旧副本仅本机受限保留，不上传/不删，另生成正确排除别名后的普通副本及验证。

C5的176行全写legacy-unclassified/retain_for_review、initial_sha256=unknown和泛指恢复目录，没有逐项内容理由/具体去向；原始SHA确实未知须保持未知，不能编造。应依据已存在所有者报告选择性收齐允许提交的闭包，私密/媒体/缓存本地留存。尤其source_bindings.py依赖未跟踪source_audio_scope.py及ignored专项，属于本例有证据、有项目/修订/媒体限制的音频例外，不是一般放松QA；原owner报告与changed-file-manifest已有来源可核。不得留依赖在脏现场后说干净检出已可恢复。

统筹已组织逐路径去向审查，实际子代理参数 `/root/c5_disposition_review`：`gpt-6-sol/medium/fork_turns=none`，结果见本次证据目录`c5-disposition-review.json/md`。按方向与来源裁定：**73项进入选择性提交审查，101项本地留证，2项受限本地留存**；73项不是无条件全部可提交，仍要核内容安全、SHA和必要验证。治理/有效实施卡与所有者报告保留项目记忆，冻结输入文本按依赖和隐私再核；运行日志/补丁/前快照/ZIP不混入源码；私密授权与预算状态不入Git。音频作用域专项被ignore且不在这176项里，仍须作为代码闭包第三成员显式核验。当前没有必须交用户判断的产品取舍；开始执行前刷新包含本次新增治理文件的实际清单。以上是统筹处置决定，**选择性审查与本地提交尚未执行**。

## 统筹已作出的批准与下一步

1. **批准确切候选policy用于离线构建输入审查/验证**：SHA `7babe363b1d82a9ad91196e220a5755ff07e7f008943f39ca0f6dd992ea19b0c`；对应formal manifest SHA `ddc048736cbf8415b0487bfbbbc5b405bf93d27f44d2d6f8069f84d39f5c46e2`。差异仅+16个当前一方依赖/-1个不存在旧output路由，限制/禁止项未变。该决定解除本地输入审核等待，**不改生产policy、不批准部署/正式签名/费用**。旧+12/+13及notready记录为历史，不覆盖本次实际核验。
2. 优先修客户端边界/manifest及交可执行宿主指令，形成独立可交付的实测接续材料；然后单独补失败时间/真实重试恢复和安全处置。未变化的32测试、类型/工具握手等证据复用；变化影响的项目重验。
3. 只执行[返工单最新D1–D4补充](../../../tasks/2026-11-04-opencode-acceptance-rework.md)。任务已准备，待用户发送；统筹不代发，不声称已接单。专家接续材料验收通过后再由用户交WorkBuddy，不能发送本轮仍缺步骤的旧指令。

本轮没有新视频、没有新生产发布；未提交成果尚未清理完，跨设备完整资产迁移和新设备恢复也仍是独立待办。


## 后续执行回报对账（2026-11-04 13:40 +08:00）

用户转交一份声称已读本报告并完成D1–D4的执行回报，但其起点83c4baf、四个提交至9977763、指令及ZIP SHA、1600/176清单均为上轮C交付；其D1–D4标题也未对应最新工单。统筹再次只读核HEAD仍9977763，8个关键源码/测试/指令/清单SHA与上次验收完全一致，candidate manifest仍Extra data line343 col2。**当前工作区未发现最新D补缺的新成果，不按完成登记，不重复全量测试。** 回报不能证明本地或别处没有尝试，若另有工作区须先给准确路径及新文件/提交证据再对账，不覆盖当前现场。

最新工单D1–D4继续有效：从9977763之后实际成果继续，第一项是operation错位导致实际payload校验旁路，不是重报已经通过的容量退款。离线输入policy精确版本已批准，不再作为等待项。任务仍由用户手动转交纠正，统筹未代发/启动或业务写入。安全对账证据：`.codex-tmp/orchestrator-c-acceptance-20261104T124709/delivery-reconciliation-20261104T134057.json`。
