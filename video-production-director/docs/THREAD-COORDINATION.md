# Video Production Director 专属协作边界

更新时间：2026-11-02（Asia/Shanghai）

唯一全局角色表为 [根 docs/THREAD-COORDINATION.md](../../docs/THREAD-COORDINATION.md)。本文件只维护本 Skill 的专属边界和交接规则，不再维护重复的全局角色表。

## 本目录责任

- 线程：`01a18f42-adff-7a71-b42e-d8a29a47ef60`
- 角色：Skill 主研发。
- 工作根：`video-production-director/`
- 负责：Skill 文档、schemas、adapters、scripts、tests、离线 Mock Provider、WorkBuddy 交接协议和 HANDOFF；按计划推进语义组件层、局部编辑契约、Provider adapter 的离线实现。
- 禁止：读取或复制 Hypit 受限源码；读取或输出凭据；未获明确授权调用真实 Provider 或产生费用；修改 `apps/web`、`workbuddy-expert` 或生产配置；把真实 Provider、WorkBuddy 宿主或商业验收写成已完成。
- 输出：每轮只在 `video-production-director/` 内写改动，并更新该目录 `HANDOFF.md`，注明验证类型和未完成项。

## 专家交接导航

当前专家：“WorkBuddy 专家｜执行与证据（新对话）”，thread `01a197b0-feb2-7241-9f5c-df8669ba630e`。旧 `01a18862-a7ac-7e32-adf3-687a587a8dc8` 已不可用，不再作为执行入口。全局归属与变更以根协调表为准。

Skill 提供契约与离线验证证据，专家负责宿主执行证据。交接包含路径、运行模式、实际验证结果、失败原因和待人工动作；真实执行前必须有明确授权和原生凭据配置。

## 协作规则

1. 同一文件只能由一个线程负责；需要跨区改动时先由主统筹裁决归属。
2. 默认顺序：Skill 主研发提出契约 → 专家线程做宿主/证据验证 → 网站线程处理必要的网站接线 → 主统筹验收并更新交接。
3. 所有真实 Provider、WorkBuddy 在线执行、数据库迁移和生产部署都是单独闸门；没有明确授权只做到 dry-run 或离线验证。
4. 每轮交接必须包含：改了什么、改了哪些路径、实际验证命令与结果、未做事项、阻塞项、下一步建议。
5. 任何线程发现边界冲突，立即停在可审查状态并回报主统筹，不自行覆盖他人改动。
6. Hypit clean-room 边界由所有线程共同遵守；用于复刻目的触碰受限 Hypit 源码必须为“否”。

## 当前验收边界

- Task 1–4 离线基础和 Task 5 preflight 已完成，最近离线核验 46/46；不再从 Task 1 开始，不能写成真实生成通过。
- 2026-11-02 统筹更正：三片 6.583333 秒有效竖屏的失败来自旧 ±0.5 秒输出门槛；旧“最多 5.17 秒”判断撤回。输出 ±1 秒与有效竖屏校验已上线，三条原结果恢复 `completed`，不再阻塞本 Skill 离线验证；这是历史恢复，不是新 live Pilot。
- 连续 5–15 秒和诊断 UI 网站发布进行中，取得收据前不记上线。
- 正式 WorkBuddy 宿主、真实 Provider transport、live Pilot 和商业验收仍待。离线/fake 验证不能代替它们。
