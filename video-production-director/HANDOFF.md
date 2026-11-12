# HANDOFF — Video Production Director

## 当前接回与本地闭合（2026-11-06）

用户已将本 Skill 的唯一实现、契约、测试和目录交接职责重新交回本线程；本节覆盖此前“只读等待”的临时边界。当前实际工作区为 `lamp-saas-mvp-next`，分支 `codex/opencode-longrun-20261104`，HEAD `92b087455e7cfd024709804c6bf8f5abe05ebcee`。本轮没有回退、清理或覆盖其他线程的未提交改动，也没有修改网站、`workbuddy-expert/` 或根级协调文件。

本轮只做 Skill 目录的本地闭合：复核 `adapters/workbuddy/manifest.json` 中 `SKILL.md` 的 SHA256 与实际文件一致，复跑 Skill 全量离线测试和 Python 编译检查，并用 `workbuddy-check` 验证 manifest/readiness。当前本地代码、契约和离线门禁没有发现新的未闭合实现缺口；六层 QA、音频例外不放宽晋升、媒体时长/哈希/版本绑定和重复键拒绝仍按既有契约执行。详细回执见[接回回执](docs/2026-11-06-skill-recovery-receipt.md)。

实际验证：`python -B -m unittest discover -s tests -q` → `Ran 81 tests ... OK`；`python -B -m compileall -q scripts tests adapters` → 退出码 `0`；`python -B -m scripts.cli workbuddy-check templates/project --skill-root . --manifest adapters/workbuddy/manifest.json --require-manifest --mode offline` → `status=ready`、`connector_status=offline_ready`、`credential_status=unconfigured`、`secret_checked=false`，四项检查全部 `pass`。manifest 中 `SKILL.md` SHA256 为 `2ac071b2166852b90ced857bdeee2c8256aabc69b8aab3506226c7904256e91f`，与实际文件一致。

唯一下一步仍是外部宿主边界：由用户把当前冻结的 Skill/专家交接指令交给正确的 WorkBuddy 宿主，先只消费新代码并执行一次无生成的 prepare/只读 capability 检查，再回传 source 版本、`source_audio_scope` 的 `audio unknown/continue` 记录、六层未晋升状态和 `generation_authorized` 结果。宿主加载、guide 接线、prepare/quote/request_sha256、账户级 billing 只读确认、真实 Provider、live Pilot、内容/商业验收均未在本轮执行；没有供应商调用、网络请求、生成、费用、部署、commit 或 push。用于复刻目的触碰 Hypit 受限源码：否。

## 当前接替入口与实测审查（2026-11-03）

用户已明确新建 Skill 研发聊天接替旧所有者；当前唯一所有者为 `01a1a1cc-7f96-75f2-a486-0498b38b5300`，工作区 `lamp-saas-mvp-next`、分支 `codex/next-phase-20261103`、HEAD `6b4c2f4eaaa76449a13da6c749cd6f07bfc66b6c`。旧 Skill ID 和下文旧路径仅为历史。专家当前由 `01a1a1c5-2de9-7df1-b98a-e522a262132c` 负责；统筹仍为 `01a18812-e080-7762-af86-076dbd40a3ff`。角色授权、首次写入保存和实际接单回报见[接替回执](docs/2026-11-03-takeover-receipt.md)。

本次只审查音频非目标＋真实视觉输入路径，以及专家实际差异/专项测试，不替专家实现。最新[独立契约审查](docs/2026-11-03-audio-visual-contract-review.md)覆盖真人消息与project/revision/三媒体SHA绑定、正常完整视觉、两段最终plan_context/plan_review、本次动作阶段continue/stop与最终六层。用户已确认三段正常速度完整看完，声音本次非必需且仍unknown；旧报告中必须heard的历史要求不覆盖本次裁定。前段技术/动作/近景末态合格可按既定条件继续后段，不以本次音频unknown再次阻断；最终六层QA和accepted仍保持原严格门禁。

当前QA代码/测试/schema/manifest的10项SHA原样保护；辅助只读复核实际运行完整76项、0失败。主代理独立运行专家新音频专项16项、0失败，当前真实项目14项正负绑定检查符合预期；本地validator退出0但generation_authorized=false。两段最终plan_review/真实证据/过期拒绝/15冻结输入保护已核，专家7文件及16成员审查归档SHA匹配；建议统筹验收本地范围。专家整套回归回执130通过/1跳过，主审未重复全套。原先“缺plan_review”已解除，当前剩余是正确宿主消费新代码/客户工具与guide远端接线，再取真实prepare/quote/request_sha256；尚无新候选，不证明动作或accepted。实际证据见审查报告，旧76项不替代新实现验证。本轮无平台/付费/生成/安装/部署/commit/push；通用能力等待真实实测结果后再沉淀。

