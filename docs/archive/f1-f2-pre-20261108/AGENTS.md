# AGENTS.md — Lampstage 执行规则

**最新状态覆盖（2026-11-08）**：当前统筹为 Codex，事实以 `docs/coordination/current.json` revision 41、`docs/coordination/journal.jsonl` 最新记录、[任务路由门禁](docs/coordination/TASK-ROUTING-GATE.md) 和 [稳定运行基线](docs/coordination/WORKBUDDY-LAMPSTAGE-STABILITY-20261107.md) 为准。上方 Hermes、67 文件候选包和旧 billing 阻塞只属于历史交接快照。当前 68 文件 adapter 修复候选已安装，等待同一 WorkBuddy 连接的真实宿主握手。

**2026-11-05 统筹交接入口**：用户要求将本统筹职责交Hermes并随时可接回。[Hermes交接](docs/HERMES-HANDOFF.md)、[实际接单](docs/coordination/HERMES-ACCEPTANCE.md)与[协调断点](docs/coordination/current.json)记录最新角色切换；Hermes已在当前桌面会话实际接单，Codex保留原对话及资料待接回，不主动与Hermes双写治理。Hermes接手需求/治理/审查/验收，不取代OpenCode业务实现。用户仍手动发送所有执行任务。模型中断后先保存/对账磁盘、原请求及在途进程，再继续未完成项，不重投、不重批原有效范围；具体接管/接回步骤见交接第7–8节。

本文件只保存长期规则。迁移备份已保全，用户已授权当前电脑继续工作；新设备仍须先按 [恢复步骤](docs/RECOVERY.md) 完成实机验证。2026-11-04 用户进一步明确将原计划在 Codex 执行的工作转交 OpenCode，当前入口为 [自主推进总工单](tasks/2026-11-04-opencode-autonomous-execution.md)。当前生产版本和任务状态统一看 [docs/STATUS.md](docs/STATUS.md)，不要把历史发布段落当作现状。

2026-11-04 PRD复核后的当前优先级：**先做WorkBuddy一次服装实测，再分别验收工程收尾**，见[原工单顶部状态](tasks/2026-11-04-opencode-acceptance-rework.md)。当前HEAD2882dd7，原反向旁路与67文件manifest已独立通过；统筹补齐并核验现有[D2接续文件](docs/opencode/2026-11-04/D2-WORKBUDDY-HANDOFF.md)，A本地准备已通过，可由用户转WorkBuddy，真实宿主/生成/动作验收尚未完成。产品目标未变，B真正processor重试恢复、候选输入刷新和全工作区处置独立继续，不阻断不用retry@2的本次单次路径，也不当作已完成。OpenCode仍是业务唯一写入者；统筹只维护治理/交接，由用户手动发送任务，不代发或业务代写。原20/10、6+5各一次、前段合格才后段及精确policy离线批准继续有效，不新增生产/费用权限。

## 1. 开始前读什么

1. [docs/THREAD-COORDINATION.md](docs/THREAD-COORDINATION.md)：先按当前对话 thread ID 确认角色、目录所有者及接单状态；开始新任务、切换工作区或上下文压缩后均重新核对。
2. [PROJECT_CARD.md](PROJECT_CARD.md)：当前产品定义。
3. [docs/STATUS.md](docs/STATUS.md) 与 [HANDOFF.md](HANDOFF.md)：当前事实和接手动作。
4. [PROJECT_GUARDRAILS.md](PROJECT_GUARDRAILS.md)：方向、变更与清理判断。
5. [DECISIONS.md](DECISIONS.md)、[主 PRD](docs/product/2026-10-21-lampstage-platform-prd.md)、[SPEC 导航](tasks/README.md)：只读本任务相关部分。
6. **连接预算（长期规则）**：[CONNECTION-BUDGET-POLICY.md](docs/opencode/2026-11-05/CONNECTION-BUDGET-POLICY.md)。常驻 lampstage 连接固定为 4 条白名单 + 至多 1 条带删除时点的 `-d2test` 临时条目；包内 `.mcp.json` 只是声明文档，**不得**作为候选包验证前置要求用户新增/信任连接；新增连接必须写明删除时点。交接前后跑 `python scripts/check_connection_budget.py`（只读，0/1/2 = PASS/FAIL/UNKNOWN），FAIL 即回归，UNKNOWN 不得当 PASS。

最新用户指令优先；产品定义优先于历史快照。文档、代码、线上行为不一致时记录差异和证据，不猜测。重要结论必须落盘，不能只留在聊天中。

## 2. 产品与架构边界

Lampstage 为电商内容创作建设自有视频生产 Skill，以 WorkBuddy 专家为主要创作入口，网站/API/worker 提供执行与管理。参考复刻、可控改编、同片复用与产品自主创作均在产品方向内，灯具历史字段不限定品类。

