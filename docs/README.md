# 项目 Markdown 分类清单

## 产品与开发的当前入口

- [主PRD](product/2026-10-21-lampstage-platform-prd.md)：通俗说明产品目标、使用流程、CR01–CR11需求与验收；1.3澄清同片复用并新增产品自主带货创作。
- [SPEC导航](../tasks/README.md)：需求到规格、负责人、当前实施卡和后续批次的对应关系。
- [同片复用与产品自主创作SPEC](../tasks/2026-10-25-reuse-and-product-creation-spec.md)：A03/A04输入输出、复用规则和验收设计，尚未派发实现。
- [主PRD历史快照](product/2026-10-25-platform-prd-history.md)、[旧SPEC索引](../tasks/2026-10-25-spec-index-history.md)：保存整理前原文，供查旧章节和历史决定。
- [本次整理记录](../tasks/2026-10-25-prd-spec-clarity.md)：范围、保全与文档检查结果。

新增归档已在本节登记；下方历史盘点数量不据此滚动增加，避免被误读为当前完整文件统计。

## 当前全局导航（2026-10-25）

全局进度与模块证据统一见[项目文档索引](../项目文档索引.md)；任务/PRD与SPEC修订见[TASKS](../TASKS.md)；决定与待讨论见[DECISIONS](../DECISIONS.md)。[本次接管记录](../tasks/2026-10-25-global-takeover.md)为日期快照。下方283份为10-20整理时的历史计数，不作为当前文档总量。

整理日期：2026-10-20。返回[项目文档索引](../项目文档索引.md)，或阅读[WorkBuddy 视频复刻专题](workbuddy-video-replication/README.md)和[专家安装导航](../workbuddy-expert/releases/README.md)。

本页按目录定位原件，不合并或改写各文件的历史结论。文件日期代表当次记录；具体任务状态、授权和验证范围须打开原文核对。最新暂停要求优先于历史执行指令。

## 盘点范围

本次清单共 **283 份 Markdown**：整理前已盘点 278 份，本轮新增 5 份。范围为根目录说明、`docs/`、`tasks/`、`workbuddy-expert/`、`infra/`，以及 `output/handoff/` 顶层两份包外说明。文件名用于导航，不代表逐份技术内容已重新验收。

不纳入依赖/vendor、私有配置与缓存、已拒绝的知识目录、交接源码快照中的重复文件，以及临时目录的大批过程文件。已允许读取的关键过程记录另由视频专题导航。交接包内容不因本次整理而重建。

开发交接专题另见[桌面接手说明](../output/handoff/发给接手开发人员的说明-2026-10-20.md)、[桌面内容说明](../output/handoff/交接包内容说明-2026-10-20.md)、[视频专项入口](../output/video-handoff-2026-10-20/Lampstage-video-workflow-handoff-2026-10-20/README.md)及[缺口矩阵](../output/video-handoff-2026-10-20/Lampstage-video-workflow-handoff-2026-10-20/docs/05-缺口与验收矩阵.md)。这几个入口不把快照中的重复文档扩展计入清单。

| 分类 | 份数 |
| --- | ---: |
| 根目录：定位、交接与执行规则 | 10 |
| docs：文档总入口 | 1 |
| docs/deployment：部署、恢复与只读核对 | 48 |
| docs/design-audit：设计审查 | 2 |
| docs/design-concepts：历史视觉方案 | 2 |
| docs/design-qa：页面、媒体及流程验收 | 10 |
| docs/implementation：实现与修复记录 | 21 |
| docs/knowledge：公开知识与路线评估 | 3 |
| docs/plans：专题计划 | 1 |
| docs/platformization：平台与 API 边界 | 1 |
| docs/product：产品需求 | 3 |
| docs/research：研究与成本准备 | 6 |
| docs/superpowers：设计、计划与阶段报告 | 27 |
| docs/workbuddy-video-replication：WorkBuddy 视频复刻专题 | 1 |
| tasks：SPEC、执行记录与交接 | 86 |
| workbuddy-expert：开发入口 | 1 |
| workbuddy-expert/lampstage-creative-expert：Creative 包内文档（冻结版本另见 releases） | 18 |
| workbuddy-expert/lampstage-local-video-trial：本地试用包内文档（本次未改） | 6 |
| workbuddy-expert/releases：版本、安装与发布说明 | 20 |
| workbuddy-expert/validation：分版本审查与验证 | 13 |
| infra：基础设施说明 | 1 |
| output/handoff：包外开发交接说明 | 2 |

## 使用与维护

- 先看根索引的当前状态，再按本页找原件；设计、实现、部署和内容验收分别阅读。
- `.release.md` 是对应版本的发布记录，`.zip` 和 `.manifest.json` 等非 Markdown 工件在[专家发布导航](../workbuddy-expert/releases/README.md)查找。
- 新增/改名时更新本清单。原文件路径及冻结工件保持不变，避免破坏历史引用。

## 根目录：定位、交接与执行规则

- [本地使用说明.md](../本地使用说明.md)
- [项目文档索引.md](../项目文档索引.md)
- [AGENTS.md](../AGENTS.md)
- [DECISIONS.md](../DECISIONS.md)
- [design-qa.md](../design-qa.md)
- [HANDOFF.md](../HANDOFF.md)
- [PROJECT_CARD.md](../PROJECT_CARD.md)
- [README.md](../README.md)
- [TASKS.md](../TASKS.md)
- [THIRD_PARTY_NOTICES.md](../THIRD_PARTY_NOTICES.md)

## docs：文档总入口

- [README.md](README.md)

## docs/deployment：部署、恢复与只读核对

