# Vercel 残留清退记录

2026-10-16，按用户“处理掉”的授权，完成 shawn-sd-projects1/lampstage 的残留自动运行与旧部署清理。

- 已使用已认证 CLI 核对项目 ID `prj_09nTS5u0tSgwWGOoZurc2g2JIgXL`、团队、目录与 Git 仓库。
- `vercel git disconnect --yes` 已解除 `boss007jie-ui/lampstage` 的 Vercel Git 连接。后续推送不再为此项目自动部署。
- 依照 Vercel 官方 Terraform provider 的 [Project Crons 实现](https://github.com/vercel/terraform-provider-vercel/blob/main/client/project_crons.go)，调用项目 Cron 设置接口，`enabled=false`。复查 `crons.disabledAt=1792145569620`，Git link 为空。
- 重新读取完整部署与别名清单，分页均结束后，按固定 ID 清单使用 `vercel remove <id> --safe --yes` 删除 9 个旧 READY 部署。复查项目部署数量由 17 降至 8，删除对象均已不在清单。
- 保留当前有正式别名指向的 READY 部署 `dpl_14oLhdW5fQmwUVFQa29DWokyYwMY`，其余 7 个为 BLOCKED。所有别名目标均排除于删除名单；未删除项目、域名、环境配置、数据库或媒体存储。
- 依据官方[暂停项目接口](https://vercel.com/docs/projects/managing-projects#pause-a-project-using-the-rest-api)，已将旧 Vercel 项目设为暂停，保留可恢复的项目与版本。认证复查 `paused=true`；旧地址 `lampstage.vercel.app` 返回 503、`x-vercel-error: DEPLOYMENT_PAUSED`，避免旧入口继续执行函数。
- 清退前后 `https://lampstage.com` 均返回 HTTP 200、`Via: 1.1 Caddy`；正式域名仍解析为腾讯云 `<PROD_SERVER_IP>`。

团队此前 Function Storage 10 GB 告警没有可用的项目级分摊数据，现有 CLI 用量查询返回 404。本记录证明暂停旧项目、停止残留自动运行和删除部署，不声称已核实团队存储百分比下降或账单抵扣。

本地脱敏执行证据：`.codex-tmp/vercel-retirement-20261016.json`、`.codex-tmp/vercel-retirement-20261016-result.json`。未输出凭据值，没有新增付费生成或部署。
