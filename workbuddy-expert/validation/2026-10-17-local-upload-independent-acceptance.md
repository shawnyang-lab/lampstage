# Expert 0.11.0 独立复核

2026-10-17。用户要求在 Expert 聊天处理完 WorkBuddy 问题后，由统筹聊天独立复核。已通过 `wait_threads` 确认 Expert 的本轮任务完成后执行最终验收。本记录独立于实现者的审查记录，不改写其发布文件。

## 结论

代码规范与需求符合性两路复核均未发现需要阻断候选包的实质问题。统筹代理重新运行的专家测试、校验器测试和实际 ZIP 取证通过。可进入 WorkBuddy 原生安装及真实素材上传验收；宿主接入尚缺实际验证证据。

## 固定审查对象

| 对象 | SHA-256 |
| --- | --- |
| 0.10.1 基线 ZIP | `3622ddb41b55e44f2b26391141e29e6d726f920f2f39b598c536038f50bd85ef` |
| 0.11.0 候选 ZIP | `a56560a3a466130aa398fad73828fb318d143df8f9c72837aa28e9f92728e885` |

两包均为 22 个成员；9 个既有文件变化，没有增删成员。使用实际 ZIP 内容比较，未将共享目录里的无关未提交工作纳入差异。

- 原远程 `lampstage` 配置保持一致；新增独立 `lampstage-local-upload`，相对路径启动包内脚本。
- 本地模式同时限制工具发现与直接调用，只开放 `upload_local_asset` 和 `check_local_upload_connection`；旧完整桥保持 28 工具。
- 本地连接检查使用本进程凭据认证读取 `/account/usage`；原生密码字段通过环境占位符注入，不读取现有连接器密钥。
- 上传仍按精确文件路径、类型、大小、文件头验证后发送 multipart；权限拒绝返回固定不可重试错误，指引保留宿主原生处理要求。
- 本轮不增加生成调用。首次接入增加一次只读认证检查，以及用户在 WorkBuddy 原生流程中的专家更新和本地连接器凭据配置。

## 统筹代理实际重跑

1. 根目录运行全部九个 `scripts/tests/*expert*.test.mjs`：退出 0，dot reporter 输出 85 个通过标记，无失败标记。
2. 在 `workbuddy-expert` 运行 `python -B -m unittest validation.test_validate_expert_release validation.test_fail_closed_evidence -q`：`Ran 35 tests`，`OK`，退出 0。
3. 对实际 0.11.0 ZIP、源目录、manifest、上述固定摘要和版本运行 `validate_expert_release.py`，指定本机 Node 可执行文件：退出 0，`status=verified`、22 成员、完整模式 28 工具、本地专用模式 2 工具；声明远程 27 + 本地 2，合计 29。

第三项明确返回 `installed=false`、`online_verified=false`、`workbuddy_import_verified=false`、`remote_live_verified=false`。这轮没有重新执行应用 TypeScript 类型检查；实现者记录的类型检查通过不作为统筹代理的新跑结果。

## 委派与验收责任

实际 `collaboration.spawn_agent` 参数：`expert011_standards_review` 与 `expert011_spec_review` 均为 `model=gpt-6-sol`、`reasoning_effort=medium`、`fork_turns=none`。前者只读检查规范、隔离、错误和凭据边界；后者只读对照[任务规格](../../tasks/2026-10-17-expert-local-upload.md)检查缺失、实现错误及范围偏移。二者均无实质发现。统筹代理独立核对包差异、运行上述测试并负责最终判断。

## 待实机验收

- WorkBuddy 通过原生流程完成新版更新，当前会话实际发现两个本地工具。
- 在原生凭据表单配置本地连接器，并通过一次真实的认证只读检查。
- 宿主原生授权有效后，按用户选定路径上传图片和视频，核对真实资产响应。已有拒绝不因新工具而自动获得重试授权。

此次复核没有操作 WorkBuddy 安装或凭据表单，没有读取密钥、用户素材或宿主账户配置；没有线上请求、真实上传、付费生成、生产部署、数据库修改或源码修复。用于复刻目的触碰 Hypit 源码：否。
