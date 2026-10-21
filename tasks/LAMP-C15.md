[待验收]

# LAMP-C15 — 管理后台前端：展示 planner 提示词内容

> 发布方:Hermes(总控) · 执行方:Codex · 日期:2026-06-24
> 工作根:`C:\Users\boss0\Desktop\05-项目文件夹\网站制作\lamp-saas-mvp`

## 背景

C14 已完成：Prisma 加了 `result_json`、API 能返回 `result_json`、线上已部署（de82e3b）。

但管理后台前端 `app/admin/page.tsx` 的 `LogsTab` 组件**还没展示 `result_json`**——用户截图里调用日志表格只有 7 列（工具/模型/状态/HTTP/耗时/错误/时间），看不到 prompt 内容。

C15 就做一件事：让前端把 `result_json` 展示出来。

## 任务

### 1. ToolLog 类型加字段

文件：`apps/web/app/admin/page.tsx` 约 45-55 行

```ts
type ToolLog = {
  // ... 现有字段 ...
  result_json?: string | null;  // ← 新增
};
```

### 2. 表格加"提示词"列

同一个文件，`LogsTab` 组件内：

**表头**（约 526-533 行）：在"时间"后面加一列 `提示词`。

**表体**（约 536-562 行）：每行加一个单元格：
- 只有 `prompt_planner` + `status=ok` + `result_json` 非空的记录才显示
- 默认展示缩略文本（如 `result_json` 的 `reasoning` 字段，约 300 字），旁边有个 `展开 ↓` 按钮
- 点击展开后显示完整的 JSON（4 个 shot 的 `prompt` 字段，带场景名和 prompt 文本）
- 其他工具/失败的记录显示 `—`

建议实现方式：

```tsx
// 行内加
<td className="px-4 py-3 max-w-[360px]">
  {l.tool === "prompt_planner" && l.status === "ok" && l.result_json ? (
    <PlannerResultCell json={l.result_json} />
  ) : (
    "—"
  )}
</td>
```

然后写一个 `PlannerResultCell` 组件（可在同文件内）：

```tsx
function PlannerResultCell({ json }: { json: string }) {
  const [open, setOpen] = useState(false);
  let plan: any = null;
  try { plan = JSON.parse(json); } catch {}
  
  if (!plan) return <span className="text-[#888]">(parse error)</span>;
  
  return (
    <div>
      <span className="text-[12px] text-[#666]">{plan.reasoning?.slice(0, 80) || "—"}</span>
      <button onClick={() => setOpen(!open)} className="ml-2 text-[11px] text-[#533afd] hover:underline">
        {open ? "收起 ↑" : "展开 ↓"}
      </button>
      {open && (
        <div className="mt-2 rounded border border-[#eee] bg-[#fafafa] p-3 text-[11px] whitespace-pre-wrap font-mono leading-relaxed">
          {plan.shots?.map((s: any, i: number) => (
            <div key={i} className="mb-3">
              <div className="font-semibold text-[#333]">Shot {i+1}: {s.scene_type} · {s.time_of_day} · {s.light_state}</div>
              <div className="mt-1 text-[#555]">{s.prompt}</div>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}
```

### 3. 验证

- `npx tsc --noEmit` 通过
- `npm run build` 通过
- 管理后台 → 调用日志 → `prompt_planner` 行 → 能看到"展开 ↓"按钮 → 展开后看到 4 个 shot 的完整 prompt

### 4. 部署

- PR → merge → Vercel production deploy

## ⚠️ 红线

- 只改 `apps/web/app/admin/page.tsx`，不动其他文件
- 不改 planner/生图/数据库逻辑
- 不 commit/push 密钥

## 完成后回报

- 截图：管理后台调用日志，`prompt_planner` 行展开后的 4-shot prompt 展示效果
- 在本 SPEC 写执行记录，状态改 [待验收]

## 依据

- C14 已部署，API 返回 `result_json` 实测有效（`result_json_length=5454`, `shots=4`）
- 前端 `LogsTab` 组件：`app/admin/page.tsx:426-576`
- 用户截图：当前表格无提示词列

## 执行记录（2026-06-24 Codex）

- 实现：仅修改 `apps/web/app/admin/page.tsx`，在后台调用日志表增加 `提示词` 列；`prompt_planner` + `ok` + `result_json` 行渲染 `PlannerResultCell`，支持 reasoning 摘要与展开查看 4-shot prompt。
- 分支：`codex/lamp-c15-admin-planner-ui`
- 提交：`322674a` (`LAMP-C15: admin logs UI shows planner result_json with expand/collapse`)
- PR：`https://github.com/boss007jie-ui/lampstage/pull/4`，已 merge 到 `master`
- Merge commit：`085ffb0`
- 验证：
  - `cd apps/web && .\node_modules\.bin\tsc --noEmit --pretty` 通过
  - `cd apps/web && npm.cmd run build` 通过
  - GitHub Actions `build` 通过
  - Vercel Production deployment 成功：`https://lampstage-69t7gdua4-shawn-sd-projects1.vercel.app`
  - 正式域名 `https://lampstage.com/admin` 未登录按预期 307 回首页；`/api/admin/tool-logs` 未登录按预期 403。
  - 正式域名生产 bundle 已包含 `result_json`、`Shot`、提示词列与展开组件代码。
- 截图：未采集到真实管理员展开截图；本机 Chrome 控制层在复用/打开 `lampstage.com/admin` 管理员页时超时，未能确认当前浏览器管理员 session。需管理员登录后在后台“调用日志”页做最终视觉验收。
