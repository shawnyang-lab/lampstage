# AGENTS.md — Lampstage 仓库执行须知

本文件给所有自动化执行者（Codex / WorkBuddy / 其他 agent）读。**动手前先读完本文件。**

## 0. 生产部署在哪（先看这条，2026-10-21 用户确认）

**生产 = 腾讯云香港单台服务器，docker compose（`db` / `web` / `worker` / `edge`=Caddy），配置在 `infra/tencent/`。不是 Vercel。**

> **2026-11-02 输出验收（当前有效生产）**：web/worker为`20261102-output-acceptance-01`，同digest `sha256:b49c1883…`，源码`24ff8da`。目标时长±1秒含边界，合理竖屏不限定精确比例/尺寸；保留完整解码与资源校验，横屏/方形拒收。无迁移，无8次重试；回滚到20261101-admin-operations-v2。以下旧发布标注保留为历史原文，当前生产以本条及[发布记录](docs/deployment/2026-11-02-output-acceptance-release.md)为准。

> **2026-10-30 管理员软删除与短动作补丁（当前生产）**：web/worker 已切换到 `20261030-admin-short-motion-01`，镜像 `lampstage-formal-release:admin-short-motion-20261030-01`（`sha256:da6a4580…`），迁移 `20261029120000_admin_account_management` 已应用。健康 200、web/worker 同镜像且 RestartCount=0；未创建任务、未扣款、未调用供应商生成。详见 [发布记录](docs/deployment/2026-10-30-admin-short-motion-release.md)。

> **2026-10-28 17:50 有限重试发布（当前生产）**：web/worker 已切换到 `20261028-video-bounded-retry-01`，正式定义 `/srv/lampstage/releases/20261028-video-bounded-retry-01/compose.yml`，镜像 `lampstage-formal-release:video-bounded-retry-20261028-01`（`sha256:fe65ac1c…`），释放收据 `release.json` 状态 `deployed-awaiting-workbuddy-acceptance`。可选 `delivery_policy: "bounded_retry@1"`（最多三次、退避 30/120 秒）；开关 `VIDEO_DIRECT_BOUNDED_RETRY_ENABLED=true`，原任务自动恢复保留。健康 200、两模式认证只读就绪、公开 capabilities 已暴露该策略、图片竖屏能力保留；历史 `req-20261028-val02` 仍 failed/rev5、`vc_15b38ae0…` 仍 completed/rev167。本轮无付费生成。详见 [上线与宿主验收](docs/deployment/2026-10-28-video-bounded-retry-acceptance.md)。**已产生策略记录后不要回退到旧代码**，改为关闭新生成后人工核查。

> **2026-10-28 16:11 原任务恢复发布（历史）**：曾为 web/worker `20261028-video-recovery-01`，正式定义 `/srv/lampstage/releases/20261028-video-recovery-01/compose.yml`。已启用已知原 taskId 的持久自动核查（不重投）；旧阻塞任务 completed rev167，产物已存储并回读验证，unknown=0。该批容器现已停止保留。详见 [发布记录](docs/deployment/2026-10-28-video-auto-recovery-release.md)。

> **2026-10-28 第二阶段：已上线**（原候选 `video-bounded-retry-20261028-01` 已提升为生产，见首条）。验证口径：专项 PostgreSQL 30/30、专家离线 109 项（108 通过/1 跳过）、typecheck/lint 通过；全量 `video:test` 仍有 33 个与前次日志同名失败，**不可声称全量通过**。

> **2026-10-28 15:02 帐号池发布更新**：用户直接授权上线，当前 web/worker 为 `20261028-account-pool-01` project，正式定义 `/srv/lampstage/releases/20261028-account-pool-01/compose.yml`，证据在同目录 `release.json`。统一帐号池支持视频/图片及原生 API Key 加密保存。旧 `20261028-admin-superadmin-01` 容器已停止保留。现有 1 条 unknown 名额原样保留，阻止对应帐号接新任务；新旧镜像的认证只读就绪结果一致。详见 [发布记录](docs/deployment/2026-10-28-unified-account-pool-release.md) 和 [运维上下文](docs/deployment/OPERATIONS_CONTEXT.md)。

> **2026-10-27 01:23发布接线更新**：已批准功能恢复长任务的参考、原创与安全修复已切换，当前web/worker为`lampstage-full-recovery-20261027` project，服务器定义为`/srv/lampstage/releases/20261027-functional-recovery-01/release.json`；db/edge仍在原`tencent` project。管理前先读[当前发布记录](docs/deployment/2026-10-27-original-security-release.md)。直接上批`lampstage-recovery-20261026`及更早两批web/worker均停止保留，不能用旧compose意外重启。内部两视频模式真实就绪检查已通过；普通客户价格未开通；真实成片及WorkBuddy宿主验收未完成。Caddy已原位reload Upgrade防护，容器未重启。此前默认部署分工不构成对本次直接用户授权的否定。

