# WorkBuddy 专家区未提交内容处置审计

- 日期：2026-11-01（Asia/Shanghai）
- 范围：仅 `workbuddy-expert/` 及已有 `.codex-tmp` 恢复证据
- 操作：只读盘点；本报告是唯一新增文件
- 未执行：删除、移动、提交、部署、供应商查询、真实生成、远端写入
- 用于复刻目的触碰受限 Hypit 源码：否

## 结论

当前专家区不是一批可以整体清掉的临时文件。它由四类性质不同的内容叠加组成：

1. `0.12.2-vrd-dev.1` 客户视频专家的源码、桥接、测试和私审构建链；
2. 童装项目的输入、候选、请求、预算和审计证据；
3. 私审 ZIP、构建报告和来源账本等可再生成或可归档交付物；
4. WorkBuddy 本机记忆、历史验证素材和宿主回执。

建议先把第 1 类整理为可审查源码提交；第 2、3、4 类保留但不混入源码提交。二进制项目素材、宿主记忆和私审 ZIP 更适合进入有哈希的外部归档或仓库内明确忽略的证据区。未经所有者决定，不应删除任何现有项目证据或历史私审构建。

## 当前 Git 快照

只统计 `workbuddy-expert/`：

| 项 | 数量 |
|---|---:|
| 已跟踪文件 | 166 |
| 已修改的跟踪文件 | 13 |
| 未跟踪文件 | 248 |

未跟踪文件按顶层归类：

| 组 | 文件数 | 约字节数 | 判断 |
|---|---:|---:|---|
| `lampstage-creative-expert/` 新源码与参考 | 41 | 544,159 | 源码候选，保留审查 |
| `build_vrd_customer.py` | 1 | 26,680 | 构建源码，保留审查 |
| `scripts/` | 5 | 29,173 | 项目辅助源码，保留审查 |
| `validation/` | 28 | 14,736,500 | 文本/测试应保留；大媒体应归档 |
| `integration/` | 90 | 1,299,537 | 来源账本与构建证据应保留；生成包可归档 |
| `projects/` | 78 | 26,744,764 | 用户项目与媒体证据，不进源码提交 |
| `.workbuddy/` | 5 | 21,902 | 宿主本地记忆，不进源码提交 |

## 应保留并整理为源码提交

### 1. 客户视频专家 0.12.2 源码单元

以下内容构成一个相互引用的功能单元，不宜拆散或按“未跟踪”删除：

- 13 个已跟踪修改：插件声明、三连接器声明、README、主 agent、连接说明、MCP 合同，以及人物、图片、素材、视频技能说明；
- `lampstage-creative-expert/scripts/vrd-customer/` 的客户视频桥接与记录逻辑；
- `lampstage-creative-expert/skills/video-generation/references/` 新增的客户工作流、恢复、审核、修订、原创、组件记录、本地编辑、Pilot、readiness 和导演契约；
- 两个新头像文件；
- `build_vrd_customer.py`、`integration/README-vrd-customer-build.md`、manifest schema；
- `validation/test_customer_*.py`、`test_video_director_skill_group.py`、`test_vrd_customer_build.py`、`verify_vrd_host_import.py`。

依据：已跟踪差异把版本从 `0.12.0` 升至 `0.12.2-vrd-dev.1`，新增 `lampstage-customer-video` 连接和 14 项客户视频工具；未跟踪桥接、技能参考、构建器和测试正是这些声明的实现与验证。只提交其中一部分会留下声明存在但运行文件缺失，或运行文件存在但无合同/测试的状态。

建议提交边界：源码、合同、测试、构建器和小型机器可读验证记录放在同一功能分支中；在提交前重新生成来源哈希和私审包，确认工作副本与构建输入一致。

### 2. 文本验证与机器可读回执

建议随相应功能提交保留：

- `validation/2026-10-31-vrd-0.12.2-host-readiness.{md,json}`；
- `validation/2026-10-31-vrd-0.12.2-pilot-preflight-blocked.json`；
- `validation/2026-11-01-kids-pilot-blockers.{md,json}`；
- `validation/video-director-skill-group-readiness.json`；
- 两份 2026-11-01 童装完整记录和时长复核任务书。

