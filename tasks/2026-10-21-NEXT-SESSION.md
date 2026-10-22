# 新对话接手说明（2026-10-21 晚）

> **已过时（2026-10-22）**：请改读 [2026-10-22-HANDOFF-TO-EXECUTOR.md](2026-10-22-HANDOFF-TO-EXECUTOR.md)。本文件 §4 的问题都已答复，S6 已离线完成。以下保留作历史记录。

本文件是给下一个对话的交接说明。新对话请先读完本文件，再动手。

## 1. 先读这些（按顺序）

1. `AGENTS.md`：执行红线。第 0 节说明生产在**腾讯云香港**，不是 Vercel。
2. `docs/product/2026-10-21-lampstage-platform-prd.md`：本阶段 PRD。§9 是用户已经拍板的决定。
3. `tasks/README.md` 顶部 S0–S6 的索引，以及本文件 §3 列出的 SPEC。

## 2. 用户与协作方式

- 用户不是技术背景。术语要用大白话解释，比如 commit、迁移、换行符这类概念，都要讲清楚是干什么用的。
- 工作方式：先了解现状，给出计划，用户确认后再执行。用户说"你定"的事项，可以按推荐方案直接执行，事后说明。
- 产品原则：**RunningHub（视频）和 OpenLux（图片）必须藏在 Lampstage Key 后面。** 客户只持有 `lmp_live_` Key。客户能看到的任何地方都不能出现供应商名、上游模型名、供应商任务号或上游成本。
- 用户在本机用 Open Design 做视觉优化，并且在另一个对话框里做"借鉴复刻 Hypit skill"。复刻产物等完成后再评估（按 PRD §6 的授权关卡），评估之前不合入。

## 3. 当前状态

| 编号 | 任务 | 状态 | 下一步 |
| --- | --- | --- | --- |
| S0 | [版本基线](2026-10-21-release-baseline-spec.md) | 执行中 | 工作区已整理，提交到本地 master（`9812b60` 到 `76111e4`），**没有 push**。等两件事：① 用户把 GitHub `boss007jie-ui/lampstage` 改为私有；② WorkBuddy 执行[生产只读核对](2026-10-21-prod-readonly-baseline-workbuddy.md)，产出 `docs/deployment/2026-10-2x-hk-production-baseline.md` |
| S1 | [API Key 管理](2026-10-21-api-key-management.md) | 待验收 | 代码已完成：复制、重置、修改、停用、删除，Token 额度，按 Key 记账。两个迁移 `20261021140000`、`20261021150000` 还没有在任何数据库上执行。等 S0 的生产核对完成后，交给 WorkBuddy 按 `docs/deployment/release-runbook.md` 上线 |
| S2 | [RunningHub 号池](2026-10-21-runninghub-account-pool-spec.md) | 待执行 | 阶段 A 离线开发。已定：多个个人号；单号并发 5（官方）；密钥只放服务器环境变量 |
| S3 | [直连 RunningHub，去 Hypit](2026-10-21-video-direct-backend-spec.md) | 待执行 | 阶段 A 离线接线；阶段 B 需要用户授权预算 |
| S4 | [供应商实际花销记录](2026-10-21-video-billing-spec.md) | 待执行 | 暂不定价，只记录花销。建议和 S3 一起做 |
| S5 | [视觉协同](2026-10-21-visual-refresh-coordination-spec.md) | 待执行 | 划分 Open Design 可以改哪些文件 |
| S6 | [供应商隐藏](2026-10-21-vendor-concealment-spec.md) | **待验收**（10-21 晚离线完成） | 服务端改动和专家包 0.12.0 都在工作区，**未 commit**。上线顺序是先部署服务器、再分发 0.12.0。上线后用测试 Key 调一次 `capabilities` / `tools/list` / `get_job` 做线上验收 |

**建议新对话从 S6 开始。** 它的决定都已拍板，全程离线，不产生费用，直接对应用户"供应商要藏起来"的要求。做完后再做 S2 和 S3 的阶段 A，以及 S4。

## 4. 需要先确认的事（新对话开头问用户）

1. GitHub 仓库改成私有了吗？改好之后，是否 push 本地提交？
2. WorkBuddy 的生产只读核对做了吗？做了的话，请用户把报告放进 `docs/deployment/`。
3. 工作区里有**另一个会话或用户本人**的未提交改动：`AGENTS.md` 第 0 节、`DECISIONS.md`、`HANDOFF.md`、`infra/tencent/README.md`、S6 的用户答复、新增的 `CLAUDE.md`；另外已有提交 `6b0cc4c brand: 站点图标`。先问清楚是否由新对话一并提交，不要覆盖。

## 5. 环境提示（这台机器）

- 仓库挂载目录在 Linux 沙箱里非常慢。`git status -uall`、`find` 全仓、`tar` 都可能超过 3 分钟的单条命令上限。要用 `git --no-optional-locks status`（不带 `-uall`），命令加 `timeout`，不要后台运行。
- 验证方法：把 `apps/web` 用 tar 复制到 `/tmp`（排除 `node_modules`），在 `/tmp/deps` 分批 `npm install --ignore-scripts` 装 Linux 依赖，用软链接接到副本上，再 `prisma generate`、跑 tsc 和 tsx 测试。已知基线噪声：tsc 有 50 个错误，原因是缺 playwright 和 tailwind；`mcp` 和 `character-library-mcp` 两个测试断言工具数是 26，实际是 27；`image-model-selection` 缺 public 图片。
- 如果遇到 `.git/index.lock` 残留（命令超时会留下），确认没有 git 进程在跑后再删除。

## 6. 红线摘要

不 push、不部署（部署由 WorkBuddy 按发布手册执行）；不在真实数据库上执行迁移；不读、不打印密钥；不产生付费调用，除非用户书面授权并写明预算；不阅读 `vendor/hypit/node_modules/@hypit/**` 和 `vendor/hypit/packages/**` 的源码（clean-room）；执行记录里声明"用于复刻目的触碰 Hypit 源码：否"。