- [deployment/2026-10-09-launch-readiness.md](../docs/deployment/2026-10-09-launch-readiness.md)
- [deployment/2026-10-12-lampstage-tencent-postgres-cutover-plan.md](../docs/deployment/2026-10-12-lampstage-tencent-postgres-cutover-plan.md)
- [deployment/2026-10-13-cvm-deploy-verification.md](../docs/deployment/2026-10-13-cvm-deploy-verification.md)
- [deployment/2026-10-13-expert-connectivity-verification.md](../docs/deployment/2026-10-13-expert-connectivity-verification.md)
- [deployment/2026-10-13-expert-readiness-review-audit.md](../docs/deployment/2026-10-13-expert-readiness-review-audit.md)
- [deployment/2026-10-13-expert-readiness-review.md](../docs/deployment/2026-10-13-expert-readiness-review.md)
- [deployment/2026-10-13-overseas-migration-cost.md](../docs/deployment/2026-10-13-overseas-migration-cost.md)
- [deployment/2026-10-13-overseas-migration-runbook.md](../docs/deployment/2026-10-13-overseas-migration-runbook.md)
- [deployment/2026-10-14-08386-quality-and-hypit-audit.md](../docs/deployment/2026-10-14-08386-quality-and-hypit-audit.md)
- [deployment/2026-10-14-kids-replica-blockers.md](../docs/deployment/2026-10-14-kids-replica-blockers.md)
- [deployment/2026-10-14-runninghub-key-update-verification.md](../docs/deployment/2026-10-14-runninghub-key-update-verification.md)
- [deployment/2026-10-14-video-input-support-matrix.md](../docs/deployment/2026-10-14-video-input-support-matrix.md)
- [deployment/2026-10-14-video-prepare-worker-investigation.md](../docs/deployment/2026-10-14-video-prepare-worker-investigation.md)
- [deployment/2026-10-14-video-recovery-corrections-verification.md](../docs/deployment/2026-10-14-video-recovery-corrections-verification.md)
- [deployment/2026-10-14-video-worker-recovery-review.md](../docs/deployment/2026-10-14-video-worker-recovery-review.md)
- [deployment/2026-10-14-video-worker-recovery-verification.md](../docs/deployment/2026-10-14-video-worker-recovery-verification.md)
- [deployment/2026-10-14-workbuddy-next-actions.md](../docs/deployment/2026-10-14-workbuddy-next-actions.md)
- [deployment/2026-10-14-workbuddy-video-input-alignment.md](../docs/deployment/2026-10-14-workbuddy-video-input-alignment.md)
- [deployment/2026-10-15-api-key-revocation-fix.md](../docs/deployment/2026-10-15-api-key-revocation-fix.md)
- [deployment/2026-10-15-sixref-assembly-pending.md](../docs/deployment/2026-10-15-sixref-assembly-pending.md)
- [deployment/2026-10-15-sixref-runtime.md](../docs/deployment/2026-10-15-sixref-runtime.md)
- [deployment/2026-10-15-static-logo.md](../docs/deployment/2026-10-15-static-logo.md)
- [deployment/2026-10-15-video-draft-lifecycle.md](../docs/deployment/2026-10-15-video-draft-lifecycle.md)
- [deployment/2026-10-15-video-templates-delivery-preflight.md](../docs/deployment/2026-10-15-video-templates-delivery-preflight.md)
- [deployment/2026-10-15-video-templates-delivery.md](../docs/deployment/2026-10-15-video-templates-delivery.md)
- [deployment/2026-10-16-account-recharge-coordinator-acceptance.md](../docs/deployment/2026-10-16-account-recharge-coordinator-acceptance.md)
- [deployment/2026-10-16-account-recharge-readonly-preflight.md](../docs/deployment/2026-10-16-account-recharge-readonly-preflight.md)
- [deployment/2026-10-16-account-recharge-release-candidate.md](../docs/deployment/2026-10-16-account-recharge-release-candidate.md)
- [deployment/2026-10-16-account-recharge.md](../docs/deployment/2026-10-16-account-recharge.md)
- [deployment/2026-10-16-character-library-maintenance-order.md](../docs/deployment/2026-10-16-character-library-maintenance-order.md)
- [deployment/2026-10-16-character-library-readonly-preflight.md](../docs/deployment/2026-10-16-character-library-readonly-preflight.md)
- [deployment/2026-10-16-character-library-release-candidate.md](../docs/deployment/2026-10-16-character-library-release-candidate.md)
- [deployment/2026-10-16-character-library.md](../docs/deployment/2026-10-16-character-library.md)
- [deployment/2026-10-16-header-session.md](../docs/deployment/2026-10-16-header-session.md)
- [deployment/2026-10-16-image-multi-reference-readonly-preflight.md](../docs/deployment/2026-10-16-image-multi-reference-readonly-preflight.md)
- [deployment/2026-10-16-image-multi-reference-release-candidate.md](../docs/deployment/2026-10-16-image-multi-reference-release-candidate.md)
- [deployment/2026-10-16-image-multi-reference.md](../docs/deployment/2026-10-16-image-multi-reference.md)
- [deployment/2026-10-16-internal-test-account-preflight.md](../docs/deployment/2026-10-16-internal-test-account-preflight.md)
- [deployment/2026-10-16-internal-test-account-verification.md](../docs/deployment/2026-10-16-internal-test-account-verification.md)
- [deployment/2026-10-16-new-video-replication-diagnosis.md](../docs/deployment/2026-10-16-new-video-replication-diagnosis.md)
- [deployment/2026-10-16-old-job-close-readonly-preflight.md](../docs/deployment/2026-10-16-old-job-close-readonly-preflight.md)
- [deployment/2026-10-16-old-job-close-web-worker-baseline.md](../docs/deployment/2026-10-16-old-job-close-web-worker-baseline.md)
- [deployment/2026-10-16-vercel-residual-usage-audit.md](../docs/deployment/2026-10-16-vercel-residual-usage-audit.md)
- [deployment/2026-10-16-vercel-retirement.md](../docs/deployment/2026-10-16-vercel-retirement.md)
- [deployment/2026-10-16-video-close-verification.md](../docs/deployment/2026-10-16-video-close-verification.md)
- [deployment/2026-10-17-candidate-review-verification.md](../docs/deployment/2026-10-17-candidate-review-verification.md)
- [deployment/2026-10-18-sixref-input-boundary-audit.md](../docs/deployment/2026-10-18-sixref-input-boundary-audit.md)
- [deployment/candidates/20261012_reconcile_schema_drift/README.md](../docs/deployment/candidates/20261012_reconcile_schema_drift/README.md)

