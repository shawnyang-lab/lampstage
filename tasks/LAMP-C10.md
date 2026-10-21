[待验收]

# LAMP-C10 — planner 换 DeepSeek-V4-Flash 提速(查改动面 + 小样本实测对比)

> 发布方:Hermes(总控) · 执行方:Codex · 日期:2026-06-21
> 工作根:`C:\Users\boss0\Desktop\05-项目文件夹\网站制作\lamp-saas-mvp`

## 背景
LAMP-C9 确认:planner(prompt-planner.ts,现用 gpt-5.5 经 yunwu)反应太慢,40s 才返回(超时阈值已在 C9 改 60s 兜底)。用户决定试把 planner 模型换成 **DeepSeek-V4-Flash**(更快更便宜,支持 JSON Output,可关思考模式)。
- **关键:DeepSeek 走官方直连**(base url `https://api.deepseek.com`,OpenAI 格式),**不走 yunwu**。生图仍走 yunwu 不变。
- 官方 model id:`deepseek-v4-flash`。支持 JSON Output、Tool Calls、思考模式可切(非思考更快)。价格:输入1元/输出2元 每百万token。
- **DeepSeek 官方 API key 用户已配到 `apps/web/.env.local`**(被 .gitignore 挡住,LAMP-R4 确认安全)。

## ⚠️ 红线
- 本地改+本地实测,**不部署/不merge/不push master**。
- **不回显/不提交 .env.local 里的 DeepSeek key**;不硬编码 key 进代码;key 只从环境变量读。
- 保留 C5/C7/C8/C9 的本地改动(融合段/FORCE_SINGLE_IMAGE/超时60s),不回退。
- 不动生图(仍 yunwu),只动 planner 的模型/调用。
- 环境坑:文件读取偶发 null 截断,遇"损坏"先复核。

## 第一步:查清 planner 调用 + 改动面(先报告再改)
1. 读 `lib/prompt-planner.ts`:planner 现在怎么调 gpt-5.5(经 yunwu)?base url / model id / api key 从哪读 / 用的什么 SDK 或 fetch?
2. 换成 DeepSeek 官方要改哪几处:base url→`https://api.deepseek.com`、model→`deepseek-v4-flash`、key→从 .env.local 读 DeepSeek key(确认环境变量名,用户已配)。
3. **思考模式**:planner 是"按模板填JSON"任务,不需要思考。确认 DeepSeek 调用能否设非思考模式(更快),并采用。
4. JSON 解析:planner 现在怎么解析 gpt-5.5 返回的 4-shot JSON?换 DeepSeek 后(它支持 JSON Output)解析逻辑要不要动?
5. **改动面回报后再动手**(可在执行记录写),避免改错。

## 第二步:小样本实测对比(变量隔离)
- **只换 planner 模型这一个变量**,其它不变(同样灯、同样走单图法 FORCE_SINGLE_IMAGE)。
- 用 2 个灯型(如 `test 灯具/prod_crystal_chandelier.png` + `prod_table_classic.png`)各跑:
  - **A:planner=gpt-5.5(现状)** vs **B:planner=deepseek-v4-flash**
- 测三件事:
  1. **速度**:各自 planner 返回耗时(对比 gpt-5.5 的 ~40s)
  2. **JSON 合法性**:deepseek 返回的 4-shot PromptPlan 能否被现有逻辑正确解析(字段齐全、格式对)
  3. **提示词质量**:deepseek 写的 shot 提示词,质量/丰富度对比 gpt-5.5 有没有明显下降(贴出两边 prompt 对比)
- 可选:同一提示词喂生图出图看最终效果有无差异(省额度,每灯型1张即可)。

## 完成后回报
- 第一步:planner 调用现状 + 换 DeepSeek 改了哪几处。
- 第二步:速度对比(deepseek 快多少)+ JSON 是否合法 + 提示词质量对比 + Codex 判断(deepseek-v4-flash 能否替代 gpt-5.5 做 planner)。
- 在本 SPEC 末尾写"## 执行记录",状态改 [待验收]。
- **用户据此拍板:是否正式把 planner 换成 DeepSeek。**

## 依据
- `tasks/LAMP-C9.md`(planner慢/超时)、`AI_AGENT_HUB/intake/LAMP-R6_提示词链路查清.md`(planner结构)
- DeepSeek 官方文档:模型 `deepseek-v4-flash`,base url `https://api.deepseek.com`(OpenAI格式),支持 JSON Output + 非思考模式
- 代码:`lib/prompt-planner.ts`(planner调用),key 在 `apps/web/.env.local`
## 执行记录

- 状态: [待验收]。
- 调用现状查清:
  - 原 planner 位于 `apps/web/lib/prompt-planner.ts`，用裸 `fetch` 调 `https://yunwu.ai/v1/chat/completions`。
  - 原默认模型: `PROMPT_PLANNER_MODEL || "gpt-5.5"`。
  - 原 key: `YUNWU_API_KEY`。
  - 原 JSON 方式: `response_format: { type: "json_object" }`，返回后 `JSON.parse(stripFence(content))` 再 `normalizePlan` 成 4-shot PromptPlan。
