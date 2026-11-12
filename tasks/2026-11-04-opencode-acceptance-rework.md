# [待验收] OpenCode 长任务定向返工与再验收

## 最新状态：2882dd7，A本地交接已通过（2026-11-04）

本节覆盖下方各历史入口的对应状态，不新增返工轮次。统筹已独立复现原反向旁路被拦截（transport=0、适配器9/9），核manifest标准JSON/67成员SHA，并从同一ZIP独立解包验证validator与两段plan_review。现有[D2完整接续文件](../docs/opencode/2026-11-04/D2-WORKBUDDY-HANDOFF.md)已由统筹补齐准确参数/实际宿主入口边界，再做16项无凭据schema演练；A本地准备通过。由用户转给WorkBuddy进行真实加载/认证/guide/prepare及原授权条件内单次生成；尚未派发、调用或取得新输出，不称真实实测完成。无需再让OpenCode为D2概述另跑一轮。

B仍按原授权继续：真正processor/directAttempts.nextAttemptAt跨进程路径报direct_state_conflict；claim-only通过不替代它。刷新当前网站候选源码输入/manifest，精确policy离线范围已批准。C0普通副本排除别名与C5实际逐项处置/依赖收齐仍未完成，不能使用旧176项全retain_for_review表示完成。不要重做已通过且未变部分，不以B工程全单完成阻断不用retry@2的服装单次实测。业务唯一写入者仍OpenCode；任务只由用户手动发送。详见[D验收顶部](../docs/opencode/2026-11-04/ORCHESTRATOR-D-ACCEPTANCE.md)。

## 当前优先级：先让专家实测，再分别收尾工程（2026-11-04 PRD复核）

用户询问“还要修多久、是否偏离项目”。统筹按主PRD §0/§2/CR01/CR06/CR07复核：产品方向不变，当前执行把一次实测与全工程收尾捆绑，延迟了核心结果。**本节覆盖下方旧的整体先后关系，不增加需求、不取消原缺陷、不更改安全或内容标准。** 本轮从实际HEAD58f0ad4之后继续，业务唯一写入者OpenCode；由用户手动转交，不自动派发。

### A：下一次先独立交付可实测入口

目标是用户能把完整材料直接交给WorkBuddy，按原授权真实运行并检查服装前段6秒，合格才后段5秒。OpenCode仅准备与离线演练，不替用户调用平台或覆盖现用专家。

1. 复用已经验证的67文件私有候选包及冻结输入，不重建架构。修实际manifest JSON并核与包一致；如运行文件未变，不重复全部打包/握手。保留可恢复的准确版本/文件清单，现有备份有效不重复做全项目归档。
2. 明确当前客户工具实际加载的独立入口，补齐本次音频非目标模块及所需运行依赖；交准确加载、版本/SHA检查、退出/恢复原入口命令，使用现有原生凭据入口、不覆盖现用安装。现用宿主若已经具备完全相同且已核的模块可复用，不强迫升级全包。
3. 只完善一份现有D2接续文件：pending参数读取/guide ID复用或已批必要guide各至多上传一次、真实prepare/quote/request_sha、一次submit/原ID恢复收取、前段动作/末态审核后段的具体工具参数和停止条件。做一次无凭据合成演练并交给统筹；不再追加另一套流程文档，不要求重复观看/听音或预算。
4. A按**约1–2小时本地工作量安排，启动后90分钟给阶段检查点**：交已可验收材料，或具体还缺哪个文件/工具、实际错误与最小下一步；这不是对外部生成耗时、模型可用性或动作合格的保证。到检查点继续授权内可做项，不用“整单未通过”掩盖A是否已经能独立交付，也不凭截止时间放行未验路径。

**A通过即可交用户转WorkBuddy，不等待B完成。** 真实宿主连接/素材/prepare仍按原权限与实际回执核验；只有命中本次实际调用链、影响凭据/预算/输入正确性/未知不重投/结果完整性的缺陷可以阻断本次实测，须说明准确调用链和复现，不能把任何通用缺陷都列前置。

### B：原已授权工程工作继续，独立验收

- 通用Skill `LampstageAdapter`原方向旁路仍需修复，但当前客户实际路径是`lampstage_customer_mcp.execute → CustomerCalls → CallCore → NativeTransport`，67文件客户包不包含该Skill适配器；这项不再阻断当前客户单次路径的A验收。若后续证明真实宿主确实经过它，按实际证据调整，不能仅凭架构概述推定。
- 未发布retry@2/八次重试的真实进程恢复、网站候选构建输入刷新及完整工程发布准备独立继续；本次服装不使用该重试策略，不以它们完成作为一次实测前置。精确policy离线范围审批已给，不再等待。
- C0普通副本排除与C5逐项审查/选择性提交继续按原裁定执行，旧受限副本只本机保留，完整原现场不删。A必需运行文件必须有可恢复闭包，但不要求全工作区先变干净。

