[已完成]

# LAMP-C19 — 端到端测试 C17 场景融合策略

> 发布方:Hermes(总控) · 执行方:Codex · 日期:2026-06-24
> 工作根:`C:\Users\boss0\Desktop\05-项目文件夹\网站制作\lamp-saas-mvp`
> 前置：C17 PR #6 已合并，场景融合优先策略已上线

## 背景

C17 把生图策略从"强尺寸锁定"改为"场景融合优先"——尺寸数据只用于 planner 内部选房间/家具/摄影机距离，不写进最终 prompt。现在需要真实跑一张图，验证这个策略是否解决了尺寸失真问题。

## 任务

### 1. 准备测试样本

用 C16 已验证的真实识图样本（shade_diameter_cm=90, fixture_height_cm=95, cord_or_chain_drop_cm=40, scale_band=large）。

### 2. 调 generation/plan API

POST `/api/generation/plan` 生成 PromptPlan。

请求体：
```json
{
  "styleId": "modern-minimal",
  "roomType": "living-room",
  "uploadedImageId": "test-large-pendant",
  "lampProfile": {
    "shade_diameter_cm": 90,
    "fixture_height_cm": 95,
    "cord_or_chain_drop_cm": 40,
    "scale_band": "large"
  }
}
```

### 3. 检查 planner 产出

- 确认返回的 `prompt` 字段**不含** cm / % / frame-width / chair-seat / scale-band
- 确认灯只在 prompt 最后一句提到一次
- 确认 room 描述占 80% 以上
- 把完整 PromptPlan JSON 保存到 `tasks/LAMP-C19-test-result.json`

### 4. 调生图 API（可选，如果用户后续要求）

如果用户要求看实际生图效果：
- 用 PromptPlan 调 `/api/generation/create` 生 1 张图
- 下载图片，检查灯的视觉比例是否自然（不 oversized，不 hero-product）
- 把图片路径写到 `tasks/LAMP-C19-test-result.json`

### 5. 写执行记录

在 `tasks/LAMP-C19.md` 末尾追加 `## 执行记录`

## 红线

- 只读/写 API，不改动代码
- 不 commit/push
- 测试数据用 mock 或已有样本，不创建真实用户数据

## 依据

- C17 策略：场景融合优先，尺寸不写进 prompt
- C16 数据链：识图产出 → Prisma → plan route → planner

## 执行记录

执行时间：2026-06-24 19:59:45 +08:00

完成内容：
- 启动本地 dev server：`http://127.0.0.1:3019`，仅对该进程注入 `PROMPT_PLANNER_ENABLED=true`、`PROMPT_PLANNER_MODEL=deepseek-v4-flash`、`PROMPT_PLANNER_TIMEOUT_MS=60000`，未写入 env 文件。
- 使用 mock 测试账号通过 auth API 登录。
- 通过 `/api/uploads` 上传 C16 已用水晶吊灯样本图。
- 通过 `PATCH /api/uploads/[id]/profile` 写入 C19 指定的大号吊灯档案：`shade_diameter_cm=90`、`fixture_height_cm=95`、`cord_or_chain_drop_cm=40`、`scale_band=large`。
- 通过 `POST /api/generation/plan` 调用 planner，返回 `{ ok: true, planned: true }`。
- 已从本地数据库读取该 mock asset 的完整 `planned_shots`，保存到 `tasks/LAMP-C19-test-result.json`。
- 未调用 `/api/generation/create`，未消耗生图额度；未改业务代码，未 commit / push。

验证结果：
- `tasks/LAMP-C19-test-result.json` 已包含完整 PromptPlan、样本档案、API 请求信息和逐 shot 检查结果。
- 4 条 prompt 均不含 `cm` / `%` / `frame-width` / `chair-seat` / `scale-band`。
- shot 0 / shot 1：灯只在最后一句提到一次。
- shot 2：前文出现 `pendant in the upper volume`，违反“灯只在最后一句提到一次”的严格要求。
- shot 3：前文出现 `fixture softly illuminates`，违反“灯只在最后一句提到一次”的严格要求。
- 按词数估算，room 描述占比约 66%–71%；按句子结构看为 4/5 句。若严格按词数 80% 判定，本轮未完全达标。

需用户拍板：
- C17 策略已解决尺寸数字泄漏问题，但未完全满足“灯只在最后一句提到一次”和“room 80%+”的严格验收口径。建议后续单开 C20 修 planner system prompt / validation 约束，或明确 room 占比按句子还是按词数验收。

## C20 后复测记录

复测时间：2026-06-25 18:53:59 +08:00

复测内容：
- C20 修改 `SYSTEM_PROMPT` 后，重新启动本地 dev server，并重跑 C19 的 mock 登录 → 上传 C16 水晶吊灯样本 → PATCH 大号吊灯档案 → `POST /api/generation/plan` 全链路。
- 新结果已覆盖写入 `tasks/LAMP-C19-test-result.json`，`rerun_after` 标记为 `LAMP-C20`。
- API 返回 `{ ok: true, planned: true }`，未调用 `/api/generation/create`，未消耗生图额度。

复测结论：
- 4 条 prompt 均不含 `cm` / `%` / `frame-width` / `chair-seat` / `scale-band`，尺寸控制语言未泄漏。
- shot 0：88 words，5 sentences，灯具词只在最后一句，room share 0.818；因少于 7 句且 lamp line 16 words，严格校验未通过。
- shot 1：87 words，5 sentences，灯具词只在最后一句，room share 0.828；因少于 7 句，严格校验未通过。
- shot 2：87 words，5 sentences，灯具词只在最后一句，room share 0.793，lamp line 18 words；严格校验未通过。
- shot 3：97 words，5 sentences，room share 0.835，但前文仍出现 `fixture` / `lamp`；严格校验未通过。
- 总结：C20 提示词收紧后有改善，但真实 planner 仍未完全服从 7 句与灯具词唯一规则。

