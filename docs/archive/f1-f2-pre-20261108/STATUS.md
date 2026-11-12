# Lampstage 当前状态

**近期核心任务已固定（2026-11-07）**：用户明确要求把大量时间用在 WorkBuddy 专家的功能测试和专家调试上面，停止在每次更换 Agent 或恢复对话后重复搭建 WorkBuddy 与 Lampstage 的连接、认证、billing 和 readiness 闸门。稳定运行基线见 [WorkBuddy 与 Lampstage 稳定运行基线](coordination/WORKBUDDY-LAMPSTAGE-STABILITY-20261107.md)。当前长期连接、平台 readiness 和临时报价已经固定，68 文件 adapter 修复候选已安装到原路径，等待宿主真实握手后进入专家测试。

本文件下面带有更早日期的条目属于历史证据。与本段、稳定运行基线和当前协调断点冲突时，以最新三者为准。

**新增任务路由门禁（2026-11-08）**：网站负责人负责 Lampstage API/worker/数据库/日志和资产归属，WorkBuddy 负责宿主连接与实际调用，WorkBuddy 专家代码负责人负责专家包 adapter，Skill 主研发负责 Skill。边界错误先由网站取证，再按根因所在层修复。规则见 [任务路由门禁](coordination/TASK-ROUTING-GATE.md)。

**2026-11-06 统筹已接回**：用户要求 Codex 接回本项目并恢复其它执行对话。协调断点已切换为 `codex_active`（revision 16，OpenCode 回接复核已记录），Hermes 历史接管和证据保留；网站、Skill、WorkBuddy 对话已分别收到恢复职责消息。OpenCode 本轮本地明确任务已完成，回接证据见 `.codex-tmp/coordination-return-20261106.json`。此次回接没有 provider 调用、生产变更或数据库变更；当前第一闸门仍是标准报价配置与 worker readiness，WorkBuddy prepare 保持阻塞。

**网站负责人已归回 Codex（2026-11-06 23:16）**：网站/API/worker/数据库/腾讯云及账号 billing 处理继续由 `Lampstage 网站｜发布与工作区治理` 对话负责。OpenCode 保持本地开发、测试、候选整理和 closeout 范围。当前网站线仍需处理标准报价配置和 worker readiness，涉及生产写入时另按用户授权和发布 runbook执行。

**自动网站诊断已完成（2026-11-06 23:59）**：新鲜 `VideoWorker` 心跳中的 `image_ready`、`video_ready`、`sixref_ready` 全部为 `false`，与认证 readiness 的 `single_call_worker_unavailable` 一致。生产环境仍缺少 `VIDEO_SINGLE_CALL_QUOTE_CREDITS` 和 `VIDEO_ORIGINAL_QUOTE_CREDITS`，标准报价未配置。网站负责人已形成最小修复方案，当前等待生产授权。证据见 `.codex-tmp/worker-readiness-diagnostic-20261106.md`。



**账户级 billing 回执已补齐（2026-11-06 21:53）**：网站负责人通过认证账号级只读入口确认 `billing.mode=internal_test`；公开 capabilities 仍为 `standard_price_requires_configuration=true`，标准 `platform_credits` 报价尚未配置或无法确认。两个视频模式 readiness 均返回 `single_call_worker_unavailable`。这解释了当前 WorkBuddy prepare 仍不能继续，但不等于已获得修改计费或恢复 worker 的授权。证据：`.codex-tmp/billing-readonly-20261106-final.json`。

**并行推进结果（2026-11-06 22:24）**：网站负责人只读核对了当前生产容器。`20261102-duration-diagnostics-01` 的 web/worker 正常运行、重启次数为 0，但容器环境中缺少 `VIDEO_SINGLE_CALL_QUOTE_CREDITS` 和 `VIDEO_ORIGINAL_QUOTE_CREDITS`，所以标准报价未配置。当前认证 readiness 仍返回两个模式 `single_call_worker_unavailable`。历史 `release.json` 中的 worker ready 字段不能覆盖这次新鲜认证结果。Skill 对话补齐了 reference 复刻必须保留镜头顺序、剪辑/转场、动作顺序、时长和节奏的文字约束，并更新 manifest SHA，离线验证结果已写入 Skill HANDOFF。




更新时间：2026-11-06（Asia/Shanghai，更新本地 closeout 独立复核）。唯一当前业务状态，当前统筹维护；目录报告/发布收据是详细证据。

