# F1–F8 第一阶段执行工单

当前状态以 `docs/coordination/current.json` 为准。用户已授权统筹直接向 Codex 内部执行对话发送工单。WorkBuddy 原生宿主操作仍由用户转交。第一阶段包含 F3 脚本实现与 F7 提示模式实现。

## F3｜WorkBuddy 专家代码负责人

```text
task_kind：workbuddy_adapter
owner_thread：WorkBuddy 专家代码负责人（Codex 内部，实际 ID 取 current.current.owners.workbuddy.thread_id）
workspace：C:/Users/boss0/Desktop/05-项目文件夹/网站制作/lamp-saas-mvp-next
allowed_actions：实现专家包外的 scripts/check_baseline.py 和必要专项测试，复用现有只读检查入口，离线验证，保留最小不一致测试夹具
forbidden_actions：供应商或平台付费调用、prepare、submit、生成、下载、重试、重连、上传、换包、修改专家包、生产修改、读取凭据或账本正文、删除任何文件

请先搜索并回报真实路径：
- scripts/check_baseline.py
- scripts/check_connection_budget.py
- manifest/逐文件校验入口
- bridge 单组检查入口
- authenticated/readiness/budget/call_record 只读入口

查找失败时回报 NOT_FOUND、已搜索目录和命令。目标脚本不存在时，本工单授权在包外新建 F3 脚本。已有实现优先复用。若缺少冻结输入或原生宿主入口，返回 FILE_MISSING 或 CAPABILITY_UNAVAILABLE，说明应由 WorkBuddy 宿主提供的实际路径或脱敏回执。

实现 F3 只读检查。检查连接预算、当前专家的 customer bridge 单组、安装目录与 current.current.package 的文件数和 manifest 逐文件一致，以及 authenticated/readiness/budget/call_record 脱敏只读回执。排除 drama 与其它独立项目。输出每项结果和负责人。缺少真实宿主握手时整体不能标 PASS，可返回 UNKNOWN/BLOCKED 并准备用户转交 WorkBuddy 的最短核验指令。模拟回执只能用于专项测试。

验收必须包含实际命令、退出码、当前环境实际输出，以及最小不一致夹具触发 FAIL 的证据。所有新建夹具和报告保留，不执行删除。连续两次同项验收失败就停止回报。只写脚本、测试及本任务报告，不写 current/journal 等全局治理。交付后等待统筹验收。
```

## F7｜网站负责人

```text
task_kind：website
owner_thread：Lampstage 网站｜发布与工作区治理（Codex 内部，实际 ID 取 current.current.owners.website.thread_id）
workspace：lamp-saas-mvp-next 当前分支
allowed_actions：修改正式网站打包脚本与必要专项测试，实现依赖完整性提示模式
forbidden_actions：修改网站运行代码、生产发布、数据库/价格/Token 修改、provider 调用、prepare/submit/生成/下载、换包、重连、读取凭据或账本正文、删除文件

请核对网站正式打包入口 scripts/stage-formal-build.mjs、scripts/tests/formal-stage.test.mjs 及其依赖扫描。重点覆盖此前 ./delivery-policy 缺失导致正式构建失败的问题。F7 由网站负责人负责网站正式打包链路。若实际入口不同，先回报真实路径和搜索命令。

第一阶段实现提示模式。缺少依赖时输出 WARNING、缺失路径、引用来源和负责人，保留现有打包退出行为。离线用最小夹具验证正常和缺失依赖两种情形，保留夹具。不要覆盖已有正式候选或操作活跃安装。返回实际改动、命令、退出码和结果。连续两次同项验收失败就停止回报。只写打包脚本、专项测试与本任务报告，不写全局治理。交付后等待统筹验收。
```

## 第二阶段预留

F5、F6、P3 只能和下一次专家功能改包（动作完整性审核）合并，先不执行、不安装。
