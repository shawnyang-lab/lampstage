# Lampstage 新窗口交接

更新：2026-11-02。**当前任务为无损迁移，业务开发暂停；新设备先完成 [RECOVERY](docs/RECOVERY.md) 验证。**本文件是唯一交接摘要；实时进度与发布标识只维护在 [docs/STATUS.md](docs/STATUS.md)，不要复制成多份状态。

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

## E. 当前任务与下一步

当前只做迁移与恢复。迁移分支 `migration/safe-handoff-20261102` 基于已发布集成文档 b24713e，生产运行源码为142f728；旧master=3a4fa77，GitHub master=8363348，均保持原位。

旧电脑外部备份为 `C:\Users\boss0\Lampstage-Migration\lampstage-20261102-175123`，含20个来源根、5个第一方/历史仓库bundle、原始Git元数据与未提交快照、媒体和本地数据库；具体覆盖与限制看备份 audit/backup-verification.json。凭据被明确排除，必须安全另转；不能只clone便宣称全部资产已迁移。一个旧Linux worktree的未提交现场不可访问，只有已保存commit/元数据。

先在新电脑恢复工具、资产和本地隔离配置，再运行依赖安装、formal类型检查、相关离线回归及Skill测试，出具恢复报告。完成后第一项业务工作是WorkBuddy Skill无付费readiness；网站新@2重试（A,A,A,B,B,B,B,B）和持久告警候选另恢复至独立工作区，重新完成测试与审查，不自动部署。三旧片语义与整片审核、真实Provider/Pilot及商业验收仍待。
请求范围 5–15 秒与输出容差 ±1 秒独立；历史 4 秒只保留读取/恢复兼容。当前发布不扩展重试次数或改变计费。不要直接合入旧候选 `077bd8e`、`e3ad496`；已知依赖闭包/混合范围问题见状态与对应实施卡。

## F. 风险和停止条件

- 专家恢复验收应直接读交接的白名单媒体与清单；`vrd_recover_video`/`vrd_download_video` 会写本地记录或预算，不能拿来冒充只读检查。
- 原片和平台派生片因补边存在不同 SHA，逐层核对来源链，不能要求两者字节相同。
- 供应商真实账单未知；平台 no_charge 不是供应商零费用。旧测试、lint 与缺失脚本如实记录。
- 遇到不可逆数据操作、超出授权的付费/发布、重大业务取舍或来源许可不清时停下说明；其他安全工作继续。旧版本角色、暂停、4/5/6/8 时长限制和 ±0.5 门槛属于历史，不恢复。

## G. 交付与长期记忆

普通任务只更新相关状态，重要决定落盘；里程碑做归档和交接检查。[维护协议](docs/maintenance/CONTEXT_MAINTENANCE.md)定义唯一事实来源、状态和任务末尾检查。旧交接完整保全于 [原文归档](docs/archive/context-governance-2026-11-02/HANDOFF.md)，有哈希可恢复，不需要新窗口全文阅读。

## H. 可复制的新窗口启动指令

```text
你接任 Lampstage 迁移恢复与统筹。先读 AGENTS.md、PROJECT_CARD.md、docs/STATUS.md、HANDOFF.md、docs/RECOVERY.md、PROJECT_GUARDRAILS.md 和 docs/THREAD-COORDINATION.md。当前是迁移阶段，业务开发暂停。核对migration/safe-handoff-20261102分支和外部交付收据的commit，先验证备份SHA、恢复依赖与非生产配置、核对离线测试和历史工作区可恢复性；凭据只通过安全存储/原生输入恢复，绝不索要聊天明文。区分仓库同步、资产转移、新电脑实机验收；完成恢复验证后再推进WorkBuddy无付费readiness，并在独立分支接续@2重试/管理告警候选。保护原工作区，不清理、不覆盖远程、不改生产、不新增付费或重投旧任务。
```
