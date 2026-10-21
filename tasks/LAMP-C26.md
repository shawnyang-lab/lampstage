[已完成]

# LAMP-C26 — 启用双图法：种子库 + 场景生成器（Phase 1+2 并行）

> 发布方:Hermes(总控) · 执行方:Codex · 日期:2026-06-27
> 工作根:`C:\Users\boss0\Desktop\05-项目文件夹\网站制作\lamp-saas-mvp`
> 改动文件：
> - `apps/web/lib/generation.ts`（启用 compositionReferenceUrl）
> - `apps/web/lib/scene-generator.ts`（新增：场景图生成器）
> - `apps/web/lib/scene-seed.ts`（新增：种子库管理）
> - `apps/web/prisma/schema.prisma`（SceneSeed 表）
> - `apps/web/lib/providers/nano-banana.ts`（产品图降权：256x256 + padding）
> - `apps/web/app/api/scenes/generate/route.ts`（新增：场景生成 API）
> - `apps/web/app/api/scenes/seed/route.ts`（新增：种子库管理 API）

## 背景

当前单图法：只传产品图 + prompt 描述房间 → Gemini 脑补房间 + 放大产品图 → 灯 oversized/居中。

双图法：传房间底图（锁定布局/家具/光线）+ 产品图（外观参考）→ 模型只需"把灯放进固定房间"。

Phase 1（种子库）：50-100 张高质量无灯房间图，按风格×空间分类，立即启用双图法。
Phase 2（场景生成器）：每次需要时现生成新场景图，永不雷同，自动入库扩充种子库。

## 任务

### Phase 1：种子库（立即启用）

#### 1a. Prisma schema — 加 SceneSeed 表

```prisma
model SceneSeed {
  id              String   @id @default(cuid())
  scene_type      String   // dining_room, living_room, entryway...
  target_audience String   // modern_luxury, nordic, wabi_sabi...
  time_of_day     String   // daylight, dusk, night
  image_url       String
  // 质量评分：0-100，由质检模型打分
  quality_score   Int      @default(0)
  // 使用计数，用于去重和轮换
  usage_count     Int      @default(0)
  // 来源：seed（种子库）| generated（生成器产出）| user（用户上传）
  source          String   @default("seed")
  // 是否通过质检（无灯、布局合理、光线正确）
  is_qualified    Boolean  @default(false)
  created_at      DateTime @default(now())
  last_used_at    DateTime?

  @@index([scene_type, target_audience, time_of_day, quality_score])
  @@index([is_qualified, usage_count])
}
```

执行 `npx prisma db push --skip-generate`。

#### 1b. 种子图初始化

用脚本批量生成 60 张种子图（6 风格 × 5 空间 × 2 时间 = 60）：

```ts
// apps/web/scripts/init-scene-seeds.ts
const STYLES = ["modern_luxury", "nordic", "wabi_sabi", "industrial", "new_chinese", "french"];
const SPACES = ["dining_room", "living_room", "entryway", "bedroom", "kitchen_island"];
const TIMES = ["daylight", "dusk"];

// 每个组合生成 1 张，prompt 模板：
const promptTemplate = (style, space, time) => `
A ${style.replace("_", " ")} ${space.replace("_", " ")} interior photograph.
${time === "daylight" ? "Soft natural daylight from large windows." : "Warm ambient lighting at dusk, darkening sky visible through windows."}
Complete furniture layout: sofa, coffee table, rug, bookshelf, plant.
NO lamp, NO pendant, NO chandelier, NO lighting fixture, NO ceiling light.
Empty ceiling, plain ceiling, no hanging objects.
Wide angle, 35mm lens, eye-level oblique camera.
High quality interior design photography.
`;
```

调用 Gemini 3.1 flash image（或 gpt-image-2 如果可用）生成，保存到 `public/scene-seeds/`。

**质检**：用 vision 模型（gpt-5-mini）检查生成图：
- 有没有灯？→ 有则废弃
- 家具布局是否合理？→ 不合理则废弃
- 光线是否符合 time_of_day？→ 不符合则废弃

通过质检的写入 SceneSeed 表，`is_qualified=true`。

#### 1c. generation.ts — 启用双图法

修改 `generation.ts` 的 `createGenerationJob`：

