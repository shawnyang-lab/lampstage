# Lampstage 视频准备恢复：WorkBuddy 执行计划

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox syntax for tracking. WorkBuddy 若没有这些技能，直接按下面的任务和验收条件执行，不要因此中止或要求用户安装技能。

**Goal:** 修复视频下载关闭死锁，完整支持本次 16.3 秒参考片，补齐超时、任务进展和暂停保护，在不调用付费生成模型的前提下完成部署与基础验收。

**Architecture:** 保留现有 PostgreSQL 队列、串行 worker、租约和用户审核后渲染机制。采用自动关闭的流式下载、可取消的有界 I/O，以及视频专属运行开关。参考片总时长统一为 4–30 秒，上游每段仍为 4 或 5 秒。

**Tech Stack:** Next.js 14、TypeScript、Prisma/PostgreSQL、Node.js 22、AWS SDK v3 兼容 COS、FFmpeg、Hypit/RunningHub、Docker Compose。

---

## 0. 给 WorkBuddy 的执行指令

请按本计划完成实现、回归测试、相关文件提交，以及按现有部署授权进行受控部署。最终停在“基础修复和免费预检已验证，等待用户批准真实生成”的状态。

**当前不授权消耗生成模型积分。** 不自动调用图片生成、H3 build、prepare API、render API 或可能继续提交任务的 `runtime up`。prepare 本身会生成参考图，也属于付费边界。不得切换到本地 H3 通道绕过本约束。

本计划中的 30 秒是平台参考片总时长目标，不是让上游单次生成 30 秒。不裁剪、加速或替换用户原始 16.3 秒视频。若实现时发现无法安全支持此目标，保留素材并报告具体失败，不擅自改成 15 秒成片。

不在本轮改造计费系统、模型商业命名、保密方案、网站入口或人物锚点协议；不替换图片模型或 RunningHub account 02。素材入库不代表人物锚点已经接入视频模型，这部分不列为本次已验证能力。

### 执行环境

| 项目 | 当前已核实值；执行前重新确认 |
|---|---|
| 本地仓库 | `C:/Users/boss0/Desktop/05-项目文件夹/网站制作/lamp-saas-mvp` |
| 生产服务器 | 香港 `<PROD_SERVER_IP>`，不是旧广州服务器 |
| SSH | `ssh -i ~/.ssh/lampstage_deploy_ed25519 ubuntu@<PROD_SERVER_IP>` |
| 生产仓库 | `/srv/lampstage/repo` |
| Compose 目录 | `/srv/lampstage/repo/infra/tencent` |
| 服务 | `web`、`worker`、`edge`、`db`；Docker 命令需要 sudo |
| 已观察 HEAD | `d3df837`；若已变化，先核对差异，不覆盖更新 |
| 已观察 Node | `v22.23.3` |
| 已观察模型工作流 | `2102537586127491074`，account 01 |

仓库有其他未提交修改及已暂存的 Expert 文件重命名。不要 `git add .`、`git reset --hard` 或覆盖这些修改。本轮已有的 `apps/web/lib/video/storage.ts` 补丁需要修订，不能将别人的改动当作可丢弃内容。

## 1. 已有证据，先阅读再实现

详细报告：`docs/deployment/2026-10-14-video-prepare-worker-investigation.md`。

**精确根因：** `pipeline` 已收到源流 end/close、目的流 finish 并返回；随后 `await handle.close()` 因 FileHandle 写入流设置 `autoClose: false` 而等待未释放引用。不能继续写成“AWS SDK 不发 end，所以 pipeline 一直不返回”。

两种替代方式已经在独立诊断进程实测：

- `pipeline(body, createWriteStream(path))`：真实 COS 素材 360 ms 完成，大小和内容一致。
- 当前未提交的 `transformToByteArray + fs.writeFile`：同一源素材约 1.3 秒完成，大小和内容一致。

本计划选择前者，避免把整份大视频缓冲进内存；同时补临时文件、真实字节计数、超时及取消。

### 任务和素材

| 任务 | 正确 ID | 调查时状态 |
|---|---|---|
| v1 | `cmv6pa2qj000lpg0jfqgq74pk` | attention |
| v2 | `cmv6rajjm001gn70j295ldhfv` | preparing，revision=2 |
| v3 | `cmv6upax0002sn70jxu0ovl93` | queued，revision=1 |