原D1–D4与最新验收里“未完成”的事实保留，不能把B后置改写成已通过。B可在A材料交付后继续本地处理，独立状态回报；**不让用户为了等待B而一直拿不到专家实测材料**。服装20总/段10、6+5各一次、前段合格才后段、无重试/delivery_policy缺省和所有原安全边界不变，Pilot权限不混用。通用能力沉淀仍在真实动作结果后推进，同片复用/自主创作仍属PRD后续范围。

## 58f0ad4 实际验收后的续工入口（仍为同一D1–D4）

用户已转交23e5bb9/58f0ad4新增交付，统筹[最新D验收](../docs/opencode/2026-11-04/ORCHESTRATOR-D-ACCEPTANCE.md)确认：失败时间保护通过；其他下列原项尚未完成。**从58f0ad4之后的实际工作树继续，不重做R/C、通过的时间矩阵或其他未变检查，不新增E轮需求。** 工单下方D1–D4仍是完整范围与授权；本节给最新状态，取代其中旧“无D新成果”和从9977763起步的当前表述。OpenCode仍是业务唯一执行者，统筹只验收/治理；由用户手动转交，不代发或后台启动。

| 原项 | 交付前必须实证的结果 |
|---|---|
| D1 原方向旁路 | 合法prepare generate/5之后，外层改inspect、内层generate/4：必须rejected且transport=0；当前仍queued/transport=1。新增反方向测试不能替代。适用操作和实际payload校验按合同统一处理 |
| D1 包与闭包 | 实际candidate manifest标准JSON解析exit0，67文件大小/SHA与ZIP匹配；source_bindings/source_audio_scope/ignored专项依赖选择性收齐并在独立导出验证，不能只留脏现场 |
| D2 可执行指令 | 交实际加载/版本SHA/退出回退命令、pending参数读取与motion_asset_id填法、真实客户工具guide复用或已批必要guide一次上传、prepare报价/请求摘要核对、submit一次/原ID查询/前段审片后段的具体参数，并以合成回执演练。新45行流程概述与旧禁止upload/submit指令均未通过；不杜撰远端project/revision前置 |
| D3 真正重试 | 新旧两个测试进程必须经过processor/合成backend/directAttempts.nextAttemptAt重试调度，留实际PID/时间/持久状态和原要求的保护；现helper仅claimDirectRecovery/nextProbeAt轮询，不能再称真实重试恢复 |
| D3 输入刷新 | 当前store SHA5d12c52e…须与隔离输入/manifest一致，七文件manifest刷新。精确policy范围已离线批准，不再等待同一审批；只刷新源码SHA无需重批范围，不改生产policy/部署 |
| D4 实际处置 | 另建正确排除human-budget-authorization别名的普通副本并验证，原受限副本保留；按统筹73候选审查/101本地/2受限去向实际逐项审查/选择性本地提交。不得继续交旧f50ad4e清单176项全retain_for_review来表示已完成 |

已实跑通过并保留：时间矩阵10用例+1父测试、formal exit0、现有retry PG 11项（10子+1父，仅有限状态恢复覆盖）、adapter8/8及音频作用域16/16。完整ZIP/工具发现/冻结输入和10媒体备份未变沿用。没有新真实视频/生产发布；完整宿主指令须先通过统筹验收再交WorkBuddy，未发布retry@2不作为服装实测前置。

证据在`.codex-tmp/orchestrator-d-acceptance-20261104T141347/`。每项交付必须写实际变更文件/提交/SHA、对应原反例或验收命令、原生日志/精确时间/退出码和结论；原反例仍失败的项写未完成，不能通过写报告或增加无关测试计数关闭。已有全部授权内本地工作继续自主完成，不逐阶段询问；真实平台调用/安装/生产/push/秘密/未知删除边界不扩张。

## 最新补充：9977763 验收后只收尾 D1–D4

这是当前执行入口，取代下方C0–C5的“尚未执行/从83c4baf开始”。C0–C5和R0–R7原文保留为需求与历史，不从头跑。用户已告知C轮完成；统筹实际验收见[最新报告](../docs/opencode/2026-11-04/ORCHESTRATOR-C-ACCEPTANCE.md)，已通过成果保留，整单尚未完成。

实际工作区 `C:/Users/boss0/Desktop/05-项目文件夹/网站制作/lamp-saas-mvp-next`；分支 `codex/opencode-longrun-20261104`；验收HEAD `9977763c386d501eaa1020fb3f1ae5203d08ee7f`。开工核最新HEAD/status，不切回/重置基线；唯一业务写入者仍OpenCode，统筹只验收治理。**用户已转交一份声称D完成的回报，但统筹核得仍为旧C提交与相同文件，最新D补缺未获完成证据**。按本节继续，由用户手动转交纠正，统筹不代发/启动或虚记接单。启动后自主完成本地可做项，不逐阶段询问。