## 当前QA证据门禁集成（2026-11-03）

统筹已验收修订2为离线软件候选，并明确授权Skill主研发选择性集成到本工作区 `lamp-saas-mvp-next` / `codex/next-phase-20261103`。仅同步QA证据/两晋升入口/schema/行为测试/契约的精确任务差异；保留下面既有所有者回执及历史原文，manifest和网站保护文件不改。

本版拒绝JSON文件重复键，动作事件绑定实际有限正片长，六层证据完整才能晋升；已解析Mapping无法恢复上游已丢失的键。集成后已在本工作区实际完整离线76/76通过（0跳过），compileall及差异检查退出0；共享保护8/8 SHA不变。当前交付见[集成报告](docs/2026-11-03-qa-evidence-guard-integration.md)，冻结修订2及原始日志见[研发报告](docs/2026-11-03-qa-evidence-guard.md)。未安装宿主/部署/调用平台/生成/付费/commit/push，旧候选内容拒收与技术completed保留；真实Pilot/动作及商业验收不因此通过。

## 当前所有者回执（2026-11-03）

Skill 主研发已在 `lamp-saas-mvp-next`、`codex/next-phase-20261103`、基线 `6b4c2f4` 接单恢复无付费工作。manifest SHA 单字段修正经所有者复核建议保留，冻结 SHA 未变；本轮 46/46 测试、42 文件内存编译及严格 offline readiness 通过。详见 [所有者回执](docs/2026-11-03-owner-receipt.md)。宿主通过状态仅引用用户转交报告；真实 Provider transport、live Pilot 和商业验收仍待。下文旧路径、暂停和“宿主未验”等为历史阶段记录，当前全局事实以根 STATUS 为准。

- 版本：0.2.6-dev（P0/P1 offline engine）
- 更新时间：2026-11-02（Asia/Shanghai）
- 项目根目录：C:\Users\boss0\Desktop\05-项目文件夹\网站制作\lamp-saas-mvp\video-production-director
- 当前状态：P0 生产决策与执行质量、P1 Hypit 风格生产系统的离线契约、本地引擎、可复用语义组件记录层、局部编辑计划层、WorkBuddy 离线包 manifest 验收、Lampstage 注入式 offline adapter 和单镜头 Pilot preflight 已实现并通过测试；Provider adapter 合同 harness、Mock 可恢复闭环和宿主 readiness 检查已补齐；P2 商业独立引擎的 clean-room、凭据和发行骨架已完成，正式 WorkBuddy 安装/连接器、真实 Provider transport、live Pilot 和商业验收仍待完成。

## 1. 研究目标

本项目的目标不是继续复制或包装 Hypit，而是从干净目录开始，建设一个可独立商业化演进的 Agent 视频生产 Skill。

目标能力覆盖：

1. 从参考视频复刻和改编视频；
2. 从文字 Brief 和素材开始创作视频；
3. 替换人物、商品、场景、语言、字幕、旁白和 CTA；
4. 对已有视频做局部修复和局部变体；
5. 管理可复用的视频、字幕、音频、图形和效果组件；
6. 根据不同镜头需求选择合适的本地处理或生成服务；
7. 保留可继续编辑的项目记录、版本关系、候选结果和质量证据。

参考视频复刻是主要入口，但不是整个产品边界。

## 2. 已验证的 Hypit 公开能力

以下结论来自 Hypit 官方公开仓库、Skill 文档和公开项目文件文档；本项目没有复制 Hypit 源码、Runtime、Provider、私有端点或认证逻辑。

已验证的公开能力：

- 读取完整参考视频、抽帧并分析画面、声音、文字和时间关系；
- 将参考视频转化为可编辑、可重复运行的生产工作流；
- 把人物、商品、B-roll、字幕、旁白、音乐、图形和特效作为不同生产材料；
- 通过组件、Source、Recipe、Run、Build、Result 管理视频制作；
- 复用既有结果并生成主持人、产品、语言、CTA 或结构变体；
- 将已有素材和生成素材混合到同一作品中；
- 支持本地或托管模型服务，以及可替换的 Provider；
- 在 Studio 或预览中查看时间线并继续修改；
- 通过项目文件保存 Brief、Analysis、Timeline、Treatment、Progress 和交付关系；
- 在中断后从已有项目、Build 和 Result 恢复，而不是重复提交整个任务。