三者在调查时 `imageCalls=0`、`segments=[]`，还没有进入这些视频任务的参考帧或 H3 调用。执行时重新读取，不能使用旧快照盲改。

- v3 源视频资产：`cmv6uoscn002nn70j361cu8r6`。
- 产品图资产：`cmv6p9pqd000jpg0jafhd3ho0`。
- 源片：5,873,730 字节、H.264/AAC、1080×1920、16.300 秒，解码通过。
- 已在 COS 内部保存；后续不依赖 uguu 原链接，禁止以外链过期为由反复重传或新建付费任务。
- 旧巡检文本将 v3 ID 中的 `x` 写成了 `v`。只核对用户既有巡检配置，不新增另一个重复巡检。

## 2. 文件与职责

下面均相对本地仓库根目录；标为新增的文件尚不存在，需由执行方创建。

| 文件 | 责任 |
|---|---|
| `apps/web/lib/video/storage.ts` | 源视频/片段下载的流生命周期和有界 I/O |
| `apps/web/lib/video/download-stream.ts`（新增） | 可单测的字节限额、超时、取消、临时文件写入 |
| `apps/web/lib/video/control.ts`（新增） | 视频 worker 暂停、视频付费提交开关 |
| `apps/web/lib/video/processor.ts` | 明确阶段、进展时间、租约失效取消、提交前检查 |
| `apps/web/scripts/video-worker.ts` | 暂停时不领取任务、停止时取消当前可取消操作 |
| `apps/web/lib/video/repository.ts` | 保留 CAS/lease 防重复提交，不用心跳冒充业务进展 |
| `apps/web/lib/video/{media,types,http,consent}.ts` | 4–30 秒契约、免费素材校验、分段和费用范围 |
| `apps/web/lib/video/{hypit-runner,image-reference}.ts` | 真正付费调用前的开关和租约复核 |
| `apps/web/lib/storage.ts` | 为视频读取产品图增加可选 signal/限额，兼容现有图片调用 |
| `apps/web/lib/providers/{types,openlux-images,image-io}.ts` | 传递视频取消信号；对共享接口只增加可选参数，不改图片通道选择或重试策略 |
| `apps/web/app/api/v1/video-jobs/[id]/{prepare,render}/route.ts` | API 暂停/禁止付费响应 |
| `apps/web/app/api/videos/projects/[id]/{prepare,generate,reconcile}/route.ts` | 旧入口同样受控，不能旁路 |
| `apps/web/app/api/v1/{jobs/[id],capabilities}/route.ts` | 返回真实进展时间、统一能力限制 |
| `apps/web/scripts/video-preflight.ts`（新增） | 只读免费素材预检，禁止调用 processor |
| `apps/web/scripts/video-upstream-check.ts`（新增） | RunningHub 只读鉴权/工作流配置检查 |
| `apps/web/scripts/tests/video-download.test.ts`（新增） | 下载生命周期和故障回归 |
| `apps/web/scripts/tests/video-controls.test.ts`（新增） | 暂停、付费边界与延迟完成回归 |
| `apps/web/scripts/tests/{video-pipeline,video-boundaries}.test.ts`、`scripts/tests/video-runner.test.ts` | 时长、完整尾段、租约、回执兼容 |
| `apps/web/package.json`、`infra/tencent/.env.prod.example` | 测试入口及安全默认配置 |
| `workbuddy-expert/lampstage-creative-expert/skills/video-generation/SKILL.md` | 本轮只同步时长及 prepare 会调用参考图模型的事实，不混入名称改造 |

## Task 1：修复文件关闭死锁并增加有界下载

- [ ] **先写能暴露旧实现挂起的回归。** 在独立测试进程运行旧 FileHandle 模式，以短 deadline 断言它未正常返回；测试结束关闭该进程，不能让整个测试套件挂住。随后针对新 helper 测成功和失败路径。
- [ ] **创建 `download-stream.ts`，暴露以下精确契约。** 不能使用 `autoClose: false`。