已过：网站六文件32/32、formal类型检查、375文件隔离formal输入/类型验证、67文件ZIP内容及无凭据Node→Python握手14工具、冻结输入validator/两条计划审核、10文件媒体副本SHA。它们对相同文件仍有效，不重做整项目；源码变化时只重验受影响项。当前普通备份排除不全、包manifest/指令及retry恢复范围等见下文。

### D1. 优先封实际payload旁路，形成可加载候选闭包

- [ ] 复现最新验收的operation错位：合法generate/5秒prepare后，prepared顶层改inspect、payload改generate/4秒，当前submit触发transport一次。校验**实际将发送的payload及操作与封装一致性**；未知/错位operation按合同拒绝，非法请求零transport。保留合法prepare/submit、幂等和仅读恢复语义；不能仅再补顶层generate的duration样例。
- [ ] 修当前candidate manifest末尾字面反斜线n，定位实际生成出口，标准JSON解析实际文件后核67成员/大小/SHA/路径安全/无额外成员。现ZIP内容通过可复用；如文件变化则重打包重核。保持0.12.2-vrd-dev.1私有审阅、不改变历史发行白名单以冒充通过。
- [ ] 按已有takeover报告及changed-file-manifest，选择性收齐source_bindings.py、source_audio_scope.py和ignored test_source_audio_scope.py依赖闭包，并在仅候选文件的独立导出中做受影响检查。例外只覆盖既定服装项目/修订/真实视觉证据和三媒体，不扩成通用音频放行。
- [ ] 在独立目录给候选实际加载入口、Node/Python/MCP启动参数、版本和SHA检查、清理退出/回到旧入口的准确命令。保持现用安装与配置不变；无凭据initialize/tools/list及合成行为验证，不能靠源目录PYTHONPATH。

### D2. 给WorkBuddy可直接执行的完整实测续行指令

- [ ] 更新现有staging/workbuddy-instruction.txt及说明，交准确命令/工具参数，不仅流程口号。包含D1候选校验/独立加载方法、当前validator和两段plan_review上下文核验、pending参数准确路径及加载方式、两prompt原CRLF/顺序/SHA保护。
- [ ] 本地project/revision与远端任务/资产ID分清；不杜撰单次REST生成需要远端project/revision。两pending motion_asset_id空须有接线步骤：可认证核实的同SHA既有guide ID优先复用；确无可复用ID时按原实测卡授权每必要guide最多上传一次，留intent/真实回执；unknown只查原ID不重传。不能用tz-huaping的ID或“仅prepare”权限。本轮OpenCode**只准备指令和离线参数演练，不实际上传/调用平台/安装**。
- [ ] 写清prepare→核真实quote/request_sha/参数→每段submit至多一次→原ID查询/收取→前段技术、动作、顺序、切镜、人物商品与末态审阅→合格才后段的工具调用与停止条件。已批20总/每段10、6+5各一次、无自动重试、delivery_policy缺省。需要真实前段输出才可绑定实际尾帧；发生绑定/上下文变化，按现有合同重新核受影响审核/摘要，不伪用旧plan_review。
- [ ] 用户已完整看三段输入，音频unknown/本次非必需；不重新求观看/听音/预算。新输出未审不能写pass/accepted。宿主播放/审阅缺能力时给准确已有入口或需真人的片段，不以抽帧/元数据替代完整播放。缺真实必要权利/认证/包前置如实列具体项，不用笼统禁止upload/submit抵消已授权的完整服装工作流。
- [ ] 用合成工具回执从新指令走一遍，证明有唯一下一步/幂等停止，不伪造真实报价、资产或任务ID。D1/D2可以先独立交付验收，**未发布retry@2不阻塞服装单次实测**；其余本地D3/D4仍继续完成，不以先交付为整单完结。

### D3. 独立收尾网站失败时间与真正retry恢复证据

- [ ] 接收统筹`review-evidence/website/capacity-time-probe.mts`的两条负例：observedAt在intent前/未来均不应仅凭task/state进入退款释放。按既有合法时间证明合同最小修复通用终态分支，保留正常@1/@2关闭退款/名额/幂等和unknown/成功后收取失败保护；不发明供应商错误分类。
- [ ] 现有两个真实子进程测的是claimDirectRecovery/nextProbeAt，保留这项通过事实；另用隔离PG、合成backend、自己拥有的两个worker子进程，经过实际processor/directAttempts.nextAttemptAt调度，记真实PID/时间/持久状态，核退出后续接、30/120退避、开关、CAS/lease、原ID/unknown不重投、completed下载失败不重新生成、账单/告警幂等。允许用测试时钟缩短等待，但必须经过真实目标调度路径，不能手改lease后函数重入冒充进程恢复。
- [ ] 统筹已批准确切离线输入policy SHA `7babe363b1d82a9ad91196e220a5755ff07e7f008943f39ca0f6dd992ea19b0c` 与manifest SHA `ddc048736cbf8415b0487bfbbbc5b405bf93d27f44d2d6f8069f84d39f5c46e2`；解除本地输入审查等待，原限制不变，不改生产policy/签名或部署。如D3改文件则刷新manifest、区分仅文件SHA变化与policy范围变化。更新已过期的七文件manifest；可用现环境继续原已要求的隔离构建，环境不支持则交原生错误/准确解除步骤，不将类型检查冒称Linux生产构建。

