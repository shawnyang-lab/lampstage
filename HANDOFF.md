# Lampstage 新窗口接管

当前事实唯一来源是 [docs/coordination/current.json](docs/coordination/current.json)。

新 agent 只做三步：

1. 读取 `docs/coordination/current.json`。
2. 运行 F3 基线检查脚本；若尚未交付，先按工单回报实际文件路径。
3. 按 `current.next_action` 继续，不重复搭建连接、认证、上传或历史审计。

角色和路由见 [docs/THREAD-COORDINATION.md](docs/THREAD-COORDINATION.md) 与 [docs/coordination/TASK-ROUTING-GATE.md](docs/coordination/TASK-ROUTING-GATE.md)。旧交接内容已归档到 `docs/archive/f1-f2-pre-20261108/`。