| 项 | 值 |
|---|---|
| 正式域名 | `https://lampstage.com`（响应头 `Via: 1.1 Caddy`） |
| 健康检查 | `https://lampstage.com/api/v1/health` |
| 部署配置 | `infra/tencent/`（`docker-compose.yml`、`Dockerfile`、`Caddyfile`） |
| 发布流程 | `docs/deployment/release-runbook.md` |
| 网站/API/worker/数据库部署执行者 | Lampstage 维护负责人按发布流程执行 |
| 专家包/专家宿主部署执行者 | WorkBuddy；不负责 Lampstage 网站发布 |
| 生产基线 | `tasks/2026-10-21-prod-readonly-baseline-workbuddy.md`（地域、镜像、迁移待核对） |

Vercel 已于 2026-10-16 **退役并暂停**（见 `docs/deployment/2026-10-16-vercel-retirement.md`），`lampstage.vercel.app` 返回 503。因此：

- **不要**用 `vercel` CLI、`.vercel/`、`apps/web/vercel.json`、`scripts/deploy_vercel.py`、`scripts/push_*_env.py` 等 Vercel 脚本去部署、改环境变量、查日志或判断生产状态。这些是历史遗留。
- 环境变量在服务器的 `infra/tencent/.env.prod`（模板 `.env.prod.example`），不在 Vercel env。
- `apps/web/vercel.json` 里的 cron（`/api/cron/weekly-scenes`）在腾讯云上**不会自动运行**；截至 2026-10-13 记录，服务器 `CRON_SECRET` 为空、未配定时触发。要启用需另开 SPEC（该链路会产生真实生图费用）。
- 旧文档里写「Vercel / Supabase / 广州地域 / 未备案被拦截」的段落都是历史快照，与本条冲突时以本条为准。
- 函数超时、Hobby 套餐限制等 Vercel 约束**不适用**于当前生产（Node 常驻进程）。

> **当前交接（2026-10-22）**：任务状态、未提交改动的归属和需要先问用户的事，见 [`tasks/2026-10-22-HANDOFF-TO-EXECUTOR.md`](tasks/2026-10-22-HANDOFF-TO-EXECUTOR.md)。

## 1. 坐标

| 项 | 值 |
|---|---|
| 工作根 | `C:\Users\boss0\Desktop\05-项目文件夹\网站制作\lamp-saas-mvp` |
| 应用根 | `apps/web/`（Next.js 14 App Router + TypeScript + Prisma/PostgreSQL） |
| 任务区 | `tasks/`（SPEC 规格，见 `tasks/README.md`） |
| 临时产物 | `.codex-tmp/`（PoC、preflight、报告一律放这里） |

## 2. 权威文档优先级

读到时冲突，按此顺序取值，**低优先级不得覆盖高优先级**：

1. `PROJECT_CARD.md` 顶部「当前产品定义」— 最新，定义当前产品
2. `HANDOFF.md` 顶部章节 — 次新
3. `DECISIONS.md` — 决策记录
4. `README.md`
5. 各文件标注为「历史快照 / 历史记录」的段落 — **仅追溯用，不代表现状**

`PROJECT_CARD.md` 与 `HANDOFF.md` 下半部分都是历史快照。不要用旧定位（"灯具场景图工具"）限制当前产品。

## 3. 工作流

- **本项目默认交接规则（用户 2026-10-29 更正）**：Lampstage 网站代码、数据库、worker、API 由维护负责人按发布流程直接发布；专家包和专家宿主部署才交给 WorkBuddy。需要 WorkBuddy 执行时，把完整可复制的指令交给用户，由用户转交。

