[已完成]

# LAMP-C23 — sanitizer 放宽 oversized：替换为可删除/改写

> 发布方:Hermes(总控) · 执行方:Codex · 日期:2026-06-26
> 工作根:`C:\Users\boss0\Desktop\05-项目文件夹\网站制作\lamp-saas-mvp`
> 改动文件：仅 1 个 — `apps/web/lib/prompt-planner.ts`

## 背景

C22 sanitizer 把 `oversized` 列为硬拒禁止词，导致 C19 复测 1/3 失败（run 3: `shot 3 unsanitizable: forbidden word: "oversized"`）。用户决策：放宽底线，`oversized` 从硬拒改为 sanitizer 可替换/删除。

## 改动

### 修改 `sanitizeShot()` 的禁止词处理

当前（C22 版）：`oversized` 在 `FORBIDDEN` 数组中，出现即返回 `cleaned: null`。

改为：

```ts
const FORBIDDEN = [
  "cm", "%", "frame width", "table depth", "chair seat",
  "scale lock", "hero product", "product catalogue",
  "compact pendant", "statement piece", "scale anchor", "visual center",
  "dominating",
];
// oversized 已移出硬拒列表，改为 sanitizer 处理
```

在 sanitize 逻辑中新增 `oversized` 处理段（放在禁止词检查之后、灯词处理之前）：

```ts
// 处理 oversized：替换为中性描述或直接删除
if (lower.includes("oversized")) {
  // 策略：删除 "oversized" 及前面可能的冠词，保留句子其余部分
  cleaned = cleaned.replace(/\b(an?\s+)?oversized\b/gi, "");
  // 清理双空格
  cleaned = cleaned.replace(/\s{2,}/g, " ").trim();
  actions.push("replaced 'oversized' with neutral wording");
}
```

### 不动其他逻辑

- 其他禁止词（cm/%/hero product 等）仍硬拒
- 非末句灯词替换为 `ceiling detail` 不动
- 70-79 词补中性房间细节句不动
- 单次 planner 调用不动

## 验证

- `npx tsc --noEmit` 通过
- `npm run build` 通过
- 本地 dev server 调 `/api/generation/plan` 3 轮：
  - 确认 run 3 原 `oversized` 失败样本现在通过
  - 确认后台日志显示 `replaced 'oversized'...` 而非 `unsanitizable`
  - 确认 3/3 通过

## 红线

- 只改 `prompt-planner.ts` 的 `sanitizeShot()` 函数
- 不动 system prompt
- 不动 Prisma / route.ts / 前端
- 不 commit / push

## 完成后回报

- 改了什么文件、哪些行
- C19 复测 3 轮结果
- 本 SPEC 写执行记录，状态改 [待验收]

## 依据

- C22 执行记录：`shot 3 unsanitizable: forbidden word: "oversized"`
- 用户决策：放宽 oversized 为 sanitizer 可处理

## 执行记录

执行时间：2026-06-26 17:54:20 +08:00

完成内容：
- 仅修改 `apps/web/lib/prompt-planner.ts` 的 `sanitizeShot()` 周边逻辑：将 `oversized` 从硬拒 `FORBIDDEN_PROMPT_PATTERNS` 移除，并在禁止词检查后、灯词处理前删除 `oversized` 及可选冠词。
- 保留其他硬拒词、非末句灯词替换、70-79 words 补句、单次 planner 调用逻辑不变。
- 未修改 system prompt / Prisma / route.ts / 前端；未 commit / push。

验证结果：
- RED 探针：修改前 `oversized remains hard forbidden`，符合预期失败。
- GREEN 探针：修改后 `oversized sanitizer check passed`。
- `npm.cmd run typecheck`：通过。
- `npm.cmd run build`：通过。
- 确定性 oversized probe：通过；mock planner 返回含 `oversized bloom` 的 prompt，最终输出已删除 `oversized`，保留最后一句灯具描述。
- C19 真实端到端复测 3 轮已覆盖写入 `tasks/LAMP-C19-test-result.json`，`rerun_after=LAMP-C23`。

C19 复测结论：
- 最终合格 plan 返回率：1/3。
- run 1：失败，`shot 0 unsanitizable: only 64 words after sanitize (need ≥80)`。
- run 2：失败，`shot 2 unsanitizable: only 4 sentences after sanitize (need ≥5)`。
- run 3：通过，日志 `sanitized: shot 3: removed lamp wording from 1 mid-prompt sentence(s)`。
- 本轮未复现 C22 的 `oversized` 随机失败；确定性 probe 已确认 `oversized` 不再硬拒。剩余真实复测失败来自旧词数/句数规则，非 C23 指定改动范围。
