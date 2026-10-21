[待验收]

# LAMP-R7 — 查清双图法的提示词结构(gemini调用是否有role:system / buildRoomFirstPrompt内部分段)

> 发布方:Hermes(总控) · 执行方:Claude Cowork(只读调查) · 日期:2026-06-20
> 工作根:`C:\Users\boss0\Desktop\05-项目文件夹\网站制作\lamp-saas-mvp`

## 背景与目的
LAMP-R6 已查清:双图法下最终提示词来自 `generation.ts:buildRoomFirstPrompt()`,改它这层。
但用户提出两个更细的问题,直接影响 LAMP-C7 的融合指令"加在哪、怎么加",必须先查清再改:

1. **生图模型 gemini 的调用里,到底有没有 `role: system` 那条系统提示词?**(用户精确定义:系统提示词 = API messages 里 role=system 的那条,不是泛指任何提示文本)
2. **双图法里两张图(Image1房间 / Image2灯具)是怎么配提示词的?** buildRoomFirstPrompt 拼出来的那段,内部是不是分了"管房间的段 / 管灯的段 / 管融合的段"?还是一整段?两张图各自有没有对应的文字指令?

## ⚠️ 红线
- **全程只读**。只读代码,不改/commit/push/部署,不碰密钥/.vercel/prisma。
- 已上线生产,只查不动。环境坑:文件读取偶发 null 截断,遇"损坏"先复核。

## 查清这几点(产出结论,不改代码)
1. **gemini 调用结构**:读 `lib/providers/nano-banana.ts`(R6 提到 :94-119 是双图拼接处)+ 实际发请求的代码。gemini/yunwu 的请求体长什么样?有没有 `role: system` 字段?还是只有 `contents:[{role:user, parts:[text, image1, image2]}]` 这种?**把真实请求结构列出来。**
2. **两张图怎么带文字**:Image1(房间)和 Image2(灯具)在请求里是怎么排的?每张图前后有没有各自的说明文字(如"Image 1 is the room...""Image 2 is the lamp...")?还是所有文字都在一段 prompt 里、图单独附后?
3. **buildRoomFirstPrompt 内部结构**:读 `generation.ts:234-261` 完整内容。它拼出的那段提示词,**逻辑上分了哪几块**?(例:房间锁定指令 / 灯具放置指令 / 尺寸指令 / 光态指令 / 融合指令…)逐块列出,标出"融合相关"在哪几句。
4. **结论:LAMP-C7 的融合指令应该加在哪、以什么形式**?
   - 若 gemini 无 role:system → 融合指令只能进 buildRoomFirstPrompt 的文本(确认 C7 落点)。
   - 若两张图各带说明文字 → 融合指令该绑在"对 Image2 灯"的段、还是单列"融合段"?给最精准的落点建议。
5. **planner 数量澄清(用户问)**:确认全链路**只有一个 planner**(prompt-planner.ts 一套 role:system),不是"为两张图各配一个 planner"。说明:双图法的"两张图"=预制房间参考图 + 用户灯具图,gemini **一次**合成,不是生成两次、也无第二个 planner。核对属实。
6. **单图法路径是否还可用(为A/B铺路,用户要对比"是否必须双图法")**:
   - 查 `generation.ts` 里"未命中房间图→走单图(只发灯具图+planner prompt)"那条分支(R6 提到存在)现在**是否完整可用**?
   - 若强制走单图法(不挂房间参考图、用 planner 原始 prompt 让 gemini 从零生成场景),代码上**需要绕过/改动什么**才能跑通?(只评估改动点,不实改)
   - planner 的 system prompt 本就是按"单图+纯文字生成场景"写的(R6 第1点),所以单图法路径在 planner 侧是否天然就绪?
   - 目的:判断"单图法 A/B"能不能低成本拉起来对比。

## 产出
- 在本 SPEC 末尾写"## 执行记录":逐条回答上述6点 + 明确"C7融合指令落点" + "单图法A/B可行性(要改什么才能跑单图)"。状态改 [待验收]。
- 这份结论用于:① 校准 LAMP-C7(若仍走双图)② 支撑后续"单图vs双图"线下A/B的 SPEC 设计。

## 依据
- `AI_AGENT_HUB/intake/LAMP-R6_提示词链路查清.md`、`LAMP-R5_光影融合诊断.md`
- 代码:`lib/providers/nano-banana.ts`(双图拼接/请求体)、`lib/generation.ts:234-261`(buildRoomFirstPrompt)

