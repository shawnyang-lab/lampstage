# 任务路由门禁

当前状态、阶段门禁和负责人 thread ID 唯一以 [current.json](current.json) 为准。本文只保留长期职责和路由规则。

开发模式下按 `MODES.md` 执行。

| 职能 | 唯一负责人 | 负责范围 |
|---|---|---|
| 统筹与验收 | Codex 统筹 | 需求、优先级、跨对话协调、治理、证据核对和最终验收 |
| Lampstage 网站负责人 | 网站负责人 | web/API/worker、数据库、生产日志、账号 billing、资产归属、网站错误码和生产发布 |
| 视频生产 Skill 主研发 | Skill 主研发 | `video-production-director/` Skill、计划、契约和 Skill 测试 |
| WorkBuddy 专家负责人 | WorkBuddy 专家对话 | 专家包、adapter、validator、MCP 宿主、连接、prepare/submit/generation/download 实际调用和执行证据 |

派工必须写明 `task_kind`、`owner_thread`、`workspace`、`allowed_actions`、`forbidden_actions` 和 `acceptance_evidence`。thread ID 只能从 current.json 读取，禁止手抄。

跨层问题按根因路由。网站先提供服务端契约和错误证据，WorkBuddy 专家负责人处理 adapter 与宿主，Skill 主研发处理 Skill 契约和计划，统筹负责拆单和验收。观察到错误的对话不自动成为根因负责人。

阶段性禁止事项写入 current.json 的当前阶段区块，不在本长期路由文档中重复。
