[待验收]
# SPEC S6：供应商隐藏（RunningHub / OpenLux 藏在 Lampstage Key 后面）

日期：2026-10-21
对应 PRD：[主PRD](../docs/product/2026-10-21-lampstage-platform-prd.md) CR09、§4客户信息和费用边界。
沿用并更新：[2026-10-13 对外信息防火墙清单](../docs/product/2026-10-13-vendor-name-scrubbing.md)（当时状态是"待你确认措辞后执行"，**至今没有执行**）

> 上一行“至今没有执行”为当时记录，后续实现/候选检查见本规格执行记录；生产状态另验。当前客户Token和内部供应商成本必须分权限，普通API、网站、专家包都不能泄露上游信息；credits_unlimited不赋予管理员权限。新增合同见[B02](2026-10-25-b02-contract-spec.md)，执行范围见[SPEC导航](README.md)。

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

### 2026-10-21 第一轮（Claude）：离线实现

**用户补充（执行中）**：当前版本属于内部测试，暂不对客户输出。所以视频报价这次**不改数字和字段结构**（`max_coins`、`per_segment_coins`、`video_coins` 等保留），只去掉"RH 币"这类供应商字样。报价改成段数还是 Token，等 S4 定价时一起处理。

**做了什么**

1. 新建对外文案表 `lib/public-vocabulary.ts`，包括：
   - 品牌名：创境·标准画质 / 创境·高保真 / 创境渲染；
   - 渲染排队、服务未就绪等对外文案；
   - 供应商词扫描规则 `VENDOR_TERM_PATTERN`；
   - 读取时转述函数 `publicJobText()`：旧文本按表替换；其他仍含供应商词的整句换成通用说法；"RH 币"去掉单位。数据库里的历史数据不改。
2. SPEC §1 表中第 1–11 条：
   - MCP 工具描述（`render_video_job`、`reconcile_video_job`、`create_image_job`）已去掉 Hypit / RunningHub。
   - render 路由：错误码 `hypit_worker_unavailable` 改为 `render_worker_unavailable`，排队阶段改为"等待创境渲染"。已确认专家包和测试都没有按这个错误码的值做判断。
   - `lib/video/http.ts`、`processor.ts`、`sixref-processor.ts` 中的"RunningHub 01 / Minimax H3 account01 / 六图 account01"文案都改成从文案表取。
   - 单次视频调用的 `provider_receipt` 只返回 `{ submitted_at }`。供应商任务号 `provider_task_id` 仍保存在服务器内部，用于对账。
   - 视频任务的 `stage` / `error` 在 4 个对外读取点统一经 `publicJobText` 转述：`/api/v1/jobs/:id`、`jobView`、`summarizeVideoJob`、`callView`。
   - `capabilities`：去掉 `api_model`（上游模型名）；OpenLux 字样改成中性说法；`provider_default_when_omitted` 改为 `default_when_omitted`。
   - 图片失败原因 `publicGenerationFailure`：含供应商词、URL 或原始 JSON/HTML 的，换成"图片生成未完成，请稍后重试。"。完整原文仍保存在数据库，只有后台能看到。
   - 预算提示里的"RH 币"去掉单位。
3. 模型改名与兼容：
   - `IMAGE_MODELS` 新增 `publicId`（`lampstage_standard` / `lampstage_hifi`），`name` 改为品牌名。
   - 内部 id（`nano_banana_21` / `image_25`）不变：数据库元数据、供应商适配器、Agent 会话都继续用它。
   - `validateImageSelection` 和 MCP 参数校验同时接受新旧两种 id。
   - 所有对外响应只回显新 id：`image-jobs` POST、`generation/jobs` POST/GET、`my/jobs`、`v1/jobs/:id`、`account/usage`。
   - `capabilities` 新增 `legacy_model_ids: { accepted_until: "2026-12-20" }`。这里不点名旧 id，因为旧 id 本身就是上游模型名。
4. 专家包 0.12.0：
   - 9 个文件中的供应商词全部清除。桥接脚本的模型 enum 改为新 id，握手版本改为 0.12.0。
   - 离线校验器 `validate_expert_release.py` 增加 0.12.0 版本支持，另有 1 个校验器测试的"不存在版本"示例从 0.12.0 改为 0.13.0。
   - 打包后生成 ZIP、manifest、sha256、validation.json 和发布说明。
   - 发布导航已更新：0.11.4 标为旧版，本地试用 0.1.x 标为"仅限内部"。
