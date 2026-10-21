[待执行]

# LAMP-C30 — 品牌设计体系接入公开 API / MCP 与能力目录（本地实现 + 回归）

工作根: `C:\Users\boss0\Desktop\05-项目文件夹\网站制作\lamp-saas-mvp`
应用根: `apps/web/`

> 本 SPEC 由 WorkBuddy 撰写（承接 2026-10-16 的 OpenDesign 盘点与品牌体系落地），发布给 Codex 执行。
> 上一编号为 LAMP-C29。

---

## 0. 前置事实：已完成的改动（**不要重做，先读懂**）

2026-10-16 已落地一套"品牌设计体系（Brand Kit）"，**后端已通、UI 与对外接口未接**。
Codex 的第一步是读懂这批改动，而不是重新设计。

### 0.1 新增文件

| 文件 | 作用 |
|---|---|
| `apps/web/lib/brand-kit.ts` | 核心模块：DESIGN.md 解析/序列化/校验、prompt 段落构造、目录加载与缓存、降级策略 |
| `apps/web/brand-kits/quiet-luxury.md` | 品牌档案：欧美独立站高客单价 |
| `apps/web/brand-kits/nordic-warm.md` | 品牌档案：北欧风 |
| `apps/web/brand-kits/marketplace-bright.md` | 品牌档案：国内电商主图/详情页 |
| `apps/web/scripts/tests/brand-kit.test.ts` | 8 项测试 |
| `THIRD_PARTY_NOTICES.md`（仓库根） | 第三方授权登记 |
| `docs/knowledge/2026-10-16-brand-kit.md` | 品牌体系使用文档（**先读这份**） |
| `docs/knowledge/2026-10-16-opendesign-reuse-and-license.md` | OpenDesign 盘点 + 合规 |
| `docs/knowledge/2026-10-16-video-route-evaluation.md` | 视频路线评估 |

### 0.2 修改的文件（均为最小增量插入）

| 文件 | 改动 |
|---|---|
| `lib/prompt-planner.ts` | `planImagePrompts()` 新增可选 `brand?: BrandKit \| null`；SYSTEM_PROMPT 增加 `BRAND DESIGN SYSTEM` 段；userText 末尾追加品牌段落 |
| `lib/generation.ts` | `buildShotPrompt()` / `buildRoomFirstPrompt()` / `decideThreeShots()` 各新增 `brandBlock?: string \| null` 参数；`createAndRunGenerationJob` args 新增 `brandKitSlug?: string`；新增局部函数 `safeBrandBlock()`；品牌在**事务外**解析；`GenerationJob.prompt` 增加 `brand_kit=<slug>@<version>` 行 |
| `app/api/generation/plan/route.ts` | body 新增可选 `brand_kit_slug`，用 `resolveBrandKit()` 解析后传入 planner |

### 0.3 两条必须遵守的设计约束

1. **品牌只治理"环境"**——房间、建筑、家具、材质、纺织、配色、光线、软装、构图。**绝不治理产品**：产品的形状/材质/颜色始终来自参考图。
2. **注入的 prompt 段落里不能出现任何灯具词**（`lamp` / `pendant` / `fixture` / `chandelier` / `luminaire` / `sconce` / `light fixture` / `lighting fixture`）。
   原因：`prompt-planner.ts` 有强制自检——"灯具词在整个 prompt 里只能出现一次，且必须在最后一句"。品牌段落一带灯具词就会让**整条 shot 被拒**，planner 返回 null。
   `buildBrandPromptBlock()` 内部已做自检（命中抛 `brand_kit_lamp_word_leak`），`validateBrandKit()` 也会列为问题。**新增品牌档案时务必跑测试。**

### 0.4 配置与默认行为

- `DEFAULT_BRAND_KIT=<slug>` — 未显式指定时使用的默认品牌
- `BRAND_KIT_DIR=<path>` — 品牌档案目录，默认 `apps/web/brand-kits`
- **两个环境变量都不设时，行为与改动前完全一致**（`resolveBrandKit()` 返回 `reason: "no_brand_kit"`）。这是本 SPEC 回归验证的核心断言。

### 0.5 已通过的验证（请复现，不要相信本文档）

```bash
cd apps/web
npx tsx --test scripts/tests/brand-kit.test.ts   # 期望：8 pass / 0 fail
npx tsc --noEmit                                  # 期望：无输出
```

已做过的端到端验证（可复现，结论供参考）：`decideThreeShots` 在传/不传 brandBlock 时，shot prompt 长度 1746 → 3446，品牌段落位于平台规则之前，品牌段落灯具词数 0，3 张全部注入。

---

## 背景

`PROJECT_CARD.md` 明确：**WorkBuddy Creative Expert 是主要使用入口**，网站提供 API 与连接器。所以品牌体系只在站内 planner 路径生效是不够的——**Expert 必须能发现品牌、并指定品牌**，否则这个能力对主入口不可见。

当前缺口：

