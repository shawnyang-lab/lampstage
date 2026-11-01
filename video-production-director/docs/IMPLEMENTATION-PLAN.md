# Implementation Plan

## 阶段 0：文档与边界（P0）
**产出**：PRD、SPEC、ARCHITECTURE、QUALITY-MODEL、商业边界索引。  
**验收**：六种生产模式、输入输出、时间线、Provider、Pilot、QA、恢复和商业边界均有契约。

## 阶段 1：项目与数据骨架（P0）
实现：
- project init/resume；
- Brief、Reference Archive、Timeline、Material、Component、Run、Candidate、Result、QA schema；
- schema 校验、ID/版本/哈希和只读父版本；
- provenance 与 request ledger。

验收：离线 fixture 可创建、保存、加载和恢复；无凭据、无付费调用。

## 阶段 2：本地媒体基线（P1）
实现：
- ffprobe/抽帧/场景检测；
- 裁切、缩放、fps、混音、字幕和拼接；
- EDL、哈希和播放检查；
- dry-run 与正式目录隔离。

验收：用合成 fixture 完成一条 clone/adapt 的本地合成，技术 QA 全通过。

## 阶段 3：语义规划与局部编辑（P1）
实现：
- 从参考或 Brief 生成 Timeline/Script；
- 事件前置/后置状态；
- 局部修复计划、上下文帧和回插；
- Material/Component 依赖图。

验收：可修改人物、商品、语言和 CTA；局部缺陷不重做无关片段。

## 阶段 4：Provider 合同与路由（P1）
实现：
- Provider adapter contract；
- capability registry；
- route scoring；
- prepare/submit/status/recover/download；
- capability gap、request failure、transport failure 分类。

验收：使用 mock adapter 验证状态机、重试上限、断点恢复和成本记录；禁止真实付费调用。

## 阶段 5：Pilot Gate 与 QA（P1）
实现：
- 代表性镜头 Pilot；
- 关键动作证据；
- 技术/画面/动作/声音/播放/用户接受 QA；
- Candidate→Result 晋升；
- 报告模板和回归用例。

验收：复现真实报告中的 6 秒失败、4 秒拒绝、动作压缩、接缝、dry-run 覆盖和 fake-IP 分类，但使用脱敏 fixture。

## 阶段 6：WorkBuddy 接入与真实非付费演练（P1）
实现：
- 安装/配置检查；
- 连接器健康状态；
- 离线或 dry-run 专家流程；
- 恢复和交接摘要。

当前已完成：本地 `workbuddy-check` readiness 检查和状态分类，可在无秘密输出的情况下区分离线就绪、未配置、认证失败、网络失败和 Provider 拒绝；正式安装、升级、连接器适配和专家宿主验收仍待完成。

验收：能在无秘密输出的情况下区分未配置、认证失败、网络失败和 Provider 拒绝。

## 阶段 7：商业验收（P2）
实现：
- 依赖、来源、许可证审计；
- 干净环境安装升级；
- 真实授权素材的端到端任务；
- 质量基准集、成本上限和发行包。

验收：至少一个 brief-to-video、一个 reference adaptation、一个 variant、一个 repair 任务通过用户接受；未验证能力仍明确标记。

## 任务优先级

- **P0**：契约、项目记录、语义时间线、Provider 能力、Pilot、QA、恢复、隔离。
- **P1**：本地媒体、局部编辑、Provider mock、WorkBuddy 接入、真实非付费演练。
- **P2**：商业发行、跨项目基准、安装升级、来源审计。

## 风险与缓解

| 风险 | 缓解 |
|---|---|
| 关键动作不可控 | Pilot + 事件证据；换 Provider/局部素材 |
| Provider 时长窗口不稳定 | Registry 记录实测矩阵；预检具体窗口 |
| dry-run 污染结果 | 独立目录、不可变哈希、晋升制 |
| 网络/认证误判 | 分层错误码与恢复状态 |
| 版本血缘丢失 | 父版本只读、组件哈希、request ledger |
| 付费/许可证风险 | 默认 mock/offline；发行前审计 |

## 未决问题

1. 首个生产 Provider 的最低能力集合和真实可用矩阵；
2. 语义 Timeline 的最终 JSON Schema 与迁移策略；
3. 局部区域编辑的统一坐标系；
4. 用户接受如何在自动 QA 与人工批准之间签名；
5. 不同发布平台的码率、字幕和音频规范；
6. 商业定价、配额和多租户隔离。

