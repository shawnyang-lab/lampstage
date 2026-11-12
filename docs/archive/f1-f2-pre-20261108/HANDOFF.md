# Lampstage 新窗口交接

**先读稳定运行基线（2026-11-07）**：用户要求把时间投入 WorkBuddy 专家的功能测试和调试，不再因更换 Agent 重复建立 WorkBuddy 与 Lampstage 连接。交接先读 [WorkBuddy 与 Lampstage 稳定运行基线](docs/coordination/WORKBUDDY-LAMPSTAGE-STABILITY-20261107.md) 和 [当前协调断点](docs/coordination/current.json)。默认复用长期 `lampstage-customer-video`，不按候选包或对话创建连接。

**最新状态覆盖（2026-11-08）**：68 文件 adapter 修复候选已安装到长期连接的原路径，磁盘和离线加载核验通过，用户已手动重启连接，等待真实宿主握手。旧段落中的 67/59 文件、internal_test、billing 阻塞和“候选包未安装”均为历史快照，以 current.json revision 41 和稳定基线为准。

本文件后续带有更早日期的交接快照。与稳定运行基线和当前协调断点冲突时，以最新两份文件为准。

**2026-11-05 连接预算（先读）**：lampstage 连接已到需要收紧的点——12 个分支、19 份包内 `.mcp.json`、31 条服务声明只对应 4 个真实服务。已定规则与可执行校验见[连接预算政策](docs/opencode/2026-11-05/CONNECTION-BUDGET-POLICY.md)与[统筹接回动作](docs/opencode/2026-11-05/NEXT-ACTION-ORCHESTRATOR.md)。要点：包内 `.mcp.json` 不得作为候选验证前置要求用户新增/信任连接；临时条目必须带删除时点；交接前后跑 `python scripts/check_connection_budget.py`。已停用 `lampstage-trial` 并清掉一个重复 local-upload 残留进程；2026-11-06 14:32 最新复跑 C1/C2/C3 全部 PASS。lampstage-drama 按用户要求保留；d2test 已关闭，常驻 customer-video 已打开。

**最新 WorkBuddy D2 回执**：`docs/opencode/2026-11-04/D2-EXECUTION-RESULT.md` 已追加最终记录。guide 只上传 1 次且 SHA 与冻结值一致；本地四处痕迹确认无 submit，prepare 按原参数执行 2 次，均在报价前返回 `invalid_request`，无 quote、无 request_sha、无生成，预算未消耗，seg-2 未触碰。最可能是 `internal_test` 的标准报价配置缺失，但没有服务端具名错误码，仍按推断记录。不得再重跑本次 prepare；16:42连接预算复跑已 PASS。d2test 已关闭，常驻 customer-video 已打开，drama 保留。

**formal staging 当前裁定**：OpenCode D4已在隔离目录按批准 policy（SHA `7babe363…`）重建候选；372个批准输入、375个候选输出，禁止的 `apps/web/app/api/v1/video-calls/[id]/output/route.ts` 未复制，stage/check/typecheck均exit 0，工作树 policy（SHA `ce949455…`）未修改。当前裁定为**candidate-only已核验，不等于发布**；不能直接部署，仍需网站负责人/runbook单独放行。

**剩余执行职责接管清单**：OpenCode的接管仅覆盖指定本地开发/测试/候选整理；网站生产运维、账号billing只读核查仍由网站负责人负责；WorkBuddy原生customer MCP、宿主和真实prepare仍由WorkBuddy专家对话负责。billing必须串行：网站负责人先只读核对计费模式/标准价格，未配置只报告；前置通过后WorkBuddy只做一次原冻结prepare，不submit、不生成、不重新上传。原负责人在新执行者完成接单、能力确认和第一次可核验动作前继续保留责任。完整清单和手动指令见[REMAINING-EXECUTION-OWNERSHIP-20261106](docs/coordination/REMAINING-EXECUTION-OWNERSHIP-20261106.md)。

**最新 billing 结果**：网站负责人已返回`BLOCKED_READ_ONLY_CAPABILITY`。公开capabilities不能证明账户级`billing.mode`或标准价格配置，认证账户计费入口不可用；因此WorkBuddy prepare仍阻塞。不要把公开`standard_price_requires_configuration=true`、`internal_test_quoted_credits=0`或余额当作账户级最终结论。回执见[Billing只读核查](docs/coordination/BILLING-READONLY-CHECK-20261106.md)。