**Hermes已实际接单（2026-11-05 11:31，协调断点revision 12）**：实际接单记录见[HERMES-ACCEPTANCE](coordination/HERMES-ACCEPTANCE.md)，稳定session ID记录为unknown；[发送指令](coordination/HERMES-START.txt)与[协调断点](coordination/current.json)保留。OpenCode业务唯一写入、WorkBuddy宿主执行及用户手动转交任务规则不变。当前HEAD为`92b0874`，最新核得非ignored改动/未跟踪路径169个（12个tracked修改、157个未跟踪、暂存0；新增1个职责接管清单文件）；Hermes未改业务代码、未调用平台、未生产/数据库操作。OpenCode本地 closeout 已独立复核：processor 12/12、C0 1600→1599并排除1项、C5 183项无 unresolved、D4 candidate-only 通过。连接预算于2026-11-06 14:32复跑 PASS；d2test已关闭、常驻customer-video已打开、lampstage-drama按用户要求保留。

**本次交接保全**：仓库外`C:/Users/boss0/Lampstage-Migration/hermes-coordinator-20261105T110151`保留治理前后副本、状态/分支/worktree/stash引用元数据及指纹/校验，不含新秘密或媒体；这是选择性交接副本，不代替原迁移资产备份。Hermes本次未修改业务源码、生产、数据库，未执行真实平台调用、commit或push；期间OpenCode文档提交已保留。12:51的部分回执已被13:05最终D2回执取代，当前按确定性prepare拒绝和用户定价方向继续对账。B独立继续，恢复不从头重做。

**最新 WorkBuddy D2 回执（2026-11-05 13:05）**：`docs/opencode/2026-11-04/D2-EXECUTION-RESULT.md` 已追加真实宿主最终记录。guide 只上传 1 次，平台返回 SHA 与冻结值一致；四处本地痕迹确认无 submit，prepare 按原参数执行 2 次，均在报价前返回 `invalid_request`，无 quote、无 request_sha、无生成，预算未消耗，seg-2 未触碰。最可能原因是 `internal_test` 且标准报价未配置，但服务端没有返回具名错误码，这仍是有证据的推断，不写成已确认服务端原因。用户决定当前不修改 Lampstage Token 体系、不让报价阻塞本地功能推进；先记录第三方消耗，后续用真实功能消耗反推定价。16:42连接预算复跑 PASS；d2test 已关闭、常驻 customer-video 已打开，lampstage-drama 按用户要求保留。

**formal staging 门（2026-11-06 10:46复核）**：D4已在隔离目录按批准 policy SHA `7babe363…` 重建候选。输出 policy 与批准 policy 字节一致，372个批准输入、375个候选输出，禁止的 `apps/web/app/api/v1/video-calls/[id]/output/route.ts` 未复制；`stage-formal-build`、`check-formal-stage`、`npm run typecheck:formal` 均exit 0。当前工作树 policy SHA `ce949455…` 仍未修改。结论：**formal 候选对账已通过，但只到candidate-only，不等于发布或生产就绪**；后续发布仍需网站负责人/runbook单独审查，不能直接部署。

**剩余执行职责接管清单（2026-11-06 15:02）**：OpenCode只接管指定本地开发/测试/候选整理，未接管网站生产运维或WorkBuddy原生工具。网站负责人仍负责网站/API/worker/数据库/腾讯云及本轮billing只读核查；WorkBuddy专家对话仍负责原生customer MCP和宿主执行。billing顺序固定为：①网站负责人只读核对账号计费模式/标准价格，未配置就报告、不修改；②前置通过后，WorkBuddy只做一次原冻结请求prepare，不submit、不生成、不重新上传。详细范围、缺口、接管成功证据和可复制手动指令见[剩余执行职责接管清单](coordination/REMAINING-EXECUTION-OWNERSHIP-20261106.md)。

**Billing只读核查结果（2026-11-06 21:51）**：已取得认证账户级只读回执，确认`billing.mode=internal_test`；标准`platform_credits`报价仍未配置或无法确认，两个视频模式 readiness 均为`single_call_worker_unavailable`。结论：**WorkBuddy prepare继续阻塞**，不得把公开 capabilities 或 `internal_test` 写成标准报价已配置。证据见`.codex-tmp/billing-readonly-20261106-final.json`；15:52的`BLOCKED_READ_ONLY_CAPABILITY`回执保留为历史记录。