```
Hermes/用户 写 SPEC  →  执行者读 SPEC 并执行  →  在 SPEC 末尾追加 `## 执行记录`  →  用户/Hermes 验收
```

- SPEC 状态标在文件首行：`[待执行]` / `[执行中]` / `[待验收]` / `[已完成]`。完成后改为 `[待验收]`，**不要自己标 `[已完成]`**。
- 执行记录必须包含：做了什么 / 改了哪些文件 / 验证结果 / 未做与限制 / 需要用户拍板的问题。
- SPEC 未明确授权的动作，不做。

## 4. 授权红线（最高优先级，违反即任务失败）

### 4.1 Hypit —— clean-room 边界

`vendor/hypit/**` 里的 `@hypit/*` 代码受**修改版 Apache-2.0** 约束，含多租户禁令，条款明确"无论是否收费"。

- **禁止**把 `vendor/hypit/node_modules/@hypit/**` 或 `vendor/hypit/packages/**` 的任何代码复制进新实现（含逐行改写、改名重写、摘取片段）。
- **禁止为"复刻 Hypit 功能"而阅读上述源码。** 需要实现同类能力时，只能依据：
  1. 替代方案的官方文档与仓库（如 HeyGen HyperFrames、RunningHub 官方 API）
  2. 我方自己的契约：`apps/web/lib/video/types.ts`
  3. 我方自己的调用代码：`apps/web/lib/video/*.ts`
- **允许**阅读：`apps/web/lib/video/**`（我方代码）、`vendor/hypit/README.md`（我方说明）。
- 若发现必须参考 Hypit 源码才能继续 —— **停下报告，不要为推进而破坏 clean-room 边界。**
- 在 SPEC 执行记录里**显式声明**本次是否触碰了 Hypit 源码（用于复刻目的），应为「否」。

背景与完整分析：`THIRD_PARTY_NOTICES.md` 第 2 节、`docs/knowledge/2026-10-16-video-route-evaluation.md` 第 3 节、`tasks/LAMP-C31.md` 第 0 节。

### 4.2 第三方组件

新增任何第三方依赖前，先查 `THIRD_PARTY_NOTICES.md`。新增依赖后按第 5 节模板追加条目（组件名 / 版本 / 授权 / 用途 / 义务）。**优先选 OSI 认证的宽松授权（MIT / Apache-2.0）**；遇到自定义协议先停下报告，不要自行判断可用。

## 5. 通用红线

- **不 commit、不 push、不部署。** 唯一例外：按 `tasks/wo/` 工单执行时，只能在 `node scripts/wo.mjs start` 开出的草稿分支 `wo/WO-xxx` 上 commit（规则见 `tasks/wo/EXECUTOR.md`），master 由统管合并。 工作区长期存在大量未提交改动，`git status` 基线**必须原样保留**，不得污染。
- **不改 Prisma schema、不跑 migrate**，除非 SPEC 明确授权。
- **不动** `apps/web/prisma/`、`.git/`、`.vercel/`、`apps/web/.env.local`、生产部署设置、生产数据。
- **不读取、不打印、不复制任何密钥值**（含 `RUNNINGHUB_API_KEY_*` 等）。报告里只写「已配置 / 未配置」。
- **不为通过测试而改测试。** 既有断言失效时如实报告。
- **不产生真实费用的外部调用**，除非 SPEC 或用户明确批注授权。未授权时做到 dry-run 为止。
- 不删除、不覆盖他人未提交的工作。

### 5.1 工作区、分支与发布卫生

- `master` 只保留可发布代码；新任务开始前必须先运行 `git status`，并从干净基线开始。
- 每项工作使用明确的功能分支。若仓库的 worktree 管理权限不足，使用可写的干净副本或先修复权限；不得绕过 Git 保护。
- 发现既有未提交改动时，先保存 tracked 文本 diff、binary diff、未跟踪清单和可恢复归档，再按代码、文档/测试、生成物、已废弃分类；不得凭文件名直接判定可删除。
- 生成物和本地环境文件放在合适的 `.gitignore` 路径或仓库外目录；环境文件可以记录路径和配置状态，绝不读取、复制或提交密钥值。
- 代码和测试通过后才能提交、合并或删除临时分支；提交前必须确认提交范围只包含本任务改动。
- 禁止直接执行 `git reset --hard`、`git clean -fd` 或删除未知改动。不可逆清理必须先列出清单并停在可审查状态。
- 生产只从可追溯 commit 或构建产物部署，并记录当前版本、构建标识和可回滚版本。

## 6. 验证要求

改完代码至少跑：

```bash
cd apps/web
npm run typecheck                        # tsc --noEmit，必须 0 错误
npx tsx --test scripts/tests/<相关>.test.ts   # 相关单测
npm run video:test                       # 动了视频链路时
```

- 验证结果要贴**实际输出**，不要写"应该通过"。
- 没跑过的验证不得声称通过。区分「代码/离线验证通过」与「真实付费链路验收通过」——这是两个层次，不能互相替代。
- 既有测试数量若变化，说明原因。

## 7. 代码约定

- TypeScript 严格模式；标识符英文，**注释与文档用中文**。
- 改动保持最小增量，不做无关重构、不顺手改格式。
- 失败要**降级而非抛出**，并 `console.warn` 留痕（参考 `apps/web/lib/generation.ts` 的 `safeBrandBlock`）。
- 不把文件 IO 放进数据库事务里。

## 8. 品牌体系约束（图片链路）

`apps/web/lib/brand-kit.ts` 提供品牌档案注入。**关键约束**：

- 品牌档案里**不得出现 lamp 类词**（灯具/灯/light/lamp 等）。`prompt-planner.ts` 的自检要求 lamp 词在最终句中**恰好出现一次**；品牌段落混入 lamp 词会导致**整个镜头被拒**。`buildBrandPromptBlock` 会抛 `brand_kit_lamp_word_leak`。
- 品牌只治理**场景（SETTING）**，永不治理产品。
- 品牌未启用时必须与启用前**逐字节一致**（零行为变更）。

## 9. 不要做的事

- 不要凭 `PROJECT_CARD.md` 下半部分的历史快照判断当前产品定位。
- 不要把「已部署 / 接口返回 200」当作「功能已验收」。
- 不要用估算数字当实际账单。`ToolCallLog` 目前缺费用字段，所有成本数字都是估算。
- 不要把计划中的能力当作已上线能力。
- 不要为了推进任务而绕过本文件任何一条红线。做不到就停下报告。