Hypit 的公开资料没有发现一份独立的官方 PRD/SPEC 单文件。官方 Skill、Quickstart、Project Files、Build/Run/Result 和 Studio 文档共同构成事实上的公开产品规范。

## 3. 当前已完成的研究

### 3.1 Hypit 与旧版复刻 Skill 的对比

旧版 Skill 的范围过窄，核心集中在：

- 参考视频分段；
- 起态图和人物/商品参考；
- 单段视频生成；
- EDL 拼接；
- 技术 QA 和动作 QA。

它缺少 Hypit 风格的：

- 通用视频生产模式；
- 语义时间线；
- Script、Caption、Audio、Graphic 和 Effect 组件；
- 可复用组件和结果血缘；
- Provider 能力注册和按镜头路由；
- 从文字 Brief 直接创作；
- 已有作品的组件级变体。

### 3.2 WorkBuddy 真实测试报告

已读取：

C:\Users\boss0\WorkBuddy\2026-10-28-21-49-40\validation-v4\REPORT-全过程执行记录.md

该报告证明新 Skill 已在 WorkBuddy 专家中真实执行过：

- 执行周期为 2026-10-28 至 2026-10-30；
- 进行了 9 轮 Lampstage 生成和 4 轮 H3 生成；
- 产生 18 条 Lampstage 请求记录；
- 对同一参考视频进行了分段、连续帧分析、节奏分析、候选验收和局部重做；
- H3 倒放方案在 0.75 秒内实现了左右两袖动作；
- 仍存在 2.7 秒跨渲染硬切、虎头帽占画面、单条无接缝完整渲染未完成等问题。

因此，当前问题是实际生产质量和系统能力不足，不是没有跑过任务。

### 3.3 历史真实失败观察（2026-10-28 至 2026-10-30）

已观察到：

- 模型无法稳定表现细粒度的逐臂穿衣动作；
- 参考动作理解错误会被写进提示词并放大为生成错误；
- 当时记录为 6 秒时长档位多次失败，4 秒窗口在部分情况下被上游拒绝；其中六秒失败归因已被 2026-11-02 新证据取代，见下文更正；
- 当时 5 秒窗口可用但造成分段和时间映射压力；这不是当前 Provider 时长能力上限；
- 模型会遗漏中间动作、改变商品状态或提前完成动作；
- H3 能复现大结构，但不能稳定保证商品和手部动作的精确关系；
- 下载代理 fake-IP 和短时 token 过期会干扰执行判断；
- 一次 dry-run 写入正式输出目录并覆盖了正式成片；
- 当时缺少稳定的 Provider 能力矩阵和生成前 pilot gate；本目录现已补齐离线 registry 和 gate，真实能力仍待运行时验收。

2026-11-02 统筹证据更正：三片均为 6.583333 秒、有效竖屏，六秒失败来自旧输出校验 ±0.5 秒门槛；旧“最多 5.17 秒”判断撤回。输出 ±1 秒容差和有效竖屏校验已上线，三条原结果已恢复 `completed`。这是历史原结果恢复，不能算作本 Skill 的新 live Pilot 或真实 Provider transport 验收；这些旧视频也不再构成 Skill 离线验证阻塞。连续 5–15 秒与诊断 UI 的网站发布正在进行，取得发布收据前不记为上线。

### 3.4 本轮新目录实现

已在本项目根目录完成：

- P0：新的 Skill 入口、生产模式、局部编辑优先、Provider 能力路由、Pilot Gate、候选隔离、分层 QA、状态机和恢复规则；
- P1：项目初始化、Reference/Timeline/Component/Run/Candidate/Result 数据契约、语义时间线、组件依赖和影响范围、本地 EDL 校验、候选到结果晋升门禁、离线 mock Provider、CLI；
- P2：clean-room 清单、许可证台账模板、凭据边界、发行 allowlist、干净环境和商业验收等级。

离线验证结果：

- Python unittest：15 tests，0 failures；
- Python compileall：scripts、tests、adapters 通过；
- JSON 解析：schemas、templates 和 provider contract 共 19 个文件通过；
- CLI 冒烟：init、recover、help 通过；
- 未调用网络、真实 Provider 或付费服务。

## 4. 未来 Skill 的输入

### 4.1 用户意图

- 文字 Brief；
- 参考视频或参考链接；
- 必须保留、必须替换和允许改编的内容；
- 输出比例、时长、声音和发布目标；
- 预算、授权和交付范围。

### 4.2 媒体和素材

