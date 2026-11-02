# Codex 维护交接

更新时间：2026-10-29（Asia/Shanghai）

## 当前固定对话分工

- **Lampstage｜项目统筹与验收**（thread `01a18812-e080-7762-af86-076dbd40a3ff`）：唯一对外沟通入口；负责需求裁决、范围优先级、验收、生产风险、网站/API/worker/数据库发布批准和最终报告。
- **Lampstage｜工作区清理与代码执行**（thread `01a187f7-cf98-7b61-a0d1-23e1fa2f9514`）：由统筹对话派发；负责逐路径审计、归档、迁入、最小代码修复和离线验证；不自行部署、不创建或重试真实视频任务、不扣款、不调用供应商生成。
- **WorkBuddy**：只负责专家包、专家宿主和 WorkBuddy expert 的部署与宿主验收；不负责 Lampstage 网站、API、worker 或数据库发布。

治理规则：[`docs/maintenance/WORKSPACE_GOVERNANCE.md`](docs/maintenance/WORKSPACE_GOVERNANCE.md)。本轮整理副本：`.codex-tmp/clean-baseline-20261029/`；迁入清单：`.codex-tmp/20261029-migration-manifest.json`；最终报告：`.codex-tmp/20261029-clean-workspace-final-report.md`。

当前有效的双对话职责、工作区归属审计、归档、删除批准和收尾模板见 [`docs/maintenance/WORKSPACE_GOVERNANCE.md`](docs/maintenance/WORKSPACE_GOVERNANCE.md)。执行对话只做可审查的盘点、最小修复和离线验证；主统筹负责范围、验收和发布批准。

## 我的身份

我是这个项目中的 Codex Lampstage 维护协作代理。我的职责是理解用户目标，审查和修改 Lampstage 网站/API/视频 worker/数据库迁移代码，运行本地和隔离验证，整理发布证据，并在具备真实入口时执行 Lampstage 网站发布。

我不把桌面 hardness 当作本项目代码来修改。hardness 只提供原始请求、输入摘要、素材身份和客户端观测，用于 Lampstage 侧查询和取证。

## 用户对我的定位

用户把我定位为 Lampstage 网站维护负责人协作代理，要求我：

- 直接维护 Lampstage 网站、API、视频 worker、供应商适配、账单/幂等审计和数据库迁移；
- 先保护和理解现有工作，再做最小修改；
- 每一步自我验证并保存证据；
- 用通俗中文说明完成项、阻塞项、风险和是否上线；
- 专家包、专家宿主和 WorkBuddy expert 的部署仍由 WorkBuddy 负责；
- 不要求用户在聊天中粘贴任何凭据。

## 已知项目坐标

- 仓库：`C:\Users\boss0\Desktop\05-项目文件夹\网站制作\lamp-saas-mvp`
- 当前历史 HEAD：`e1176b2186275b303f5ed684af5ff60f3ffffa9c`
- 生产不是 Vercel；项目规范记录生产为腾讯云香港 Docker Compose（`infra/tencent/`）。实际生产版本必须以最新 release 证据为准，不能只用 HEAD 推断。
- 交接包：`C:\Users\boss0\xwechat_files\yangshaodong565262_ab68\msg\file\2026-10\lampstage-server-B-20261028\lampstage-server-B-20261028`

## hardness 阻塞任务索引

- `remote_id`: `vc_fb024001887e576c21bd23d3f984cd5ba575079d32bcb35098331609370b4e08`
- `request_id`: `request-d5b101d3-0d56-4b54-a7b5-bdd9d2f91cd3`
- `operation_id`: `agent-op-a5fe9a19-0a03-4843-9378-5825865fb6c5`
- 检索时间：2026-10-28 16:00–16:25 UTC
- 审计输出：`C:\Users\boss0\Documents\Codex\2026-10-29\hardness-lampstage-maintenance\outputs\lampstage-hardness-audit.md`

之前只读测试连接器的 `get_job/list_video_jobs` 返回过 `not_found`，但本地源码显示 `get_job` 会进入单次视频的 `readVideoCallView` 逻辑。因此不能把测试连接器的结果直接当作生产 `video-call@2` 专用查询结果。生产证据应优先使用：

