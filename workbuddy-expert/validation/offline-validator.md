# 离线发布包校验器

`../validate_expert_release.py` 是实际取证入口：读取明确指定的本地 ZIP、源码和 manifest，再执行已逐字节匹配的包内桥握手。0.10.1 检查原完整模式；0.11.0、0.11.1、0.11.2 和 0.11.3 同时检查完整模式和本地上传专用模式。它不安装、不修改输入文件、不解包复制到其他目录、不连接线上服务，也不申请或改变权限。

当前受阻的 WorkBuddy 操作不能用本工具重试或换工具绕过。只有目标路径和执行环境已获准时才可运行；任何拒绝立即停止，保留失败状态，由原生安全审计定位规则或通信故障。另一个环境中的成功不证明 WorkBuddy 可以读取或安装。

## 实际入口与纯判定器

| 文件 | 能确认什么 |
| --- | --- |
| [validate_expert_release.py](../validate_expert_release.py) | 在此次实际执行中完成文件取证、比较及本地桥握手，所有必需步骤通过才返回 `verified`。 |
| [fail_closed_evidence.py](fail_closed_evidence.py) | 仅评估调用者交来的合成／结构化证据；不能证明命令执行过。用于隔离回归，不是安装凭证。 |

实际入口依赖同目录树中的 `validation/fail_closed_evidence.py` 获取固定工具名称集合。不要只复制一个入口脚本便声称它可独立运行，也不要改用任意输入 JSON 作为实际验证结果。

## 获准环境中的用法

在本项目仓库根目录运行，Python 需支持当前脚本语法，Node.js 用于本地 stdin 握手。预期摘要来自独立发布记录，不能让命令用刚读出的实际摘要自动填充预期摘要。

```text
python -B workbuddy-expert/validate_expert_release.py --archive workbuddy-expert/releases/lampstage-creative-expert-0.11.3.zip --source workbuddy-expert/lampstage-creative-expert --manifest workbuddy-expert/releases/lampstage-creative-expert-0.11.3.manifest.json --expected-sha256 0EF21385156BB98F94EDE6238D5046CA90C4BC743E5B51C96D96EE1D353B9C10 --expected-version 0.11.3
```

可用 `--node` 指定已获准的 Node 可执行文件绝对路径；未指定时仅查询现有 PATH。此选项不用于绕过命令拒绝。校验器分别冻结 0.10.1 与 0.11.x 的原生连接器摘要；0.11.3、0.11.2、0.11.1 与 0.11.0 声明逐字节相同，复用同一固定摘要，握手版本仍精确匹配。两类声明不能混用，未知版本拒绝。历史版本仍支持其原始合同，但必须提供同一历史版本的源码；当前 0.11.3 源码不能拿来验证旧包。未来版本须先审阅并更新合同，不能改预期值把失败变成通过。

以下为当前 0.11.3 的成员数量（0.11.0 为 22、0.11.1 为 23、0.11.2 为 24）。成功返回退出码 0 和安全 JSON，其中 `status=verified`、`entry_count=24`、`tool_count=28` 表示完整兼容桥；受支持的 0.11.x 版本还返回 `local_upload_tool_count=2`。`declared_connection_count=2`、`declared_combined_tool_count=29`、`declared_remote_tool_count=27` 只是注册声明，`remote_live_verified=false`。`installed`、`online_verified`、`workbuddy_import_verified` 均为 false，不代表原生安装、线上服务或凭据认证已通过。

失败返回非零退出码和固定原因码，不回显原始异常、命令输出或秘密。没有 stdout、没有标准退出码、进程异常或工具层拒绝都没有成功证据；不能将它们当成空字符串相等、空集合相等或“文件已变化”。外部调用者也必须先检查工具是否成功返回，再检查退出码和完整结果；不能只查看复合命令最后的退出码。

## 校验内容

- 预期和实际 SHA-256 都为 64 位十六进制；ZIP、独立预期值及 manifest 摘要相同。
- manifest 成员数量为明确正整数；实际 ZIP 与全部源码文件集合精确相同，成员路径安全且不重复。源码中的额外缓存或文件也会失败，不静默忽略。
- 每个成员的 CRC、长度、SHA-256 及源码字节相同；损坏、缺失、重复或越界立即失败。
- 原生 `.mcp.json` 与冻结声明摘要相同；manifest 版本、Agent／技能注册路径存在。
- 每个待验模式仅发送 initialize 和 tools/list 两条本地 RPC；环境不带真实凭据。0.10.1 检查原 28 个工具，受支持的 0.11.x 版本先检查完整 28 个，再检查专用模式的 2 个精确名称与 `lampstage-local-upload` 服务名。任一步失败立即停止；UTF-8 解码失败也返回失败。

校验器不执行安装。宿主实际导入、运行与线上能力分别确认；代码、哈希和离线握手均不证明真实视频画面合格。

0.11.3 本轮全仓类型检查与最终 Expert 96 项回归均通过，详见[本轮适配审查](2026-10-18-target-appearance-adaptation.md)。0.11.2 的 8 个 desktop-auth 相关错误属于[当时检查结果](2026-10-17-windows-upload-path.md)，0.11.1 的 transaction/transact 错误属于[更早记录](2026-10-17-candidate-review-adaptation.md)，不混用时间点。此校验器的 verified 仅表示指定 ZIP 的文件和本地握手检查通过，不代表全仓类型、宿主或业务验收通过。
