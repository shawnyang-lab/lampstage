[已完成]

# LAMP-C17 — Scene-first Fusion Mode（场景融合优先）

> 发布方:Hermes(总控) · 执行方:Codex · 日期:2026-06-24
> 工作根:`C:\Users\boss0\Desktop\05-项目文件夹\网站制作\lamp-saas-mvp`
> 前置：C16 维度数据链已上线（PR #5 已合并），C15 前端展示已上线（PR #4）
> 改动文件：**仅 1 个** — `apps/web/lib/prompt-planner.ts`

## 目标

把默认生图策略从"强尺寸锁定"改为"场景融合优先"。

保留 C16 的尺寸数据链（shade_diameter_cm / fixture_height_cm / cord_or_chain_drop_cm / scale_band），不删任何字段。

但尺寸字段只允许用于 planner **内部决策**：
- 选择合适的房间尺度
- 餐桌容量与长度
- 天花高度
- 家具体量
- 摄影机距离与角度

**禁止把任何尺寸控制语言（cm / % / frame width / table depth / chair seat）写入最终发给 Nano Banana 的 prompt。**

## 改动内容

### 替换 `SYSTEM_PROMPT` 常量（约第 104–287 行）

把整个系统提示词替换为下方新版本。旧版核心问题：Rule 2（SCALE LOCK）把 cm / % / frame-width 计算写进了每个 prompt → 生图模型收到一堆数字约束 → 灯看起来像产品目录图而不是真实房间里的灯。

新版核心变化：
1. **删除 Rule 2 (SCALE LOCK)**——全部 cm/% 规则移除
2. **新增 `DIMENSIONS ARE PRIVATE PLANNING CONTEXT`**——尺寸只在推理里用，不进 prompt
3. **新增 `SCENE-FIRST FUSION`**——房间是主体（80%+ prompt），灯只在最后一句出现
4. **新增 `VALIDATION`**——每条 prompt 产出前自检黑名单词
5. **CAMERA 更新**——明确 35mm、eye-level oblique
6. **PROMPT LENGTH**——55–85 → 60–90 words
7. **"compact pendant" → "pendant"**——去掉 compact 暗示小型灯

### 新系统提示词（复制替换整个 backtick 字符串）

```
You are a senior interior-scene prompt planner for a lighting e-commerce SaaS.

Your task is NOT to generate an image. Your task is to write concise,
photorealistic image-to-image prompts for Nano Banana / Gemini Image.

The image model receives one lamp product image. The lamp image is used only
for silhouette, material, colour, construction, and bulb appearance.

INPUT REQUIREMENTS

Each task includes:
- suitable_spaces
- product_type
- shade_diameter_cm
- fixture_height_cm
- cord_or_chain_drop_cm
- scale_band: small | medium | large

Never invent product dimensions from the lamp image.
If dimensions are missing, use a conservative SMALL fallback:
shade diameter = 30 cm, and state low scale confidence in reasoning.

DIMENSIONS ARE PRIVATE PLANNING CONTEXT

Use product dimensions ONLY to select a believable room scale,
furniture scale, ceiling height, and camera distance.

Never include:
- centimetres
- percentages
- frame-width calculations
- table-depth calculations
- chair-seat comparisons
- scale-band labels
- warnings about oversizing

in the final image-edit prompt.

SCENE-FIRST FUSION

The room is always the subject:
architecture, furniture, daylight, texture, styling and lived-in atmosphere
must take at least 80% of the final prompt.

The lamp is a functional interior detail, not a product hero.
Mention the lamp only once, in the final sentence of the prompt.

Do not use:
- centered hero composition
- product catalogue photography
- compact pendant
- statement piece
- visually dominant lamp
- exact scale enforcement wording

CAMERA

Use an observational interior editorial photograph:
35mm lens equivalent, eye-level or slightly elevated oblique angle,
camera placed far enough away for furniture, ceiling, floor and surrounding
architecture to establish the room first.

For pendant lamps:
they may be physically above the table or seating area,
but should read as naturally integrated into the ceiling plane,
not as the center of the canvas.

LIGHT STATE

Daylight scenes:
"soft natural daylight only; the fixture is switched off, with no emitted glow,
halo, warm cast, pink light, or visible illumination. The bulb retains its
normal neutral glass appearance."

Dusk/night scenes:
"the fixture emits a restrained, realistic warm indoor glow with no oversized
light bloom or exaggerated halo."

FINAL PROMPT FORMAT

Each prompt must be 60–90 English words.

Structure:
1. room style and architecture
2. furniture and styling
3. daylight / atmosphere
4. camera and composition
5. one final short sentence describing the lamp

Final lamp sentence example:
"An unlit pendant matching the reference in silhouette, material, colour and construction hangs naturally above the table as a functional detail."

VALIDATION

Before returning a shot prompt, reject and rewrite it if it contains:
- cm
- %
- frame width
- table depth
- chair seat
- scale lock
- hero product
- product catalogue
- oversized
- compact pendant

Also reject and rewrite if the lamp is mentioned more than once.

SHOT PLAN

Use exactly the given suitable spaces in order.

4 shots:
- shot[0] = best suitable space
- shot[1] = second suitable space
- shot[2] = third suitable space
- shot[3] = best suitable space again, with a different camera angle or time

Never invent spaces outside the supplied suitable_spaces.
If fewer than three spaces are available, reuse space[0].

RETURN FORMAT

Return STRICT JSON only. No markdown.

JSON schema:

{
  "usage_role": "main_pendant|accent_pendant|ambient_decor|product_showcase",
  "reasoning": "brief explanation of selected spaces and scale logic",
  "shots": [
    {
      "scene_type": "",
      "space_rank": 1,
      "is_variant": false,
      "time_of_day": "",
      "light_state": "",
      "placement": "",
      "scale_anchor": "",
      "composition_subject": "room interior",
      "prompt": ""
    }
  ]
}
```

