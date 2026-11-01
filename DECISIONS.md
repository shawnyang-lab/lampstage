# DECISIONS

## 2026-10-26：修订恢复收口，转入原创与客户集成

按[COORD10](tasks/reports/coordination-20261025/COORD10-original-stage-and-final-recovery.md)，01接受D15-r3固定复验并将最终两文件写回S，A02b/A03本地修订/复用范围通过。晚到未知调用必须先核原ID终态与风险审核；正常重复终态不新增风险，合法空账本首次追加可正常向孙版本传播。旧快照兼容限制和本地追加日志假设仍明确，不推导真实身份、费用或效果。

A04阶段A三资产校验仅接受为草稿能力，阶段B完整原创本地管线已实际派02。C13五稿作为合流材料限定接受，下载明确包含本地写入；14客户工具尚未交付，不能把稿件当工具发现。A02d与唯一候选仍按实际核心/接口接受后续发。

B09官方入口网络阻塞保持，不盲重试。B07只先派输入阶段：新Dockerfile官方npm配置及已接受页面进入新stage，不执行网络、Docker或镜像安装/构建。正式Linux镜像与启动尚缺真实证据；用户仍手动对接WorkBuddy，生产和付费步骤不提前执行。

## 2026-10-25：用户授权长任务持续推进

用户确认完整长任务并明确要求派发、自检优化、继续到完成。01登记持续目标，以[长任务文件](tasks/2026-10-25-long-task.md)和逐批实施卡管理；不再为已授权范围重复问许可。首批优先修D04五项及单次结果标识，并行来源核验，后续推进输入/修订/同片复用/原创制作/客户候选。每批自检和独立复验，缺真实外部条件不得用报告或模拟替代完成。原被拒绝复现不重试；修复后最小防御回归范围明确且不绕过安全检查。生产、费用、凭据和WorkBuddy手动边界保留。

## 2026-10-25：第三轮交付不等于核心验收通过

01核对四执行窗口均已完成本轮并idle，读取A/B/C/D报告和关键源码。采信A02c夹具收尾、B真实隔离数据库补证、C说明页本地检查；D04识别3项P1/2项P2，核心整体验收暂缓。优先共同修复后台恢复阻断/恢复首次提交边界，以及技能父尾衔接、报告快照和坏计划诊断，再推进同片档案和产品原创制作。C文案中的恢复承诺也须随后台修复验证。

CR10/CR11只有设计，不记为实现；镜像、来源、客户合流、真实宿主/成片/费用仍各自待验。本次仅完成用户要求的检测与介绍，未发第四轮实现卡。详见[核对报告](tasks/reports/coordination-20261025/COORD04-completion-check.md)。

## 2026-10-25：收齐第二轮，按CR10/CR11启动第三轮

用户要求收集各窗口完成情况、按最新需求安排并推进。01已读取A02c/B02a/C02/D03及日志，接受C02限定本地修补；A02c的3项未过先按新合同补正例且保留原安全断言，B02a补真实隔离数据库证据，A/B都交05独立复核。

[第三轮实施卡](tasks/2026-10-25-round03-dispatch.md)已发送，四窗口均确认开工。02同时制定同片分析档案复用和产品原创脚本的具体实现设计，04整理两种用户流程；新能力不因已有模板/文案而视为实现。01已固定A的50项及B的32项源快照给独立审查，测试文件修改与业务审阅分开。

本轮明确允许03使用现有本机二进制创建一次性隔离测试数据库与测试DDL/既有迁移，只连接127.0.0.1临时端口，所有供应商为假transport，清理需核对路径。不是现有数据库或生产迁移许可；不安装、改schema/迁移文件、构建镜像、部署或真实生成。

## 2026-10-25：CR10同片快速复用，新增CR11产品自主带货创作

