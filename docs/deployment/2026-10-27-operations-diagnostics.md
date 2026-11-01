# 视频运营诊断与 readiness 原因记录发布

北京时间 2026-10-27 22:45 左右，按当前 `worker-quality-recovery-20261027-04` 正式镜像创建最小 overlay 候选并切换 web/worker。

## 发布内容

- `/admin/video-operations` 管理员只读诊断页
- `/api/admin/video-operations` 管理员只读诊断 API
- 后台入口链接
- direct worker heartbeat 的受限 readiness 原因记录

候选镜像标签为 `lampstage-formal-release:ops-diagnostics-20261027-01`，镜像摘要为 `sha256:e72033dbdf5ef021d5aa8d08f58e5395d158f59aa5295b1b0f8d20f854bef5b4`。web 与 worker 使用同一摘要，切换后重启数均为 0。原发布定义保存在服务器受限发布目录，旧 web/worker 保留为回退目标。

## 只读核验

- `https://lampstage.com/api/v1/health` 返回 200，数据库与 API 均 ready。
- 未登录访问运营诊断页重定向到登录页；未登录访问诊断 API 返回 403，管理员会话保护生效。
- 切换后两个 direct worker 心跳持续更新，`video_ready=true`。
- 唯一 RunningHub 账号原先残留 `quarantined/unresolved_permit`；核对确认 active/unknown permit 均为 0 后，通过现有恢复事务写入 `health:restored` 审计，账号恢复 `ok`。
- 原任务 `vc_f5033d9f…` 已被 worker 领取并进入 `reconcile`，持久化供应商绑定；原任务 `vc_27fbdc76…` 仍为 `queued/render`，等待账号并发名额。未取消、重置、重试或新建任务。

本发布未执行数据库迁移、未读取或输出凭据、未启动 WorkBuddy 专家任务。
