# Video Production Director — SPEC

## 1. 运行对象

项目目录包含 `project.json`、`brief.json`、`reference/`、`timeline.json`、`materials.json`、`components/`、`providers/`、`runs/`、`candidates/`、`results/`、`qa/` 和 `provenance/`。所有对象带 `id`、`schema_version`、`created_at`、`updated_at` 和 `status`。

状态值统一为：`draft | planned | pilot_required | queued | running | completed | rejected | failed | archived`。

## 2. 核心契约

### 2.1 Brief
必填：`objective`、`production_mode`、`deliverable`、`must_keep`、`must_change`、`allowed_changes`、`rights`。可选：预算、语言、平台、受众、截止时间。

### 2.2 Reference Archive
记录原始文件哈希、媒体属性、授权声明、抽帧索引、音频/字幕轨、镜头边界、动作事件、文字和未知项。原始素材只读；派生 guide 必须带 `source_ref` 与时间范围。

### 2.3 Semantic Timeline
时间以秒和帧双存，时间基准固定为 `timebase={fps, time_origin, duration}`。每个片段：

```json
{
  "id": "shot-03",
  "range": {"start_s": 2.10, "end_s": 2.40, "start_frame": 63, "end_frame": 72},
  "events": [{"type":"thread_sleeve_left","actors":["mother","baby"],"preconditions":["sleeve_empty"],"postconditions":["hand_visible_at_cuff"],"criticality":"P0"}],
  "materials": ["character.baby", "product.onesie"],
  "editability": "local_preferred",
  "acceptance": ["hand_exits_cuff", "left_before_right"]
}
```

事件必须写清前置、动作、后置状态和可观察证据。不得把“看起来很快”当成动作定义。

### 2.4 Material 与 Component

Material 是文件或外部引用；Component 是可复用语义单元。组件包含角色、商品、场景、Script、Caption、Audio、Graphic、Effect、B-roll、镜头和复合片。组件必须声明所有者、授权、版本、输入、输出、适用 Provider 和已知限制。

可复用的 Script、Caption、Audio、Graphic、Effect 和 B-roll 记录必须同时保存 `owner`、`rights`、`version`、`inputHashes`、`inputRefs`、`outputRefs`、`providerSuitability`、`knownLimitations` 和 `provenance`。记录通过 ComponentGraph 生成不可变版本；变体必须列出 changed/locked 组件，并在锁定组件落入影响范围时阻断计划。

### 2.5 Provider Capability Registry

Provider 注册以下能力：
- 输入类型与引用方式；
- 输出分辨率、帧率、时长档位、比例；
- 参考图/参考视频/首尾帧/区域编辑能力；
- 音频、字幕、局部修复和续作能力；
- 费用、配额、延迟、恢复方式；
- 内容限制、失败码和可观测性。

能力值分为 `verified | observed | unknown | unsupported`。路由只能把 `verified/observed` 用于生产；`unknown` 必须先做 Pilot。

### 2.6 Run、Build、Candidate、Result

- Run：一次计划执行，含 request_hash、输入哈希、Provider、重试和错误。
- Build：本地确定性处理或合成过程，含命令、版本、输入输出哈希。
- Candidate：未必通过 QA 的候选，必须与正式 Result 隔离。
- Result：通过交付门槛的候选，含父版本、组件血缘、QA 证据和发布状态。

### 2.7 QA Record
每个 QA 记录包含维度、规则、证据位置、判定、审阅者、时间和阻断级别。阻断级别：`P0`（不得交付）、`P1`（需修复或用户豁免）、`P2`（可带说明）。

## 3. 执行协议

1. 解析 Brief 并锁定约束。
2. 建立 Reference Archive 和语义 Timeline。
3. 将每个镜头分成确定性、本地编辑、生成或混合任务。
4. 查询 Provider Registry，生成能力缺口报告。
5. 通过 Pilot Gate 后才允许正式提交。
6. 每次提交写入 request ledger；正式输出使用独立目录。
7. 生成后先存 Candidate，运行分层 QA。
8. 通过 QA 才可创建 Result；失败候选归档且不覆盖父版本。
9. 生成 EDL/合成并再次执行技术与播放 QA。
10. 保存恢复点和交接摘要。

## 4. Pilot Gate

Pilot 输入：一个代表性镜头、最小必要参考、实际时长/比例/分辨率和完整事件验收表。

必须检查：
- 时长档位是否被实际 Provider 接受；
- 参考资产能否上传、读取和下载；
- 关键动作是否可观察；
- 商品/人物状态是否保持；
- 输出主机、凭据、token 和代理环境是否可用；
- 预计费用和重试上限；
- dry-run 与正式目录是否隔离。

Pilot 失败时标记为 `capability_mismatch`、`request_failure` 或 `transport_failure`，分别给出换 Provider、修环境或改计划的动作。

离线 `pilot-preflight` 只选择一个最高风险镜头，并检查输入完整性、Provider capability、request hash、预算、素材授权、凭据状态、回滚引用和停止条件。`offline`/`dry-run` 可生成带 `network=false`、`paid_service=false` 的 fake outcome；`live` 只有在 `credential_status=configured`、`live_authorized=true` 且 Provider capability 已验证时才可进入 execution-ready。该命令不提交请求、不连接宿主、不产生费用。

## 5. 局部编辑规则

优先级：
1. ffmpeg/本地确定性裁切、变速、拼接、调色、混音；
2. 已有组件的时间线重排或局部替换；
3. Provider 的区域/镜头级修复；
4. 仅在无法局部解决时重生成整镜头。

任何局部编辑必须声明对齐点、上下文帧、音频策略和回插范围。

离线 `local_edit_plan` 还必须声明归一化区域、遮罩来源、跟踪状态、商品保护锁、父/子版本哈希和受影响片段。存在跟踪缺口时状态必须降级为 `unknown`，遮罩计划标记为 `blocked` 或 `review`，不得静默套用遮罩。局部计划只生成可审计 JSON，不代表已经完成像素级编辑。

## 6. 错误与恢复

- 失败请求不得自动重复扣费；先读取 ledger 和远端状态。
- `unsafe_output_host` 等传输错误不得判成生成失败。
- token 过期需重新认证后从 request_id 恢复。
- dry-run 只能写 `dryrun/`。
- 生成后立即复制并哈希，防止后续命令覆盖。
- 恢复从最近一个已验收 Candidate/Result 开始，不重做无关镜头。

## 7. 商业与凭据边界

凭据只能由宿主原生配置入口注入；文档、日志和报告只记录成功/失败状态，不记录秘密。不得调用 Hypit 私有接口或付费服务进行验证；Provider 价格和容量以运行时返回为准。