- DeepSeek key 确认:
  - `apps/web/.env.local` 当前没有 DeepSeek 相关变量名。
  - 用户提供的 `C:\Users\boss0\Desktop\04-视频\veo3.1\.env.local` 里存在变量名 `DEEPSEEK_API_KEY`；本次只读取变量名和调用值，未回显 key。
  - 业务代码不硬编码该外部路径；只有 C10 本地对比脚本额外加载它。正式 web 运行需要进程环境里有 `DEEPSEEK_API_KEY`。
- 代码改动:
  - `apps/web/lib/prompt-planner.ts` 增加 provider-aware planner config。
  - 默认保持 yunwu/gpt-5.5，不影响现有路径。
  - 当 `PROMPT_PLANNER_PROVIDER=deepseek` 或 `PROMPT_PLANNER_MODEL` 以 `deepseek-` 开头时，planner 走 DeepSeek 官方直连。
  - DeepSeek endpoint: `https://api.deepseek.com/chat/completions`，可用 `DEEPSEEK_BASE_URL` 或 `DEEPSEEK_ENDPOINT` 覆盖。
  - DeepSeek 默认模型: `deepseek-v4-flash`。
  - DeepSeek key: `DEEPSEEK_API_KEY`。
  - DeepSeek body 保留 `response_format: { type: "json_object" }`，并加入 `thinking: { type: "disabled" }` 关闭思考模式。
  - JSON 解析/normalizePlan 未改；生图 provider 未改，仍走 yunwu。
- TDD/断言验证:
  - RED: `node .codex-tmp\lamp_c10_deepseek_assert.mjs` 先失败于缺少 `https://api.deepseek.com`。
  - GREEN: planner 支持 DeepSeek 后同命令通过 `C10 DeepSeek planner assertion passed`。
  - `node .codex-tmp\lamp_c9_timeout_assert.mjs` 通过，确认 C9 的 60s timeout 保留。
  - `npm.cmd run build` 退出码 0；Next build 完成，只有 webpack cache snapshot warning、Prisma config deprecation warning 和 npm major-version notice。
- 小样本 planner 对比:
  - 脚本: `.codex-tmp/lamp_c10_planner_compare.ts`。
  - 输出目录: `.codex-tmp/lamp-c10-planner-compare/`。
  - 汇总: `.codex-tmp/lamp-c10-planner-compare/summary.json`。
  - 样本: `crystal_chandelier`、`table_classic` 两个灯型；只测 planner，不跑生图以节省额度。
- 速度结果:
  - 水晶吊灯 gpt-5.5/yunwu: 23426ms，DeepSeek-V4-Flash: 12098ms，DeepSeek 约 1.94x 快。
  - 经典台灯 gpt-5.5/yunwu: 24248ms，DeepSeek-V4-Flash: 11370ms，DeepSeek 约 2.13x 快。
  - 平均 gpt-5.5/yunwu: 23837ms；平均 DeepSeek-V4-Flash: 11734ms；DeepSeek 约 2.03x 快，耗时约减少 50.8%。
- JSON 合法性:
  - 4 次调用全部 `ok=true`，均返回 4-shot PromptPlan。
  - 两个模型在两个样本上的 scene 顺序完全一致:
    - 水晶吊灯: `dining_room,living_room,entryway,dining_room`。
    - 经典台灯: `bedside,living_side_table,study,bedside`。
- Prompt 质量对比:
  - 水晶吊灯 gpt prompt 更像资深摄影/室内文案，措辞更精炼；DeepSeek prompt 更直白但包含完整房间、尺度硬约束、无光态、材质保真、wide lens，质量可用。
  - 经典台灯 gpt prompt 的法式卧室氛围更细腻；DeepSeek prompt 的台面位置、尺寸约束、无光态、材质保真更直接清楚，质量未明显下降。
  - 两边都有一个共同问题: prompt 词数普遍超过系统要求的 70-110 words。DeepSeek 没比 gpt 更差，但后续若要严格控词，需要单独压缩系统提示或增加 post-check。
- 代表 prompt 对比:
  - 水晶吊灯 gpt: `Wide-lens view of a modern luxury dining room with a marble table... Keep the exact shape, crystal material, and polished metal colour matching the reference.`
  - 水晶吊灯 DeepSeek: `A bright modern dining room with a large wooden table... The lamp retains its exact crystal and polished metal appearance from the reference, with no color shift.`
  - 经典台灯 gpt: `Wide-lens interior view of a serene French-inspired bedroom with linen bedding... Keep the lamp's exact fabric shade, classic base, and warm finish matching the reference.`
  - 经典台灯 DeepSeek: `A bright, airy bedroom with a wooden bed, white linens, and a small bedside table... The lamp keeps its exact shape, fabric shade, classic base, and warm finish from the reference.`
- Codex 判断: DeepSeek-V4-Flash 可以替代 gpt-5.5 做 planner 的候选，当前小样本里 JSON 合法、场景顺序正确、必需约束完整，速度约 2x。建议下一步若用户拍板，可以把线上/预览环境设置为 `PROMPT_PLANNER_MODEL=deepseek-v4-flash` 并补 `DEEPSEEK_API_KEY`，先灰度观察 ToolCallLog 成功率和最终出图质量。
