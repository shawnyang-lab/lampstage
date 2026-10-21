[待验收]

# LAMP-C9 — 修 planner 超时 + 公平重测单图/双图 A/B

> 发布方:Hermes(总控) · 执行方:Codex · 日期:2026-06-21
> 工作根:`C:\Users\boss0\Desktop\05-项目文件夹\网站制作\lamp-saas-mvp`

## 背景
LAMP-C8 的 A/B **不可采信**:4次 prompt planner 全 12s 超时 → 单图组用的是 fallback 兜底粗提示词,不是 planner 成功版。这是不公平对比(双图用完整 buildRoomFirstPrompt,单图用降级 prompt)。
本任务**先修 planner 超时让单 planner 稳定出提示词,再公平重测**。暂不做"双 planner"(等本轮公平结果出来,用户再决定要不要加这个复杂度)。

## ⚠️ 红线
- 本地改 + 本地验证,**不部署/不merge/不push master**。不碰密钥/.vercel/prisma。
- 保留 LAMP-C5/C7 的本地改动(buildRoomFirstPrompt 融合段等),不回退。
- `test 灯具/` 测试素材不 commit 进 git。
- 环境坑:文件读取偶发 null 截断,遇"损坏"先复核。

## 第一步:查清并修复 planner 超时(先诊断再改)
1. **查根因**:定位 planner 调用的超时设置(C8 记录是 12s)在哪(prompt-planner.ts 或调用处 generation.ts)。判断超时是因为:(a) 阈值设太短 (b) gpt-5.5 调用本身慢/不稳 (c) 提示词太长任务太重。**先回报根因判断**(可在执行记录写),再改。
2. **修**:
   - 若是(a)阈值太短 → 把 timeout 拉长到能让 planner 稳定完成(如 60s),只动这个配置。
   - 若是(b)/(c) → 记录现象,本任务先用"拉长超时"让它能跑完;若拉长仍超时,说明模型/任务本身有问题,**停下回报**,不强行重测。
3. **验证 planner 真成功**:跑 1 次确认 planner 返回了真正的 PromptPlan(4 个 shot 的 JSON),不是 fallback。**确认单图组这次能用 planner 真提示词**,再进第二步。

## 第二步:公平重测 A/B(planner 成功版)
- 沿用 C8 的开关与脚本(FORCE_SINGLE_IMAGE),4 灯型(`test 灯具/`:水晶吊灯/落地灯/台灯/壁灯)。
- **B组双图法** vs **C组单图法**,但这次 **C组必须确认用的是 planner 成功提示词**(非 fallback)。每灯型每组 2 张,共 16 张。
- 在每张的 prompt 记录里**标明该图用的是 planner 真提示词还是 fallback**,确保对比公平、可追溯。
- 并排整理(每灯型一行,左单图右双图)+ 总览图 + summary.json。

## 对比维度(逐灯型标注)
灯保真(形状/结构/头数)、光影融合(接触阴影/色温/是否像PS)、比例不乱入(会不会太大/房间漂移)、整体可用度。

## 完成后回报
- 第一步:planner 超时根因 + 怎么修的 + planner 现在是否稳定成功。
- 第二步:16图路径/总览图 + 每灯型"单图(planner真提示词) vs 双图"逐维度对比 + Codex 倾向。
- 在本 SPEC 末尾写"## 执行记录",状态改 [待验收]。
- **用户看公平对比图 → 拍板架构(单图/双图/混用)→ 再定是否需要"双planner"及部署。**

## 依据
- `tasks/LAMP-C8.md` 执行记录(超时瑕疵)、`AI_AGENT_HUB/intake/LAMP-R7_提示词结构查清.md`(单图法路径/开关)、`LAMP-R6`
- 代码:`lib/prompt-planner.ts`(planner+超时)、`lib/generation.ts:568`(planner开关)/:628-642(enriched/FORCE_SINGLE_IMAGE)/:234-261(buildRoomFirstPrompt)
## 执行记录