### D4. 正确排除私密副本、按统筹裁决完成实际处置与断点

- [ ] C0允许普通文件1599项大小/SHA通过；仍混入human-budget-authorization.json。只核路径、别名规则与复制范围，不读正文；原副本本机受限保留、不上传/删除，另做正确排除后的普通恢复副本，逐项验证。10已批准媒体副本可复用，不重复复制全资产。
- [ ] C5覆盖176行/155当前路径的进步保留，但不能全部legacy-unclassified/retain_for_review。依原所有者证据、内容与统筹处置建议，逐项写实际来源/作用/最终SHA、提交或本地专用/历史归档/确实待决的去向理由与准确恢复路径；初始SHA无历史证据继续unknown。已知运行闭包/有效治理与审查文档选择性本地提交；媒体/私密授权/预算状态/本机副本/可再生原生日志本地保存，报告只留无敏感摘要/引用；审查不清的具体项保留并写实质问题，不能把全部回推用户。
- [ ] 只在当前独立分支按原授权选择性本地提交，检查staged diff和范围；不git add .、不push/master/生产/schema、不删除未知成果。未提交必须有明确本地保留理由及恢复位置，不能为了Git干净丢掉成果。修正交付数量和过期结论，保留历史报告原文，新增当前解除证据。
- [ ] 全部本地可做项完成后交D-REPORT、最终manifest/commit/原生日志、逐项处置与唯一NEXT-ACTION；同步当前治理入口，**不改统筹验收报告来伪造通过**。每步开始记录源码指纹/精确时间/退出码/断点，以便中途模型失败能接回。

### 用户可复制给OpenCode

```text
这轮C0–C5的统筹验收已经完成，部分通过。请读 docs/opencode/2026-11-04/ORCHESTRATOR-C-ACCEPTANCE.md，执行 tasks/2026-11-04-opencode-acceptance-rework.md 顶部“最新补充 D1–D4”。
沿用真实next工作区、codex/opencode-longrun-20261104和9977763之后的实际成果。先修实际payload旁路、包manifest和可执行WorkBuddy指令，再完成独立网站补测和逐项成果处置；不要从头重做R0–R7/C0–C5。
已过且源码未变的证据复用，本地policy输入审查已由统筹批准。自主自检、修复并完成全部本地可做项，给真实日志、选择性本地提交和可接回断点。
本轮不执行真实平台调用、不安装覆盖现用专家、不push/改生产/schema/删除未知成果；不要把这些限制误写成未来WorkBuddy不能执行原已批服装实测。任务仍由我手动发送。
```

---

## C0–C5 原始要求（历史与未关闭项核对依据）

## 当前轮：83c4baf 交付后补缺 C0–C5（优先执行）

用户已确认上一轮执行结束；统筹再验收见[返工验收报告](../docs/opencode/2026-11-04/ORCHESTRATOR-REWORK-ACCEPTANCE.md)。**整单仍未通过。** 当前实际分支 `codex/opencode-longrun-20261104` / HEAD `83c4bafe229a513d59dd17842b15082fceb66f18`，保留13d3b50、ec4775f和所有未提交成果。只补下列缺口，原R0–R7保留为范围与历史，不从头执行、不创建替代框架、不重做已通过且源码未变的检查。

本轮仍由用户手动发送；OpenCode 是业务范围唯一执行者，统筹验收。**未发送前不能登记已派发/已接单。** 不 push、不改master/schema/生产、不安装或覆盖现用专家、不创建真实视频任务。本轮目标是完成可独立的本地补缺与安全接续材料；原服装20/10和Pilot10/5权限不扩张、不混用。真实 WorkBuddy 接续另由用户发送最终通过的指令。

### C0. 保护当前成果与正确恢复范围

- [ ] 先核当前HEAD/status/唯一写入者，保留本轮最新状态；使用现有 `.codex-tmp/opencode-rework-20261104/` 增量记录和新的步骤ID，旧日志/报告不覆盖。最新统筹选择性快照 `C:/Users/boss0/Lampstage-Migration/continuity-post-rework-20261104T102444` 不是媒体/配置全备份，不能据此宣称全项目安全转移。
- [ ] 原R0路径保真1569项进步保留，但manifest包含已声明排除的 `budget/authorization.json` 和预算锁。只核路径、不要读取/打印其正文；原件留本机受限位置不上传、不删除，另建排除budget/凭据/env/私密授权/ledger/memory的普通恢复副本并验证。核用户已批准三媒体及必要图片的独立备份位置/字节/SHA/可恢复性；已有可靠副本直接引用，无副本则按原已批本机备份范围安全保全，不入Git、不扩大到未知私人目录。

### C1. 修明确容量失败的结算回归及重复诊断

