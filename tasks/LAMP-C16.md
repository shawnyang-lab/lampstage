[待验收]

# LAMP-C16 — 补 planner 维度数据链（shade_diameter_cm + 配套字段）

> 发布方:Hermes(总控) · 执行方:Codex · 日期:2026-06-24
> 工作根:`C:\Users\boss0\Desktop\05-项目文件夹\网站制作\lamp-saas-mvp`
> 前置：C15 已部署 system prompt v2（本地已改，含 cm 级尺寸锚定）。C16 补数据层让新 prompt 不触发 fallback。

## 背景

planner system prompt v2 要求 4 个新维度字段：`shade_diameter_cm` / `fixture_height_cm` / `cord_or_chain_drop_cm` / `scale_band`。但当前数据链只传了 `size_class` + `size_hint_cm`。缺这些字段时 planner 按 prompt 内 fallback 规则走 "conservative SMALL, shade=30cm"——所有灯按 14% 画面占比出图，尺寸偏小。

C16 打通全链：让识图模型产出新维度 → 存进 DB → 规划接口喂给 planner → planner 按真实尺寸出 prompt。

## 现状

| 层 | 文件 | 当前状态 |
|---|------|---------|
| 识图 | `lamp-profile.ts` | `LampProfile` 有 `size_class` + `size_hint_cm`，无新字段 |
| 存储 | `schema.prisma` `UploadedAsset` | 有 `size_class` + `size_hint_cm`，无新字段 |
| 传递 | `app/api/generation/plan/route.ts` | 从 asset 取 `size_class`/`size_hint_cm` 构 `ProductProfileForPlanner` |
| 规划 | `prompt-planner.ts` | `ProductProfileForPlanner` 无新字段；system prompt v2 已就绪（本地） |

## 任务

### 1. lamp-profile.ts — 识图产出新维度字段

文件：`apps/web/lib/lamp-profile.ts`

**1a. `LampProfile` 类型加字段**（约43-53行）

```ts
export type LampProfile = {
  // ... 现有字段保留 ...
  /** AI 估算的灯罩直径 cm，pendant/ceiling/wall 用，table/floor 可为 null */
  shade_diameter_cm: number | null;
  /** 灯具总高度 cm（含灯体+灯罩，不含吊线/吊链） */
  fixture_height_cm: number | null;
  /** 吊线/吊链下挂长度 cm（pendant 专用，其他类型为 null） */
  cord_or_chain_drop_cm: number | null;
  /** 尺寸档位：与 size_class 一致，供 planner 按档位选规则 */
  scale_band: "small" | "medium" | "large";
};
```

**1b. `DEFAULT_PROFILE` 加默认值**（约55-64行）

```ts
shade_diameter_cm: null,
fixture_height_cm: null,
cord_or_chain_drop_cm: null,
scale_band: "medium",
```

**1c. 识图 system prompt 加新字段要求**（约66-103行 `SYSTEM_PROMPT`）

在现有 `size_class` / `size_hint_cm` 规则后面，追加新字段的推理要求：

```
- shade_diameter_cm: if the lamp has a visible shade/dome, estimate its diameter in cm. For pendant/ceiling/wall types, estimate from the lamp body width relative to common visual cues (e.g. a hand holding the lamp ≈ 8–9 cm palm width, a table lamp beside it ≈ standard A4 paper 21 cm). Return null only for types without a shade (e.g. bare bulb floor lamp).
- fixture_height_cm: estimate the total height of the lamp body (shade + housing, excluding cord/chain/rod). Return null if impossible to judge.
- cord_or_chain_drop_cm: for pendant type only, estimate the visible cord/chain/rod length from ceiling attachment to lamp body. For other types return null.
- scale_band: same value as size_class. This is the size band used for scale-lock rules.
```

**1d. `normalize()` 解析新字段**（约154-177行）