- 状态: [待验收]。
- 根因判断: 属于 (a) timeout 阈值太短。`apps/web/lib/prompt-planner.ts` 默认 `PROMPT_PLANNER_TIMEOUT_MS || 12000`，同一水晶吊灯 planner 探针在默认配置下 12008ms 被本地 `AbortController` 主动 abort；临时设 `PROMPT_PLANNER_TIMEOUT_MS=60000` 后，37835ms 返回完整 4-shot PromptPlan。修复后不设环境变量，默认配置 40878ms 返回完整 4-shot PromptPlan。
- 代码改动:
  - `apps/web/lib/prompt-planner.ts`: 默认 planner timeout 从 `12000` 改为 `60000`，保留 `PROMPT_PLANNER_TIMEOUT_MS` 环境变量覆盖能力。
  - 保留 C8 的 `FORCE_SINGLE_IMAGE` enriched 开关；未回退 LAMP-C5/C7 本地 prompt 改动。
  - 未改 planner prompt 文本、provider、generation 编排、buildRoomFirstPrompt 文本、评分、prisma、.vercel、密钥。
- 验证:
  - RED: `node .codex-tmp\lamp_c9_timeout_assert.mjs` 先失败于 `planner default timeout must be 60000ms`。
  - GREEN: 改 timeout 后同命令通过 `C9 planner timeout assertion passed`。
  - `node .codex-tmp\lamp_c8_assert.mjs` 通过，确认 `FORCE_SINGLE_IMAGE` 开关仍在 `resolveRoomRef` 前。
  - `npm.cmd run build` 退出码 0；Next build 完成，只有 webpack cache snapshot warning、Prisma config deprecation warning 和 npm major-version notice。
- 公平 A/B 重测:
  - 脚本: `.codex-tmp/lamp_c9_ab.ts`，planner 失败会直接停，不会 fallback 后继续跑。
  - 输入: `test/prod_crystal_chandelier.png`, `test/prod_floor_modern.png`, `test/prod_table_classic.png`, `test/prod_wall_modern.png`。
  - 输出目录: `.codex-tmp/lamp-c9-ab/`。
  - 汇总页: `.codex-tmp/lamp-c9-ab/comparison.html`。
  - 总览图: `.codex-tmp/lamp-c9-ab/comparison-sheet.jpg`。
  - 机器汇总: `.codex-tmp/lamp-c9-ab/summary.json`。
  - 输出数量: 4 灯型 x 2 方案 x 2 张 = 16 张；每个 single/dual job 均 completed 且各 2 张。
- Planner 成功证据:
  - 4 灯型全部 `planned=true`，均为 4-shot PromptPlan。
  - 水晶吊灯 scenes: `dining_room,living_room,entryway,dining_room`。
  - 现代落地灯 scenes: `living_room,reading_nook,study,living_room`。
  - 经典台灯 scenes: `bedside,living_side_table,study,bedside`。
  - 现代壁灯 scenes: `bedroom,entryway,hallway,bedroom`。
  - 每个 prompt 文件均标明 `prompt_planner=used`；single prompt 的 `room_reference=` 为空，dual prompt 有 `/scene-refs-v2/...`。
- 逐灯型观察:
  - 水晶吊灯: single(planner 真提示词) 这轮明显改善，吊灯结构、空间语义和比例更自然；dual 房间更锁定，但灯体仍偏像放入固定房间后的素材融合。整体 single 小胜。
  - 现代落地灯: single 的产品形态和阅读角/客厅语义更贴合；dual 的房间稳定、光影和尺度也不错，但有重复/变形灯头风险。整体接近，single 略胜或可按场景混用。
  - 经典台灯: single 对台面/床头接触关系、灯罩形态和环境光更稳；dual 中一张出现类型漂移为吊灯/吊顶感。single 明显胜。
  - 现代壁灯: single 的壁面安装语义、局部光晕和构图更自然；dual 也可用但灯具存在感和形态还原略弱。single 胜。
- Codex 倾向: planner 成功后，单图法可作为优先主路径；双图法保留为「需要固定房间/品牌统一场景」时的选项。暂不建议马上做“双 planner”复杂化，先让用户基于 C9 总览图拍板：默认单图、特定房间锁定时双图，或继续补一轮更大样本。