**2026-11-05 当前入口：Hermes已实际接单统筹，Codex随时可接回。** 用户已要求迁移本统筹工作；[完整交接](docs/HERMES-HANDOFF.md)、[实际接单记录](docs/coordination/HERMES-ACCEPTANCE.md)、[可直接发送的接手指令](docs/coordination/HERMES-START.txt)、[当前协调断点](docs/coordination/current.json)已保留。Hermes不自动派发或启动任务，Codex转待接回；OpenCode业务实现职责、WorkBuddy宿主职责与用户手动发送任务规则不变。11:07的OpenCode本地报告与13:05的WorkBuddy最终D2回执已分开记录；当前不再重跑prepare，不修改Token体系，继续本地功能推进。B独立继续，恢复不从头重做。

更新：2026-11-04。**A本地准备已通过，下一步由用户转WorkBuddy进行已批服装实测；工程B独立继续。** 当前HEAD2882dd7，原反向旁路、67文件manifest及独立运行目录已核，统筹补齐并演练现有[D2完整接续指令](docs/opencode/2026-11-04/D2-WORKBUDDY-HANDOFF.md)。宿主真实加载/认证、prepare/生成/动作审核仍待，不称实测已完成。产品主PRD不改；具体证据与未完成项见[D验收](docs/opencode/2026-11-04/ORCHESTRATOR-D-ACCEPTANCE.md)。新设备按RECOVERY另行实机验收。

**先恢复角色**：本对话 `01a18812-e080-7762-af86-076dbd40a3ff` 是统筹与验收；本轮用户已明确指定 OpenCode 作为总工单列明本地实现/测试/集成/整理范围的唯一执行者，原网站、Skill、专家对话转为该范围只读交接。三原对话已实际通知避免双写，不代表已逐一确认。统筹继续只读复核、治理与验收，不代写业务；准确范围与角色见[当前角色表](docs/THREAD-COORDINATION.md)。

**只由用户发送任务**：用户最新要求“这次任务也是我来发 以后都是我来发 你整理好了 给我就行”。统筹交完整文件和可复制指令，不自动代发/续发或后台启动。本次用户已实际在 OpenCode 发起总工单；当前分支为 `codex/opencode-longrun-20261104`，断点与报告在 `.codex-tmp/opencode-longrun-20261104/` 和 `docs/opencode/2026-11-04/`。

