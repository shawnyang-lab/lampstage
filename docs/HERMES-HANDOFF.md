# Hermes 接手 Lampstage 统筹与验收

准备日期：2026-11-05，Asia/Shanghai。用户原话：“准备交接资料 我想把你的工作交接给hermes agent 但还是要做好任务可能会随时接回来的可能性”。本文件是统筹角色的接管入口，不建立新PRD。准备、用户发送、Hermes接单、真实业务验收是四种不同状态；本次实际接单已记录在[HERMES-ACCEPTANCE](coordination/HERMES-ACCEPTANCE.md)和[协调断点](coordination/current.json)，稳定session ID不可得时按unknown记录。

## 1. 你接手什么

你接手需求理解、产品方向、优先级、准备工单、独立审查、最终验收、全局状态维护，以及随时可交还Codex的项目记忆。OpenCode仍是现有总工单业务代码/测试/集成/本地收尾的唯一写入者，WorkBuddy负责用户转交的宿主执行。接手统筹不自动取得业务代写、生产发布、数据库迁移、新付费或代发消息的权限。

用户要求：“这次任务也是我来发 以后都是我来发 你整理好了 给我就行”。向OpenCode、WorkBuddy及其他执行对话的新工单只准备给用户，不自动发送、后台启动或自行更换执行人。执行者已有主动回报许可仍保留；你没有Codex消息工具或共享聊天时，接收本地脱敏报告或用户转来的回执，不能假装已收消息。无新事实不互发确认。

原Codex统筹对话`01a18812-e080-7762-af86-076dbd40a3ff`保留为接回入口。不要删其资料、旧断点或备份。Hermes接单后Codex转待接回；用户要求接回即执行第8节，不要求重讲项目或重批同一范围。

## 2. 正确工作区与阅读顺序

| 项目 | 当前坐标 |
|---|---|
| 当前真实目录 | `C:/Users/boss0/Desktop/05-项目文件夹/网站制作/lamp-saas-mvp-next` |
| 分支 | `codex/opencode-longrun-20261104` |
| 本次最终核实HEAD | `1585930683db5590830a26b23d785e3ee360d4b1`（准备起点2882dd7；期间OpenCode新增文档提交） |
| 交接前Git状态 | 160个逐文件改动/未跟踪项，暂存0；不是完整ignored资产数量；本轮治理会增加文档项 |
| 私有仓库 | `https://github.com/boss007jie-ui/lampstage` |
| 已推迁移基线 | `migration/safe-handoff-20261102` / `6b4c2f4eaaa76449a13da6c749cd6f07bfc66b6c` |
| 当前代码同步限制 | 最新longrun成果含未推提交及未提交文件，不能仅clone迁移分支当作最新成果 |

旧同级`lamp-saas-mvp`保留迁移现场，Codex界面可能仍指它；不在那里开发。Temp审查副本也不是当前工作区。此交接默认Hermes能读本机目录；若在另一设备，先按[RECOVERY](RECOVERY.md)和外部备份清单恢复验证，映射新路径，再接续；不能直接覆盖旧worktree的Git指针。

按顺序读取：

1. 本文件、[协调断点](coordination/current.json)、[切换日志](coordination/journal.jsonl)。
2. [AGENTS](../AGENTS.md)、[角色表](THREAD-COORDINATION.md)、[方向守则](../PROJECT_GUARDRAILS.md)。本次角色变更在角色表顶部；下面旧Codex ID仍是历史/回退身份。
3. [PROJECT_CARD](../PROJECT_CARD.md)、[主PRD](product/2026-10-21-lampstage-platform-prd.md)、[架构入口](SPEC.md)、[决定](../DECISIONS.md)。
4. [STATUS](STATUS.md)、[根HANDOFF](../HANDOFF.md)、[当前独立验收](opencode/2026-11-04/ORCHESTRATOR-D-ACCEPTANCE.md)顶部。
5. 本次先读[WorkBuddy完整D2指令](opencode/2026-11-04/D2-WORKBUDDY-HANDOFF.md)；工程只续[原工单](../tasks/2026-11-04-opencode-acceptance-rework.md)顶部尚未关闭项，按疑点追历史，不整套重审。