- [ ] 读再验收 `review-evidence/retry/` 的 capacity-matrix-probe.mts/log 和 `store.ts:167/303`、`processor.ts:81`。先在独立PG复现@1 model_capacity、@2开关关闭 model_capacity：明确FAILED不重投，应该终态失败、释放名额、一次退款；当前却attention/unknown/0退款。按真实认证证明与合同最小修复，**不能把unknown、read_error或completed下载失败也改成可退款终态**。
- [ ] 将上述失败用例接收成正式独立回归，并覆盖默认单次/策略关闭、合法证明task/time绑定、幂等一次退款、@1与@2上限/开关。未分类overload目前走通用终态的通过用例保留；不凭字面臆造供应商错误合同。
- [ ] 运营页当前94/95行重复“第三方尝试”，合并为唯一中文解释区，保留双ID/观测/重试原因；用非空合成jobs/attempts检查只展示一次，不能仅用jobs=[]通过。

### C2. 封住submit时长旁路，补最终依赖闭包

- [ ] `video-production-director/adapters/lampstage/adapter.py:154` 的submit必须复核外部prepared的payload时长，不能仅信任prepared=True/request_hash。4、16、5.5、bool、字符串、None等非法值不得触发transport；5..15整数和等价JSON数值按现合同允许，不影响合法恢复/幂等。
- [ ] 原QA核心7文件与干净导出44项可复用为核心证据；该导出中adapter/pilot_gate/registry/fixture及两测试共6文件与最终HEAD不同，不能称最终代码全闭包已验。按最后实际文件manifest导出最终依赖后跑受影响专项，明确提交文件和本地专用项。
- [ ] 对source_bindings、source_audio_scope与被ignored专项按原所有者来源、安全和运行引用判断；属于当前运行必需的一方代码/测试按既有本地提交授权选择性收齐。不要把缺失依赖留在脏现场后宣称运行包可恢复，不复制私密授权/媒体来解决依赖。

### C3. 交能执行的独立宿主staging和最新完整指令

- [ ] 当前staging只有7补丁文件、candidateOnly=true，不是可安装包。定位当前已批准的真实宿主基线/manifest/版本，离线构建完整独立运行staging，或交有确切基线SHA、目标SHA、依赖闭包、加载命令与回滚的补丁方案；从staging本身进行无网络导入/工具发现/合成行为验证，不借PYTHONPATH读取脏工作区。不安装、不覆盖现用专家；来源/许可未核时只交私有审阅材料，不改成商用发行。
- [ ] 重写 `docs/opencode/2026-11-04/staging/workbuddy-instruction.txt` 和对应说明：实际source_review已complete、两段plan_review已有pass、validator exit0，不能再写pending/exit2/无审核或要求重新观看听音。音频保持unknown/本次非必需；不改冻结计划来配合旧指令，不伪造审核。用真实当前上下文SHA核两段审核。
- [ ] 保留两prompt原CRLF字节、六参考顺序、guide来源和SHA；每个真实平台ID未知写unknown，不把文件名/本地project/revision当远端回执。给实际包版本/加载文件SHA、validator/plan review检查命令、稳定请求标识和quote/prepare/submit各自继续与停止条件。预算总20/单段10，6+5各一次、前段技术/动作/末态合格才后段、无自动重试、delivery_policy缺省；不得把另一Pilot的“仅prepare”写成本服装生成授权，也不得把本地工单当外部调用回执。
- [ ] 实际检查现宿主可完整播放/真人审阅的入口及限制：已有证据引用即可，不能自动复用本例固定ID为通用能力。不具备完整播放时如实写不可用/待真人，不拿抽帧/metadata/ASR替代，也不要求用户重复已完成的输入观看。真实新输出的动作/末态审查仍必须完成。

### C4. 完成安全构建输入及真实隔离进程恢复

- [ ] 修正最终候选manifest：七文件中4项SHA已过期，retry@2已在ec4775f提交，报告不再称工作树未提交。先对照实际批准路由与 `infra/tencent/formal-input-policy.json` 的旧 `[id]/output/route.ts` 引用，修正本地候选清单的失效路径/来源，不能放开整仓库或捏造policy绕过正式检查。不改变生产部署配置或批准签名；若受控policy确需重新批准，交出准确候选差异并把该批准单列前置，其余本地准备继续。
- [ ] 实际形成不含env/秘密/私密数据的隔离构建输入；运行plan/guard和可独立的正式构建，记录源码manifest、真实命令/输出/构建摘要。环境真缺依赖须给准确错误及解除命令，完成其他准备；不把脏apps/web里三次guard失败称作白名单构建已准备好。
- [ ] 使用已有独立embedded PG及合成供应商启动自己拥有的worker测试子进程，走真实持久调度/claim/lease路径，退出后另启新PID，核30/120退避/nextAttemptAt、关开关、CAS/lease、unknown原ID不重投、completed收取失败不重新生成，以及正常恢复后账单/告警幂等。只终止自己创建的测试进程；不访问生产env/真实供应商，不手改lease后函数重入冒充进程重启。若确有不可独立解决的环境缺口，留真实尝试与最小复现，不能直接转交原网站对话后结束。