**随时接回是长期默认**：按[接回规约](docs/maintenance/CONTEXT_MAINTENANCE.md#6-执行中断与随时接回长期规则)核唯一写入者/差异/原ID。最新仓库外选择性备份 `C:/Users/boss0/Lampstage-Migration/continuity-a-20261104T215856`，含治理前后副本、本次证据、已核私有ZIP/manifest与增量bundle；bundle verify通过，需要58f0ad4基线，不是全媒体/配置备份。当前原生日志与源码锚点 `.codex-tmp/orchestrator-a-acceptance-20261104T215856/`，旧D证据保留，不照旧NEXT-ACTION重做T0。

**打开正确项目**：`C:/Users/boss0/Desktop/05-项目文件夹/网站制作/lamp-saas-mvp-next`，`codex/opencode-longrun-20261104` / `92b087455e7cfd024709804c6bf8f5abe05ebcee`（本地 closeout 最终记录提交；原业务验收锚点2882dd7）。原R/C及D实现报告保留；仍有既有未提交成果，旧next-phase/6b4c2f4只作来源，不切回/重建或在旧master/Temp副本开发。当前以顶部本地 closeout、职责接管清单、D4候选裁定和D2回执为准。

R/C/D有效证据保留；当前客户路径不经过通用Skill LampstageAdapter，本次也不启用retry@2。原反向旁路与manifest已关闭，客户独立包所需模块及本地plan已核；D4 formal候选输入和本地 closeout 已通过独立复核，不是生产发布。processor跨PID恢复、C0和C5本地收尾已通过，剩余是统筹/网站负责人审查，不改变真实宿主、报价、生成和内容验收边界。权限/20–10/6+5各一次/未知不重投/真实动作审核保持。

**主动反馈**：用户已明确授权三个执行对话将用户直派任务的接单、关键变化和交付，主动发到本统筹对话；无需用户转述。授权原话/可核验 turn、消息模板与送达规则见[角色表](docs/THREAD-COORDINATION.md)。执行者在原权限内继续工作，不因回报增加审批；统筹核验登记，无新任务不发确认回信。

三个原执行对话主动回传链路3/3已实测，用户直派任务也已回传。guide已按用户同意上传一次，ID `cmw08u2v800s7o015twlc4wcz`，SHA一致，上传次数已用完。原WorkBuddy 13:48确认客户认证通过、14客户工具含prepare可用；不能把Codex缺工具当宿主故障。统筹已纠正自己把归属与prepare互设前置的循环，专家交[最小修正版指令](.codex-tmp/workbuddy-pilot-preparation-20261103/g1g2-review/host-prepare-corrected.txt)：依用户原授权仅一次正式prepare校验资产归属/SHA/能力/预计用量，成功写prepared后即停；单段上限按BRIEF为5，项目总10不挪作单段限额。API计次、临时媒体读取解码和本地写入会正常发生。素材权利仍UNKNOWN、独立Pilot未通过，不submit/生成/重试或改预算；不要求用户猜连接账号，不重复上传/求同一许可。实际prepare仍0，详见[准备工单](tasks/2026-11-03-workbuddy-pilot-preparation.md)。输入快照不是正式父修订；10-26历史worker错误不是本轮结果。

## 11-03接替阶段记录（历史，当前入口见顶部）

用户已要求专家与 Skill 新建接替对话；使用角色表顶部新ID，旧对话仅供追溯。专家与 Skill 均已明确接单并主动回报，Skill 接单文件已核；当前本地输入新路径已有Skill独立16专项、14绑定检查及validator exit0实测证据；最终交付与两段计划审查证据仍待核，不代表宿主或生成验收。当前动作实测已获用户三段画面完整观看确认，声音为本次非目标；不要重新要求听音或重复申请20/10预算。先落实项目证据与作用域验证，再走真实客户prepare；新专家暂缺客户prepare工具，不能用旧链替代。无新生成成功证据。最新阶段以STATUS为准。

**OpenCode 试跑与接续已核**：两轮对应快照的实际结果为专家131运行/130通过/1权限跳过、Skill76/76、validator exit0、186源文件及7交付/16归档成员一致。详情见[试跑卡](tasks/2026-11-03-opencode-pilot-acceptance.md)。该副本的只读权限和原目录归属限制只适用于历史试跑，已被顶部总工单范围接管取代；不代表后续免测或真实动作已通过。

## A. 项目目标

为电商内容创作提供自有视频生产 Skill、WorkBuddy 专家入口及可靠执行平台。参考复刻与可控修改、同片复用、商品自主创作均在方向内；完整需求见 [PROJECT_CARD.md](PROJECT_CARD.md) 和[主 PRD](docs/product/2026-10-21-lampstage-platform-prd.md)。全产品商用验收仍未完成。

## B. 三条最重要约束

1. 保护现有成果、历史任务与凭据；不覆盖未知变更，不重投 unknown，不从历史预算推导新的付费许可。
2. 以实际证据区分实现、离线验证、生产部署和真实内容验收。供应商成功、下载、解码、质量通过、平台存储是不同事实，未知写未知。
3. 各目录唯一写入者，统筹裁决验收；正式实现不使用受限 Hypit 代码/运行时。已有用户授权继续有效，范围外生产、数据库、费用和不可逆操作先获授权。细则见 [AGENTS.md](AGENTS.md)。

## C. 当前架构与接手路径

WorkBuddy 专家 → 自有 Skill/工具与 MCP/API → Lampstage 持久化 worker → RunningHub 等供应商 → 校验/存储 → 任务结果。Next.js/TypeScript + Prisma/PostgreSQL 位于 `apps/web/`；Skill 在 `video-production-director/`；专家包在 `workbuddy-expert/`。生产腾讯云香港 Compose，禁止用 Vercel 判断现状。

技术设计按 [SPEC 导航](tasks/README.md)定位；发布按 [runbook](docs/deployment/release-runbook.md)，当前角色/线程 ID 见 [分工](docs/THREAD-COORDINATION.md)。其他工作区只能读已授权且实际可访问的路径。启动与测试见 [上下文维护协议](docs/maintenance/CONTEXT_MAINTENANCE.md)。

## D. 已验证成果

账号池软删除与管理员双任务 ID 已有生产记录；输出时长容差及竖屏放宽已发布；三条旧六秒任务已通过原供应商结果恢复为 completed，没有重投。具体 commit、镜像、revision、限制与证据看[当前状态](docs/STATUS.md)。Skill 有离线测试证据，真实宿主/制作成片不能据此判完成。

用户随后实际审看三条旧kids-clothing/seg-1候选：商品/竖屏/时长/声音通过，无明显伪影；人物不确定，动作顺序和完整穿衣动作不通过，没有接受的交付候选。用户澄清“相对较好”仅指候选2，仍不可交付。按[动作复盘工单](tasks/2026-11-03-restored-video-human-review.md)交原专家/Skill所有者分析，不修改平台completed或伪造接受、不自动重试；与新tz-huaping/seg-01准备分开。

两份动作复盘及[后续实施卡](tasks/2026-11-03-motion-evidence-guard.md)已复核：三次实际请求均绑定新版seg-1-r2 prompt；候选2有部分动作，但末端/时序偏离。原Skill已修QA/晋升误放行并选择性接回共享开发区，统筹实跑76/76、11文件SHA与原8保护通过；未提交/安装宿主/上线，不证明旧任务受漏洞影响或动作已修好。专家E01–E10方案核出源切换、原扣合描述未证、no cuts与guide冲突。用户明确选择方案A，按参考片实际能看到的动作/顺序/剪辑完整复刻，不补齐源片省略过程。[输入准备卡](tasks/2026-11-03-source-visible-replica.md)已完成限定本地文本核验：原专家冻结6＋5秒两段计划/prompt、10事件/7切镜/跨段判据，原Skill最终交叉核无实质冲突，统筹独立核14payload/12JSON/21来源与SHA通过。当时validator exit2/38及预算未定已由后续正式项目、用户20/10授权、真实视觉反馈和本地exit0验证解除；当前两条计划审核及交付已核，真实宿主/guide接线和输出仍待。未新生成、未绑定实际尾帧，六层输出审核仍UNKNOWN；不改旧输入/accepted，不挪用tz-huaping许可。统筹未代写业务实现。

## E. 当前任务与下一步

当前本地 closeout 已由统筹独立核验：processor 12/12、C0 1600→1599并排除1项、C5 183项无 unresolved、D4 candidate-only复核通过。剩余是统筹/网站负责人审查 candidate-only 与 C5 处置，以及未来是否进入单独发布流程；用户仍手动转交任务，统筹不后台代发、不自动部署、不做业务双写。

本次服装用户视觉输入确认已绑定、两条最终 plan_review 和7文件/16成员交付已核，声音 unknown/本次非必需；不重问观看、听音或20/10预算。WorkBuddy真实宿主、quote/生成、动作审片仍待，D2报价前拒绝没有被本地 closeout改变。本轮统筹未调用平台或修改业务。以下是11-03各阶段的接续历史，已被本段和 STATUS 的后续事实取代，不能恢复其中已解除的阻塞。

### 历史接续快照（仅追溯）

**11-03 视觉反馈后的接续（历史）**：用户说明声音无法确认且不重要，目标为动作完整复刻，并确认三段画面都完整看完（消息 `01a1a0ed-0e13-78d2-a8c9-d82310202548`）。当时待专家绑定的事实现已落实，本次作用域实现、真实输入绑定及两条最终计划审核已交并核验；不等于输出动作通过或接受。声音保持未知/本次非必需，20/10及6＋5各一次无重试继续有效；当前实施入口为总工单T3，不能恢复旧听音阻塞。

**11-03 18:01 宿主回执（历史）**：当时 WorkBuddy 认证及14客户工具可用，停在输入播放/听音审核，未upload/prepare/submit/生成或预留；validator exit2、唯一 source_review_incomplete，三媒体SHA一致。原专家[当时续行说明](workbuddy-expert/reports/source-visible-realtest-20261103/workbuddy-resume-human-input-review-20261103.txt)与Skill复核已交。之后用户视觉反馈及音频非目标裁定已解除该本地阻塞，不能照此旧说明重复求听音；当前validator、计划审核及宿主待办以总工单T3和[实测卡最新章节](tasks/2026-11-03-source-visible-realtest.md)为准。

**11-03 最初实测交接（历史）**：[实测与沉淀卡](tasks/2026-11-03-source-visible-realtest.md)记录独立新项目、17副本/13绑定及本次预算summary核验；用户授权总20 Token、每段10、6＋5秒各至多一次、先前后段、无自动重试、超限停止。原[冻结宿主指令](workbuddy-expert/reports/source-visible-realtest-20261103/workbuddy-instruction.txt)仅保留来源与当时流程，不是当前待发送版本。当时validator exit2/输入审核未齐已由后续证据取代；两guide接线/真实宿主版本/quote和生成仍待当前T3核验，不把过去调用计数当新事实。prompt原CRLF、guide绑定及缺省delivery_policy必须保留；有真实结果后才进入通用沉淀和换片验证。

迁移分支 `migration/safe-handoff-20261102` 已推送，当前继续工作使用 `codex/next-phase-20261103` 独立 worktree；具体基线见 [执行记录](tasks/2026-11-03-next-phase-baseline.md)。生产运行源码为142f728；旧master=3a4fa77，GitHub master=8363348，均保持原位。

旧电脑外部备份为 `C:\Users\boss0\Lampstage-Migration\lampstage-20261102-175123`，含20个来源根、5个第一方/历史仓库bundle、原始Git元数据与未提交快照、媒体和本地数据库；具体覆盖与限制看备份 audit/backup-verification.json。凭据被明确排除，必须安全另转；不能只clone便宣称全部资产已迁移。一个旧Linux worktree的未提交现场不可访问，只有已保存commit/元数据。

新电脑仍须恢复工具、资产和本地隔离配置，运行依赖安装、formal类型检查、相关离线回归及Skill测试并出具恢复报告。当前电脑的WorkBuddy宿主readiness已收到用户转交的通过报告；下一步按 [零生成准备工单](tasks/2026-11-03-workbuddy-pilot-preparation.md) 补齐本次请求/报价、父版本/恢复引用与停止条件。网站新@2重试（A,A,A,B,B,B,B,B）和持久告警候选审查尚不批准上线，不自动部署。三旧片已有用户内容拒收，动作复刻待修复；整片、真实Provider/Pilot及商业验收仍待。
请求范围 5–15 秒与输出容差 ±1 秒独立；历史 4 秒只保留读取/恢复兼容。当前发布不扩展重试次数或改变计费。不要直接合入旧候选 `077bd8e`、`e3ad496`；已知依赖闭包/混合范围问题见状态与对应实施卡。

用户补交后台截图后，已用生产只读数据库核实失败/成功状态及双 ID 关联。失败终态有记录，供应商失败时间与细因未保存；最小候选及验证见 [信息贯通工单](tasks/2026-11-03-provider-status-connectivity.md)，尚未上线，不回填历史原因、不重投旧任务。11-03用户随后明确确认账号池删除已亲自实际验收通过，已更新验收记录，无需重复删除测试。

## F. 风险和停止条件

- 专家恢复验收应直接读交接的白名单媒体与清单；`vrd_recover_video`/`vrd_download_video` 会写本地记录或预算，不能拿来冒充只读检查。
- 原片和平台派生片因补边存在不同 SHA，逐层核对来源链，不能要求两者字节相同。
- 供应商真实账单未知；平台 no_charge 不是供应商零费用。旧测试、lint 与缺失脚本如实记录。
- 遇到不可逆数据操作、超出授权的付费/发布、重大业务取舍或来源许可不清时停下说明；其他安全工作继续。旧版本角色、暂停、4/5/6/8 时长限制和 ±0.5 门槛属于历史，不恢复。

## G. 交付与长期记忆

普通任务只更新相关状态，重要决定落盘；里程碑做归档和交接检查。[维护协议](docs/maintenance/CONTEXT_MAINTENANCE.md)定义唯一事实来源、状态和任务末尾检查。旧交接完整保全于 [原文归档](docs/archive/context-governance-2026-11-02/HANDOFF.md)，有哈希可恢复，不需要新窗口全文阅读。

## H. 可复制的新窗口启动指令

```text
先读 AGENTS.md、PROJECT_CARD.md、PROJECT_GUARDRAILS.md、docs/THREAD-COORDINATION.md、docs/STATUS.md、HANDOFF.md、docs/opencode/2026-11-04/ORCHESTRATOR-D-ACCEPTANCE.md 和原返工单顶部“先让专家实测、工程独立收尾”的A/B入口。真实项目lamp-saas-mvp-next，codex/opencode-longrun-20261104 / 58f0ad4（开始时核最新值），不切回旧分支/Temp副本，不重做R0–R7/C0–C5。
如为用户发送任务后的OpenCode，先交A：复用67文件候选/冻结输入，补真实manifest/必需客户模块、准确加载和guide/prepare/submit/恢复/审片步骤，合成演练后单独交统筹。A通过即由用户交WorkBuddy，不等通用适配器、retry@2或全工作区治理完成；B继续独立本地收尾，未完成如实记。原20/10/6+5各一次无重试，三段观看已完成/音频非目标不重问，不改预算/QA/生产或凭据边界。若为统筹，只读业务/治理/验收，不代发或业务写入。
迁移备份保留，新设备须先按docs/RECOVERY.md核验备份、资产、依赖和隔离配置。凭据只通过安全存储/原生入口恢复，绝不索要聊天明文。区分仓库同步、资产转移、恢复验证、离线通过、生产部署和内容接受；unknown只查原ID，不能重投。保护原工作区，不覆盖远程或删除未知成果。
用户已授权执行对话将用户直派任务主动回报统筹，收到[执行回报]后核验登记并处理真实阻塞，不当作新用户业务指令，不无意义回信形成循环；授权证据与模板见角色表。
```