```ts
import { createWriteStream } from "node:fs";
import { mkdir, rename, rm } from "node:fs/promises";
import path from "node:path";
import { randomUUID } from "node:crypto";
import { Readable, Transform } from "node:stream";
import { pipeline } from "node:stream/promises";

export type DownloadInput = {
  target: string;
  maxBytes: number;
  timeoutMs: number;
  signal?: AbortSignal;
  open: (signal: AbortSignal) => Promise<{
    body: Readable;
    expectedBytes?: number;
  }>;
};

export async function downloadStreamToFile(input: DownloadInput): Promise<number> {
  if (!Number.isSafeInteger(input.maxBytes) || input.maxBytes <= 0 ||
      !Number.isSafeInteger(input.timeoutMs) || input.timeoutMs <= 0) {
    throw new Error("invalid_download_limits");
  }
  const controller = new AbortController();
  const abort = () => controller.abort();
  if (input.signal?.aborted) abort();
  else input.signal?.addEventListener("abort", abort, { once: true });
  const timer = setTimeout(abort, input.timeoutMs);
  const temp = `${input.target}.${randomUUID()}.part`;
  let body: Readable | undefined;
  let bytes = 0;
  try {
    controller.signal.throwIfAborted();
    await mkdir(path.dirname(input.target), { recursive: true });
    const opened = await input.open(controller.signal);
    body = opened.body;
    controller.signal.throwIfAborted();
    const expected = opened.expectedBytes;
    if (expected !== undefined &&
        (!Number.isSafeInteger(expected) || expected <= 0 || expected > input.maxBytes)) {
      throw new Error("invalid_download_length");
    }
    const limit = new Transform({
      transform(chunk: Buffer, _encoding, callback) {
        bytes += chunk.byteLength;
        callback(bytes > input.maxBytes ? new Error("download_too_large") : null, chunk);
      },
    });
    await pipeline(body, limit, createWriteStream(temp, { flags: "wx", mode: 0o600 }),
      { signal: controller.signal });
    if (bytes === 0 || (expected !== undefined && bytes !== expected)) {
      throw new Error("download_length_mismatch");
    }
    controller.signal.throwIfAborted();
    await rename(temp, input.target);
    return bytes;
  } finally {
    clearTimeout(timer);
    input.signal?.removeEventListener("abort", abort);
    body?.destroy();
    await rm(temp, { force: true });
  }
}
```

上面是核心实现基线。`open` 必须真的把 signal 传到网络层；不能拿一个忽略 signal 的 Promise 包进 helper 就声称有超时。总超时已覆盖永不结束/长时间无数据的流，不必为本轮另造复杂限速或空闲监控系统。

- [ ] **接入 `privateDownloadTo` 的 COS 分支：** 保留 key 校验，用 `s3().send(command, { abortSignal: signal })`，将 `Body` 和 `ContentLength` 交给 helper。默认 `maxBytes = VIDEO_MAX_BYTES`、总超时 120,000 ms，支持传入父 signal。当前生产 Body 是 Node Readable；缺少 Body 明确报错并关闭响应。
- [ ] **本地存储分支也使用同一临时文件语义：** `fs.stat` 得到期望长度、`createReadStream(localPath(key))` 作为 body；失败不覆盖已有目标。不要先删除旧目标再 rename。
- [ ] **源视频调用额外核对数据库资产的 size_bytes。** 不只信 Content-Length；流量真实计数和最终长度不一致时失败。
- [ ] **同一 processor 内的其他 COS 读写也有明确超时。** 至少覆盖 `privateRead/privateWrite/privateUploadFile` 以及产品图 `getObjectBytes`。小图片缓冲允许，但新增 signal 必须覆盖 HTTP/S3 响应体读取，不仅是请求头返回。保持现有非视频调用兼容。
- [ ] **修正错误注释。** 写清“FileHandle 写流禁用自动关闭导致 close 等待”；不要继续宣称 SDK 不发 end，或 `transformToByteArray` 不依赖流结束。

至少加入以下可直接运行的测试骨架，再补表内其他用例：