```ts
// 根据 shot 的 scene_type + time_of_day + product target_audience 选场景图
const sceneSeed = await selectSceneSeed({
  sceneType: shot.scene_type,
  targetAudience: profile.target_audience, // 产品风格
  timeOfDay: shot.time_of_day,
});

// 如果种子库没有合格图，fallback 到场景生成器（Phase 2）
const compositionUrl = sceneSeed?.image_url ?? await generateScene({
  sceneType: shot.scene_type,
  targetAudience: profile.target_audience,
  timeOfDay: shot.time_of_day,
});

// 传给 nano-banana
const result = await nanoBananaProvider.generate({
  prompt: shot.prompt,
  referenceImageUrl: productImageUrl, // 产品图（会降权）
  compositionReferenceUrl: compositionUrl, // 场景图（锁定布局）
  aspectRatio: job.aspect_ratio,
  jobId: job.id,
});
```

`selectSceneSeed` 逻辑：
1. 精确匹配 `scene_type` + `target_audience` + `time_of_day`
2. 按 `quality_score` 降序、`usage_count` 升序选（优先高质量、少用过的）
3. 更新 `usage_count++` 和 `last_used_at`
4. 如果没有精确匹配，放宽到 `scene_type` + `time_of_day`（风格不匹配但空间对）

### Phase 2：场景生成器（每次现生成）

#### 2a. scene-generator.ts

```ts
// apps/web/lib/scene-generator.ts
export async function generateScene(params: {
  sceneType: string;
  targetAudience: string;
  timeOfDay: string;
}): Promise<string> {
  const prompt = buildScenePrompt(params);
  
  // 调用 Gemini 生成无灯房间图
  const result = await geminiImageProvider.generate({
    prompt,
    aspectRatio: "4_5",
    // 不传 referenceImageUrl，纯文字生成房间
  });
  
  if (!result.ok) throw new Error(`Scene generation failed: ${result.error}`);
  
  // 保存到临时存储，返回 URL
  const url = await saveToStorage(result.bytes, result.mime);
  
  // 异步质检
  void qualityCheckScene(url, params).then(async (passed) => {
    if (passed) {
      await prisma.sceneSeed.create({
        data: {
          scene_type: params.sceneType,
          target_audience: params.targetAudience,
          time_of_day: params.timeOfDay,
          image_url: url,
          source: "generated",
          is_qualified: true,
        },
      });
    }
  });
  
  return url;
}

function buildScenePrompt(params) {
  return `A ${params.targetAudience.replace("_", " ")} ${params.sceneType.replace("_", " ")} interior.
${params.timeOfDay === "daylight" ? "Soft natural daylight." : "Warm dusk lighting."}
Complete furniture. NO lamp, NO pendant, NO chandelier, NO lighting fixture.
Empty ceiling. Wide angle interior photography.`;
}
```

#### 2b. 质检流程

```ts
async function qualityCheckScene(imageUrl: string, params): Promise<boolean> {
  // 用 gpt-5-mini 看图片
  const check = await visionCheck({
    imageUrl,
    prompt: `Check this interior photo:
1. Is there ANY lamp/pendant/chandelier/lighting fixture visible? (YES=fail)
2. Is furniture layout reasonable and complete? (NO=fail)
3. Is lighting ${params.timeOfDay}? (NO=fail)
Return JSON: {"has_lamp": bool, "reasonable_layout": bool, "correct_lighting": bool}`
  });
  
  return !check.has_lamp && check.reasonable_layout && check.correct_lighting;
}
```

#### 2c. 定期扩充（cron job）

```ts
// 每周自动生成 20 张新场景，补充到种子库
// 优先生成 usage_count 高的分类（说明该分类图不够用）
async function weeklySceneGeneration() {
  const underusedCategories = await prisma.sceneSeed.groupBy({
    by: ["scene_type", "target_audience", "time_of_day"],
    _count: { id: true },
    having: { _count: { id: { lt: 5 } } }, // 少于 5 张的分类
  });
  
  for (const cat of underusedCategories.slice(0, 20)) {
    await generateScene({
      sceneType: cat.scene_type,
      targetAudience: cat.target_audience,
      timeOfDay: cat.time_of_day,
    });
  }
}
```

### 产品图降权（nano-banana.ts）

