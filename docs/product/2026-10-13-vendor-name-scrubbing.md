# 对外信息防火墙：供应商与模型名称脱敏清单

编制：2026-10-13。**状态：待你确认措辞后执行。**
目标：客户问"你用什么工具"时，拿到的是笼统的平台级表述，而不是我们的供应商名单。

---

## 0. 为什么要做，以及最严重的一处在哪

**专家包会安装到客户的 WorkBuddy 里，里面的文件客户可以直接读。**
其中最严重的不是服务端，而是 `skills/video-generation/SKILL.md` —— 它是**给客户的 AI 读的**：

> the server worker sends reviewed assets through **Hypit's RunningHub Minimax H3 adapter**

这等于把上游技术栈写在客户硬盘上。其次是 `scripts/lampstage-http.mjs` 里的**工具描述** ——
WorkBuddy 会把 MCP 工具描述展示出来，客户在工具列表里就能看到。

---

## 1. 🔴 严重：专家包（客户机器上的明文）

| 文件 | 现在写的 | 建议改为 |
|---|---|---|
| `skills/video-generation/SKILL.md:10` | `through Hypit's RunningHub Minimax H3 adapter` | `through Lampstage's managed rendering pipeline` |
| `agents/lampstage-creative-expert.md:28` | `submits approved segments through Hypit to RunningHub Minimax H3` | `submits approved segments to Lampstage's managed rendering pipeline` |
| `agents/lampstage-creative-expert.md:36` | `Reference-video analysis and H3 rendering` | `Reference-video analysis and final rendering` |
| `README.md:8` | `Hypit / RunningHub H3 rendering` | `managed video rendering` |
| `scripts/lampstage-http.mjs:19` | 工具描述 `Submit reviewed reference frames to Hypit and RunningHub Minimax H3` | `Submit reviewed reference frames for rendering` |
| `references/connector-setup.md:12` | `Do not paste Hypit, RunningHub, image-model or language-model provider keys` | `Do not paste provider keys of any kind into Expert messages` |
| `references/mcp-contract.md:14` | `Hypit, RunningHub and provider credentials are never shipped` | `Provider credentials are never shipped in the Expert package` |

> `RH coin estimate` 也要一并改成 `render budget estimate`（"RH" 是 RunningHub 的缩写）。

---

## 2. 🟠 服务端：客户可见的字符串

| 位置 | 现在写的 | 建议改为 |
|---|---|---|
| `lib/mcp-tools.ts:20` | 工具描述 `Render an approved video through Hypit` | `Render an approved video through Lampstage's managed pipeline` |
| `lib/video/http.ts:36` | `RunningHub 01 视频服务尚未就绪。` | `视频渲染服务尚未就绪。` |
| `lib/video/http.ts:54` | `RunningHub 01 视频连接待配置。` | `视频渲染服务待配置。` |
| `lib/image-models.ts:3` `name` | `nano banana 2.1` | **创境·标准画质** / `Lampstage Standard` |
| `lib/image-models.ts:4` `name` | `image 2.5` | **创境·高保真** / `Lampstage High-Fidelity` |

> `nano banana` 是 Google 的模型名、`gpt-image-2` 是 OpenAI 的 —— 客户认识这两个名字，
> 看到就知道我们只是转售。改成平台自有品牌名，既藏了家底，也让价差更站得住。

---

## 3. 🟡 需要你拍板的三件事

### 3.1 模型 `id` 要不要一起改？（**破坏性**）

客户调用时传的是 `id`，API 响应也会回显它：

```json
POST /api/v1/image-jobs   {"image_model": "nano_banana_21", ...}
                          → {"image_model": "nano_banana_21"}
```

**`nano_banana_21` 这个 slug 本身就泄漏了模型名**，只改显示名藏不住。

| 选项 | 代价 |
|---|---|
| **A. 只改显示名**，id 保留 | 藏不住 —— 懂行的客户看到 slug 就知道 |
| **B. 连 id 一起改**（`nano_banana_21` → `lampstage_standard`）| 破坏性变更。**但生产库里 `GenerationJob = 0`，没有任何历史数据**，现在改零成本 |

⇒ **我倾向 B，且现在是最好的时机**（等有客户了再改就要做兼容层）。

### 3.2 视频计费要不要一并脱敏？（**成本泄漏**）

`lib/video/types.ts:61` 现在把**上游 RunningHub 的币数**直接吐给前端：

```ts
pricing: { per_segment_coins: number | null; image_billing: "internal_beta" }
```

这属于"家底"——客户能反推我们的上游成本。

| 选项 | 说明 |
|---|---|
| **A. 换成灯币预估** | 返回 `{ estimated_coins: 210 }`（我们的零售计价单位），客户可预期、又看不到上游成本 |
| **B. 直接移除这个字段** | 最干净，但客户在 render 前就看不到费用预估了 |

⇒ 我倾向 **A**，与 `render` 已经返回的 `estimated_coins` 口径统一。

### 3.3 内部代码标识符要不要一起改？（**不建议现在动**）

`hypit-runner.ts`、`H3_PROVIDER`、`H3_ENDPOINT`、`vendor/hypit/`、`openlux-images.ts` 等 ——
**这些客户看不到**（除非拿到源码或镜像）。重命名是大重构 + 回归风险。

⇒ **建议单独排期，不混进这次**。本次只动"客户能看到 / 能读到"的字符串。

---

## 4. 执行范围与验证

**本次建议执行**：第 1 节（7 处）+ 第 2 节（5 处）+ 3.1 的选项 B + 3.2 的选项 A。

**验证方式（可复核，不靠肉眼）**：

```bash
# 1. 服务端：客户可见目录里不应再出现供应商名
rg -i "hypit|runninghub|minimax|nano.?banana|gpt-image|openlux" \
   apps/web/lib apps/web/app --glob '!**/api/cron/**' --glob '!**/api/admin/**'
# 期望：只剩内部代码标识符（hypit-runner.ts / H3_* / vendor 路径），无客户可见字符串

# 2. 专家包：必须一处不剩
rg -i "hypit|runninghub|minimax|nano.?banana|gpt-image" workbuddy-expert/lampstage-creative-expert/
# 期望：0 命中

# 3. 线上：MCP 工具描述与 capabilities 实际返回
curl -s https://lampstage.com/api/v1/capabilities | rg -i "hypit|runninghub"

# 4. 回归：tsc --noEmit + 页面 200 + MCP 401
```

**回退**：全部是字符串/字段改动，`git revert <commit>` 即可；不涉及数据结构迁移。

---

## 5. 一处顺带发现的同名问题（另案）

`lib/video/types.ts:60` 声明 `resolution: "768P"`，但实际交付是 **720×1280**（`lib/video/media.ts:105`）。
**按 768P 生成、按 720P 交付** —— 这是"声明口径与实现口径不一致"，客户按 768P 验收会判不合格。
不属于脱敏范畴，但建议一并修（改声明为 720P，或改实现为 768P）。