- 参考视频；
- 人物身份图或角色档案；
- 商品图片、结构图和细节图；
- 场景、背景和构图参考；
- 原声、配音、音乐和字幕；
- 已接受的父版本；
- 已验收的可复用组件。

### 4.3 工具和服务

- 本地媒体处理能力；
- 当前可调用的图像、视频、音频和转写 Provider；
- Provider 的输入、输出、时长、分辨率、费用和恢复能力；
- 宿主环境提供的安全凭据状态。

## 5. 未来 Skill 的输出

每个完整项目至少应输出：

1. 用户 Brief 和当前制作目标；
2. 参考理解档案；
3. Timeline、Script、动作事件和素材职责；
4. 语义生产计划；
5. Provider 能力选择和单次请求记录；
6. 可编辑的组件、时间线和依赖关系；
7. 候选视频及其版本、哈希和来源；
8. EDL、合成文件和最终输出；
9. 技术、画面、动作、声音、播放和用户接受状态；
10. 成本、失败、未知结果和恢复记录；
11. 下一次可继续修改的项目交接资料。

最终 MP4 只是交付物之一，不应被视为完整的可编辑项目本身。

## 6. 能力边界

### 6.1 必须支持

- 参考视频复刻和改编；
- 从 Brief 开始的视频创作；
- 人物、商品、场景、语言和 CTA 变体；
- 局部修复和局部重做；
- 本地确定性媒体处理；
- 多 Provider 能力检查和按镜头选择；
- 候选隔离、失败恢复和版本回退；
- 分层 QA；
- 正常速度播放和声音检查；
- 可继续编辑的项目交付。

### 6.2 不应默认承诺

- 任意视频一次生成成功；
- 逐帧或逐像素完全一致；
- 普通参考生成具备硬首尾帧或区域编辑能力；
- 模型一定保留商品结构和手部动作；
- 生成服务成功就代表成片合格；
- 固定的分段数量、时长、分辨率、帧率或 Provider；
- 未经实际验证的自动动作正确性；
- 未核实的供应商价格和容量。

### 6.3 Clean-room 商业边界

正式实现：

- 不导入 Hypit 包；
- 不执行 Hypit Runtime、CLI、SVML、SVS 或 SVRun；
- 不调用 Hypit 私有接口、HypiHub 私有能力或 Hypit 认证；
- 不复制 Hypit 源码、旧项目记录、个人凭据或测试媒体；
- 不把 Hypit 研究目录直接打包交付；
- 使用自有项目契约、组件模型、Provider 接口和本地媒体引擎；
- 客户凭据由宿主环境的原生配置入口管理；
- 发行前完成依赖、来源和许可证审计。

## 7. 关键研究资料和代码路径

### 7.1 当前新 Skill

- Skill 入口：C:\Users\boss0\Desktop\05-项目文件夹\网站制作\lamp-saas-mvp\video-production-director\SKILL.md
- 项目说明：C:\Users\boss0\Desktop\05-项目文件夹\网站制作\lamp-saas-mvp\video-production-director\README.md
- 文档索引：C:\Users\boss0\Desktop\05-项目文件夹\网站制作\lamp-saas-mvp\video-production-director\docs\README.md
- 来源边界：C:\Users\boss0\Desktop\05-项目文件夹\网站制作\lamp-saas-mvp\video-production-director\provenance\README.md

### 7.2 旧版研究资料

- 旧 Skill：C:\Users\boss0\.codex\skills\video-replica-director
- 旧项目 PRD：C:\Users\boss0\Desktop\05-项目文件夹\hypit\docs\video-replica-director\PRD.md
- 旧项目 SPEC：C:\Users\boss0\Desktop\05-项目文件夹\hypit\docs\video-replica-director\SPEC.md
- 旧研究记录：C:\Users\boss0\Desktop\05-项目文件夹\hypit\docs\video-replica-director\RESEARCH.md
- 旧交接资料：C:\Users\boss0\Desktop\05-项目文件夹\hypit\HANDOFF_video-replica-director_20261021.md

### 7.3 WorkBuddy 真实测试

- 真实执行报告：C:\Users\boss0\WorkBuddy\2026-10-28-21-49-40\validation-v4\REPORT-全过程执行记录.md
- 测试工程：C:\Users\boss0\WorkBuddy\2026-10-28-21-49-40\validation-v4\project
- H3 子项目：C:\Users\boss0\WorkBuddy\2026-10-28-21-49-40\validation-v4\h3-sleeve

### 7.4 官方公开参考