这些文件包含真实的版本、哈希、宿主导入、15/15 导入核对、门禁状态及失败边界。它们应作为历史证据保存，但宿主 readiness 文档是按时间持续追加的复合记录，顶部早期结论与后续“凭据已更新、重启后认证通过”同时存在；引用时必须带具体时间，不应只摘取顶部一句话作为当前状态。

## 应保留，但适合归档移出源码提交

### 1. 童装项目目录

`projects/kids-clothing-trad-20261101/` 共 78 个文件、约 26.7 MB，其中包括：

- 原始输入和参考图约 15.1 MB；
- 两个候选视频约 6.7 MB；
- 审批、计划、请求、预算、成本和任务记录；
- 两次六秒失败的 Lampstage 回执与失败说明。

这是完整的用户项目审计链，不能删除，也不应作为专家源码提交。建议在项目关闭后按整个目录归档，保留目录结构和总清单哈希；不要只留下最终视频而丢掉请求、审批、预算和 SHA 关系。

### 2. Pilot 验证媒体

`validation/2026-10-31-pilot-kids-clothing/` 含运动片、参考图、派生帧和 preflight，约占 validation 未跟踪体积的大部分。它适合作为测试素材归档，不适合混入源码提交。若未来测试必须依赖其中的小样，应另做明确许可、去标识、最小化的 fixture，而不是直接依赖整套客户媒体。

### 3. 私审构建产物

`integration/` 中的以下生成物应保留其哈希和构建报告，但可从源码提交中移出到制品归档：

- `stage-bounded-retry-20261028/builds/` 两个 0.12.1 私审构建；
- `stage-director-0.2.6-20261031/builds/...` 的 0.12.2 ZIP、`FILES.sha256.json`、`build-report.json`、`zip.sha256`；
- `customer-vrd-0.12.1-dev.1/evidence/history/` 与 53 份文件级来源记录。

0.12.1 的 history 文件被 manifest、source-provenance 和文件证据以相对路径引用，必须整体移动或整体保留，不能单独抽走。0.12.2 构建状态为 `mechanically_verified`、`private_review`、`non_distributable=true`、`distribution_authorized=false`；59 项文件记录、59 项 pending、7 项 unverified，9 个机械门禁通过。它是可复核私审制品，不是正式发布物。

### 4. WorkBuddy 本机记忆

`.workbuddy/memory/` 的 5 个文件是本机运行与自动化记忆。它们不应提交到产品源码，也不应作为产品事实的唯一来源。建议在确认不含凭据和个人敏感内容后，进入私有运维归档；本次审计只读取了路径和大小，没有读取或复制其中内容。

### 5. 本地凭据弹窗辅助脚本

`scripts/lampstage-key-dialog.cmd` 和 `.ps1` 会修改宿主 `mcp.json` 并触发认证检查。它们不是普通项目构建脚本。若继续作为受支持运维工具，应单独做安全审查、明确备份/回滚和适用宿主版本后再提交；否则归档为一次性恢复工具。不要与普通视频项目脚本无说明地一起提交。

## 真正需要所有者决定的事项

1. **童装项目长期保存位置**：完整目录继续留在仓库工作区，还是移入受控媒体归档。无论选择哪种，都必须整体保存请求、审批、账本、输入和候选的关联。
2. **0.12.1/0.12.2 私审制品保存策略**：私审 ZIP 是否进入 Git/LFS、制品库或只保留来源 manifest 后可重建。当前 `non_distributable=true`，不应放入公开发布目录。
3. **本地 Key 弹窗是否成为正式运维能力**：若是，需要安全审查和文档化；若否，作为一次性工具归档。
4. **历史 local-video-trial 产品线**：当前已有多版 ZIP、manifest、安装说明和交叉引用。继续隔离保留，或另立迁移工单整体迁移；不能零散清理。

不需要用户逐项判断的内容：源码与测试必须保留、客户媒体不应混入源码提交、缓存可以在明确清单和恢复证据下清理。这些属于工程处置，不应把选择负担转给用户。

## 六秒任务回执绑定审计

### 仓库内持久化事实

| 请求 | Lampstage ID | Lampstage 结果 | 专家客户投影中的 RunningHub ID |
|---|---|---|---|
| `kids-cloth-20261101-seg1-r1` | `vc_8334606bb417dc3370e515413c7b4520ec15318577927406e455b7e912e774b3` | `failed / single_call_output_quality_failed` | 未显示 |
| `kids-cloth-20261101-seg1-r2` | `vc_413a55146d55737f67b2f533e0009e904ab0e1375252fb5418ae7ba8ce1abcd4` | `failed / single_call_output_quality_failed` | 未显示 |

