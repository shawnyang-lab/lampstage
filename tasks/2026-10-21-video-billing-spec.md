[待执行]
# SPEC S4：供应商实际花销记录（暂不定价）

日期：2026-10-21（同日按用户决定改写：先记录花销，不定价）
对应 PRD：[主PRD](../docs/product/2026-10-21-lampstage-platform-prd.md) CR09、§4费用受众、§9决定5。旧§5见主PRD历史快照。
前置：S3 阶段 A（直连后端接线）。建议和 S3 阶段 B 同期完成，因为 S3-B 的真实验收要用它记录成本。

> **当前细化边界**：客户Token与内部供应商成本按受众/权限分开，免扣Token不是管理员权限。费用身份、修订、证据及归属按[B02 §6–§7](2026-10-25-b02-contract-spec.md)细化；不能仅按taskId跨账号匹配，未知也不能当零。B03完整实施规格与数据库方案仍待单独制定；下方方案不直接授权新增表、迁移、账单导入或改价。当前工作见[SPEC导航](README.md)。

## 0. 用户决定

> 暂时不定价。先把功能做稳定，跑通多次测试之后再定价。现在先记录实际花销。

所以本 SPEC **不向用户新增任何扣费**，只做成本记录和对账。原来设计的"分段式视频先扣后退"放到 §6，以后启用。

## 1. 现状（2026-10-21 核对）

- 图片：每张扣用户 1 Token（`lib/generation.ts` 的 `CREDIT_PER_IMAGE`），保持不变。
- 单次视频调用：按 `VIDEO_SINGLE_CALL_QUOTE_CREDITS` 扣费，保持不变。内测账户（`credits_unlimited`）扣 0。
- 分段式视频：不扣用户的 Token，**本 SPEC 也不改这一点**。
- 供应商成本：`ToolCallLog` 没有费用字段；`VideoPermit.reserved_coins` 只是估算值；文档里的 "650 RH 币" 也只是历史估算。**没有任何一笔真实账单进过系统。**

## 2. 目标

1. 每一次付费的供应商调用都留下一条**成本记录**：发起方（用户 / 任务 / API Key）、供应商（RunningHub / OpenLux）、号池账号、供应商任务 ID、调用类型、规格（时长、张数、分辨率）、提交时间、完成时间、结果（成功 / 失败 / 未知）、上游返回的费用字段（有就记，没有就标 `unknown`）。
2. 可以把 RunningHub 控制台的**实际账单**关联到这条记录上：后台手工录入，或者导入 CSV，按 taskId 匹配。
3. 后台有一张成本汇总表：按天、按号池账号、按调用类型汇总，显示"有实际账单的笔数 / 合计金额"和"未对账笔数"，并且可以导出 CSV。
4. 能算出每秒视频、每张图片的**实际平均成本**（只用已对账的记录），作为以后定价的依据。

## 3. 设计

### 3.1 数据（新迁移，只做加法）

新建表 `ProviderCostRecord`：

| 字段 | 说明 |
| --- | --- |
| `id` | 确定性生成：`sha256(provider, provider_account, provider_task_id 或 attempt_id)`，同一笔调用只会有一条 |
| `provider` | `runninghub` / `openlux` |
| `provider_account` | 号池账号 ID（S2 之前固定为 `runninghub.account01`）；图片供应商填配置名 |
| `provider_task_id` | 供应商回执号；提交结果不明时可以为空 |
| `attempt_id` | 平台内部的 attempt（视频用 permit 的 attempt_id，图片用 job_id 加序号） |
| `kind` | `video_single_call` / `video_segment` / `video_prepare_image` / `image_generation` |
| `user_id`、`job_id`、`api_key_id` | 归属；都可以为空 |
| `spec` | JSON：时长、张数、分辨率、模型、应用 ID（不放提示词和素材 URL） |
| `outcome` | `submitted` / `succeeded` / `failed` / `unknown` |
| `upstream_cost_raw` | 上游响应里的费用或耗时字段，**只保留数字和单位**，不保存原始响应 |
| `estimated_cost` | 估算值和来源（例如 `VIDEO_SIXREF_SEGMENT_QUOTE_COINS`），明确标注是估算 |
| `actual_cost`、`actual_currency`、`actual_source`、`reconciled_at` | 实际账单金额和来源（`manual` / `csv_import`），对账时间；没有就为空 |
| `submitted_at`、`finished_at`、`created_at`、`updated_at` | |

索引：`(provider_account, submitted_at)`、`(provider_task_id)`、`(job_id)`。

### 3.2 写入时点

- 在每次付费调用"**确定要发送**"之前，先写入 `outcome=submitted`，和 permit / submission intent 放在同一事务里。这样不会出现"已经付费但没有记录"的情况。
- 拿到回执就补上 `provider_task_id`；进入终态就更新 `outcome` 和 `finished_at`；提交结果不明就记为 `unknown`。
- 覆盖这些路径：
  - 单次视频调用（`lib/video-calls/*`）
  - 六参考和三参考视频段（`lib/video/processor.ts`、`sixref-processor.ts`）
  - 视频准备阶段的首尾图生成
  - 图片任务（`lib/generation.ts`）
  - S3 的直连后端
- Hypit 路径只在**我方代码这一侧**写记录，不改 Hypit 调用本身。
- 写入失败时**降级**：`console.warn` 留痕，不阻断主流程（遵守 `AGENTS.md` §7）。但事务里的那条"submitted"记录必须和 permit 同成功、同失败。

### 3.3 对账

- 后台"成本记录"页：筛选（日期、账号、类型、是否已对账），对单条记录录入实际金额，CSV 导入（列为 taskId、金额、币种，按 taskId 匹配，匹配不上的单独列出），CSV 导出。
- 导入前先核对 RunningHub 控制台账单导出的实际列名，在执行记录里写明，不要凭猜测写解析器。

### 3.4 只读巡检（可选）

如果 RunningHub 官方提供只读的任务或账单查询接口，并且确认不收费（附官方文档），可以加一个按 taskId 补齐费用的巡检脚本。默认关闭。

## 4. 验收

- 单元测试覆盖：
  - 每条付费路径在发送前都有一条 submitted 记录；
  - 同一 attempt 重复处理只有一条记录；
  - 结果不明的调用记为 unknown，不丢失；
  - 记录写入失败时主流程照常进行；
  - CSV 导入能按 taskId 匹配，匹配不上的单独列出；
  - 汇总只用已对账的记录计算平均成本。
- 真实 PostgreSQL 测试：并发提交时，记录数等于实际发送次数。
- 现有测试全部通过（视频、图片、计费、API Key），结果数量和改动前一致。
- 不向用户新增任何扣费。`git diff` 里不出现 `consumeCredits` 调用点的新增或改动。

## 5. 红线

- 遵守 `AGENTS.md`：可以新增迁移，但不在任何真实数据库上执行；不 commit、不 push、不部署；不产生供应商费用；不读密钥。
- 成本记录里**不保存**提示词、素材 URL、签名链接、原始响应正文，也不保存任何凭据。

## 6. 以后启用：视频向用户计费（暂不做，保留设计）

等用户根据 §2.4 的实际成本定价后，另开 SPEC 启用：

- prepare 和 render 按报价**先扣后退**，扣费流水的 ID 确定性生成（参考 `videoCallLedgerId`）；
- 段数按 `segmentTimeline()` 计算；
- 扣费按 API Key 记账，并受该 Key 的 Token 额度约束（沿用 S1 第三轮）；
- 确认费用时要求调用方提交 `expected_credits`；
- 结果不明的段不退款，核清后再处理。

## 执行记录

（执行者追加）
