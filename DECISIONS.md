# DECISIONS

## 2026-10-08：本地运行采用隔离 PostgreSQL 与真实认证

Windows 本地 readiness 使用 PostgreSQL 18.4 独立数据目录 `%LOCALAPPDATA%/LampstageLocal/<workspace-hash>`；运行时覆盖 DB/direct URL，清空 R2 配置，并保留 `.env.local` 中既有图像服务配置。通过真实本地用户登录，禁止用假认证替代。随机种子密码只保存在被忽略的 `.local-runtime/本地登录与配置.txt`，不复制或打印秘密。

可以独立保存真实视频与商品草稿；本地 DB/schema/web/worker/图像配置检查通过不表示外部付费能力就绪。H3 account 01 与价格配置未就绪，须绑定 01、确认报价及测试输入／预算后再做付费验收。原云端 DB 问题未解决，本地检查没有调用外部付费服务。证据见 `docs/design-qa/2026-10-08-local/` 和 `本地使用说明.md`。

Last updated: 2026-10-07
Current plan: `docs/superpowers/plans/2026-10-06-lampstage-project-roadmap.md`
The June entries below are historical decisions, not current-state verification.

## 2026-10-07：实施商品视频内测与工具绑定

用户授权实施，视频指定 RunningHub Minimax H3 **01** 账号；首尾参考图和场景图片复用现有 Nano Banana，不迁移 Hypit 原图像生成工具。网站纳入通用 Ref2VA 适配器，拒绝 FaceSwap／02 配置。先做受邀账号内测，不接客户视频收费，也不承诺商品保真成功率。

采用私有素材、两阶段确认、独立持久化队列和 Worker。未知提交禁止重复 Build；安全恢复必须有上游回执。上传完成封存新对象，预算绑定片段索引，已完成片段复用。已新增本地 schema／迁移与 client，未向真实 DB 执行迁移。实现及配置边界见 docs/implementation/2026-10-07-video-beta.md。以下“仅评估／未来视频”的内容是先前决策，不是最新实现状态。

## 2026-10-07：Hypit 商品视频接入方向

用户提出将 hypit 本地项目接入网站，并明确选择先评估“参考视频＋商品图 → 同款商品视频”。第一版围绕商品参考改编，保留现有灯具／家居客户优先范围；已有身份替换成片不能当作通用商品替换能力。

推荐分离现有网站与持久化 Hypit Worker，保留分段生成、回执、人工采用、合成和结果记录；先商品校准，再内部试用，最终按实际可用率与完整成本开放。阶段及证据见 docs/research/2026-10-07-hypit-video-integration-assessment.md。本轮为评估，未新增可用视频功能或付费任务，不更改现有图片价格和未验收的业务边界。

## 2026-10-07：跨境商品场景图与场景展示首页

用户明确当前核心：跨境电商客户上传自己的产品，网站为其生成合适场景图；未来可能扩展场景宣传视频。首页要以灯光、空间氛围和场景直观性为主，示例商品不代表未知客户将上传的商品。灯具／家居优先范围保留。

撤回初版“原图与结果对照统领首页”的推荐。对照仍用于案例详情和生成结果的商品核对。首页清楚说明 AI 工具身份和上传入口，多场景／多灯具示例用于展示视觉方向。视频不进入当前功能、套餐或播放演示。

原国内上新、固定套图和人工交付是此前假设，不再作为当前产品定义。研究和设计规格已更新，用户已选择新版 2：浅色、多场景展示。全站本地实现遵循这一参考，现行价格保持，未发布。

全站本地实现与匿名 UI 验收已完成，最终记录为 `design-qa.md`。三张首页照片是本轮新生成的场景展示素材，参考选定设计及原有照片；案例中保留两张历史素材并披露来源限制。页面和生成质量的验收分开记录，下一步仍是数据库连接及生成／结算稳定性和真实 SKU 内测。

## 2026-10-06: Prioritize Stable Generation and Seller Pilot

The user confirmed “稳定出图与用户内测” as the next priority. Reconcile versions, diagnose requests, fix generation/credit/planning risks, compare image methods fairly, and then conduct a 3–5 seller pilot. The roadmap uses roughly ten working days from the actual start, with evidence-based gates.

C26/C27 labels do not establish deployment or visual acceptance. Current local follow-up work remains outside GitHub master; local and remote master both point to C17 (`bf1c3a0`). Production SHA is unverified.

The older single-image decision and later local dual-image implementation need a new comparison. Preserve historical reports, verify test products, and select the method by product fidelity, usable results, latency and measured cost.

This turn completed assessment and documentation. Engineering fixes, paid generation, seller invitations, push, deployment, database changes and directory migration were not performed.

## 2026-06-18: Treat `lamp-saas-mvp/` as the Real Project Root

The outer folder is named `hermes`, but LAMP-R1 identifies `lamp-saas-mvp/` as the real lampstage website repository. Management files belong in `lamp-saas-mvp/`, not in the outer workspace.

## 2026-06-18: Keep Production Binding Intact

> **已过时（2026-10-21 标注）**：生产已迁至腾讯云香港（`infra/tencent/`），Vercel 项目于 2026-10-16 暂停退役。见 `AGENTS.md` 第 0 节。以下为当时原文。

The production website is already online at `lampstage.com` and is tied to the Vercel project `lampstage`. The local repository, GitHub `master`, and production deployment were reported as aligned in LAMP-R1. Avoid actions that could change deployment behavior unless explicitly requested.

## 2026-06-18: Preserve Current Application Stack

The project remains a Next.js 14 App Router application with React, TypeScript, Tailwind CSS, Prisma, PostgreSQL on Supabase, Cloudflare R2, Resend, yunwu.ai image generation, and 虎皮椒支付. No stack migration is planned.

## 2026-06-19: Git Remote Uses Clean HTTPS

The embedded GitHub PAT risk called out by LAMP-R1 has been remediated. The remote now uses clean HTTPS, with credentials handled by Git Credential Manager and Git network access routed through the local proxy.

## 2026-06-19: Defer Secret File Movement

Root-level secret notes should not be moved yet. A dependency scan found references to their current filenames in many scripts and one production library path, so moving them directly could break local tooling or runtime assumptions. Handle this later with a planned path update.

## Pending: Outer Workspace Cleanup

`youtube-dl-master/`, `lamptest-out/`, root Hermes files, and scattered media are not part of the lampstage app. Their final location is pending user decision.