## docs/design-audit：设计审查

- [design-audit/2026-10-07/frontend-contracts.md](../docs/design-audit/2026-10-07/frontend-contracts.md)
- [design-audit/2026-10-07/README.md](../docs/design-audit/2026-10-07/README.md)

## docs/design-concepts：历史视觉方案

- [design-concepts/2026-10-07-scene-first/README.md](../docs/design-concepts/2026-10-07-scene-first/README.md)
- [design-concepts/2026-10-07/README.md](../docs/design-concepts/2026-10-07/README.md)

## docs/design-qa：页面、媒体及流程验收

- [design-qa/2026-10-07/scene-asset-manifest.md](../docs/design-qa/2026-10-07/scene-asset-manifest.md)
- [design-qa/2026-10-08-image-model-selection/验收记录.md](../docs/design-qa/2026-10-08-image-model-selection/验收记录.md)
- [design-qa/2026-10-08-image-video-live-test/视频测试范围.md](../docs/design-qa/2026-10-08-image-video-live-test/视频测试范围.md)
- [design-qa/2026-10-08-image-video-live-test/验收记录.md](../docs/design-qa/2026-10-08-image-video-live-test/验收记录.md)
- [design-qa/2026-10-08-product-test/测试记录.md](../docs/design-qa/2026-10-08-product-test/测试记录.md)
- [design-qa/2026-10-14-gallery/prior-design-qa.md](../docs/design-qa/2026-10-14-gallery/prior-design-qa.md)
- [design-qa/2026-10-14-gallery/report.md](../docs/design-qa/2026-10-14-gallery/report.md)
- [design-qa/2026-10-14-video-revision/report.md](../docs/design-qa/2026-10-14-video-revision/report.md)
- [design-qa/2026-10-15-dark-theme/report.md](../docs/design-qa/2026-10-15-dark-theme/report.md)
- [design-qa/2026-10-15-production/report.md](../docs/design-qa/2026-10-15-production/report.md)

## docs/implementation：实现与修复记录

- [implementation/2026-10-07-scene-gallery-redesign.md](../docs/implementation/2026-10-07-scene-gallery-redesign.md)
- [implementation/2026-10-07-video-beta.md](../docs/implementation/2026-10-07-video-beta.md)
- [implementation/2026-10-08-video-waiting-and-direction.md](../docs/implementation/2026-10-08-video-waiting-and-direction.md)
- [implementation/2026-10-14-direct-reference-video.md](../docs/implementation/2026-10-14-direct-reference-video.md)
- [implementation/2026-10-14-video-replication-corrective-plan.md](../docs/implementation/2026-10-14-video-replication-corrective-plan.md)
- [implementation/2026-10-15-capacity-and-api-key-revocation.md](../docs/implementation/2026-10-15-capacity-and-api-key-revocation.md)
- [implementation/2026-10-15-six-reference-video.md](../docs/implementation/2026-10-15-six-reference-video.md)
- [implementation/2026-10-15-video-draft-lifecycle.md](../docs/implementation/2026-10-15-video-draft-lifecycle.md)
- [implementation/2026-10-15-video-templates-and-delivery.md](../docs/implementation/2026-10-15-video-templates-and-delivery.md)
- [implementation/2026-10-15-workbuddy-adjustment-checklist.md](../docs/implementation/2026-10-15-workbuddy-adjustment-checklist.md)
- [implementation/2026-10-16-character-library.md](../docs/implementation/2026-10-16-character-library.md)
- [implementation/2026-10-16-github-publication.md](../docs/implementation/2026-10-16-github-publication.md)
- [implementation/2026-10-16-header-session.md](../docs/implementation/2026-10-16-header-session.md)
- [implementation/2026-10-16-internal-test-account.md](../docs/implementation/2026-10-16-internal-test-account.md)
- [implementation/2026-10-16-multi-image-references.md](../docs/implementation/2026-10-16-multi-image-references.md)
- [implementation/2026-10-16-new-video-replication-review.md](../docs/implementation/2026-10-16-new-video-replication-review.md)
- [implementation/2026-10-16-video-quality-stability.md](../docs/implementation/2026-10-16-video-quality-stability.md)
- [implementation/2026-10-16-video-task-close.md](../docs/implementation/2026-10-16-video-task-close.md)
- [implementation/2026-10-16-workbuddy-sandbox-diagnosis.md](../docs/implementation/2026-10-16-workbuddy-sandbox-diagnosis.md)
- [implementation/2026-10-17-candidate-review-workorder-diagnosis.md](../docs/implementation/2026-10-17-candidate-review-workorder-diagnosis.md)
- [implementation/2026-10-18-expert-050-success-and-generalization.md](../docs/implementation/2026-10-18-expert-050-success-and-generalization.md)

