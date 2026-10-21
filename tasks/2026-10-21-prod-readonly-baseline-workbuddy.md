[待执行]
# 任务单：生产环境只读核对（交给 WorkBuddy 执行）

日期：2026-10-21
上级：[S0 版本基线](2026-10-21-release-baseline-spec.md) 第 1 项
执行者：WorkBuddy。它负责腾讯云部署，已有服务器访问通道。
难度：低。全部是"看"，不做任何修改；预计 20–40 分钟。

## 目的

搞清楚香港服务器上**现在实际跑的是哪个版本**，以及数据库已经执行了哪些迁移。下一次上线要从哪里开始、出问题时回退到哪里，都要以此为依据。

## 绝对红线（违反任何一条就立即停止并报告）

- **只读。** 不执行任何会改变状态的命令：不 `docker compose up/down/restart/build`、不 `prisma migrate deploy`、不改文件、不改环境变量、不改 DNS、不重启服务器。
- 不在输出里打印任何密钥、密码、连接串、API Key。环境变量**只列变量名**。
- 数据库只能在 `BEGIN READ ONLY;` 事务里查询，并设置 `SET statement_timeout = '5s';`。
- 不调用任何付费接口，不提交任何生成任务。
- 输出里如果出现服务器公网 IP、邮箱、手机号，一律打码。

## 要查的内容（只读命令清单）

在服务器上进入部署目录（`infra/tencent` 所在的仓库根目录）后执行：

1. **代码版本**
   - `git -C <仓库目录> log -1 --format='%H %cd %s'`（如果这个目录是 git 仓库）
   - `git -C <仓库目录> status --porcelain | wc -l`（本地有没有未提交的改动，只要数量）
   - 如果服务器上的代码不是用 git 管的（是上传的文件），说明一下，并列出目录里最新的 `docs/deployment/*.manifest.json` 或发布记录文件名。
2. **运行中的服务与镜像**
   - `docker compose --env-file infra/tencent/.env.prod -f infra/tencent/docker-compose.yml ps`
   - `docker inspect --format '{{.Name}} {{.Image}} {{.Created}} {{.RestartCount}}' $(docker compose ... ps -q)`
3. **数据库迁移状态**
   - 在 web 容器里执行 `npx prisma migrate status`（只读）
   - 只读事务中：`SELECT migration_name, finished_at, rolled_back_at FROM "_prisma_migrations" ORDER BY started_at;`
4. **视频任务是否空闲**（为下一次发布做准备）
   - 只读事务中：`SELECT status, count(*) FROM "VideoJob" GROUP BY status;`
   - `SELECT account_id, status, count(*) FROM "VideoPermit" GROUP BY 1,2;`
5. **环境变量清单**（只要变量名，不要值）
   - `grep -oE '^[A-Z0-9_]+=' infra/tencent/.env.prod | sort`
   - 特别确认这些变量**是否存在**（存在 / 不存在）：`API_KEY_ENCRYPTION_SECRET`、`RUNNINGHUB_API_KEY_01`、`RECHARGE_ENABLED`、`VIDEO_SINGLE_CALL_QUOTE_CREDITS`
6. **服务器基础信息**
   - 地域（腾讯云控制台里看，例如 `ap-hongkong`）、实例类型（CVM 还是轻量服务器 Lighthouse）、规格（CPU、内存）
   - `df -h /`（磁盘余量）
   - `docker system df`
7. **公开访问**
   - `curl -sI https://lampstage.com/` 和 `curl -s https://lampstage.com/api/v1/health`

## 交付

把结果写成 `docs/deployment/2026-10-2x-hk-production-baseline.md`，格式：

| 项 | 结果 |
| --- | --- |
| 代码版本 / 来源 | … |
| web / worker 镜像 sha256 与创建时间 | … |
| 已执行的迁移（列表） | … |
| 未执行的迁移 | 与仓库 `apps/web/prisma/migrations/` 对比得出 |
| 视频任务状态分布 / permit 状态 | … |
| 环境变量名清单 + 4 个重点变量是否存在 | … |
| 地域 / 实例类型 / 规格 / 磁盘 | … |
| 公网访问 | … |

最后注明：执行时间、执行者，并声明"本次只读，未修改任何生产状态"。完成后把本任务单状态改为 `[待验收]`。
