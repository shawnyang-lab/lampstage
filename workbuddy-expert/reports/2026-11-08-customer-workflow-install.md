# WorkBuddy 客户视频候选包安装回执

日期：2026-11-08（Asia/Shanghai）
状态：已切换，宿主桥接等待人工重连

## 安装范围

用户已授权将候选包切换到 WorkBuddy 活动安装目录。切换前停止了旧 customer bridge 进程 PID `22228` 和 `30632`，仅保留原活动目录作为回滚副本。没有停止或修改 `lampstage-http.mjs --local-upload-only` 进程。

- 活动目录：`C:\Users\boss0\.workbuddy\plugins\marketplaces\my-experts\plugins\lampstage-creative-expert`
- 原活动目录回滚副本：`C:\Users\boss0\.workbuddy\backups\lampstage-creative-expert-0.12.2-vrd-dev.1-20261108-181114\active-original-hold`
- 备份 manifest：`C:\Users\boss0\.workbuddy\backups\lampstage-creative-expert-0.12.2-vrd-dev.1-20261108-181114\backup-manifest.json`
- 已消费的暂存目录：`C:\Users\boss0\.workbuddy\staging\lampstage-creative-expert-0.12.2-vrd-dev.1-20261108-181114\lampstage-creative-expert`
- 原活动文件数：68
- 候选暂存文件数：69
- 当前活动文件数：69

切换采用备份旧活动目录、再将已核验暂存目录移动到活动父目录的顺序完成。备份保留，未执行回滚。

## 包身份与清单核验

- 插件名：`lampstage-creative-expert`
- 版本：`0.12.2-vrd-dev.1`
- 候选 ZIP SHA-256：`5cebf88df82a3ebe68899b407caef089da39ae64251a32b503b9dd960d9737e3`
- 候选 manifest SHA-256：`991c68f1c718fc70fbd77c23342d4575ff59086869c0d2c3d594f5b86ef63ab0`
- 活动目录与候选 manifest：匹配，69/69 文件
- 活动 `lampstage_customer_mcp.py` SHA-256：`464356f5f59fe6494d42729fb67cb4f449d05b4ef3b8838faf4aa78f6e2bb5a0`
- 活动 `lampstage_customer_calls.py` SHA-256：`d9b8029990ae9339e5206d07fe5e633134d847954e9b7d123d0a010e5366e7b1`

实际工具声明 15 个：

`vrd_check_connection`, `vrd_upload_media`, `vrd_prepare_platform_video`, `vrd_submit_platform_video`, `vrd_follow_platform_video`, `vrd_recover_video`, `vrd_download_video`, `vrd_call_record`, `vrd_budget_status`, `vrd_project_status`, `vrd_reserve_image_attempt`, `vrd_find_analysis`, `vrd_store_analysis`, `vrd_assess_analysis_reuse`, `vrd_create_reuse_revision`

## 宿主重连核验

通过 WorkBuddy v5.9.3 的“我的专家”界面召唤了“本地视频复刻专家”，宿主打开了带有预填“免费检查本地运行环境和账户用量”的新任务界面。预填内容没有发送，也没有触发客户工具。

随后打开 Lampstage 连接配置的原生凭据表单并取消。没有读取、输入或打印任何凭据。连接器目录搜索 `Lampstage` 未找到可搜索的连接器条目。

只读进程审计结果：

- customer bridge 进程数：0
- 已停止的旧 customer bridge：`22228, 30632`
- 仍在运行的 `lampstage-http.mjs --local-upload-only` 进程：`35520, 20276, 40808, 49400, 26432, 3356`

因此当前尚未取得新 bridge 的 PID 或命令行路径，也没有进行 `initialize` 或 `tools/list` 的真实宿主调用。唯一后续动作是由用户在 WorkBuddy 连接器面板重新启用 `lampstage-customer-video`（Lampstage 客户视频），不要发送预填提示词。重连后只核对 bridge 命令行路径和 `tools/list`，不调用客户工具。

## 验证与费用边界

离线验证沿用本候选回执的实际结果：

```text
C:/Python314/python.exe -X utf8 -B -m unittest workbuddy-expert.lampstage-creative-expert.scripts.vrd-customer.test_transport workbuddy-expert.validation.test_lampstage_transport -v
Ran 21 tests in 0.768s
OK
exit=0
```

`py_compile`、`git diff --check` 和候选包构建均为 exit 0。安装核验期间没有调用 customer tool、provider、prepare、submit、follow、download、retry 或 generation，没有产生费用。

Hypit 源码未触碰。活动目录已切换，回滚副本仍保留，未部署生产，也未修改网站、数据库、mcp.json、连接器凭据或既有 seg-1 记录。

说明：活动 `.mcp.json` 的中文描述仍写“14项客户视频和分析档案工具”，实际脚本工具声明已是 15 个。本次未为安装任务扩大候选包范围修正文案。

## 用户手动重连后的只读核验

用户手动重新启用了 `lampstage-customer-video`。本地进程审计没有观察到持续运行的 customer bridge PID，仍看到 6 个 `lampstage-http.mjs --local-upload-only` 进程，未做处理。

随后直接调用活动目录中的同一入口 `scripts/vrd-customer/lampstage-customer-stdio.mjs`，仅发送 `initialize` 和 `tools/list`。入口返回成功：

- `initialize.protocolVersion`：`2025-03-26`
- `serverInfo.name`：`vrd-lampstage-customer`
- `serverInfo.version`：`0.1.2-dev`
- `tools/list` 数量：15
- `vrd_follow_platform_video`：存在
- customer tool、check_connection、budget、prepare、submit、follow、download、retry、生成和供应商调用：0

该协议核验是一次性进程，不能替代宿主常驻 bridge 的 PID 证据。当前可确认活动入口和 15 工具清单正确，宿主常驻进程仍待后续只读观察。