---

## 执行记录

执行时间:2026-06-21 · 执行方:Claude Cowork · 性质:全程只读(未改/commit/push/部署,未碰密钥/.vercel/prisma)

### 结论先行
1. **gemini 调用无 `role:system`。** 请求体只有 `contents:[{role:"user", parts:[text, room?, lamp]}]` + `generationConfig`。生图这一层不存在"系统提示词"这种东西。
2. **两张图不带各自的说明文字。** 所有文字都在 parts[0] 那一整段 prompt 里;两张图作为 `inline_data` 紧跟其后,靠 prompt 文本里"Image 1 / Image 2"的措辞 + 排列顺序来区分,**图本身没有 per-image caption**。
3. **C7 融合指令的唯一落点 = `buildRoomFirstPrompt()` 的文本**(因为没有 role:system、也没有 per-image 文字槽)。⚠️ **核查时发现:这套融合指令在当前线上代码里已经写进去了**(疑似 LAMP-C7 已落地),详见第3、4点——R5/R6 记录的"缺融合指令"旧状态已被覆盖。
4. **全链路只有一个 planner**,核对属实。双图法的"两张图"=预制房间参考图 + 用户灯具图,gemini **一次**合成,不存在第二个 planner、也不生成两次。
5. **单图法路径完整可用**,且 planner 侧天然就绪。强制走单图法只需让 `resolveRoomRef()` 对目标空间返回 `""`(或在 enriched 分支加一个跳过开关),**改动面极小**,A/B 可低成本拉起。

---

### 1. gemini 调用结构:有没有 role:system?
**没有。** `lib/providers/nano-banana.ts` `nanoBananaProvider.generate()`(:90-119)实测请求体:

```js
const parts = [{ text: input.prompt }];               // ← 唯一文字段:整段 prompt
if (input.compositionReferenceUrl) {                  // ← 有房间图才进双图
  const room = await fetchAsBase64(input.compositionReferenceUrl);
  parts.push({ inline_data: { mime_type: room.mime, data: room.b64 } });  // Image 1 房间
}
parts.push({ inline_data: { mime_type: ref.mime, data: ref.b64 } });      // Image 2 灯具
const body = {
  contents: [ { role: "user", parts } ],              // ← 只有一条 role:"user"
  generationConfig: {
    responseModalities: ["TEXT", "IMAGE"],
    imageConfig: { aspectRatio: ASPECT_MAP[...] || "1:1" },
  },
};
```

- **无 `role:"system"` 字段**,也没有 OpenAI 式 `messages:[{role:system},...]`。这是 Gemini 原生 `generateContent` 格式,只有一条 `role:"user"`。
- 可控旋钮仅 `responseModalities` + `imageConfig.aspectRatio`,**无 seed/guidance/strength**。
- 所以:**"用户精确定义的系统提示词(API 里 role=system 那条)在生图层根本不存在。** 想给生图加任何指令,只能进 `parts[0].text`(即 `input.prompt`)。

### 2. 两张图怎么配提示词?各自带说明文字吗?
**不带。** 排列顺序固定为 `parts = [text(整段 prompt), Image1=房间(命中房间图时), Image2=灯具]`。
- 文字**只有一段**(parts[0]),房间图、灯具图作为纯 `inline_data` 紧随其后,**图前后没有插入任何 "Image 1 is the room..." 之类的独立 caption**。
- "哪张是房间、哪张是灯"完全靠 ① prompt 文本里写的 `Image 1 is the locked room reference` / `Image 2 is only the lamp's appearance reference` 这两句措辞,② parts 数组里图片的先后顺序(房间在前、灯具在后)。
- 即:**模型靠"文字描述 + 位置约定"把 Image 1/2 对应上,而不是靠每张图自带的文字标签。** 这也决定了——任何要绑到"某张图"的指令(如"对 Image 2 那盏灯做重打光"),都只能写进那一整段 prompt 文本,没有别的注入口。

### 3. buildRoomFirstPrompt 内部结构(逐块,当前真实代码 :234-261)
`body` 由 6 句拼成(`.join(" ")`),逻辑分块如下:

