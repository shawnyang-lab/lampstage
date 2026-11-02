# 管理员账号删除与任务双 ID 诊断发布记录

状态：已部署，待管理员业务验收

## 发布身份

- 发布目录：`/srv/lampstage/releases/20261101-admin-operations-v2/`
- Compose：`/srv/lampstage/releases/20261101-admin-operations-v2/compose.yml`
- 候选：`admin-operations-20261101-v2`
- 冻结清单：[candidate-manifest-v2.json](../../.codex-tmp/admin-operations-release-20261101/candidate-manifest-v2.json)
- 运行文件归档 SHA-256：`99d2f84ecce3206763796a99c774d403f86399285228349e2aaa2f117b052340`
- 候选镜像：`lampstage-formal-release@sha256:578733ebba1b3f6131984a1ce9e70f7bf60c260d2375168e6060449e687eff40`
- 构建基线：`lampstage-formal-release:admin-short-motion-20261030-01` / `sha256:da6a45801775babaf1618bebf8facf588add559700e0f46cdcfe8dc48169c786`
- 回滚镜像：`lampstage-formal-release:admin-short-motion-20261030-01` / `sha256:da6a45801775babaf1618bebf8facf588add559700e0f46cdcfe8dc48169c786`
- web 与 worker 使用同一 immutable digest；旧容器保留为 `20261030-admin-short-motion-01-web-1`、`20261030-admin-short-motion-01-worker-1`，已停止。

## 构建与配置

- v2 归档先解出并逐文件校验 9 个运行文件；未从 v1 候选复制。
- 构建命令：`docker build --no-cache -t lampstage-formal-release:admin-operations-20261101-v2 -f .../Dockerfile .../build`
- Formal graph：287 个模块，`--graph --complete` 通过。
- Next build：通过；仅保留既有 lint warning。
- Formal policy 基于生产 `policy.json` 生成候选副本，仅新增：
  - `apps/web/lib/video/admin-operations.ts`
  - `apps/web/lib/video/admin-operations-query.ts`
- 候选 policy SHA-256：`4f55237d066d845a7bfdd76aa930d24e48b0f5487046fe2c9a94a139d38a7113`。
- policy 不含测试附件、环境文件、凭据或媒体。

## 数据库与备份

- 本次没有新增或执行迁移；生产 `prisma migrate status` 显示 schema up to date。
- 切换前备份：`/srv/lampstage/backups/lampstage-20261101-224215.dump`
- dump SHA-256：`3049e726f34685e4f7cb174c27536cfba5b720deaed0115897adce9c179278db`
- 隔离 PostgreSQL 恢复验证通过：`User=2`、`VideoJob=96`、`_prisma_migrations=21`；临时容器已删除。旧验证脚本因 localhost 等待逻辑失败，未把该失败当成恢复成功。

## 时间与切换

- 备份开始/完成：2026-11-01 14:42 UTC 左右；pg_dump 表数据段 31。
- 新镜像构建完成：2026-11-01 14:47 UTC 左右。
- 停止旧 web/worker 并启动新 web/worker：2026-11-01 14:48:24 UTC。
- 记录完成：2026-11-01 14:51 UTC。

## 发布后检查

- `/api/v1/health`：HTTP 200，`database=ready`、`api_keys=ready`。
- 新 web/worker：运行中，RestartCount=0，同一 digest。
- `prisma migrate status`：数据库 schema up to date。
- 最近 10 分钟 web/worker：未发现 `uncaughtException`、`unhandledRejection`、`PrismaClientKnownRequestError`、`fatal`。
- worker 心跳：两个新 worker 均有新鲜心跳，`video_ready=true`；历史队列无新增任务。
- 只读队列：`attention=1`、`review=6`、`completed=50`、`failed=21`、`cancelled=18`；名额 `released=85`，没有 active/unknown 名额。
- 未登录访问 `/api/admin/video-operations`：HTTP 403；管理页面未登录访问会重定向登录页（HTTP 307）。
- 本次没有创建任务、没有重试、没有扣款、没有调用供应商生成。

## 业务验收边界

- 本地离线管理员专项：44/44 通过；独立复核 36/36 通过。
- 账号删除 UI 覆盖取消、成功、409、403、500、网络失败，以及删除成功后刷新 403/500/网络失败：11/11 通过。
- 线上已完成健康、容器、迁移、队列和未授权保护检查。当前浏览器自动化会话在切换后无法重新绑定已登录标签页，因此线上已登录页面的删除按钮、历史 ID 搜索和两条六秒任务只读展示仍需管理员在浏览器中确认；没有进行 DELETE 或真实账号操作。

本次用于复刻目的触碰 Hypit 源码：否。

## 六秒任务根因审计补充（2026-11-02）

两条既有六秒任务的只读审计已完成。平台 v2 已保存并展示平台任务 ID 与第三方任务 ID；两条记录均经过供应商结果解析、候选下载和完整解码。候选视频时长为 6.583333 秒，目标为 6 秒，当前质量门允许的上限为 6.5 秒，因此拒收可由存量证据复现；另一候选画幅也不符合 9:16。结论是“结果已收取但按现行契约拒收”，不是已证实的 LampStage 误判。

原始供应商响应、下载 URL 和供应商账单未持久化，仍需后续单独补齐证据。候选诊断增强 `codex/20261102-output-diagnostic` / `acba6f8` 已通过专项测试、`db:generate` 和 `typecheck:formal`，不改变质量门，当前暂不部署。此次补充没有创建任务、重试、扣款或供应商调用。

详细审计证据：`/.codex-tmp/admin-operations-release-20261101/root-cause-audit-20261102.md`。
