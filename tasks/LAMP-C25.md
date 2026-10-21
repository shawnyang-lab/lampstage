[待验收]

# LAMP-C25 — gpt-image-2 edits 接口调研（yunwu.ai 兼容端）

> 发布方:Hermes(总控) · 执行方:Codex · 日期:2026-06-26
> 工作根:`C:\Users\boss0\Desktop\05-项目文件夹\网站制作\lamp-saas-mvp`

## 背景

当前生产用 Gemini 3.1 flash image（单图法），产品图 bias 导致灯 oversized/居中。用户提供的 curl 示例显示 yunwu.ai 支持 OpenAI Images Edits API 格式（`gpt-image-2:stable`）。

需要调研：
1. yunwu.ai 的 `/v1/images/edits` 是否可用
2. 是否支持多张 image（或 mask/reference_image 扩展参数）
3. 产品图保真度（灯的形状/材质是否保留）
4. 与 Gemini 单图法的效果对比

## 任务

### 1. 测试基本通路

用用户提供的 curl 格式（改 `sk-YOUR_TOKEN` 为真实 `YUNWU_API_KEY`），测试：

```bash
curl -s https://yunwu.ai/v1/images/edits \
  -H "Content-Type: application/json" \
  -H "Authorization: Bearer $YUNWU_API_KEY" \
  -d '{
    "model": "gpt-image-2:stable",
    "prompt": "A modern living room with beige sofa and wooden coffee table, soft natural daylight",
    "image": "<base64_of_a_real_room_photo_without_lamp>",
    "n": 1,
    "size": "1024x1024",
    "quality": "auto",
    "background": "auto",
    "moderation": "auto"
  }'
```

- 用一张**真实房间图**（无灯）做底图，base64 编码
- 记录 HTTP 状态码、响应时间、是否返回图片
- 保存返回图片到 `tasks/LAMP-C25-test1-room-only.png`

### 2. 测试产品图编辑（单图 edits）

```bash
curl -s https://yunwu.ai/v1/images/edits \
  -H "Content-Type: application/json" \
  -H "Authorization: Bearer $YUNWU_API_KEY" \
  -d '{
    "model": "gpt-image-2:stable",
    "prompt": "Add a small rattan pendant lamp hanging above the coffee table, matching the reference in material and shape. The lamp should be clearly smaller than the table, not oversized.",
    "image": "<base64_of_same_room_photo>",
    "n": 1,
    "size": "1024x1024"
  }'
```

- 用同一张房间底图，prompt 描述加灯
- 记录：灯是否出现、位置、大小比例、是否 oversized
- 保存图片到 `tasks/LAMP-C25-test2-prompt-lamp.png`

### 3. 测试多图支持（关键）

yunwu.ai 可能对 OpenAI 原生接口做了扩展。测试以下参数组合：

**3a. 尝试 `mask` 参数**（OpenAI 原生支持 mask 指定编辑区域）
```json
{
  "model": "gpt-image-2:stable",
  "image": "<room_base64>",
  "mask": "<mask_base64>",
  "prompt": "Add a rattan pendant lamp in the masked ceiling area"
}
```

**3b. 尝试 `reference_image` 参数**（yunwu 可能扩展）
```json
{
  "model": "gpt-image-2:stable",
  "image": "<room_base64>",
  "reference_image": "<lamp_product_base64>",
  "prompt": "Add the lamp from reference_image hanging above the table"
}
```

**3c. 尝试 `images` 数组**（OpenAI 新多图格式）
```json
{
  "model": "gpt-image-2:stable",
  "prompt": "Image 1 is a room. Image 2 is a lamp. Add the lamp to the room.",
  "image": ["<room_base64>", "<lamp_base64>"]
}
```

记录每个测试的：
- HTTP 状态码（200 = 支持，4xx = 不支持/参数错误）
- 错误信息（如果有）
- 是否返回图片

### 4. 测试产品图保真度（如果 3b 或 3c 成功）

用一张有明显特征的灯（如三头白吊灯、编织藤灯），传产品图作为 reference，看：
- 灯的形状是否保留（三头结构、编织纹理）
- 颜色是否一致
- 材质是否可辨

保存对比图到 `tasks/LAMP-C25-test4-fidelity/`。

### 5. 与 Gemini 对比（如果 edits 可用）