## docs/knowledge：公开知识与路线评估

- [knowledge/2026-10-16-brand-kit.md](../docs/knowledge/2026-10-16-brand-kit.md)
- [knowledge/2026-10-16-opendesign-reuse-and-license.md](../docs/knowledge/2026-10-16-opendesign-reuse-and-license.md)
- [knowledge/2026-10-16-video-route-evaluation.md](../docs/knowledge/2026-10-16-video-route-evaluation.md)

## docs/plans：专题计划

- [plans/2026-10-16-multi-image-references.md](../docs/plans/2026-10-16-multi-image-references.md)

## docs/platformization：平台与 API 边界

- [platformization/2026-10-10-platform-api-and-expert.md](../docs/platformization/2026-10-10-platform-api-and-expert.md)

## docs/product：产品需求

- [product/2026-10-13-codex-briefing.md](../docs/product/2026-10-13-codex-briefing.md)
- [product/2026-10-13-vendor-name-scrubbing.md](../docs/product/2026-10-13-vendor-name-scrubbing.md)
- [product/2026-10-18-video-workflow-recovery-prd.md](../docs/product/2026-10-18-video-workflow-recovery-prd.md)

## docs/research：研究与成本准备

- [research/2026-10-07-crossborder-positioning-correction.md](../docs/research/2026-10-07-crossborder-positioning-correction.md)
- [research/2026-10-07-domestic-lamp-merchant-demand.md](../docs/research/2026-10-07-domestic-lamp-merchant-demand.md)
- [research/2026-10-07-hypit-video-integration-assessment.md](../docs/research/2026-10-07-hypit-video-integration-assessment.md)
- [research/2026-10-13-pricing-and-unit-economics.md](../docs/research/2026-10-13-pricing-and-unit-economics.md)
- [research/2026-10-14-token-pricing-preparation.md](../docs/research/2026-10-14-token-pricing-preparation.md)
- [research/2026-10-16-multi-image-provider-contract.md](../docs/research/2026-10-16-multi-image-provider-contract.md)

## docs/superpowers：设计、计划与阶段报告

- [superpowers/plans/2026-06-09-lamp-saas-mvp-phase1.md](../docs/superpowers/plans/2026-06-09-lamp-saas-mvp-phase1.md)
- [superpowers/plans/2026-06-13-lamp-profile-impl.md](../docs/superpowers/plans/2026-06-13-lamp-profile-impl.md)
- [superpowers/plans/2026-10-06-lampstage-project-roadmap.md](../docs/superpowers/plans/2026-10-06-lampstage-project-roadmap.md)
- [superpowers/plans/2026-10-14-direct-reference-video.md](../docs/superpowers/plans/2026-10-14-direct-reference-video.md)
- [superpowers/plans/2026-10-14-video-worker-recovery-workbuddy.md](../docs/superpowers/plans/2026-10-14-video-worker-recovery-workbuddy.md)
- [superpowers/plans/2026-10-15-dark-theme.md](../docs/superpowers/plans/2026-10-15-dark-theme.md)
- [superpowers/plans/2026-10-15-video-draft-lifecycle.md](../docs/superpowers/plans/2026-10-15-video-draft-lifecycle.md)
- [superpowers/plans/2026-10-15-video-templates-and-delivery.md](../docs/superpowers/plans/2026-10-15-video-templates-and-delivery.md)
- [superpowers/plans/2026-10-16-account-and-recharge.md](../docs/superpowers/plans/2026-10-16-account-and-recharge.md)
- [superpowers/plans/2026-10-16-character-library.md](../docs/superpowers/plans/2026-10-16-character-library.md)
- [superpowers/plans/2026-10-16-lampstage-commerce-agent.md](../docs/superpowers/plans/2026-10-16-lampstage-commerce-agent.md)
- [superpowers/plans/2026-10-17-lampstage-desktop-d1a.md](../docs/superpowers/plans/2026-10-17-lampstage-desktop-d1a.md)
- [superpowers/plans/2026-10-17-lampstage-desktop-d1b.md](../docs/superpowers/plans/2026-10-17-lampstage-desktop-d1b.md)
- [superpowers/plans/2026-10-17-lampstage-desktop-d2a.md](../docs/superpowers/plans/2026-10-17-lampstage-desktop-d2a.md)
- [superpowers/plans/2026-10-17-lampstage-desktop-d2b.md](../docs/superpowers/plans/2026-10-17-lampstage-desktop-d2b.md)
- [superpowers/reports/2026-10-17-lampstage-desktop-d1.md](../docs/superpowers/reports/2026-10-17-lampstage-desktop-d1.md)
- [superpowers/reports/2026-10-17-lampstage-desktop-d2a.md](../docs/superpowers/reports/2026-10-17-lampstage-desktop-d2a.md)
- [superpowers/reports/2026-10-17-lampstage-desktop-d2b1.md](../docs/superpowers/reports/2026-10-17-lampstage-desktop-d2b1.md)
- [superpowers/reports/2026-10-17-lampstage-desktop-d2b2.md](../docs/superpowers/reports/2026-10-17-lampstage-desktop-d2b2.md)
- [superpowers/reports/2026-10-17-lampstage-desktop-d2c1.md](../docs/superpowers/reports/2026-10-17-lampstage-desktop-d2c1.md)
- [superpowers/reports/2026-10-17-lampstage-desktop-d2c2.md](../docs/superpowers/reports/2026-10-17-lampstage-desktop-d2c2.md)
- [superpowers/reports/2026-10-17-lampstage-desktop-d2c3a.md](../docs/superpowers/reports/2026-10-17-lampstage-desktop-d2c3a.md)
- [superpowers/reports/2026-10-18-lampstage-desktop-d2c3b.md](../docs/superpowers/reports/2026-10-18-lampstage-desktop-d2c3b.md)
- [superpowers/specs/2026-06-09-lamp-saas-mvp-design.md](../docs/superpowers/specs/2026-06-09-lamp-saas-mvp-design.md)
- [superpowers/specs/2026-06-13-lamp-profile-design.md](../docs/superpowers/specs/2026-06-13-lamp-profile-design.md)
- [superpowers/specs/2026-10-07-lampstage-merchant-redesign-design.md](../docs/superpowers/specs/2026-10-07-lampstage-merchant-redesign-design.md)
- [superpowers/specs/2026-10-17-lampstage-desktop-harness-design.md](../docs/superpowers/specs/2026-10-17-lampstage-desktop-harness-design.md)

