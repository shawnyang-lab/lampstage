[待验收]

# LAMP-R5 — 场景光影融合诊断(灯"像PS上去的"根因)

> 发布方:Hermes(总控) · 执行方:Claude Cowork(只读诊断) · 日期:2026-06-20
> 工作根:`C:\Users\boss0\Desktop\05-项目文件夹\网站制作\lamp-saas-mvp`

## 背景(问题演进到第三层)
lampstage 生图问题一路推进:① 灯太大/乱入→双图法解决 ② 多头灯被画成单头→LAMP-C5解决(用户确认"灯是对的")③ **当前新问题:灯没融入场景**——用户2026-06-20看图反馈"像PS进去的,灯没跟场景的色调/光影融合"。
Hermes 初步推测:可能是**双图法的副作用**——双图法=锁住空房间(Image1)+ 贴上灯(Image2),两个来源拼接,贴合度高但光影/色温/阴影容易不统一,显得"贴上去"。本任务**只读诊断验证这个推测,定位根因,给改进方向**,不改代码。

## ⚠️ 红线
- 全程只读。不改/commit/push/部署。不碰 .git/.vercel/prisma/.env.local/密钥(只确认不读值)。
- 真实项目已上线生产,只诊断不动。环境坑:文件读取偶发 null 截断,遇"损坏"先复核。

## 任务:诊断"灯不融入场景"的根因
1. **重看双图法提示词**:`buildRoomFirstPrompt()`(generation.ts)现在怎么描述"灯与房间的光影关系"?有没有要求灯接受房间的光照方向/色温/投影?还是只说"把灯加进去"?
2. **分析融合缺失的根因**(分层):
   - 提示词层:是否缺"让灯继承房间光照/色温、产生符合环境的阴影、反射环境色"这类融合指令?
   - 方法层:双图法"锁房间+贴灯"的机制,是否天然导致灯是"外来层"而非"重新照明的一部分"?有无办法让模型对灯做环境重打光?
   - 模型/参数层:gemini-3.1-flash-image 在双图合成时对"光影一致性"的能力如何?有无可调项?
3. **对比 LAMP-C5 那批图**:具体是哪些视觉特征让它显得"PS感"?(光照方向不对?没有接触阴影?色温不一致?边缘太硬?)逐条列出。
4. **改进方向**(分快赢/中期/重构),例如:
   - 快赢:提示词加融合指令(灯继承房间光照方向与色温、在台面/地面产生接触阴影、灯罩反射环境色、边缘自然过渡)。
   - 中期:生成后加"光影一致性"质检(呼应 LAMP-R3 提的 quality gate)。
   - 重构:评估是否换"局部重绘/重打光"类方法,或参考图权重可调的模型。

## 产出
- 根因诊断(PS感具体来自什么)+ 分层改进方向 + 推荐先做的快赢。
- 写进本 SPEC"## 执行记录"(或单独报告放 tasks/ 旁,Cowork 定),状态改 [待验收]。

## 依据
- `AI_AGENT_HUB/intake/LAMP-R3_场景生成根因诊断.md`(双图法、生图链路、模型现状)
- LAMP-C5-verify 那批产出图(三头灯样本,R2 链接在 tasks/LAMP-C5-verify.md 执行记录里)

---

## 执行记录

执行时间:2026-06-20 · 执行方:Claude Cowork · 性质:全程只读(未改/commit/push/部署,未碰 .git/.vercel/prisma/.env.local/密钥)

### 结论先行
**Hermes 的推测成立:"PS感"主要是双图法的结构性副作用 + 提示词缺融合指令,二者叠加。** 灯被当成"贴上去的外来层",没有被房间环境重新照明。**根因不在模型能力,而在提示词把房间"锁死不许变",导致模型不敢给灯补打符合环境的光影。** 已定位到具体代码行,改进有明确快赢。

### 一、现行提示词怎么描述"灯与房间光影关系"(代码核查)
`generation.ts:buildRoomFirstPrompt()` 现状:
- 第248行:`Image 1 is the locked room reference. Keep its ... daylight ... and shadows UNCHANGED.` —— **把房间(含光影)锁死不许动。**
- 第251行:`Match the room's perspective, daylight and shadow direction so the lamp looks truly photographed in the room, not pasted on.` —— **这是唯一一句融合指令**,且和摆放/比例挤在一句里,只提了"透视/采光/阴影方向"+一句否定式"not pasted on"。
- `STRICT_QUALITY`(第60行):只泛泛说 `Correct ceiling perspective and ambient lighting`。

**缺失的融合指令(关键):** 没有任何一句要求灯——继承房间色温/环境色、在台面/地面/墙面/天花产生**接触阴影与投影**、灯罩**反射环境色**、亮面/暗面跟随房间主光方向、边缘**柔和过渡**、(开灯时)在周围表面产生**光晕与暖色溢出**。

**自相矛盾点(方法层病根):** 第248行命令房间"shadows UNCHANGED",第251行又要灯"看起来像拍进去的"。模型遵守前者 → 不会为灯在房间里新增投影/改动周围像素 → 灯只能是悬浮的外来层。**矛盾中"锁死房间"的硬指令赢了**,所以灯融不进去。