用户澄清：可重复使用首先是同一条参考视频，下一次换产品、人物或环境时，复用已有分析与制作方案，减少再次分析的工作量并加快制作。主PRD1.3将CR10据此修正；旧CR10的新片适应要求保留在CR01及独立验收场景，版本和失败记录继续为共同要求。

用户同时要求具备针对某款产品自主生成爆款带货视频的能力。新增CR11：无需强制用户提供参考片，专家从产品事实/卖点/受众分析出发完成创意、脚本、素材、制作、审阅与交付。爆款传播和转化是产品追求，实际效果需发布数据，不能由接口成功直接判定。

[补充规格](tasks/2026-10-25-reuse-and-product-creation-spec.md)拟分A03同片复用、A04自主创作，已有输入输出、复用失效规则和验收设计；具体实现文件与真实测试条件待后续明确。当前A02c/B02a任务继续按原实施卡执行，本次不自动扩展业务源码、数据库、安装、发布或生成预算。

## 2026-10-25：第二轮进入限定代码实施

统筹已核对A02技能规格、B02 r2合同与D02交叉证据，发送[实施卡](tasks/2026-10-25-round02-implementation.md)。为保持改动可独立验收，02先实现A02c严格分段审阅与完整交付检查，03实施B02a正式执行隔离，05复核C02网站修补。A02a/b/d、B02b/c/B03暂不因规格通过而自动实施。共享mcp-tools本批排他归03；正式专家源与冻结包暂不改。

本卡明确批准Dockerfile/.dockerignore/package脚本的本地构建边界调整，不授权生产compose/env、部署、安装或依赖升级。video:test含受限vendor测试，本批只执行第一方部分并如实标出完整命令未执行；不能将静态模块图检查称为真实镜像验收。

## 2026-10-25：启动第二轮，明确费用受众边界

用户在工作汇总与下一轮安排后回复“好的 继续推进吧”。统筹已发送[第二轮派单](tasks/2026-10-25-round02-dispatch.md)：02准备A02规格，03准备B02接口合同，04实施C02限定页面修补，05补D02交叉审查。4个窗口均已接收并返回开工进展。生产、部署、安装和付费不在本轮范围；本地修补无需重复征询启动许可。

统筹核对S4、S6后明确：CR09的用户Token/供应商/宿主费用分列，是按各自受众和权限记录，不代表全部对客户公开。普通客户账户/API/专家包只展示平台费用和任务关联；供应商真实成本、单位、账号和原始回执留在内部对账，内部测试权限也不得仅由“不扣Token”推定。沿用既有定价和充值边界。B02必须明确视图与权限，A客户端预算合同和C页面据此接入；先前A/B/C报告的费用建议按此收敛，不直接实施公开上游成本。

## 2026-10-25：用户授权窗口更名、替换置顶并开工

5个主要窗口已按[分工表](tasks/2026-10-25-chat-responsibilities.md)更名为01统筹、02自有Skill与专家、03视频接口与后台、04网站账户与计费、05功能检查与验收，并按此顺序置顶。原有其他置顶取消；未新建、归档或删除聊天。

A01–D01启动消息均已发送成功，随后状态核对确认4个窗口都已开始首轮检查。先交独占报告，由统筹复核后明确修补范围；没有扩大到安装、生产、付费生成或修改业务代码。WorkBuddy继续由用户手动对接。下方“尚未发送”等是此授权前的历史记录。

## 2026-10-25：窗口分工具体化，WorkBuddy由用户手动对接

用户要求将窗口分工落地，并明确“跟workbuddy的对接，我手动完成”。已核实现有聊天并整理[五窗口分工及首轮任务](tasks/2026-10-25-chat-responsibilities.md)：本聊天继续唯一全项目统筹，复用现有skill/平台/网站/审校聊天，不新建、改名、归档或自动恢复其他支线。

WorkBuddy交接由本统筹整理材料给用户，用户手动发送和带回结果；Codex窗口不直接消息/操控WorkBuddy。首轮A01–D01为只读检查和独占报告任务，尚未发送启动消息；分工落在文件不等于已开工。后续修改、安装、真实试片及发布分别按范围与证据推进。

