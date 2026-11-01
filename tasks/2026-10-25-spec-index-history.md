# 历史快照：SPEC索引整理前原文

保存日期：2026-10-25。仅供追溯，当前入口为[SPEC导航](README.md)。下方旧负责人、状态和执行流程不能覆盖当前实施卡。

---

# tasks/ — SPEC 任务区

## 窗口分工（2026-10-25）

[五窗口分工与首轮任务](2026-10-25-chat-responsibilities.md)已明确负责聊天、A01–D01检查任务、独占报告和后续修改边界。5个窗口已更名置顶，4个执行窗口已开始检查，状态统一见[TASKS](../TASKS.md)。WorkBuddy由用户手动对接，本统筹准备唯一转交材料。

## 商业核心优先（2026-10-25 用户确认）

[平台PRD §0](../docs/product/2026-10-21-lampstage-platform-prd.md)已明确参考视频复刻及人物/场景/产品可控调整为首要商业能力。[最新盘点](2026-10-25-commercial-replication-status.md)包含再造工程真实试片拒收、宿主安装阻塞和来源/成本缺口；[TASKS](../TASKS.md)以G00/G06为核心P0，S0–S6继续作为支撑规格。文档更新不自动授权生产或付费操作。

## 全局入口（2026-10-25）

先看[全局总览](../项目文档索引.md)、[优先级及规格缺口](../TASKS.md)与[决策记录](../DECISIONS.md)。本聊天「Lampstage｜全项目统筹」负责全局；下列10-25单次直连仍是专项证据，不能代替专家质量、网站支付或Agent整体验收。详见[接管记录](2026-10-25-global-takeover.md)。

## 最新入口（2026-10-25）

最新准备：[真实环境只读核验与部署验收](2026-10-25-direct-environment-readonly-plan.md) → [现场清单、SQL 与回执模板](../docs/deployment/2026-10-25-direct-readonly-and-acceptance.md)。明确缺少的现场证据、非付费写入和付费授权边界；材料已准备，现场尚未执行。

最新执行：[真实映射、直连生产工厂与 readiness](2026-10-25-direct-production-factory.md)。当前公开输入定义已核实，单次调用生产端口与独立就绪门禁已连接；默认关闭，未部署、未付费。下列未装配描述为前轮历史。

最新执行：[WO-003 合入与直连/号池离线接线](2026-10-25-direct-pool-offline-wiring.md)，待验收。导航已实际合入当前工作目录；离线持久链路和恢复测试已补，真实工厂/应用映射仍关闭，未部署。下方“尚未合入”为前一轮快照。

最新执行：[WO-002 对话框修复与 WO-003 合入检查](2026-10-25-wo-ui-recovery.md)，待验收。失败对话框修复及回归通过；WO-003 可合入的最小补丁已准备，尚未实际合入/部署。

最新执行：[默认视频并发 5 与契约对齐](2026-10-25-contract-alignment.md)。用户已确认 5 正确；P0 的并发回归判断已更正，本轮并发及接口/模板契约复验通过，状态待验收。尚未部署。

P0 已按用户授权执行，结果见[版本现场与测试环境恢复](2026-10-25-p0-recovery.md)。保全原有成果，恢复验证环境，并列出仍未通过的业务/契约检查。

用户已要求 Codex 接回统筹。先读[接管盘点与工作计划](2026-10-25-codex-takeover-plan.md)：包含当前 S0–S6/WO-001–003 状态、版本差异、本机验证结果和下一批工作顺序。下方 10-22 派单制及旧交接保留为历史；其中“统管为 Claude”和部分待执行/合并状态不再作为当前分工与版本事实。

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
