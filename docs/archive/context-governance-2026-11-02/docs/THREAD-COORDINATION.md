# 四对话框协作分工（仓库入口）

方向、变更验收及清理判断统一使用 [PROJECT_GUARDRAILS.md](../PROJECT_GUARDRAILS.md)。2026-11-01 用户再次确认本对话为统筹与验收，网站执行由现有网站对话框承担；本轮优先上线账号池删除与双任务 ID 诊断，再进行可恢复的工作区治理。此前 Skill 推进顺序不阻止此次明确授权的网站工作。

本文件是仓库根级入口，规范正文位于：

[video-production-director/docs/THREAD-COORDINATION.md](../video-production-director/docs/THREAD-COORDINATION.md)

四个线程的职责边界如下：

- `01a18812-e080-7762-af86-076dbd40a3ff`：视频生产 Skill 统筹与验收；负责裁决、跨区验收和最终汇总。
- `01a18f42-adff-7a71-b42e-d8a29a47ef60`：视频生产 Skill 主研发；只修改 `video-production-director/`。
- `01a18862-a7ac-7e32-adf3-687a587a8dc8`：WorkBuddy 专家执行与证据；只负责 `workbuddy-expert/`、宿主和证据链。
- `01a187f7-cf98-7b61-a0d1-23e1fa2f9514`：Lampstage 网站、发布与工作区治理；负责 `apps/web`、数据库、worker 和生产发布。

同一文件只能由一个线程负责。真实 Provider、WorkBuddy 在线执行、数据库迁移和生产部署都需要单独明确授权；没有授权时只做离线验证或 dry-run。
