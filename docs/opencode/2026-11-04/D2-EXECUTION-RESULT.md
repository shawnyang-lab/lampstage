# D2 当前指令执行结果

执行时间：2026-11-05（Asia/Shanghai）。起点：当前 `codex/opencode-longrun-20261104` 工作树；本记录不复用旧 D2 结论，不代表真实宿主调用已发生。

## 本地核验

- package/manifest：67 文件、67 唯一路径、ZIP成员大小/SHA全部匹配。
- archive SHA256：`53413fb3715746d42e751ec35b2cdf4c8a056ecb044b289bea1959a0a7b8c3ca`
- manifest SHA256：`39030e2ae3c361fa07c3171d81119b7886360a3998e2320da970ad48ceaf97ff`
- verified-package 是与上述 candidate ZIP/manifest 交叉核对后的67文件解包目录；它本身没有独立 manifest 文件。
- validator：exit 0，`ok=true`，seg-1/seg-2 `ready_for_review`，`generation_authorized=false`。
- plan review：exit 0，`seg-1=pass`、`seg-2=pass`。
- pending 参数：稳定 request_id 已核；两段 `motion_asset_id=null`；每段 `max_platform_credits=10`；没有 `delivery_policy`。

原生日志：`.codex-tmp/opencode-rework-20261104/d2-execution/validator-command.json`、`validator.stdout.json`、`plan-review-command.json`、`plan-review.stdout.json`、`package-check-final.json`。

## 宿主核验

- `WorkBuddy.exe` 进程存在，但本 OpenCode 会话没有 WorkBuddy/customer MCP 工具命名空间，也没有 `workbuddy` CLI。
- 当前 `.mcp.json` 静态声明了 `lampstage-customer-video` stdio 入口和 14 项客户工具；入口文件存在，Node/Python 邻接文件存在。
- 按当前 D2 明确边界，没有在终端直接启动 `lampstage-customer-stdio.mjs`；否则会把普通 stdio 进程冒充成宿主已连接工具，也无法证明原生认证状态。
- 没有读取、打印或导出 `LAMPSTAGE_API_KEY`；没有调用 `vrd_check_connection`、`vrd_budget_status`、`vrd_call_record`、`vrd_upload_media`、`vrd_prepare_platform_video`、`vrd_submit_platform_video`、`vrd_recover_video`、`vrd_download_video`。
- 实际调用计数：upload=0、prepare=0、quote=0、submit=0、generation=0、download=0；没有真实输出。

## 阻塞与下一步

阻塞是当前 OpenCode 会话没有可调用的 WorkBuddy 原生 customer MCP 工具入口；WorkBuddy 进程存在不能证明连接、认证、guide 远端归属或预算有效。

用户需在 WorkBuddy 原生连接中加载当前 D2 指定的独立 candidate staging，然后依次执行 `vrd_check_connection`、`vrd_budget_status`、`vrd_call_record`。只有真实 guide ID/SHA核对通过后，才按原授权一次 prepare；quote/request_sha 与参数一致后，才可一次 seg-1 submit。当前没有任何真实平台调用可以恢复或继续。

未触碰受限 Hypit 源码：否。

---

# 追加：WorkBuddy 原生宿主实测（2026-11-05 12:00 Asia/Shanghai）

本节由具备 customer MCP 工具命名空间的 WorkBuddy 会话执行；上一节（OpenCode 会话无工具入口）结论作废。

## 连接

- 当前宿主原 `lampstage-customer-video` 指向已安装插件目录，其 prepare 路径文件与候选包**仅差 CRLF/LF**；真实差异在 `original_bindings.py`、`original_call_contract.py`、`source_bindings.py`、`validate_plan.py`，并且候选包独有 `source_audio_scope.py`。
- 按 D2 §1 未复用该连接，另建独立测试条目 `lampstage-customer-video-d2test` 指向 verified-package；用户已信任，14 项客户工具加载（PID 11656）。原条目未改。

## 逐节结果

| 节 | 动作 | 结果 |
|---|---|---|
| 2 | validator / plan_review | exit 0，ok=true，seg-1/seg-2 pass |
| 3 | `vrd_check_connection` | authenticated=true，`lampstage-video-readiness@1`，reference_video.available=true |
| 3 | `vrd_budget_status` | max 20 / committed 0 / reserved 0 / remaining 20；attempts 2 用 0 |
| 3 | `vrd_call_record` seg-1 | `invalid_local_record`（state 文件不存在 = 确实无原请求） |
| 4 | `vrd_upload_media` guide seg-1 | 1 次，asset `cmw30u41n01ndo0157fvy10fk`，sha256 `5f79563a…200c` 与冻结值一致 |
| 5 | `vrd_prepare_platform_video` | **失败：`invalid_request`（HTTP 400 兜底码）** |

