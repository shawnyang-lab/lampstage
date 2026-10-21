[待执行]
# SPEC S6：供应商隐藏（RunningHub / OpenLux 藏在 Lampstage Key 后面）

日期：2026-10-21
对应 PRD：[Lampstage 商业化下一阶段](../docs/product/2026-10-21-lampstage-platform-prd.md)
沿用并更新：[2026-10-13 对外信息防火墙清单](../docs/product/2026-10-13-vendor-name-scrubbing.md)（当时状态是"待你确认措辞后执行"，**至今没有执行**）

## 0. 三者的关系（用户确认的产品原则）

```
客户（WorkBuddy 专家 / 自己写代码）
   │  只持有：Lampstage API Key（lmp_live_…）
   ▼
Lampstage 平台（lampstage.com /api/v1、/api/mcp）
   │  鉴权、计费、选号、排队、存储、审核
   │  服务器内部持有：RunningHub Key（号池，环境变量）、OpenLux Key（环境变量）
   ▼
RunningHub（视频，AI 应用 API）   OpenLux（图片模型网关）
```

- 客户**只**拿到 Lampstage Key，也只需要它。RunningHub 和 OpenLux 的 Key 只存在服务器上，从不发给客户。
- 客户的请求、费用、结果都只经过 Lampstage。客户付的是 Token，平台付给供应商的成本对客户不可见。
- **产品原则：** 客户能看到的任何地方（API 响应、MCP 工具描述、错误信息、下载链接、网页、专家包文件），都不应出现供应商名称、供应商模型名、供应商任务号、供应商域名、供应商计费单位，也不应透露上游成本。

## 1. 现状核对（2026-10-21，只读）

**已经做到的（密钥层面是安全的）：**
- 客户调用时只用 Lampstage Key 鉴权（`lib/api-key.ts`、`lib/mcp-auth.ts`），供应商 Key 只从服务器环境变量读取，从不出现在任何响应里。
- 图片生成后会重新存到 Lampstage 自己的存储，返回的是我方 URL（`lib/generation.ts` 中的 `putGeneratedImage`），不是供应商链接。
- 视频结果通过 `/api/v1/video-calls/{id}/output` 等我方接口下载，供应商的下载链接只在服务端使用。
- 图片供应商的错误信息已经做了泛化（`openlux-images.ts:121` 只返回"image generation did not complete (HTTP xxx)"）。

**仍然暴露的（名称和信息层面）：**

| # | 位置 | 客户会看到什么 | 严重程度 |
| --- | --- | --- | --- |
| 1 | `lib/mcp-tools.ts:41` 工具描述 | "Render an approved video through **Hypit**" | 高（WorkBuddy 会显示工具描述） |
| 2 | `lib/mcp-tools.ts:44` 工具描述 | "Recover existing unknown **RunningHub** submissions" | 高 |
| 3 | `app/api/v1/video-jobs/[id]/render/route.ts:37` | 错误码 `hypit_worker_unavailable`、"**Hypit** 视频处理服务尚未启动" | 高 |
| 4 | `app/api/v1/video-jobs/[id]/render/route.ts:44` | 任务阶段显示"等待 **Hypit / RunningHub Minimax H3** 生成" | 高（客户查任务时一定会看到） |
| 5 | `lib/video/http.ts:41` | "**RunningHub 01** 视频服务尚未就绪" | 中 |
| 6 | `lib/video/processor.ts:241` | "**Minimax H3 account01** 工作环境尚未就绪"（写入任务 error 字段） | 中 |
| 7 | `lib/video-calls/service.ts:19-21` | 单次调用的返回里有 `provider_receipt: { supplier: "runninghub", task_id: <RunningHub 任务号> }` | 高（直接给出供应商名和供应商任务号） |
| 8 | `lib/image-models.ts:5-6` | 模型 id `nano_banana_21`，显示名 "nano banana 2.1"、"image 2.5" | 中（Google 模型名） |
| 9 | `app/api/v1/capabilities/route.ts:40-43` | "**OpenLux** aliases…"、"provider_default_when_omitted" 等 | 中 |
| 10 | `lib/video/types.ts`、`lib/video/http.ts:50` | `pricing.per_segment_coins`：上游 RunningHub 币数，客户能反推平台成本 | 高（成本泄露） |
| 11 | `lib/generation.ts:1030` → 任务 `failure_reason` → `publicGenerationFailure` | 图片失败原因原样返回，可能带有供应商的 HTTP 错误文本 | 中 |
| 12 | 专家包 `workbuddy-expert/lampstage-creative-expert/` | README、`references/mcp-contract.md`、`skills/image-generation/references/multi-reference-images.md`（写着网关别名 `gemini-nano-banana-2.1`、`gpt-image-2-c`，以及 OpenLux）、`scripts/lampstage-http.mjs:40,43`（RunningHub Minimax） | **最高**（这些文件就装在客户电脑上，客户可以直接打开看） |
| 13 | 本地视频试用专家 `lampstage-local-video-trial/` | 依赖用户本机安装官方 Hypit，并在文档中写明 | 另议：这条产品线本身就是"本机 Hypit + Lampstage API"，隐藏的成本很高，见 §4 |

