[已准备：01发送后执行]
# C05：接入真实交付类型与媒体元数据

属于已授权持续长任务。04唯一写两组件apps/web/components/account/VideoDeliveryPanel.tsx与VideoJobManager.tsx；新增scripts/tests/video-delivery-contract.test.ts，可按新增合同补原video-delivery-kind.test.ts但保留旧兼容场景。报告tasks/reports/coordination-20261025/C05-delivery-contract.md，证据.codex-tmp/round06-C。不开新制作器、不改后台/计费/说明页/构建。

先读B02b-1-customer-contract.md和固定合同.codex-tmp/round05-review/B02b-1/apps/web/lib/video/template-contracts.ts、delivery-service.ts。C04已限定接受；本卡接已实现的新delivery.kind/output.kind/review_state及nullable媒体字段，不等待未来账本。

- delivery为single_call或assembled_video；output为generated_clip或assembled_video。将列表kind作为现有上下文，响应显式kind参与确定显示；任何冲突/未知都中性且关闭反馈，不能因缺省列表标识而忽略single_call响应。旧响应完全缺kind沿C04历史兼容，保留原服务端反馈、SHA、busy及错误门禁。新assembled_video明确支持，但completed/类型不等于质量已通过。
- 单次生成显示生成素材、待本地审阅，永不出现整片反馈/模板入口；不能由未知review_state变成通过。校验当前job_id、SHA和基本响应形状，输出SHA冲突不展示可操作下载。保留会话失效/迟到响应/切换任务清理。
- 使用可信账户交付响应的当前输出链接及下载链接；nullable source.url时不渲染无效source播放器/链接。不要自行退回固定output地址绕过后端给出的无输出。只允许现有同源账户媒体入口或原已支持的受控私有签名URL，不新增任意脚本URL能力；保持下载身份。
- 展示实际存在的时长、尺寸及size/SHA（有用且简洁），fps/frame_count/has_audio为null时显示未知或省略，不能补0、30fps、静音。媒体显示只用output.media，不拿input或source推算。仍保留播放失败重试和原任务ID。
- 账户列表并未返回execution或billing_receipt，本卡不新增按钮、不请求Key专用端点、不假造恢复/费用状态。两处合同尚待后批接线，不声称所有C01缺口关闭。

用真实组件/既有esbuild+浏览器fixture，无Next/网络/秘密；覆盖新single/assembled、旧缺kind、矛盾/未知kind与review_state、null source/媒体字段、输出SHA不一致、无输出、401及迟到响应、zh/en+390/1280宽度。原C04兼容场景仍通过。相关typecheck/lint及必要隐藏检查，保留初次失败和修复证据，报告新增断言与范围。当前03后续可能改schema/账本，和构建子任务独立变更不得归入04；并行类型失败先定位，不修改他方文件。

交实际增量、哈希、日志，停在01/05复核，不自行操作WorkBuddy或发消息。
