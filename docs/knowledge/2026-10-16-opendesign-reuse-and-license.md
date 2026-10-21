# OpenDesign 可复用模块清单 + 合规注意事项

- 盘点日期：2026-10-16
- 盘点对象：`https://github.com/nexu-io/open-design`
- 盘点方式：浅克隆 + 稀疏检出（`docs/`、`skills/`、`design-systems/`、`design-templates/`、`plugins/`、`packages/`、`apps/daemon/src/runtimes/`、`prompt-templates/`），本地路径 `_ref/open-design`
- 适用对象：Lampstage（`lamp-saas-mvp`，跨境电商商品场景图 / 商品视频 SaaS）

---

## 0. 三句话结论

1. **法律上可以用。** 仓库根是 Apache-2.0，可商用、可闭源、可修改；子目录另有 103 个独立 LICENSE，其中 100 个 MIT、3 个 Apache-2.0，都要单独履行署名义务。
2. **技术上不要 fork。** 它是一个 Next.js 16 + Electron + Express daemon + 26 种 coding-agent CLI 适配的完整工作台，体量远超需求；仓库 2026-04-28 创建、当日仍在提交，churn 极高，fork 等于接手一份永远追不上上游的代码债。
3. **真正的风险不在 OpenDesign，而在你已经 vendor 进来的 `@hypit/hypit`。** 它的授权禁止多租户 / SaaS 用途，而 Lampstage 正是多租户 SaaS。详见第 4 节——**这是本次盘点里最需要立刻处理的一项。**

---

## 1. 事实核实

| 项目 | 值 |
|---|---|
| 仓库 | `nexu-io/open-design` |
| 主授权 | Apache-2.0（`LICENSE`，11296 字节） |
| 主要语言 | TypeScript |
| 创建时间 | 2026-04-28 |
| Star / Fork | 101,437 / 11,664（2026-10-16 读取 GitHub API） |
| 最近更新 | 2026-10-16T09:44:21Z（盘点当天仍在更新） |
| 根目录 NOTICE 文件 | **无** |
| 独立 LICENSE 文件总数 | 103 |
| 授权分布 | MIT 100 / Apache-2.0 3 / 其他 0 |
| 3 个 Apache-2.0 | `LICENSE`（根）、`skills/frontend-design/LICENSE.txt`、`skills/hatch-pet/LICENSE.txt` |
| 顶层目录自带 LICENSE | 无（`apps`、`packages`、`skills`、`design-systems`、`design-templates`、`plugins`、`prompt-templates` 均无） |

**关键推论**：顶层目录自身没有 LICENSE 文件，因此 `design-systems/`、`design-templates/hyperframes/` 这类第一方内容按仓库根 Apache-2.0 处理；而 `skills/<name>/LICENSE`、`design-templates/<name>/LICENSE` 存在的那些包，是**独立授权**，不能按 Apache-2.0 对待。

**目录规模**：`skills/` 169 个技能目录、`design-systems/` 153 个目录（README 自述 151 个包）、`plugins/_official` 6 类 + `plugins/community` 10 个。

**注意**：`skills/*/SKILL.md` 的 front matter 里普遍带 `od.upstream` 字段，指向第三方仓库（例如 `color-expert` → `github.com/meodai/skill.color-expert`）。也就是说这些技能是**从上游策展（curated）而来**，署名义务要按各自 LICENSE 履行，不能只署 OpenDesign 一家。

---

## 2. 可复用模块清单

按"对 Lampstage 的实际价值"排序。**"移植方式"一栏区分了"直接搬代码"和"参考思路独立实现"——后者风险更低，也是本次已经采用的方式。**

### 2.1 已落地：设计体系包（品牌一致性）

| 项目 | 内容 |
|---|---|
| 路径 | `design-systems/<slug>/`，共 151 个包；schema 在 `design-systems/_schema/` |
| 包结构 | `manifest.json`（发现元数据 + 声明文件路径）+ `DESIGN.md`（给 agent 的品牌散文）+ `tokens.css`（编译后的语义 token） |
| 授权 | 仓库根 Apache-2.0（该目录无独立 LICENSE） |
| 为什么有价值 | 直接命中 Lampstage 的核心痛点：同一商家出 10 张图风格会飘。`DESIGN.md` 把品牌语言收敛成一份人可读、机可校验、可版本化的文件，出图时注入 prompt |
| 移植方式 | **已按此思路独立实现**，见 `apps/web/lib/brand-kit.ts` + `apps/web/brand-kits/*.md`。未复制其源码 |
| 落地文档 | `docs/knowledge/2026-10-16-brand-kit.md` |
| 状态 | ✅ 本次完成（代码 + 3 份品牌档案 + 8 项测试 + 类型检查通过） |

