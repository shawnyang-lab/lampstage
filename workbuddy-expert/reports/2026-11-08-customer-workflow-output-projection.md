# 客户视频 follow 回执投影修复候选回执

日期：2026-11-08（Asia/Shanghai）
状态：候选已重建，未覆盖 active 宿主包

## 修复内容

只修改 `workbuddy-expert/` 内客户视频离线链路。

- `lampstage_call_core.py` 在下载校验后生成 `size_bytes` 与媒体投影，包含 duration、width、height、fps、frame_count、has_audio。
- `lampstage_customer_calls.py` 的 `follow` 返回 `provider_status`、`download_status`、`output_verified`、`candidate_acceptance`、`raw_execution` 和 `output_verification`。
- `raw_execution` 保留服务器返回的 `execution.code`、`reason_code`、`next_action`、`poll_after_seconds`。本地下载完成状态单独由 `download_status=verified` 与 `output_verified=true` 表示。
- 成功结果的 `candidate_acceptance` 为 `pending_local_review`，不会冒充内容已接受。
- 下载失败返回 `download_status=failed`、`failure_code` 以及原 `request_id`、`video_call_id`、`provider_task_id`（若记录存在），不触发重试。
- 已有本地 `output_verified` 记录重复 follow 时只校验本地文件和既有 SHA，不重复下载或扣费。

## 离线验证

```text
C:/Python314/python.exe -X utf8 -B -m unittest workbuddy-expert.lampstage-creative-expert.scripts.vrd-customer.test_transport workbuddy-expert.validation.test_lampstage_transport -v
Ran 21 tests in 0.595s
OK
exit=0
```

另外 `py_compile=0`，`git diff --check` exit 0。新增和强化的离线覆盖包括本地已有 output、完成后下载校验、下载失败、媒体 metadata 投影、provider execution 分层和重复 follow 幂等。

## 候选包

- ZIP：[lampstage-creative-expert-0.12.2-vrd-dev.1.zip](../releases/lampstage-creative-expert-0.12.2-vrd-dev.1.zip)，69 个文件，SHA-256 `0b3706a7643569ab6b7546d64d55075604c5ea395dd6651e2676af85823eacd8`。
- manifest：[lampstage-creative-expert-0.12.2-vrd-dev.1.manifest.json](../releases/lampstage-creative-expert-0.12.2-vrd-dev.1.manifest.json)，SHA-256 `56b4e7e1c428bb8518cb8ce79b74863cc81495667a6386c5eb0bede71ebe1638`。
- ZIP 成员与 manifest：69/69 匹配。
- 候选 `lampstage_call_core.py` SHA-256：`3bbe80f9165fa01d5bd912c1019737905a006bf7d2c0ddc36f4ac025ad87418a`。
- 候选 `lampstage_customer_calls.py` SHA-256：`7787fecb5bb91641068fde84a60a5ab9aca73bb65e1c04dbb7ed261511cce058`。
- 候选 `test_transport.py` SHA-256：`d52fb31845156d57aa73e889f9a3e4ba5c9397894cbd6181ab53ca33c6b87c78`。

当前 active 宿主包未覆盖，仍保留此前版本的 `lampstage_call_core.py` SHA `0de97982565e887bc1c3702ce074c494c2e1a97c7f1520168822cdc293d6a315` 和 `lampstage_customer_calls.py` SHA `d9b8029990ae9339e5206d07fe5e633134d847954e9b7d123d0a010e5366e7b1`。

## 边界

本轮未调用真实 customer tool、provider、check_connection、budget、prepare、submit、follow、download、retry 或生成。没有产生费用。没有修改 active 安装、生产、数据库、连接凭据或 `mcp.json`。Hypit 源码未触碰。

候选版本号保持 `0.12.2-vrd-dev.1`，因此安装时必须以本回执中的新 ZIP/manifest SHA 为准，不能依据旧候选包的 SHA。

## 兼容性补丁候选 v2

真实宿主核验发现，历史 `output_verified` 记录可能只有 file_path、sha256、asset_id。候选 v2 在幂等 follow 路径对本地已存在文件重新执行媒体校验，补齐 size_bytes 与媒体字段，不触发下载或供应商请求。

- 离线测试：22/22 OK
- 候选 ZIP SHA-256：`d6c5b98f310b997ceff6c9e824034cb899e5335c3aa50ecd2c399518a347b3b3`
- 候选 manifest SHA-256：`32eae0be426ec63aaa919b61d2dd37e5ab864d94e5989089f2c2c33e0141ebd3`
- 候选 `lampstage_customer_calls.py` SHA-256：`e54f4e90067d872525888e82253a286d78965f57c1b71e8f17f3de0362e0231b`
- 候选 `test_transport.py` SHA-256：`bfb29e39fe589ab7b134e62d91e8b5063ed5c6ad10c507555cb398b2bc1814e2`