## 3. 产品方向与当前最重要的结果

Lampstage面向电商视频，建设自己的视频生产Skill，以WorkBuddy专家为创作入口、网站/API/worker为执行管理。核心是参考片复刻和受控换人物/场景/商品、同片复用、无参考时围绕真实商品自主策划制作。不是灯具专用工具，也不是新建一个“专家生成器”。新短剧专家是独立项目，仅复用平台，不能改变或污染本专家的计划、预算、素材、凭据和功能。

用户最关心“专家这一系列skill到底能不能用”。当前先实测服装参考片**看得见的动作、顺序与剪辑**，不是补造源片未展示的连续穿衣过程。上一轮把全部工程补缺绑在实测之前，拖慢了核心结果，已纠正。真正重试恢复、构建和工作区整理仍要做，但不作为本次不启用重试的单次客户调用的全部前置。不承诺几小时必出合格视频，不用测试累计数量代替真实结果。

技术架构：`apps/web/`为Next14/TypeScript/Prisma/PostgreSQL；`video-production-director/`为自有Skill/契约/适配；`workbuddy-expert/`为专家/宿主。此次客户实际链路是`lampstage_customer_mcp.execute → CustomerCalls → CallCore → NativeTransport`，67文件包不含通用Skill LampstageAdapter。生产是腾讯云香港Compose的db/web/worker/Caddy，域名`https://lampstage.com`；Vercel已退役。

## 4. 已做与未做，要分层验收

| 事项 | 最近可核事实 | 下一动作/限制 |
|---|---|---|
| 账号池删除及双ID | 已上线；用户确认亲自删除验收通过，平台/第三方ID可搜 | 不重新删除账号作演示，不把用户回报冒充自己操作 |
| 5–15秒、输出容差、诊断UI | 已有生产发布与验收证据；新请求5..15整数，输出目标±1秒含边界、有效竖屏、完整解码 | 不把技术门合格当动作合格；未重查今日生产 |
| 三条旧6秒结果 | 技术已恢复；用户拒收，候选2相对较好但动作仍不合格 | 不再作为可交付候选，不无授权重生成 |
| 新服装实测准备A | 67文件包/manifest一致、独立运行validator exit0、两段plan_review=pass；WorkBuddy已真实认证并完成一次guide上传，随后按原参数两次prepare均在报价前返回`invalid_request` | 无submit、无生成、无quote/request_sha，预算未消耗，seg-2未触碰；最可能为`internal_test`标准报价配置缺失但服务端码未暴露。不得再重跑本次prepare；本阶段不修改Lampstage Token体系，继续本地功能实现 |
| 通用adapter非法payload | 原反向旁路rejected/operation_mismatch、transport=0，专项9/9 | 已关闭且源码未变则复用证据，不重开原缺口 |
| 失败时间保护 | 独立时间矩阵已通过；过期/未来/intent前证据走保守状态 | 不放宽unknown、read_error或完成后收取失败的合同 |
| 真正processor跨进程retry | 真实路径仍`direct_state_conflict`；claim-only恢复不等于processor恢复 | OpenCode继续原B项；`.codex-tmp/processor-retry-debug.log`是失败证据，不能改写通过 |
| 网站formal候选 | 旧输入仍1482af3c…，当前store为5d12c52e…，需刷新源码/manifest | 精确policy离线范围已批，不再等待同一审批；未授权生产 |
| C0/C5成果处置 | 旧1600清单/176项全retain_for_review仍未完成实际处置；73候选审查、101本地、2受限去向已定 | 继续内容审查/依赖收齐/选择性本地提交；不`git add .`、不删未知成果；旧普通副本含私密授权别名只核路径，别打开正文或分发 |
| 通用专家/商业发行 | 私有候选可做当前受控实测；全产品商业验收未完成 | 动作真实通过后再沉淀可复用能力；不能用局部通过宣布全产品完成 |

