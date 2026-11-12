# 客户视频真实宿主 follow 核验回执

日期：2026-11-08（Asia/Shanghai）
状态：真实链路完成一次，字段验收部分阻塞

## 调用范围

通过活动 `lampstage-customer-stdio.mjs` 入口，只执行了初始化和以下四个请求，顺序保持不变：

1. `vrd_check_connection`
2. `vrd_budget_status`
3. `vrd_call_record`
4. `vrd_follow_platform_video`，原 request_id，`max_polls=1`

没有调用 prepare、submit、上传、重新上传、生成、重试或 seg-2。

## 结果

- 初始化协议：`2025-03-26`
- 服务端：`vrd-lampstage-customer/0.1.2-dev`
- 认证：`authenticated=true`
- 私有库：`available`
- 视频 readiness：reference_video 和 original_images 均 available
- 预算：最大 20 Token，已承诺 10，剩余 10，视频尝试 `used=1 / remaining=1`
- 原任务：`remote_status=completed`
- 原 `video_call_id`：`vc_5f12ba5c258d422801f05f05bed140d2ec8969af4aec5f6a650c8037b2701bf4`
- 原输出 SHA：`b47de5229ed94e8f41536f7263d2f0ec7aaf631d03b5a35837825cd021f563a4`
- follow：`provider_status=completed`、`download_status=verified`、`output_verified=true`
- `raw_execution.next_action=download` 已单独保留
- `candidate_acceptance=pending_local_review`

follow 的 `output_verification` 已返回全部字段名，但历史 output 记录没有保存媒体 metadata，因此本次宿主返回的 `size_bytes`、`duration`、`width`、`height`、`fps`、`frame_count`、`has_audio` 均为 `null`。本机只读 ffprobe 显示真实文件为 4,035,546 bytes、720×1280、24 fps、158 帧、6.583333 秒并含音频。

这次 follow 命中了已有 `output_verified` 记录，没有重复下载，没有产生新费用。没有再次 follow。

## 阻塞与候选修复

当前 active 宿主 `lampstage_customer_calls.py` SHA 为 `7787fecb5bb91641068fde84a60a5ab9aca73bb65e1c04dbb7ed261511cce058`。兼容性修复已在候选 v2 中完成，候选 SHA 为 `e54f4e90067d872525888e82253a286d78965f57c1b71e8f17f3de0362e0231b`，候选 ZIP SHA 为 `d6c5b98f310b997ceff6c9e824034cb899e5335c3aa50ecd2c399518a347b3b3`。

候选 v2 会在历史 output 缺少 metadata 时对本地文件重新做媒体校验，不下载、不访问供应商。当前 active 尚未切换到该兼容性补丁，因此本次真实宿主字段验收不能记为完整通过。

首次尝试因 bridge 在 stdin EOF 后提前返回 143，没有产生业务回执。随后保持 stdin 到五个响应全部返回后重跑一次，以上结果来自这次唯一成功的真实 follow。未触碰凭据值。

## 最新重连核验

用户再次启用连接后，active 已加载兼容修复 `lampstage_customer_calls.py` SHA `e54f4e90067d872525888e82253a286d78965f57c1b71e8f17f3de0362e0231b`。按同一顺序完成一次成功核验，follow 结果已完整投影：

- `provider_status=completed`
- `download_status=verified`
- `output_verified=true`
- `raw_execution.next_action=download`
- `candidate_acceptance=pending_local_review`
- `file_path` 已存在
- `sha256=b47de5229ed94e8f41536f7263d2f0ec7aaf631d03b5a35837825cd021f563a4`
- `size_bytes=4035546`
- `duration=6.583333`
- `width=720`、`height=1280`
- `fps=24.0`、`frame_count=158`
- `has_audio=true`
- `asset_id` 为原视频调用对应资产 ID

本次命中已有 output_verified 记录，兼容路径只读取本地文件并投影 metadata，没有新下载、没有新扣费、没有重复生成或重试。真实链路当前字段验收通过。