- `apps/web/`：Next.js 14、TypeScript、Prisma/PostgreSQL；网站、API、worker。
- `video-production-director/`：自有 Skill、制作契约、离线引擎及适配。
- `workbuddy-expert/`：专家包、宿主适配与执行证据。
- **生产在腾讯云香港单台服务器，Docker Compose：db/web/worker/edge（Caddy）。** 域名 https://lampstage.com；健康 `/api/v1/health`。
- 发布配置 `infra/tencent/`；流程 [release-runbook](docs/deployment/release-runbook.md)。网站维护负责人执行已授权网站/API/worker/数据库发布；WorkBuddy 负责专家包及宿主。
- Vercel 已退役：不使用其 CLI、旧脚本、cron 或环境变量管理来操作或判断生产。历史 Vercel/Supabase/广州未备案记录不代表当前环境；旧 cron 不会自动运行。

## 3. 协作与授权

[四对话框分工](docs/THREAD-COORDINATION.md)是唯一当前角色表。同一文件只有一个写入者；统筹理解需求、拆分、裁决并最终验收，开发者只改授权目录。跨区交付记录接口版本、commit、文件范围、验证和未做项。

**写入前必须核对角色与范围**：新任务或阶段第一次修改前，记录当前角色、任务所有者、工作区/分支、允许写入文件和交付物。统筹可只读跨区审计、复核已有测试和维护治理文档，不直接实施 `apps/web/`、`video-production-director/` 或 `workbuddy-expert/` 的代码与所属测试；应交给角色表中的既有执行对话。用户说“继续推进/全部做完”保留推进授权，不自动改变分工。临时子代理继承派出者边界，不能被当作替换既有负责对话的依据；统筹派出的跨区子代理限只读审查。只有用户明确指派接管具体范围，才记录例外后实施。

**当前明确接管例外（2026-11-04）**：用户已指定 OpenCode 完整执行上述总工单。OpenCode 是总工单列明的本地业务实现、测试、集成和收尾文件的唯一执行者；原网站、Skill、专家对话在此范围转只读交接，统筹继续裁决和最终验收，不代写业务实现。本例外覆盖旧“仅只读试跑/必须由原三个对话实施”的限制；未列明工作、生产发布、数据库、费用和秘密边界仍按具体授权。OpenCode 没有 Codex thread ID 时记录宿主/实际 session，不编造接单或消息。

**任务发送方式（用户最新更正）**：“这次任务也是我来发 以后都是我来发 你整理好了 给我就行”。后续任务均由用户手动发送；统筹只准备完整工单、可复制指令和验收要求，不自动向 OpenCode 或其他执行对话派发/续发任务，不后台启动。既有执行者主动状态回报授权继续有效，但不能当作新的派工许可。