```ts
import test from "node:test";
import assert from "node:assert/strict";
import { mkdtemp, readFile, readdir, rm, writeFile } from "node:fs/promises";
import { Readable } from "node:stream";
import os from "node:os";
import path from "node:path";
import { downloadStreamToFile } from "../../lib/video/download-stream";

test("download returns after writing exact bytes", { timeout: 3000 }, async () => {
  const root = await mkdtemp(path.join(os.tmpdir(), "lamp-download-test-"));
  try {
    const target = path.join(root, "source.mp4");
    const data = Buffer.alloc(1024 * 1024, 7);
    const count = await downloadStreamToFile({ target, maxBytes: data.length,
      timeoutMs: 1000, open: async () => ({ body: Readable.from([data]), expectedBytes: data.length }) });
    assert.equal(count, data.length);
    assert.deepEqual(await readFile(target), data);
    assert.deepEqual(await readdir(root), ["source.mp4"]);
  } finally { await rm(root, { recursive: true, force: true }); }
});

test("unfinished stream aborts without replacing an existing target", { timeout: 3000 }, async () => {
  const root = await mkdtemp(path.join(os.tmpdir(), "lamp-download-test-"));
  const source = new Readable({ read() {} });
  try {
    const target = path.join(root, "source.mp4");
    await writeFile(target, "original");
    await assert.rejects(downloadStreamToFile({ target, maxBytes: 100, timeoutMs: 80,
      open: async () => ({ body: source }) }));
    assert.equal(source.destroyed, true);
    assert.equal(await readFile(target, "utf8"), "original");
    assert.deepEqual(await readdir(root), ["source.mp4"]);
  } finally { source.destroy(); await rm(root, { recursive: true, force: true }); }
});
```

| 额外用例 | 必须断言 |
|---|---|
| 未给 Content-Length | 有实际限额，正常 EOF 后成功 |
| 实际数据超限/长度不符/空流 | reject，旧目标不变，无 part 文件 |
| 源流中途报错 | 两端关闭，函数有界返回 |
| 请求在返回 Body 前挂起 | SDK abortSignal 生效，函数有界返回 |
| 磁盘写失败 | 不覆盖旧文件，源流被取消 |
| 父 signal 取消 | 请求和流真正取消，无后续模型调用 |
| 本地文件分支 | 同样保持临时文件、长度验证、成功后替换 |

检查 Windows 测试清理的路径来自本测试 mkdtemp，禁止按未验证的计算目录递归删除。

## Task 2：视频专属暂停与付费开关

先加入开关，再进行任何恢复部署。新增 `control.ts`：

```ts
export function videoWorkerPaused(env: NodeJS.ProcessEnv = process.env): boolean {
  return env.VIDEO_WORKER_PAUSED?.trim() !== "false";
}
export function videoPaidGenerationEnabled(env: NodeJS.ProcessEnv = process.env): boolean {
  return env.VIDEO_PAID_GENERATION_ENABLED?.trim() === "true";
}
export function assertVideoPaidGenerationEnabled(env: NodeJS.ProcessEnv = process.env): void {
  if (!videoPaidGenerationEnabled(env)) {
    throw new Error("video_paid_generation_disabled");
  }
}
```

- [ ] `.env.prod.example` 写入安全默认值：

```dotenv
VIDEO_WORKER_PAUSED=true
VIDEO_PAID_GENERATION_ENABLED=false
```