## 当前阶段和优先级

**按用户“备份好后继续工作”的新指令，已在当前电脑恢复独立工作区的无付费验证与整理。** 迁移分支 `migration/safe-handoff-20261102` 已推送至 `6b4c2f4eaaa76449a13da6c749cd6f07bfc66b6c`；本机接收基线为 `codex/next-phase-20261103`，当前实际开发分支 `codex/opencode-longrun-20261104`。原工作区及外部备份保留；跨设备资产/凭据转移和新电脑实机恢复验收仍未完成。恢复步骤见 [RECOVERY](RECOVERY.md)。当前推进自有 Skill / WorkBuddy 实际可用性及单镜头准备，**尚未达到全产品商业交付验收**。产品目标见 [PROJECT_CARD](../PROJECT_CARD.md)，下一步见 [HANDOFF](../HANDOFF.md)。

**最新验收：A本地实测交接通过，工程整单未完成。** 验收时HEAD `2882dd73b6304493f3e3013515baa81ce160b2d1`；当前文档HEAD为`37e7152`。原反向旁路已rejected/transport=0、适配器9/9；manifest标准JSON与67成员大小/SHA通过。统筹从同一ZIP独立解包运行validator exit0、两段plan_review=pass，并完成16项无凭据参数演练。D4 formal候选已另外核验通过，但不改变“未部署、未完成真实宿主/成片验收”的结论。详见[最新D验收](opencode/2026-11-04/ORCHESTRATOR-D-ACCEPTANCE.md)与[D4报告](opencode/2026-11-05/D4-FORMAL-RECONCILIATION-20261105.md)。

**PRD复核后的优先级纠正**：当前先交可运行的服装实测入口，先6秒真实生成/动作逐项核验，通过才5秒，随后按结果沉淀能力。产品PRD未变，先前执行把工程收尾放得过重；通用适配器不在本次客户调用链、未发布retry@2也不用于本次单次请求，二者不再阻断A材料验收。A只核本次客户包/输入/guide接线、真实工具参数与权限/预算/未知恢复/输出审核；B原缺陷、构建刷新与全工作区处置继续独立完成，未完成事实保留。原工单[顶部A/B次序](../tasks/2026-11-04-opencode-acceptance-rework.md)是最新执行入口，不新增工单轮次。

**输入审批与接回**：policy精确SHA 7babe363…已获离线输入范围批准，D4已按该SHA刷新隔离candidate；当前工作树policy仍为ce949455…且未修改，D4 manifest为`c1477935…`。该批准不覆盖生产。仓库外最新选择性保全 `C:/Users/boss0/Lampstage-Migration/continuity-a-20261104T215856`，保留治理变更前副本/本次证据/已审查私有ZIP与manifest；新增提交增量bundle verify通过，需要58f0ad4基线，不是全资产备份。当前证据在`.codex-tmp/orchestrator-a-acceptance-20261104T215856/`，旧D证据保留。

**B工程收尾（本地范围）已通过，发布仍未完成**：新 PID processor 回归 exit 0，12/12，通过持久 `nextAttemptAt` 继续调度；本轮没有修改 processor/direct 生产源码。C0 复核为1600 source、1599 ordinary copy、1项排除，原受限副本保留；C5按实际183条逐项对账，selected_closure 9、local_candidate_preserved 71、local_evidence_preserved 91、sensitive_path_only 10、restricted_local_only 2、unresolved 0。D4 candidate-only复核通过。当前工作区仍有12个tracked修改、157个未跟踪路径（含本次治理接管清单），这不是“工作区干净”；没有新生产、真实宿主加载、真实平台调用或新视频生成验收。

**唯一下一步**：由网站负责人继续处理标准报价配置与 worker readiness，并提供新鲜脱敏回执；在标准报价和 worker readiness 均确认前不要向 WorkBuddy 发送 prepare。OpenCode不再重做已完成 closeout；仍不 submit、不生成、不重新上传、不修改 Lampstage Token 或生产配置。

## 近期事项沿革（当前验收结论见顶部）

