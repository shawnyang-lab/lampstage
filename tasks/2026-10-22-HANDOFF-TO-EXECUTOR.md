# 交接说明：交还原执行 agent（2026-10-22）

本文件取代 [2026-10-21-NEXT-SESSION.md](2026-10-21-NEXT-SESSION.md)，那份是写给前一个对话的，它 §4 的问题都已经答完。接手的执行 agent 先读完本文件，再动手。

> **2026-10-22 晚更新：S6 已提交并合并，本文件部分内容已过时。** 最新进展见文末 §9。
> **2026-10-22 更新：改为派单制。** 执行 agent 不再直接执行 SPEC，只执行统管（Claude）发出的 `tasks/wo/WO-xxx.md` 工单。流程见 [执行者守则](wo/EXECUTOR.md)，进度见 [工单看板](wo/BOARD.md)。本文件仍作为背景资料。

## 0. 阅读顺序

1. `AGENTS.md`：执行红线。第 0 节写明生产在**腾讯云香港**（`infra/tencent/` 的 docker compose + Caddy），**不是 Vercel**。Vercel 已于 2026-10-16 暂停。
2. 本文件。
3. `docs/product/2026-10-21-lampstage-platform-prd.md`：本阶段 PRD，§9 是用户拍板的决定。
4. 要执行哪个 SPEC，就读 `tasks/` 下对应的文件（索引在 `tasks/README.md` 顶部）。

## 1. 用户与协作方式

- 用户不是技术背景。汇报时术语要用大白话讲清楚，比如 commit、迁移、push 分别是干什么的。
- 工作方式：先了解现状，再给计划，用户确认后执行。用户说"你定"的事，按推荐方案做，事后说明。
- 产品原则：供应商（视频 RunningHub、图片 OpenLux）必须藏在 Lampstage Key 后面。客户能看到的任何地方，都不能出现供应商名、上游模型名、供应商任务号或上游成本。S6 已经按这条整改；以后新增对外文字，要跑 `apps/web/scripts/tests/vendor-concealment.test.ts`。
- 并行工作：
  - 用户在本机用 **Open Design** 做视觉优化，改动正在工作区里，见 §3.2。
  - 用户在另一个对话框做"借鉴复刻 Hypit skill"，产物完成后按 PRD §6 授权关卡单独评估，评估前不合入。
  - WorkBuddy 负责部署和生产只读核对，用户说它卡住了，正在另一个对话修。

## 2. 任务状态（2026-10-22）

| 编号 | 任务 | 状态 | 下一步 |
| --- | --- | --- | --- |
| S0 | [版本基线](2026-10-21-release-baseline-spec.md) | 执行中 | GitHub `boss007jie-ui/lampstage` **已改为私有**（2026-10-21 实测：未登录访问 404）。本地 master 领先远端，**没有 push**，用户还没授权 push。等 WorkBuddy 完成[生产只读核对](2026-10-21-prod-readonly-baseline-workbuddy.md)，产出 `docs/deployment/2026-10-2x-hk-production-baseline.md` |
| S1 | [API Key 管理](2026-10-21-api-key-management.md) | 待验收 | 代码已经提交。迁移 `20261021140000`、`20261021150000` 还没在任何数据库执行。等 S0 核对完成后，由 WorkBuddy 按 `docs/deployment/release-runbook.md` 上线 |
| S2 | [号池](2026-10-21-runninghub-account-pool-spec.md) | 待执行 | 阶段 A 离线开发：多个个人号，单号并发 5，密钥只放服务器环境变量 |
| S3 | [直连去 Hypit](2026-10-21-video-direct-backend-spec.md) | 待执行 | 阶段 A 离线接线；阶段 B 需要用户授权预算 |
| S4 | [成本记录](2026-10-21-video-billing-spec.md) | 待执行 | 暂不定价，只记录实际花销。建议和 S3 一起做 |
| S5 | [视觉协同](2026-10-21-visual-refresh-coordination-spec.md) | 待执行 | 文件归属见 SPEC §1。Open Design 的改动已经在工作区里，见 §3.2 |
| S6 | [供应商隐藏](2026-10-21-vendor-concealment-spec.md) | **待验收**（10-21 晚离线完成） | 改动**还没 commit**，见 §3.1。上线顺序：先部署服务器，再分发专家包 0.12.0。上线后用测试 Key 调用 `capabilities`、`tools/list`、`get_job` 做线上验收 |

