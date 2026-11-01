# 新对话启动提示词

请在项目目录

C:\Users\boss0\Desktop\05-项目文件夹\网站制作\lamp-saas-mvp\video-production-director

继续上一个对话已经完成的全部任务，不要从零重新设计，也不要回到旧 hypit 文件夹直接修改。

请先依次读取：

1. 当前项目根目录的 AGENTS.md；
2. HANDOFF.md；
3. README.md；
4. SKILL.md；
5. docs/PRD.md；
6. docs/SPEC.md；
7. docs/ARCHITECTURE.md；
8. docs/QUALITY-MODEL.md；
9. docs/IMPLEMENTATION-PLAN.md；
10. docs/COMMERCIAL-BOUNDARY.md；
11. docs/INTEGRATION.md；
12. provenance/clean-room-checklist.md。

## 项目目标

把这个项目建设成一个独立、可商业化演进、类似 Hypit 产品形态的 Agent 视频生产 Skill。

参考视频复刻只是入口，还要支持：

- reference clone；
- reference adaptation；
- brief-to-video；
- character/product variant；
- local repair；
- continuation；
- family template；
- 可复用的语义组件、时间线、字幕、音频、图形、B-roll 和效果。

## 当前已完成状态

P0 已完成：

- 生产模式和 Skill 入口；
- Reference Archive、Semantic Timeline、动作事件和素材职责；
- Provider Capability Registry；
- Pilot Gate；
- capability mismatch、request failure、transport failure 和 quality failure 分类；
- dry-run 隔离；
- 父版本不可变、哈希绑定和候选血缘；
- technical、visual、action、audio、playback、user acceptance 分层 QA；
- 状态机和恢复规则。

P1 离线基础已完成：

- 19 个 JSON Schema、模板和 Provider contract；
- 项目初始化和恢复；
- 语义 Timeline；
- Component Graph 和影响范围；
- Provider registry 和离线路由；
- 本地媒体探针；
- EDL 校验和时间映射；
- Candidate 到 Result 的晋升门禁；
- 离线 mock Provider；
- CLI：init、route、pilot、inspect、qa、recover、promote。

P2 工程边界已完成：

- clean-room 规则；
- 凭据边界；
- 商业发行 allowlist；
- provenance 和 license ledger 模板；
- pyproject.toml；
- WorkBuddy integration contract。

最近验证结果：

- Python unittest：15 tests，0 failures；
- Python compileall：scripts、tests、adapters 通过；
- JSON/TOML 解析通过；
- CLI help、init、recover、route 冒烟通过；
- 没有调用网络、真实 Provider 或付费服务。

## 真实研究背景

真实 WorkBuddy 测试报告位于：

C:\Users\boss0\WorkBuddy\2026-10-28-21-49-40\validation-v4\REPORT-全过程执行记录.md

该测试实际执行了 9 轮 Lampstage 生成和 4 轮 H3 生成，共 18 条 Lampstage 请求记录。已经确认的问题包括：

- 6 秒档位连续失败；
- 4 秒窗口在部分情况下被拒绝；
- 5 秒档位相对可用但造成分段压力；
- 逐臂穿衣动作被模型压缩或遗漏；
- 商品状态和手部接触关系不稳定；
- 2.7 秒跨渲染硬切；
- 虎头帽状态错误；
- fake-IP、短 token 和下载环境会干扰判断；
- 曾经发生 dry-run 覆盖正式成片。

这些问题已经转为当前项目的 Pilot、QA、Provider registry 和隔离规则。

## 下一阶段工作

请优先完成以下工作：

1. 在 WorkBuddy 专家中完成正式安装和 Skill 接入；
2. 实现一个真实 Provider adapter 的 submit/status/recover/download 闭环；
3. 先对一个最高风险镜头执行真实 Pilot，不要直接生成整片；
4. 实现局部区域编辑、跟踪、遮罩和商品结构保护；
5. 完成字幕、Script、音频、图形和 B-roll 的组件化生产层；
6. 在独立环境完成一次 reference adaptation、一次 variant、一次 repair 和一次 brief-to-video；
7. 完成来源、许可证、依赖、凭据和发行包审计；
8. 完成干净环境安装升级和商业验收。

## 必须遵守的边界

- 不读取、复制或改写 vendor/hypit、@hypit/*、Hypit Runtime、Hypit CLI 或 Hypit 私有实现；
- 不调用 Hypit 私有接口、HypiHub 私有能力或 Hypit 认证；
- 不把 Hypit 源码、旧项目记录、旧测试媒体或个人凭据放进当前项目；
- 不索要或回显任何密钥、token、密码或签名 URL；
- 没有明确授权时，不调用真实 Provider、不产生付费任务；
- 不提交、不 push、不部署；
- 不执行 git reset --hard、git clean -fd 或删除未知改动；
- 不把离线测试、历史回放或平台 completed 状态写成真实生成质量验收；
- 每完成一阶段，都要更新 HANDOFF.md 的版本、更新时间、已完成事项、未决问题、验证结果和下一阶段任务。

## 工作方式

先检查当前文件和状态，再修改最小范围的文件。每次工作结束时报告：

1. 做了什么；
2. 修改了哪些文件；
3. 运行了哪些测试以及实际输出；
4. 哪些能力仍未验证；
5. 下一步是什么。

请从当前项目状态直接继续推进，不要重新解释已经完成的 P0/P1 离线工作，也不要把规划中的真实 Provider、WorkBuddy 集成或商业发行写成已经完成。
