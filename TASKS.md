# Lampstage 任务导航

当前任务及证据统一维护在 [docs/STATUS.md](docs/STATUS.md)。本页只保留优先级和任务入口，不再累积多份“最新进度”。

## 执行顺序

1. 收尾用户已授权的网站 5–15 秒、诊断页上线和三条旧视频恢复验收。
2. 推进 WorkBuddy 自有 Skill 无付费宿主验证、单镜头 Pilot 准备和分层实际验收；不能把旧片恢复当作全产品验收。
3. 补齐经确认仍有效的待上线改动与业务缺口，依当前证据逐项派工；重试/通知/内部实账等单列范围，不混入已批准发布。
4. 任务末尾做轻量状态更新，跑一次 `python scripts/check_connection_budget.py`（连接预算，FAIL 即回归），里程碑按[维护协议](docs/maintenance/CONTEXT_MAINTENANCE.md)做治理与交接检查。

实施规格见 [tasks/README.md](tasks/README.md)，方向判据见 [PROJECT_GUARDRAILS.md](PROJECT_GUARDRAILS.md)。不按旧标签或测试数量计算项目完成率。

[此前完整任务记录](docs/archive/context-governance-2026-11-02/TASKS.md)保留所有历史过程，旧阻塞、暂停与部署状态不代表当前。
