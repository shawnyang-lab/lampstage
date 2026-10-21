[待验收]

# LAMP-R6 — 查清生图提示词链路(planner 有没有系统提示词 / 提示词哪层生成)

> 发布方:Hermes(总控) · 执行方:Claude Cowork(只读调查) · 日期:2026-06-20
> 工作根:`C:\Users\boss0\Desktop\05-项目文件夹\网站制作\lamp-saas-mvp`

## 背景与目的
LAMP-R5 诊断出"灯像PS上去的"根因(提示词矛盾+缺融合指令)。修复(后续 LAMP-C7)之前,必须先查清一个关键问题——**生图提示词到底是哪一层生成的,改哪层才对**,避免在错的层打补丁(此前吃过"改文档但代码不读"的亏)。

用户的核心疑问:**生图链路里"生提示词的模型"(prompt-planner,gpt-5.5)有没有系统提示词?** 如果有,融合指令该从它的系统提示词源头管,而不是只在下游 generation.ts 模板打补丁。

## 已知链路(LAMP-R3,待本任务查实细节)
```
① 识图 gpt-5.5 vision (lib/lamp-profile.ts) → 灯具文字档案
② 构思 prompt-planner gpt-5.5 (lib/prompt-planner.ts) → 写场景 shot 提示词  ← 重点查它
③ 生图 gemini-3.1-flash-image,输入=[提示词, 房间图, 灯具图]
   generation.ts:buildRoomFirstPrompt() 还会拼一段写死英文模板
```

## ⚠️ 红线
- **全程只读**。只读代码,不改/commit/push/部署,不碰密钥/.vercel/prisma。
- 已上线生产,只查不动。环境坑:文件读取偶发 null 截断,遇"损坏"先复核。

## 查清这几点(产出结论,不改代码)
1. **planner(②)有没有系统提示词**:读 `lib/prompt-planner.ts`,它调 gpt-5.5 时传的 system prompt 是什么?完整内容?里面有没有涉及光影/场景融合/产品保真的指导?
2. **planner 生成的提示词长什么样**:它输出的 shot 提示词结构、内容。
3. **②和③怎么合并**:planner 生成的提示词,和 `generation.ts:buildRoomFirstPrompt()` 写死的模板,最终**怎么拼成发给 gemini 的最终提示词**?谁为主谁为辅?有没有谁覆盖谁?
4. **PROMPT_PLANNER_ENABLED 开关影响**:启用/不启用时提示词来源分别是什么(线上现为启用)。
5. **结论:要让"光影融合"对所有灯型通用生效,该改哪一层?** 三选:(a) planner 系统提示词 (b) generation.ts 模板 (c) 两者都要。给判断+理由。

## 产出
- 在本 SPEC 末尾写"## 执行记录":逐条回答上述5点 + 明确"改哪层"的结论。状态改 [待验收]。
- 这份结论 = 后续 LAMP-C7(Codex 改)的依据。

## 依据
- `AI_AGENT_HUB/intake/LAMP-R5_光影融合诊断.md`、`LAMP-R3_场景生成根因诊断.md`
- 代码:`lib/prompt-planner.ts`、`lib/generation.ts:234-261`(buildRoomFirstPrompt)/`:60`(STRICT_QUALITY)、`lib/lamp-profile.ts`

---

## 执行记录

执行时间:2026-06-20 · 执行方:Claude Cowork · 性质:全程只读(未改/commit/push/部署,未碰密钥/.vercel/prisma)

### 结论先行(直接回答"改哪层")
🔴 **改 `generation.ts:buildRoomFirstPrompt()`(选项 b),不是 planner。**
原因一句话:**线上双图法路径下,planner 写的 prompt 被 `buildRoomFirstPrompt()` 整个覆盖丢弃了**,真正发给 gemini 的提示词 100% 来自 `buildRoomFirstPrompt`。改 planner 系统提示词对最终出图**几乎无效**。详见第3、5点。

---

### 1. planner(②)有没有系统提示词?有没有光影/融合/保真指导?
**有系统提示词**,在 `lib/prompt-planner.ts:54-114`(`SYSTEM_PROMPT`),内容很完整,7 条硬规则:
1. ROOM-FIRST 叙事(房间为主体,灯是最后一个小细节)
2. SCALE 用场景内参照物 + 硬上限(防超大,标注为"#1 复发缺陷")
3. LIGHT STATE(白天关灯、强制"无暖光无粉光";仅黄昏/夜晚开灯)
4. MATERIAL FIDELITY(保持灯的形状/材质/颜色)
5. PLACEMENT(吊灯居中高悬于桌上方;"exactly one fixture unless 多灯")
6. WIDE LENS(广角、灯融入)
7. WORDING(措辞禁忌、70-110 词)

**关于本任务关注点:**
- **产品保真**:有(规则4),但只到"形状/材质/颜色",无"头数/多灯结构"(那是 C5 在 generation.ts 补的)。
- **光影/场景融合**:🔴 **几乎没有**。只有规则3管"开/关灯状态",完全没有"灯继承房间光照方向/色温、产生接触阴影、灯罩反射环境色、边缘自然过渡、被环境重打光"这类融合指令。
- ⚠️ **致命脱节**:系统提示词第58-59行写明"The image model receives **ONE image**: the lamp product photo. It generates a complete interior scene **from text**" —— 即 planner 是按"单图+纯文字脑补房间"的旧假设写的。但**生产实际是双图法(房间图+灯具图)**。planner 的世界观和线上机制已经对不上。

