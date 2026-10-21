[待执行]

# LAMP-C28-short — A/B 生图对比：单图法 vs 双图法

工作根: `C:\Users\boss0\Desktop\05-项目文件夹\网站制作\lamp-saas-mvp`

## 做什么

对比两种生图方式，各生成 4 张图：

**单图法**：`nanoBananaProvider.generate({ prompt, referenceImageUrl: productImageUrl })` 不传 `compositionReferenceUrl`。
**双图法**：`nanoBananaProvider.generate({ prompt, referenceImageUrl: productImageUrl, compositionReferenceUrl: sceneSeed.image_url })` 用 C26 种子库。

## 步骤

1. 选 2 个产品：
   - 90cm 藤编大吊灯（C19 测试产品）
   - 45cm 小吊灯（补充）

2. 临时改 `apps/web/lib/generation.ts`：注释掉 `compositionReferenceUrl` 传参，跑单图法 4 张。
   - 保存到 `tasks/LAMP-C28-ab/single/`

3. 恢复 `compositionReferenceUrl` 传参，跑双图法 4 张（同 prompt、同 scene_type/time_of_day）。
   - 保存到 `tasks/LAMP-C28-ab/dual/`

4. 对每个 shot 打分 1-5：
   - 灯大小合理（1=oversized，5=自然）
   - 灯位置自然（1=强制居中，5=符合场景）
   - 房间质量（1=扭曲，5=真实）
   - 产品保真度（1=不像，5=一致）
   - 整体可用（1=不可用，5=可直接用）

5. 写 `tasks/LAMP-C28-report.md`：
   - 评分表
   - 平均分对比
   - 结论：是否建议全面切换？

## 红线

- 只改 `generation.ts` 的注释/取消注释
- 测试完必须恢复双图法
- 不 commit/push
- 控制额度：2 产品 × 4 shot × 2 方法 = 16 张图

## 完成后

- 改 `tasks/LAMP-C28.md` 状态为 [待验收]
- 在 `tasks/LAMP-C28.md` 末尾追加执行记录
