# 任务路由门禁

更新时间：2026-11-08（Asia/Shanghai）

## 为什么必须有这道门禁

一个错误可能在某个系统暴露，但根因属于另一个系统。WorkBuddy 看到 `invalid_request`，只能说明宿主调用收到拒绝，不能因此把 Lampstage 服务端诊断交给 WorkBuddy。派工要按根因所在层决定负责人。

## 固定路由

| 任务内容 | 唯一执行者 | 典型动作 |
|---|---|---|
| 需求、优先级、跨对话协调、验收、状态和交接 | Codex 统筹 | 写工单、核证据、更新协调断点 |
| Lampstage API、web、worker、数据库、生产日志、账号 billing、资产归属、错误码映射 | Codex 网站负责人 | 读日志/数据库、改网站代码、跑网站测试、按授权发布 |
| WorkBuddy 宿主、MCP 连接、专家包加载、stdio 进程、prepare/submit/generation/download 的实际调用 | WorkBuddy 专家对话 | 宿主核验、调用客户工具、返回脱敏回执 |
| WorkBuddy 专家包内的 Python/Node adapter、参数映射、validator、工具契约 | WorkBuddy 专家代码负责人 | 修改 `workbuddy-expert/`，离线验证和打包 |
| `video-production-director/` Skill、计划、契约和 Skill 测试 | Skill 主研发 | 修改 Skill 目录并验证 |

## 边界错误的处理

当 WorkBuddy 返回 `invalid_request`、`worker_unavailable` 或其他兜底码时，WorkBuddy 只记录调用阶段、输入摘要和停止原因。随后按下面顺序路由：

1. 先由网站负责人核对 Lampstage 服务端日志、请求结构、资产归属和错误码映射。
2. 如果网站日志没有请求，或服务端确认请求格式已经正确，再由 WorkBuddy 专家代码负责人检查 adapter 的字段映射和本地工具契约。
3. 只有网站契约和 adapter 契约都通过后，才回到 WorkBuddy 宿主执行一次真实调用。

观察到错误的对话不自动成为根因负责人。

## 派工前必填项

每次派工前，统筹必须先写清：

```text
task_kind：website / workbuddy_host / workbuddy_adapter / skill / governance
owner_thread：唯一负责人和 thread ID
workspace：实际工作区和分支
allowed_actions：允许调用、修改和部署的范围
forbidden_actions：明确禁止的调用、费用、生产和重试动作
acceptance_evidence：完成需要返回什么证据
```

如果任务同时跨两个层，拆成两个有先后顺序的工单。前一个工单只交付证据，后一个工单再交给下一层，不把两个负责人混在同一条指令里。

## 本次错误的纠正记录

本次 `prepare` 报价前 `invalid_request` 的网站只读诊断已由网站负责人完成。guide 资产可见且 owner 匹配。按 request_id 搜不到日志不能证明请求未到服务端，因为 preview 请求可能不携带 request_id。adapter 代码负责人已完成 SAFE_CODES 显式白名单修复，离线 12/12 通过，并生成 68 文件候选包。当前下一步是宿主真实加载握手，不能直接把离线协议自检当作宿主已加载。