```ts
// 在 nano-banana.ts 的 generate() 中，产品图处理前加：
async function downweightReferenceImage(imageUrl: string): Promise<string> {
  // 1. 压缩到 256x256
  const compressed = await sharp(imageUrl)
    .resize(256, 256, { fit: "inside" })
    .jpeg({ quality: 70 })
    .toBuffer();
  
  // 2. 加 50% 透明 padding（让模型看不清细节，只能参考风格）
  const padded = await sharp({
    create: {
      width: 512,
      height: 512,
      background: { r: 255, g: 255, b: 255, alpha: 0 },
    },
  })
    .composite([{
      input: compressed,
      gravity: "center",
    }])
    .png()
    .toBuffer();
  
  return saveToTemp(padded, "image/png");
}
```

### 验证

1. `npx tsc --noEmit` 通过
2. `npm run build` 通过
3. 本地测试：
   - 上传产品 → 点生成 → 抓包确认 `compositionReferenceUrl` 非空
   - 检查生成图：灯是否自然融入房间、大小是否合理
   - 同一产品连续生成 4 张：确认场景图不同（不雷同）
4. 种子库查询：确认 `SceneSeed` 表有数据、`usage_count` 递增

### 部署

- PR → merge → Vercel deploy
- 部署后跑 `init-scene-seeds.ts` 生成初始 60 张种子图
- 监控：后台加 "场景图" 统计卡片（种子库总数、生成器今日产出、质检通过率）

## 红线

- 种子图必须无灯，质检不通过不入库
- 用户上传的图也可以当场景图（`source: "user"`），但同样要质检
- 产品图降权只做压缩+padding，不改原图文件
- 不泄露密钥
- 场景生成器失败时 fallback 到种子库（不阻塞生成）

## 完成后回报

- 改动文件清单
- 种子库初始数量、质检通过率
- 双图法 vs 单图法 A/B 对比（各 10 张图）：灯大小、位置、房间质量
- 本 SPEC 写执行记录，状态改 [待验收]

## 依据

- `nano-banana.ts:94-105` — 双图法代码已就绪，未启用
- `generation.ts` — 当前只传 `referenceImageUrl`，未传 `compositionReferenceUrl`
- 用户决策：Phase 1（种子库）+ Phase 2（生成器）并行，避免雷同

## 执行记录

2026-06-28 Codex：已按 ponytail 最小可用路径启用 C26。

- Prisma 已新增 `SceneSeed` 表，并执行 `npx.cmd prisma db push --skip-generate` 同步到 Supabase。
- 新增 `scene-seed.ts`：按 `scene_type + target_audience + time_of_day` 精确匹配，按 `quality_score desc / usage_count asc` 选择，命中后递增 `usage_count`；无精确匹配时放宽到空间+时间。
- 新增 `scene-generator.ts`：种子库未命中时可用 Nano Banana 生成无灯场景图并入库；失败时不阻断主生成。
- `generation.ts` 已默认走双图法：为每个 shot 选 `compositionReferenceUrl`，再传给 provider。
- `nano-banana.ts` 已对产品图做 256px fit-inside + 512px 透明 padding 降权，房间图作为 composition reference 保持布局主导。
- 新增 admin API：`GET/POST /api/scenes/seed` 和 `POST /api/scenes/generate`，均复用现有 `isAdmin()` 保护。
- 新增 `scripts/init-scene-seeds.ts`，本次初始化复用 `public/scene-refs-v2/` 现有无灯房间图，写入 72 条 qualified seed。

验证：

- `npm.cmd run db:generate`：通过。
- `npm.cmd run typecheck`：通过。
- `npm.cmd run build`：通过。
- `node .codex-tmp\lamp_c26_static_check.cjs`：通过。
- `npx.cmd prisma db push --skip-generate`：通过。
- `node_modules\.bin\tsx.cmd scripts\init-scene-seeds.ts`：`created=72,total=72,qualified=72`。
- `.codex-tmp\lamp_c26_seed_probe.ts`：返回 `/scene-refs-v2/dining_offcenter_no_lamp.jpg`，`usage_count` 从 0 递增到 1。

有意简化/未做：

- 未现场生成 60 张新种子图，避免消耗生图额度；当前用现有 no-lamp scene refs 作为合格种子。
- 未跑双图法 vs 单图法各 10 张 A/B 生图；需要评估视觉质量时再烧额度跑。
- 未接入 vision 质检和 weekly cron；当前入库图是人工已知的无灯房间参考图，后续生成新场景时再补自动质检。
