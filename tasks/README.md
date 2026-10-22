# tasks/ — SPEC 任务区

## 阅读入口（2026-10-20 整理）

[项目文档索引](../项目文档索引.md)提供当前状态与用途导航，[分类文档清单](../docs/README.md)列出本次盘点范围内的任务和报告。本目录任务的旧状态、旧授权及执行记录保留；最新暂停要求优先，不能从历史 `[执行中]` 推出应立即继续。

**派单制度（2026-10-22 起）**：统管（Claude）写工单 → 执行者（WorkBuddy）照单执行 → 统管用 `node scripts/wo.mjs check` 验收。入口：[工单看板](wo/BOARD.md)、[执行者守则](wo/EXECUTOR.md)、[错题本](wo/LESSONS.md)、[工单模板](wo/_TEMPLATE.md)。

**最新交接（2026-10-22）：[交还原执行 agent](2026-10-22-HANDOFF-TO-EXECUTOR.md)。接手先读它。**

| 主题 | SPEC |
| --- | --- |
| **2026-10-21 商业化下一阶段**（总 PRD：[platform-prd](../docs/product/2026-10-21-lampstage-platform-prd.md)） | [S0 版本基线](2026-10-21-release-baseline-spec.md)、[S1 API Key](2026-10-21-api-key-management.md)（待验收）、[S2 号池](2026-10-21-runninghub-account-pool-spec.md)、[S3 直连去 Hypit](2026-10-21-video-direct-backend-spec.md)、[S4 成本记录（暂不定价）](2026-10-21-video-billing-spec.md)、[S5 视觉协同](2026-10-21-visual-refresh-coordination-spec.md)、[S6 供应商隐藏](2026-10-21-vendor-concealment-spec.md)（待验收）、[生产只读核对（WorkBuddy）](2026-10-21-prod-readonly-baseline-workbuddy.md) |
| 本次文档整理 | [2026-10-20-markdown-organization](2026-10-20-markdown-organization.md) |
| 桌面开发资料打包 | [交接包](LAMP-AGENT-HANDOFF-PACKAGE-2026-10-20.md) |
| 接手说明与私有仓库 | [GitHub 交接](LAMP-AGENT-GITHUB-HANDOFF-2026-10-20.md) |
| 视频专项适配资料 | [视频工作流交接](LAMP-AGENT-VIDEO-HANDOFF-2026-10-20.md) |
| WorkBuddy 失败对照与修复 | [成功回归修复](2026-10-19-workbuddy-success-regression-repair.md)；结果见[视频专题](../docs/workbuddy-video-replication/README.md)，当前暂停 |
| 视频链路总体恢复规格 | [整体恢复 SPEC](2026-10-18-video-workflow-recovery-spec.md)；历史设计范围，不等于本轮已验收 |

## 既定流程

本目录是 Hermes(总控)派给 Codex 的任务规格(SPEC)。
- 命名:<任务编号>.md(如 LAMP-C5-verify.md),编号=前缀(LAMP)-角色(C执行/R调查)-序号。
- 流程:Hermes 写 SPEC → Codex 读并执行 → Codex 在 SPEC 末尾追加"## 执行记录"(做了什么/改了哪些文件/验证结果/是否需用户拍板)→ Hermes 验收。
- 红线:SPEC 不写密钥值;合并/发版/删除/部署生产等不可逆动作必须用户确认。
- 状态:SPEC 顶部标 [待执行]/[执行中]/[待验收]/[已完成]。
