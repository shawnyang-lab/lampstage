# 管理员软删除与短动作视频补丁发布记录

状态：已部署，待业务验收

## 发布身份

- 发布目录：`/srv/lampstage/releases/20261030-admin-short-motion-01/`
- 镜像：`lampstage-formal-release:admin-short-motion-20261030-01`
- 镜像 ID：`sha256:da6a45801775babaf1618bebf8facf588add559700e0f46cdcfe8dc48169c786`
- 基线：`20261028-video-bounded-retry-01` / `sha256:fe65ac1c66cb2e6531cc113e92069e9b8491b07345e0fe779325308cff0acdf0`
- Compose：`/srv/lampstage/releases/20261030-admin-short-motion-01/compose.yml`
- 未使用 Vercel；web 与 worker 使用同一镜像。

## 发布范围

本次只发布账号池/管理员范围和短动作视频预检修复：

- 管理员撤销字段与接口；
- 视频账号软删除与在途名额保护；
- 动作参考素材使用 0–30 秒校验，完整原视频仍保留 4–30 秒合同；
- 没有带入视觉改动、专家包或其他工作区改动。

## 数据库与备份

- 迁移：`20261029120000_admin_account_management`
- 迁移 SHA-256：`111fbd3b48094760f7105ff829453c8003ce03d018e5e3eb0530dcadb7c98e74`
- 新增字段：`User.admin_revoked`、`VideoPermitAccount.deleted_at`
- 备份：`/srv/lampstage/backups/lampstage-20261030-203203.dump`
- 备份已用临时库完整还原校验，31 张表可读。
- 切换前队列为 0，active 名额为 0；保留 1 条既有 unknown 名额，未清理、未重投。

## 验证

- `npm run typecheck:formal`：通过
- `npm run lint`：退出 0，仅既有 warning
- 账号池/管理员专项测试：21/21 通过
- `/api/v1/health`：200，database ready
- `/`、`/developers`、`/account`：200
- 未登录 `/api/admin/accounts`、`/api/admin/video-accounts`：403
- web/worker：同镜像，RestartCount=0
- 最近 5 分钟 web/worker 致命日志计数：0
- 未创建任务、未重试、未扣款、未调用供应商生成。

本次用于复刻目的触碰 Hypit 源码：否。
## 后续人工处置（2026-10-30）

用户明确授权放弃核对该无关任务。针对 `vc_7abb4b70…`：

- 未找到供应商 taskId，未能执行原任务查询或收取；
- 未重新提交、未扣费；
- 保留原任务数据与 unknown 事实，写入人工处置审计；
- 任务标记为 `cancelled`，原 unknown 名额标记 `released`，账号继续保持 `quarantined`，避免未知供应商状态下重新接单。

处置后全库 unknown 名额为 0；剩余 1 条 attention 为无供应商名额的历史配置不可用任务，不占处理名额。
