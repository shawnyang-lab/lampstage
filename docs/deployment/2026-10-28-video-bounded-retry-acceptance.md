# 2026-10-28 视频有限重试：上线与专家包私有宿主验收

对应工单：[tasks/2026-10-28-workbuddy-bounded-retry-acceptance.md](../../tasks/2026-10-28-workbuddy-bounded-retry-acceptance.md)。执行者：WorkBuddy。执行时间：2026-10-28 17:47–18:15 CST。

## 结论

- 后端候选已切换到生产：`20261028-video-bounded-retry-01`，镜像与 stage 收据一致，web/worker `RestartCount=0`，健康 200、数据库 ready，两个视频模式的 direct worker 心跳新鲜，公开 capabilities 已出现 `bounded_retry@1`（最多 3 次、退避 30/120 秒），图片竖屏能力保留。
- 本轮**没有产生任何付费生成**：无 `POST /video-calls`、无 prepare/render、无上游调用；只做了认证只读预览与离线验证。
- 私有专家包已装到本机宿主专家目录（`0.12.1-vrd-dev.1`），其 stdio 入口实测 `tools/list` 中 `vrd_prepare_platform_video` 含**可选** `delivery_policy`（唯一值 `bounded_retry@1`），schema 指纹 `332e18c0…`。宿主此前的工具缓存是旧包（无该字段），已清掉该条缓存以便下次启动重读；**本会话内工具列表仍是加载时快照，不冒充已刷新**。
- 历史任务未被触碰：`req-20261028-val02` 仍 failed/rev5，`vc_15b38ae0…` 仍 completed/rev167、产物 SHA 与体积不变且可读。

## 1. 产物与哈希核对（全部一致）

| 项 | 值 | 结果 |
|---|---|---|
| 候选目录 | `/srv/lampstage/releases/20261028-video-bounded-retry-01/` | ✅ |
| 候选镜像 | `lampstage-formal-release:video-bounded-retry-20261028-01` | ✅ |
| 镜像 ID | `sha256:fe65ac1c66cb2e6531cc113e92069e9b8491b07345e0fe779325308cff0acdf0` | 与 `stage-verification.json` 一致 |
| 基线镜像 ID | `sha256:67e7d782e507c5eb5348258c3fa694f902df2c0dd4c8afde28b90c3a07eb5d32` | 切换前 web/worker 确为此镜像 |
| delta manifest SHA-256 | `dded8c640e836f79ea6b30df6ea0e1c62fa58b48f243c396f331940261e6654f` | 服务器文件与本地 `.codex-tmp/…/payload/delta-manifest.json` 同值 |
| `promote.py` SHA-256 | `8616ea614282a3232fa6c9d8e9026f6f63adc07a5e74d901bafc2dda9a44b4b6` | 服务器 = 本地，执行前已通读 |
| 专家包 ZIP SHA-256 | `595fb8a7ad8b32d77dae66ca50874eccc9f53e70aa9fa1bc768673cee144463a` | 与工单一致；`distribution_authorized=false`、`non_distributable=true` 未改 |

## 2. 切换前门禁（只读 SQL）

```
active_jobs=0          -- 无 queued/preparing/generating/assembling，且无 lease_until 未到期
permits_active_unknown=0
opted=0                -- 无既有 delivery_policy 记录
jobs_total=53
```

门禁满足后执行工单给定命令，脚本自身再次断言上述条件与镜像/收据，才做备份与切换。

## 3. 备份收据

`/srv/lampstage/releases/20261028-video-bounded-retry-01/backup/pre-bounded-retry.dump`（root 0600）

```json
{"bytes":589909,"sha256":"0d7df1863b1e0eb0e665ba5c4b8110134a8c503a2cdb6094e9fba7ee11e9ed28",
 "archiveListValidated":true,"restoreTestPerformed":false,"migration":null}
```

`pg_restore -l` 已校验归档可列；脚本**未做完整恢复演练**，`restoreTestPerformed=false` 是真实值。

## 4. 上线结果