本次准备期间新增[OpenCode D2执行报告](opencode/2026-11-04/D2-EXECUTION-RESULT.md)（11-05 11:07），11:10由OpenCode提交`1585930`，只涉及D2文件、新报告与NEXT-ACTION-D三份文档，无业务代码变化。该文件随后追加了WorkBuddy原生宿主的最终实测：guide只上传一次且SHA一致；prepare按原参数尝试两次，均在报价前`invalid_request`，无quote/request_sha、submit或生成，预算未消耗。OpenCode“无customer MCP”的早段与WorkBuddy最终回执分开记，不把前者当平台失败，也不再重复prepare。最可能的`internal_test`/标准报价配置问题保持为未获服务端错误码确认的推断；用户已决定不改Token体系，先记录第三方消耗并继续本地功能实现。新NEXT-ACTION-D第3条仍写policy待批准，不能覆盖已给的精确离线输入范围批准；生产构建/部署权限未增加，两者分开。

最后有证据的生产版本（2026-11-02记录）为`20261102-duration-diagnostics-01`，源码`142f7280aaf0ff7984d27c70727e327cdcf9a061`。以STATUS中发布收据为证；本交接未登录服务器核今日状态。线上`bounded_retry@1`最多3次，`@2`的3+5是尚未验收/发布候选，本次服装均不使用。

供应商失败信息的观测时间/安全原因码及后台中文解释等仍有未上线候选，详见STATUS与原工单；不要把当前longrun提交当生产版本。既有lint有3处错误（sampler.ts、repository.ts、desktop-auth/contracts.ts），不能说全量lint通过，也不顺手扩大此次统筹交接范围。

## 5. 服装实测冻结范围与准确下一步

不要重写D2，直接使用[当前D2文件](opencode/2026-11-04/D2-WORKBUDDY-HANDOFF.md)，本次核SHA为`8464929fbe24a6f5159628b7aa38f1a28a6e5556214c90fc2eee6b550f24ef20`。有新差异先查来源，不覆盖回旧版。

- 项目：`workbuddy-expert/projects/kids-clothing-source-visible-test-20261103`；本地project=`project-6e5ad373465f46a9bd987c71d8f9d060`，revision=`revision-02b33c16f36e47b8923f04b41d465315`。
- 原授权总20 LampStage Token、每段最多10；先seg-1 6秒至多一次，真实技术/动作/人物商品/剪辑/末态合格才seg-2 5秒至多一次。无自动重试，`delivery_policy`省略，unknown只查原ID。换统筹不重置次数、预算或请求。
- 稳定ID：`kids-source-visible-20261103-seg-1-v1`、`kids-source-visible-20261103-seg-2-v1`。先核原请求及新回执，不能把“此聊天没有新回报”当作外部肯定未执行。
- 三段输入用户已完整看完；声音unknown/本次非必需，不重问听音或三段观看，不借本次例外关全局QA。不将输入已看完写成输出动作通过。
- guide优先复用已核同SHA真实ID，确无可用ID时按D2的原批准范围，每必要guide至多上传一次；结果未知不重传。六参考顺序、prompt和guide SHA均在D2/pending文件，禁止改prompt、拼假ID或批量重传。
- `tz-huaping`独立Pilot的ID `cmw08u2v800s7o015twlc4wcz`、10总/每段5及仅prepare许可不能挪到本项目。
- 候选`0.12.2-vrd-dev.1`，private_review/non_distributable；ZIP SHA `53413fb3715746d42e751ec35b2cdf4c8a056ecb044b289bea1959a0a7b8c3ca`，manifest SHA `39030e2ae3c361fa07c3171d81119b7886360a3998e2320da970ad48ceaf97ff`，67成员。独立目录`.codex-tmp/orchestrator-a-acceptance-20261104T215856/verified-package/lampstage-creative-expert`，未覆盖现用专家。
- 当前客户合同要求quote为正整数、unit=platform_credits、billing_mode=standard。若真实prepare拒绝0/internal_test报价，记录准确错误与停止位置，由实现者核合同和线上实际模式；不绕过门禁、不改旧入口或把它叫免费。