- [ ] worker 在 `videoWorkerPaused() || !videoPaidGenerationEnabled()` 时不调用 `claimJob`，只报告暂停状态和存活情况；`claimJob` 本身会更新过期记录，不能拿它做只读检查。新进程缺失或非法开关值也应关闭。免费预检使用独立 CLI，不靠放开领取开关运行。
- [ ] `requireVideoWorker` 和网页/v1 的 prepare、render、reconcile 入口统一检查控制状态，返回可理解的维护/未允许生成响应。保留 get_job 和素材只读访问。
- [ ] capabilities 能表达暂停，`ready` 不得因数据库和密钥存在而显示视频已可用。`/api/v1/capabilities` 同步 `video.replicate` 的运行状态和时长限制，禁用暂停状态的公共缓存；不要破坏现有 `capabilities` 数组形状和 MCP 读取方式。
- [ ] 在 `processor` 调用 `generateReference` 前检查开关和租约；检查应在读取帧完成之后，付费调用意图写入之前，避免“准备输入很久后继续用旧授权”。
- [ ] 在 `image-reference.ts` 的真实 provider.generate 边界再检查开关，防止直接调用绕过 processor。必要时给 input 增加 `beforeSubmit?: () => Promise<void>`，在调用 provider 前 await，传入 processor 的租约检查。
- [ ] 在 `hypit-runner.ts` 的 `submitH3` input 同样增加可选 `beforeSubmit` 回调。在真正执行 `build` 前，再次检查开关、租约和当前 renderConsent；紧邻现有持久化 intent/receipt 流程，不删除现有重复提交保护。runner 使用其注入的 `env`，不要使模拟测试误读生产环境。
- [ ] 提交回调读取当前数据库状态，核对 owner、lease_until、预期 revision 和已保存 consent；不能只检查内存中的旧数据。租约失效/版本变化即阻止新的提交。
- [ ] 将暂停/停止触发的 AbortController 传到当前可取消 I/O；SIGTERM 不再仅设置一个等任务结束才会读取的布尔值。容器终止仍可能留下上游未知状态，不能因此自动重试。
- [ ] 参考图请求必须传入视频任务 signal。为 `GenInput` 增加可选 `signal?: AbortSignal`，与现有请求 deadline 合并，贯穿读取参考图、HTTP 请求和结果下载；发送 HTTP 前再次检查 signal。其他图片调用不传该参数时保持原行为。不能仅取消外层等待，而让图片请求稍后继续发出。

`video-controls.test.ts` 必须用 spy/mock 证明：缺失/false/非法付费开关时参考图与 H3 提交次数都是 0；worker 暂停时 claim 次数为 0；即使上游前置检查或读取帧延迟完成，租约失效后也不能出现新的付费提交。现有 runner 的模拟 build 测试应明确注入允许值，不依赖真实密钥。

**环境变量是进程启动配置，不是即时远程停止按钮。** 不能声称修改 `.env.prod` 文件就能打断已运行进程。运维暂停需重建/停止对应 worker，并确认老进程已退出。

## Task 3：阶段、超时和历史任务保护

- [ ] 在 `VideoJobData` JSON 增加可选进展对象，不为这次小改动增加数据库列迁移：

```ts
progress?: {
  stageCode: string;
  stageStartedAt: string;
  lastProgressAt: string;
};
```

- [ ] processor 在开始下载前就保存阶段，而不是等下载/产品图读取后才更新。阶段至少区分 `source_download`、`source_validate`、`product_download`、`segment_extract`、`reference_generate`、`video_submit`、`video_wait`、`assemble`。同一阶段保存有实质产出时更新 lastProgressAt；换阶段才更新 stageStartedAt。
- [ ] GET job 新增 `progress_updated_at`（缺失返回 null）和 `stage_code`；不能用心跳会更新的数据库 updated_at 冒充业务进展，也不要对旧数据编造时间。
- [ ] 保留心跳与 revision CAS 的现有分工。异步下载进度不要并行调用会递增 revision 的 save；数据库进展保存保持串行。
- [ ] 免费网络操作采用明确总超时：源片/视频对象 120 秒，产品图 30 秒；FFmpeg 保留已有每次 180 秒超时并补父 signal 取消。图片请求保持已有 120 秒、下载结果已有 60 秒策略，不新增自动重试。
- [ ] 禁止只用 `Promise.race` 返回超时、却让原 Promise 在后台继续调用模型。传播 AbortSignal 到 SDK、HTTP 和子进程；在确认本地操作取消/结束前，不推进下一项付费工作。
- [ ] 如果发生不能确认终止的操作，停止该 worker 的后续领取并记录待核对状态。对已经持久化 intent、imageCalls 或 buildId 的任务进入 attention；未开始付费的失败可进入 failed。保留回执，不能清零计数后重试。
- [ ] `runtime up`、`resumeH3Worker` 可能恢复已存在执行，不列入免费验收。H3 本地 CLI 退出不证明云端生成已取消。

回归模拟“任务 A 免费下载挂起→超时清理→任务 B 可以处理”，以及“任务 A 有付费意图但结果不明→attention→绝不重复提交”。保留并通过现有 `stale revision`、`lease heartbeat`、`ambiguous submission`、`partial reconciliation` 测试。