**OpenCode 两轮交接试跑已核验**：本机1.19.3 / openai/gpt-6.1-sol high，首轮24.5分钟、162事件、进程exit0并交 REPORT/checkpoint；如实发现副本缺文件，统筹补4个原字节依赖并保留首轮日志。用户已人工完成接续，统筹读核 RESUME-VERIFICATION 及原生结果：专家131运行（130通过、1因Windows符号链接权限跳过）、Skill76/76、validator exit0/errors=[]/generation_authorized=false、186源文件/7交付文件/16 ZIP成员一致。这只证明两轮对应快照可执行，不承诺长期稳定或真实成片通过。试跑副本只读权限不适合本轮开发，须切换真实 next 项目。历史试跑与最新接管范围分别见[试跑卡](../tasks/2026-11-03-opencode-pilot-acceptance.md)及[OpenCode入口](OPENCODE-HANDOFF.md)。

**执行对话接替**：用户要求新建专家与 Skill 对话，已分别创建 `01a1a1c5-2de9-7df1-b98a-e522a262132c` 与 `01a1a1cc-7f96-75f2-a486-0498b38b5300`。专家与 Skill 均已主动明确接单；Skill 接单文件已由统筹读核，专家最终交付及新Skill最终独立复核均已收到；统筹核7文件及16成员归档一致，本地输入接续和两段计划审核限定范围可验收。职责边界及历史ID见角色表。专家当前无客户 prepare 工具，先完成本地证据/最小实现/验证，不以旧链替代。尚未有新实测输出；声音非目标、三段视觉观看完成的最新用户裁定优先于下方历史宿主阻塞描述。


**本次动作实测的最新目标更正**：用户明确声音不重要、重点是动作完整复刻；声音未确认不再作为本次继续条件，保留未知/本次非必需。用户随后真实确认三段画面均已完整看完，消息 `01a1a0ed-0e13-78d2-a8c9-d82310202548` 已交专家绑定媒体证据；这只证明视觉输入观看完成，不等于动作验收通过。新专家已落实开发区本次音频非目标与视觉证据路径，新Skill独立执行16专项、14项真实绑定正负检查及validator exit0；统筹读核原生输出，generation_authorized=false。尚非宿主安装或生成验收。预算20/10、6＋5秒各一次不变，尚未生成新视频。详见[实施卡当前范围](../tasks/2026-11-03-source-visible-realtest.md)。

11-03 分工纠偏：统筹此前未同步恢复原三个执行对话，越界在新工作区实施候选；已停止跨区写入，补齐角色启动核对和旧入口跳转。已真实向原网站、Skill、专家对话派发最新工单，三个原所有者均已交回阶段报告，分别登记交付及待验收边界。实际派工与回应见[角色表](THREAD-COORDINATION.md)，不把临时子代理当作原负责对话。

用户随后明确授权三个执行对话主动回报用户直派任务；接单、关键变化和交付无需用户再次转述。三个执行对话均已核验用户原话，实际主动回传至统筹，消息链路 3/3 送达；原所有者阶段报告已登记，业务完成与否按各自证据判定。授权与回传证据见[主动回报规则](THREAD-COORDINATION.md)。

另已收到专家对用户直派的 WorkBuddy 12:02 单镜头报告的主动回报，已登记[最新复核](../workbuddy-expert/reports/2026-11-03-host-zero-generation-receipt-review.md)。这验证了用户直派任务的实际回传，不只是规则确认；统筹未发送确认回信或重复询问专家已提出的授权问题。

