# 客户视频自动轮询与下载候选回执

日期：2026-11-08（Asia/Shanghai）

本轮只修改 `workbuddy-expert/`。代码通过新的 `vrd_follow_platform_video` 工作流入口实现单次执行内的轮询、终态失败落账和完成后下载校验。客户工具只提交一次，后续恢复使用原 request_id 与 LampStage video_call_id。进程中断后从本地 `workflow` 记录继续，重复 follow、恢复和下载保持幂等。

持久记录包含 request_id、video_call_id、provider_task_id、request_sha256、preview quote/unit/billing_mode、poll 状态、执行原因、失败时间、输出 SHA 和下载状态。provider failed 会记录明确 failure_code、时间和原 ID。unknown、submission_unknown、read_error、完成后下载失败和质量审核失败不会触发重发。

`bounded_retry@1` 只通过纯判定函数允许服务端有界策略，必须同时满足显式策略、失败类型、预算余量、尝试次数、账号就绪和有效租约。客户代码不自行重新 submit。省略 `delivery_policy` 时判定为 `delivery_policy_omitted`。

离线验证：

```text
C:/Python314/python.exe -X utf8 -B -m unittest workbuddy-expert.lampstage-creative-expert.scripts.vrd-customer.test_transport workbuddy-expert.validation.test_lampstage_transport -v
Ran 21 tests in 0.768s
OK
exit=0
```

覆盖 queued→running→completed→download→output_verified、provider failed、unknown 停止、完成后下载失败、进程重启恢复、重复 follow 幂等、有界重试上限和省略策略不重试。`py_compile`、`git diff --check` 和包构建均为 exit 0。

本轮没有真实 customer tool、provider、prepare、submit、generation、download 或 retry 调用。没有安装候选包，没有覆盖 active 宿主，也没有修改当前已提交 seg-1 记录。

候选包仍需宿主所有者通过支持的导入或更新流程安装后才会生效：

- ZIP：[lampstage-creative-expert-0.12.2-vrd-dev.1.zip](../releases/lampstage-creative-expert-0.12.2-vrd-dev.1.zip)，69 个文件，SHA-256 `5cebf88df82a3ebe68899b407caef089da39ae64251a32b503b9dd960d9737e3`。
- manifest：[lampstage-creative-expert-0.12.2-vrd-dev.1.manifest.json](../releases/lampstage-creative-expert-0.12.2-vrd-dev.1.manifest.json)，SHA-256 `991c68f1c718fc70fbd77c23342d4575ff59086869c0d2c3d594f5b86ef63ab0`。

当前宿主没有后台常驻服务能力的证据。本候选支持单次专家执行内闭环和从本地记录恢复，不能宣称跨会话后台持续运行。
