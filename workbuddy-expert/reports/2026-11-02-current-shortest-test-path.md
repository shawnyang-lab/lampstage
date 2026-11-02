# 当前最短测试路径：专家 Skill 可测试性

- 日期：2026-11-02（Asia/Shanghai）
- 目标包：WorkBuddy 本机 `lampstage-creative-expert/0.12.2-vrd-dev.1`
- 源码分支：`codex/20261101-expert-source-baseline`
- 用于复刻目的触碰受限 Hypit 源码：否
- 两条六秒旧视频：仅诊断案例，不重试

## 已可在本机无费用完成

1. **安装包发现**：确认目标版本目录存在，`plugin.json` 版本正确，头像和三连接声明存在。
2. **本地 MCP 合同发现**：启动 `scripts/vrd-customer/lampstage-customer-stdio.mjs`，发送 MCP `initialize` 和 `tools/list`；预期 `initialize` 成功、工具数为 14。此次结果符合预期。
3. **认证只读检查**：当前环境已有配置凭据，因此只调用 `vrd_check_connection {}`。本次结果为：`authenticated=true`、`private_library=available`、`video_contract_version=lampstage-video-readiness@1`、`reference_video.available=true`、`original_images.available=true`。没有输出或记录任何凭据值。
4. **离线输入绑定与模式互斥**：用脱敏 fixture 检查参考片必须带 motion 文件/资产，原创模式必须是三张有序参考图且不能带 motion；校验素材路径、角色、顺序、SHA、segment 和请求秒数。
5. **离线门禁与编排**：运行预算、图片尝试次数、preview/prepare、单次提交、恢复和失败关闭测试；只生成本地 manifest/记录，不生成远程任务。
6. **离线交付证据解析**：检查 provider 回执、下载 SHA、解码状态、审核状态和未知结果分类；不把上游成功自动标成平台验收成功。

已执行的回归命令及结果：`67 passed, 1 skipped, 282 subtests passed`；`compileall` 通过。

## 必须等待真实宿主或 Provider 的步骤

- WorkBuddy 原生界面导入、专家显示、头像显示和原生连接表单；
- 线上 `tools/list` 与远程图片/人物/视频 capability 快照；
- 真实素材上传、服务端 preview、平台预算确认、提交、状态轮询、下载、解码、逐段/完整审核和交付回执；
- Provider 的真实媒体合同、费用和商业接受。

只读认证成功证明当前连接和视频 readiness 合同可读，不能替代上述真实链路验收。下一步 live 之前仍需保留用户授权、预算、输入权利和回滚引用。

## `director-contract.md` 差异与最小动作

源码修正版 SHA-256：`030fe978...e46fc6`；已安装包文件 SHA-256：`d5b520fb...31af9`。差异只是把包内说明从供应商专名改为更中性的受限上游运行时表述。

若只需要继续本机离线测试，可以继续使用当前已安装包，差异不影响本地 bridge 的 14 工具合同。若要让 WorkBuddy 用户看到源码修正，最小动作是：以源码基线重新生成一个新的私审 ZIP，更新 manifest/source-provenance 和字节门禁，校验后安装新版本；不要直接改旧 ZIP、旧 provenance 或生产包。新包仍需保持 `private_review` 和不可分发标记，直到另行完成宿主与 Provider 验收。

## 直接执行清单

- [ ] 核包：ZIP、manifest、来源哈希、文件哈希一致。
- [ ] 原生导入：确认名称、版本、头像和三连接。
- [x] 本地 bridge `initialize`/`tools/list`：14 个客户工具。
- [x] 只读 `vrd_check_connection`：认证和两种视频 readiness 均可用。
- [x] 离线绑定/模式互斥/预算/编排/交付证据测试。
- [ ] 真实上传与 preview：需 Provider 链路。
- [ ] 真实提交、下载、解码、审核和费用验收：需单独 live 授权。

本次没有创建任务、调用供应商生成、扣款或重试旧任务。