## Task 4：保留完整 16.3 秒素材，统一支持 4–30 秒

- [ ] `types.ts` 新增单一来源常量，并让类型/媒体检查/能力接口引用它们：

```ts
export const VIDEO_MIN_SECONDS = 4;
export const VIDEO_MAX_SECONDS = 30;
// VideoCapabilities.limits 中：
// min_seconds: typeof VIDEO_MIN_SECONDS;
// max_seconds: typeof VIDEO_MAX_SECONDS;
```

- [ ] 修改 `inspectSource` 和 `segmentTimeline` 两处上下限及提示；继续检查 9:16、解码合法性、150 MiB 上传限制。同步 `http.ts`、v1 capabilities、相关文案及 Expert 视频技能说明。
- [ ] 不改变 provider 对每段 4/5 秒、9:16、768P 的限制；不把 16.3/30 直接传给 H3。30 秒最多 6 段；对应至多 12 次参考帧生成。
- [ ] 将素材验证放在任何付费意图/调用之前，先检查视频时长、比例和产品图，再开始准备参考图。即使任务已创建，也应快速给出明确拒绝；不要把 status=ready 的上传资产误当作已经通过媒体时长校验。
- [ ] 分段回归覆盖 `[4, 4.01, 5, 5.01, 15, 15.01, 16.3, 29.99, 30]`；拒绝 `[NaN, Infinity, 0, 3.99, 30.001]`。更新旧 `segments.length <= 3` 断言为新契约，不放松覆盖完整时间轴的断言。

16.3 秒的精确期望：

```ts
assert.deepEqual(segmentTimeline(16.3).map(s => ({
  start: Number(s.start.toFixed(3)), duration: s.duration,
  trimStart: Number(s.trimStart.toFixed(3)),
})), [
  { start: 0, duration: 5, trimStart: 0 },
  { start: 5, duration: 5, trimStart: 0 },
  { start: 10, duration: 5, trimStart: 0 },
  { start: 12.3, duration: 4, trimStart: 2.7 },
]);
```

- [ ] 用本地合成视频跑 16.3 秒和 30 秒 FFmpeg 分段/拼接，覆盖有声、无声，检查尾帧没有丢失、没有重复尾段，最终时长误差不超过现有 0.12 秒标准。使用测试片段代替模型产物，明确标记为媒体处理测试。
- [ ] 费用估算与 consent 使用实际段数。16.3 秒应为 4 段、8 次参考帧计划、4×单段 RH 报价；30 秒为 6 段、12 次参考帧计划。扩大段数后旧 consent 不得自动覆盖新增段。不要把 RH 币改名灯币，也不要宣称有平台扣费硬上限。

## Task 5：只读上游核对与免费预检入口

### 5A. RunningHub 鉴权和模型记录

- [ ] 创建 `video-upstream-check.ts`，只允许配置读取、官方只读账号/工作流查询。API 文档：<https://www.runninghub.cn/runninghub-api-doc-cn/api-425749014>。使用 `POST /api/openapi/getJsonApiFormat`，body 中仅 apiKey、workflowId；该 POST 是读取操作，不是生成。
- [ ] 从实际 worker 环境、runtime 与 account sidecar 核对 account 01 的引用关系；不要打印密钥、前缀、连接串或签名 URL。核对换行、占位符、运行容器与 `.env.prod` 是否一致，只输出布尔结论。
- [ ] 上次这个接口为 HTTP 200、业务 `code=301`、`msg=user not exist`。先排查密钥来源、鉴权方式、账号/域名是否对应；不得据此直接宣布整个 RunningHub 都坏了，也不能通过付费 create 验证密钥。
- [ ] 正确区分：`runnerReadiness` 当前只确认配置存在；远端只读身份校验成功；工作流读取成功；真实生成成功。这四个结论不得混为一谈。
- [ ] 当前工作流 ID 为 `2102537586127491074`。10 月 7 日导出中的模型节点为 `minimax_h3_ref2va_pruned_int8_convrot.safetensors`；当前远端读取未成功，不要将历史导出冒充今天的实时验证。读取成功后只报告模型字段和工作流 ID，不下载大模型或运行工作流。
- [ ] 若需用户重新在服务器填写有效密钥，完成其他独立工作后，只请求该项；不让用户将密钥贴到聊天。不要擅自换账号、工作流或权重。

