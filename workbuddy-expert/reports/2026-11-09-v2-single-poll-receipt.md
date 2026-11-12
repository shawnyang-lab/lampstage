# v2 单次轮询与闭环回执

- 日期：2026-11-09（Asia/Shanghai）
- 项目：C:\Users\boss0\Desktop\05-项目文件夹\网站制作\lamp-saas-mvp-next\workbuddy-expert\projects\kids-clothing-source-visible-test-20261103
- budget_root：C:\Users\boss0\Desktop\05-项目文件夹\网站制作\lamp-saas-mvp-next\workbuddy-expert\projects\kids-clothing-source-visible-test-20261103\budget
- 本轮限制：只对原 request 执行一次 max_polls=1；没有 prepare、submit、生成、重试、重新上传、第三个请求、seg-2、连接变更、Computer Use、凭据/账本正文读取。

## 单次 follow

入口：active 安装目录的 scripts/vrd-customer/lampstage-customer-stdio.mjs。

发送内容：一次 MCP initialize，随后一次 vrd_follow_platform_video，参数为原 request_id 和 max_polls=1。入口只返回 initialize 响应，随后输出 Customer MCP process interrupted.，没有返回 tools/call JSON 响应。

本地请求记录随后显示该次 follow 已把原记录推进到：

- request_id：kids-source-visible-20261108-seg-1-v2
- LampStage video_call_id：vc_c1bc38f3487911988545f87d57923dccaa47daa0937be9842c70867d2b7889b1
- 第三方 task ID：unknown
- remote_status：completed
- workflow 状态：completed
- workflow next_action：download
- 远程输出摘要：SHA 06d67e7469fc12e051b14663d0ba6ccae39cf5772aa03813e4f0f021b4b709f5，4414503 bytes，6.583333 s，720×1280；fps/frame_count/has_audio 未由本地摘要填充。

## completed 后下载闭环

因本地 workflow 明确为 completed 且 next_action=download，按用户授权只调用一次 vrd_download_video。该入口同样只返回 initialize 响应，随后输出 Customer MCP process interrupted.，没有返回 tools/call JSON 响应。

本地检查发现：

- 没有 v2 最终输出文件或 workflow.output。
- 仅产生 0 字节临时文件：
  - candidates/seg-1/.download-ad93cy5d/output.mp4
  - 另有先前 0 字节临时文件 candidates/seg-1/.download-h4j039ik/output.mp4
- 因没有有效文件，未执行或声称 ffprobe/本地解码、时长、画幅、音轨校验通过。

## 计费与重复动作

- 本次未观察到新增扣费；本地摘要保留原请求的 10 platform credits 预留/已记录状态。
- 没有重试、重复提交、再次生成或上传。
- 由于 bridge 两次在响应前中断，本回执不能声称下载完成或输出验收通过；也不再重试。

状态：remote_status=completed_but_download_unverified；等待统筹决定后续宿主修复或人工处理。本报告不改变请求、不创建新请求。