| 事项 | 状态与已确认范围 | 仍缺什么 / 证据 |
|---|---|---|
| 账号池新增/停用/软删除、管理员双ID | DONE：生产 v2 已发布，保护在途/unknown，历史ID可追溯；11-03用户确认平台/第三方 ID 均能搜索，随后明确确认亲自实际验收删除通过 | 删除操作验收来源为用户反馈，详见 [平台验收记录](../tasks/2026-11-03-platform-acceptance-audit.md)；发布证据见 [11-01发布记录](deployment/2026-11-01-admin-operations-release.md) |
| 输出容差与竖屏 | DONE：`20261102-output-acceptance-01`，源码24ff8da；目标±1秒含边界，有效竖屏，保留完整解码 | 参考补边720×1280，原创保留合格原尺寸；不是内容审核通过 |
| 三条旧六秒结果恢复 | DONE（技术恢复）：平台completed/rev58、92、61；原片/派生片回读、6/6文件技术验收和3/3来源链核对通过；未新生成/重投或改账本 | 用户内容审核不通过：商品/竖屏/约6秒/声音通过，无明显伪影；人物不确定，动作顺序及完整穿衣动作不通过，当前无可交付候选。用户明确候选2相对较好但仍拒收；见[用户审片与动作复盘](../tasks/2026-11-03-restored-video-human-review.md)。不把completed当内容合格，供应商实际费用UNKNOWN |
| 旧候选动作复盘与Skill验收防误通过 | DONE（限定离线范围）：原Skill所有者修QA证据/两晋升入口并选择性集成共享开发区，统筹实际复跑76/76、核11文件SHA和8项原保护均通过。失败/拒收/未知、缺绑定、重复JSON键、越片长事件均阻断。专家E01–E10输入方案已交并核源/guide边界；原计划对象/扣合/无剪辑要求与画面有差异 | [实施与验收卡](../tasks/2026-11-03-motion-evidence-guard.md)记录全过程。当前未提交、未安装宿主、未部署/生成；旧片动作仍未通过，不能认定旧三次受QA漏洞影响。用户已明确按源可见动作、顺序和剪辑复刻；新输入准备另列下一行 |
| 源可见动作复刻输入与验收映射 | DONE（限定本地文本准备）：原专家冻结6＋5秒两段计划/prompt、E01–E10/7切镜/跨段判据，14payload＋manifest；原Skill最终交叉核无实质冲突，统筹独立核SHA/JSON/时窗/21来源通过 | [准备与核验卡](../tasks/2026-11-03-source-visible-replica.md)、[专家交付](../workbuddy-expert/reports/2026-11-03-source-visible-replica-preparation.md)、[Skill审查](../video-production-director/docs/2026-11-03-source-visible-replica-acceptance.md)。当时validator exit2/38与预算未定为历史阻塞，已被后续正式项目、用户20/10授权、视觉反馈及exit0验证取代；无新输出/真实尾帧，六层仍UNKNOWN，不代表动作已修好 |
| 修订方案一次实测→通用专家能力 | IN_PROGRESS（本地输入路径及最终交付已核，真实实测待执行）：新专家落实本次音频非目标及真人完整视觉证据；新Skill独立16专项、14项真实绑定检查均通过，validator原生exit0、errors=[]、generation_authorized=false；统筹已读核原生证据。source_review更新使两段上下文变为b50b436b…。两段plan_review最终证据及当前上下文已由新Skill核验有效；统筹核7文件/归档一致 | [新Skill独立审查](../video-production-director/docs/2026-11-03-audio-visual-contract-review.md)。总20/单段10、6＋5秒各一次、前段合格才后段、无自动重试。音频unknown不阻断本次动作阶段；不代表最终accepted。新专家当前缺客户prepare工具，宿主新路径/guide接线/正式prepare仍待；无新quote/request_sha或生成结果。18:01未播放/听音及validator exit2为已被后续真人反馈和本地实现替代的历史阻塞，不能要求用户重复观看/听音。通用沉淀仍待实际输出；本轮接续按总工单T3/T5，原[实施卡](../tasks/2026-11-03-source-visible-realtest.md)具体授权保持 |
| 连续整数5–15秒 | DONE：142f728已生产，16:22线上capabilities已列出两模式5..15 | 镜像/双模式worker/冻结哈希已核；历史4秒仅读取/恢复兼容 |
| 视频运营诊断页改版 | DONE：随142f728上线，负责人真实Chrome搜索/复制/375px验收通过，统筹复核生产截图 | 页面展示已验不代表内容合格；本轮失败解释候选另行待上线 |
| 供应商失败信息贯通 | IN_PROGRESS：11-03生产只读确认截图任务 failed/rev39、两成功任务 completed/rev69及61，平台终态与展示一致；统筹原候选45项相关回归通过；原网站所有者已交独立复核：报告50项核心/数据库测试＋8项补充回归、formal类型检查、七文件lint通过 | [网站交付](../tasks/2026-11-03-website-owner-receipt.md)已收，统筹最终业务验收与生产发布仍待；新失败观测时间/安全原因码及管理员中文解释尚未部署，历史缺失原因不回填。详见 [信息贯通工单](../tasks/2026-11-03-provider-status-connectivity.md) |
| 自有 Skill / WorkBuddy 宿主 | 离线46测试及compileall通过；专家专项6/6、完整验证109通过/1跳过；本地输入/恢复资料已核。guide单次上传成功，ID `cmw08u2v800s7o015twlc4wcz`，返回SHA与本地一致。原WorkBuddy 13:48回执确认客户认证通过、14工具可见（含prepare）；生产只读核3资产存在/guide摘要匹配/同owner，相关7文件哈希一致 | NOT_PREPARED：原宿主本轮尚未prepare；客户连接对具体资产的归属/实际对象SHA待一次正式prepare校验。统筹已纠正自设循环前置，已交专家更新宿主指令；不要求用户猜账户。素材权利UNKNOWN、独立Pilot仍未通过，不进入生成。upload累计1且不可再传，prepare/submit/生成仍0，准确报价/request_sha256未取得。见[13:48复核/裁定](../tasks/2026-11-03-workbuddy-pilot-preparation.md)、[生产核查](../tasks/2026-11-03-guide-ownership-readonly.md) |
| 项目方向守则/历史工作区 | DONE：PROJECT_GUARDRAILS已建立；11-01按批提交/归档有记录 | 当前新增文件按所有者归属保存；不宣称所有候选与全部源码都已合入master |
| 长期上下文治理 | IN_PROGRESS：原文保全、统一STATUS/根HANDOFF/角色表、有效决定与维护协议 | 治理文档随迁移保存；15份历史原文哈希已核，后续以迁移卡记录实际复验 |

