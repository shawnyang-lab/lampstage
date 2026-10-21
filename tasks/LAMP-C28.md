[待执行]

# LAMP-C28 — A/B 生图对比：单图法 vs 双图法

> 发布方:Hermes(总控) · 执行方:Codex · 日期:2026-06-28
> 工作根:`C:\Users\boss0\Desktop\05-项目文件夹\网站制作\lamp-saas-mvp`
> 改动文件：无（纯测试，不改代码）

## 背景

C26/C27 已启用双图法（种子库 + 场景生成器 + 产品图降权），但从未验证实际生图效果。需要 A/B 对比：
- **单图法**：只传产品图 + prompt 描述房间（当前生产逻辑，但本地已改 generation.ts 为双图法，需临时切回）
- **双图法**：传房间底图（compositionReferenceUrl）+ 产品图降权（256px + padding）

对比维度：灯大小比例、灯位置（是否居中/hero）、房间质量、产品保真度。

## 任务

### 1. 准备测试产品

选 2-3 个不同尺寸/风格的灯具：
- 小：30cm 藤编吊灯（C19 测试用的 90cm 大吊灯也可以，但大小都要测）
- 中：60cm 布艺吊灯
- 大：90cm 金属枝形吊灯

上传产品图，获取 `productImageUrl`。

### 2. 单图法测试（临时切回）

修改 `generation.ts` 临时注释掉 `compositionReferenceUrl` 传参：

```ts
// 临时单图法
const result = await nanoBananaProvider.generate({
  prompt: shot.prompt,
  referenceImageUrl: productImageUrl,
  // compositionReferenceUrl: undefined, // 注释掉双图法
  aspectRatio: job.aspect_ratio,
  jobId: job.id,
});
```

每个产品生成 4 张图（不同 scene_type/time_of_day）。

记录：
- 生成时间
- 灯大小比例（目测：灯占画面高度/宽度的 %）
- 灯位置（居中/偏左/偏右/只在画面边缘）
- 房间质量（家具是否合理、光线是否自然）
- 产品保真度（灯的形状/材质是否保留）

保存图片到 `tasks/LAMP-C28-ab/single/`。

### 3. 双图法测试（恢复 C26 逻辑）

恢复 `generation.ts` 的 `compositionReferenceUrl` 传参：

```ts
const sceneSeed = await selectSceneSeed({
  sceneType: shot.scene_type,
  targetAudience: profile.target_audience,
  timeOfDay: shot.time_of_day,
});
const compositionUrl = sceneSeed?.image_url ?? await generateScene({...});

const result = await nanoBananaProvider.generate({
  prompt: shot.prompt,
  referenceImageUrl: productImageUrl, // 已降权（256px + padding）
  compositionReferenceUrl: compositionUrl, // 房间底图
  aspectRatio: job.aspect_ratio,
  jobId: job.id,
});
```

同产品、同 prompt、同 4 个 scene_type/time_of_day 组合，生成 4 张图。

记录同样维度。

保存图片到 `tasks/LAMP-C28-ab/dual/`。

### 4. 量化对比

对每个产品、每个 shot，打分（1-5）：

| 维度 | 单图法 | 双图法 | 说明 |
|------|--------|--------|------|
| 灯大小合理 | 1-5 | 1-5 | 1=oversized/hero，5=自然融入 |
| 灯位置自然 | 1-5 | 1-5 | 1=强制居中，5=符合场景逻辑 |
| 房间质量 | 1-5 | 1-5 | 1=扭曲/不合理，5=真实室内设计 |
| 产品保真度 | 1-5 | 1-5 | 1=完全不像原产品，5=材质形状一致 |
| 整体可用 | 1-5 | 1-5 | 综合评分 |

计算平均分，写对比表。

### 5. 写报告

`tasks/LAMP-C28-report.md`：

```markdown
# LAMP-C28 A/B 报告 — 单图法 vs 双图法

## 测试产品
- 产品1：90cm 藤编大吊灯（C19 测试产品）
- 产品2：45cm 布艺小吊灯（补充）
- 产品3：120cm 金属枝形灯（补充）

## 量化评分
| 产品 | shot | 单图法-大小 | 单图法-位置 | 单图法-房间 | 单图法-保真 | 单图法-可用 | 双图法-大小 | 双图法-位置 | 双图法-房间 | 双图法-保真 | 双图法-可用 |
|------|------|------------|------------|------------|------------|------------|------------|------------|------------|------------|------------|
| ... | ... | ... | ... | ... | ... | ... | ... | ... | ... | ... | ... |

## 平均分
| 维度 | 单图法 | 双图法 | 改善幅度 |
|------|--------|--------|----------|
| 灯大小合理 | x.xx | x.xx | +x.xx |
| ... | ... | ... | ... |

## 结论
- 双图法是否显著改善灯大小/位置？
- 产品保真度是否下降？（产品图降权 256px 可能损失细节）
- 房间质量是否提升？（有底图锚定）
- 是否建议全面切换？
- 如果切换，是否需要调整产品图降权参数（256px → 384px？padding 比例？）
```

### 6. 恢复代码

测试完成后，确认 `generation.ts` 恢复为双图法逻辑（C26 状态）。

## 红线

- 只改 `generation.ts` 的注释/取消注释，不改其他文件
- 测试完成后必须恢复双图法代码
- 不 commit/push 测试代码改动
- 控制额度：2-3 产品 × 4 shot × 2 方法 = 16-24 张图，不超预算

## 完成后回报

- 对比图片（保存到 `tasks/LAMP-C28-ab/`）
- 量化评分表
- 结论：是否建议全面切换？
- 本 SPEC 写执行记录，状态改 [待验收]

## 依据

- C26 执行记录：双图法代码已启用，但未验证实际生图效果
- `nano-banana.ts`：产品图降权（256px + 512px padding）
- `generation.ts`：compositionReferenceUrl 传参逻辑
