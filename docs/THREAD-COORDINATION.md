# 对话框职责与接管流程

当前负责人、可替换 thread ID、包指纹和下一步只看 [docs/coordination/current.json](coordination/current.json)。

| 职能 | 当前对话框属性 | 负责范围 |
|---|---|---|
| 统筹与验收 | `governance.thread_id` | 需求、路由、治理文档、证据核对和最终验收 |
| 网站负责人 | `website.thread_id` | Lampstage web/API/worker、数据库、生产发布和网站契约 |
| Skill 主研发 | `skill.thread_id` | `video-production-director/` Skill、计划、契约和测试 |
| WorkBuddy 专家 | `workbuddy.thread_id` | 专家包、宿主连接、真实客户工具调用和执行证据 |

thread ID 是可替换属性，不是职责本身。换 agent 的唯一流程：**读 current.json → 跑 F3 基线检查 → 继续当前任务**。不要新增或重写治理文档，不要重复连接、认证、上传或历史审计。

开发模式下按 `docs/coordination/MODES.md` 执行。

所有跨职能任务按取证、修复分别交给对应职能负责人。观察到错误的对话按根因路由。统筹直接发送 Codex 内部工单，WorkBuddy 原生宿主操作由用户手动转交。执行者回报实际路径、改动、验证、费用/发布边界和剩余阻塞。