## docs/workbuddy-video-replication：WorkBuddy 视频复刻专题

- [workbuddy-video-replication/README.md](../docs/workbuddy-video-replication/README.md)

## tasks：SPEC、执行记录与交接

- [tasks/2026-10-16-github-publication.md](../tasks/2026-10-16-github-publication.md)
- [tasks/2026-10-16-video-quality-stability.md](../tasks/2026-10-16-video-quality-stability.md)
- [tasks/2026-10-17-candidate-review-diagnostics.md](../tasks/2026-10-17-candidate-review-diagnostics.md)
- [tasks/2026-10-17-candidate-review-release.md](../tasks/2026-10-17-candidate-review-release.md)
- [tasks/2026-10-17-expert-backend-sync-independent-review.md](../tasks/2026-10-17-expert-backend-sync-independent-review.md)
- [tasks/2026-10-17-expert-candidate-review-adaptation.md](../tasks/2026-10-17-expert-candidate-review-adaptation.md)
- [tasks/2026-10-17-expert-local-upload-independent-review.md](../tasks/2026-10-17-expert-local-upload-independent-review.md)
- [tasks/2026-10-17-expert-local-upload.md](../tasks/2026-10-17-expert-local-upload.md)
- [tasks/2026-10-17-expert-windows-upload-path.md](../tasks/2026-10-17-expert-windows-upload-path.md)
- [tasks/2026-10-17-runtime-usability-acceptance.md](../tasks/2026-10-17-runtime-usability-acceptance.md)
- [tasks/2026-10-17-sixref-input-diagnosis-fix.md](../tasks/2026-10-17-sixref-input-diagnosis-fix.md)
- [tasks/2026-10-18-h3-failure-status.md](../tasks/2026-10-18-h3-failure-status.md)
- [tasks/2026-10-18-video-workflow-recovery-spec.md](../tasks/2026-10-18-video-workflow-recovery-spec.md)
- [tasks/2026-10-18-workbuddy-local-hypit-trial.md](../tasks/2026-10-18-workbuddy-local-hypit-trial.md)
- [tasks/2026-10-19-a2-request-recovery.md](../tasks/2026-10-19-a2-request-recovery.md)
- [tasks/2026-10-19-workbuddy-download-fix.md](../tasks/2026-10-19-workbuddy-download-fix.md)
- [tasks/2026-10-19-workbuddy-overnight-replication.md](../tasks/2026-10-19-workbuddy-overnight-replication.md)
- [tasks/2026-10-19-workbuddy-success-regression-repair.md](../tasks/2026-10-19-workbuddy-success-regression-repair.md)
- [tasks/2026-10-20-markdown-organization.md](../tasks/2026-10-20-markdown-organization.md)
- [tasks/LAMP-AGENT-APP-W4A.md](../tasks/LAMP-AGENT-APP-W4A.md)
- [tasks/LAMP-AGENT-ASSETS-W5C.md](../tasks/LAMP-AGENT-ASSETS-W5C.md)
- [tasks/LAMP-AGENT-ASSETS-W5F.md](../tasks/LAMP-AGENT-ASSETS-W5F.md)
- [tasks/LAMP-AGENT-CLIENT-W4B.md](../tasks/LAMP-AGENT-CLIENT-W4B.md)
- [tasks/LAMP-AGENT-CLIENT-W5E.md](../tasks/LAMP-AGENT-CLIENT-W5E.md)
- [tasks/LAMP-AGENT-CONTROL.md](../tasks/LAMP-AGENT-CONTROL.md)
- [tasks/LAMP-AGENT-CORE-W1.md](../tasks/LAMP-AGENT-CORE-W1.md)
- [tasks/LAMP-AGENT-CORE-W2.md](../tasks/LAMP-AGENT-CORE-W2.md)
- [tasks/LAMP-AGENT-CORE-W3A.md](../tasks/LAMP-AGENT-CORE-W3A.md)
- [tasks/LAMP-AGENT-CORE-W3C.md](../tasks/LAMP-AGENT-CORE-W3C.md)
- [tasks/LAMP-AGENT-DESKTOP-D1A.md](../tasks/LAMP-AGENT-DESKTOP-D1A.md)
- [tasks/LAMP-AGENT-DESKTOP-D1B.md](../tasks/LAMP-AGENT-DESKTOP-D1B.md)
- [tasks/LAMP-AGENT-DESKTOP-D2A.md](../tasks/LAMP-AGENT-DESKTOP-D2A.md)
- [tasks/LAMP-AGENT-DESKTOP-D2B.md](../tasks/LAMP-AGENT-DESKTOP-D2B.md)
- [tasks/LAMP-AGENT-DESKTOP-D2B2.md](../tasks/LAMP-AGENT-DESKTOP-D2B2.md)
- [tasks/LAMP-AGENT-DESKTOP-D2C.md](../tasks/LAMP-AGENT-DESKTOP-D2C.md)
- [tasks/LAMP-AGENT-DESKTOP-D2C2.md](../tasks/LAMP-AGENT-DESKTOP-D2C2.md)
- [tasks/LAMP-AGENT-DESKTOP-D2C3.md](../tasks/LAMP-AGENT-DESKTOP-D2C3.md)
- [tasks/LAMP-AGENT-DESKTOP-D2C3B.md](../tasks/LAMP-AGENT-DESKTOP-D2C3B.md)
- [tasks/LAMP-AGENT-DESKTOP-D2C3C.md](../tasks/LAMP-AGENT-DESKTOP-D2C3C.md)
- [tasks/LAMP-AGENT-GITHUB-HANDOFF-2026-10-20.md](../tasks/LAMP-AGENT-GITHUB-HANDOFF-2026-10-20.md)
- [tasks/LAMP-AGENT-HANDOFF-PACKAGE-2026-10-20.md](../tasks/LAMP-AGENT-HANDOFF-PACKAGE-2026-10-20.md)
- [tasks/LAMP-AGENT-IMAGE-W1.md](../tasks/LAMP-AGENT-IMAGE-W1.md)
- [tasks/LAMP-AGENT-IMAGE-W2.md](../tasks/LAMP-AGENT-IMAGE-W2.md)
- [tasks/LAMP-AGENT-IMAGE-W2C.md](../tasks/LAMP-AGENT-IMAGE-W2C.md)
- [tasks/LAMP-AGENT-IMAGE-W3B.md](../tasks/LAMP-AGENT-IMAGE-W3B.md)
- [tasks/LAMP-AGENT-MODEL-W5A.md](../tasks/LAMP-AGENT-MODEL-W5A.md)
- [tasks/LAMP-AGENT-MODEL-W5B.md](../tasks/LAMP-AGENT-MODEL-W5B.md)
- [tasks/LAMP-AGENT-MODEL-W5D.md](../tasks/LAMP-AGENT-MODEL-W5D.md)
- [tasks/LAMP-AGENT-MODEL-W5G.md](../tasks/LAMP-AGENT-MODEL-W5G.md)
- [tasks/LAMP-AGENT-UI-W4C.md](../tasks/LAMP-AGENT-UI-W4C.md)
- [tasks/LAMP-AGENT-VIDEO-HANDOFF-2026-10-20.md](../tasks/LAMP-AGENT-VIDEO-HANDOFF-2026-10-20.md)
- [tasks/LAMP-AGENT-VIDEO-W1.md](../tasks/LAMP-AGENT-VIDEO-W1.md)
- [tasks/LAMP-AGENT-VIDEO-W2.md](../tasks/LAMP-AGENT-VIDEO-W2.md)
- [tasks/LAMP-C5-verify.md](../tasks/LAMP-C5-verify.md)
- [tasks/LAMP-C7.md](../tasks/LAMP-C7.md)
- [tasks/LAMP-C8.md](../tasks/LAMP-C8.md)
- [tasks/LAMP-C9.md](../tasks/LAMP-C9.md)
- [tasks/LAMP-C10.md](../tasks/LAMP-C10.md)
- [tasks/LAMP-C11.md](../tasks/LAMP-C11.md)
- [tasks/LAMP-C12.md](../tasks/LAMP-C12.md)
- [tasks/LAMP-C13.md](../tasks/LAMP-C13.md)
- [tasks/LAMP-C14.md](../tasks/LAMP-C14.md)
- [tasks/LAMP-C15.md](../tasks/LAMP-C15.md)
- [tasks/LAMP-C16.md](../tasks/LAMP-C16.md)
- [tasks/LAMP-C17.md](../tasks/LAMP-C17.md)
- [tasks/LAMP-C19.md](../tasks/LAMP-C19.md)
- [tasks/LAMP-C20.md](../tasks/LAMP-C20.md)
- [tasks/LAMP-C21.md](../tasks/LAMP-C21.md)
- [tasks/LAMP-C22.md](../tasks/LAMP-C22.md)
- [tasks/LAMP-C23.md](../tasks/LAMP-C23.md)
- [tasks/LAMP-C24.md](../tasks/LAMP-C24.md)
- [tasks/LAMP-C25-report.md](../tasks/LAMP-C25-report.md)
- [tasks/LAMP-C25.md](../tasks/LAMP-C25.md)
- [tasks/LAMP-C26.md](../tasks/LAMP-C26.md)
- [tasks/LAMP-C27.md](../tasks/LAMP-C27.md)
- [tasks/LAMP-C28-report-v2.md](../tasks/LAMP-C28-report-v2.md)
- [tasks/LAMP-C28-short.md](../tasks/LAMP-C28-short.md)
- [tasks/LAMP-C28-v2.md](../tasks/LAMP-C28-v2.md)
- [tasks/LAMP-C28.md](../tasks/LAMP-C28.md)
- [tasks/LAMP-C29.md](../tasks/LAMP-C29.md)
- [tasks/LAMP-C30.md](../tasks/LAMP-C30.md)
- [tasks/LAMP-C31.md](../tasks/LAMP-C31.md)
- [tasks/LAMP-R5.md](../tasks/LAMP-R5.md)
- [tasks/LAMP-R6.md](../tasks/LAMP-R6.md)
- [tasks/LAMP-R7.md](../tasks/LAMP-R7.md)
- [tasks/README.md](../tasks/README.md)