建议顺序：

1. 先请用户确认 S6 是否提交（§4 第 1 条）。
2. 做 S2 阶段 A、S3 阶段 A 和 S4，全程离线，不产生费用。
3. S0 生产核对出来以后，S1 和 S6 一起交 WorkBuddy 上线。

## 3. 工作区现状（未提交改动分两组，不要混在一起提交）

最新提交是 `848edf7 docs: 写明生产在腾讯云香港、Vercel 已退役；记录 S6 用户答复`。

### 3.1 S6 改动（本对话完成，共 44 个路径）

完整清单在 `.codex-tmp/s6-vendor-concealment-20261021/pathspec.txt`（`.codex-tmp` 被 gitignore，只在本机），可以用 `git add --pathspec-from-file=` 单独暂存。清单如下：

- **新增文件**：
  - `apps/web/lib/public-vocabulary.ts`
  - `apps/web/scripts/tests/vendor-concealment.test.ts`
  - `workbuddy-expert/releases/lampstage-creative-expert-0.12.0.{zip,manifest.json,sha256,validation.json,release.md}`
- **网站代码（修改）**：
  - `apps/web/lib/`：`image-models.ts`、`mcp-tools.ts`、`provider-errors.ts`、`providers/index.ts`、`billing/usage.ts`、`video-calls/service.ts`、`video/{consent,http,job-lifecycle,processor,repository,sixref-processor}.ts`
  - `apps/web/app/api/`：`v1/{capabilities,image-jobs,jobs/[id],video-jobs/[id]/render}/route.ts`、`generation/jobs/route.ts`、`generation/jobs/[id]/route.ts`、`my/jobs/route.ts`
- **测试（修改）**：
  - `apps/web/scripts/tests/`：`image-model-selection.test.ts`、`image-reference-mcp.test.ts`
  - 根目录 `scripts/tests/`：`image-expert-bridge.test.mjs`、`local-upload-connector-expert.test.mjs`
- **专家包（修改）**：
  - `workbuddy-expert/lampstage-creative-expert/` 下 9 个文件：`plugin.json`、`README.md`、`agents/…`、`references/{connector-setup,mcp-contract}.md`、`scripts/lampstage-http.mjs`、`skills/image-generation/{SKILL.md,references/multi-reference-images.md}`、`skills/video-generation/SKILL.md`
  - `workbuddy-expert/`：`README.md`、`releases/README.md`、`validate_expert_release.py`、`validation/test_validate_expert_release.py`
- **文档**：`tasks/2026-10-21-vendor-concealment-spec.md`（执行记录）

要点：

- 对外文案集中在 `lib/public-vocabulary.ts`。数据库里已有的 `stage` / `error` 不改，读取时用 `publicJobText()` 转述。
- 图片模型：
  - 对外 id 是 `lampstage_standard`（创境·标准画质）和 `lampstage_hifi`（创境·高保真）。
  - 内部 id `nano_banana_21` / `image_25` 不变，数据库元数据和供应商适配器都继续用它。
  - 旧 id 对外兼容到 **2026-12-20**。`normalizeImageModel()` 同时接受新旧 id，所有对外响应只回显新 id。
- `provider_receipt` 只返回 `{ submitted_at }`，供应商任务号仍保存在服务器内部，用于对账。
- 错误码 `hypit_worker_unavailable` 改为 `render_worker_unavailable`。已核对：专家包和测试都没有按这个值做判断。
- 冻结旧包 0.11.0–0.11.4 和本地试用 0.1.7 的 SHA-256 都没有变。

### 3.2 不属于 S6 的改动（**不要动、不要顺手提交**）

这些改动来自 Open Design 视觉优化（按 S5 的归属规则）或其他会话：

