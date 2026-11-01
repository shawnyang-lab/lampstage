# 原生竖幅恢复 Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** 在获批功能恢复长任务内，贯通标准图片模型的显式9:16请求、真实记录、原图测量和客户读取，让竖屏首帧制作摆脱反复方图重画。

**Architecture:** 只扩展`lampstage_standard`，`lampstage_hifi`保持方图。数据库画幅为唯一请求事实；输出尺寸/原字节SHA单独测量，不通过改写比例、裁图或拉伸伪造原生结果。默认关闭`LAMPSTAGE_NATIVE_PORTRAIT_ENABLED`，读端始终认识新枚举；开放写入前必须具备兼容回退版本。

**Tech Stack:** 现有Next.js/TypeScript、Prisma/PostgreSQL、sharp0.35.5、OpenLux既有适配器；不增加依赖。

---

## 范围、输入与执行约束

- 上位任务：`tasks/2026-10-26-long-task-functional-recovery.md`；全部核心场景和WorkBuddy验收保持，不以本候选完成缩减目标。
- 候选唯一根：`.codex-tmp/functional-recovery-portrait-20261027/source/`。359项来源是现行生产8f8c镜像的已核冻结输入，父manifest `d08ca50d0ce6a6a9869522ce2c3850ddc04fa62d121bade2c83179ac07638055`。
- 原工作树、旧冻结包及旧工程不覆盖；本计划修改代码路径均相对此候选根，测试/报告另列。当前阶段只做本地候选和隔离数据库验证，不执行生产DDL或部署。
- 原费用授权：3000 Lampstage Token/30图/24新视频；目前已用3图、0新视频、平台扣0、上游未知。实施与离线测试不新增生成；真实验收仍须先预占、一次POST、原ID恢复。
- 不commit/push。技能模板中的提交步骤不适用；不读取`.env`/凭据/受限Hypit，不安装宿主全局依赖。
- 原生比例的像素量化验收选择：允许显示方向宽高比相对9/16误差最多1%，并回显原始编码宽高、EXIF方向及显示宽高。该容差是本产品的候选技术验收规则，不声称是供应商保证或固定像素表。实际内容审核独立。

## 固定接口与文件分工

主线拥有需求、模型/开关、提示词、Prisma/持久化、公共路由和最终集成。provider实施者只拥有`apps/web/lib/providers/`及其专属测试；审查者不改实现。任何跨边界需求先回主线，不并发修改同一文件。

### 公共选型与持久化

```ts
// image-models.ts 保留 IMAGE_MODELS 既有对象形状；新增独立能力函数。
type ImageSelectionOptions = { nativePortraitEnabled?: boolean };
// validateImageSelection(model, aspect, imageSize?, options?)
// 缺省options关闭竖幅；standard+9_16+true才接受，hifi永远不接受9_16。

// image-aspect.ts；完整映射，未知输入拒绝或读为null，不能落入横幅。
const stored = {
  "1_1": "ratio_1_1", "4_5": "ratio_4_5",
  "16_9": "ratio_16_9", "9_16": "ratio_9_16",
} as const;

// image-portrait.ts；仅服务端使用。变更开关需要重建进程配置。
function nativePortraitEnabled(): boolean {
  return process.env.LAMPSTAGE_NATIVE_PORTRAIT_ENABLED === "true";
}
```

### Provider与测量

```ts
// image-requests.ts：前3参数保持兼容；新增第4参数缺省1_1。
buildNano21Request(prompt, references, imageSize?, aspectRatio = "1_1");
// 9_16 -> generationConfig.imageConfig.aspectRatio="9:16"，默认1K也必须显式。
// 老1_1且无imageSize保留原body形状；2K+1_1原body保持。

interface NativeImageMedia {
  width: number; height: number; // 原始编码像素
  display_width: number; display_height: number;
  orientation: number | null;
  byte_length: number; sha256: string; mime: string; full_decode: true;
}
// GenSingleResult.media可选，旧注入适配器不被强迫编造测量。
// resolveImageBytes默认实现完整解码并返回真实media。
// 新9_16缺测量、错误方向/比例、损坏文件均失败，不二次POST。
const withinPortrait = Math.abs(media.display_width * 16 - media.display_height * 9)
  <= media.display_height * 9 * 0.01;
```

