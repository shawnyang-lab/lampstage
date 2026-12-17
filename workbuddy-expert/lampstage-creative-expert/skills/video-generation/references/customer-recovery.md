# 保留原任务身份的恢复

先看平台给出的下一步。若 `attention` 同时返回 `awaiting_result / interrupted / poll` 和有效间隔，平台仍在核查原单。用 `vrd_follow_platform_video` 有界跟踪，按提示间隔查询，不得换号。若返回 `manual_review` 或 `submission_unconfirmed`，停止自动操作，保留原单、回执及查询时间。此时尚不能判断供应商未收到请求。后续复核仍用原请求查询。原单确实完成后再取片，绝不自行关闭、退款或重投。

新客户任务始终保留原 `project,budget_root,request_id`。超时、断开、损坏响应或费用回执缺失不证明创建失败；禁止换ID重复POST、自动切模型或回退历史视频链。

本地仍为prepared且从未进入submitting的请求，才属于首次提交分支：恢复就绪、刷新preview/报价并核原授权后提交一次。已经进入submitting或submission_unknown的，继续按原ID查询；404、没有费用回执、预算仍够或推测请求没发出，都不能把未知态改回prepared重投。不得编辑账本消除未知态。

1. 用 `vrd_call_record {project,budget_root,request_id}` 读本地安全记录，核原请求和准备内容，不把历史缓存当当前平台事实。
2. 用 `vrd_recover_video {project,budget_root,request_id}` 读原任务。查询间隔尊重返回提示并保持有界；暂未完成时保留原ID，不能以轮询结束为由重建。
3. 仅用户授权的恢复操作需要对账时才加入 `reconcile:true`。实现先GET最新原任务，仅当前next_action允许reconcile时才对同一ID提交空对象；旧响应不能授权新的reconcile。恢复不创建新视频。
4. 401使旧会话归属失效，按[连接规则](../../../references/connector-setup.md)重新认证；不在聊天索取密钥，不用另一个连接的成功替代。缺归属合同的连接不能访问私有分析档案。
5. 完成后用 `vrd_download_video {project,budget_root,request_id}` 获取原任务已授权输出，核摘要与解码；不改用返回内容中的任意外部地址。下载结果仍标记pending_local_review，进入[审核流程](customer-review.md)。

若原任务保持 `queued` 且 `pool_unavailable` 状态、状态 revision 连续 10 分钟不变，`vrd_follow_platform_video` 返回 `workflow_status: "queue_stalled"` 和 `next_action: "manual_review"`。这只是停止等待的诊断，不会取消、重投或改变费用。

`vrd_budget_status {budget_root}` 显示认证账户余额，并在存在时附带本地历史记录。费用只使用安全回执投影中的Token事实；unknown、unavailable、缺回执、过旧回执均不能算0，退款也不自动授权另一笔生成。历史最近回执可供说明，但只有本次有效回执能结算；认证账户余额不因本地历史账本异常而失效。

当前版本保护“较新退款 → 完成但无回执 → 旧扣费回执”的情况：旧回执不会被当成当前确认，也不会借旧缓存释放预留；恢复到有效最新回执后才幂等结算。不会自动回滚或迁移此前版本可能产生的错误历史。发现旧账本不一致时保留证据交人工核对，不重写历史来掩盖问题。

已有历史整片ID只按服务实际支持的安全读取/回收合同处理，不把旧ID迁入新客户请求，也不调用历史create/prepare/render/assemble重新制作。图片结果不明另按[图片恢复规则](../../image-generation/references/multi-reference-images.md)，不能用视频列表推定图片未创建。
