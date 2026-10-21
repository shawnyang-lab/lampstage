[待验收]

# LAMP-C14 — 后台展示 planner 生成的提示词

> 发布方:Hermes(总控) · 执行方:Codex · 日期:2026-06-24
> 工作根:`C:\Users\boss0\Desktop\05-项目文件夹\网站制作\lamp-saas-mvp`

## 背景

用户反馈灯具尺寸仍有偏差，需要看到 **planner 实际生成的提示词原文**来判断是 planner 写错了还是生图模型没听。当前后台工具日志（`/api/admin/tool-logs`）只展示 `prompt_planner` 调用的状态/耗时/错误，**不展示 planner 产出的提示词内容**。

C14 做的事：把 planner 的 4-shot 提示词计划存进日志，在管理后台展示出来，用户可以直接查看每条 planner 调用的具体 prompt 文本。

## 当前链路（问题在哪）

1. `prompt-planner.ts` → `planImagePrompts()` 成功后调用 `logToolCall({tool:"prompt_planner", status:"ok", ...})` **但不传 prompt 内容**
2. `tool-log.ts` → `logToolCall()` 只写 `tool/model/status/http_status/duration_ms/error`，**没有 prompt_text 字段**
3. Prisma `ToolCallLog` 模型 → 同上的字段，**没有 prompt 内容列**
4. Admin API `/api/admin/tool-logs` → 返回 id/tool/model/status/http_status/duration_ms/error，**没有内容**

## 任务

### 1. Prisma schema：ToolCallLog 增加 `result_json` 字段

文件：`apps/web/prisma/schema.prisma`

在 `ToolCallLog` model 加一个可空文本字段：

```prisma
/// planner 成功时存的完整 PromptPlan JSON（用于后台查阅），失败时为 null
result_json String?
```

### 2. tool-log.ts：接受并存储 result_json

文件：`apps/web/lib/tool-log.ts`

- `ToolLogInput` 类型增加 `resultJson?: string | null`
- `prisma.toolCallLog.create` 的 data 里加 `result_json: input.resultJson ?? null`

### 3. prompt-planner.ts：planner 成功时存 prompt 内容

文件：`apps/web/lib/prompt-planner.ts`

在 `planImagePrompts()` 中，planner 成功返回 `plan` 后，`logToolCall` 调用增加 `resultJson`：

```ts
void logToolCall({
  tool: "prompt_planner",
  model: planner.model,
  status: "ok",
  httpStatus: res.status,
  durationMs: Date.now() - startedAt,
  resultJson: JSON.stringify(plan),   // ← 新增：存完整 PromptPlan
});
```

注意：只存 `prompt_planner` 成功的记录。失败和其他 tool 不存（避免存 error payload / 无关内容）。

### 4. Admin API：返回 result_json

文件：`apps/web/app/api/admin/tool-logs/route.ts`

在 `logs.map()` 返回里加 `result_json: l.result_json`。

### 5. 验证

- `npx prisma generate` 通过
- `npx tsc --noEmit` 通过
- `npm run build` 通过
- 管理后台工具日志页面 → `prompt_planner` 成功的记录能看到 `result_json`，展开就是 4 个 shot 的完整 prompt

### 6. 部署

- PR → merge → Vercel production deploy 确认 200
- 注意：加了 DB 字段，部署后 Vercel 可能需要手动 `prisma db push`（如果不用 migrate）

## ⚠️ 红线

- 不改生图逻辑、不改 planner 的提示词系统指令（那是另一件事）
- 不 commit/push 密钥
- 不改前端 UI（老管理后台如果有前端页面，由用户自己看 API 返回或手动刷新）—— 最小改动，只让数据可达

## 完成后回报

- 改了什么文件、哪些行
- 管理后台 API 能返回 `result_json` 的实证（curl 或者截图）
- 在本 SPEC 写执行记录，状态改 [待验收]

## 依据

- `apps/web/lib/prompt-planner.ts:303-311`（planner 成功时调 logToolCall，但不传 prompt）
- `apps/web/lib/tool-log.ts:16-25`（ToolLogInput 无 result 字段）
- `apps/web/prisma/schema.prisma:268-291`（ToolCallLog 无 result_json 列）
- `apps/web/app/api/admin/tool-logs/route.ts:51-62`（API 不返回内容）
- 用户需求：后台把 planner 生成的提示词展示出来，以诊断尺寸偏差

## 执行记录
- 2026-06-24 Codex:
  - 代码: 在干净 worktree `lamp-saas-mvp-c14` 从最新 `origin/master` 开分支 `codex/lamp-c14-planner-result-json`,只改 4 个指定文件: `apps/web/prisma/schema.prisma`, `apps/web/lib/tool-log.ts`, `apps/web/lib/prompt-planner.ts`, `apps/web/app/api/admin/tool-logs/route.ts`。
  - schema/logger: `ToolCallLog` 增加 nullable `result_json String?`; `ToolLogInput` 增加 `resultJson?: string | null`; `logToolCall()` 写入 `result_json`。
  - planner/API: `prompt_planner` 成功时写入 `resultJson: JSON.stringify(plan)`; admin `/api/admin/tool-logs` 返回 `result_json`。
  - 数据库: 已执行 `npx prisma db push --skip-generate`,生产 PostgreSQL schema 与 Prisma schema 同步,新增 nullable 字段。
  - 验证: `npx npm@10.9.8 ci` 通过; `npx prisma generate` 通过; `npx tsc --noEmit` 通过; `npm run build` 通过。真实 `prompt_planner` 探测写入一条 `deepseek-v4-flash / HTTP 200` 日志,`result_json_length=5454`,可解析为 4 个 shots。
  - API 实证: 生产后台 API `https://lampstage.com/api/admin/tool-logs?tool=prompt_planner&status=ok` 使用临时管理员 session 返回 HTTP 200,响应含 `result_json`,解析结果 `shots=4`,场景顺序为 `dining_room,living_room,entryway,dining_room`;临时 session/user 已清理。
  - GitHub/部署: PR #3 `https://github.com/boss007jie-ui/lampstage/pull/3` 已合并,merge commit `de82e3b1146b33ea5605a43299982a771694b889`;因自动 production webhook 未及时触发,已用 Vercel CLI 手动生产部署 `dpl_HvmaEkChFdneidyEJgLwAVs1bNVe` 并 Ready。
  - 线上核验: `https://lampstage.com/` 与 `https://www.lampstage.com/` 均返回 200; Vercel runtime logs 最近 15m 记录到 `/api/admin/tool-logs` 200,未见 error/fatal。
