[待验收]

# LAMP-C11 — lampstage 收口(甄别改动 + 设单图法/deepseek默认 + 建PR)

> 发布方:Hermes(总控) · 执行方:Codex · 日期:2026-06-21
> 工作根:`C:\Users\boss0\Desktop\05-项目文件夹\网站制作\lamp-saas-mvp`

## 背景与目标
lampstage 生图线经多轮诊断+A/B,用户已拍板:**①单图法做主路径 ②planner正式换 deepseek-v4-flash**。DeepSeek key 用户已配到 lampstage 的 `apps/web/.env.local`(变量名 DEEPSEEK_API_KEY 已确认在)。
本任务**收口**:把单图法/deepseek 设为正式默认 + 梳理本地改动 + 建 PR 待用户审核部署。

## ⚠️ 先解决一个疑点(第一步,务必先做)
git status 显示 **40+个 `scripts/*.py` 是 M(已修改)**,但本轮工作只动过 `generation.ts`/`prompt-planner.ts`,这些 py 与本轮无关。
**第一步:甄别这批 scripts 改动是什么**——
1. 随机抽查 3-5 个 scripts/*.py 的 `git diff`:是真实代码改动,还是仅**换行符(CRLF/LF)/空白**差异(lampstage 之前有过 CRLF 假改动前科)?
2. 给结论:这批 scripts 改动是(a)CRLF/空白假改动 (b)之前某任务的真实遗留改动 (c)混合。
3. **据结论决定**:若是(a)纯CRLF → 不要纳入本次 PR(可 `git checkout` 还原或 .gitattributes 处理,但先回报不擅自动);若是(b)真改动 → 单独列出让用户知道,不和本次生图收口混在一个 commit。
4. **本任务的 PR 只应包含生图相关改动**(generation.ts/prompt-planner.ts + 必要配置),不裹挟无关的 scripts 批量改动。

## 任务(第一步甄别后)
### A. 设单图法为默认主路径
- 当前单图法靠 `FORCE_SINGLE_IMAGE` 环境开关(C8加的,enriched分支)。把它从"测试开关"变为**正式默认走单图**:让 enriched 默认不挂房间参考图(单图法),双图法保留为可选(如 `USE_ROOM_REFERENCE=true` 时才走双图,给"需固定品牌场景"留后路)。
- 不要硬删双图法代码(buildRoomFirstPrompt 等保留),只是默认不走它。
### B. 设 deepseek 为默认 planner
- planner 默认模型从 gpt-5.5 改为 deepseek-v4-flash(C10已做 provider-aware,现在把默认值改过来),保留可回退(设 PROMPT_PLANNER_MODEL=gpt-5.5 能切回)。
- 确认从 lampstage 自己的 .env.local 读 DEEPSEEK_API_KEY。
### C. 本地验证(不部署)
- `npm run build` 通过。
- 用 2-3 种灯型(test 灯具/)本地各生成1张,确认:默认就走单图法 + planner 用 deepseek + 出图正常(灯保真、不报错退兜底)。
- 确认 planner 实际命中 deepseek(看耗时~12s 或日志 model=deepseek)。
### D. 建 PR(不直接合并/部署)
- 把**生图相关改动**(generation.ts/prompt-planner.ts + 配置)整理成一个干净分支 + PR。
- **不 merge、不部署 production**(用户审 PR 后自己决定上线)。
- test 灯具/、.codex-tmp/、AI_AGENT_HUB/ 等不进 PR(确认 .gitignore 或不 add)。

## ⚠️ 红线
- 不 merge、不部署 production、不 push 到 master(只推 PR 分支)。
- 不裹挟无关 scripts 改动进生图 PR(见第一步)。
- 不回显/不提交 .env.local 及 key。不碰评分/支付。
- 环境坑:文件读偶发 null 截断,遇"损坏"先复核。

## 完成后回报
- 第一步:scripts 批量改动甄别结论(CRLF假象还是真改动,怎么处理的)。
- A/B/C:单图法默认怎么设的、deepseek默认怎么设的、本地验证图+是否确认走单图+deepseek。
- D:PR 链接/分支名。
- 在本SPEC末尾写"## 执行记录",状态改 [待验收]。
- **用户审 PR → 决定部署上线。**

## 依据
- `AI_AGENT_HUB/intake/LAMP-R7_提示词结构查清.md`(FORCE_SINGLE_IMAGE/enriched)、`tasks/LAMP-C9.md`(单图法主路径结论)、`tasks/LAMP-C10.md`(deepseek provider-aware)
- 代码:`lib/generation.ts:628-642`(enriched开关)、`lib/prompt-planner.ts`(默认模型)

## 执行记录
- 2026-06-22 Codex：
  - scripts 甄别：抽样检查 scripts/add_domain.py、scripts/check_dns.py、scripts/get_latest_asset.py、scripts/update_yunwu_key.py、scripts/verify_secrets.py；不是纯 CRLF/空白，包含旧路径 hermes -> 网站制作 的真实改动。归类为 (b) 历史遗留真实改动，本次不 stage、不进 PR。
  - A 单图默认：apps/web/lib/generation.ts 默认不挂 room reference；仅当 USE_ROOM_REFERENCE=true 时启用保留的 room-first 双图路径。
  - B DeepSeek 默认：apps/web/lib/prompt-planner.ts 默认模型为 deepseek-v4-flash，读取 DEEPSEEK_API_KEY；PROMPT_PLANNER_PROVIDER=yunwu 或 PROMPT_PLANNER_MODEL=gpt-5.5 可回退 Yunwu。
  - C 验证：node .codex-tmp\lamp_c11_defaults_assert.mjs 通过；npm.cmd run build 通过；npx.cmd tsx ..\..\.codex-tmp\lamp_c11_default_generate.ts 通过。crystal_chandelier/table_classic 各生成 1 张，planner 日志均为 deepseek-v4-flash，final prompt 均为 prompt_planner=used 且 room_reference= 空。输出目录：.codex-tmp/lamp-c11-default-generate/。
  - D PR：分支 codex/lampstage-single-deepseek-defaults，commit f390be6，draft PR https://github.com/boss007jie-ui/lampstage/pull/1。未 merge，未部署，未 push master。