- 页面和样式：`apps/web/app/{account/page.tsx,page.tsx,globals.css,home.module.css,developers/page.tsx,help/page.tsx,privacy/page.tsx,terms/page.tsx}`、`components/site/{SiteHeader,SiteFooter}.tsx`
- 新增的未跟踪文件：`app/{account,developers,help}/*.module.css`、`app/legal.module.css`、`components/brand/BrandLockup.tsx`
- 少量 lint 风格修改，用 `void _x`、`type` 别名、删掉未用的 import 来消除告警：`lib/agent-model/sampler.ts`、`lib/agent/{contracts,repository-base}.ts`、`lib/agent-session/{compiler,read/repository}.ts`、`lib/desktop-auth/contracts.ts`、`lib/jobs/image-service.ts`
- 以下交接文档是本对话写的，可以随 S6 一起提交，或者单独提交一次 docs：
  - 本文件 `tasks/2026-10-22-HANDOFF-TO-EXECUTOR.md`
  - `tasks/2026-10-21-NEXT-SESSION.md`：顶部加了"已过时"标注，S6 那一行改了状态
  - `tasks/README.md`、`AGENTS.md`、`HANDOFF.md`、`项目文档索引.md`：只加了指向本文件的入口，以及 S6 和 0.12.0 的状态

由谁提交、怎么分组，要先问用户。

## 4. 需要先问用户的事

1. **S6 是否提交？** 推荐：按 §3.1 清单单独提交一次，提交信息例如 `feat(s6): 供应商隐藏——对外文案表、模型改名兼容、专家包 0.12.0`。上一轮问过，用户还没答复。
2. **是否 push 到 GitHub？** 仓库已经私有。push 只是把本地版本记录同步到 GitHub 备份，不会触发部署（Vercel Git 连接已在 10-16 解除）。
3. **WorkBuddy 的生产只读核对修好了没有？** 报告放进 `docs/deployment/` 之后，S1 和 S6 才能排上线。
4. **Open Design 那批视觉改动由谁提交？** 是用户自己、Open Design，还是由执行 agent 按 S5 的规则代为提交。

## 5. 用户已拍板的决定（累计）

- PRD §9 第 1–5 条：
  - 号池用多个个人号；
  - 单号并发 5；
  - 密钥第一阶段只放环境变量；
  - Hypit 复刻产物等做完后再评估；
  - 视频暂不定价，只记录花销。
- S6：
  - 对外品牌名定为"创境·标准画质 / 创境·高保真 / 创境渲染"；
  - 旧模型 id 兼容 60 天；
  - 本地试用专家 0.1.x 只给内部用，S3 完成后由平台版替代。
- 2026-10-21 晚，用户说**当前版本处于内部测试阶段，暂不对客户输出**。因此视频报价的字段和数字（`max_coins`、`per_segment_coins`、`video_coins`）这次保留，只去掉"RH 币"字样。等 S4 定价时一起改成段数或 Token。
- 部署：所有 agent 都不得再用 Vercel 部署或排查。部署只由 WorkBuddy 按发布手册执行。

## 6. 验证基线（2026-10-21 晚实测，用于判断是否引入回归）

在 Linux 副本上实测：HEAD 加 S6 改动，与 HEAD 逐项对比。

| 检查 | 基线（HEAD） | 加上 S6 |
| --- | --- | --- |
| `tsc --noEmit` | 55 个错误（缺 playwright 和 tailwind 依赖；以前记录的 50 个已过时） | 55，涉及文件相同 |
| `apps/web` 全部 tsx 测试（142 个文件） | 910 通过 / 35 失败 | 919 通过 / 35 失败（多出的 9 个是新增的 vendor-concealment） |
| 根目录 `scripts/tests/*.mjs`（10 个文件） | 94 通过 / 1 失败 | 94 通过 / 1 失败 |
| 专家包离线校验器 | — | 45/45；0.12.0 ZIP 结果为 `verified` |

已知的既有失败，**不是 S6 引入的**：