成功和失败日志只保存已构造请求的字节长度/SHA、最终prompt的长度/SHA、有序预处理参考的字节数/MIME/尺寸/SHA、已选输出的真实测量。绝不写正文、图片base64、密钥、下载地址或供应商原始响应；原件SHA与预处理PNG SHA分清。超时不伪称已受理/费用0。

## Task 1：Provider竖幅传递与真实测量（独立实施）

**Files:**
- Modify: `apps/web/lib/providers/image-requests.ts`
- Modify: `apps/web/lib/providers/openlux-images.ts`
- Modify: `apps/web/lib/providers/image-io.ts`
- Modify: `apps/web/lib/providers/types.ts`
- Modify: `apps/web/lib/providers/image-diagnostics.ts`（仅新安全错误分类及其白名单）
- Create: `apps/web/lib/providers/image-output.ts`（若使用，承载纯测量校验，不放网络/环境）
- Test: `apps/web/scripts/tests/image-native-portrait-provider.test.ts`

- [ ] 先写真实适配器注入测试：4份有序参考、显式9_16，捕获一次POST；断言正确嵌套而非顶层参数。

```ts
const body = JSON.parse(String(calls[0].init.body));
assert.equal(calls.length, 1);
assert.equal(body.generationConfig.imageConfig.aspectRatio, "9:16");
assert.equal(body.contents[0].parts.length, 5);
assert.equal(body.generationConfig.aspectRatio, undefined);
```

- [ ] 跑测试，记录因当前builder不传比例而失败；依赖/别名错误须先修测试运行时，不当作RED。
- [ ] 实现第4参数及provider透传；不改模型/端点/多图顺序/信号/beforeSend/请求次数。
- [ ] 用真实内存PNG验证90×160、量化误差内竖幅、方图、横图、超容差和损坏文件。需要请求的无效输入在POST前拒；已返回方图的新竖幅请求记response_received+output_aspect_mismatch，无重试。
- [ ] 日志脱敏测试放入正文/URL/密钥哨兵，只允许摘要与数字。旧1_1/2K请求形状和hifi multipart保持。
- [ ] 定向GREEN后交主线规格/代码复查，不能自行发布。

## Task 2：选型、开关、提示词和入口（主线）

**Files:**
- Modify: `apps/web/lib/image-models.ts`
- Modify: `apps/web/lib/image-reference-contract.ts`
- Create: `apps/web/lib/image-portrait.ts`
- Create: `apps/web/lib/image-aspect.ts`
- Modify: `apps/web/lib/mcp-tools.ts`
- Modify: `apps/web/app/api/v1/image-jobs/route.ts`
- Modify: `apps/web/app/api/generation/jobs/route.ts`
- Modify: `apps/web/app/api/v1/capabilities/route.ts`
- Test: `apps/web/scripts/tests/image-native-portrait-contract.test.ts`

- [ ] 新测试先证实：开关关闭仍拒绝standard9_16；开启仅standard允许；hifi、未知比例、未知模型在创建/扣款/供应商调用前拒绝。旧方图行为保持。
- [ ] `buildReferenceImagePrompt`加末位可选aspect参数，缺省1_1保持原字符串；9_16精确改为竖幅说明，完整custom_prompt/角色顺序保持。

```ts
assert.equal(validateImageSelection("lampstage_standard", "9_16").ok, false);
assert.equal(validateImageSelection("lampstage_standard", "9_16", undefined,
  { nativePortraitEnabled: true }).ok, true);
assert.equal(validateImageSelection("lampstage_hifi", "9_16", undefined,
  { nativePortraitEnabled: true }).ok, false);
```

- [ ] REST/网页/MCP输入集合认识9_16，最终统一调用模型矩阵。开关关闭时能力和MCP发现不宣称可生成竖幅。
- [ ] capabilities按模型列启用画幅，同时区分文档支持/部署候选/真实实测；不能把hifi或全部Studio/试用包一起开放。
- [ ] generation最深创建入口也核同一开关，不能绕过路由直写；GenInput始终传选中的aspect。

## Task 3：真实持久化、读取和输出发布（主线）