Hermes接单后的业务协调动作是：按最新D2报告对账并保留原ID/文件SHA；本次provider prepare已确定性失败两次，不再重传或重跑，不把无quote写成费用为零。保留第三方调用记录，继续已经授权的本地功能实现；未来若平台条件恢复，仍须由用户手动发送新的执行任务，再按原授权核报价、submit和逐事件动作证据。没有真实输出就不做内容接受结论，不消耗seg-2凑整片。

## 6. 本机核验与启动注意

接单可以先安全执行以下只读命令，记录实际结果与时间；不为文档交接重跑全量测试：

```powershell
Set-Location -LiteralPath 'C:/Users/boss0/Desktop/05-项目文件夹/网站制作/lamp-saas-mvp-next'
git status --short --branch
git rev-parse HEAD
git diff --name-only
git diff --cached --name-only
git worktree list --porcelain
git stash list --format='%gd %H'
Get-FileHash -Algorithm SHA256 -LiteralPath 'docs/opencode/2026-11-04/D2-WORKBUDDY-HANDOFF.md'
```

原生工具参考：Node22、Python3.14、FFmpeg/FFprobe8、PostgreSQL/Prisma，详见RECOVERY。统筹不用先启动网站。已有依赖能用则复用；新电脑安装先核官方来源/锁文件与隔离配置，网站依赖在`apps/web`下按RECOVERY安装。不要为“看看是否正常”启动本地launcher或worker，它们可能连库/恢复旧任务。文档不需要密钥；实际凭据只由用户在宿主原生安全字段配置，不读env/认证/memory，不从聊天索取明文。

需要验证业务新改动时，按原实施卡运行相关检查：网站`npm.cmd run typecheck:formal`及对应第一方测试；Skill离线`python -B -m unittest discover -s tests -q`；专家本次plan验证准确命令在D2。`package.json`没有通用`typecheck`/`video:test`脚本时不能假称跑过；不默认所有测试都离线，不为了验收触发供应商。

## 7. 接单与持续留断点

统一写[coordination/current.json](coordination/current.json)，追加[journal.jsonl](coordination/journal.jsonl)，详细任务报告仍沿用原路径；不再建第二套STATUS/PRD。`current.json`只是负责人记录，不是分布式锁，也不能证明别的进程已停。

1. 用户把此资料发给你后，先读当前记录。当前为`prepared_awaiting_hermes_acceptance`、active_coordinator为空，表示此准备结束后Codex不继续主动写统筹文件；尚无Hermes实际接单证据。
2. 核真实目录/HEAD/差异/最新回执及是否已有统筹在写。若快照较新，不回滚到2882dd7；记录新锚点与来源。只读进程名/PID不能证明任务空闲；不读取可能含秘密的命令行或杀未知进程。
3. 同意范围后，直接写`docs/coordination/HERMES-ACCEPTANCE.md`，写真实宿主/session（拿不到就unknown）、实际HEAD、已读文件、接续任务及未核事实；把current更新为`hermes_active`、active_coordinator=`hermes`、previous_coordinator=`codex`，revision递增并更新checkpoint_at。追加接单事件。用户已经授权接手，不再求同一许可；不能在未执行前填接单或验收成功。
4. 每个有意义动作后更新当前状态：目标、任务所有者、意图、文件/commit/SHA、实际检查/退出码/日志、剩余事项、唯一下一步。跨步写入之前先记意图，完成后记实际结果；不等整单结束，不按分钟空刷心跳。
5. 用户手动派发状态写清`prepared/user_sent/accepted/delivered/verified`；缺回执为unknown。新的外部动作在真实调用前追加[external-intents.jsonl](coordination/external-intents.jsonl)：步骤、执行宿主、稳定请求ID、项目/段、原授权范围、非敏感输入/quote SHA、调用次数、已知真实任务ID；调用后追加脱敏回执及confirmed/failed/unknown。实际调用仍由各原执行人完成，Hermes只记收到的证据，缺工具不能假装远端已同步。
6. 日志不存凭据、原始响应、签名下载URL、私密授权正文、账本或用户私人内容。预算只经受支持工具的脱敏投影；需要依据时引用授权路径，不复制正文。中断后intent可能已实际发生，按unknown核原ID，不能重投。
7. 每次阶段交付同时提供当前HEAD、未提交/ignored重要依赖、相关指纹、验证、外部调用与唯一下一步；在仓库外做增量可恢复副本并核SHA。仅选本次安全文件，不`git add .`、整目录打包私密数据或无限重复全备份。