- Hypit 官方仓库：https://github.com/hypit-ai/hypit
- 官方 Skill：https://github.com/hypit-ai/hypit/blob/main/skills/hypit/SKILL.md
- 官方 Quickstart：https://github.com/hypit-ai/hypit/blob/main/docs/quickstart.md
- 官方项目文件说明：https://github.com/hypit-ai/hypit/blob/main/skills/hypit/references/creation/project-files.md
- 官方许可证：https://github.com/hypit-ai/hypit/blob/main/LICENSE

## 8. 尚未解决的问题

1. 已有 Script、Caption、Audio、Graphic、Effect、B-roll 的离线记录层，尚未实现完整渲染/编排生产层；
2. 尚未接入真实 Provider transport 的 submit/status/recover/download 闭环（当前只有注入式 fake transport 和离线 Mock）；
3. 已有局部编辑/修复计划层，尚未实现真实区域编辑、跟踪、遮罩和商品结构保护媒体处理；
4. 尚未解决细粒度手部动作和商品结构保持；
5. 尚未建立 WorkBuddy 专家的正式安装、升级和连接器契约；
6. 尚未完成真实新参考片的完整商业验收；
7. 尚未完成所有依赖、来源、许可证和发行包审计；
8. 尚未形成跨项目的质量基准集和回归测试集；
9. Provider 的当前能力和费用仍只能按运行时证据确认，不能由离线 registry 自动保证。

## 9. 当前阶段判断

当前版本应定义为：

> 已完成 clean-room 项目边界、P0/P1 离线契约和本地执行骨架；2026-11-02 最近一次离线核验为 46 项测试通过。真实 Provider transport、live Pilot、正式 WorkBuddy 专家宿主和商业发行仍待验收。

旧版 Skill 的测试结果不能直接作为新 Skill 的质量证明。旧 Hypit 研究结果只能作为公开工作流思想、失败经验和产品要求的输入，不能直接作为新实现的代码或运行依赖。

## 10. 下一阶段任务

### 已完成 — P0/P1 离线实现

1. PRD、SPEC、ARCHITECTURE、QUALITY-MODEL、IMPLEMENTATION-PLAN；
2. schemas、templates 和 provider contract；
3. provider registry、Pilot Gate、状态机、隔离、哈希、语义 Timeline 和组件图；
4. 本地媒体探针、EDL、候选晋升门禁和离线 mock provider；
5. 46 项离线测试、compileall、JSON 解析、Provider adapter harness、WorkBuddy manifest/readiness、语义组件记录层、局部编辑计划层、Lampstage fake transport adapter、Pilot preflight 和 CLI 冒烟。

### 下一阶段 — P1 真实集成与 P2 商业发行

1. 实现正式 WorkBuddy 安装、升级和连接器适配；
2. 按已补齐的 provider contract 接入已授权的真实 Provider，先完成单镜头 Pilot；
3. 实现局部区域编辑、跟踪、遮罩、商品保护和字幕/音频/图形组件；
4. 在独立环境完成 reference adaptation、variant、repair 和 brief-to-video 真实任务；
5. 完成来源、许可证、依赖、凭据和发行包审计；
6. 完成干净环境安装升级和商业任务验收；
7. 再决定是否进入发行或部署。

## 11. 本轮执行记录（2026-10-31）

### 做了什么

- 新增纯本地 `scripts/providers/contract.py`，提供 adapter 必需方法的结构检查和失败前置校验；
- 扩展离线 `MockProvider`，支持 `prepare`、幂等 request hash、`recover` 和 `download`，未知任务保持 unknown，离线结果明确为 manifest-only；
- 更新 provider contract JSON 和 README，记录完整方法集合及离线实现边界。
- 新增纯本地 `scripts/integration/workbuddy.py` 和 `workbuddy-check` CLI，支持独立 project/Skill 根目录，区分 offline、未配置、认证失败、网络失败和 Provider 拒绝，不读取秘密。

### 改了哪些文件

- `scripts/providers/contract.py`
- `scripts/providers/mock_provider.py`
- `scripts/integration/workbuddy.py`
- `scripts/integration/__init__.py`
- `tests/unit/test_provider_contract.py`
- `tests/unit/test_workbuddy_integration.py`
- `adapters/provider-contract/contract.json`
- `adapters/provider-contract/README.md`
- `adapters/workbuddy/README.md`
- `scripts/cli.py`
- `docs/INTEGRATION.md`
- `README.md`
- `SKILL.md`
- `CHANGELOG.md`
- `HANDOFF.md`

### 验证结果

- Python unittest：21 tests，0 failures；
- `python -m compileall -q scripts tests`：通过；
- schemas、templates、provider contract 共 19 个 JSON 文件解析：通过；
- CLI `--help` 和离线路由 smoke：通过，未调用网络或付费服务。
- CLI `workbuddy-check` 的离线 smoke：通过；未安装、认证或调用 WorkBuddy/Provider。

