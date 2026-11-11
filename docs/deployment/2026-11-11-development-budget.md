
## A方案上线回执（2026-11-11）

- 迁移目录错误已先完整备份：服务器 `/srv/lampstage/releases/20261111-development-budget-01/migration-audit-backup/migrations-nested-before.tar.gz`，SHA256 `2ee1cf16f6ce677a376c194775e1c873d7bc6e699caab563edc88a2a0c87274a`，原目录文件 28 个。
- 复制结构已整体替换为正确候选迁移根。只读 `prisma migrate status` 返回 27 migrations found、Database schema is up to date。
- 候选镜像重新构建，包含 30 天有效期修订和现网 CRLF 基线。镜像 `sha256:fa0ba453be7b1215dc3b572429a98f93218ed7764aa478c3917d641a34d78b443`。
- web/worker 已切换至 `20261111-development-budget-01`，同镜像、RestartCount=0。
- health、首页、developers、account、capabilities 返回 200。
- callAvailability 返回 available=true，quote=10 platform_credits。
- worker formal 心跳新鲜，video_ready=true。最近 web/worker 日志未发现 uncaughtException、unhandledRejection、PrismaClientKnownRequestError 或 fatal。
- 数据库中的 seg2 acceptance authorization 保持 kind=acceptance、hold=10、committed/reserved=0、used=0；unknown permits=2。
- 未创建开发授权，未提交 seg2，未调用供应商。
- 当前后台入口供用户手动创建开发额度：`https://lampstage.com/admin/test-budgets`。字段为项目 `dev-kids-clothing`、总上限 100、单次上限 15、有效期 30 天。创建后回执会分别显示开发剩余额度和账户可用余额。
- 相关检查日志：`.codex-tmp/development-budget-20261111/final-deploy-checks.log`、`.codex-tmp/development-budget-20261111/migration-readonly-audit.md`、`.codex-tmp/development-budget-20261111/backup-rerun.log`。

状态：已完成上线，待验收。

最终候选镜像：sha256:fa0ba453be7b1215dc3b572429a98f932e75c13a8a036baf7800519fd553d9dd。
迁移目录备份：/srv/lampstage/releases/20261111-development-budget-01/migration-audit-backup/migrations-nested-before.tar.gz。
prisma migrate status：27 migrations found，Database schema is up to date。
开发授权有效期：30天。