1. 没有任何对外接口能列出可用品牌档案。
2. `POST /api/v1/image-jobs` 与 MCP 工具 `create_image_job` 不接受 `brand_kit_slug`，Expert 无法指定品牌。
3. `POST /api/generation/jobs`（站内工作台路径）也不接受 `brand_kit_slug`，只能靠 `DEFAULT_BRAND_KIT` 全局兜底。
4. `capabilities` 能力目录没有声明品牌能力，Expert 无法发现。

---

## 任务

### 1. Preflight（只读，先做完再动手）

1. 记录 `git status --short` 基线（工作区有大量未提交改动，**必须保留，不得 reset / 全量提交**）。
2. 复现 §0.5 的两条命令，把实际输出贴进执行记录。
3. 跑一遍相关既有测试，记录**改动前**基线：
   ```bash
   cd apps/web
   npx tsx --test scripts/tests/image-model-selection.test.ts scripts/tests/image-reference-contract.test.ts
   ```
4. 通读 `lib/brand-kit.ts` 与 `docs/knowledge/2026-10-16-brand-kit.md`，确认理解 §0.3 两条约束。
5. 在 `.codex-tmp/brand-kit-api-20261016/` 下建立工作目录，写 `preflight.json` 记录上述基线（含命令、退出码、关键输出摘要）。

**若 preflight 任一项与 §0.5 期望不符 → 停下，报告，不要继续。**

### 2. `GET /api/v1/brand-kits` — 列出可用品牌档案

新建 `apps/web/app/api/v1/brand-kits/route.ts`。

- 复用 `listBrandKits()`。
- **只暴露公开元数据**：`slug`、`name`、`version`、`locale`、以及从 mood/materials 派生的**简短摘要**。
- **不得暴露完整 prompt 段落**（`buildBrandPromptBlock()` 的输出属于内部提示词，与现有 `planned_shots` 只存后端、不返回前端的既有约定一致）。
- 鉴权与返回结构对齐同目录下 `app/api/v1/capabilities/route.ts` 的既有写法（先读它再写）。
- 目录里有解析失败的档案时：`listBrandKits()` 会返回 `problems`。**不要把 problems 直接透给外部调用方**，记日志即可。

### 3. MCP 工具 `list_brand_kits`

在 `lib/mcp-tools.ts` 中新增工具 `list_brand_kits`：

- 入参：无（或可选 `locale` 过滤）。
- 出参：与 §2 同一份公开元数据。
- 在 `capabilities` 工具的输出里同步声明这个新工具与品牌能力。
- **注意**：`scripts/tests/video-character-expert.test.mjs` 和 `video-template-expert.test.mjs` 里有**写死的工具数量断言**（历史记录显示已因 27→28 而失败过）。新增工具后这两个断言会再次失效——**要么同步更新断言，要么在报告里明确标注"已知既有失败"**，不要静默忽略。

### 4. 把 `brand_kit_slug` 贯通到两条对外路径

| 路径 | 文件 | 要求 |
|---|---|---|
| 公开 REST | `app/api/v1/image-jobs/route.ts` | body 接受可选 `brand_kit_slug`（string），传给 `createAndRunGenerationJob` |
| MCP 工具 | `lib/mcp-tools.ts` 的 `create_image_job` | inputSchema 增加可选 `brand_kit_slug`，同样透传 |
| 站内工作台 | `app/api/generation/jobs/route.ts` | body 接受可选 `brand_kit_slug`，同样透传 |

约束：

- `brand_kit_slug` 必须是**可选**字段，缺省时行为与现在完全一致。
- 校验：非字符串或空串按未提供处理；**不要在 route 层抛错**——`resolveBrandKit()` 已经做了降级（读不到就 `no_brand_kit`），出图不能因为品牌档案坏掉而失败。
- slug 格式由 `brand-kit.ts` 的 `SLUG_RE` 兜底，route 层不必重复实现路径安全校验。

### 5. 房间种子图是否注入品牌 —— **需要用户拍板，不要自行决定**

`lib/scene-generator.ts` 的 `buildScenePrompt()` 负责生成"空房间"种子图，room-first 双图法会把这些种子图作为**锁定的房间参考**。

**问题**：`prisma/schema.prisma` 的 `SceneSeed` 只有 `scene_type` / `target_audience` / `time_of_day` 三个维度，`lib/scene-seed.ts` 的 `selectSceneSeed()` 也按这三个维度查询，**没有品牌维度**。

后果：如果只在 `buildScenePrompt()` 里注入品牌，那么为品牌 A 生成的种子图会被**品牌 B 的商家复用**——品牌 B 拿到的房间是品牌 A 的风格。**这比不注入更糟。**

因此只有两个合法选项：

| 选项 | 动作 | 代价 |
|---|---|---|
| A. 不动 | `scene-generator.ts` 保持原样，种子图不带品牌 | 房间风格由 `target_audience` 决定，品牌只影响 prompt 层的软装/光线描述 |
| B. 品牌化种子 | 给 `SceneSeed` 加 `brand_kit_slug`（可空），`selectSceneSeed()` 查询键加上品牌，同时 `buildScenePrompt()` 注入品牌 | **需要 Prisma schema 变更 + 迁移**，且历史种子行品牌为空，需要回退策略 |