### 未做与限制

- 未接入真实 Provider、未提交真实请求、未验证真实 token/下载/费用；
- 未完成正式 WorkBuddy 安装、升级和连接器适配，未完成局部区域编辑、跟踪、遮罩、商品保护和商业发行审计；
- Mock 的 download 只返回 manifest-only 元数据，不产生可播放视频。

### 需要用户拍板的问题

- 首个真实 Provider 的选择、最低能力集合和单镜头 Pilot 授权仍待明确；
- WorkBuddy 专家安装/连接器的宿主入口和验收环境仍待提供。

### Clean-room 声明

本轮未读取、修改、复制或执行 Hypit 源码、Runtime、CLI、私有接口或凭据。

## 18. Task 5 离线执行记录（2026-10-31）

### 做了什么

- 新增 `scripts/planning/pilot_preflight.py` 和 `schemas/pilot-preflight.schema.json`，只选择一个最高风险镜头并检查输入完整性、Provider capability、request hash、预算、素材授权、凭据状态、回滚引用和停止条件；
- `offline`/`dry-run` 生成明确的 fake outcome，固定 `network=false`、`paid_service=false`、`acceptance=unverified`；
- live 模式要求 `credential_status=configured`、`live_authorized=true` 且 Provider capability 已验证；当前 Lampstage external-unverified，因此不会变成 execution-ready；
- 新增 `pilot-preflight` CLI，并补充 SPEC、QUALITY-MODEL、INTEGRATION 文档。

### 改了哪些文件

- `scripts/planning/pilot_preflight.py`
- `scripts/cli.py`
- `tests/unit/test_pilot_preflight.py`
- `schemas/pilot-preflight.schema.json`
- `docs/SPEC.md`
- `docs/QUALITY-MODEL.md`
- `docs/INTEGRATION.md`
- `docs/superpowers/plans/2026-10-31-next-phase.md`
- `HANDOFF.md`

### 验证结果

- `python -m unittest discover -s tests -q`：46 tests，0 failures；
- `python -m compileall -q scripts tests adapters`：通过；
- schemas、templates、adapters 共 23 个 JSON 文件解析：通过；
- CLI help 显示 `pilot-preflight`；fake outcome 测试确认无网络、无付费服务且不写父文件。

### 未做与限制

- 未选择或授权真实 Provider，未配置 live 凭据，未连接 WorkBuddy，未提交真实 Pilot；
- 未验证真实费用、远端状态、下载主机或真实媒体质量；
- 当前 Pilot preflight 是离线记录和停止条件检查，不等于 live Pilot 通过。

### Clean-room 声明

本轮未读取、修改、复制或执行 Hypit 源码、Runtime、CLI、私有接口或凭据。

## 17. Task 4 执行记录（2026-10-31）

### 做了什么

- 新增 `adapters/lampstage/adapter.py` 和包入口，使用注入式 transport 实现 `getCapability`、`prepare`、`submit`、`getStatus`、`recover`、`download`、`cancel`、`normalizeResult`；
- 保留 request hash、parent hash、attempt、remote ID 和 artifact refs，按 `capability_mismatch`、`request_failure`、`transport_failure` 分类；
- 同一 request hash + attempt 幂等，attempt 超过上限明确拒绝，unknown submit 只查询状态而不自动重投；
- 更新 Provider request/capability schema 和 adapter 文档，明确 fake transport、live transport 未验证和无凭据边界。

### 改了哪些文件

- `adapters/lampstage/adapter.py`
- `adapters/lampstage/__init__.py`
- `adapters/lampstage/README.md`
- `tests/unit/test_lampstage_adapter.py`
- `schemas/provider-capability.schema.json`
- `schemas/provider-request-job.schema.json`
- `adapters/provider-contract/README.md`
- `docs/superpowers/plans/2026-10-31-next-phase.md`
- `HANDOFF.md`

### 验证结果

- `python -m unittest discover -s tests -v`：40 tests，0 failures；
- `python -m compileall -q scripts tests adapters`：通过；
- schemas、templates、adapters 共 22 个 JSON 文件解析：通过；
- 未配置 transport 时 adapter 返回 `unknown / transport_failure / network=unknown`，未发起网络请求；
- fake transport 覆盖 submit/status/recover/download、重试上限、能力拒绝和下载失败。

### 未做与限制

