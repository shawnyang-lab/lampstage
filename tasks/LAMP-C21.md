[已完成]

# LAMP-C21 — 后端硬校验 + 重试（prompt 产出后代码层把关）

> 发布方:Hermes(总控) · 执行方:Codex · 日期:2026-06-25
> 工作根:`C:\Users\boss0\Desktop\05-项目文件夹\网站制作\lamp-saas-mvp`
> 改动文件：`apps/web/lib/prompt-planner.ts`

## 背景

C20 把 system prompt 的 VALIDATION 改到极限了，但 C19 复测证实：真实 planner 还是做不到 7 句、灯句 ≤15 词、灯只一次。prompt 工程有天花板——LLM 不 100% 服从自然语言规则。

C21 不再磨 prompt，在 `planImagePrompts()` 返回前加**代码层硬校验 + 自动重试**。不通过就不返回。

## 任务

### 1. 写 `validateShot()` 函数

在 `prompt-planner.ts` 中，`planImagePrompts()` 上方新增：

```ts
const LAMP_WORDS = [
  "pendant", "fixture", "lamp", "chandelier", "luminaire",
  "lighting fixture", "light fixture", "sconce",
];

type ShotValidation = {
  pass: boolean;
  issues: string[];
};

function validateShot(prompt: string): ShotValidation {
  const issues: string[] = [];
  const lower = prompt.toLowerCase();

  // Rule A: 禁止词
  const forbidden = [
    "cm", "%", "frame width", "table depth", "chair seat",
    "scale lock", "hero product", "product catalogue", "oversized",
    "compact pendant", "statement piece", "scale anchor", "visual center",
    "dominating",
  ];
  for (const w of forbidden) {
    if (lower.includes(w)) issues.push(`forbidden word: "${w}"`);
  }

  // Rule B: 灯词只出现一次，且只在最后一句
  const sentences = prompt.split(/[.!?]\s+/).filter((s) => s.trim().length > 0);
  const lampCounts: number[] = [];
  for (let i = 0; i < sentences.length; i++) {
    let count = 0;
    for (const lw of LAMP_WORDS) {
      const re = new RegExp(`\\b${lw.replace(/\s+/, "\\s+")}\\b`, "i");
      const matches = sentences[i].match(re);
      if (matches) count += matches.length;
    }
    if (count > 0) lampCounts.push(i);
  }
  const totalLampHits = lampCounts.length;
  if (totalLampHits !== 1) {
    issues.push(`lamp words found in ${totalLampHits} sentences (must be exactly 1)`);
  } else if (lampCounts[0] !== sentences.length - 1) {
    issues.push("lamp not only in final sentence");
  }

  // Rule C: 至少 6 句（放宽 7→6，planner 实测能到 5，加一句合理）
  if (sentences.length < 6) {
    issues.push(`only ${sentences.length} sentences (need ≥6)`);
  }

  // Rule D: 总词数 ≥ 85
  const wordCount = prompt.split(/\s+/).filter((w) => w.length > 0).length;
  if (wordCount < 85) {
    issues.push(`only ${wordCount} words (need ≥85)`);
  }

  return { pass: issues.length === 0, issues };
}
```

### 2. 改写 `planImagePrompts()` — 加重试循环

在 planner 成功解析出 `plan` 后、`logToolCall` 之前，插入校验 + 重试：

```ts
// --- 硬校验 + 重试（最多 2 次 planner 调用） ---
const MAX_RETRIES = 1; // 总共最多 2 次 planner 调用
let retry = 0;
let finalPlan: PromptPlan | null = null;
let lastIssues: string[] = [];

while (retry <= MAX_RETRIES && !finalPlan) {
  const allIssues: string[] = [];
  for (let i = 0; i < plan.shots.length; i++) {
    const v = validateShot(plan.shots[i].prompt);
    if (!v.pass) {
      allIssues.push(`shot ${i}: ${v.issues.join("; ")}`);
    }
  }
  
  if (allIssues.length === 0) {
    finalPlan = plan;
    break;
  }
  
  lastIssues = allIssues;
  retry++;
  
  if (retry <= MAX_RETRIES) {
    // 重试：重新调 planner，user 消息加一句强调
    const retryBody = {
      ...body,
      messages: [
        ...body.messages.slice(0, -1),
        {
          role: "user",
          content: userText + "\n\nIMPORTANT: Your previous output was rejected by validation. Write longer room descriptions (≥6 sentences, ≥85 words total). Mention the lamp EXACTLY ONCE, ONLY in the final sentence. Each room/furniture/lighting detail should get its own sentence.",
        },
      ],
    };
    // ... 重新 fetch + parse，得到新 plan ...
    // （实现时复用现有 fetch→parse 逻辑，只是 body 换成 retryBody）
  }
}

if (!finalPlan) {
  void logToolCall({
    tool: "prompt_planner",
    model: planner.model,
    status: "failed",
    httpStatus: res.status,
    durationMs: Date.now() - startedAt,
    error: `validation failed after ${retry} retries: ${lastIssues.join(" | ")}`,
  });
  return null;
}

// 用 finalPlan 替代 plan
plan = finalPlan;
```