## 当前生产与回滚

生产 `20261102-duration-diagnostics-01`，源码 `142f7280aaf0ff7984d27c70727e327cdcf9a061`，镜像 `sha256:48b9f4c6105d44726890571a0355a827f2bcdb5e202413036b97b4f917239911`。北京时间16:18切换、16:22只读核验；web/worker同镜像、RestartCount=0，参考/原创两个模式心跳ready；两容器各49项规则/17个runtime哈希通过。健康200/ready，两模式公开capabilities均5..15，未登录运营API403。

[发布记录](deployment/2026-11-02-duration-diagnostics-release.md)与[冻结收据](deployment/2026-11-02-duration-diagnostics-release.json)已保全。切换中旧compose指针错误导致旧实例短暂共存，负责人已显式停旧并复验，队列无在途、账本/任务/名额不变。

回滚 `20261102-output-acceptance-01`，镜像 `sha256:b49c1883b6098de12cbce8a60d2162e379dadd0d32f5f09d9c9367a08e025dd1`；无新迁移，回滚会收窄新请求范围，保留±1规则。具体操作按[发布记录](deployment/2026-11-02-output-acceptance-release.md)及[runbook](deployment/release-runbook.md)，回退前先核新任务兼容性。

## 未上线或未整体验收的已沟通事项

- 8次重试、容量反馈、紧急通知：BLOCKED（候选证据不足）：已保存3次＋换账号5次的新策略@2和管理后台持久告警候选，24个文件最终集成测试未完成。当前@1仍最多3次、30/120秒退避；[11-03候选审查](../tasks/2026-11-03-retry-v2-review.md)不批准上线。
- 诊断增强旧候选acba6f8：未独立部署，新UI不依赖其全部字段；原始供应商成功响应/历史下载证据/供应商实账仍缺，不能补造历史原始记录。
- 本轮失败观测候选：严格关联原 taskId 的失败时间/安全原因码、后台失败解释及未结案指标文案，本地45项相关回归通过，未上线；不改变质量门、重试、费用或权限。当前旧失败状态已落库但细因未知，与“供应商状态没传回”不同。
- Skill正式Provider闭环、真实Pilot/各类内容验收、同片复用实际提速、自主创作传播/转化、正式价格/返修与商业来源分别待证；宿主报告通过不代表这些完成。
- 专家/Skill的历史离散时长入口已在R轮补为连续5–15秒并保留历史读取，不能继续按旧表登记未实施；本轮D1仍有实际payload操作错位可绕过校验，见顶部最新实测。离线入口修复不等于现用宿主已加载或真实内容通过。

## 历史生产与恢复验证及限制

- 集成专项36/36、capabilities补测3/3、formal类型检查通过；网站负责人报告独立时长8/8。全量lint仍有3个既有错误，旧视频回归未全绿，`video:test`脚本缺失；不声称全量通过。最终版本结果以发布卡实际日志为准。
- 专家报告 `workbuddy-expert/reports/2026-11-02-recovery-expert-local-acceptance.md`（主工作区），6/6本地文件实测通过，未联网核生产、未审画面语义；统筹另核生产恢复与发布收据。
- 三条原片6.583333秒、832×1440，完整解码，平台派生720×1280；原拒收和恢复审计保留，平台账本no_charge与released permit未改。原片SHA与派生SHA不同是正常补边来源链。
- 恢复收据主工作区 `.codex-tmp/recovery-duration-ui-20261102/apply-existing.json`、`post-recovery-readonly.json`、`source-downloads.json`、`restored-downloads.json`；受控文件交专家，不调用会写预算的vrd_recover/download。
- 11-01旧工作区治理提交/归档证据见 [治理验收卡](../tasks/2026-11-01-admin-release-governance-acceptance.md)；迁移开始master=3a4fa77；实际有2项tracked文档修改及9项未跟踪文件，其他worktree分别另存审计与快照。当前候选在独立分支，不能把主分支HEAD当生产源码。