**Files:**
- Modify: `apps/web/prisma/schema.prisma`（仅隔离候选副本）
- Create: `apps/web/prisma/migrations/20261027000000_native_portrait_aspect/migration.sql`
- Modify: `apps/web/lib/generation.ts`
- Create: `apps/web/lib/image-output-media.ts`
- Modify: `apps/web/app/api/v1/jobs/[id]/route.ts`
- Modify: `apps/web/app/api/generation/jobs/[id]/route.ts`
- Test: `apps/web/scripts/tests/image-native-portrait-persistence.test.ts`

- [ ] 先测试9_16映射不落成ratio_16_9、未知读取为null、旧三值双向映射不变。
- [ ] 仅增加enum值；SQL为以下明确增量，不执行全量历史migrate：

```sql
ALTER TYPE "AspectRatio" ADD VALUE IF NOT EXISTS 'ratio_9_16';
```

- [ ] generation用穷尽映射替代三元兜底，最终多参考prompt传同一aspect。
- [ ] storage写入仍在数据库事务外。每个成功输出绑定真实output ID/原字节SHA与尺寸；输出创建、测量metadata合并和completed在同一事务发布，保留原billing/reference/usage键。旧无测量记录返回null，不猜尺寸。
- [ ] 公共GET回显`aspect_ratio`及每个输出的`media`，请求比例从数据库推导，输出测量不是第二份请求事实。比例错误结果保留安全分类/尝试，不改既有定价、余额、退款策略。
- [ ] 实际新/旧客户端隔离对照验证前，不创建任何生产9_16行。

## Task 4：隔离PostgreSQL与回退证据（主线；独立审查脚本）

**Files:**
- Create: `.codex-tmp/functional-recovery-portrait-20261027/enum-compatibility/` 中固定测试脚本/结果；不得使用生产数据库URL。
- Report: `tasks/reports/functional-recovery-20261026/竖幅枚举与回退实测.md`

- [ ] 准备独立临时PG实例/网络与合成凭据，资源受限，无生产挂载/别名/外部访问；仅主线执行远端操作。
- [ ] 原三值enum+旧客户端读旧行成功；ADD VALUE并提交后，尚无新行时旧客户端读取仍核。
- [ ] 新生成客户端写/读9_16，确认原值不变；旧实际生成客户端读取同一9_16行及历史列表，保存成功或固定错误码，不能预填兼容。
- [ ] 若旧reader失败，正式回退必须使用认识新enum且关闭新9_16写入的兼容版本。不能删除enum或把竖图改写成横图来伪装回退。
- [ ] 新旧imageclient、SQL、脚本身份和清理均留证；生产db/edge/worker不重建，不因隔离观测超时自动重启另一套。

## Task 5：专家与交付、完整候选检查

**Files:** 当前专家候选需新版本，旧0.12.4 ZIP不改；涉及`lampstage-http.mjs`与图片/素材/视频引用文档及新manifest。与API实现隔离，不在前四Task完成前发布。

- [ ] 工具发现支持+显式9_16+原始像素核验三条件写入新文档；旧服务器仍保守报不支持。预算、unknown不重发、完整场景审核保留。
- [ ] 定点测试通过后，对候选执行typecheck和相关图片/视频边界回归；原断言因新合同变化须逐条解释，不为绿灯删负例。
- [ ] 固定生产差异、构建输入、SQL、兼容回退版本及来源清单，独立复查规格与代码。未做不写通过。
- [ ] 生产schema/发布动作在完整可审候选、隔离证据和具体执行授权核清后才执行；不将这份计划视作已执行迁移。
- [ ] 实际发布后，先认证发现/开关/所有权/画幅回显，再在剩余27张授权内预占一张真实竖幅制作；只有实际尺寸和内容都合格才作为视频起态。
- [ ] WorkBuddy原生安装/三连接、源片正常播放听音、旧原ID核验、完整分段/成片、返修/复用/原创仍归主长任务，不能以本候选代替它们。

## 自检与现状

本计划把官方9:16合同、应用传参缺口、数据库事实、实测尺寸和内容接受分开；不新增模型、价格或来源授权。尚未修改实现或执行迁移/构建/部署。本计划是已授权长任务的本地候选实施分解，不改变当前生产和费用账本。上一轮完成了3次真实图片证据、只读诊断和动作更正，属于实际进展；两项人类反馈待到但本地候选工作不依赖它们。
