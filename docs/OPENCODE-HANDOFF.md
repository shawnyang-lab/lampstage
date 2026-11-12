# OpenCode 接管入口

2026-11-05：用户另要求把**统筹职责**交Hermes；当前接管准备见[Hermes入口](HERMES-HANDOFF.md)和[协调断点](coordination/current.json)。OpenCode仍是下列总工单业务实现唯一写入者，不因统筹切换重跑整单或接管全局治理。所有新工单仍由用户发送；Hermes尚无实际接单回执，不假装消息已转交。

更新：2026-11-04。用户要求核PRD与工期后的当前入口是[原工单顶部A/B优先级](../tasks/2026-11-04-opencode-acceptance-rework.md)：先交可运行的一次服装实测入口，再分别验收工程收尾。产品PRD不变，D验收事实保留，未修通用项不自动通过；不再把整单未完作为A不可交付的理由。

任务仍由用户发送，统筹不代发/后台启动。实际分支 `codex/opencode-longrun-20261104` / HEAD `1585930683db5590830a26b23d785e3ee360d4b1`（11-05三份文档提交，原业务验收锚点2882dd7）。原三执行对话维持业务源码只读；统筹当前[D2完整接续指令](opencode/2026-11-04/D2-WORKBUDDY-HANDOFF.md)已完成本地验收，可由用户交WorkBuddy执行宿主实测，不使用旧staging指令。业务实现仍由OpenCode唯一写入。

最新独立复核确认：原payload反例已rejected/transport=0、适配器9/9，manifest解析与67文件SHA通过；独立解包运行validator及两段plan_review通过，统筹补齐D2并做16项无凭据参数演练。真正processor retry恢复仍direct_state_conflict、C0/C5清单仍旧，候选源码输入仍待刷新；这些B项独立继续，不阻断A。精确policy离线范围已批准，不再等待，不等于生产许可。详见[D验收当前结论](opencode/2026-11-04/ORCHESTRATOR-D-ACCEPTANCE.md)。

## 先读与定位

1. 根 `AGENTS.md`、`PROJECT_CARD.md`、`PROJECT_GUARDRAILS.md`。
2. [角色表](THREAD-COORDINATION.md)、[当前状态](STATUS.md)、[根交接](../HANDOFF.md)。先确认实际所有者和写入范围。
3. [主PRD](product/2026-10-21-lampstage-platform-prd.md)、[架构入口](SPEC.md)、[决定](../DECISIONS.md)；按实际工单再读历史。

当前活跃工作区：`C:/Users/boss0/Desktop/05-项目文件夹/网站制作/lamp-saas-mvp-next`，实际分支/HEAD见顶部；原next-phase/6b4c2f4是来源基线。复用现有linked worktree及分支，不重建、不新建嵌套worktree。注册项目可能仍指旧lamp-saas-mvp，不在那里开发；未提交成果保持原位，不清理或覆盖。

Temp 下 `lampstage-opencode-pilot-20261103T230215/audit-snapshot` 是历史只读试跑副本，权限只允许固定检查和 outputs；不是本轮源码，须在 OpenCode 中切换到上面的真实项目。

私有仓库 https://github.com/boss007jie-ui/lampstage ，迁移分支 `migration/safe-handoff-20261102`；跨设备恢复按[RECOVERY](RECOVERY.md)另做，不用Git拉取成功代替全部资产转移。本机已获“备份后继续工作”授权，历史文档里的迁移暂停不覆盖后续用户指令。

## 项目与当前关键事实

Lampstage围绕电商视频建设自有制作Skill、WorkBuddy专家入口和可靠平台，包含参考复刻、受控修改、同片复用、自主策划。生产是腾讯云香港Compose，禁止用历史Vercel流程操作。网站账号软删除/双ID、5–15秒、技术容差与诊断UI已有上线记录；实际内容、商业验收与通用专家能力按STATUS逐项判断。

当前优先实测是服装参考片可见动作、顺序及剪辑复刻。用户已确认三段输入画面全长观看，声音为本次非目标，保留 unknown；不能重问听音或虚构 pass。总20 Token、每段10、6秒＋5秒各至多一次、顺序执行、前段技术/动作/末态合格才后段、无自动重试；新候选尚未产生。原具体授权不因更换宿主失效，但正确已认证客户工具、有效项目授权记录及真实输入/包/权利前置必须满足；不满足时交具体 WorkBuddy 接续材料并继续其他独立任务，不提取密钥或拼替代 HTTP 绕过。另一 tz-huaping Pilot 的10/5与仅一次 prepare 许可不能混用。

新专家已交本地输入接续及两条计划审核，新 Skill 已交最终独立复核；本地 validator 通过不代表 WorkBuddy 已加载新代码。客户 prepare 工具/guide 远端接线、正式 quote/request_sha256 仍待真实宿主核。Codex 当前工具缺失不等于 WorkBuddy 故障。本轮本地接续由 OpenCode 按总工单 T3 接收，不使用旧 create/prepare/render 链替代真实客户工具。

## 本轮人工启动与交付

