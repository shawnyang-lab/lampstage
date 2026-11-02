# 当前架构与 SPEC 入口

沿用 [tasks/README](../tasks/README.md) 定位实施卡，不另建竞争的技术规格。

| 层 | 责任与位置 | 现有契约 |
|---|---|---|
| WorkBuddy 专家 | 理解需求、素材与制作、宿主适配；`workbuddy-expert/` | 专家包内 skills/agents 与各版本报告 |
| 自有 Skill | 制作契约、规划、离线引擎及适配；`video-production-director/` | 子目录 PRD/SPEC；[B02](../tasks/2026-10-25-b02-contract-spec.md) |
| 平台 | Next.js 14/TypeScript、REST/MCP、鉴权、账号池、计费与诊断；`apps/web/` | [后台契约](../tasks/2026-10-21-video-direct-backend-spec.md) |
| 持久 worker | 绑定平台任务 ID、供应商任务 ID 与账号，恢复原结果、校验和存储 | `apps/web/lib/video/direct/`、`lib/video-calls/` |
| 数据与部署 | Prisma/PostgreSQL、媒体存储；腾讯云香港 Compose 的 db/web/worker/edge | `infra/tencent/`、[发布流程](deployment/release-runbook.md) |

正式执行使用 `VIDEO_EXECUTION_MODE=formal`，不使用受限 Hypit 运行时。正式构建从显式白名单准备隔离上下文，不能把整个旧工作区直接当 Docker 输入。生产版本及回退证据只看 [STATUS](STATUS.md)；旧 Vercel/Supabase/灯具定位为历史。

5–15 秒为两模式新请求的连续整数范围；输出技术门是目标 ±1 秒（含边界）、有效竖屏和完整解码。旧 4 秒只保留读取/恢复兼容。现在线上 bounded_retry@1 仍最多 3 次；新 @2 的 3＋5 为未验证候选，不改变既有预算与状态。

本次迁移实施及验证见 [迁移卡](../tasks/2026-11-02-safe-migration.md)，环境恢复见 [RECOVERY](RECOVERY.md)。