### 2. planner 生成的提示词长什么样?
输出严格 JSON(`PromptPlan`):`usage_role` + `reasoning` + **4 个 shot**。每个 shot 含 `scene_type / space_rank / is_variant / time_of_day / light_state / placement / scale_anchor / composition_subject / prompt`。其中 `prompt` 是一段 70-110 词的英文 nano-banana 提示词,内嵌房间场景+尺寸锚+光态+材质保真。4 条固定顺序:shot0/1/2=排名前三的空间,shot3=最佳空间的另一角度变体(`prompt-planner.ts:88-93`)。

### 3. ②和③怎么合并?谁覆盖谁?(最关键)
合并在 `generation.ts:613-642`:
- 613-621行:把 planner 的每个 shot 铺平成候选,**此时 `prompt` 字段=planner 的 prompt** + 拼接 `PLATFORM_STYLE_RULES`/`ASPECT`/`STRICT_QUALITY`。
- 627-642行(`enriched`):对每个候选 `resolveRoomRef(c.room)` 查空间是否有房间参考图。
  - 🔴 **命中房间图 → `prompt: buildRoomFirstPrompt(...)` 把整个 prompt 字段重写覆盖**,planner 写的那段被**完全丢弃**;同时挂上 `compositionReferenceUrl=房间图`(进入双图法)。
  - 未命中(自定义空间无 ref)→ 保留 planner 的 prompt,走单图(无房间参考图)。

**结论:谁为主取决于空间有没有房间参考图。** 线上 6 大空间(dining/living/bedroom/kitchen/entryway/reading 等)在 `ROOM_REF_MAP` 基本都有 ref(scene-refs-v2),所以**绝大多数出图走"命中"分支 → planner 的 prompt 被 `buildRoomFirstPrompt` 完全覆盖**。planner 实际只剩两个字段还起作用:`scene_type`(决定选哪张房间图)和 `light_state`(决定开/关灯)。它辛苦写的那段 70-110 词描述,**在双图法下根本没发给 gemini**。

### 4. PROMPT_PLANNER_ENABLED 开关影响(线上=true)
`generation.ts:568`:仅当 `!sceneKind && PROMPT_PLANNER_ENABLED==="true"` 才读 planner 结果(从 `UploadedAsset.planned_shots` 预存读取,不内联调 LLM)。
- **启用(线上现状)**:候选来自 planner 的 4 个 shot;但如第3点,命中房间图后 prompt 仍被 `buildRoomFirstPrompt` 覆盖。所以"启用 planner"主要影响的是**选哪些空间/开关灯/出几张**,而非最终提示词文字。
- **不启用 / planner 失败 / 未构思 / 已过期**:`plannedPromptPlan=null` → 候选来自本地规则 `decideThreeShots()`(fallback);命中房间图后**同样**被 `buildRoomFirstPrompt` 覆盖。
- 即:**无论开关、无论 planner 还是 fallback,只要命中房间图(线上常态),最终提示词都来自 `buildRoomFirstPrompt`。** 这进一步坐实"改这一层"。

### 5. 要让"光影融合"对所有灯型通用生效,改哪一层?
**(b) 改 `generation.ts:buildRoomFirstPrompt()`(`:234-261`)+ 配套 `STRICT_QUALITY`(`:60`)。**

理由:
1. **它是双图法下最终提示词的唯一来源**(第3点证据),改它=改真正发给 gemini 的文字。改 planner 在命中房间图时被覆盖,无效。
2. **它对所有灯型/所有空间通用**:任何命中房间图的 shot 都过这个函数,一处改、全覆盖,正好满足"对所有灯型通用生效"。
3. **它正是 LAMP-R5 定位 PS感根因的那段**(房间 UNCHANGED 矛盾 + 缺融合指令),改它一并解决。
4. **不需要动 planner**:planner 的 scene_type/light_state 选择逻辑没问题,保留即可。

**给 LAMP-C7 的落点(精确):**
- 主改:`buildRoomFirstPrompt()` 第248行松绑"shadows UNCHANGED"矛盾(允许因新增灯产生的新光影),第251行扩成强融合段(继承光照方向/色温/环境色、接触阴影与投影、灯罩反射、边缘过渡、开灯光晕)。
- 配套:`STRICT_QUALITY`(:60)把泛泛的 "ambient lighting" 换成光影一致性要求。
- **可选**(非必须):同步修 planner 系统提示词第58-59行"单图/纯文字"的过时假设 + 补一句融合,使 planner 世界观与双图法一致——但这只在"未命中房间图的自定义空间"(少数单图路径)才真正影响出图,优先级低于 (b)。若要严格通用,可归为 (c) 的次要项。

### 6. 依据(代码行)
- `lib/prompt-planner.ts:54-114`(SYSTEM_PROMPT)、`:58-59`(单图假设)、`:88-93`(4 shot 顺序)、`:195-203`(调用体)。
- `lib/generation.ts:568`(开关)、`:613-642`(合并与覆盖,**核心**)、`:234-261`(buildRoomFirstPrompt)、`:60`(STRICT_QUALITY)。
- 关联:`tasks/LAMP-R5.md` 执行记录、`AI_AGENT_HUB/intake/LAMP-R3_场景生成根因诊断.md`。

### 7. 只读约束声明
仅读代码。未改业务代码(本 SPEC 状态行+执行记录除外)、未 commit/push/部署、未碰密钥/.vercel/prisma。LAMP-C7 实施与部署需用户/Hermes 拍板。

*执行记录结束 · LAMP-R6 · Claude Cowork · 2026-06-20*
