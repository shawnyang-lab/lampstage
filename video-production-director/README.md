# Video Production Director

这是一个从干净目录重新建设的 Agent 视频生产 Skill。

它的目标接近 Hypit 的产品形态：以参考视频复刻作为重要入口，同时支持从 Brief 创作、人物或商品变体、局部修复、视频族模板、组件复用、Provider 路由和可恢复交付。

当前版本：0.2.6-dev

当前已完成：

- 独立项目边界和目录结构；
- clean-room 和商业发行边界；
- WorkBuddy 入口 Skill；
- 初步的生产模式和项目所有权定义；
- 真实 validation-v4 测试结果归档；
- P0/P1/P2 实施目录和交接记录。

已经完成的离线基础能力：

- PRD、SPEC、架构和质量模型；
- Reference Archive、Semantic Timeline、组件版本和项目恢复契约；
- Provider capability registry、Pilot Gate、状态机和错误分类；
- 本地媒体探针、EDL 校验、候选到结果的分层 QA 晋升门禁；
- dry-run 隔离、哈希绑定、成本/来源模板和离线 mock provider；
- Provider adapter 合同检查，以及 Mock 的 prepare/恢复/manifest-only 下载闭环；
- Script、Caption、Audio、Graphic、Effect、B-roll 的可复用组件记录、哈希和变体影响范围；
- 局部编辑/修复计划、上下文帧、商品保护锁和未受影响片段哈希校验；
- WorkBuddy manifest 版本/哈希/runtime/media-tools 验收和脱敏 readiness 输出；
- Lampstage 注入式 offline adapter，覆盖状态恢复、下载、重试边界和错误分类；
- 单镜头 Pilot preflight、最高风险镜头选择、预算/授权/回滚检查和 fake outcome；
- python -m scripts.cli 的 init、route、pilot、inspect、qa、recover、promote 命令。
- `workbuddy-check` 离线宿主 readiness 检查，可区分未配置、认证失败、网络失败和 Provider 拒绝。

当前仍在建设：

- WorkBuddy 安装和专家集成；
- 商业发行前的来源、许可证和干净环境审计；
- 真实 Provider 的授权执行和用户接受验收。

先读：

1. HANDOFF.md
2. SKILL.md
3. docs/PRD.md
4. docs/SPEC.md
5. docs/IMPLEMENTATION-PLAN.md

本实现不导入、执行或认证 Hypit，不包含 Hypit 代码、HypiHub 凭据、旧项目媒体或个人账号配置。