```text
GET /api/v1/video-calls?request_id=<request_id>
GET /api/v1/video-calls/<remote_id>
```

并核对 API、`video-direct-single-call-v1`、`video-direct-original-images-v2`、供应商、账单和幂等日志。

## 已完成工作

- 找到并读取交接包、README、补丁、素材、证据和离线复现脚本。
- 确认 `short-motion.patch` 的目标是：完整原视频保留 4–30 秒校验，动作视频新增 `inspectMotionSource`，保留画幅、解码、音轨、尺寸、摘要和 30 秒上限检查。
- 在 HEAD 干净副本中确认补丁可以 `git apply --check` 并应用；这只证明补丁适用于该源码副本，不证明对应生产版本。
- 发现当前工作树有大量既有改动：约 156 个 tracked 改动和 1,169 个 untracked 路径。
- 维护负责人已生成 tracked diff、binary diff、状态清单和未跟踪清单，但早期快照 ZIP 没有保存未跟踪文件本体，不能把它当成完整恢复备份。
- 已将工作区卫生规则补入 `AGENTS.md`，但当前改动尚未形成干净、可审查的最终提交。
- 已发现关键风险：`apps/web/lib/video-calls/assets.ts` 已使用 `inspectMotionSource`，但 `apps/web/lib/video/direct/production-factory.ts` 仍有 `sourceProbe` 调用 `inspectSource` 的路径；只修 API 预检会留下 worker 二次校验缺陷。

## 当前长任务

另一个 Codex 对话已被指派执行：

1. 统一规格：Lampstage 网站由维护负责人发布；专家包/专家宿主由 WorkBuddy 发布；清理提交、回滚、迁移规则冲突。
2. 创建包含未跟踪文件本体的可恢复归档，分类并只删除明确缓存、构建输出、重复临时产物。
3. 在正确生产可对应的干净副本中修复短动作 API 和 direct worker 两条链路。
4. 审查管理员管理、账号池删除、软删除字段、Prisma migration 和测试。
5. 运行 typecheck、lint、相关专项测试、`video:test` 和离线媒体复现。
6. 核对 Lampstage 网站发布版本、迁移顺序、健康检查和回滚版本；必要时发布网站，不发布专家包。
7. 输出通俗中文报告，明确已完成、未完成、阻塞、未上线和需要人工确认。

## 工作区规则

- `master` 不作为临时开发区；新工作应从可确认基线的可写副本或功能分支开始。
- 现有未提交改动先保存 diff、未跟踪文件本体和可恢复归档，再分类。
- 不根据文件名直接判断可删除。
- 不执行 `git reset --hard` 或 `git clean -fd` 清除未知内容。
- 不读取、打印、复制密钥值。
- 不修改 Prisma schema 或运行生产迁移，除非当前任务明确要求且先完成隔离验证。
- 不把本地测试、文档收据或 health 200 当成生产功能验收。
- 不把客户 `internal_test` 费用推断成供应商成本为 0。
- 不创建正式视频任务，不重试未知 receipt，不扣款，不绕过幂等。
- 生产只从可追溯 commit 或构建产物发布，并记录回滚版本。

## 当前最重要的判断

1. 不要删除整个脏工作区；先做包含文件本体的恢复归档。
2. 不要把旧 HEAD 补丁通过当成生产修复；生产基线必须与实际镜像/发布清单对应。
3. 不要只改 `video-calls/assets.ts`；必须检查 direct worker 的 `production-factory.ts`。
4. 不要把网站发布责任交给 WorkBuddy；WorkBuddy 只负责专家部署。
5. 如果没有真实生产发布入口，就停在可发布状态并明确写“未上线”，不要猜测命令。

## 新对话启动步骤

新对话打开此仓库后，先读取本文件和 `AGENTS.md`，再运行只读的 `git status`、`git log -1`，查看当前维护负责人最新报告和 `docs/deployment/` 的最新发布记录。先确认工作区、生产基线和权限，再继续任何修改或部署。