- 未实现或验证 Lampstage 的真实 HTTP/API transport、认证、价格、下载主机或真实媒体交付；
- adapter 的 capability 仍为 external-unverified，不能作为真实生产就绪证明；
- 未调用真实 Provider、WorkBuddy 在线宿主或付费服务。

### Clean-room 声明

本轮未读取、修改、复制或执行 Hypit 源码、Runtime、CLI、私有接口或凭据。

## 16. Task 3 执行记录（2026-10-31）

### 做了什么

- 新增 `adapters/workbuddy/manifest.json`，绑定 Skill 版本、入口文件 SHA-256、Python/runtime commands、ffmpeg/ffprobe 声明、offline/dry-run/live 模式和 host-native credential policy；
- 新增 `templates/workbuddy/host-readiness.json`，凭据状态只使用 `configured/unconfigured`，网络和秘密序列化明确关闭；
- 扩展 `scripts/integration/workbuddy.py`，校验 manifest 完整性、Skill 版本、文件哈希、运行时依赖、媒体工具声明、模式边界和凭据策略；
- 扩展 `workbuddy-check` CLI 支持 `--manifest` 与 `--require-manifest`，输出不包含凭据值；
- 修复并覆盖了带缩进 frontmatter 的 Skill 版本解析回归。

### 改了哪些文件

- `adapters/workbuddy/manifest.json`
- `adapters/workbuddy/README.md`
- `templates/workbuddy/host-readiness.json`
- `scripts/integration/workbuddy.py`
- `scripts/cli.py`
- `tests/unit/test_workbuddy_integration.py`
- `docs/INTEGRATION.md`
- `docs/superpowers/plans/2026-10-31-next-phase.md`
- `HANDOFF.md`

### 验证结果

- `python -m unittest discover -s tests -q`：35 tests，0 failures；
- `python -m compileall -q scripts tests adapters`：通过；
- schemas、templates、adapters 共 22 个 JSON 文件解析：通过；
- manifest 实际 SHA-256 校验：`manifest_hash_match=True`；
- 临时项目 `init` + `workbuddy-check --require-manifest --mode offline`：ready；
- 未连接真实宿主、未调用真实 Provider、未读取或输出凭据。

### 未做与限制

- manifest 验收只证明包元数据、版本和本地文件哈希正确，不证明 WorkBuddy 已安装或宿主已加载；
- 未执行 online/live 连接器检查、真实 Provider 请求、真实媒体交付或商业验收；
- ffmpeg/ffprobe 只做声明校验，是否安装仍由宿主 readiness 参数决定。

### Clean-room 声明

本轮未读取、修改、复制或执行 Hypit 源码、Runtime、CLI、私有接口或凭据。

## 15. Task 2 执行记录（2026-10-31）

### 做了什么

- 新增 `scripts/media/local_edit.py`，生成归一化区域、编辑区间、上下文帧、遮罩来源、跟踪状态、商品保护锁、音频策略、回插范围和父/子版本哈希的纯数据计划；
- 跟踪存在缺口时强制降级为 `unknown`，遮罩状态为 `blocked`，不静默执行；
- 新增 `simulate_repair_clip_hashes` 和 `validate_untouched_hashes`，验证未受影响片段哈希保持不变；
- 新增 `local-edit-plan` CLI，仅打印计划，不覆盖父 Candidate/Result；
- 新增 `schemas/local-edit.schema.json` 并补充 SPEC/ARCHITECTURE 规则。

### 改了哪些文件

- `scripts/media/local_edit.py`
- `scripts/cli.py`
- `tests/unit/test_local_edit.py`
- `schemas/local-edit.schema.json`
- `docs/SPEC.md`
- `docs/ARCHITECTURE.md`
- `docs/superpowers/plans/2026-10-31-next-phase.md`
- `HANDOFF.md`

### 验证结果

- `python -m unittest discover -s tests -v`：31 tests，0 failures；
- `python -m compileall -q scripts tests adapters`：通过；
- schemas、templates、adapters 共 20 个 JSON 文件解析：通过；
- CLI help 显示 `local-edit-plan`，未调用网络、真实 Provider、WorkBuddy 在线执行或付费服务。

### 未做与限制

- 未实现真实像素级编辑、计算机视觉跟踪、遮罩渲染或商品结构保护；
- 当前输出是可审计计划和哈希约束，不是可播放修复视频；
- 真实 Provider、正式 WorkBuddy 宿主和商业验收仍未验证。

### Clean-room 声明

本轮未读取、修改、复制或执行 Hypit 源码、Runtime、CLI、私有接口或凭据。

## 12. 交接规则

后续任何实现或研究都必须：