用**同一张房间底图 + 同一盏灯**，分别：
- Gemini 单图法：只传产品图 + prompt 描述房间
- gpt-image-2 edits：传房间底图 + prompt 加灯

对比：
- 灯的大小比例
- 灯的位置（是否居中/hero）
- 房间整体质量
- 产品保真度

写对比报告到 `tasks/LAMP-C25-report.md`。

## 红线

- 只测试，不改生产代码
- 用测试 key 或限额内调用，不刷生产额度
- 不 commit/push 测试图片（可放 `.gitignore`）
- 记录每次调用的 token/成本（如果 yunwu 返回 usage）

## 完成后回报

在 `tasks/LAMP-C25.md` 末尾写 `## 执行记录`：
- 每个测试的 HTTP 状态码、响应时间、是否成功
- 多图支持结论（哪个参数可用）
- 产品保真度评价
- 与 Gemini 对比结论
- 是否建议切换到 gpt-image-2 edits
- 如果建议切换，需要改哪些文件（generation.ts、nano-banana.ts、新增 provider 等）
- 状态改 [待验收]

## 依据

- 用户提供的 curl 示例：`curl https://yunwu.ai/v1/images/edits -H "Authorization: Bearer sk-..." -d '{"model":"gpt-image-2:stable",...}'`
- 当前生产：Gemini 3.1 flash image，单图法，无参考图权重控制
- R3 诊断结论：`gemini-3.1-flash-image` 对产品保真度不够，建议评估 gpt-image-2

## 执行记录

执行时间：2026-06-27 10:53:02 +08:00

测试素材：
- 房间底图：`apps/web/public/scene-refs/living_no_lamp.jpg`
- 灯具参考：`C:\tmp\lamp-c5-correct-source-three-white-pendants.png`
- mask：`tasks/LAMP-C25-mask.png`
- 结果文件：`tasks/LAMP-C25-results.json`
- 报告文件：`tasks/LAMP-C25-report.md`

有效测试轮次（按 SPEC 使用 `YUNWU_API_KEY`）：
- test1_room_only：HTTP 403，4179ms，未返回图片；错误：`该令牌无权访问模型 gpt-image-1`。
- test2_prompt_lamp：HTTP 403，3972ms，未返回图片；错误：`该令牌无权访问模型 gpt-image-1`。
- test3a_mask：HTTP 403，699ms，未返回图片；错误：`该令牌无权访问模型 gpt-image-1`。
- test3b_reference_image：HTTP 403，722ms，未返回图片；错误：`该令牌无权访问模型 gpt-image-1`。
- test3c_image_array：HTTP 403，548ms，未返回图片；错误：`该令牌无权访问模型 gpt-image-1`。
- test3d_image_array_data_url：HTTP 403，470ms，未返回图片；错误：`该令牌无权访问模型 gpt-image-1`。

补充排查：
- 第一轮曾用 `YUNWU_IMAGE_KEY` 跑同一组 JSON edits 请求，6/6 返回 HTTP 503：`分组 优质gemini、官转gemini 下模型 gpt-image-1 无可用渠道（distributor）`。
- 切换为 SPEC 指定的 `YUNWU_API_KEY` 后，错误变为 HTTP 403 无权访问，说明 `/v1/images/edits` 请求已到达 yunwu 路由，但当前 key/分组没有 `gpt-image-1` 渠道或权限。

多图支持结论：
- `mask`、`reference_image`、`image` 数组、data URL 数组均未能进入生成阶段，无法确认参数语义是否支持。
- 所有多图组合在鉴权/渠道层被拦截，未返回图片。

产品保真度与 Gemini 对比：
- edits 没有任何图片返回，无法评价灯形状/材质保真度。
- 因 edits 不可用，未继续消耗额度跑 Gemini 对比图；报告中只保留接口层结论。

是否建议切换：
- 不建议切换到 `gpt-image-2:stable` edits。当前账号/分组无法访问该路由实际映射的 `gpt-image-1`。
- 若后续开通权限后再切换，需要新增一个 gpt-image edits provider，改 `apps/web/lib/generation.ts` 的 provider 选择/编排，新增 provider 文件（可放 `apps/web/lib/providers/gpt-image-edits.ts`），并在日志/环境变量里区分 `gpt-image-2:stable` 与现有 `nano-banana`。

未改内容：
- 未修改生产代码。
- 未 commit / push。
- 未保存任何生成结果图；只生成了 mask、JSON 结果和 Markdown 报告。