```ts
const sd = Number(raw.shade_diameter_cm);
if (Number.isFinite(sd) && sd > 0 && sd < 300) out.shade_diameter_cm = Math.round(sd);
const fh = Number(raw.fixture_height_cm);
if (Number.isFinite(fh) && fh > 0 && fh < 500) out.fixture_height_cm = Math.round(fh);
const cd = Number(raw.cord_or_chain_drop_cm);
if (Number.isFinite(cd) && cd > 0 && cd < 500) out.cord_or_chain_drop_cm = Math.round(cd);
if (raw.scale_band === "small" || raw.scale_band === "medium" || raw.scale_band === "large") {
  out.scale_band = raw.scale_band;
} else {
  out.scale_band = out.size_class; // fallback
}
```

### 2. Prisma schema — UploadedAsset 加存储列

文件：`apps/web/prisma/schema.prisma`

在 `UploadedAsset` model 的 `size_hint_cm` 之后加（约104行）：

```prisma
shade_diameter_cm      Int?
fixture_height_cm      Int?
cord_or_chain_drop_cm  Int?
scale_band             String?
```

执行 `npx prisma db push --skip-generate` 同步生产 DB。

### 3. plan/route.ts — 传递新字段

文件：`apps/web/app/api/generation/plan/route.ts`（约98-112行）

在构造 `profile` 对象时加新字段：

```ts
const plan = await planImagePrompts({
  profile: {
    // ... 现有字段保留 ...
    shade_diameter_cm: asset.shade_diameter_cm ?? null,
    fixture_height_cm: asset.fixture_height_cm ?? null,
    cord_or_chain_drop_cm: asset.cord_or_chain_drop_cm ?? null,
    scale_band: (asset.scale_band as "small" | "medium" | "large") ?? asset.size_class ?? "medium",
  },
  // ... 其余不变
});
```

同时把 Prisma `uploadedAsset.findUnique` 的 `select` 加上新字段（约79-84行）。

### 4. prompt-planner.ts — ProductProfileForPlanner 加字段 + 用户消息包含

文件：`apps/web/lib/prompt-planner.ts`

**4a.** `ProductProfileForPlanner` 类型（约68-77行）加：

```ts
shade_diameter_cm: number | null;
fixture_height_cm: number | null;
cord_or_chain_drop_cm: number | null;
scale_band: "small" | "medium" | "large";
```

**4b.** `planImagePrompts()` 用户消息（约227-239行），把 `JSON.stringify(args.profile)` 改成显式拼字段，确保新字段可见：

```ts
const userText = `Product card:
- lamp_type: ${args.profile.lamp_type}
- size_class: ${args.profile.size_class}
- size_hint_cm: ${args.profile.size_hint_cm}
- shade_diameter_cm: ${args.profile.shade_diameter_cm ?? "unknown"}
- fixture_height_cm: ${args.profile.fixture_height_cm ?? "unknown"}
- cord_or_chain_drop_cm: ${args.profile.cord_or_chain_drop_cm ?? "unknown"}
- scale_band: ${args.profile.scale_band}
- color_temp: ${args.profile.color_temp}
- target_audience: ${args.profile.target_audience}
- material_keywords: ${args.profile.material_keywords.join(", ")}
- space_fit: ${args.profile.space_fit.join(", ")}

Suitable spaces (ranked, best-first) — USE EXACTLY THESE, IN THIS ORDER, AND NOTHING ELSE:
${spaceList}

Business/user intent:
${args.userIntent || "Generate real usage scene images for a lighting e-commerce product. The lamp must blend into the room, not become a huge centered hero object."}

Platform style: ${args.platformStyle}
Aspect ratio: ${args.aspectRatio}

Write 4 planned image-edit shots in the fixed order described in the system prompt. Only ONE image (the lamp product photo) is sent to the model.`;
```

### 5. 验证

- `npx prisma generate` + `npx tsc --noEmit` + `npm run build` 全通过
- 本地调一次 `inferLampProfile` 对已知样本确认新字段非空
- 调一次 `planImagePrompts` 确认用户消息包含 `shade_diameter_cm: 数字`（而非 "unknown"）

