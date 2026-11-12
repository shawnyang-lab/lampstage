# seg-1 submit 与轮询回执

日期：2026-11-08（Asia/Shanghai）

宿主专家已按冻结规则对原 request_id 执行一次 submit。记录如下：

- request_id `kids-source-visible-20261103-seg-1-v1`
- video_call_id `vc_5f12ba5c258d422801f05f05bed140d2ec8969af4aec5f6a650c8037b2701bf4`
- state `remote_observed`
- remote_status `queued`
- request_sha256 `63c2624bf31f8104bcdb52570737d3b9de6b7e4d0c36e0aba8730abd6236ba8c`
- billing `charged=10`、`refunded=0`、`net=10`、receipt revision 1
- `output_sha256=null`
- `next_action=poll`、`poll_after_seconds=5`

submit 计数为 1。没有重试、重新上传、换 request_id、下载或触碰 seg-2。扣费为 10 platform_credits，第三方任务仍处于 queued，尚未取得明确终态或输出文件。

后续只读 poll 在宿主 UI 输入聚焦异常时未能可靠发出，最后可信状态保持 `queued`。按规则停止并保留原任务，不把 queued 解释为 completed 或 failed。