## prepare 失败归因

已排除（逐条有据）：

1. prompt 传输错误——转录后本地复算 SHA 等于 `dc2d072cbab74f8223d29443dfc3e5ab01c6d89d3e2c76dd6f225af414b9dd0d`，3690 字符、14 个 CRLF。
2. 本地参数/计划冲突——全部本地校验通过（若失败会抛 `plan_reference_mismatch` 等具名码，而非 400）。
3. 参考图归属与内容——`list_character_assets` 返回本账号上全部 6 张参考图，SHA 与本地逐一致（含 seg-2 起始帧）；D2 原标的 `historical_id_pending_current_owner_and_sha_validation` **就此解除**。
4. 时长与数量——`video.single_call` 允许 5–15s、1–6 参考，本次 6s / 6 参考合规。
5. 构建差异——preview body 构造在两处构建中逐字节等价（仅 EOL 不同）。
6. 本地授权读取——`_platform_authorization` 只读本地账本，不发起网络请求。

未排除的最可能原因：账户计费模式为 `internal_test`，且 `capabilities.billing.standard_price_requires_configuration=true`、`internal_test_quoted_credits=0`；同 key 连接实测 `billing.mode=internal_test`、`credit_balance=5 platform_credits`。平台无法产出 `platform_credits` 正报价时，preview 在到达客户端报价校验前即被拒，`single_call_price_unconfigured` 一类码不在 transport 白名单内，被归一为 `invalid_request`。此为推断，未经服务端码确认。

## 计数与状态

upload=1（seg-1 guide）、prepare 尝试=1（失败，未写 `requests/lampstage/`）、quote=0、submit=0、generation=0、download=0。未扣费。seg-2 未触碰。未使用任何历史 create/prepare/render 入口。未改计划、未重传参考图、未换 ID、未重试。

## 追加二：回执核对 + 第二次（也是最后一次）prepare（2026-11-05 13:05）

### 原上传回执核对

| 项 | 值 |
|---|---|
| asset_id | `cmw30u41n01ndo0157fvy10fk` |
| 平台返回 sha256 | `5f79563a4761bcd7b20e5a53a3c5eac826f563ae120ea6e1347dc51efcf3200c` |
| 当前 guide 文件 sha256 | 同上（4616459 字节，mtime 2026-11-01 08:33:44，未改动）|
| D2 冻结值 | 同上 |

结论：asset ID 不是 unknown；SHA 三方一致。**未重新上传**（upload 总计仍为 1 次）。

限制说明：现有 14 项客户工具不含"按 asset ID 反查视频资产"的只读接口，无法独立二次查询该资产 SHA。可用的最强交叉校验是 `_preview` 内的 `remote_input_mismatch` 比对（平台返回 motion_asset.sha256 与本地 guide sha256），但该校验位于 HTTP 200 之后，本次未到达。

### 无 submit 痕迹（四处互证）

1. `requests/lampstage/` 目录不存在——从未写入 prepare 记录。
2. `records/jobs.jsonl` 仅 1 条 `init`，无 `lampstage_single_call` 事件。
3. `.vrd-locks/submission.lock` 内容为 `0`。
4. `records/cost.jsonl` 不存在；`vrd_budget_status` 仍为 max 20 / committed 0 / reserved 0 / remaining 20、attempts 2 用 0。

### 第二次 prepare（按指令只执行一次）

- 入参：`request_id=kids-source-visible-20261103-seg-1-v1`、`segment_id=seg-1`、`motion_asset_id=cmw30u41n01ndo0157fvy10fk`、`max_platform_credits=10`、六参考原顺序、无 `duration`、无 `delivery_policy`。
- prompt：与首次相同字节（转录校验 SHA `dc2d072c…dd0d`）。
- 结果：**`invalid_request`（HTTP 400），与首次完全一致。**

因此：**无 quote，无 request_sha**——prepare 未成功，记录未写入。平台拒绝是确定性的，不是瞬时抖动；22 分钟间隔不改变结果。

### 最终状态

upload=1、prepare 尝试=2（均失败且无记录）、quote=0、submit=0、generation=0、download=0。预算未消耗，尝试次数未占用。seg-2 未触碰。未重传 guide、未换 request_id、未改输入、未走历史入口、未重试。按指令停止。