**重试时的 user message 变化**：在原 `userText` 后追加一句强调指令（见上面代码），触发 planner 产出更长、更守规的 prompt。

### 3. 修改 logToolCall（成功时）

成功时把重试次数写进日志：

```ts
void logToolCall({
  tool: "prompt_planner",
  model: planner.model,
  status: "ok",
  httpStatus: res.status,
  durationMs: Date.now() - startedAt,
  resultJson: JSON.stringify(plan),
  error: retry > 0 ? `passed after ${retry} retry(s)` : null, // 写入 error 字段供后台看
});
```

### 4. 保留 gpt-5.5 兼容

`getPlannerConfig()` 和现有 fetch/parse 逻辑不动——重试逻辑是包在现有的成功解析后加的。

## 验证

- `npx tsc --noEmit` 通过
- `npm run build` 通过
- 本地启动 dev server，调一次 `/api/generation/plan`：
  - 确认 planner 返回成功
  - 确认日志中 `error` 字段显示重试次数（首次即通过应为 null/0，重试后通过应显示 "passed after 1 retry(s)"）
  - 重试用尽仍失败时，API 返回 `{ ok: true, planned: false, reason: "planner_failed" }`

## 红线

- 只改 `prompt-planner.ts`
- 不动 system prompt
- 不动 Prisma / route.ts / 前端
- 不 commit / push

## 完成后回报

- 改了什么文件、哪些行
- 实测结果：跑 3 次 planner，统计首次通过率 + 重试后通过率
- 本 SPEC 写执行记录，状态改 [待验收]

## 依据

- C19 复测结果：C20 prompt 收紧了但 planner 仍 0/4 全绿（词数不足、灯多次）
- 用户判断：做后端 validator + retry，不再只磨 system prompt

## 执行记录

执行时间：2026-06-26 12:30:37 +08:00

完成内容：
- 在 `apps/web/lib/prompt-planner.ts` 增加 prompt 产出后的代码层硬校验：禁止尺寸/构图控制词、灯具词全 prompt 仅一次且只在末句、至少 6 句、至少 85 words。
- 抽出 `requestPromptPlan()` 复用原有 fetch -> parse -> normalize 流程，并在 `planImagePrompts()` 内加入最多 1 次自动重试。
- 重试时保留原 planner config/provider 逻辑，仅在 user message 追加更强约束；未改 Prisma、route、前端，未 commit / push。
- 修正重试计数日志：两次 planner 调用失败时记录 `validation failed after 1 retries`，第二次通过时记录 `passed after 1 retry(s)`。

验证结果：
- `npm.cmd run typecheck` 通过。
- `npm.cmd run build` 通过。
- 本地 mock 红绿检查：两次无效 planner 输出时，实际调用 2 次并返回 `null`，失败日志为 `validation failed after 1 retries`。
- 本地 mock 成功路径：首次无效、重试有效时，`planImagePrompts()` 返回 valid plan，实际调用 2 次。
- 本地 dev server：`http://127.0.0.1:3021`，仅对该进程启用 `PROMPT_PLANNER_ENABLED=true`、`PROMPT_PLANNER_MODEL=deepseek-v4-flash`、`PROMPT_PLANNER_TIMEOUT_MS=60000`。
- C19 样本真实 API 三轮复测已覆盖写入 `tasks/LAMP-C19-test-result.json`，`rerun_after` 标记为 `LAMP-C21`。

三轮 planner 实测通过率：
- 首次通过率：0/3。
- 重试后通过率：0/3。
- 最终合格 plan 返回率：0/3。
- 三轮 API 均返回 `{ ok: true, planned: false, reason: "planner_failed" }`，说明 C21 后端硬校验已生效，但真实 planner 在 1 次重试预算内仍未稳定产出合格 prompt。

需用户拍板：
- 若产品目标是“必须返回 planned:true”，需要继续开 C22：要么放宽硬校验口径，要么增加重试次数/后处理重写器；当前 C21 按严格口径选择不返回不合格 plan。