## 2. 目标

1. 上表 1–12 全部改成平台自有的说法，例如"Lampstage 渲染服务"、"创境·标准画质 / 创境·高保真"、"平台任务号"。
2. 对外的模型 id 改成平台自己的名字（`lampstage_standard`、`lampstage_hifi`），**保留旧 id 作为别名**，兼容已经发出去的专家包，持续一个过渡期。
3. 供应商任务号不对外。内部仍然保存，用于对账（写入 S4 的成本记录）。
4. 对外计价只用 Token，去掉上游币数。
5. 加一道自动检查：在 CI 或本地测试里扫描对外字符串和专家包，命中供应商词就判定失败，防止以后又写进去。

## 3. 设计要点

- 新建一个**对外文案映射表**（例如 `lib/public-vocabulary.ts`），所有客户能看到的阶段名、错误信息、模型名都从这里取。内部代码标识符（`hypit-runner.ts`、`H3_ENDPOINT` 等）不改，客户看不到这些，改它们风险大、收益小。去 Hypit（S3）完成后，这些标识符会自然消失。
- 已经写进数据库的任务 `stage`、`error` 文本：读取时再过一遍映射；不批量改历史数据。
- `provider_receipt` 改成 `{ submitted_at }`，`task_id` 去掉。如果客户需要追踪，提供我方 `job_id` 即可。
- 模型 id：`validateImageSelection` 同时接受新旧两种 id；响应只回显新 id；`capabilities` 列出新 id，并把旧 id 标为 deprecated。
- 专家包：发新版本（0.12.0），文本全部改成平台说法。冻结的旧版本包不动，只在发布导航里标为"旧版"。
- 自动检查：`scripts/tests/vendor-concealment.test.ts`。
  - 范围：MCP 工具定义、`capabilities` 的完整响应、各路由的错误文案常量、`public-vocabulary.ts`、专家包目录（`tests/` 除外）。
  - 规则：`/hypit|runninghub|minimax|\bh3\b|openlux|nano.?banana|gemini|gpt.?image|RH ?币/i` 命中即失败。

## 4. 需要用户拍板

1. 对外品牌名用什么：图片模型叫"创境·标准画质 / 创境·高保真"？视频叫"创境渲染"？
2. 旧模型 id 的兼容期多长（建议 60 天）。
3. 本地视频试用专家（0.1.x）怎么处理：
   - (a) 保持现状，只发给内部和少量可信用户（它本来就要求用户自己装官方 Hypit）；
   - (b) 停止分发，等 S3 去 Hypit 完成后改成纯平台版。
   我建议 (a)+(b)：现在只给内部用，以后用平台版替代。

**用户答复（2026-10-21）：1–3 全部同意建议。** 即：
1. 图片模型对外名「创境·标准画质 / 创境·高保真」，视频叫「创境渲染」；
2. 旧模型 id 兼容期 60 天；
3. 本地试用专家 0.1.x 按 (a)+(b)：现在只给内部和少量可信用户，S3 完成后由平台版替代。

## 5. 验收

- `vendor-concealment.test.ts` 通过，并贴出实际输出。
- 用测试 Key 真实调用 `capabilities`、`get_job`、`tools/list`，响应里没有供应商词。这一步不产生费用。
- 已发出的旧专家包（旧 id）调用仍然正常：用兼容性测试验证。
- 遵守 `AGENTS.md` 红线：不 commit、不部署、不读密钥；不改冻结包的字节。

## 执行记录

（执行者追加）