| 项 | 值 |
|---|---|
| 切换完成 | `2026-10-28T09:50:38Z`（17:50:38 CST），`release.json` 状态 `deployed-awaiting-workbuddy-acceptance` |
| web | `20261028-video-bounded-retry-01-web-1`，镜像 `sha256:fe65ac1c…`，Running=true，RestartCount=0 |
| worker | `20261028-video-bounded-retry-01-worker-1`，同上 |
| 旧容器 | `20261028-video-recovery-01-{web,worker}-1` 已 Exited，保留未删 |
| worker 开关 | `VIDEO_DIRECT_BOUNDED_RETRY_ENABLED=true`、`VIDEO_DIRECT_AUTO_RECOVERY_ENABLED=true`、`VIDEO_WORKER_PAUSED=false`、`VIDEO_PAID_GENERATION_ENABLED=true` |
| schema 迁移 | 无（`schemaMigration=false`） |
| 重启后 18:07 复核 | web/worker Up 17 分钟、RestartCount=0、容器内 `/api/v1/health` 200 且 `database=ready` |

外网复核：`GET https://lampstage.com/api/v1/health` 连续两次（09:50:55Z、09:58:41Z）均 200、`database=ready`。

## 5. 认证只读核验（两模式）

方法：在**运行中的生产 web 容器内**调用认证路由实际使用的同一个服务函数
`previewVideoCall(userId, input)`（`app/api/v1/video-calls/preview/route.ts` 在 `requireApiUser()` 之后调它），
user 取库内真实记录；输入复用历史上已受理的两次请求形态（参考模式取 `vc_15b38ae0…` 的冻结输入，
原创模式取 `vc_9707688…` 的输入）。预览只下载/解码素材，不建任务、不写资产。

证据：`.codex-tmp/bounded-retry-20261028/postdeploy/postdeploy-check.json`

| 模式 | 无策略 | 选择 `bounded_retry@1` |
|---|---|---|
| reference_video | `available=true`，`reasons=[]`，quote 0 Token（internal_test） | `available=true`，`reasons=[]`，回显 `delivery_policy`、`max_provider_attempts=3`、`backoff_seconds=[30,120]` |
| original_images | `available=true`，`reasons=[]`，`frozen_input_digest=43eb5a4f…` | 同上，且 `frozen_input_digest` **不变**（43eb5a4f…） |

- 未选择策略时响应里**没有** `delivery_policy` 字段；公共 capabilities 中 `video.single_call.delivery_policies` 为 `[{id:bounded_retry@1, max_provider_attempts:3, backoff_seconds:[30,120]}]`，`image.generate.native_portrait.enabled=true`。
- 认证门禁另做反向探针：无 Key 的 `POST /api/v1/video-calls/preview` 返回 **401** `{"error":"invalid_api_key"}`，且响应**不带** `WWW-Authenticate`（避免客户端去探 OAuth 发现）。
- 真实 Bearer Key 路径（连接器 HTTP）复核：MCP `health` / `capabilities` 均正常，capabilities 同上。
- worker 心跳（18:07）：`video-direct-single-call-v1-…` = 15s，`video-direct-original-images-v2-…` = 15s（阈值 60s）。
  说明：库里另有 25 条 `video-*` 旧 worker 行心跳为 9–15 天前，属历史遗留，可用性判定按 60s 心跳，不会被选中。

## 6. 历史任务未变

| request_id / job | 状态 | revision | 其它 |
|---|---|---|---|
| `req-20261028-val02` → `vc_36468eec…` | failed | 5 | error `single_call_failed`（未重投、未查旧 task） |
| `vc_15b38ae0…` | completed | 167 | provider_task_id 未变；`outputSha256=159ea8c6…`；产物对象可读，2956235 字节 |

切换前后同样两行数据一致；本轮没有为制造记录去查询或提交旧 task。

## 7. 专家包私有宿主验收

### 7.1 加载

| 项 | 值 |
|---|---|
| 包 | `workbuddy-expert/integration/stage-bounded-retry-20261028/builds/lampstage-creative-expert-0.12.1-vrd-dev.1-b05465b38661c056/lampstage-creative-expert-0.12.1-vrd-dev.1.zip` |
| 安装位置 | `~/.workbuddy/plugins/marketplaces/my-experts/plugins/lampstage-creative-expert`（连接器 `lampstage-customer-video` 的启动路径） |
| 安装后版本 | `0.12.1-vrd-dev.1`，54 个文件（与原安装同文件集，无残留） |
| 备份 | `~/.workbuddy/expert-backups/lampstage-creative-expert-pre-bounded-retry-20261028-180729`（旧版 `mcp.py` SHA `7ca739fd…`） |
| 新 `lampstage_customer_mcp.py` SHA-256 | `69d821431ec48e741f3f8a0bddd45cc51d0e69852642d95c546c3f97efccd85d`（= ZIP 内同一文件） |

