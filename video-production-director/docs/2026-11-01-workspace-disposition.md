# Video Production Director 工作区去留审计（2026-11-01）

## 结论

`video-production-director/` 当前是一个完整的未跟踪目录，而不是主仓库中已落地的修改集。目录内没有生成媒体、缓存、凭据文件或构建产物；主要内容是源码、测试、契约、模板、产品文档和 clean-room 证据。建议把它作为一个独立 Skill 包整体保留并纳入后续可审查提交范围，不应按文件扩展名或“未跟踪”状态批量删除。

当前产品方向仍明确包含：reference adaptation、brief-to-video、variant、repair、continuation、语义组件复用、Provider 路由和可恢复项目交付。审计未发现已经实现的代码偏离该方向，但真实 Provider、正式 WorkBuddy 宿主、真实媒体生产和商业发行仍未验收。

## 审计范围与状态

- 路径：`video-production-director/`
- Git 状态：整个目录显示为 `?? video-production-director/`。
- 当前文件：约 115 个未跟踪路径记录；其中包含 26 个空 `.gitkeep`。
- 源码与测试：42 个 Python 文件，约 148 KB。
- 契约与模板：23 个 JSON 文件，约 36 KB。
- 文档：21 个 Markdown 文件，约 83 KB。
- Python 项目无运行时第三方依赖：`pyproject.toml` 的 `dependencies = []`。
- 本轮未读取或复制 Hypit 源码，未读取凭据，未调用网络、真实 Provider 或付费服务。

## 应保留并进入后续提交范围

### 1. 产品入口与治理文件

- `SKILL.md`
- `README.md`
- `HANDOFF.md`
- `CHANGELOG.md`
- `pyproject.toml`
- `.gitignore`
- `agents/openai.yaml`
- `provenance/README.md`
- `provenance/clean-room-checklist.md`

依据：这些文件定义 Skill 入口、版本、运行边界、clean-room 约束和交接状态，是可安装、可审计和可恢复交付的必要部分。

### 2. 产品规格与质量边界

- `docs/PRD.md`
- `docs/SPEC.md`
- `docs/ARCHITECTURE.md`
- `docs/QUALITY-MODEL.md`
- `docs/IMPLEMENTATION-PLAN.md`
- `docs/COMMERCIAL-BOUNDARY.md`
- `docs/INTEGRATION.md`
- `docs/README.md`
- `docs/THREAD-COORDINATION.md`

依据：这些文件共同定义已授权产品方向、离线/真实执行边界、Provider 与 WorkBuddy 集成门禁，以及不得把计划能力写成已完成能力的验收口径。

### 3. 当前离线生产引擎源码

- `scripts/project/**`
- `scripts/planning/**`
- `scripts/media/**`
- `scripts/providers/**`
- `scripts/review/**`
- `scripts/integration/**`
- `scripts/cli.py`
- `adapters/lampstage/**`
- `adapters/provider-contract/**`
- `adapters/workbuddy/**`
- `adapters/local/README.md`

依据：这些文件实现当前已完成的项目初始化/恢复、版本血缘、组件记录、语义时间线、局部编辑计划、Provider 合同、假 transport、Pilot preflight、分层 QA 和 WorkBuddy 离线 readiness。它们互相引用，应作为一个版本一致的代码集保留。

### 4. 契约、模板与测试

- `schemas/*.json`
- `templates/project/*.json`
- `templates/provider/*.json`
- `templates/workbuddy/*.json`
- `tests/unit/*.py`
- `tests/__init__.py`

依据：这些文件是源码行为的可执行合同和回归证据。不得只保留实现而移除测试或 schema。

## 可移除或归档移出的重复/可再生项

本轮没有发现需要归档的生成媒体、测试输出、`__pycache__`、打包产物或本地项目实例。以下项目仅属于仓库卫生优化，当前未删除：

### 1. 已有真实文件目录中的冗余 `.gitkeep`

下列 13 个 `.gitkeep` 所在目录已有真实文件，删除后目录仍会被 Git 保留，可在正式提交前移除，无需单独归档：

- `adapters/lampstage/.gitkeep`
- `adapters/local/.gitkeep`
- `adapters/provider-contract/.gitkeep`
- `schemas/.gitkeep`
- `scripts/media/.gitkeep`
- `scripts/planning/.gitkeep`
- `scripts/project/.gitkeep`
- `scripts/providers/.gitkeep`
- `scripts/review/.gitkeep`
- `templates/project/.gitkeep`
- `templates/provider/.gitkeep`
- `templates/workbuddy/.gitkeep`
- `tests/unit/.gitkeep`

其余空目录占位符用于预留 examples、references、contract tests、fixtures、reports 和 test-support；在这些目录有正式内容前可继续保留。

