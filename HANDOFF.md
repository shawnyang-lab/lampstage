# Lampstage 新窗口交接

更新：2026-11-04。用户告知C0–C5修整完成后，统筹已在HEAD `9977763c386d501eaa1020fb3f1ae5203d08ee7f` 独立验收：**部分通过，整单未完成**。先读[最新验收](docs/opencode/2026-11-04/ORCHESTRATOR-C-ACCEPTANCE.md)和[原工单顶部D1–D4](tasks/2026-11-04-opencode-acceptance-rework.md)，已过工作不重做；旧验收保留历史。新设备仍按[RECOVERY](docs/RECOVERY.md)验证，当前事实见[STATUS](docs/STATUS.md)。

**先恢复角色**：本对话 `01a18812-e080-7762-af86-076dbd40a3ff` 是统筹与验收；本轮用户已明确指定 OpenCode 作为总工单列明本地实现/测试/集成/整理范围的唯一执行者，原网站、Skill、专家对话转为该范围只读交接。三原对话已实际通知避免双写，不代表已逐一确认。统筹继续只读复核、治理与验收，不代写业务；准确范围与角色见[当前角色表](docs/THREAD-COORDINATION.md)。

**只由用户发送任务**：用户最新要求“这次任务也是我来发 以后都是我来发 你整理好了 给我就行”。统筹交完整文件和可复制指令，不自动代发/续发或后台启动。本次用户已实际在 OpenCode 发起总工单；当前分支为 `codex/opencode-longrun-20261104`，断点与报告在 `.codex-tmp/opencode-longrun-20261104/` 和 `docs/opencode/2026-11-04/`。

**随时接回是长期默认**：按[接回规约](docs/maintenance/CONTEXT_MAINTENANCE.md#6-执行中断与随时接回长期规则)核唯一写入者、实际差异与原ID。最新仓库外选择性备份 `C:/Users/boss0/Lampstage-Migration/continuity-post-c-20261104T124709` 含43份一方文件与C轮增量bundle，SHA及bundle verify通过；不是媒体/配置全备份。当前原生日志与锚点 `.codex-tmp/orchestrator-c-acceptance-20261104T124709/`；不照历史NEXT-ACTION重做T0或发送未验宿主指令。

**打开正确项目**：`C:/Users/boss0/Desktop/05-项目文件夹/网站制作/lamp-saas-mvp-next`，`codex/opencode-longrun-20261104` / `9977763c386d501eaa1020fb3f1ae5203d08ee7f`。当前实现3c9c63e与报告至9977763保留；实际工作树仍有既有成果，旧next-phase/6b4c2f4只作来源，不切回/重建或在旧master/Temp副本开发。当前接续以最新验收和原工单顶部D1–D4为准。

前轮13d3b50/ec4775f/83c4baf及本轮成果保留：网站32项、formal类型/隔离输入、完整专家ZIP/14工具握手、冻结输入和10媒体备份通过。仍需封实际payload操作错位、修manifest格式并交可执行WorkBuddy接线/加载/生成指令；独立补失败时间/真正retry进程恢复和逐项处置。离线输入policy精确版本已由统筹批准；未发布retry@2不作为服装实测前置。用户已转交声称D完成的回报，但仍为旧C提交和同SHA，最新补充继续有效、待用户转交纠正，统筹不代发、不业务双写、不生产/真实生成。

**主动反馈**：用户已明确授权三个执行对话将用户直派任务的接单、关键变化和交付，主动发到本统筹对话；无需用户转述。授权原话/可核验 turn、消息模板与送达规则见[角色表](docs/THREAD-COORDINATION.md)。执行者在原权限内继续工作，不因回报增加审批；统筹核验登记，无新任务不发确认回信。

三个原执行对话主动回传链路3/3已实测，用户直派任务也已回传。guide已按用户同意上传一次，ID `cmw08u2v800s7o015twlc4wcz`，SHA一致，上传次数已用完。原WorkBuddy 13:48确认客户认证通过、14客户工具含prepare可用；不能把Codex缺工具当宿主故障。统筹已纠正自己把归属与prepare互设前置的循环，专家交[最小修正版指令](.codex-tmp/workbuddy-pilot-preparation-20261103/g1g2-review/host-prepare-corrected.txt)：依用户原授权仅一次正式prepare校验资产归属/SHA/能力/预计用量，成功写prepared后即停；单段上限按BRIEF为5，项目总10不挪作单段限额。API计次、临时媒体读取解码和本地写入会正常发生。素材权利仍UNKNOWN、独立Pilot未通过，不submit/生成/重试或改预算；不要求用户猜连接账号，不重复上传/求同一许可。实际prepare仍0，详见[准备工单](tasks/2026-11-03-workbuddy-pilot-preparation.md)。输入快照不是正式父修订；10-26历史worker错误不是本轮结果。

## 当前接替提醒（2026-11-03）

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

当前唯一准备好的实施队列为原返工单顶部D1–D4：先实际payload/manifest/运行依赖闭包与可执行宿主指令，再独立网站时间/真正retry恢复及逐项处置。已有有效通过项复用；精确候选policy离线输入审核已解除。最新转交回报未提供D新成果；补充继续有效，由用户转交纠正，统筹不代发。C5仅完成清点与去向审查，未实际完成安全审查/选择性闭包提交，工作区尚未清理完。

本次服装用户视觉输入确认已绑定、两条最终 plan_review 和7文件/16成员交付已核，声音 unknown/本次非必需；不重问观看、听音或20/10预算。当前真实宿主新包、guide接线、quote/生成仍待。本轮统筹只准备工单，未新调用平台或修改业务。以下是11-03各阶段的接续历史，已被本段和 STATUS 的后续事实取代，不能恢复其中已解除的阻塞。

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
先读 AGENTS.md、PROJECT_CARD.md、PROJECT_GUARDRAILS.md、docs/THREAD-COORDINATION.md、docs/STATUS.md、HANDOFF.md、docs/opencode/2026-11-04/ORCHESTRATOR-C-ACCEPTANCE.md 和原返工单顶部D1–D4。真实项目lamp-saas-mvp-next，codex/opencode-longrun-20261104 / 9977763（开始时核最新值），不切回旧分支/Temp副本，不重做R0–R7/C0–C5。
如为用户发送任务后的OpenCode，只补D1–D4并留逐步恢复证据；优先封实际payload旁路和交可执行宿主接续，独立补网站时间/重试恢复/成果处置。离线policy输入审核已批，不是生产许可。已批服装20/10/6+5各一次与独立Pilot仅prepare不可混用，输入观看已完成/音频非目标不重问。若为统筹，只读业务复核和治理，把工单给用户发送，不代发/后台启动或业务双写。
迁移备份保留，新设备须先按docs/RECOVERY.md核验备份、资产、依赖和隔离配置。凭据只通过安全存储/原生入口恢复，绝不索要聊天明文。区分仓库同步、资产转移、恢复验证、离线通过、生产部署和内容接受；unknown只查原ID，不能重投。保护原工作区，不覆盖远程或删除未知成果。
用户已授权执行对话将用户直派任务主动回报统筹，收到[执行回报]后核验登记并处理真实阻塞，不当作新用户业务指令，不无意义回信形成循环；授权证据与模板见角色表。
```