## 阻塞与下一步

本批5–15/UI/三旧片恢复的部署和技术验收已完成。三旧片用户已审：动作顺序/完整穿衣复刻不通过，人物不确定，没有接受的交付候选；候选2相对较好仍拒收。旧kids-clothing/seg-1的[人审复盘](../tasks/2026-11-03-restored-video-human-review.md)、[离线门禁修复/集成与动作方案](../tasks/2026-11-03-motion-evidence-guard.md)已复核。用户目标为“完整复刻参考片能看到的动作、顺序和剪辑”，不补齐源片省略过程。[新输入准备卡](../tasks/2026-11-03-source-visible-replica.md)的两段提示词/计划、10事件/7切镜及验收映射已冻结交叉核；后续正式项目、本次视觉审核绑定、两条计划审核及20/10预算均已落实，不再作为待审批阻塞。当前按总工单T3核真实宿主新包、guide接线和prepare；所有前置真实满足才在原授权内继续，不能把文档通过当平台请求或内容通过，不自动接受旧片。无新输出和真实尾帧，软件离线测试不代表动作已修好。Provider/宿主及独立tz-huaping准备按各自前置推进，两个项目不混用输入/候选/预算。

独立tz-huaping Pilot的既有待办（不得作为服装实测步骤）：guide已成功上传一次 → 原WorkBuddy按[最小修正版指令](../.codex-tmp/workbuddy-pilot-preparation-20261103/g1g2-review/host-prepare-corrected.txt)仅prepare一次，对该冻结请求完成认证资产归属/实际SHA/能力/预计用量校验 → 取得准确报价和request_sha256后停止。13:48原宿主确认14个客户工具可见，不能将Codex缺prepare工具当作宿主故障。统筹已纠正归属与prepare的循环，用户原“同意”授权已覆盖这一次prepare，不重复求同一许可。新载荷保守遵守BRIEF每段上限5（项目总10），不沿用13:48单段写10的范围混用。素材权利仍UNKNOWN、独立Pilot未通过，不进入生成/公开使用。累计upload=1，prepare/submit/生成/重试仍0；未发起预留、账本差额未独立审计、供应商实际费用UNKNOWN。API计次/最近使用时间、临时读取解码及本地prepared属于预检正常行为，不宣称纯只读。当前tz-huaping-replica-v1/seg-01/6秒；新请求不混用kids-clothing旧任务，不把10-26历史worker错误当本轮回执。报告和实际交付见[工单](../tasks/2026-11-03-workbuddy-pilot-preparation.md)。本地快照不是accepted父修订或完整运行项目。跨设备恢复仍独立待办。

后台 ID 搜索和本轮历史任务状态已由用户截图及生产只读数据库交叉核对，详见[平台验收复核](../tasks/2026-11-03-platform-acceptance-audit.md)。下一步完成失败观测候选验收与发布准备；不重新生成旧失败视频来证明信息链路。

迁移代码基线为 b24713e（生产runtime为142f728），与旧master不同。远程master为8363348，与代码基线有39/1提交分叉；不自动合并或覆盖那1个远程成果。历史分支在本地bundle中，不把“未集成”当“丢失”。

恢复演练发现受控package-lock与已声明sharp/undici版本不一致，首次npm ci失败；迁移副本恢复了既有正式构建中的一致锁文件（SHA256 3a10671c…），不改package.json或运行代码。最终npm ci（487包）、Prisma生成、formal类型检查、9项视频专项、46项Skill测试与compileall通过。新版恢复工具已重建主/候选工作区并核对Git状态一致、本地快照4446文件大小/SHA通过，数据库未启动；详见[迁移卡](../tasks/2026-11-02-safe-migration.md)。跨设备资产/秘密转移和新电脑实机验收仍待完成。