## workbuddy-expert：开发入口

- [workbuddy-expert/README.md](../workbuddy-expert/README.md)

## workbuddy-expert/lampstage-creative-expert：Creative 包内文档（冻结版本另见 releases）

- [workbuddy-expert/lampstage-creative-expert/agents/lampstage-creative-expert.md](../workbuddy-expert/lampstage-creative-expert/agents/lampstage-creative-expert.md)
- [workbuddy-expert/lampstage-creative-expert/README.md](../workbuddy-expert/lampstage-creative-expert/README.md)
- [workbuddy-expert/lampstage-creative-expert/references/connector-setup.md](../workbuddy-expert/lampstage-creative-expert/references/connector-setup.md)
- [workbuddy-expert/lampstage-creative-expert/references/mcp-contract.md](../workbuddy-expert/lampstage-creative-expert/references/mcp-contract.md)
- [workbuddy-expert/lampstage-creative-expert/skills/character-library/references/character-workflow.md](../workbuddy-expert/lampstage-creative-expert/skills/character-library/references/character-workflow.md)
- [workbuddy-expert/lampstage-creative-expert/skills/character-library/SKILL.md](../workbuddy-expert/lampstage-creative-expert/skills/character-library/SKILL.md)
- [workbuddy-expert/lampstage-creative-expert/skills/ecommerce-keyword-optimizer/SKILL.md](../workbuddy-expert/lampstage-creative-expert/skills/ecommerce-keyword-optimizer/SKILL.md)
- [workbuddy-expert/lampstage-creative-expert/skills/image-generation/references/multi-reference-images.md](../workbuddy-expert/lampstage-creative-expert/skills/image-generation/references/multi-reference-images.md)
- [workbuddy-expert/lampstage-creative-expert/skills/image-generation/SKILL.md](../workbuddy-expert/lampstage-creative-expert/skills/image-generation/SKILL.md)
- [workbuddy-expert/lampstage-creative-expert/skills/jobs-and-assets/references/local-media-and-endpoints.md](../workbuddy-expert/lampstage-creative-expert/skills/jobs-and-assets/references/local-media-and-endpoints.md)
- [workbuddy-expert/lampstage-creative-expert/skills/jobs-and-assets/SKILL.md](../workbuddy-expert/lampstage-creative-expert/skills/jobs-and-assets/SKILL.md)
- [workbuddy-expert/lampstage-creative-expert/skills/product-understanding/SKILL.md](../workbuddy-expert/lampstage-creative-expert/skills/product-understanding/SKILL.md)
- [workbuddy-expert/lampstage-creative-expert/skills/video-generation/references/candidate-review-recovery.md](../workbuddy-expert/lampstage-creative-expert/skills/video-generation/references/candidate-review-recovery.md)
- [workbuddy-expert/lampstage-creative-expert/skills/video-generation/references/infant-clothing.md](../workbuddy-expert/lampstage-creative-expert/skills/video-generation/references/infant-clothing.md)
- [workbuddy-expert/lampstage-creative-expert/skills/video-generation/references/production-workflow.md](../workbuddy-expert/lampstage-creative-expert/skills/video-generation/references/production-workflow.md)
- [workbuddy-expert/lampstage-creative-expert/skills/video-generation/references/replication-review-template.md](../workbuddy-expert/lampstage-creative-expert/skills/video-generation/references/replication-review-template.md)
- [workbuddy-expert/lampstage-creative-expert/skills/video-generation/references/video-templates.md](../workbuddy-expert/lampstage-creative-expert/skills/video-generation/references/video-templates.md)
- [workbuddy-expert/lampstage-creative-expert/skills/video-generation/SKILL.md](../workbuddy-expert/lampstage-creative-expert/skills/video-generation/SKILL.md)