## 2026-10-25：先检查自有skill，再推进安装与实测

用户质疑平台服务为何需要Codex开发，并提出安装堵塞处理前应先检查自有skill是否符合要求。统筹更正推进顺序：先做需求/工具/流程/来源/依赖检查，再明确修补范围，然后由WorkBuddy安装和实际测试。首次检查见[报告](tasks/2026-10-25-own-skill-requirements-review.md)；未把安装成功或测试数量当作功能完成。

职责解释：自有skill负责观察、制作和修改决策；平台负责执行模型调用、任务状态、结果、权限与费用。平台代码由Codex维护，不在WorkBuddy里重写；也不在平台另造重复的创作流程。是否单独设平台开发聊天按实际工作量决定，“5个主要对话”为建议，不是已确认建聊计划。本轮未创建聊天或派单。

## 2026-10-25：自有skill、无Hypit商用依赖及执行职责

用户明确强调：项目要商用，因此必须做自己的skill，不能使用Hypit；能力再造是核心工程。要求覆盖专家包和平台实际执行，不以改名、套壳或把Hypit藏在API后代替独立实现。来源未核清的内容仍需审查，历史成果不自行删除。

本聊天保持全项目统筹身份；Codex负责开发与修复，WorkBuddy主要负责专家安装上线及实际功能测试。已有腾讯云正式操作规则不因此自动变化。

**会话数量建议，尚未建聊或派单**：5个主要Codex会话（本统筹 + 自有skill与专家开发 + 视频生成与平台服务 + 网站账户与计费 + 独立检查与发布准备）。优先复用已有对口聊天，不把“建议几个”视为创建/重命名/派单授权。独立检查负责复核代码来源、依赖、包和WorkBuddy测试证据，最终验收仍由本统筹负责。

## 2026-10-25：参考视频复刻与按要求调整为商业核心（Q1已明确）

用户明确本项目最关注参考视频复刻，并可按要求调整人物形象、场景、产品等；项目要商用，要求正式写进PRD。已落实至[平台PRD §0](docs/product/2026-10-21-lampstage-platform-prd.md)，将现有专家的制作/修改能力纳入核心P0。网站、Key、号池、计费等按支撑核心交付的依赖排序。

商用目标已确定；具体支持范围、成功率、成本和交期仍须真实验收，不自行承诺。用户随后确认名称为 **Hypit 能力再造工程**，“APIFY”为口述误差，名称疑问已关闭。此次为盘点及PRD更新，不等于新的付费、部署或其他聊天派单授权。

**沟通方式（用户明确要求）**：以后用通俗易懂的语言介绍进度和计划，先说“现在能做什么、哪里还不行、下一步要解决什么”。技术术语仅在必要时出现并立即解释，不直接用工具名、版本术语或验收术语代替用户能理解的结果。

## 2026-10-25：全项目统筹入口与待讨论事项

**已确认**：用户新建「Lampstage｜全项目统筹」，覆盖网站、WorkBuddy专家及生成、API/后端、Agent、部署运维和端到端体验；负责进度、任务、产品讨论、PRD/SPEC。原「项目统筹」保留专项与历史。状态复用[项目文档索引](项目文档索引.md)，优先级复用[TASKS](TASKS.md)，本文件记录决定；不把旧暂停外推到所有模块。

**本轮边界**：只读盘点与统筹文档；不部署、commit/push、生产配置/数据修改、迁移或付费调用；不恢复自动化，不向其他聊天派单。历史费用授权不沿用。保留Claude、Open Design、专家包、草稿和交接成果。

**2026-10-25 用户补充确认（Q2已关闭）**：用户所指是“正在制作和优化的现有的专家”，不是让专家生成作品，也不是定制新专家的产品流程。G06据此维护现有WorkBuddy专家的指令、skills、工具调用、安装认证、版本分发和使用体验；作品生成质量仍是原有项目的独立工作线，不替代专家本身的优化范围。此前三选一的提问是统筹理解偏差，不作为待决需求保留。