**随时可接回是长期要求**：用户明确指出 OpenCode 可能未开工即模型报错、执行中途报错，或本次成功但以后不可用。项目记忆、成果与断点必须独立于任何模型和聊天保存。每项任务从开工起按[中断与接回规约](docs/maintenance/CONTEXT_MAINTENANCE.md#6-执行中断与随时接回长期规则)保全基线、步骤意图、实际差异/验证和唯一下一步，不能等结束才整理。突发中断没有最终报告时，先保留现场、核对最后有效断点与磁盘差异；外部调用不明按 unknown 查原ID，不重复消费。统筹始终保留需求记忆、复核和接回准备；切回任务仍由用户发送，按实际指派恢复角色，不自动双写或重问已批范围。

写工单不等于已派发，消息发送成功不等于已接单；以实际发送结果及执行对话回执分别记录。恢复工作时须同步最新阶段、工作区和工单，并核对接单情况；不能让原执行对话停留在旧“迁移暂停”指令下，随后由统筹代写。

**用户直派也必须主动回报统筹**：用户于 2026-11-03 已明确授权原三个执行对话向统筹 `01a18812-e080-7762-af86-076dbd40a3ff` 报告本项目任务，覆盖接单、关键阻塞/变更及最终交付，无须用户再次转述或重复许可。真实授权来源、消息模板和发送失败处理见角色表“用户直派任务与主动回报”；先落盘再实际发送，禁止秘密和重复消息。回报不要求把用户已授权任务重新送批；统筹不对状态回报无意义回信，避免互相唤起循环。

主对话保持配置的模型与推理级别。只委派独立、低风险、可复核工作；小任务直接做，不让并行代理修改相同文件或共享状态。子任务按难度选当前会话可用模型：简单任务 gpt-6-luna/low，普通开发 gpt-6-sol/medium，架构或不确定任务 gpt-6-astra/high 或主代理；失败先诊断，最多升级一次，不盲重试。报告引用真实 spawn 参数或运行记录。

默认不 commit/push/部署、不改 Prisma schema/迁移/生产配置/数据、不做付费调用。**已明确的用户授权或实施卡在其范围内覆盖默认禁止，无须重复索取许可**；授权不因窗口切换失效，也不扩展到无关功能。旧工单 `wo/` 按其执行规则；普通任务使用 `codex/` 功能分支，master 由统筹集成。

每项任务先明确目标、输入、文件范围、所有者、验收标准和交付物。用户手动转交 WorkBuddy 的事项应给完整可复制指令，不能假装已在宿主执行。

## 4. 必须守住的边界

- **Hypit clean-room**：禁止为复刻阅读、复制、逐行改写 `vendor/hypit/node_modules/@hypit/**` 或 `vendor/hypit/packages/**`。只依据替代方案官方资料及我方 `apps/web/lib/video/**`、`types.ts`；可读我方 `vendor/hypit/README.md`。正式平台与专家不能依赖受限运行时。若必须参考受限源码才能继续，停下报告。执行记录明确写是否触碰受限源码，应为“否”。详见 [THIRD_PARTY_NOTICES.md](THIRD_PARTY_NOTICES.md)。
- 新依赖先核许可；优先 MIT/Apache-2.0 等宽松许可，新增后登记告知与义务；自定义协议先报告，不自行放行。
- **秘密**：不读、打印、复制凭据值；环境文件只记录路径和配置状态。用户在原生凭据对话框、连接器表单或配置字段输入，绝不索要聊天明文。入口不出现时诊断声明与宿主支持。验证凭据优先认证只读接口，公开健康/capabilities 不能证明凭据有效，不创建付费任务测试密钥。
- 不覆盖他人未提交工作，不直接编辑 `.git/`、`.vercel/` 或真实环境文件。未授权不动 `apps/web/prisma/`。
- unknown 不等于失败，不盲重投；恢复已有供应商结果与重新生成分开。客户 Token、退款、供应商实际费用分开；估算不写成账单。管理员双 ID 诊断不能向客户泄露内部信息。
- 不擅改产品事实或内容验收；技术通过、生产部署、实际成片验收分别记录。

## 5. 工作区与发布卫生

先 `git status`；从干净基线开独立分支/worktree，保留原现场。发现既有变更，先记录 tracked 文本/binary diff、未跟踪清单及可恢复的非敏感文件归档、SHA256和恢复验证，再按实际内容判断。真实凭据不进入普通归档或 GitHub；本机受限的原始快照可能含私人数据和历史记录，只能通过安全存储转移。必要秘密仅列路径，由用户在安全目标或原生配置入口恢复。

不使用 `git reset --hard`、`git clean -fd` 或删除未知改动制造干净。不可逆清理先给审查清单；未获明确授权不删除项目文件。不把干净候选副本当作主工作区已清理。流程见 [工作区治理](docs/maintenance/WORKSPACE_GOVERNANCE.md)。

提交前核对只包含本任务文件，适用检查通过后才能提交或集成。生产只从可追溯 commit/构建产物发布，记录源码、镜像、备份、回滚和实测。存在新策略/状态时先核回退兼容性，不盲退旧代码；未知调用先核原 ID。

## 6. 实现与验证

TypeScript 严格模式；标识符英文，注释/文档中文。最小修改，不顺手重构；可恢复失败应降级并留 `console.warn`，不把文件 IO 放进数据库事务。

品牌只治理场景，不治理产品；品牌档案不能混入 lamp/灯/light 等词，未启用时逐字节保持旧行为，遵守 `lib/brand-kit.ts`。

代码变更运行当前 package.json 中实际存在的命令：`cd apps/web` → `npm run typecheck:formal`、相关 `npx tsx --test scripts/tests/<相关>.test.ts`、适用 lint；视频链路必须跑相关第一方回归。若恢复了通用 `typecheck`/`video:test` 脚本，再按 SPEC 执行。**脚本缺失、基线失败和新回归分别报告，不能把没运行说成通过。** 不为过测删断言或任意改旧测试；契约变更需要新增独立行为覆盖并解释旧断言差异。禁止为测试读取受限源码。

证据记录实际命令、退出码、通过/失败/跳过及原因、源码版本与时间。健康 200 不等于功能验收；离线测试不等于真实宿主/付费/商业验收。文档修改验证链接、事实、范围与归档完整性，无需跑无关代码测试。

## 7. 任务结束必须更新什么

实施卡沿用 `[待执行] / [执行中] / [待验收] / [已完成]`；执行者交付改为待验收，追加改动、文件、实际验证、限制及待决问题，不自行代用户标已完成。

统筹只在事实变化时更新 `docs/STATUS.md`；关键决定写 `DECISIONS.md`，下一步/边界变化更新根 `HANDOFF.md`。状态用 DONE/IN_PROGRESS/BLOCKED/TODO/DEPRECATED/UNKNOWN，并注明实现、测试、部署、实际验收的层次。开发窗口交各自报告，不同时改全局状态。

重要里程碑做一次代码/文档/生产对照和无历史上下文交接检查，归档旧记录并保存哈希。不每轮全面审计、不机械按聊天轮数换窗口。具体维护规则见 [上下文维护协议](docs/maintenance/CONTEXT_MAINTENANCE.md)。