### C5. 真正完成逐项成果治理与接回记录

- [ ] 统筹验收前当前Git展开154路径，changes仅21条且与154项交集为0。必须按**当前每项**未提交/重要ignored文件记录来源、内容作用、初始/最终SHA、任务、提交/候选/安全本地/待决去向、恢复位置与必要测试；未知保留，不为Git干净删除。已明确来源、方向和验证通过的代码/文档按原授权选择性本地提交，不把全部历史报告一律推给统筹，也不无审查git add .。
- [ ] state/tasks已到R7与checks补写10条的进步保留；日期级时间/terminal/working-tree无法追溯的旧检查标unknown，不反推或编造原生日志。新检查从开始直接记录源码/文件manifest、精确时间、原生日志和exit码，外部零调用只作为本轮实际观察，不推断未知历史。
- [ ] 同步REWORK-REPORT、实际HEAD/仍未提交清单、唯一NEXT-ACTION与根STATUS/HANDOFF/角色表的当前段，原记录留历史；不能继续同时写“尚未发送返工”和“已全部完成”。不修改统筹再验收报告的原结论，可在执行报告逐项给解除证据。
- [ ] 只对本轮变化补formal、相关PG/视频、专家/Skill/包检查；未变化有效检查复用，旧lint单列。所有独立可做项结束后统一交付：实际提交、最终manifest、逐项处置、原生日志、可运行staging/完整指令、真正外部前置。整单和真实内容验收仍由统筹/用户判断。

### 本轮用户可直接发送

```text
本轮最终交付已经由统筹复核，仍有确定性缺口。请先读 docs/opencode/2026-11-04/ORCHESTRATOR-REWORK-ACCEPTANCE.md，再执行 tasks/2026-11-04-opencode-acceptance-rework.md 顶部“当前轮 C0–C5”。
从 codex/opencode-longrun-20261104 / 83c4baf 和实际未提交成果继续，只补清单缺口，不重做R0–R7，不重置或削弱测试。
优先修明确失败不退款、更新可运行宿主staging和过期指令；完成安全构建、真实隔离进程恢复及逐项治理。自主自检并修复，全部独立可做项结束后一次交付，不逐阶段问是否继续。
保持原生产、付费、凭据及用户手动发送边界；不要执行真实平台调用或覆盖我正在使用的专家。
```

---

## 上一轮 R0–R7 原始范围（历史与核对依据）

执行者：由用户手动发送后，OpenCode沿用原会话和实际next工作区；统筹负责最终验收。不得自动向其他对话派工。此卡补完[原总工单](2026-11-04-opencode-autonomous-execution.md)，不从头重做、不新增产品需求或生产/费用权限。

## 0. 当前现场与复核依据

- 工作区：`C:/Users/boss0/Desktop/05-项目文件夹/网站制作/lamp-saas-mvp-next`。
- 实际分支：`codex/opencode-longrun-20261104`；统筹核得HEAD `1aa8b2a4aba28aea06752dc35b828f7b8b6e581a`，实现提交 `089f597`。启动时重新核真实HEAD，保留后续成果，不重建/覆盖分支，不reset/clean。
- 先读AGENTS、角色表、STATUS、HANDOFF、[统筹验收](../docs/opencode/2026-11-04/ORCHESTRATOR-ACCEPTANCE.md)、原总工单及维护协议第6节。原执行FINAL-REPORT/state/log保留为历史，不覆盖其当时事实；以新增修正记录对账。
- 统筹原生日志/离线复现：`.codex-tmp/orchestrator-acceptance-20261104T075117/`。已实跑formal exit0、17/17网站PG、专家Ran133/132通过/1权限跳过、Skill76/76；同时真实入口探针和HEAD依赖探针已复现缺陷。不是全部测试失败，也不是全部通过即可验收。
- 返工运行记录：`.codex-tmp/opencode-rework-20261104/`，从R0到R7逐项保留源码指纹、命令/结果/日志、文件去向及唯一下一步。原`.codex-tmp/opencode-longrun-20261104/`原始证据不能删；修改状态前先保存旧版并追加取代关系。
- 本次仍由用户发送任务，不后台代发、启动或切换宿主；不新增真实付费/任意生产授权，已有服装20/10各一次与独立Pilot10/5仅prepare范围保持，不重问、不混用。缺真实客户工具只阻塞真实调用，不阻塞下述本地工作。

## R0. 修复保全与可恢复性，先保护当前成果