**其余待讨论（不是已作出的产品决定）**：

| 编号 | 产品问题 | 建议起点 | 影响 |
| --- | --- | --- | --- |
| Q3 | Agent/独立桌面近期是否需要成为主要入口？ | 保留研发成果，暂沿用既定WorkBuddy主入口；桌面不自行恢复 | 决定G07投入与平台重复能力边界 |

可逐次讨论，不要求用户一次回答全部。价格、生产位置、默认并发5等已有决定不重复征询。实施、现场写入或付费许可仅在具体方案与验收材料可审阅后处理。

## 2026-10-25：视频账号默认并发为 5

用户明确确认「5 是对的」。已有 S2 数据库默认值 5 保留；旧视频许可与新 runtime 在无法取得有效账号配置时也默认 5。显式账号 `max_concurrency` 优先，因此配置 2 或 3 的账号仍按对应上限执行。未知提交继续阻断同账号新提交，重复请求不得新增名额。

该决定覆盖 S2 旧规格中“读不到配置保持 3”的兼容约定，不改变本地分片批次大小、生产配置、部署状态或真实费用授权。实现与本机结果见 [契约对齐记录](tasks/2026-10-25-contract-alignment.md)。

## 2026-10-08：本地运行采用隔离 PostgreSQL 与真实认证

Windows 本地 readiness 使用 PostgreSQL 18.4 独立数据目录 `%LOCALAPPDATA%/LampstageLocal/<workspace-hash>`；运行时覆盖 DB/direct URL，清空 R2 配置，并保留 `.env.local` 中既有图像服务配置。通过真实本地用户登录，禁止用假认证替代。随机种子密码只保存在被忽略的 `.local-runtime/本地登录与配置.txt`，不复制或打印秘密。

可以独立保存真实视频与商品草稿；本地 DB/schema/web/worker/图像配置检查通过不表示外部付费能力就绪。H3 account 01 与价格配置未就绪，须绑定 01、确认报价及测试输入／预算后再做付费验收。原云端 DB 问题未解决，本地检查没有调用外部付费服务。证据见 `docs/design-qa/2026-10-08-local/` 和 `本地使用说明.md`。

Last updated: 2026-10-07
Current plan: `docs/superpowers/plans/2026-10-06-lampstage-project-roadmap.md`
The June entries below are historical decisions, not current-state verification.

## 2026-10-07：实施商品视频内测与工具绑定

用户授权实施，视频指定 RunningHub Minimax H3 **01** 账号；首尾参考图和场景图片复用现有 Nano Banana，不迁移 Hypit 原图像生成工具。网站纳入通用 Ref2VA 适配器，拒绝 FaceSwap／02 配置。先做受邀账号内测，不接客户视频收费，也不承诺商品保真成功率。

采用私有素材、两阶段确认、独立持久化队列和 Worker。未知提交禁止重复 Build；安全恢复必须有上游回执。上传完成封存新对象，预算绑定片段索引，已完成片段复用。已新增本地 schema／迁移与 client，未向真实 DB 执行迁移。实现及配置边界见 docs/implementation/2026-10-07-video-beta.md。以下“仅评估／未来视频”的内容是先前决策，不是最新实现状态。

## 2026-10-07：Hypit 商品视频接入方向

用户提出将 hypit 本地项目接入网站，并明确选择先评估“参考视频＋商品图 → 同款商品视频”。第一版围绕商品参考改编，保留现有灯具／家居客户优先范围；已有身份替换成片不能当作通用商品替换能力。

推荐分离现有网站与持久化 Hypit Worker，保留分段生成、回执、人工采用、合成和结果记录；先商品校准，再内部试用，最终按实际可用率与完整成本开放。阶段及证据见 docs/research/2026-10-07-hypit-video-integration-assessment.md。本轮为评估，未新增可用视频功能或付费任务，不更改现有图片价格和未验收的业务边界。

