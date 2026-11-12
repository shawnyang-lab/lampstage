# 项目状态

当前阶段、包指纹、平台基线、累计计数、门禁、负责人和下一步，唯一以 [docs/coordination/current.json](coordination/current.json) 为准。

本项目目标是稳定验证 Lampstage 电商视频生产 Skill 与 WorkBuddy 专家，把主要时间用于专家功能测试、输出审片和调试。

当前工作原则：

- 连接、包、平台基线分开记录；换 agent 只读 current.json 后运行 F3。
- WorkBuddy 宿主调用由 WorkBuddy 对话执行；网站/API/worker/生产由网站负责人执行；Skill 由 Skill 主研发执行。
- 用户内容审片结论先记录，再决定下一段或新 revision；旧 completed request 不复用。
- 未授权的付费调用、生产变更、删除文件和秘密读取均停止并回报。

历史状态和旧交接快照已归档到 `docs/archive/f1-f2-pre-20261108/`，不再作为当前事实来源。