差异说明：OpenDesign 的 `DESIGN.md` 面向"网页/原型"（字体、间距、组件），我们的是面向"室内场景摄影"（材质、配色、光线、构图、软装）。格式借鉴，字段完全重设。

### 2.2 高价值：技能协议（SKILL.md）

| 项目 | 内容 |
|---|---|
| 路径 | `skills/<name>/SKILL.md`，169 个 |
| 授权 | 每包独立，绝大多数 MIT；需逐个保留版权声明 |
| 为什么有价值 | 与 `lamp-saas-mvp/workbuddy-expert/lampstage-creative-expert/skills/` 同构。它的 front matter 除了 `name`/`description`/`triggers`，还有 `od.mode`（image/video/design-system）、`od.surface`、`od.capabilities`、`od.upstream` 等字段，比我们现在只有 name/description 更能做**能力发现** |
| 移植方式 | **参考 front matter 字段设计**，不搬内容。可给现有 6 个技能（image-generation / video-generation / ecommerce-keyword-optimizer / product-understanding / jobs-and-assets / character-library）补上 mode/capabilities，让 Expert 能自描述能力边界 |
| 优先级 | 高（成本低，直接改善 Expert 的能力发现） |

### 2.3 高价值：视频合成思路（HyperFrames）

| 项目 | 内容 |
|---|---|
| 路径 | `design-templates/hyperframes/`（`SKILL.md` + `references/` + `palettes/` + `scripts/`） |
| 授权 | 仓库根 Apache-2.0（该目录无独立 LICENSE） |
| 核心思路 | **HTML 是视频的唯一真源**：一个 HTML 文件 + `data-*` 属性控制时间轴 + GSAP 动画 + CSS 外观，框架负责片段可见性、媒体播放和时间轴同步，最后渲染成**确定性 MP4**。支持字幕对齐、TTS 旁白、音频响应动画、场景转场 |
| 为什么有价值 | 商品展示类短视频（图文轮播、卖点动效、字幕、品牌片头）用模板合成比生成式便宜一个数量级，而且**可复现**——同一份 HTML 每次渲染结果一致 |
| 移植方式 | ⚠️ **你本地已经具备这个能力**，不需要从 OpenDesign 搬：`apps/web/vendor/hypit/node_modules/@hypit/hypit` 内含 `hyperframes`、`render-hyperframes`、`provider-hyperframes-local`、`browser-capture` 等包。真正的问题是"要不要真的用起来" |
| 详细评估 | `docs/knowledge/2026-10-16-video-route-evaluation.md` |
| 优先级 | 高（但受第 4 节的授权问题制约） |

### 2.4 中价值：插件规范（open-design.json）

| 项目 | 内容 |
|---|---|
| 路径 | `plugins/`（`_official` 6 类 + `community` 10 个）；规范在 `docs/plugins-spec.md`、`docs/publishing-a-plugin.md` |
| manifest 形状 | `$schema` + `specVersion` + `name`/`title`/`version`/`description` + `od.kind`（skill 等）+ `od.taskKind` + `od.context.skills[].path` + `od.capabilities`（如 `prompt:inject`） |
| 为什么有价值 | 如果后面要做"技能市场"或让第三方给 Lampstage 写技能包，这套 manifest 是现成的可校验约定 |
| 移植方式 | 参考 manifest 结构 + `od plugin scaffold` / `od plugin validate` 的"脚手架 + 校验"双命令模式 |
| 优先级 | 中（现在不需要，等有市场诉求再做） |

### 2.5 中价值：BYOK 多 provider 代理 + 边界防护

| 项目 | 内容 |
|---|---|
| 路径 | `apps/daemon`（本次只检出 `src/runtimes`，代理代码在 daemon 其余部分） |
| 能力 | 多 provider 流式代理（anthropic / openai / azure / google / ollama / senseaudio），SSRF 防护，provider 预设 |
| 为什么有价值 | Lampstage 目前 chat 只剩 DeepSeek 一家（`lib/deepseek.ts` 注释明确写了"yunwu 完全剔除"）。多 provider 抽象 + 边界防护是现成参考 |
| 移植方式 | **参考思路**，不搬代码。重点看它的 SSRF 拦截点和 provider 预设结构 |
| 优先级 | 中（加固项，不紧急） |

