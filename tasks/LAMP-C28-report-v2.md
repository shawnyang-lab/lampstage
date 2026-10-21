# LAMP-C28-v2 A/B 生图对比报告：单图法 vs 双图法

生成时间：2026/6/30 15:50:32
测试维度：2 产品 × 4 shot × 2 方法 = 16 张图
模型：gemini-3.1-flash-image
vision 评分模型：gpt-4o-mini

## 90cm 藤编大吊灯

产品图：C:\tmp\lamp-c5-correct-source-three-white-pendants.png

### 评分表

| shot | 方法 | 大小合理 | 位置自然 | 房间质量 | 产品保真 | 整体可用 | 平均分 | 文件 |
|------|------|----------|----------|----------|----------|----------|--------|------|
0_dining_room_daylight | single | - | - | - | - | - | - | ERROR: nano-banana exception: AggregateError
0_dining_room_daylight | dual | - | - | - | - | - | - | ERROR: nano-banana exception: AggregateError
1_living_room_dusk | single | - | - | - | - | - | - | ERROR: nano-banana exception: AggregateError
1_living_room_dusk | dual | - | - | - | - | - | - | ERROR: nano-banana exception: AggregateError
2_entryway_daylight | single | - | - | - | - | - | - | ERROR: nano-banana exception: AggregateError
2_entryway_daylight | dual | - | - | - | - | - | - | ERROR: nano-banana exception: AggregateError
3_bedroom_dusk | single | - | - | - | - | - | - | ERROR: nano-banana exception: AggregateError
3_bedroom_dusk | dual | - | - | - | - | - | - | ERROR: nano-banana exception: AggregateError

### 平均分对比

| 方法 | 大小合理 | 位置自然 | 房间质量 | 产品保真 | 整体可用 |
|------|----------|----------|----------|----------|----------|
| 单图法 | - | - | - | - | - |
| 双图法 | - | - | - | - | - |

## 45cm 小吊灯

产品图：C:\tmp\lamp-c5-source-three-head-white-pendant.png

### 评分表

| shot | 方法 | 大小合理 | 位置自然 | 房间质量 | 产品保真 | 整体可用 | 平均分 | 文件 |
|------|------|----------|----------|----------|----------|----------|--------|------|
0_dining_room_daylight | single | - | - | - | - | - | - | ERROR: nano-banana exception: AggregateError
0_dining_room_daylight | dual | - | - | - | - | - | - | ERROR: nano-banana exception: AggregateError
1_living_room_dusk | single | - | - | - | - | - | - | ERROR: nano-banana exception: AggregateError
1_living_room_dusk | dual | - | - | - | - | - | - | ERROR: nano-banana exception: AggregateError
2_entryway_daylight | single | - | - | - | - | - | - | ERROR: nano-banana exception: AggregateError
2_entryway_daylight | dual | - | - | - | - | - | - | ERROR: nano-banana exception: AggregateError
3_bedroom_dusk | single | - | - | - | - | - | - | ERROR: nano-banana exception: AggregateError
3_bedroom_dusk | dual | - | - | - | - | - | - | ERROR: nano-banana exception: AggregateError

### 平均分对比

| 方法 | 大小合理 | 位置自然 | 房间质量 | 产品保真 | 整体可用 |
|------|----------|----------|----------|----------|----------|
| 单图法 | - | - | - | - | - |
| 双图法 | - | - | - | - | - |

## 全局汇总

| 方法 | 大小合理 | 位置自然 | 房间质量 | 产品保真 | 整体可用 |
|------|----------|----------|----------|----------|----------|
| 单图法 | - | - | - | - | - |
| 双图法 | - | - | - | - | - |

## 结论

评分数据不完整，无法给出明确结论。请检查 vision 评分是否成功以及图片是否全部生成。

## 失败记录

- 90cm 藤编大吊灯 0_dining_room single: nano-banana exception: AggregateError
- 90cm 藤编大吊灯 0_dining_room dual: nano-banana exception: AggregateError
- 90cm 藤编大吊灯 1_living_room single: nano-banana exception: AggregateError
- 90cm 藤编大吊灯 1_living_room dual: nano-banana exception: AggregateError
- 90cm 藤编大吊灯 2_entryway single: nano-banana exception: AggregateError
- 90cm 藤编大吊灯 2_entryway dual: nano-banana exception: AggregateError
- 90cm 藤编大吊灯 3_bedroom single: nano-banana exception: AggregateError
- 90cm 藤编大吊灯 3_bedroom dual: nano-banana exception: AggregateError
- 45cm 小吊灯 0_dining_room single: nano-banana exception: AggregateError
- 45cm 小吊灯 0_dining_room dual: nano-banana exception: AggregateError
- 45cm 小吊灯 1_living_room single: nano-banana exception: AggregateError
- 45cm 小吊灯 1_living_room dual: nano-banana exception: AggregateError
- 45cm 小吊灯 2_entryway single: nano-banana exception: AggregateError
- 45cm 小吊灯 2_entryway dual: nano-banana exception: AggregateError
- 45cm 小吊灯 3_bedroom single: nano-banana exception: AggregateError
- 45cm 小吊灯 3_bedroom dual: nano-banana exception: AggregateError
