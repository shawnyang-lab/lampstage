# Video Production Director — PRD

## 1. 产品定义

Video Production Director（VPD）是一个 clean-room、可继续编辑的 Agent 视频生产系统。它把 Brief、参考素材、语义时间线、可复用组件、Provider 能力和分层 QA 组织成可恢复的生产项目。

参考视频复刻是入口之一，不是产品边界。系统同时支持从文字 Brief 创作、已有作品变体、局部修复和续作。

公开能力研究仅参考 Hypit 的公开 Skill、Quickstart 和 project-files 文档：
- https://github.com/hypit-ai/hypit/blob/main/skills/hypit/SKILL.md
- https://github.com/hypit-ai/hypit/blob/main/docs/quickstart.md
- https://github.com/hypit-ai/hypit/blob/main/skills/hypit/references/creation/project-files.md

不导入 Hypit 代码、Runtime、私有端点、凭据、项目记录或测试媒体。

## 2. 用户与问题

目标用户是需要快速生产广告、社媒短片、商品演示、角色变体和局部修复的创作者、营销团队及 WorkBuddy 专家。

当前痛点：
- 参考视频能被看懂，但难以变成可编辑、可重演的计划；
- 生成模型能力与镜头需求不匹配，失败常被误判为“再试一次”；
- 组件、候选、版本和质量证据分散；
- 单条生成失败会迫使整条片重做；
- dry-run、网络、凭据和下载错误会污染正式结果。

## 3. 生产模式

| 模式 | 输入 | 输出 |
|---|---|---|
| clone | 参考视频、保留/替换约束 | 结构相近的可编辑项目与候选片 |
| adapt | 参考视频 + 角色/商品/场景/语言替换 | 指定替换后的变体 |
| brief-to-video | 文字 Brief、素材、发布约束 | Script、Timeline、素材计划、候选片 |
| variant | 已验收父版本 + 组件变更 | 带血缘的子版本 |
| repair | 已有视频 + 时间区间 + 缺陷描述 | 局部修复并回插的候选 |
| continuation | 已有视频尾帧/项目状态 + 新段落 Brief | 连续的新片段与合成片 |

## 4. 输入

- 用户意图：目标、平台、比例、时长、语言、声音、CTA、预算；
- 参考：视频、链接、截图、脚本、节拍要求；
- 材料：人物、商品、场景、B-roll、音频、字幕、图形、效果；
- 约束：必须保留、必须替换、允许改编、授权范围；
- 环境：可用 Provider、能力、凭据状态、存储和本地媒体工具。

## 5. 输出

每个项目都应保留：
1. Brief、约束和用户决策；
2. Reference Archive 与分析证据；
3. 语义 Timeline、Script、Caption、Audio、Graphic 和 Effect；
4. Material/Component 清单及依赖；
5. Provider 选择、请求、响应、成本和错误记录；
6. Candidate、Result、版本关系和哈希；
7. EDL、合成视频和可继续编辑的项目记录；
8. 技术、画面、动作、声音、播放和用户接受 QA；
9. 失败、未知、恢复和下一步建议。

MP4 是交付物之一，不等于完整项目。

## 6. 产品原则

- 局部编辑优先：能用确定性裁切、遮罩、合成或区域修复解决时，不重生成整镜头。
- 语义先于提示词：先确认动作事件和材料职责，再生成 Provider 请求。
- 能力路由：按镜头需求和 Provider 能力选择，而不是按品牌默认。
- 候选隔离：dry-run、失败响应和正式输出必须使用不同目录/命名空间。
- 可恢复：任何长任务都可从项目记录、请求台账和已验收组件继续。
- 证据驱动：生成成功不等于质量通过；关键动作必须有逐格或时间区间证据。
- 明示未知：未验证的时长、价格、容量、动作能力不得写成承诺。

## 7. P0/P1/P2 范围

### P0
产品与数据契约、六种生产模式、Reference Archive、语义 Timeline、Provider Registry、Pilot Gate、候选隔离、分层 QA、恢复规则。

### P1
项目初始化/恢复、组件依赖、本地媒体处理、Provider 适配、候选血缘、WorkBuddy 接入、至少一个真实参考片和一个局部修复验收。

### P2
来源/许可证审计、安装升级、干净环境验证、商业任务验收、跨项目质量基准集。

## 8. 明确不承诺

不承诺任意视频一次成功、逐像素一致、模型一定保持商品和手部关系、固定分段数量/时长/Provider、未经验证的自动动作正确性或未核实的供应商价格和容量。

## 9. 成功指标

- 项目可从中断点恢复，不重复提交已完成请求；
- 每个生成镜头先通过 Pilot Gate；
- 关键动作均有明确事件和证据；
- 局部问题可局部修复；
- dry-run 绝不覆盖正式产物；
- 交付包含可编辑记录、血缘和 QA 证据；
- 真实任务能区分能力不适配、请求失败和质量失败。