在 OpenCode 打开真实 `lamp-saas-mvp-next` 项目，使用 Build agent 和现有已可用的 OpenAI 订阅模型，由用户发送：

```text
先读主PRD和 tasks/2026-11-04-opencode-acceptance-rework.md 顶部A/B优先级。从58f0ad4后的实际成果继续，不重做R/C或已经通过的检查。
先完成A：复用当前候选/冻结输入，修真实manifest、收齐客户运行必需模块，补可执行加载/guide/prepare/单次submit/原ID恢复/前段审片后段的准确参数，做一次合成演练，独立交统筹。按约1–2小时本地工作量安排，启动90分钟给阶段结果/具体阻塞；不要等B全部完成才交A。
B中通用适配器/未发布retry@2/构建刷新/全工作区处置继续独立完成，状态如实写未完。原费用/凭据/生产/未知不重投/内容审核边界不变；本轮OpenCode不实际平台调用或覆盖现用专家，真实WorkBuddy由用户手动发送。
```

工单顶部D1–D4已逐项列本次剩余缺口、复现与验收条件，C0–C5和R0–R7只作原范围与历史。新记录增量写现有rework目录，交D-REPORT和唯一NEXT-ACTION；旧报告/断点保留，不能把未完成项或真实调用写为完成。用户仅需发送一次，同任务内自主继续。

## 随时退回 Codex 或其他宿主

用户明确要求这次及以后任何任务都能接回，不以 OpenCode 当前可用为长期前提。执行者从每个小步骤开始保存意图/原版本/差异/实际检查和唯一下一步，外部调用先留intent；详细按[接回规约](maintenance/CONTEXT_MAINTENANCE.md#6-执行中断与随时接回长期规则)。本轮接回锚点 `.codex-tmp/opencode-longrun-20261104/recovery-anchor.json`，同目录 `NEXT-ACTION.md` 是无需本聊天即可接续的入口；仓库外基线位置记录在锚点中，后续小阶段快照不能覆盖旧版。

首轮原锚点与NEXT-ACTION保留历史；**当前接续以D验收与工单顶部58f0ad4续工入口为准**。48文件及D增量bundle已仓库外保全，见验收；C0别名排除/C5实际处置仍未完成。已过时间矩阵/formal/未变包等有效证据沿用。没有新生产或真实生成，当前宿主指令不可直接发送。

尚未开工也先核最新实际成果，不照旧T0重做；中途失败先保全并核半写/未记账差异，已有检查只对未变化源码有效；当前成功也要留最终可恢复交付供以后继续。没有最终报告/最新断点不代表成果丢失，接回者用基线、实际文件和原生日志重建；外部调用可能已发生时先查原ID，不重新消费。模型报错不证明原进程已停，确认唯一写入者后再按用户指派续接。统筹只准备材料，任务仍由用户手动发送。

## 两轮只读试跑证据（历史）

[试跑工单](../tasks/2026-11-03-opencode-pilot-acceptance.md)记录本机CLI版本、模型、明确边界、实际进程和验收要求。详细可直接提交的首轮提示在：

`C:/Users/boss0/AppData/Local/Temp/lampstage-opencode-pilot-20261103T230215/audit-snapshot/HANDOFF-OPENCODE.md`

当时使用只读白名单审查副本，源文件清单/SHA在同目录 `snapshot-manifest.json`；只写副本 `outputs/`。首轮原生 session `ses_e5e071a53ffeQiLrHzgA58NBPL` 运行24.5分钟、162事件、进程 exit0；如实报告副本漏依赖，统筹补4个原字节文件并保留首轮日志。用户随后自行发起接续，`outputs/RESUME-VERIFICATION.md` 及原生日志已读核：专家131运行（130通过、1因 Windows 符号链接权限跳过）、Skill76/76、validator exit0/errors=[]/generation_authorized=false、186源文件/7交付文件/16 ZIP成员一致。接收摘要保存在 `.codex-tmp/opencode-longrun-20261104/orchestrator-backup/opencode-resume-evidence-summary.json`。临时副本不是安装包或完整备份，不上传 GitHub。

## 自主执行与权限

本总工单范围的所有权已由用户明确更换；启动后先保全脏现场，再最小实现、专项验证、独立 diff 自审、checkpoint 和自动推进。缺外部工具/真实输出不结束整轮，交明确阻塞和下一动作；已有具体预算/视觉反馈不重复申请。没有 Codex 跨聊天工具时，以可恢复文件、真实命令/退出码和最终报告回交，不能伪造主动消息已送达。后续新任务仍由用户发送，统筹验收后再整理。

只允许总工单范围内的选择性本地提交，不 push、不改 master；生产、schema/迁移、未知成果删除和原预算外付费不因长任务新增授权。不读取凭据/私密授权正文/旧账本/memory，不触碰受限 Hypit。

认证使用OpenCode原生OpenAI OAuth入口；不在聊天输入密钥，不读取认证文件或将其打包。一次完整执行与同session接续成功，只能证明对应时点的有限可用性，不能承诺长期稳定或未来额度。