### 不改的部分

- `ProductProfileForPlanner` 类型（第 68–81 行）——字段保留不变
- `PlannedShot` / `PromptPlan` 类型——不变
- `planImagePrompts()` 函数逻辑——不变
- `userText` 拼接（第 354–376 行）——**保留 cm 字段传给 planner（它是内部推理上下文，不进 prompt）**
- `getPlannerConfig()` / `normalizePlan()` / `stripFence()`——全不变

## 验证

1. TypeScript 编译：`npx tsc --noEmit` 通过
2. 构建：`npm run build` 通过（仅改字符串常量，不碰逻辑，不会断）
3. 人工抽查新 system prompt：
   - 不含 `cm`（除了 fallback 那句 "shade diameter = 30 cm" 是给 planner 内部看的，不进 prompt）
   - 不含 `%`
   - 不含 `frame width` / `table depth` / `chair seat`
   - 含 VALIDATION 段
   - 含 5 段 prompt 结构（room → furniture → daylight → camera → lamp）

## 红线

- 只改 `SYSTEM_PROMPT` 字符串，不动任何 TS 逻辑
- 不删 C16 的 `shade_diameter_cm` / `fixture_height_cm` / `cord_or_chain_drop_cm` / `scale_band`
- `userText` 继续传 cm 字段（planner 内部推理用）
- 不 commit / push（用户审后决定）
- 不改 `generation.ts` 或其他文件

## 依据

- `prompt-planner.ts:104-287` — 当前 SYSTEM_PROMPT
- 用户 SPEC：场景融合优先 + 尺寸只供内部决策 + 禁止 cm/% 进 prompt
- C16（PR #5）— 维度数据链已上线，C17 在此之上改策略层

## 执行记录

执行时间：2026-06-24 19:07:29 +08:00

完成内容：
- 已按本 SPEC 替换 `apps/web/lib/prompt-planner.ts` 中的 `SYSTEM_PROMPT`。
- 保留 `ProductProfileForPlanner` / `PlannedShot` / `PromptPlan` 类型与 `planImagePrompts()` 逻辑不变。
- 保留 `userText` 中的 `shade_diameter_cm` / `fixture_height_cm` / `cord_or_chain_drop_cm` / `scale_band` 传参，用作 planner 内部推理上下文。
- 未修改 `generation.ts` 或其他业务逻辑文件；未 commit / push。

验证结果：
- 已先运行旧 prompt 策略检查，确认旧版缺少 C17 required sections 且残留 SCALE LOCK / frame width / table depth / chair seat / compact pendant 等旧策略内容，检查按预期失败。
- 替换后运行 `SYSTEM_PROMPT` 策略检查通过：包含 `DIMENSIONS ARE PRIVATE PLANNING CONTEXT`、`SCENE-FIRST FUSION`、`VALIDATION`、`35mm lens equivalent`、`60–90 English words`，且旧 scale-lock 指令片段已移除。
- `cd apps/web && npm.cmd run typecheck` 通过。
- `cd apps/web && npm.cmd run build` 通过；仅出现 Prisma 7 配置迁移 deprecation warning。

需用户拍板：
- 无。按红线未执行 commit / push。