## workbuddy-expert/lampstage-local-video-trial：本地试用包内文档（本次未改）

- [workbuddy-expert/lampstage-local-video-trial/agents/lampstage-local-video-trial.md](../workbuddy-expert/lampstage-local-video-trial/agents/lampstage-local-video-trial.md)
- [workbuddy-expert/lampstage-local-video-trial/motion-reference-audio.md](../workbuddy-expert/lampstage-local-video-trial/motion-reference-audio.md)
- [workbuddy-expert/lampstage-local-video-trial/README.md](../workbuddy-expert/lampstage-local-video-trial/README.md)
- [workbuddy-expert/lampstage-local-video-trial/skills/local-video-production/references/records.md](../workbuddy-expert/lampstage-local-video-trial/skills/local-video-production/references/records.md)
- [workbuddy-expert/lampstage-local-video-trial/skills/local-video-production/SKILL.md](../workbuddy-expert/lampstage-local-video-trial/skills/local-video-production/SKILL.md)
- [workbuddy-expert/lampstage-local-video-trial/THIRD_PARTY_NOTICES.md](../workbuddy-expert/lampstage-local-video-trial/THIRD_PARTY_NOTICES.md)

## workbuddy-expert/releases：版本、安装与发布说明

- [workbuddy-expert/releases/其他电脑安装步骤-本地视频试用0.1.1.md](../workbuddy-expert/releases/其他电脑安装步骤-本地视频试用0.1.1.md)
- [workbuddy-expert/releases/其他电脑安装步骤-本地视频试用0.1.2.md](../workbuddy-expert/releases/其他电脑安装步骤-本地视频试用0.1.2.md)
- [workbuddy-expert/releases/其他电脑安装步骤-本地视频试用0.1.3.md](../workbuddy-expert/releases/其他电脑安装步骤-本地视频试用0.1.3.md)
- [workbuddy-expert/releases/其他电脑安装步骤-本地视频试用0.1.4.md](../workbuddy-expert/releases/其他电脑安装步骤-本地视频试用0.1.4.md)
- [workbuddy-expert/releases/其他电脑安装步骤-本地视频试用0.1.5.md](../workbuddy-expert/releases/其他电脑安装步骤-本地视频试用0.1.5.md)
- [workbuddy-expert/releases/其他电脑安装步骤-本地视频试用0.1.6.md](../workbuddy-expert/releases/其他电脑安装步骤-本地视频试用0.1.6.md)
- [workbuddy-expert/releases/其他电脑安装步骤-本地视频试用0.1.7.md](../workbuddy-expert/releases/其他电脑安装步骤-本地视频试用0.1.7.md)
- [workbuddy-expert/releases/lampstage-creative-expert-0.5.0.release.md](../workbuddy-expert/releases/lampstage-creative-expert-0.5.0.release.md)
- [workbuddy-expert/releases/lampstage-creative-expert-0.6.0.release.md](../workbuddy-expert/releases/lampstage-creative-expert-0.6.0.release.md)
- [workbuddy-expert/releases/lampstage-creative-expert-0.7.0.release.md](../workbuddy-expert/releases/lampstage-creative-expert-0.7.0.release.md)
- [workbuddy-expert/releases/lampstage-creative-expert-0.8.0.release.md](../workbuddy-expert/releases/lampstage-creative-expert-0.8.0.release.md)
- [workbuddy-expert/releases/lampstage-creative-expert-0.9.0.release.md](../workbuddy-expert/releases/lampstage-creative-expert-0.9.0.release.md)
- [workbuddy-expert/releases/lampstage-creative-expert-0.10.0.release.md](../workbuddy-expert/releases/lampstage-creative-expert-0.10.0.release.md)
- [workbuddy-expert/releases/lampstage-creative-expert-0.10.1.release.md](../workbuddy-expert/releases/lampstage-creative-expert-0.10.1.release.md)
- [workbuddy-expert/releases/lampstage-creative-expert-0.11.0.release.md](../workbuddy-expert/releases/lampstage-creative-expert-0.11.0.release.md)
- [workbuddy-expert/releases/lampstage-creative-expert-0.11.1.release.md](../workbuddy-expert/releases/lampstage-creative-expert-0.11.1.release.md)
- [workbuddy-expert/releases/lampstage-creative-expert-0.11.2.release.md](../workbuddy-expert/releases/lampstage-creative-expert-0.11.2.release.md)
- [workbuddy-expert/releases/lampstage-creative-expert-0.11.3.release.md](../workbuddy-expert/releases/lampstage-creative-expert-0.11.3.release.md)
- [workbuddy-expert/releases/lampstage-creative-expert-0.11.4.release.md](../workbuddy-expert/releases/lampstage-creative-expert-0.11.4.release.md)
- [workbuddy-expert/releases/README.md](../workbuddy-expert/releases/README.md)

