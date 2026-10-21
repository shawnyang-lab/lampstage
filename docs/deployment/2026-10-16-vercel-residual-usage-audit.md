# Vercel 迁移后残留使用核查（2026-10-16）

## 结论

`lampstage.com` 和 `www.lampstage.com` 的当前公网流量已经走腾讯云香港主机，不走 Vercel。但旧 Vercel 项目 `lampstage` 仍连接 GitHub，**Git 自动部署仍开启**，且 Vercel Cron 仍启用。因此迁移生产域名后，Vercel 仍在创建和保留部署及其函数包。

2026-10-13 的提醒指向团队 `shawn-sd-projects1` 的免费 **Functions Storage 10 GB 已用满**。这是团队级提醒；本次未取得 Usage 页的项目分摊，不能断言 10 GB 全由 `lampstage` 占用。Vercel [官方说明](https://vercel.com/docs/deployment-storage)将 Functions Storage 定义为随保留部署存储在各部署区域的 Function bundles，区别于用户上传文件使用的 Blob Storage。

## 只读证据

| 核查项 | 结果与来源 |
| --- | --- |
| 本地项目关联 | 根目录与 `apps/web/.vercel/project.json` 均指向 Vercel 项目 `lampstage`，项目 ID `prj_09nTS5u0tSgwWGOoZurc2g2JIgXL`，团队 ID `team_dgmxAeThUgKds9L4lhLAEOFx`。 |
| Git 连接和自动部署 | 使用本机已登录的 Vercel CLI 54.11.1，认证只读 `GET /v10/projects/{projectId}?teamId={teamId}`：`link.type=github`，仓库 `boss007jie-ui/lampstage`，生产分支 `master`，`gitProviderOptions.createDeployments=enabled`。 |
| 近期实际部署 | 认证只读 `GET /v6/deployments?projectId={projectId}&teamId={teamId}&limit=10`：最近 10 条均为 `source=git`、`target=production`、`state=READY`。最新部署 ID `dpl_14oLhdW5fQmwUVFQa29DWokyYwMY`，创建于 **2026-10-15 10:46:01 北京时间**，Git SHA `d1200f16d35816ef2e5a5eef42f221d1586898c4`；晚于 10 月 13 日容量提醒。 |
| Cron | 同一项目只读响应显示 `crons.disabledAt=null`，定义为每周一 03:00 UTC 请求 `/api/cron/weekly-scenes`，当前关联上述最新部署；仓库 `apps/web/vercel.json` 也有该配置。Vercel [Cron 文档](https://vercel.com/docs/cron-jobs)说明其请求会发往 Vercel 项目的生产部署 URL。 |
| 生产域名 | 2026-10-16 实时 DNS 查询：`lampstage.com` 的 A 记录为 `<PROD_SERVER_IP>`，`www.lampstage.com` CNAME 指向 `lampstage.com`；两者 HTTPS 响应均有 `Via: 1.1 Caddy`。旧 Vercel 项目仍关联这两个域名，但 DNS 当前指向腾讯云。 |
| 应用文件存储 | 当前适配器位于 `apps/web/lib/storage.ts`、`apps/web/lib/video/storage.ts`，使用 S3 兼容对象存储或本地文件；[CVM 部署记录](2026-10-13-cvm-deploy-verification.md)记载生产对象存储为腾讯云 COS。仓库未发现 Vercel Blob、KV、Postgres 依赖。 |

Vercel 的 [部署保留策略](https://vercel.com/docs/deployment-retention)允许旧部署继续保留，部分最近部署和别名部署还有保留例外。应在团队 **Usage → Deployment Storage → Functions Storage → Projects** 查看 `lampstage` 的实际分摊，再决定清理范围。此核查未修改 Vercel 项目、部署、Cron、域名或数据。
