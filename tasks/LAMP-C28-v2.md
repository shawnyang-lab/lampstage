[待执行]

# LAMP-C28-v2 — A/B 生图对比：单图法 vs 双图法（脚本化）

工作根: `C:\Users\boss0\Desktop\05-项目文件夹\网站制作\lamp-saas-mvp`

## 做什么

写一个 tsx 测试脚本，直接调用生产代码生成 prompt 和生图，对比：
- **单图法**：只传 `referenceImageUrl`（产品图），不传 `compositionReferenceUrl`
- **双图法**：传 `referenceImageUrl`（产品图，已降权）+ `compositionReferenceUrl`（房间底图）

## 脚本要求

创建 `scripts/ab-image-test.ts`：

1. 加载生产代码：
   - `decideThreeShots` 和 `buildRoomFirstPrompt` 从 `apps/web/lib/prompt-planner.ts`
   - `selectSceneSeed` 从 `apps/web/lib/scene-seed.ts`
   - `nanoBananaProvider` 从 `apps/web/lib/providers/nano-banana.ts`

2. 选 2 个产品：
   - 90cm 藤编大吊灯（`C:\tmp\lamp-c5-correct-source-three-white-pendants.png` 或你已有的产品图路径）
   - 45cm 小吊灯（再找一张小吊灯产品图）

3. 对每个产品生成 4 个 shot（用 `decideThreeShots`）：
   - scene_type: dining_room / living_room / entryway / bedroom
   - time_of_day: daylight / dusk / daylight / dusk

4. 每个 shot 跑两次：
   - **single**：`nanoBananaProvider.generate({ prompt, referenceImageUrl, aspectRatio: "4_5", jobId: ... })`
   - **dual**：`nanoBananaProvider.generate({ prompt, referenceImageUrl, compositionReferenceUrl: seedUrl, aspectRatio: "4_5", jobId: ... })`

5. 保存图片：
   - `tasks/LAMP-C28-ab-v2/{product}/{shot_index}_{scene_type}_{time_of_day}_{single|dual}.png`
   - 同时保存 metadata JSON：`tasks/LAMP-C28-ab-v2/{product}/meta.json`

6. 生成完成后，用 vision 模型对每个图片打分 1-5：
   - 灯大小合理（1=oversized，5=自然）
   - 灯位置自然（1=强制居中，5=符合场景）
   - 房间质量（1=扭曲，5=真实）
   - 产品保真度（1=不像，5=一致）
   - 整体可用（1=不可用，5=可直接用）

7. 输出 `tasks/LAMP-C28-report-v2.md`：
   - 评分表
   - 平均分对比
   - 结论：是否建议全面切换？

## 运行方式

```bash
cd C:\Users\boss0\Desktop\05-项目文件夹\网站制作\lamp-saas-mvp
npx tsx scripts/ab-image-test.ts
```

## 红线

- 不修改生产代码（`generation.ts`、`nano-banana.ts` 等只读）
- 不 commit/push 测试脚本和图片
- 控制额度：2 产品 × 4 shot × 2 方法 = 16 张图
- 如果某个调用失败，记录错误并继续

## 完成后

- 改 `tasks/LAMP-C28-v2.md` 状态为 [待验收]
- 在 `tasks/LAMP-C28-v2.md` 末尾追加执行记录
- 确保 `tasks/LAMP-C28-report-v2.md` 存在