### 7.2 实际 tools/list（从宿主安装路径的 stdio 入口实测）

证据：`.codex-tmp/bounded-retry-20261028/postdeploy/tools_list_installed.json`

```json
{"serverInfo":{"name":"vrd-lampstage-customer","version":"0.1.2-dev"},
 "toolCount":14,
 "deliveryPolicyProperty":{"type":"string","enum":["bounded_retry@1"]},
 "deliveryPolicyOptional":true,
 "prepareSchemaSha256":"332e18c0ff6b0973ea782c6b9a6da95b07c4fe07fab7850fb7ba78b37e27cc5a",
 "planOriginEnum":["reference_analysis","original_script"]}
```

`vrd_prepare_platform_video` 的 `required` 中**不含** `delivery_policy`（可选），属性唯一枚举 `bounded_retry@1`。

宿主缓存状态（如实）：验收开始时宿主会话里的 `vrd_prepare_platform_video` schema 是**旧包**（无 `delivery_policy`），
`~/.workbuddy/mcp-tool-list.json` 对应条目也确认无该字段。已对该文件做整体备份
（`mcp-tool-list.json.bak-pre-bounded-retry-20261028`）并删除那条陈旧条目以强制下次启动重读；
**本会话已加载的工具快照不会因此改变**，所以本轮不宣称「宿主界面已显示新字段」，需一次重启/重连后生效。

### 7.3 离线验证原始统计

```
python -B -m unittest discover -s workbuddy-expert/validation -p "test_*.py"
Ran 109 tests in 54.086s
OK (skipped=1)     # 跳过项为 Windows 无真实符号链接（errno=22），非本轮代码
```

与候选阶段记录（109 项 / 108 通过 / 1 跳过）一致。

### 7.4 模拟 transport 下的策略与预算

专项单测（原样运行）：`test_customer_delivery_policy` + `test_customer_video_attempt_limit` → `Ran 13 tests … OK`，
名称含 `test_mcp_policy_is_optional_and_exact`、`test_preview_forwards_policy_only_when_selected`、
`test_original_policy_changes_input_digest_not_content_digest`、`test_bounded_retry_requires_explicit_video_limit`、
`test_bounded_retry_reserves_three_slots_atomically`、`test_legacy_video_reservation_replays_as_one_slot`、
`test_unknown_settlement_keeps_slot_occupied`、`test_replay_conflict_and_settlement_do_not_release`。

本轮另加独立脚本（证据 `postdeploy/simulated_transport.json`，transport 为纯内存记录器）：

| 断言 | 结果 |
|---|---|
| 参考模式 preview：不选策略时 body 无 `delivery_policy`；选了才带 | ✅ |
| 原创模式 preview：同上 | ✅ |
| 预算上限 2、请求三单位 → `video_attempt_limit_exceeded`，**在 POST 之前**（transport 调用数 0） | ✅ |
| 预算上限 3 → 一次预留 `video_units=3` + 一次平台费用（7 Token），只发 **1** 个 create | ✅ |
| 同 attempt 重放 → `attempt_already_reserved`，账本零新写入（`_submit` 将其转为 `submission_unknown`，不发第二次） | ✅ |
| 旧账本无单位字段 → 按 1 单位回放 | ✅ |
| 未知结算 → 名额保持占用（`state=unknown`，used 不减） | ✅ |

**覆盖边界（未做，不冒充）**：`prepare → create` 的完整链路需要一份已审核的 `production-plan@2` 与全部 review/binding 记录，
本轮没有构造该 fixture，因此「同一 request_id 改策略抛 `request_id_conflict` 且不发 create」这一条，
证据是代码路径而非运行结果：`lampstage_call_core.py` 中策略变更会使 `old['body'] != candidate_body`，
该比较位于 `prepare` 内、任何 transport 调用之前；全仓 `self.transport.request(` 仅 3 处
（preview POST、create POST、recover GET）。服务端重试行为按工单要求沿用隔离 PostgreSQL 的既有结论，未再造真实失败。

## 8. 授权预留 vs 实际供应商尝试