### 2. 阶段性协作材料

- `NEW-CHAT-PROMPT.md`
- `docs/superpowers/plans/2026-10-31-next-phase.md`

这两项不是运行时依赖。当前它们仍提供交接与任务完成证据，建议本次保留；待 Skill 首次正式落地并形成稳定任务记录后，可移到历史文档区或归档目录。不能在首次提交前直接删除，因为 Task 1–5 的完成边界和 live Pilot 停止条件仍由它们补充说明。

## 需要用户或统筹决定的事项

审计未发现确实偏离已授权产品方向、应当丢弃的源码或文档。以下是落地前需要明确的治理选择：

1. 是否将整个 `video-production-director/` 作为独立 Skill 包一次性纳入版本控制。当前目录没有任何已跟踪基线，拆散提交会削弱代码、schema、测试和文档的一致性。
2. 统一版本号。`README.md`、`SKILL.md`、WorkBuddy manifest 和 `HANDOFF.md` 使用 `0.2.6-dev`，但 `pyproject.toml` 仍为 `0.2.0.dev0`。商业打包前必须统一；当前不应据此宣称可发行。
3. 建立发行 allowlist 或明确不使用 allowlist。当前 `HANDOFF.md` 描述了发行骨架，但项目中没有实际 `release/allowlist.txt`。这是商业发行审计缺口，不影响离线测试。
4. 是否保留空的 examples/references 目录占位符。它们符合后续 reference adaptation、brief-to-video 和 variant 示例方向，但目前没有验收样例，不能被描述为功能证据。

## 已实现与未验收边界

| 能力 | 当前状态 | 可声称范围 |
|---|---|---|
| 语义组件复用 | offline verified | Script、Caption、Audio、Graphic、Effect、B-roll 的记录、版本、权利、哈希、依赖和影响范围；不含真实渲染 |
| repair/local edit | offline verified | 区域、时间范围、上下文帧、遮罩来源、商品锁、父子血缘和未受影响片段哈希检查；不含像素编辑或真实跟踪 |
| WorkBuddy 交接 | offline verified | manifest、Skill 哈希、命令和凭据策略校验；不证明宿主已安装或已连接 |
| Provider adapter | fake transport verified | submit/status/recover/download/error classification 合同；不证明真实 HTTP、认证、价格和下载可用 |
| single-shot Pilot | preflight only | 最高风险镜头选择、预算/权利/凭据状态/停止条件；未提交真实任务 |
| reference adaptation | contract/planned | 尚无本实现中的独立真实验收 |
| variant | contract/planned | 有组件影响范围与父版本血缘；尚无真实媒体验收 |
| repair | plan only | 尚无真实修复媒体验收 |
| brief-to-video | contract/planned | 尚无真实端到端验收 |
| continuation | architecture target | 有恢复、版本和父结果契约；尚无跨中断真实生成验收 |
| 商业发行 | unverified | clean-room 与凭据边界已定义；许可证清单、干净环境安装、打包和商业验收未完成 |

## 最近验证证据

2026-11-01 在当前目录重新执行：

```text
python -m unittest discover -s tests -q
Ran 46 tests in 0.586s
OK

python -m compileall -q scripts tests adapters
通过（退出码 0）

JSON parsing
json_files=23
```

`adapters/workbuddy/manifest.json` 的 `skillVersion` 为 `0.2.6-dev`，其中记录的 `SKILL.md` SHA-256 与当前文件一致：`8e34d6fc4e4db591932dc2fe23f3a55c003a3af6085bb49c4503cb03df120bd6`。

这些证据只证明离线实现和静态合同当前通过，不证明真实 Provider、WorkBuddy 在线宿主、播放质量、用户接受或商业发行通过。

## 可恢复性与现有归档

现有工作区治理快照位于：

- `.codex-tmp/workspace-snapshot-20261101/tracked.diff`
- `.codex-tmp/workspace-snapshot-20261101/tracked-stat.txt`
- `.codex-tmp/workspace-snapshot-20261101/untracked.txt`

其中 `untracked.txt` 记录了 115 条 `video-production-director/` 路径，但该快照没有保存这些未跟踪文件的内容。2026-10-29 的 safe archive 早于本 Skill 的 2026-10-31 实现，不能作为当前目录的恢复副本。

因此，当前源码的恢复依赖仍是工作目录本身。在任何移动、清理或拆分操作前，应先建立包含文件内容和哈希清单的可恢复归档，或将完整目录纳入可追溯版本控制。本轮没有创建归档、移动文件或删除内容。

## Clean-room 声明

本轮只读取 `video-production-director/`、根级治理文件和 `.codex-tmp` 中的工作区清单/报告；未读取、修改、复制或执行 Hypit 源码、Runtime、CLI、私有接口或凭据。