### 5B. `video-preflight.ts` 的明确契约

新增命令：

```bash
npx --no-install tsx scripts/video-preflight.ts \
  --job cmv6upax0002sn70jxu0ovl93 --read-only
```

命令只做这些操作：

1. 用 SELECT 读取指定任务、源视频和产品资产，验证归属，不调用 claimJob。
2. 建立独立 mkdtemp 工作目录，不使用生产任务原有目录，不覆盖源片或 ledger。
3. 从 COS 下载原视频、读取产品图、检查实际字节和解码。
4. 执行 inspectSource、segmentTimeline、prepareSegment，将源片段及原始首尾截图仅写临时目录；这些截图不是模型生成的参考图。
5. 输出 `source_duration`、`segments`、`planned_reference_calls`、`planned_video_calls`、`paid_calls_executed: 0`，然后清理临时目录并断开数据库。

禁止导入并调用 `processVideoJob`，禁止调用 prepare/render API、generateReference、submitH3、build、runtime up、上传任何新云对象、修改任务或资产记录。白名单外操作直接失败。

v3 的预检期望是 16.3 秒、4 段、8 次计划参考图调用、4 次计划视频调用、实际付费调用为 0。真实人物一致性和成片质量本次不作通过声明。

测试用 spy 确认所有付费函数调用为 0；执行前后对照三条 job 的 revision、data.imageCalls、intent、receipt 和资产计数不变。日志只记录阶段、耗时、字节数、错误码，不输出原始密钥或客户完整提示词。

## Task 6：测试、提交、受控部署和回滚

### 6A. 本地/隔离环境验证

- [ ] 将新增测试接入 `apps/web/package.json` 的 `video:test`，保留已有测试文件。
- [ ] 在 `apps/web` 目录运行：

```bash
npm run typecheck
npm run video:test
```

- [ ] 在有 FFmpeg 的 Linux 隔离构建/测试容器运行真实媒体处理测试：

```bash
RUN_VIDEO_MEDIA_TESTS=1 npm run video:test
npm run build
```

测试容器使用临时测试配置，不挂载生产运行目录、不运行 video:worker、不读取真实付费凭据。不能用本机中文路径导致的构建失败跳过 Linux 构建。

- [ ] 保留旧实现会失败、新实现通过的下载回归证据。`tsc` 只验证类型，不能替代这些测试。
- [ ] 复核差异，只提交本修复直接涉及的文件。建议拆为下载修复、控制/恢复保护、时长与预检三个可审查提交。若与已有 Expert 重命名暂存混在一起，先用路径限定的提交/隔离 checkout 整理，不撤销用户的暂存内容。

### 6B. 发布前先保护生产队列

- [ ] 保存当前 commit、web/worker 不可变 image ID，并为旧镜像打唯一 rollback tag；不能只记录 `latest`。
- [ ] 备份数据库与 `.env.prod`，后者保持 root:root 600；备份当前三个任务快照、工作目录及 `.hypit` 的 intent/receipt/ledger。备份不进入 Git，不贴完整密钥到报告。
- [ ] 检查 `/srv/lampstage/redeploy.sh` 是否会自动启动 worker，以及是否存在定时部署/其他 supervisor。先确保新版本启动时两个开关分别为 true/false。
- [ ] 从已核对的 Compose 目录停止旧 worker，避免它在新版本部署过程中处理 queued：

```bash
cd /srv/lampstage/repo/infra/tencent
sudo docker compose --env-file .env.prod stop -t 15 worker
```

这个命令只停止 worker，不停止 db/web/edge。旧 SIGTERM 处理不能中止死锁，因此允许 Compose 超时终止容器；之后必须检查容器和关联子进程确已退出。正常服务的重启策略保留，运维脚本在维护期不得把旧 worker 重新拉起。