5. 自动检查 `scripts/tests/vendor-concealment.test.ts`，共 9 项：
   - 扫描规则自检；
   - MCP 工具定义、`capabilities` 完整响应、对外文案表、单次调用视图、历史文本转述、图片失败原因；
   - 专家包目录扫描（排除 `tests/`、`avatars/`）；
   - 旧 id 兼容：模拟旧专家包通过 MCP 用旧 id 下单。

**改了哪些文件**

- 网站代码，新增 1 个：`lib/public-vocabulary.ts`。
- 网站代码，修改 19 个：
  - `lib/`：`image-models.ts`、`mcp-tools.ts`、`provider-errors.ts`、`providers/index.ts`、`billing/usage.ts`、`video-calls/service.ts`、`video/{consent,http,job-lifecycle,processor,repository,sixref-processor}.ts`；
  - 路由：`app/api/v1/{capabilities,image-jobs,jobs/[id],video-jobs/[id]/render}/route.ts`、`app/api/generation/jobs/route.ts`、`app/api/generation/jobs/[id]/route.ts`、`app/api/my/jobs/route.ts`。
- 测试，新增 1 个：`apps/web/scripts/tests/vendor-concealment.test.ts`。
- 测试，修改 4 个：
  - `image-model-selection.test.ts`、`image-reference-mcp.test.ts`：断言改为新的对外名称；
  - `scripts/tests/image-expert-bridge.test.mjs`、`local-upload-connector-expert.test.mjs`：模型名和握手版本改为新值。
- 专家包与发布物：
  - 源码 9 个文件；
  - `validate_expert_release.py`、`validation/test_validate_expert_release.py`；
  - `releases/lampstage-creative-expert-0.12.0.{zip,manifest.json,sha256,validation.json,release.md}`；
  - `releases/README.md`、`workbuddy-expert/README.md`。

**验证**（在 Linux 副本上进行：HEAD 加上本次改动的文件，与 HEAD 基线逐项对比）

- `tsc --noEmit`：55 个错误，和基线完全相同，涉及的文件一致，本次改动没有新增错误。这 55 个都来自副本缺 playwright 和 tailwind 依赖。
- 网站 tsx 测试，全部 142 个文件：
  - 基线 910 通过 / 35 失败；改动后 919 通过 / 35 失败。
  - 多出的 9 个通过就是新增的 `vendor-concealment`。其余每个测试文件的通过数和失败数都和基线一致。
  - 35 个失败都是既有噪声：需要 Postgres 或浏览器运行环境，以及 `mcp` / `character-library-mcp` 的工具数量断言（26 对 27）。
- `vendor-concealment.test.ts`：9/9 通过。
- 专家包 Node 测试，10 个文件：每个文件和基线一致，共 94 通过 / 1 失败。
  - 那 1 个失败是 `image-expert-bridge` 的 schema 对比，基线里也失败。原因是桥接脚本从未加入 `image_size` 参数，属于既有问题，本次没有处理。
- 离线校验器：45/45 通过。0.12.0 ZIP 校验结果为 `verified`（握手 0.12.0，28 / 2 工具），ZIP 内供应商词 0 命中。
- 冻结旧包 0.11.0–0.11.4 和本地试用 0.1.7：SHA-256 与改动前一致。

**未做与限制**

- **SPEC §5 第 2 条"用测试 Key 真实调用线上接口"没有做。** 这一步要等 WorkBuddy 按发布手册把本次改动部署上线后才能做。本轮只有离线验证，不能当作线上验收。
- 视频报价的字段名和数字没改，原因见上方用户补充。
- 后台 `/admin` 仍显示供应商名（只有运营能看到），不在范围内。
- 内部标识符没改，按 SPEC §3：`hypit-runner.ts`、`runninghub.account01` 账号标识、`OPENLUX_API_KEY` 等。
- 本地试用专家 0.1.x 的内容没改，只在导航里标为"仅限内部"。
- 桥接脚本缺少 `image_size` 参数，这是既有问题，不在本 SPEC 范围内。

**上线顺序提醒**：先部署服务器，再分发 0.12.0 专家包。0.12.0 用的是新模型名，旧服务器不认识；旧包在新服务器上可以继续用到 2026-12-20。

**用于复刻目的触碰 Hypit 源码：否。** 没有读取 `vendor/hypit/**` 下的任何文件。

**未 commit、未 push、未部署，没有执行迁移，没有读取密钥，没有付费调用。** 工作区里另有别人同时进行的页面和样式改动（账号页、首页、`globals.css` 等，S5 视觉方向），本次没有碰。