## C21 后复测记录

复测时间：2026-06-26 12:30:37 +08:00

复测内容：
- C21 在 `planImagePrompts()` 返回前加入代码层硬校验 + 最多 1 次 planner 重试后，重新启动本地 dev server：`http://127.0.0.1:3021`。
- 复用 C19 已有 mock asset：`cmqtdvngq0007jgt4gqx1wstk`，写回 C19 指定的大号吊灯档案：`shade_diameter_cm=90`、`fixture_height_cm=95`、`cord_or_chain_drop_cm=40`、`scale_band=large`。
- 连续 3 次调用 `POST /api/generation/plan`，每轮开始前清空该 asset 的 `planned_shots`，避免读取历史成功结果。
- 新结果已覆盖写入 `tasks/LAMP-C19-test-result.json`，`rerun_after` 标记为 `LAMP-C21`。
- 未调用 `/api/generation/create`，未消耗生图额度；未 commit / push。

复测结论：
- 3/3 轮 API 均返回 `{ ok: true, planned: false, reason: "planner_failed" }`。
- 首次通过率：0/3。
- 重试后通过率：0/3。
- 最终合格 plan 返回率：0/3。
- run 1 失败原因：多条 shot 仍出现灯具词多次，shot 3 还出现 `oversized`。
- run 2 失败原因：shot 3 灯具词出现 2 次。
- run 3 失败原因：shot 1 / shot 3 灯具词出现 2 次。
- 总结：C21 已阻止不合格 PromptPlan 写入和返回，尺寸/灯词等严格规则从“验收发现问题”变成“后端直接拦截”。但在当前 1 次重试预算下，真实 planner 的可返回通过率仍为 0%，需要后续拍板是放宽规则、增加重试，还是增加代码层后处理重写器。

## C22 后复测记录

复测时间：2026-06-26 14:34:51 +08:00

复测内容：
- C22 将 `planImagePrompts()` 改为单次 planner 调用 + sanitizer 后处理：非末句灯具词替换为 `ceiling detail`，70-79 words 的可救 prompt 补一条中性房间细节句；禁止词仍硬拒。
- 重新启动本地 dev server：`http://127.0.0.1:3022`。
- 复用 C19 mock asset：`cmqtdvngq0007jgt4gqx1wstk`，每轮开始前清空 `planned_shots`，并写回 C19 指定的大号吊灯档案。
- 连续 3 次调用 `POST /api/generation/plan`，结果覆盖写入 `tasks/LAMP-C19-test-result.json`，`rerun_after` 标记为 `LAMP-C22`。
- 未调用 `/api/generation/create`，未消耗生图额度；未 commit / push。

复测结论：
- sanitizer 触发率：2/3。
- 最终合格 plan 返回率：2/3。
- run 1：API 返回 `{ ok: true, planned: true }`；日志 `sanitized: shot 1: added neutral room detail sentence to reach minimum length | shot 2: added neutral room detail sentence to reach minimum length`；4 条 prompt 全绿。
- run 2：API 返回 `{ ok: true, planned: true }`；日志 `sanitized: shot 3: removed lamp wording from 1 mid-prompt sentence(s)`；4 条 prompt 全绿。
- run 3：API 返回 `{ ok: true, planned: false, reason: "planner_failed" }`；失败原因 `shot 3 unsanitizable: forbidden word: "oversized"`。
- 总结：C22 把 C21 的 0/3 提升到 2/3；剩余失败来自 SPEC 明确硬拒的禁止词 `oversized`，不是中段灯词或词数不足问题。

## C23 后复测记录

复测时间：2026-06-26 17:54:20 +08:00

复测内容：
- C23 将 `oversized` 从 sanitizer 硬拒词移出，改为在 `sanitizeShot()` 内删除并记录 `replaced 'oversized' with neutral wording`。
- 重新启动本地 dev server：`http://127.0.0.1:3023`。
- 复用 C19 mock asset：`cmqtdvngq0007jgt4gqx1wstk`，每轮开始前清空 `planned_shots`，并写回 C19 指定的大号吊灯档案。
- 连续 3 次调用 `POST /api/generation/plan`，结果覆盖写入 `tasks/LAMP-C19-test-result.json`，`rerun_after` 标记为 `LAMP-C23`。
- 另跑确定性 oversized probe，mock planner 返回含 `oversized` 的 prompt，确认 sanitizer 输出已删除该词。
- 未调用 `/api/generation/create`，未消耗生图额度；未 commit / push。

复测结论：
- sanitizer 触发率：1/3。
- 最终合格 plan 返回率：1/3。
- run 1：API 返回 `{ ok: true, planned: false, reason: "planner_failed" }`；失败原因 `shot 0 unsanitizable: only 64 words after sanitize (need ≥80)`。
- run 2：API 返回 `{ ok: true, planned: false, reason: "planner_failed" }`；失败原因 `shot 2 unsanitizable: only 4 sentences after sanitize (need ≥5)`。
- run 3：API 返回 `{ ok: true, planned: true }`；日志 `sanitized: shot 3: removed lamp wording from 1 mid-prompt sentence(s)`；4 条 prompt 全绿。
- 本轮真实 planner 未复现 `oversized` 随机失败；确定性 probe 已确认 `oversized` 会被 sanitizer 删除而非硬拒。
- 总结：C23 的 `oversized` 单点放宽已生效，但 C19 真实 3 轮未达 3/3，剩余失败来自词数/句子数旧规则。