- [ ] 确认唯一写入者；先记录当前status、分支/HEAD、staged/unstaged/untracked、必要ignored文件。保留所有既有改动和原提交。
- [ ] 旧50MB ZIP为扁平归档：886成员/796唯一名，49种重名，不能原位覆盖解包恢复。保留旧ZIP，按允许范围重新创建**项目相对路径保真**归档，manifest逐文件列源路径/字节数/SHA，明确excluded内容和理由。不能只保存Get-FileHash格式化后的截断路径表。
- [ ] 必要ignored测试、源可见实测的非敏感计划/审核/素材证据与已批准本机备份的三媒体单独评估并保全。不得遍历复制真实env/认证、私密预算正文、旧账本/memory、受限Hypit或未知私人数据。媒体不进Git，秘密只列路径与配置状态。
- [ ] 实际解包到新临时目录，核路径安全/成员唯一/逐项来源SHA，不覆盖原文件；记录完整清单与验证结果。与统筹仓库外continuity备份互相补充，不能把其有限代码范围当作全部资产已覆盖。

## R1. 修齐连续5–15秒真实入口，保留历史读取

**已复现的入口：**

- 专家 `scripts/vrd-customer/original_call_contract.py:101` 的 `_integer(duration,5,8)` / `(5,6,8)`；`original_bindings.py:148,194`两处旧档位。`validate_plan`原创分支、原创计划初始化及CallCore.prepare_original实际经过它们，当前7和9–15仍被拒。
- 新 `validate_plan.py:311`范围应用于legacy @1，使合法4秒历史计划的expert_status提前返回空分段。原IDrecover可继续，不应为修兼容允许新4秒生成。
- Skill `pilot_gate.py:46`先float()，字符串`"5"`先被转合法；adapter.prepare/submit未做时长能力校验，非法值仍进合成transport。不要仅修registry或helper。

- [ ] 先添加**真实入口**失败测试，覆盖参考/原创初始化、计划校验、prepare前置、Skill计划门禁/adapter及仅用于读取的legacy状态；不只调用新helper。
- [ ] 两种模式5..15每个整数、等价JSON数值5.0可用；4/16/5.5/负数/NaN/Infinity/bool/字符串/None及错误结构按新请求合同拒绝，非法输入不能调用transport。不要无故改变非Lampstage provider或确定性本地操作语义。
- [ ] 合成4秒legacy @1状态查询仍返回原分段/原ID及恢复指引；新增4秒提交仍拒绝。对比基线/当前复现证据，明确读取兼容与提交许可的区别。
- [ ] 复用合适的共享合同/明确版本边界，查全相关schema/manifest/说明，不盲替换数字、改变输出±1秒门槛或放松QA/权限/预算。
- [ ] 最小实现后跑专项及受影响完整回归，保留实际失败→修复→通过证据，计数用Ran/通过/跳过分开。

## R2. 完成提交依赖闭包，保持既有质量保护

- [ ] 已提交 `test_engine_quality.py:67`期待fail/userAcceptance，而HEAD的qa.py仍是unknown/acceptance；工作区未提交QA实现依赖未跟踪evidence.py等。按原motion-evidence实施卡、原所有者交付和逐文件来源，核真正依赖闭包及既有76测试保护。
- [ ] 有依据选择性接收已验实现、测试、fixture及必要第一方源码；保留冻结项目证据。禁止为干净检出过测回退/删断言、造空helper或忽略真实测试。
- [ ] 专家source_bindings/source_audio_scope及对应ignored专项同样核运行包/提交需要，分别说明本地专用与可提交范围。`deliverables/.../test_review_contract.py`为何在089f597中、来自何处、被谁引用，也须解释；不得默默删已有提交。
- [ ] 在隔离、只含审查通过候选文件的干净导出中跑模块真实回归，证明不依赖当前脏现场/未跟踪文件/PYTHONPATH指向源目录。明确源码commit/文件manifest与实际测试。干净导出不是原工作区已清理。

## R3. 补网站候选发布准备，不修改生产

- [ ] 原5运行文件及原所有者5项PG保护已经核定，除真实缺陷外不重写。保存当前七文件最终SHA（PG测试变量重命名使SHA不同于旧owner manifest），记录确切候选commit/依赖闭包。
- [ ] 按既有发布runbook给安全的第一方构建输入白名单、隔离构建命令和实际产物/摘要；可做则实际构建。隔离输入禁止复制真实env/启动生产连接或付费worker，不能在脏目录随手Next build带入本机env。
- [ ] 缺Docker/编译依赖等须记录实际命令/原生错误/受影响范围，完成其余manifest与明确可执行步骤；不能仅“未授权生产”当作不做本地构建准备的理由。
- [ ] 回滚定位到真实冻结compose/release.json/收据/旧镜像digest及新状态兼容性，引用已存在发布记录，不操作服务器。

## R4. 完成专家宿主本地接续包与完整指令

