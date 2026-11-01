# 四对话框协作分工

更新时间：2026-10-31

本文件是 `video-production-director` Skill 研发期间的对话框协调规则。主统筹负责拆分、验收和冲突裁决；其他对话框只在自己的边界内工作。

## 1. Lampstage｜项目统筹与验收

- 线程：`01a18812-e080-7762-af86-076dbd40a3ff`
- 角色：总负责人、需求裁决、跨区验收、最终状态汇总。
- 负责：读取各线程交接；决定下一项工作；检查是否触碰 AGENTS.md 红线；确认离线验证、真实执行、宿主验收和生产发布的状态边界；维护本文件和根级交接结论。
- 不负责：直接替代 Skill 主研发编写 Skill 代码；直接替代 WorkBuddy 专家执行；把网站生产发布和专家包发布混在一起。

## 2. 继续视频生产 Skill 开发

- 线程：`01a18f42-adff-7a71-b42e-d8a29a47ef60`
- 角色：Skill 主研发。
- 工作根：`video-production-director/`
- 负责：Skill 文档、schemas、adapters、scripts、tests、离线 Mock Provider、WorkBuddy 交接协议和 HANDOFF；按计划推进语义组件层、局部编辑契约、Provider adapter 的离线实现。
- 禁止：读取或复制 Hypit 受限源码；读取或输出凭据；未获明确授权调用真实 Provider 或产生费用；修改 `apps/web`、`workbuddy-expert` 或生产配置；把真实 Provider、WorkBuddy 宿主或商业验收写成已完成。
- 输出：每轮只在 `video-production-director/` 内写改动，并更新该目录 `HANDOFF.md`，注明验证类型和未完成项。

## 3. Lampstage｜专家执行与证据

- 线程：`01a18862-a7ac-7e32-adf3-687a587a8dc8`
- 角色：WorkBuddy 专家包、专家宿主和证据链负责人。
- 负责：`workbuddy-expert/` 下专家包、宿主接线、离线/真实执行证据、宿主验收和发布包状态；只按 Skill 主研发提供的契约执行。
- 禁止：修改 `video-production-director/` 的核心实现；修改 `apps/web`、数据库、worker 或腾讯云生产；把 private review、机械门禁通过或历史回放写成可分发、真实生成或商业验收通过。
- 输出：专家包路径、运行模式、证据文件、失败原因和待人工动作；真实执行前必须有明确授权和原生凭据配置。

## 4. Lampstage｜网站、发布与工作区治理

- 线程：`01a187f7-cf98-7b61-a0d1-23e1fa2f9514`
- 角色：Lampstage 网站/API/worker/数据库和工作区治理负责人。
- 负责：`apps/web`、Prisma migration（仅在 SPEC 明确授权时）、腾讯云发布流程、生产健康/就绪/只读核验、工作区归档与发布记录。
- 禁止：修改 `video-production-director/` Skill 核心实现；修改 `workbuddy-expert/` 专家包；创建真实视频任务、重试旧任务、扣款或调用供应商生成，除非另有明确授权。
- 输出：代码/测试/部署候选证据，明确写出未提交、未部署、未迁移和未产生费用的状态。

## 协作规则

1. 同一文件只能由一个线程负责；需要跨区改动时先由主统筹裁决归属。
2. 默认顺序：Skill 主研发提出契约 → 专家线程做宿主/证据验证 → 网站线程处理必要的网站接线 → 主统筹验收并更新交接。
3. 所有真实 Provider、WorkBuddy 在线执行、数据库迁移和生产部署都是单独闸门；没有明确授权只做到 dry-run 或离线验证。
4. 每轮交接必须包含：改了什么、改了哪些路径、实际验证命令与结果、未做事项、阻塞项、下一步建议。
5. 任何线程发现边界冲突，立即停在可审查状态并回报主统筹，不自行覆盖他人改动。
6. Hypit clean-room 边界由所有线程共同遵守；用于复刻目的触碰受限 Hypit 源码必须为“否”。

## 当前推进顺序

下一项由 Skill 主研发从 `docs/superpowers/plans/2026-10-31-next-phase.md` 的 Task 1 开始，优先完成可离线验收的语义组件层。专家线程保持待命，先不做真实生成；网站线程不因 Skill 研发而改生产代码；主统筹在每个阶段末核对交接与验证证据。