专家目录检索结果：两个 RunningHub 数字 ID `2116818159154712577`、`2116843077879693313` 均未出现在 `workbuddy-expert/` 的请求 JSON、`records/jobs.jsonl`、`records/cost.jsonl`、失败证据或客户侧 provider receipt 中。客户投影的 `provider_receipt` 只保存 `submitted_at`，没有 `supplier` 或 `task_id`；输出 URL、SHA 和媒体信息为 null。

用户截图显示两个 RunningHub 任务为 `SUCCESS`，且发起时间与 Lampstage `submitted_at` 换算为 Asia/Shanghai 后逐秒一致：

- r1：Lampstage `2026-11-01T09:02:32.139Z`，截图为 `2026-11-01 17:02:32`；
- r2：Lampstage `2026-11-01T10:41:33.317Z`，截图为 `2026-11-01 18:41:33`。

后续由网站线程对生产数据进行只读核实后，确认原始目标任务及两个六秒任务在服务端均已有完整第三方 ID 直接绑定，并持久化了 `single_call_output_quality_failed` / `no_matching_output` 拒收记录。因此必须区分两层证据：**专家目录的客户投影没有第三方 ID**仍然成立；**服务器没有持久化第三方 ID**不成立。用户截图的时间、顺序和工作流名称可作为客户侧旁证，但不再承担建立服务端绑定的作用。

生产只读白名单证据为 `.codex-tmp/admin-operations-release-20261101/production-readonly.json`，`observed_at=2026-11-01T14:19:58.930Z`。该快照对两个六秒任务记录如下：

| Lampstage ID | `evidence.taskId` / `provider_task_id` | `rejectionTaskId` | 拒收原因 | 平台结算 |
|---|---|---|---|---|
| `vc_8334606...e774b3` | `2116818159154712577` | `2116818159154712577` | `no_matching_output` | `no_charge`，charged 0，refunded 0 |
| `vc_413a551...1abcd4` | `2116843077879693313` | `2116843077879693313` | `no_matching_output` | `no_charge`，charged 0，refunded 0 |

同一任务的 `taskId`、`provider_task_id` 与 `rejectionTaskId` 三者一致，构成服务端持久化直接绑定。快照中的 `segments[0].providerTaskId` 仍为 null，但不否定 `evidence` 对象内已经保存的完整绑定；引用时应明确字段位置，避免把客户投影、segment 摘要和服务端 evidence 混为一层。

当前需要继续核查的是：供应商成功结果为何没有匹配 Lampstage 的媒体合同，以及 `no_matching_output` 是由结果选择、文件类型、编码、时长、可下载性还是其他媒体约束触发。无需把截图中的任务 ID 作为新事实写回服务器。

同时，RunningHub `SUCCESS` 表示上游工作流成功结束，不自动等于输出满足 Lampstage 的媒体合同或业务质量要求。生产持久化的 `no_matching_output` 进一步说明平台没有从供应商结果中选出符合合同的媒体，但仍不足以判定 `single_call_output_quality_failed` 是平台误判，也不足以判定是时长、编码、文件、画面、下载还是结果选择问题。正确表述是：**上游任务成功与 Lampstage 媒体合同拒收同时成立，具体未匹配条件仍需由网站/worker 归属方核查。**

上述白名单快照只证明平台结算为零和供应商任务绑定；供应商实际成本没有出现在该证据中，仍为未知，不能由 RH 币、平台 `no_charge` 或截图数字换算。

## `director-contract.md` 越界编辑审查

当前工作副本将：

> 不携带 Hypit Runtime

改为：

> 不携带受限上游运行时

审查结果：