### 2.6 中价值：设计体系 schema（校验思路）

| 项目 | 内容 |
|---|---|
| 路径 | `design-systems/_schema/manifest.schema.ts`、`tokens.schema.ts`、`defaults.css`、`AGENTS.md` |
| 为什么有价值 | 它的做法是"schema 是唯一真源 + 每个声明路径必须安全、相对、存在"。我们的 `brand-kit.ts` 已经照这个思路做了 `validateBrandKit` + `BrandKitError` 带 code |
| 移植方式 | 参考其"schema 驱动校验"的组织方式；如果要给商家开放自定义品牌档案，需要补更严格的路径安全校验 |
| 优先级 | 中 |

### 2.7 低价值（明确不建议）

| 模块 | 为什么不建议 |
|---|---|
| Electron 桌面壳 / sidecar IPC | Lampstage 是 Web SaaS，形态不符 |
| 26 种 coding-agent CLI 适配层（`apps/daemon/src/runtimes/`） | 除非你要把 Lampstage 做成"接入任意 agent 的设计工作台"，否则纯负担 |
| SQLite 协作会话库 | 你已有 Prisma/PostgreSQL，重复建设 |
| Next.js 16 App Router 前端 | 你在 14.2.35，且全站刚改版完成 |
| 导出管线（PDF/PPTX/ZIP） | 与商品图/视频业务无关 |
| `docs/` 里的大部分流程文档 | 当架构参考书读即可，不要引入 |

---

## 3. Apache-2.0 合规义务清单

只要你**复制了代码**（不是只参考思路），就必须做：

- [ ] **保留许可证副本**（§4a）：把 OpenDesign 的 `LICENSE` 原文放进你的分发物，并在 `THIRD_PARTY_NOTICES.md` 里指明。
- [ ] **标注修改**（§4b）：被你改过的文件要带醒目声明"本文件已修改"，写明改动内容。仅"参考思路独立实现"的代码不受此约束，但建议在文件头注明灵感来源（本次 `brand-kit.ts` 已这么做）。
- [ ] **保留归属声明**（§4c）：保留源码形式中的全部版权、专利、商标和归属声明。**子目录的 103 个 LICENSE 也要逐个子目录保留**——MIT 同样要求保留版权声明。
- [ ] **NOTICE 传递**（§4d）：本仓库根目录**没有** NOTICE 文件，所以这一条当前不触发。但如果上游后续新增 NOTICE，你的衍生版必须一并传递。
- [ ] **不使用其商标**（§6）：Apache-2.0 不授予商标权。不得使用 "OpenDesign"、其 Logo，也不得暗示官方背书。
- [ ] **保留专利授权链条**（§2）：Apache-2.0 含专利授权，如果被诉专利侵权该授权自动终止。这其实是选 Apache-2.0 而非 MIT 的好处。
- [ ] **无担保**（§5）：代码按"现状"提供，出图质量问题不能向 OpenDesign 追责。
- [ ] **逐个核对子目录授权**：`skills/<name>/` 与 `design-templates/<name>/` 里有独立 LICENSE 的，按各自授权履行；没有的，按仓库根 Apache-2.0。

**产出物**：本次已建立 `THIRD_PARTY_NOTICES.md`（仓库根），把 OpenDesign 和 Hypit 都登记进去。后续每引入一个第三方模块，追加一条。

---

## 4. ⚠️ 高风险发现：`@hypit/hypit` 的授权与多租户冲突

这一条与 OpenDesign 无关，但在盘点依赖时发现，**优先级高于本文件其他所有内容**。

### 4.1 事实

`apps/web/vendor/hypit/node_modules/@hypit/hypit`（v0.2.17，`homepage: https://hypit.ai`，`repository: github.com/hypit-ai/hypit`）的 `package.json` 写的是 `"license": "SEE LICENSE IN LICENSE"`。其 `LICENSE` 自述为：

> Hypit is licensed under a modified version of the Apache License 2.0, with the following additional conditions:

其中两条附加条件与 Lampstage 直接相关：

**第 1(a) 条 —— 多租户服务**
> Unless explicitly authorized by Hypit.AI in writing, you may not use the Hypit source code, or any derivative work of it, to operate a multi-tenant environment, or to offer Hypit's functionality to third parties as a hosted, managed, or software-as-a-service offering.
>
> **Tenant Definition:** Within the context of Hypit, one tenant corresponds to one workspace — the isolated set of projects, artifacts, credentials, and configuration belonging to a single party. Operating an environment in which **two or more parties outside your own organization hold separate workspaces constitutes a multi-tenant service, whether or not a fee is charged.**