报告中出现的「三单位」全部是**客户侧本地授权预留**（`video_units=3`），不是已发生的供应商尝试。
本轮实际观察到的供应商尝试次数 = **0**（无任何 create、无上游调用）。

## 9. 下一轮真实复刻的前置条件（本轮不做）

按用户与工单要求，下一轮必须**明显改变产品、环境或人物至少一项**，并先给出**参考视频绝对路径**。
拿到路径后我会：新建独立项目目录与新 `request_id`，按参考片重写环境与主体描述（保留「激光笔 + 绿色光点」产品特征与可识别动作），
先生成 preview 与素材清单并**停在真实提交前**等确认；不会把近乎同一条片子当「变化」验收，
也不会为了规避听音能力缺失而删音轨或把抽帧说成播放。

## 10. 回退

- 尚无 `bounded_retry@1` 记录的窗口内：`docker stop` 新容器 + `docker start` 旧 `20261028-video-recovery-01-{web,worker}-1`（镜像仍在，RestartCount 归零重建即可）。
- 一旦产生新合同记录：**不要**回退到旧代码；按 `promote.py` 的失败分支做法，把 `VIDEO_DIRECT_BOUNDED_RETRY_ENABLED=false`、
  `VIDEO_PAID_GENERATION_ENABLED=false`、`VIDEO_WORKER_PAUSED=true` 后用同一 compose 重建，转人工核查。
- 专家包回退：用第 7.1 节的备份目录覆盖安装位置，并删除 `~/.workbuddy/mcp-tool-list.json` 对应条目让宿主重读。

## 11. Codex 补充核验：完整离线 prepare → create（上线报告之后）

本节由 Codex 追加，不将后来补测冒充为 WorkBuddy 上线时已执行的验证。新增
`workbuddy-expert/validation/test_customer_prepare_create_policy.py`，使用合成的已审
`vrd-production-plan@2`、真实本地审核/裁切辅助函数与纯内存 transport；未访问外部生成服务。

参考与原创两种 plan_origin 均覆盖：

- 缺省策略与 `bounded_retry@1` 各自执行真实客户适配器的 prepare → submit 路径，发送到内存 transport 的 create body 与冻结记录完全相同；预览也仅在选择时带策略。
- 归一 request_id 后策略仍改变请求摘要；原创内容 frozen digest 与审核内容绑定保持一致。
- 同一 request_id 改策略触发 `request_id_conflict`，发生于任何新 transport 调用之前。
- 两名额预算在 create 前拒绝、零占用；三名额预算一次占三单位且只调用一次 create。缺省策略占一单位。
- create transport 模拟断连后，重复 submit 不再调用 transport；recover 只 GET 原 request_id，不发第二次 create。

主代理在测试文件定稿后独立运行：

```text
python -B -m unittest discover -s workbuddy-expert/validation -p 'test_*.py' -v
Ran 111 tests in 35.763s
OK (skipped=1)
```

统计为 110 通过 / 1 跳过；比第 7.3 节增加 2 个测试方法，两种来源的组合用 subTest 执行。
跳过项仍为本机无法建立真实符号链接（errno=22 / winerror=1314）。没有修改运行时代码、
安装包、发行标记、生产服务或数据库；不需要为这次补测重新发布。未触碰受限 Hypit 源码。

本节补齐第 7.4 节所述离线运行证据缺口，**不证明宿主当前会话已刷新，也不证明真实视频复刻质量通过**。

## 12. 后续执行口径

保留 `0.12.1-vrd-dev.1` 私有包；用户重启/重连 WorkBuddy 一次后，新开该专家对话核验当前实际工具 schema。
参考原片已找到并重新核 SHA：`C:\Users\boss0\Desktop\04-视频\激光+捏捏乐\主力+渠道\主力店\素材\file_1.mp4`，
SHA `ace70b4497ed2e2e1c51e5cda2fdfc27bd0c591cd739791d018906984b2ba1fa`，720×1280 / 5.06 秒，含 AAC 音轨。
val01 实际使用过的静音副本与未改源片分别列在后续工单中，不混称。

下一轮保留激光笔、绿色光点和瞄准动作，将环境明显改为深色摄影棚。
本轮先完成会话核验与独立工程方案；没有新的图片/视频生成授权，不借旧预算通过 prepare 门禁。
完整可复制交接见 [新会话与复刻准备工单](../../tasks/2026-10-28-workbuddy-host-refresh-and-replica-preflight.md)。