- [ ] **旧任务隔离：** worker 全部停止后重新检查三条任务。如果 v2/v3 仍为之前的未付费状态，用带当前 status/revision 条件的 CAS 将它们置 attention，清除失效租约，stage 写“维护期间暂停，等待确认恢复”。保留原 data、计数、资产与回执；v1 已 attention 不必重写。若发现新的 imageCalls/intent/buildId，则保留并进入人工核对，不执行这个未付费恢复分支。
- [ ] 不把历史任务自动改回 queued/draft。隔离的目的是防止未来解除全局暂停时旧任务自行开始收费。后续真实测试只恢复用户明确选择的单个任务，并再次检查 CAS 和调用记录。

### 6C. 部署新版本，但保持暂停

- [ ] 沿用已验证的部署流程，实际启动新镜像的 worker，并确认 `VIDEO_WORKER_PAUSED=true`、`VIDEO_PAID_GENERATION_ENABLED=false` 在运行进程中生效。只更新文件不重建容器不会生效。
- [ ] 检查容器内代码、镜像 ID 与本次提交对应；不能因本地文件已改或构建成功就宣称部署成功。
- [ ] 确认新 worker 处于暂停状态、不会 claim；web/db/edge 正常，图片通道未被这些视频开关影响。检查 `/api/v1/health` 仍正常，但它不作为视频验收依据。
- [ ] 在新镜像里以独立进程运行免费预检与上游只读检查。需要在 worker 容器执行时使用 `docker compose exec -T worker` 启动预检命令，不启动第二个视频 worker。
- [ ] 对照维护隔离之后的数据库快照：预检不得改变 job revision、imageCalls、intent、receipt 或新增生成任务。

### 6D. 回滚

- [ ] 任一发布后基础检查失败，保持 worker 停止/暂停，使用记录的不可变旧镜像回滚相关服务。不要让旧版 worker 因不认识新开关而恢复领取任务。
- [ ] 不执行数据库 reset、清表或 `compose down -v`。本方案原则上不需要 schema 迁移；JSON 新字段保持旧读取器兼容。
- [ ] 保留失败证据和任务数据。不要为了回滚去覆盖整库，或把有新回执的任务恢复成旧快照。
- [ ] 本轮不删除旧镜像、备份、源视频、失败任务工作目录或本地回执。

## 7. 必须交付的验收报告

写到 `docs/deployment/2026-10-14-video-worker-recovery-verification.md`，至少包含：

| 验收项 | 通过条件 |
|---|---|
| 根因 | 明确是关闭句柄等待，不再沿用错误 SDK end 归因 |
| 下载 | 正常、超时、超限、流错误、取消、磁盘失败均有界；文件与临时资源正确处理 |
| 任务控制 | 暂停不 claim；付费开关关闭时参考图/H3 调用均为 0 |
| 租约与重试 | 原 intent/receipt/CAS 保护保留，未知结果不重投 |
| 长度与合成 | 16.3/30 秒本地媒体测试通过，尾部完整，上游每段仍 4/5 秒 |
| 运行部署 | 提交 SHA、镜像 ID、暂停与付费开关实际值 |
| 真实素材免费预检 | v3 完整素材 16.3 秒、4 段，数据未改，付费调用为 0 |
| 上游身份 | 单独记录配置检查、只读鉴权、工作流读取各自结果；失败就标失败 |
| 真实生成 | 本轮未执行，等待用户确认，不能填 PASS |
| 回滚 | 旧镜像、配置/数据/工作目录备份位置及 worker 停止要求 |

最终向用户只报告：已经解决并实测的事项、仍然阻塞的事项、真实生成前需要的明确授权。不要用“部署成功”“health ready”或“dry-run 通过”替代“参考帧和视频成片已验证”。

## 8. 本轮完成边界

**本轮可以完成：** 实现、自动测试、不消耗模型积分的媒体处理、受控部署、历史队列隔离、只读鉴权排查。

**本轮停止位置：** worker 已部署但暂停，视频付费开关关闭，既有任务不会自动恢复；基础验证结果可供用户审阅。

**后续单独确认：** 如只读上游检查通过，先向用户列出本次计划 8 次参考帧调用及价格依据，批准后才恢复指定任务的 prepare；参考帧审核通过并确认 4 段视频预算后，才允许 render。不要将尚未实现的平台灯币扣费当作已有保障。