### 二、双图法机制为何天然导致"外来层"
nano-banana 发给 gemini 的是 `[文字prompt, Image1=空房间, Image2=灯具]`。模型被引导为"保留 Image1 不变 + 把 Image2 的灯放进去",本质是**合成/拼贴**而非**对整场景重新照明**。Image2 的灯自带它原始白底棚拍的光照(均匀、冷调、硬边),搬进暖调房间后,这套原始光照没被覆盖 → 色温不一致、无方向性明暗、无接触阴影。这正是"PS图层"的成因。

### 三、C5 三张样本的"PS感"具体特征(目检,逐条)
源图=三头白吊灯(白底棚拍,均匀冷白光)。三张产出图一致呈现:
1. **不投影到环境**(最强证据):output3 暖侧光照亮整个阅读角,墙面/家具都有方向性投影,但三盏灯**正前方的墙面干干净净没有任何灯的投影**;output1/2 天花板在窗光下也几乎不见吊灯造成的阴影。
2. **灯身无方向性明暗**:房间主光来自侧窗(暖、强方向性),但灯罩是**均匀平光**,没有"亮的一侧+暗的一侧",像自带打光的抠图。
3. **色温不一致**:房间整体暖金调,灯却保持**冷/中性白**,不接受环境暖色,也不反射环境色。
4. **边缘过硬**:灯的轮廓锐利高反差,与全图柔和暖焦的质感不在一个"光学空间"里。
5. **接触/悬挂关系弱**:吊灯吊杆与天花的连接、灯与下方台面的接触阴影缺失;output3 里灯悬在角落上方没对准任何家具,加重"后期加上去"的观感。

### 四、分层根因
| 层 | 判断 | 说明 |
|---|---|---|
| 提示词层 | 🔴 主因之一 | 仅一句弱融合指令,缺色温继承/接触阴影/环境反射/边缘过渡/重打光的明确要求;且与"房间UNCHANGED"冲突 |
| 方法层 | 🔴 主因之一 | 双图法=锁房间+贴灯,本质拼贴不重打光;灯保留原棚拍光照,与环境天然不统一 |
| 模型/参数层 | 🟡 次要 | gemini-3.1-flash-image 有合成出统一光影的能力(它对房间本身光影是连贯的),但无 seed/guidance/参考图权重等旋钮微调;不是不能,是没被提示词驱动去做 |
| 数据层 | 🟢 非主因 | 源图为白底棚拍冷白光,客观上加大了融合难度,但可由提示词/方法弥补 |

### 五、改进方向(分快赢/中期/重构)
**快赢(改提示词,几行,风险低,建议先做):**
1. 把第251行扩成独立、强化的融合段,明确要求:
   - "Re-light the lamp to match the room: the lamp must inherit the room's light direction, color temperature and ambient tint."
   - "Cast realistic shadows from the lamp onto nearby surfaces (ceiling around the canopy, table/floor below, wall behind); add soft contact shadow where it mounts."
   - "The shade/material should pick up and softly reflect the surrounding environment colors; blend edges naturally with matched grain and depth of field — it must not look like a cutout pasted on top."
   - 开灯时:"emit a warm glow that spills onto surrounding ceiling/wall/table surfaces."
2. **松绑第248行的矛盾**:把房间 `shadows UNCHANGED` 改为"保留房间布局/家具/视角/采光氛围,但**允许并要求**因新增灯具而产生的新阴影与局部光影变化",给模型重打光的许可。
3. 在 `STRICT_QUALITY` 补一句光影一致性要求,替换泛泛的 "ambient lighting"。

**中期:**
4. 生成后加"光影一致性"质检(呼应 LAMP-R3 的 quality gate / `OutputImage.quality_score` 落地):用一次轻量 vision 检查"灯有无接触阴影 / 色温是否与环境一致 / 边缘是否突兀",不合格自动重生 1 次。
5. 可在识图档案加"光照氛围"提示(灯适合的暖/冷场景),让 planner 选与灯调性匹配的房间参考图,从源头降低色温冲突。

**重构:**
6. 评估"局部重绘/重打光"类方法(inpaint/relight):先用双图法定灯的形与位,再对"灯+其影响区域"做一次环境重打光 pass,使光影真正统一。
7. 评估参考图权重可调或对参考更忠实且支持 harmonization 的模型,做 A/B。

### 六、推荐先做
**先做快赢 1+2**(扩融合段 + 松绑房间锁死矛盾),这是 PS感的直接成因,改动小、不动架构、可立刻用三头灯样本在 preview 验证。若仍有残留接触阴影问题,再上中期质检门。

### 七、依据与样本
- 代码:`apps/web/lib/generation.ts:234-261`(buildRoomFirstPrompt)、`:60`(STRICT_QUALITY);`apps/web/lib/providers/nano-banana.ts:94-119`(双图拼接,无 relight/harmonize 处理)。
- 样本:LAMP-C5-verify 任务 `cmqm9a1ls000rjgwoifaozfhm` 三张产出图 + 源图(三头白吊灯),已下载目检。
- 关联:`AI_AGENT_HUB/intake/LAMP-R3_场景生成根因诊断.md`。

### 八、只读约束声明
仅读代码、下载样本图目检。未改业务代码(本 SPEC 状态行+执行记录除外)、未 commit/push/部署、未碰密钥/.git/.vercel/prisma。需用户/Hermes 拍板是否实施快赢并部署。

*执行记录结束 · LAMP-R5 · Claude Cowork · 2026-06-20*