### 6. 部署

- PR → merge → Vercel production deploy
- 注意：DB 字段 `db push` 已由 Codex 执行

## ⚠️ 红线

- 新字段全可空，向后兼容——旧 asset 无值不崩
- planner fallback 逻辑保留：`shade_diameter_cm` 为 null 时 planner 自己用 30cm（system prompt v2 已写死）
- 不 commit/push 密钥
- 不改 system prompt v2（已在本地，不动它）

## 完成后回报

- 改动文件清单 + 行号
- 识图测试：对已知灯（如 C13 测试用的三头白吊灯）返回的 `shade_diameter_cm` 值是否合理
- Planner 测试：用户消息截图确认 `shade_diameter_cm` 字段有值
- 本 SPEC 写执行记录，状态改 [待验收]

## 依据

- `prompt-planner.ts` system prompt v2（已本地就绪）— 引用新字段但数据层未供
- `lamp-profile.ts:43-53` — LampProfile 缺新字段
- `schema.prisma:92-120` — UploadedAsset 缺新列
- `plan/route.ts:98-112` — 未传新字段
- 用户提供的新 system prompt 中 INPUT REQUIREMENTS 段

## 执行记录（2026-06-24 Codex）

- 实现：
  - `apps/web/lib/lamp-profile.ts` 增加 `shade_diameter_cm` / `fixture_height_cm` / `cord_or_chain_drop_cm` / `scale_band`，system prompt 要求识图模型产出新字段，`normalize()` 做范围校验与 fallback。
  - `apps/web/prisma/schema.prisma` 给 `UploadedAsset` 增加 4 个可空字段，并保留线上已有 `ToolCallLog.result_json`，避免 db push 误删 C14 字段。
  - `apps/web/app/api/uploads/[id]/profile/route.ts` 读/写/返回新字段，PATCH 支持手动更新，新旧 asset 均有 fallback。
  - `apps/web/app/api/generation/plan/route.ts` select 并传递新字段给 planner。
  - `apps/web/lib/prompt-planner.ts` 扩展 `ProductProfileForPlanner`，用户消息改为显式字段列表，确保 `shade_diameter_cm` 等字段直接可见；同时保留 C14 planner `result_json` 日志写入能力。
  - `apps/web/lib/tool-log.ts` 对齐 C14 `resultJson` 写库字段。
- DB：已执行 `cd apps/web && npx prisma db push --skip-generate`，生产数据库同步成功，未使用 `--accept-data-loss`。
- 分支：`codex/lamp-c16-planner-dimensions`
- 提交：`dbf7a84` (`LAMP-C16: carry lamp dimension fields into planner`)
- PR：`https://github.com/boss007jie-ui/lampstage/pull/5`，已 merge 到 `master`
- Merge commit：`3d326a9`
- Vercel Production deployment：`https://lampstage-4tel08keh-shawn-sd-projects1.vercel.app`，状态 success。
- 验证：
  - C16 静态回归脚本红绿验证通过：`node .codex-tmp\lamp-c16-check.mjs`
  - `cd apps/web && npx prisma generate && npx tsc --noEmit` 通过
  - `cd apps/web && npm.cmd run build` 通过
  - 真实识图样本：`public/uploads/.../crystal_chandelier-1e0ef21e-0806-4aae-abcf-b0e7e881236c.png`，本地 key 可访问模型为 `claude-opus-4-8`，返回 `shade_diameter_cm=90`、`fixture_height_cm=95`、`cord_or_chain_drop_cm=40`、`scale_band=large`，对大号多层水晶吊灯合理。
  - Planner 用户消息 mock 验证：`shade_diameter_cm: 42` 为数字，非 `unknown`。
- 注意：本地 `.env.local` 的 `YUNWU_API_KEY` 对默认 `gpt-5.4-nano` 返回 403；验证脚本仅本次覆盖 `LAMP_PROFILE_MODEL=claude-opus-4-8` 以使用当前 key 可访问的视觉模型。