- [ ] 定位真实客户运行包的显式manifest，在独立staging补齐R1/R2及source_audio_scope等实际运行依赖；review-only ZIP仍仅审查包。实际离线构建/安全扫描/合成验证，给包与文件SHA；不覆盖用户现用安装或客户配置。
- [ ] 交一份可由用户直接转给WorkBuddy的完整文件：准确项目/revision/媒体SHA、实际包版本/文件SHA、validator与当前plan_review检查命令、稳定本地请求标识及远端真实ID状态（未知写unknown，不假造）、两个guide接线状态、六参考顺序、完整prompt原字节校验、20/10/6＋5各一次、无自动重试、前段合格才后段、unknown原ID恢复和回执格式。
- [ ] 复用已冻结原prompt文件，不为易复制而破坏CRLF；若实际运行包必要修复需改变计划内容，保留旧版并真实重审上下文，不能静默修改审核记录。
- [ ] 已批三段视觉已完整观看、音频本次非必需unknown，不再求听音/观看/重复预算。真实工具/身份/权利前置缺失如实列待宿主；仅该外部步骤blocked，不中止本地工作，也不拼HTTP或抽密钥绕过。

## R5. 实施retry@2/持久告警的本地补齐任务

- [ ] 旧候选可读。按原T4保存目标、核base逐文件三方比较，选择性集成实现与专项，保留T1失败观测及原@1/默认单次/5–15/质量门。不同策略/新字段不盲cherry-pick整份旧补丁。
- [ ] 真实补隔离PG＋合成供应商用例：submission_unknown/read_error/未知不重投，原IDGET-only恢复；completed后collector/download失败保留供应商成功且不另生成/误退款；账号隔离/unknown permit、A,A,A,B,B,B,B,B上限、一次扣款/最终一次退款、幂等、策略冲突、持久告警与UI。
- [ ] 验30/120退避、持久nextAttemptAt、开关关闭不发送、CAS/lease；用隔离worker实际进程退出/重启证明恢复，不把手改lease+函数重入说成进程重启。
- [ ] 没有实际实现/测试失败及不可独立解除的环境证据，不得把“还缺上述证据”登记为外部blocked；那是要继续做的工作。小范围失败按原工单有据修复，保留日志；环境确实不可用时交最小复现/准确缺项，继续其他工作。
- [ ] 补候选manifest/实际测试/构建来源及部署限制；仍不部署@2，不用真实供应商跑8次，不扩大本次服装次数/预算，不改schema。

## R6. 补独立能力预检、逐项成果处置和统一断点

- [ ] T5真实内容规则沉淀继续等实际输出；独立可做的播放/真人审阅能力预检、已有Provider本地契约先实际核，实现已有则给路径/调用链/正负证据，不重复造框架。不把抽帧/metadata当完整播放、不把本例ID/切点泛化。
- [ ] 对当前每项重要未提交/ignored成果记录路径、来源、初始/最终SHA、所属任务、保留/候选/本地提交/归档/待决理由、恢复位置和相关测试。未知成果保留，不以一行“既有报告和测试”代替逐项治理，不为Git干净删除。
- [ ] 按原授权在本独立codex分支选择性本地提交已验证闭包；不git add .、不push/改master/改历史，不夹媒体/凭据/私密授权或未经验证内容。记录实际新commit和仍未提交项，不用HEAD代表全现场。
- [ ] state/tasks/changes/checks/NEXT-ACTION及根STATUS/HANDOFF保持事实一致；明确实际HEAD、变更范围/来源/源码指纹、日志/时间、任务/阻塞/唯一下一步。保留原执行记录；无法补证的旧时间/原生日志写unknown，不编造。该次及以后每小步按接回规约及时落盘，外部先intent。

## R7. 只对变化范围再验，全部可做项交付后结束

- [ ] 按原T8真实命令跑formal、受影响的相关视频/PG及专家/Skill回归。PG夹具同shell启用ADMIN_RELEASE_FIXTURE_SCHEMA/POOL=1，仅隔离数据；缺的重试专项须真正创建并跑，不造空脚本。
- [ ] 没变的已通过检查复用原证据；代码/依赖变了则补相应检查。新增回归必须修，lint旧基线单列，不为全绿改弱断言。
- [ ] 独立从需求→实际diff→干净候选→测试→包/报告回读，不自行宣告用户内容接受或生产上线。
- [ ] 交 `docs/opencode/2026-11-04/REWORK-REPORT.md`、逐项R0–R7状态及运行目录最新接续，引用实际commit/manifest/日志/失败与跳过、真实外部待办。整体验收留统筹；所有可独立任务做完才返回，不逐阶段问继续，不再把待补本地工作当阻塞提前结束。

## 用户可直接发送

```text
统筹验收发现这轮尚有遗漏。先读取 docs/opencode/2026-11-04/ORCHESTRATOR-ACCEPTANCE.md，再完整执行 tasks/2026-11-04-opencode-acceptance-rework.md。
从当前分支和实际成果继续，逐项完成R0–R7；不要重置、从头重做、只改报告或削弱测试。
本地未实施工作继续做，真实外部阻塞才记录；保存可恢复断点，全部可做项交付后统一汇报，不逐阶段问是否继续。
保持原生产、费用、凭据和用户手动派工边界。
```
