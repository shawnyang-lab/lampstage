# Lampstage 发布手册（腾讯云香港）

版本：1.0（2026-10-21 起草，S0 第 4 项）
状态：草案，等第一次按此流程发布后再修订
适用：`infra/tencent/` 下单台服务器的 docker compose 部署（`db`、`web`、`worker`、`edge` 四个服务）

> 本手册整理了 10-15 到 10-17 几次发布里实际用过的做法：冻结清单、同一镜像、先排空 worker、先备份。目的是让以后每次发布都按同一套步骤做。执行生产操作需要负责人授权。

## 调试期常设许可

- 发布构建时，如果根分区可用空间低于 15 GiB，可以执行 `docker builder prune`，范围只限 BuildKit 构建缓存。必须记录清理前后的可用空间、缓存记录数和回收量。
- 禁止执行 image、container、volume prune，删除 releases 或 backups，或改动数据库卷。
- WorkBuddy bridge 掉线时，可以重连或重启现有 `lampstage-customer-video` 连接。
- 禁止新增连接条目或修改 `mcp.json`。

## 0. 原则

1. **代码以 git 提交为准。** 从现在开始，生产只部署某个确定的提交，并打上 tag `release/YYYYMMDD-<主题>-NN`。之前那种"上传冻结文件清单"的做法只在过渡期使用：bootstrap 脚本是用 `git clone` 拉 master 的，但 master 远远落后于生产实际跑的代码，两者已经对不上了。
2. **web 和 worker 跑同一个镜像。**
3. **迁移只做加法**，也就是新增列、表、索引。删除或改名要分两次发布：先停止使用，下一次再删。所以回退时只回退镜像，不回退数据库。
4. **先备份，再迁移。** 备份验证通过之后才能执行迁移。
5. **发布前排空视频任务。** 有正在生成的任务时不切换 worker，避免租约过期，任务进入 attention 状态。

## 1. 发布前（本地）

- [ ] 在 `tasks/` 里有这次发布的 SPEC，状态是"待验收"或之后的状态，执行记录里贴了测试的实际输出。
- [ ] `npm run typecheck`、`npm run lint`、这次相关的测试，以及 `npm run video:test`（动了视频时）全部通过，在 Windows 上用完整依赖跑。
- [ ] `git status` 干净，或者只剩下已确认不发布的文件；记下候选提交的 SHA。
- [ ] 打 tag：`git tag release/YYYYMMDD-<主题>-NN <sha>`。推送到私有远端由负责人执行。
- [ ] 列出这次的迁移清单，逐个确认只做加法；列出需要新增或修改的环境变量，**只写变量名**，例如这次 API Key 发布需要新增 `API_KEY_ENCRYPTION_SECRET`。
- [ ] 写清回退目标：上一次的 release tag 和对应的镜像 sha256。

## 2. 发布前（服务器，只读）

- [ ] `docker compose ps`：四个服务都在运行，`restart_count` 正常。
- [ ] 记下当前 web 和 worker 镜像的 sha256，作为回退目标。
- [ ] `npx prisma migrate status`（在 web 容器里执行）：确认生产已经执行的迁移和本地清单对得上，没有失败或回滚中的迁移。
- [ ] 查视频队列：没有 `preparing`、`generating`、`assembling` 状态的任务；`VideoPermit` 里没有 `active` 或 `unknown` 状态的名额。有的话**先不发布**，等任务完成或者人工核清。
- [ ] 磁盘剩余 ≥ 10 GiB。

## 3. 备份

- [ ] `sudo infra/tencent/backup-db.sh`，然后 `infra/tencent/verify-backup.sh`，确认备份能完整解码。
- [ ] 把这次要替换的应用源码另外备份一份，放到服务器的受限目录里。

## 4. 构建与迁移

- [ ] 在服务器上签出候选 tag：`git fetch && git checkout release/...`。过渡期如果还用文件清单，就按清单逐个文件核对哈希。
- [ ] 补齐这次新增的环境变量，写进 `infra/tencent/.env.prod`。由运维执行，变量值不进仓库，也不贴到聊天里。
- [ ] `docker compose --env-file infra/tencent/.env.prod -f infra/tencent/docker-compose.yml build`
- [ ] 执行 `migrate deploy` 之前，先执行 `migrate status`，列出待执行迁移并与本次发布预期清单逐项核对。清单不一致就停止。
- [ ] 服务器迁移目录必须来自完整候选提交。执行前核对候选迁移目录的文件数和每份 `migration.sql` 的 SHA-256，禁止手工叠加文件。
- [ ] `docker compose ... run --rm web npx prisma migrate deploy`
- [ ] 再执行一次 `migrate status`，确认迁移已全部执行。

## 5. 切换

- [ ] 暂停接收新的视频任务：设置维护开关，或者先停 worker，等它自己退出，不要强制 kill。
- [ ] `docker compose ... up -d web worker`
- [ ] 确认 web 和 worker 是同一个镜像 sha256、`restart_count=0`、worker 心跳 ready。

## 6. 冒烟检查（不产生费用的部分）

- [ ] `/api/v1/health` 返回 200 且 `database: ready`
- [ ] 首页、`/developers`、`/account` 返回 200
- [ ] 未登录访问 `/api/me`、`/api/account/api-keys`：返回 401，并且带 `no-store` 头
- [ ] 用一把有效的 API Key 调 `/api/v1/account/usage`：返回 200；用错误的 Key 调：返回 401 `invalid_api_key`
- [ ] MCP：`initialize`、`tools/list` 正常，工具数量符合预期
- [ ] 日志里 `uncaughtException`、`unhandledRejection`、`PrismaClientKnownRequestError`、`fatal` 的计数都是 0
- [ ] 这次发布功能对应的冒烟项，写在 SPEC 的上线说明里

需要付费的冒烟测试，比如真实生成 1 张图片或 1 段视频，要负责人单独授权，并在 SPEC 里写明预算。

## 7. 回退

- [ ] 用上一次 release 的镜像重新启动 web 和 worker（`docker compose up -d` 时指定镜像 tag 或 sha）。
- [ ] 数据库不回退：迁移只做加法，旧代码能在新增了列的库上正常运行。
- [ ] 如果新版本已经产生了业务写入，比如新的 API Key 或新的扣费记录，回退之前要先评估影响，并记录在发布记录里。

## 8. 发布记录

每次发布写一份 `docs/deployment/YYYY-MM-DD-<主题>.md`，内容包括：tag 和 SHA、镜像 sha256、执行了哪些迁移、新增了哪些环境变量（只写变量名）、维护窗口的起止时间、冒烟检查结果、回退目标。生产环境的 IP、邮箱、账号 ID **一律打码**。

## 附：当前需要先解决的问题（2026-10-21）

- master（`d1200f1`，10-15）落后于生产实际代码（大约是 10-17 的版本）和本地工作区（10-21）。按 [工作区整理方案](../../.codex-tmp/release-baseline-20261021/grouping.md) 提交之后，才能真正做到"以 git 为准"。
- `boss007jie-ui/lampstage` 是**公开仓库**，建议先改成私有。
- 迁到香港的实际过程（实例规格、地域 ID、是否用 Lighthouse、域名解析）没有记录，需要按 S0 第 1 项补上。