**要求**：Codex 在报告中把这两个选项和代价写清楚，交给用户拍板。**在用户明确选择之前，选 A（不动）**，并把这个决定记进执行记录。

> 若用户选 B：不要跑生产迁移。只做 `prisma generate` + 本地验证，迁移文件单独产出并标注"未执行"，遵循既有交接边界（不改 `apps/web/prisma/` 之外的部署设置、不动生产数据）。

### 6. 回归与验证

必做：

1. `npx tsx --test scripts/tests/brand-kit.test.ts` → 8 pass / 0 fail
2. `npx tsc --noEmit` → 无错误
3. `npm run lint` → 与改动前基线一致（若有既有告警，如实记录，不要顺手修）
4. `npx next build`（按既有习惯绕过 npm build 里的 `prisma generate`）→ 成功
5. 相关既有测试：
   ```bash
   npx tsx --test scripts/tests/image-model-selection.test.ts scripts/tests/image-reference-contract.test.ts
   ```
6. **零行为变更断言（本 SPEC 最重要的一条）**：不设 `DEFAULT_BRAND_KIT` 时，`decideThreeShots(profile, style, aspect, null)` 的输出与改动前逐字节一致。用 §0.5 的方式自己复现一遍，把对比结果写进执行记录。
7. **`brand_kit_slug` 贯通验证**：不依赖数据库，用单元级方式证明 route/MCP 拿到的 slug 能正确到达 `createAndRunGenerationJob` 的 args（可在 `.codex-tmp/` 下写临时脚本，**不要**新建会被误当成产品测试的文件）。

产物写到 `.codex-tmp/brand-kit-api-20261016/`，命名参考既有 release 目录习惯（`preflight.json` / `regression.json` / `checks.json`）。

---

## 红线

- **不改 Prisma schema，不跑任何迁移**（§5 选 B 且用户明确拍板除外，且仍不跑生产迁移）。
- **不动 `apps/web/prisma/`、`.git/`、`.vercel/`、`apps/web/.env.local`、生产部署设置、生产数据。**
- **不 commit / push / 部署**。工作区有大量未提交改动，`git status` 必须保持基线不被污染。
- **不读取、打印、复制任何密钥值**。测试用 fixture 假值。
- **不修改品牌只治理环境、注入段落零灯具词这两条约束。**
- **不重做 §0 已完成的改动**，不重构 `lib/brand-kit.ts` 的既有接口。
- **不为了通过测试而改测试**。既有测试断言失效时，如实报告并在执行记录里说明是"既有失败"还是"本次引入"。
- 视频链路（`lib/video/`、`vendor/hypit/`）**完全不在本 SPEC 范围内**，不要碰。

---

## 完成后回报

在本 SPEC 末尾追加 `## 执行记录`，包含：

1. Preflight 基线与复现结果（含 `git status` 前后对比）。
2. 新增/修改的文件清单（含路径与改动摘要）。
3. 六项回归的实际输出与退出码。
4. **零行为变更断言的对比结果**（这是验收核心）。
5. §5 的选项 A/B 分析与**当前采用 A 的说明**，以及需要用户拍板的问题。
6. 遇到的既有失败 / 既有告警，以及是否与本次改动有关。
7. 未做与限制：明确列出未 commit、未迁移、未部署、未做真实付费生成等。
8. 状态改为 `[待验收]`。

---

## 附：后续任务候选（**不在本 SPEC 范围内**，供 Hermes 排期）

| 候选 | 内容 | 前置条件 |
|---|---|---|
| 品牌档案落库 + 商家自助管理界面 | 新增 `BrandKit` 模型 + 账户页管理 UI，替代当前文件驱动 | 需用户确认产品形态 |
| **Hypit 授权收口** | 已独立立项为 **`tasks/LAMP-C31.md`**（去 Hypit 化：依赖隔离 + HyperFrames / RunningHub 直连 PoC）。结论是**复刻 Hypit 不解决授权问题**，需换地基 | 见 C31 §0 |
| 成本采集补齐 | `ToolCallLog` 补实际费用 / 完整 usage / 价格版本 / 稳定任务归属 | 无（见 `docs/knowledge/2026-10-16-video-route-evaluation.md` 第 7 节） |
| Expert 技能补 `mode` / `capabilities` | 参考 OpenDesign 的 SKILL.md front matter，让 6 个技能自描述能力边界 | 无 |
| 站内工作台品牌选择 UI | `apps/web/app/(workspace)` 侧加品牌选择器 | 需先有 §2 的列表接口 |

> **提示**：`docs/knowledge/2026-10-16-opendesign-reuse-and-license.md` 第 4 节记录的 Hypit 多租户授权问题**优先级高于以上所有候选**。已独立立项为 `tasks/LAMP-C31.md`，与本 SPEC 无技术依赖、可并行，**建议 C31 先做**。