- 文件位于 `workbuddy-expert/lampstage-creative-expert/...`，属于专家客户文档归属；没有修改网站、worker 或生产配置。
- 修改意图合理：客户包的供应商隐藏策略要求不暴露内部供应商/上游模型名，且该句只说明包内不携带第三方运行时。
- 这不是当前 0.12.2 私审包的字节内容。已构建 ZIP 中仍是 `Hypit Runtime`；当前工作副本 SHA-256 为 `030fe978...e46fc6`，而 `customer-vrd-0.12.2-dev.1/source-provenance.json` 对该文件登记的是 `d5b520fb...31af9`。因此改动发生在已冻结构建之后，未打包、未部署，但已经造成工作副本与来源账本分叉。
- “受限上游运行时”会把内部许可判断带到客户文案里，语义略显生硬。建议保留去供应商名的意图，下一包采用更中性的“第三方运行时”或“外部运行时”，然后更新 manifest/source-provenance、重跑构建和字节门禁。不要直接修改现有 ZIP 或手工改来源哈希。

处置建议：保留这项源码修正作为下一候选包改动；不要把它描述为当前已安装 0.12.2 的行为，也不要单独提交而不更新构建来源记录。

## 已有可恢复归档和验证记录

### 工作区恢复证据

| 路径 | 用途 | SHA-256 |
|---|---|---|
| `.codex-tmp/20261029-workspace-before/untracked-safe.tar.gz` | 2026-10-29 未跟踪安全文件归档，约 75.8 MB | `83ff2889488a0829aa6bb89046bcdc1e9b4691995986751de539af9e3281c95c` |
| `.codex-tmp/20261030-expert-workspace-before/inventory.json` | 专家区清理前清单 | `362b6df965894eeab708c8e5141a6823cae2d1ee537031d76d699edf46362187` |
| `.codex-tmp/20261030-expert-workspace-before/archive-hashes.json` | 清理前 27 个 ZIP 哈希 | `4e0e260eb59baee1c21c3fcfe492fe5c91a119c8f0c716cbadefd05ff6f4a8ae` |
| `.codex-tmp/20261030-expert-workspace-after/inventory.json` | 清理后清单 | `ddaece2828f1a6e3979296c2acdb4bfb566079c5bf909af6d108d0ec4cb7ea2c` |
| `.codex-tmp/20261030-expert-workspace-after/archive-hashes.json` | 清理后 ZIP 哈希 | `5dc2b48d37025004fba84990903c90237a86e74b4abd94d25f3df2b3dabc2e97` |

2026-10-30 清理报告记录：仅删除 40 个明确未跟踪 Python 缓存；27 个 ZIP 清理前后哈希全部一致；误删的一个已跟踪 `.pyc` 已从 HEAD 原样恢复。

### 当前 0.12.2 私审制品

- ZIP：`integration/stage-director-0.2.6-20261031/builds/lampstage-creative-expert-0.12.2-vrd-dev.1-775212cdfa2a2f8d/lampstage-creative-expert-0.12.2-vrd-dev.1.zip`
- ZIP SHA-256：`378bbe5843c8bcd28826691292cccc76445501fc63366ca938993bc1a03e5f27`
- 输入 manifest SHA-256：`775212cdfa2a2f8d93d2da2e18f64a8409764e9c8983a6d16aa1ce1346222ace`
- 构建报告：9 项机械门禁全部 passed；`status=mechanically_verified`；用途 `private_review`；禁止分发。
- 宿主导入记录：包内 60 文件与 `FILES.sha256.json` 60 条一致；build report 的 59 条不含自指 manifest；导入核对 15/15 通过。

以上记录证明的是可恢复性、字节一致性和既有宿主核对，不证明当前工作副本仍与该 ZIP 相同，也不证明供应商输出达标或商业验收通过。

## 推荐执行顺序

1. 冻结当前完整清单和文本 diff，给 0.12.2 源码单元建立独立功能分支或可写干净副本；
2. 把客户专家源码、桥接、合同、测试和构建器整理成一个可审查提交集；
3. 修正 `director-contract.md` 的中性表述并重新生成 provenance/manifest/私审 ZIP；
4. 将童装项目、Pilot 大媒体、`.workbuddy` 记忆和旧私审构建按整组哈希归档，不混入源码提交；
5. 由网站/worker 负责人沿现有供应商 task ID 绑定核查 `no_matching_output` 的媒体合同匹配过程，并补足可安全公开的质量门明细；在此之前保持“上游成功、平台媒体合同拒收、具体未匹配条件未知”的证据表述；
6. 只有清单、测试和字节门禁复核后，再决定提交；本审计不授权提交、删除或发布。
