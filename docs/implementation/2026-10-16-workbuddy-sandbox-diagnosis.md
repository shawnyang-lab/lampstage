# WorkBuddy 专家包校验失败：脱敏诊断

状态：已定位同次操作的审计记录与运行日志；尚未确认宿主内部故障原因或恢复。未重试受阻命令，未放宽权限，未安装专家。

## 已确认的证据

用户提供 `security-audit-log-20261016.json` 供排查。只读分析共 9,995 条记录，其中 2026-10-16 有 343 条；最新记录为当日 21:20:16（北京时间）。当日没有 `decision=blocked/rejected`，但这不等于命令均成功。

0.10.0 包名在审计导出中出现一次，时间为 21:19:54：

- `category=command-safety`
- `eventType=command-safety.sandbox-executed`
- `decision=allowed`，`source=spool`
- `messageParams` 只有 `command`，没有执行退出码、标准输出、标准错误或结果字段。

同日本机 WorkBuddy 运行日志将该操作进一步关联到 21:19:54.672—.704。安全决策记录包含 `action=deny`、`domain=file`、`operation=read`、`reason=ipc_fail`、`source=center_rule`，目标归类为本项目专家路径。归因记录为 `status=sandbox_denied`，包含 56 个 actionable file blocks、57 个 actionable decision records 和 1 个 unmapped decision record；这些是宿主日志计数，不能直接解释成 56 条不同的用户配置规则。

日志同时记录 `sha256sum` 的 `Permission denied`，而 shell 最终 `exitCode=0`。Bash 工具记录 `sandboxDenied=true`、`sandboxRetried=false`、`bypassed=false`。因此即使外层进程返回 0，也不能以空摘要相等或空文件集合相等判断校验通过。

运行中进程元数据先前确认 WorkBuddy 为 5.8.3.0。当前官方更新页面列出的版本与本机并不相同，不能据此声称升级就能修复。

## 结论与尚未证实的部分

1. 原生审计的“放行／沙箱执行”记录不能替代命令执行结果。原校验成功结论仍应撤回。
2. `ipc_fail` 指向安全检查通信失败，是宿主故障的线索；当前日志不足以确认具体 IPC 端点、失败原因或恢复方法。不能将其等同于普通目录黑名单，也不能以此为由放开整个 `workbuddy-expert` 子树。
3. 用户已在此后重启电脑；该动作本身不能证明原故障已经恢复。没有重新运行受阻命令来试探。
4. 新版离线校验器应逐步骤取得真实证据，遇到读文件失败、非零返回码、空值、空集合或不完整证据立即停止。它修复校验逻辑，不修复 WorkBuddy 宿主权限／通信。

## 后续处理

保留当前权限。通过 WorkBuddy 原生帮助与反馈入口提交问题时，可先使用本报告中的脱敏时间、版本、事件类型和 `ipc_fail`／`sandboxDenied=true` 摘要，请宿主方确认安全检查通信及资源归因为何失败。原始运行日志可能包含对话、命令和账户信息，不自动上传或复制到发行包。

只有宿主问题得到处理、原生权限流程明确允许目标操作后，才在该环境继续校验与安装。不要改名、搬移文件、换等价工具或关闭沙箱来绕过此前的拒绝。

参考：WorkBuddy 官方[权限与安全沙箱](https://www.workbuddy.cn/docs/workbuddy/From-Beginner-to-Expert-Guide/Function-Description/Permission-Modes)、[帮助 FAQ](https://www.workbuddy.cn/docs/workbuddy/From-Beginner-to-Expert-Guide/FAQ)、[更新日志](https://www.workbuddy.cn/docs/workbuddy/Changelog)。官方资料没有定义本次日志字段的内部协议；以上字段事实来自本机日志，IPC 原因判断保留为线索。

本次只读定位宿主日志并撰写脱敏报告；没有读取密钥值用于认证，没有输出凭据或原始命令，没有访问网络服务执行生成，没有部署或修改生产数据。