| 块 | 句 | 作用 | 融合相关? |
|---|---|---|---|
| ① 房间锁定 | `Image 1 is the locked room reference. Keep its ... unchanged, **while allowing and requiring new local shadows and subtle relighting caused by the added lamp**.` | 锁房间布局/家具/采光/视角,但**已松绑**:明确允许并要求新增灯造成的新阴影与局部重打光 | 🟢 部分(已松绑矛盾) |
| ② 灯具放置+头数 | `Image 2 is only the lamp's appearance reference. Add the {material} {type} lamp exactly as shown in Image 2, keeping the same number of heads/shades/pendants ...` | 放灯、保头数/排列(C5 成果) | — |
| ③ 产品保真 | `Preserve the lamp's exact silhouette, number of pendants/heads, shade shape, material and proportions ...; do not redesign, simplify, or reduce it to a single head.` | 防多头变单头 | — |
| ④ **融合/重打光段** | `**Relight the lamp to match the room's light direction, color temperature and ambient tint; add realistic shadows on nearby ceiling/canopy surfaces, the table or floor below, and any wall behind it, with soft contact shadows at the mounting point. Let the lamp shades and materials softly pick up and reflect surrounding room colors. Blend edges with the image grain, depth of field and lens softness so it must not look like a cutout pasted on top.**` | **独立强融合段**:继承光向/色温/环境色 + 接触阴影/投影 + 灯罩反射环境色 + 边缘融合 | 🔴 **是,核心融合段** |
| ⑤ 透视+尺度 | `Match the room's perspective, daylight and shadow direction ...; Keep the lamp {scale}; it reads as one small installed fixture ...` | 透视一致 + 尺度上限 | 🟡 部分 |
| ⑥ 光态 | `lightLine`(开灯=暖光溢出周围表面 / 关灯=纯自然光) | 开关灯 + 开灯时光晕溢出 | 🟡 部分 |

尾部再拼 `PLATFORM_STYLE_RULES` + `Render at {aspect}` + `STRICT_QUALITY`。`STRICT_QUALITY`(:60)当前为:`...The lamp and room share one coherent lighting system: correct ceiling perspective, contact shadows, ambient tint, depth of field and grain...`。

> ⚠️ **关键发现:R5/R6 诊断的"缺融合指令 + 房间 UNCHANGED 矛盾 + STRICT_QUALITY 泛泛 ambient lighting"这三处,在当前线上代码里都已被修掉**(块①松绑、新增块④、STRICT_QUALITY 改为 coherent lighting system)。**LAMP-C7 的提示词改动疑似已落地。** 请 Hermes 核对 C7 是否已 commit/部署——若已上线,R7 的价值转为"确认落点正确 + 评估效果是否达标 + 单图 A/B 铺路";若 C7 尚未正式验收,则当前代码即为待验收版本。

### 4. C7 融合指令落点(确认)
**落点 = `buildRoomFirstPrompt()` 文本里的独立"融合段"(上表块④),已就位。** 论证:
- 生图层无 `role:system`(第1点)→ 没有系统提示词槽可用。
- 两张图无 per-image caption(第2点)→ 没有"绑在 Image2 上的图说明"槽可用。
- ∴ 融合指令**只能**写进 `buildRoomFirstPrompt` 拼出的那一整段 `input.prompt` 文本。当前代码正是这么做的——把融合需求写成一句以 `Relight the lamp to match the room...` 开头、明确提到"the lamp"(对应 Image 2)的独立段落,夹在"放灯/保真"之后、"尺度/光态"之前。这与 R5/R6 给出的"扩成独立强融合段、松绑房间锁死"建议完全一致。
- **形式建议(若 C7 仍要微调)**:保持"独立融合段"形态(不要把融合句揉回尺度句里),并继续用 "the lamp / Image 2" 明确指代;不要尝试给图加 caption 或加 role:system——架构上没有这两个注入口。

### 5. planner 数量澄清
**只有一个 planner。** `lib/prompt-planner.ts` 仅一套 `SYSTEM_PROMPT`(:54-114),一次 `planImagePrompts()` 调用产出 4 个 shot 的 JSON。没有"为房间图配一个 planner、为灯具图配另一个 planner"这种结构。双图法里:
- **Image 1(房间)** = 预制的 scene-refs-v2 参考图,由 `resolveRoomRef(c.room)` 按空间 key 从 `ROOM_REF_MAP` 取(:192-207),**不经过任何 LLM 生成**。
- **Image 2(灯具)** = 用户上传原图。
- gemini 拿这两张图 **一次 `generateContent` 合成出一张**,不是"先生成房间再生成灯"的两步,也无第二个 planner。核对属实。