## 2026-10-07：跨境商品场景图与场景展示首页

用户明确当前核心：跨境电商客户上传自己的产品，网站为其生成合适场景图；未来可能扩展场景宣传视频。首页要以灯光、空间氛围和场景直观性为主，示例商品不代表未知客户将上传的商品。灯具／家居优先范围保留。

撤回初版“原图与结果对照统领首页”的推荐。对照仍用于案例详情和生成结果的商品核对。首页清楚说明 AI 工具身份和上传入口，多场景／多灯具示例用于展示视觉方向。视频不进入当前功能、套餐或播放演示。

原国内上新、固定套图和人工交付是此前假设，不再作为当前产品定义。研究和设计规格已更新，用户已选择新版 2：浅色、多场景展示。全站本地实现遵循这一参考，现行价格保持，未发布。

全站本地实现与匿名 UI 验收已完成，最终记录为 `design-qa.md`。三张首页照片是本轮新生成的场景展示素材，参考选定设计及原有照片；案例中保留两张历史素材并披露来源限制。页面和生成质量的验收分开记录，下一步仍是数据库连接及生成／结算稳定性和真实 SKU 内测。

## 2026-10-06: Prioritize Stable Generation and Seller Pilot

The user confirmed “稳定出图与用户内测” as the next priority. Reconcile versions, diagnose requests, fix generation/credit/planning risks, compare image methods fairly, and then conduct a 3–5 seller pilot. The roadmap uses roughly ten working days from the actual start, with evidence-based gates.

C26/C27 labels do not establish deployment or visual acceptance. Current local follow-up work remains outside GitHub master; local and remote master both point to C17 (`bf1c3a0`). Production SHA is unverified.

The older single-image decision and later local dual-image implementation need a new comparison. Preserve historical reports, verify test products, and select the method by product fidelity, usable results, latency and measured cost.

This turn completed assessment and documentation. Engineering fixes, paid generation, seller invitations, push, deployment, database changes and directory migration were not performed.

## 2026-06-18: Treat `lamp-saas-mvp/` as the Real Project Root

The outer folder is named `hermes`, but LAMP-R1 identifies `lamp-saas-mvp/` as the real lampstage website repository. Management files belong in `lamp-saas-mvp/`, not in the outer workspace.

## 2026-06-18: Keep Production Binding Intact

> **已过时（2026-10-21 标注）**：生产已迁至腾讯云香港（`infra/tencent/`），Vercel 项目于 2026-10-16 暂停退役。见 `AGENTS.md` 第 0 节。以下为当时原文。

The production website is already online at `lampstage.com` and is tied to the Vercel project `lampstage`. The local repository, GitHub `master`, and production deployment were reported as aligned in LAMP-R1. Avoid actions that could change deployment behavior unless explicitly requested.

## 2026-06-18: Preserve Current Application Stack

The project remains a Next.js 14 App Router application with React, TypeScript, Tailwind CSS, Prisma, PostgreSQL on Supabase, Cloudflare R2, Resend, yunwu.ai image generation, and 虎皮椒支付. No stack migration is planned.

## 2026-06-19: Git Remote Uses Clean HTTPS

The embedded GitHub PAT risk called out by LAMP-R1 has been remediated. The remote now uses clean HTTPS, with credentials handled by Git Credential Manager and Git network access routed through the local proxy.

## 2026-06-19: Defer Secret File Movement

Root-level secret notes should not be moved yet. A dependency scan found references to their current filenames in many scripts and one production library path, so moving them directly could break local tooling or runtime assumptions. Handle this later with a planned path update.

## Pending: Outer Workspace Cleanup

`youtube-dl-master/`, `lamptest-out/`, root Hermes files, and scattered media are not part of the lampstage app. Their final location is pending user decision.