- 先读取本文件；
- 在本目录内创建或修改文件；
- 不覆盖旧 hypit 工作区；
- 不复制 Hypit 源码；
- 不将计划中的能力写成已完成能力；
- 对真实生成、历史重放、离线模拟和未验证状态分别标注；
- 每完成一个阶段，更新本文件的版本、更新时间、已完成事项、未决问题和下一阶段任务。

## 13. 下一轮执行计划

可执行计划见 `docs/superpowers/plans/2026-10-31-next-phase.md`。Task 1–4 的离线实现及 Task 5 preflight 已完成；下一步由当前专家对话进行宿主验收，真实 Provider transport、live Pilot 和商业验收仍待。离线测试、fake transport 和 preflight 不依赖两条旧六秒视频。

## 14. Task 1 执行记录（2026-10-31）

### 做了什么

- 新增 `scripts/project/component_records.py`，为 Script、Caption、Audio、Graphic、Effect、B-roll 提供带 owner、rights、version、input/output refs、input hashes、Provider 适用性、限制和 provenance 的纯数据记录 builder/validator；
- 扩展 `ComponentGraph` 保存组件 metadata，不改变原有版本递增、父版本校验、依赖校验和 impact scope 语义；
- 新增变体影响计算，显式报告 changed、locked、impacted 和 blocked 组件；
- 扩展 semantic component schema 和 SPEC 文档，保持旧字段兼容，不实现真实媒体渲染或视觉跟踪。

### 改了哪些文件

- `scripts/project/component_records.py`
- `scripts/project/component_graph.py`
- `tests/unit/test_component_records.py`
- `schemas/semantic-component.schema.json`
- `docs/SPEC.md`
- `HANDOFF.md`

### 验证结果

- `python -m unittest discover -s tests -v`：25 tests，0 failures；
- `python -m compileall -q scripts tests adapters`：通过；
- schemas、templates、adapters 共 19 个 JSON 文件解析：通过；
- 未调用网络、真实 Provider、WorkBuddy 在线执行或付费服务。

### 未做与限制

- 组件记录层不负责字幕烧录、音频混音、图形渲染或 B-roll 合成；
- 未实现局部区域编辑、跟踪、遮罩和商品保护的媒体处理；
- 真实 Provider、正式 WorkBuddy 宿主和商业验收仍未验证。

### Clean-room 声明

本轮未读取、修改、复制或执行 Hypit 源码、Runtime、CLI、私有接口或凭据。


## 对话框导航（2026-11-02）

唯一全局角色表见 [根 docs/THREAD-COORDINATION.md](../docs/THREAD-COORDINATION.md)；本目录专属边界见 [docs/THREAD-COORDINATION.md](docs/THREAD-COORDINATION.md)。当前专家为“WorkBuddy 专家｜执行与证据（新对话）”，thread `01a197b0-feb2-7241-9f5c-df8669ba630e`；旧 `01a18862-a7ac-7e32-adf3-687a587a8dc8` 已不可用，不再作为执行入口。

## 工作区去留审计（2026-11-01）

以下为 2026-11-01 审计时点记录，未跟踪状态和归档判断不代表当前 Git 状态。

- 已完成只读内容审计，报告见 `docs/2026-11-01-workspace-disposition.md`；
- 当前整个 `video-production-director/` 仍是未跟踪目录，建议作为独立 Skill 包整体保留；
- 重新验证 46 项离线测试、compileall 和 23 个 JSON 文件解析均通过；
- 未发现偏离 reference adaptation、brief-to-video、variant、repair、continuation、组件复用、Provider 路由和可恢复交付方向的实现；
- 现有 `.codex-tmp/workspace-snapshot-20261101` 只含未跟踪路径清单，不含本目录文件内容，清理前仍需完整归档或纳入版本控制；
- 本轮未开发、删除、提交、部署或调用真实服务，未触碰 Hypit 源码或凭据。

## 上下文治理记录（2026-11-02）

- 仅更正本 HANDOFF 和目录协调文档的事实与导航，未修改实现或全局根文档；
- 更新专家对话入口，根协调表为唯一全局角色表；保留历史观察并标注六秒失败新归因及已恢复状态；
- 校验方式：审查两份文档 diff、链接和状态措辞；文档小改未重跑测试，最近实际离线验证仍为 46/46；
- 连续 5–15 秒与诊断 UI 尚待网站发布收据；本 Skill 的真实 Provider transport、live Pilot 和商业验收仍待；
- 未创建任务、未生成、未调用供应商、未产生费用，未读取 Hypit 源码或密钥。

