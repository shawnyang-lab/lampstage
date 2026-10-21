[待验收]

# LAMP-C8 — 单图法 vs 双图法 线下 A/B(4灯型实拍对比,不部署)

> 发布方:Hermes(总控) · 执行方:Codex · 日期:2026-06-21
> 工作根:`C:\Users\boss0\Desktop\05-项目文件夹\网站制作\lamp-saas-mvp`

## 背景与目的
用户质疑"是否必须双图法"(增成本+复杂度,且R6发现它把planner提示词丢弃)。要求**线下A/B对比再决定架构,再上线**。
R7 已查清:单图法路径完整可用,加一个环境开关即可强制走单图;两方案是"两整套组合"对比。
本任务=拿用户备好的4种灯型,跑 A/B,**产出并排对比图给用户拍板**。不改架构、不部署。

## 对比设计(两组)
- **B组 = 双图法(现状本地代码)**:`generation.ts` 当前已含融合段(块④Relight + STRICT_QUALITY coherent,LAMP-C5/C7改动已在本地未提交)。直接跑,不改代码。走 [预制房间图 + 灯具图] 合成。
- **C组 = 单图法**:加环境开关 `FORCE_SINGLE_IMAGE`(R7方案A,enriched分支在resolveRoomRef前 `if(process.env.FORCE_SINGLE_IMAGE==="true")return c;`),让候选跳过房间图、用 planner 原文 prompt 从零生成场景。
- **对照公平**:同一张灯具图、同一空间/scene_type,B和C各出。

## 样本(用户已备,在 `test 灯具/`)
4 种不同安装方式,每种都要测(覆盖通用性):
1. `prod_crystal_chandelier.png` — 水晶吊灯(悬挂/投影天花)
2. `prod_floor_modern.png` — 落地灯(立地面/家具接触)
3. `prod_table_classic.png` — 台灯(台面/接触阴影)
4. `prod_wall_modern.png` — 壁灯(贴墙/墙面投影)

## 任务
1. 加 `FORCE_SINGLE_IMAGE` 环境开关(R7方案A,改动最小,**仅 enriched 一处**;不动 planner、不动 buildRoomFirstPrompt 文本、不动 provider)。
2. 对 4 种灯型:
   - B组(双图法):FORCE_SINGLE_IMAGE 关,每灯型出 2 张。
   - C组(单图法):FORCE_SINGLE_IMAGE 开,每灯型出 2 张。
   - 共 4灯型 × 2方案 × 2张 = 16 张。
3. **并排整理**:每种灯型一行,左=单图法、右=双图法,便于用户一眼对比。给图路径或汇总页。
4. 本地/preview 跑,**不部署/不push/不merge**。

## 对比维度(整理时逐灯型标注)
- 灯保真(形状/材质/头数对不对)
- 光影融合(有无接触阴影、色温随环境、是否还像PS)
- 比例/不乱入(灯会不会太大、房间会不会失控漂移)
- 整体可用度

## ⛔ 红线
- `test 灯具/` 是测试素材,**不要 commit 进 git**(确认 .gitignore 或不 add)。
- FORCE_SINGLE_IMAGE 开关代码本地保留即可,不 commit 不部署。
- 不动 planner、不动 buildRoomFirstPrompt 文本、不动评分;生图省额度(每组每灯型2张够判断)。
- 不碰密钥/.vercel/prisma。环境坑:文件读取偶发 null 截断,遇"损坏"先复核。

## 完成后回报
- 16张图的路径/汇总 + 每灯型"单图vs双图"逐维度对比结论 + Codex 自己的倾向判断(哪个方案对4灯型整体更稳)。
- 在本 SPEC 末尾写"## 执行记录",状态改 [待验收]。
- **用户看并排图 → 拍板选架构(单图法/双图法/分场景混用)→ 再定后续实施与部署。**

## 依据
- `AI_AGENT_HUB/intake/LAMP-R7_提示词结构查清.md`(单图法A/B改动点=FORCE_SINGLE_IMAGE方案A)、`LAMP-R6/R5`
- 代码:`generation.ts:628-642`(enriched,加开关处)、`:234-261`(buildRoomFirstPrompt,B组用)、`prompt-planner.ts`(C组用其原文)
## 执行记录

- 状态: [待验收]。
- 代码改动: 仅在 `apps/web/lib/generation.ts` 的 `enriched = candidates.map((c) => {` 内、`resolveRoomRef(c.room)` 前新增 `if (process.env.FORCE_SINGLE_IMAGE === "true") return c;`。未改 planner、provider、buildRoomFirstPrompt 文本、评分、prisma、.vercel、密钥。
- TDD/结构验证:
  - RED: `node .codex-tmp\lamp_c8_assert.mjs` 先失败于 `missing FORCE_SINGLE_IMAGE switch`。
  - GREEN: 加开关后同命令通过 `C8 switch assertion passed`。
- 构建验证: `npm.cmd run build` 退出码 0；Next build 完成，只有 webpack cache snapshot warning 和 npm major-version notice。
- A/B 执行:
  - 脚本: `.codex-tmp/lamp_c8_ab.ts`。
  - 输入: `test/prod_crystal_chandelier.png`, `test/prod_floor_modern.png`, `test/prod_table_classic.png`, `test/prod_wall_modern.png`。
  - 输出目录: `.codex-tmp/lamp-c8-ab/`。
  - 汇总页: `.codex-tmp/lamp-c8-ab/comparison.html`。
  - 总览图: `.codex-tmp/lamp-c8-ab/comparison-sheet.jpg`。
  - 机器汇总: `.codex-tmp/lamp-c8-ab/summary.json`。
  - 输出数量: 4 灯型 x 2 方案 x 2 张 = 16 张；每个 single/dual job 均 completed 且各 2 张。
  - 运行说明: 4 次 prompt planner 均在 12s 超时，按现有逻辑进入 fallback prompt；因此本轮 C 组是「单图法 + fallback prompt」，不是 planner 成功版本。
- 开关证据:
  - dual prompt: 每张均有 `room_reference=/scene-refs-v2/...`。
  - single prompt: 每张 `room_reference=` 为空，provider 日志无 `+ roomRef=...`。
- 逐灯型观察:
  - 水晶吊灯: dual 的灯体细节和空间稳定性更好，single 更容易缩小/偏位；dual 胜。
  - 现代落地灯: dual 的产品形状、落地接触和家具关系更稳；single 可用但尺度/位置波动更大；dual 小胜。
  - 经典台灯: single 的台面/床头关系、光影和整体可用度更自然；dual 房间稳定但产品形状更泛化；single 胜。
  - 现代壁灯: single 的壁面安装、局部光晕和构图更自然；dual 稳但壁灯存在感与形状还原弱一些；single 胜。
- Codex 倾向: 不建议直接全量押单图或双图；本轮更支持「分场景混用」：吊灯/落地灯优先双图法保房间和尺度，台灯/壁灯优先单图法保自然接触和安装语义。若后续要验证 planner 成功路径，可把 planner timeout 单独拉长后再补一轮低样本复测。
