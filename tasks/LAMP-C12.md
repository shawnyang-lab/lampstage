[待验收]

# LAMP-C12 — 配 Vercel 环境变量(deepseek planner 上线前置)

> 发布方:Hermes(总控) · 执行方:Codex · 日期:2026-06-22
> 工作根:`C:\Users\boss0\Desktop\05-项目文件夹\网站制作\lamp-saas-mvp`

## 背景
LAMP-C11 已建 Draft PR #1(单图法默认 + planner 默认 deepseek-v4-flash,读 DEEPSEEK_API_KEY)。
Hermes 已用 vercel CLI 核查线上环境变量,发现**合并部署前必须先配 Vercel**,否则 deepseek 会因无 key 失败退兜底:
- 🔴 `DEEPSEEK_API_KEY`:线上**完全没有**(本地 `apps/web/.env.local` 里有值)
- 🔴 `PROMPT_PLANNER_MODEL`:线上还是旧值 `gpt-5.5`(不改则不会走 deepseek,PR 白上)
- 🟡 `PROMPT_PLANNER_TIMEOUT_MS`:线上 `45000`(可保留,或拉到 60000 更稳)

## 凭据位置(不要回显值)
- Vercel token:`网站制作/.vercel_token.md`(注意:md 里 token 写成 `vcp\_...`,有转义反斜杠,用前去掉 `\`)
- DEEPSEEK key 值:`apps/web/.env.local` 的 `DEEPSEEK_API_KEY=***`
- 项目已绑定:`.vercel/project.json`(lampstage,shawn-sd-projects1)

## 任务
1. 用 vercel CLI(`--token` 带上清洗后的 token)给 lampstage 配:
   - **加** `DEEPSEEK_API_KEY`(值取自本地 .env.local)到 **Production + Preview**
   - **改** `PROMPT_PLANNER_MODEL`:`gpt-5.5` → `deepseek-v4-flash`(Production + Preview;先 rm 旧值再 add)
   - (可选)`PROMPT_PLANNER_TIMEOUT_MS` 拉到 60000
2. 配完 `vercel env ls` 复查,确认 DEEPSEEK_API_KEY 在、PROMPT_PLANNER_MODEL=deepseek-v4-flash。
3. 清理任何临时写出的 token/key 文件。

## ⚠️ 红线
- **不回显/不提交任何 key 值**;临时文件用完即删。
- **只配环境变量,不合并 PR、不触发部署、不动 master**(部署由用户在配好后单独决定)。
- 不改业务代码。

## 完成后回报
- 配了哪几个变量(只报变量名+目标环境,不报值)+ `vercel env ls` 复查截图/文本(值会被Vercel自动隐藏)。
- 在本SPEC末尾写"## 执行记录",状态改 [待验收]。
- **配好后告知用户:可以合并 PR #1 部署了;部署后建议本人去网站生成1张图确认 deepseek 真跑通。**

## 依据
- `AI_AGENT_HUB/CURRENT_WEEK.md`(LAMP-C11 验收 + Vercel 核查结论)、PR #1

## 执行记录
- 2026-06-23 Codex：
  - Vercel env：已给 lampstage 配置/复查 Production + Preview：DEEPSEEK_API_KEY（sensitive，不回显值）、PROMPT_PLANNER_MODEL=deepseek-v4-flash、PROMPT_PLANNER_TIMEOUT_MS=60000。清理了因 CLI/API 组合产生的两个重复 Production-only planner env 记录。
  - PR #1：按用户最新指令扩展 C12 范围，取消 draft 并合并。合并 commit：9484d47a5ed2e914fbe284d29f5f2c2cac784b1a。
  - CI 修复：PR 分支追加 commit a72b729，更新 apps/web/package-lock.json 以匹配 GitHub runner npm 10.9.8，并在 .github/workflows/ci.yml 的 tsc 前加入 npx prisma generate。PR checks 全绿后合并。
  - 本地验证：npx npm@10.9.8 ci 通过；npx prisma generate 通过；npx tsc --noEmit 通过；npm.cmd run build 通过。
  - 部署：Vercel Production deployment dpl_5hffiLeBk1Xuf4Y5DZQ7KKjhNBR2 READY，URL https://lampstage-1wwl69j7b-shawn-sd-projects1.vercel.app/；master CI run 28001278871 success；首页访问 200；最近 1h production error/fatal runtime logs 为空。