- 需要 Postgres 或浏览器运行环境的 `agent-*-postgres`、`desktop-*`、`agent-local-ui-*` 等测试。
- `mcp`、`character-library-mcp` 两个测试断言工具数是 26，实际是 27。
- `image-expert-bridge` 的 schema 对比失败：桥接脚本 `lampstage-http.mjs` 从来没有加 `image_size` 参数，与服务器 MCP 定义不一致。这是既有缺口，可以另开小任务补上。

## 7. 环境提示

- 挂载目录在 Linux 沙箱里很慢。用 `git --no-optional-locks status`（不要加 `-uall`），每条命令都加 `timeout`，单条不要超过约 3 分钟。
- 验证方法：
  1. 用 `git archive HEAD apps/web` 导出到 `/tmp`，再把改动文件覆盖进去；
  2. 依赖在 `/tmp/deps` 里分批 `npm install --ignore-scripts`，用软链接接到副本上；
  3. 运行 `prisma generate`，需要临时设置 `DATABASE_URL` 占位值；
  4. 跑 tsc、tsx 测试和 node 测试。
- 命令超时可能留下 `.git/index.lock`。确认没有 git 进程在跑以后再删除。

## 8. 红线摘要

- 除非用户明确授权，否则不 commit、不 push、不部署。部署只由 WorkBuddy 执行。
- 不在真实数据库上执行迁移。
- 不读取、不打印密钥。
- 不产生付费调用，除非用户书面授权并写明预算。
- 不阅读 `vendor/hypit/node_modules/@hypit/**` 和 `vendor/hypit/packages/**` 的源码（clean-room 规则）。执行记录里要声明"用于复刻目的触碰 Hypit 源码：否"。
- 不覆盖他人未提交的改动（§3.2）。
- SPEC 完成后状态改为 `[待验收]`，不要自己标 `[已完成]`。


## 9. 2026-10-22 晚进展（最新，以本节为准）

| 项 | 状态 |
| --- | --- |
| S6 供应商隐藏 | **已提交** `a1d0871`（44 个路径） |
| 派单制度 | **已落地**：`scripts/wo.mjs` + `tasks/wo/`（守则、模板、看板、错题本） |
| WO-001 桥接脚本补 `image_size` | **已验收并合并** `709c6ea`。已知失败清单里那条"image-expert-bridge 缺 image_size"已修复 |
| 下一个任务 | **S2 号池阶段 A**（离线，不花钱） |
| 尚未 push 到 GitHub | 是。本地 master 领先远端，用户还没授权 |
| Open Design 视觉改动 | 仍在工作区未提交，不属于 S6/S2，**不要动** |

### 9.1 执行者的环境限制（重要）

WorkBuddy（DeepSeek V4.1 Flash）**不能读 `.git/`，也不能运行仓库 `scripts/` 下的脚本**（WorkBuddy 安全规则）。所以：

- 统管先跑 `node scripts/wo.mjs start WO-xxx`，在仓库内开出草稿 `wo-drafts/WO-xxx/`；
- 执行者只改草稿里的文件，报告写主仓库 `tasks/wo/WO-xxx.report.md`；
- 统管跑 `node scripts/wo.mjs check WO-xxx --autocommit`，代为提交并自动验收。

### 9.2 派单给执行者的原则

- 工单只写"给定原文 → 改成什么"这类**逐字替换**的事，WO-001 已验证它能可靠完成。
- 更复杂的逻辑（选号算法、并发、事务）**我自己写**，或拆成很多小工单。
- 硬性禁止：计费、鉴权、迁移、付费调用、部署、Hypit clean-room 边界。

### 9.3 下一步建议（S2 号池阶段 A 的拆法）

SPEC：[2026-10-21-runninghub-account-pool-spec.md](2026-10-21-runninghub-account-pool-spec.md)

1. 先由统管改 Prisma schema + 新迁移（只做加法）。
2. 再写 `lib/video/account-pool.ts` 选号算法（统管主导）。
3. 后台"视频账号池"页面和 API：这是**最适合派给执行者**的部分（表单、列表、按钮），但要先有 schema。
4. 排队不空耗租约（`not_before`）涉及调度，改动面大，统管自己改。
5. 测试补齐：同一条工单里"补测试"必须配 `may_change_assertions: true` 才允许改断言。