**第 1(c) 条 —— LOGO 与版权信息**
> you may not remove or modify the name, LOGO, or copyright information presented in the Hypit command-line interface, its generated run reports and manifests, or any user-facing surface derived from them.

**第 3 条 —— 产出归属（这条对我们有利）**
> Videos, audio, images, manifests, and any other artifacts produced through your use of Hypit belong to you, and this license imposes no conditions on their use — including commercial use.

### 4.2 风险判断

Lampstage 的 Prisma schema 里有 `User`、`ApiKey`、`Session`、`CreditTransaction`、`RechargeOrder`，每个商家有独立账号、独立 API Key、独立额度——**这就是"两个及以上我方组织之外的当事方各自持有独立 workspace"**，按 1(a) 的定义构成多租户服务。而且定义里明确写了 **"whether or not a fee is charged"**，所以"先做受邀账号内测、暂不收费"**不能豁免**。

`DECISIONS.md` 里已经写了"先做受邀账号内测，不接客户视频收费"，说明业务边界是清楚的；但**全仓库文档没有任何一处提到 Hypit 的多租户授权限制**（已检索 `*.md`，`multi-tenant` / `commercial license` / `商业授权` / `多租户` 零命中，也没有 `THIRD_PARTY_NOTICES` 文件）。

### 4.3 建议动作（按优先级）

1. **立刻书面确认**：联系 Hypit.AI 取得书面授权或商业许可，明确"我们的多租户 SaaS 场景是否被覆盖"。在他们书面确认之前，视频功能不要对**我方组织之外**的商家开放。
2. **不要移除 CLI/报告里的 Hypit 名称与 LOGO**（1(c) 条），同时检查我们对外暴露的界面有没有"derived from"它的成分。
3. **评估替换路径**：如果授权谈不下来，商品视频要改成①自研 HTML→MP4 合成管线，或②换用生成式视频供应商。第 2.3 节的 HyperFrames 思路可以自研，但要注意 `@hypit/render-hyperframes` 本身也是 Hypit 的包，不能拿来当自研基础。
4. **产出归属是好消息**：按第 3 条，已经生成的视频归你所有，可商用，不受限制。

### 4.4 边界声明

以上是对 LICENSE 文本的阅读理解，**不构成法律意见**。涉及对外经营，请让法务或执业律师复核，并以 Hypit.AI 的书面答复为准。

---

## 5. 建议推进路径

| 阶段 | 动作 | 依赖 |
|---|---|---|
| 已完成 | 落地品牌体系（`brand-kit.ts` + 3 份档案 + 测试） | 无 |
| 立刻 | 处理 `@hypit/hypit` 授权问题（第 4 节） | 需用户对外沟通 |
| 下一步 | 给 `workbuddy-expert` 的 6 个技能补 `mode` / `capabilities` 字段，参考 OpenDesign 的 SKILL.md front matter | 无 |
| 有条件再做 | 商品视频模板合成路线落地 | 取决于第 4 节结论 |
| 有诉求再做 | 插件 manifest + scaffold/validate 双命令；多 provider 代理层 | 有市场诉求时 |

**始终不做**：fork 整个仓库、引入 Electron 壳、引入 26 种 CLI 适配层。

---

## 6. 复核方式

本文所有数字都可用以下命令复现（在 `_ref/open-design` 目录下）：

```bash
# 授权分布
find . -path ./.git -prune -o -type f -iname 'LICENSE*' -print | wc -l   # 103
grep -rl 'MIT License' --include='LICENSE*' . | wc -l                    # 100
grep -rl 'Apache License' --include='LICENSE*' . | wc -l                 # 3

# 规模
find skills -maxdepth 1 -mindepth 1 -type d | wc -l           # 169
find design-systems -maxdepth 1 -mindepth 1 -type d | wc -l   # 153

# 仓库元数据
curl -s https://api.github.com/repos/nexu-io/open-design
```

依赖授权复核（在 `apps/web` 目录下）：

```bash
cat vendor/hypit/node_modules/@hypit/hypit/LICENSE
python -c "import json;print(json.load(open('vendor/hypit/node_modules/@hypit/hypit/package.json'))['license'])"
```