### 6. 单图法路径是否可用 + 要改什么才能强制跑单图
**可用,且 planner 侧天然就绪。**

**(a) 现状路径**(`generation.ts:628-642` enriched 分支):
```js
const enriched = candidates.map((c) => {
  const roomRef = resolveRoomRef(c.room);
  if (!roomRef) return c;                 // ← 未命中房间图 → 原样返回(单图法:prompt=planner原文,无 compositionReferenceUrl)
  return { ...c, prompt: buildRoomFirstPrompt(...), compositionReferenceUrl: roomRef };  // 命中 → 双图法
});
```
- `resolveRoomRef` 返回 `""`(空间不在 `ROOM_REF_MAP`)→ 候选**原样保留**:`prompt` 仍是 planner 写的那段、`compositionReferenceUrl` 留空。
- 到 provider 层(nano-banana.ts:101)`if (input.compositionReferenceUrl)` 为假 → **只 push 灯具图一张**,走真正的单图法。
- 链路完整、当前就在为"自定义空间(无房间 ref)"服务,**不是死代码**。

**(b) 强制走单图法(A/B)需要改的最小点**——三选一,都只动 enriched 这一处:
- **方案A(最干净,推荐)**:在 enriched 加一个环境开关,如 `if (process.env.FORCE_SINGLE_IMAGE === "true") return c;` 放在 `resolveRoomRef` 之前 → 全部候选跳过双图、走单图。一行,可灰度。
- **方案B**:让 `resolveRoomRef` 在 A/B 模式下恒返回 `""`(或临时清空 `ROOM_REF_MAP`)→ 等效全部未命中。
- **方案C**:给 job 入参加一个 `singleImage` 标志,enriched 里读它决定是否跳过。改动稍大但能按任务粒度 A/B。
- ⚠️ 注意:单图法下 prompt 用的是 **planner 原文**(70-110 词、含房间脑补),`buildRoomFirstPrompt` 的融合段**不会**生效——这正是 A/B 想对比的变量(双图法的融合段 vs 单图法的纯文字脑补)。两条腿的 prompt 来源天然不同,A/B 时需意识到这不是"同一 prompt 换不换房间图",而是"两套 prompt + 换不换房间图"的组合差异。

**(c) planner 侧是否就绪**:**就绪。** planner 的 `SYSTEM_PROMPT`(:58-59)本就写明"The image model receives ONE image: the lamp product photo. It generates a complete interior scene from text" —— 它就是按单图+纯文字脑补房间写的。所以**单图法 A/B 在 planner 侧零改动**,planner 原始 prompt 直接可用。

**单图法 A/B 可行性结论:可低成本拉起。** 后端加一个 `FORCE_SINGLE_IMAGE` 环境开关(方案A,一行)即可全量切单图;planner 无需改;唯一要注意的是 A/B 对比的是"双图法(房间图+融合段 prompt)"vs"单图法(无房间图+planner 脑补 prompt)"两整套组合,而非单一变量。

### 7. 依据(代码行)
- `lib/providers/nano-banana.ts:90-119`(请求体结构、parts 拼接、无 role:system)。
- `lib/providers/types.ts:19-32`(`compositionReferenceUrl?` 可选 → 单图法在抽象层就支持)。
- `lib/generation.ts:192-207`(`ROOM_REF_MAP`/`resolveRoomRef`)、`:234-261`(`buildRoomFirstPrompt`,已含融合段)、`:60`(`STRICT_QUALITY`,已改 coherent lighting)、`:628-642`(enriched 双图/单图分支)、`:821`(compositionReferenceUrl 传给 provider)。
- `lib/prompt-planner.ts:54-114`(单一 SYSTEM_PROMPT)、`:58-59`(单图假设,利好单图 A/B)。

### 8. 只读约束声明
仅读代码。未改业务代码(本 SPEC 状态行+执行记录除外)、未 commit/push/部署、未碰密钥/.vercel/prisma。未读取/回显任何密钥值。是否实施单图 A/B、C7 是否已正式验收,需用户/Hermes 拍板。

*执行记录结束 · LAMP-R7 · Claude Cowork · 2026-06-21*