## workbuddy-expert/validation：分版本审查与验证

- [workbuddy-expert/validation/2026-10-15-expert-behavior-regression.md](../workbuddy-expert/validation/2026-10-15-expert-behavior-regression.md)
- [workbuddy-expert/validation/2026-10-15-video-efficiency-evidence.md](../workbuddy-expert/validation/2026-10-15-video-efficiency-evidence.md)
- [workbuddy-expert/validation/2026-10-16-character-behavior-regression.md](../workbuddy-expert/validation/2026-10-16-character-behavior-regression.md)
- [workbuddy-expert/validation/2026-10-16-image-behavior-regression.md](../workbuddy-expert/validation/2026-10-16-image-behavior-regression.md)
- [workbuddy-expert/validation/2026-10-16-quality-handoff-review.md](../workbuddy-expert/validation/2026-10-16-quality-handoff-review.md)
- [workbuddy-expert/validation/2026-10-16-video-appearance-audit.md](../workbuddy-expert/validation/2026-10-16-video-appearance-audit.md)
- [workbuddy-expert/validation/2026-10-17-candidate-review-adaptation.md](../workbuddy-expert/validation/2026-10-17-candidate-review-adaptation.md)
- [workbuddy-expert/validation/2026-10-17-candidate-review-independent-acceptance.md](../workbuddy-expert/validation/2026-10-17-candidate-review-independent-acceptance.md)
- [workbuddy-expert/validation/2026-10-17-local-upload-independent-acceptance.md](../workbuddy-expert/validation/2026-10-17-local-upload-independent-acceptance.md)
- [workbuddy-expert/validation/2026-10-17-local-upload-review.md](../workbuddy-expert/validation/2026-10-17-local-upload-review.md)
- [workbuddy-expert/validation/2026-10-17-windows-upload-path.md](../workbuddy-expert/validation/2026-10-17-windows-upload-path.md)
- [workbuddy-expert/validation/2026-10-18-target-appearance-adaptation.md](../workbuddy-expert/validation/2026-10-18-target-appearance-adaptation.md)
- [workbuddy-expert/validation/offline-validator.md](../workbuddy-expert/validation/offline-validator.md)

## infra：基础设施说明

- [infra/tencent/README.md](../infra/tencent/README.md)

## output/handoff：包外开发交接说明

- [output/handoff/发给接手开发人员的说明-2026-10-20.md](../output/handoff/发给接手开发人员的说明-2026-10-20.md)
- [output/handoff/交接包内容说明-2026-10-20.md](../output/handoff/交接包内容说明-2026-10-20.md)