## 8. 随时交回Codex（失败/半完成/成功后均适用）

用户通知“接回”即已授权同一统筹范围，不需等Hermes最终报告，也不自动扩大到业务代写。Codex先只读执行：

1. 读本文件、current、journal、external-intents、Hermes实际接单/报告与STATUS；保留现有对话及全部旧锚点。
2. 核Hermes/OpenCode/WorkBuddy会话及相关执行是否还活跃；模型报错不等于进程或视频任务停了。能联系/核实则核，不能确定时只读，不自动杀进程、不双写相同文件。真正无法确定的并行写入须向用户说明具体冲突，独立只读工作继续。
3. 保存中断现场到新的仓库外选择性副本；比较交接基线、本次最后有效断点、当前磁盘三者。核HEAD、staged/unstaged/untracked、必要ignored依赖、半写文件、检查后的源码是否又变。已记录本轮并行变化2882dd7→1585930，不将别的执行者提交误当自己完成或覆盖回旧HEAD。只做增量补缺，不回到旧master或重建整个项目。
4. 将工作逐项分为未开始、实现待验证、检查已过且源码未变、提交待验收、外部结果unknown、真实阻塞。原实证且未变的结果直接复用；unknown外部调用只查原ID，不重传/重新prepare/重提交/生成/扣款。
5. 确认唯一统筹写入权后，current改为`codex_active`、previous_coordinator=`hermes`、revision递增、记录真实接回时间和新基线；journal追加接回事件，更新角色表/STATUS/根HANDOFF的当前入口。保留Hermes历史，不伪造其“正常退出”。
6. 给用户报告“已完成到哪里、剩哪一步、原调用是否unknown”，继续同一优先级。具体执行任务仍由用户发送；不重问预算、观看/音频或已批准policy，不用全面重新审计拖住专家实测。

成功结束也要保留这些文件和原回执；此机制降低中断损失，不保证聊天能实时同步或断电前一定来得及记最后一步。

## 9. 备份、证据与不能做的事

本轮选择性交接保全在`C:/Users/boss0/Lampstage-Migration/hermes-coordinator-20261105T110151`：before为15份原治理文档，after为交付后的治理与协调文件，evidence为安全元数据/指纹/验证；`manifest.json`记录逐项大小与SHA。该副本不是完整代码/媒体/数据库迁移包，也没有自动推GitHub。

历史完整迁移入口：`C:/Users/boss0/Lampstage-Migration/lampstage-20261102-175123`，按RECOVERY的资产分类及安全恢复规则使用，原始快照可能含私人数据，不能上传公开位置。最近代码/私有候选锚点为`continuity-a-20261104T215856`（同父目录），含已核ZIP/manifest及增量bundle，bundle需要58f0ad4基线；原`continuity-post-d-20261104T141347`需要9977763基线。按原bundle依赖/manifest恢复，不把增量bundle当完整仓库。

本轮只准备统筹文件，未启动业务实现、平台生成、生产/数据库操作、push或部署。未读取真实密钥、授权正文、账本或memory；未触碰受限Hypit源码。不得为“复刻”阅读或复制`vendor/hypit/node_modules/@hypit/**`、`vendor/hypit/packages/**`。不删除/覆盖未知成果，不reset --hard、clean -fd、force push，不把私有dev包当商用发行。

## 10. 接手后应给用户什么

给一份简短中文回执：实际工作区/HEAD、是否接单、已完成/未完成、是否有新实测回执、唯一下一步和是否需用户转发现成D2。不输出一大堆新名词/审核轮次，不报没有依据的完成时间。只对确有缺失且影响下一步的信息提问；授权内安全工作继续自主推进。
