import assert from "node:assert/strict";
import { before, test } from "node:test";
import { createHash } from "node:crypto";
import sharp from "sharp";
import { getImageModel, type ImageModelId } from "../../lib/image-models";
import type { GenInput, GenSingleResult, IGenerationProvider, ProviderReportedUsage } from "../../lib/providers/types";
import type { ToolLogInput } from "../../lib/tool-log";
import { createImageProviderAdapter } from "../../lib/jobs/image-provider-adapter";
import { InMemoryImageRepository } from "../../lib/jobs/image-memory-repository";
import { createImageProcessor } from "../../lib/jobs/image-processor";
import { createImageService, imageInputDigest, imageQuoteDigest } from "../../lib/jobs/image-service";
import type { ImageCreateCommand, ImageJob, ImageProviderRequest } from "../../lib/jobs/image-contracts";
import type { ImageArtifactReceipt, ImageArtifactScope, ImageArtifactWriterPort, LoadedImageReference,
  StoredImageArtifact } from "../../lib/jobs/image-provider-adapter-contracts";

let createOpenLuxImageProvider: typeof import("../../lib/providers/openlux-images")["createOpenLuxImageProvider"];
before(async () => {
  // 旧工厂的静态 import 会经过 db.ts；提前放入拒绝访问的测试替身，绝不构造/调用生产 client。
  Object.defineProperty(globalThis, "prismaGlobal", { configurable: true, writable: true,
    value: new Proxy({}, { get() { throw new Error("offline_test_database_access_forbidden"); } }) });
  globalThis.fetch = async () => { throw new Error("offline_test_network_access_forbidden"); };
  ({ createOpenLuxImageProvider } = await import("../../lib/providers/openlux-images"));
});
const actor = { userId: "adapter-user" };
const sha = (bytes: Buffer) => createHash("sha256").update(bytes).digest("hex");
const requestFor = (job: ImageJob, index = 0): ImageProviderRequest => ({ userId: job.userId, runId: job.runId,
  stepKey: job.stepKey, jobId: job.id, attemptId: job.slots[index].attemptId, outputIndex: index, inputDigest: job.inputDigest,
  input: structuredClone(job.input) });
const copyArtifact = (artifact: StoredImageArtifact): StoredImageArtifact => ({ ...structuredClone(artifact), bytes: Buffer.from(artifact.bytes) });
const receiptOf = ({ bytes: _bytes, ...receipt }: StoredImageArtifact) => structuredClone(receipt);

/** 仅测试内存存储：同步原子发布模拟 port；不是生产持久化实现。 */
class MemoryArtifacts implements ImageArtifactWriterPort {
  readonly rows = new Map<string, StoredImageArtifact>();
  writes = 0; finds = 0;
  writeFault: "before" | "after" | "wrong_id" | null = null;
  readFault: "throw" | "wrong_owner" | "wrong_digest" | "wrong_id" | "corrupt" | null = null;
  key(scope: ImageArtifactScope) { return JSON.stringify([scope.userId, scope.jobId, scope.attemptId, scope.outputIndex]); }
  async writeOnce(artifact: StoredImageArtifact): Promise<ImageArtifactReceipt> {
    this.writes += 1;
    if (this.writeFault === "before") throw new Error("unsafe-private-storage-before-write");
    const key = this.key(artifact.scope), prior = this.rows.get(key);
    if (prior && (JSON.stringify(prior.scope) !== JSON.stringify(artifact.scope) || prior.sha256 !== artifact.sha256))
      throw new Error("artifact_conflict");
    if (!prior) this.rows.set(key, copyArtifact(artifact));
    if (this.writeFault === "after") throw new Error("unsafe-private-storage-after-write");
    const receipt = receiptOf(this.rows.get(key)!);
    if (this.writeFault === "wrong_id") receipt.artifactId = "untrusted-external-artifact";
    return receipt;
  }
  async find(scope: ImageArtifactScope): Promise<StoredImageArtifact | null> {
    this.finds += 1;
    if (this.readFault === "throw") throw new Error("unsafe-private-storage-read");
    const saved = this.rows.get(this.key(scope));
    if (!saved) return null;
    const copy = copyArtifact(saved);
    if (this.readFault === "wrong_owner") copy.scope.userId = "another-user";
    if (this.readFault === "wrong_digest") copy.scope.inputDigest = "0".repeat(64);
    if (this.readFault === "wrong_id") copy.artifactId = "external-id";
    if (this.readFault === "corrupt") copy.bytes = Buffer.from("corrupt image");
    return copy;
  }
}
async function fixture(model: ImageModelId = "image_25", referenceCount = 2, outputCount = 1, character = false) {
  const images = await Promise.all(Array.from({ length: referenceCount }, (_, i) => sharp({ create: {
    width: 3, height: 3, channels: 3, background: { r: i * 30, g: 45, b: 160 } } }).png().toBuffer()));
  const command: ImageCreateCommand = { runId: "adapter-run", stepKey: "adapter-step", idempotencyKey: "adapter-key",
    approvalId: "adapter-approval", approvalRevision: 1, input: { imageModel: model, aspectRatio: "1_1",
      platformStyle: "brand_site", prompts: Array.from({ length: outputCount }, (_, i) => `\n  固定最终 prompt ${i}  \n`),
      references: images.map((bytes, i) => ({ asset_id: `reference-${i}`, role: character && i === 1 ? "character" : i === 0 ? "product" : "scene",
        label: `角色 ${i}`, sha256: sha(bytes), ...(character && i === 1 ? { character_version_id: "character-v1", image_index: 0 } : {}) })) } };
  const quote = { pricingVersion: "test-v1", outputCredits: Array(outputCount).fill(2) };
  const repository = new InMemoryImageRepository({ accounts: [{ userId: actor.userId, balance: 100 }],
    runs: [{ id: command.runId, userId: actor.userId, active: true }],
    approvals: [{ id: command.approvalId, userId: actor.userId, runId: command.runId, revision: 1,
      inputDigest: imageInputDigest(command.input), quoteDigest: imageQuoteDigest(quote), pricingVersion: quote.pricingVersion,
      creditLimit: 20, outputLimit: 4, expiresAt: 100_000 }],
    assets: images.map((bytes, i) => ({ id: `reference-${i}`, userId: actor.userId, sha256: sha(bytes),
      ...(character && i === 1 ? { characterBindings: [{ versionId: "character-v1", imageIndex: 0 }] } : {}) })) }, () => 1000);
  const { job } = await createImageService(repository, { quote: async () => quote }).create(actor, command);
  const loaded: LoadedImageReference[] = images.map((bytes, i) => ({ userId: actor.userId,
    reference: { ...job.input.references[i] }, bytes, mime: "image/png",
    ...(character && i === 1 ? { characterBinding: { userId: actor.userId, versionId: "character-v1", imageIndex: 0,
      assetId: `reference-${i}`, sha256: sha(bytes), archived: false } } : {}) }));
  const output = await sharp({ create: { width: 5, height: 5, channels: 3, background: "white" } }).png().toBuffer();
  return { repository, job, images, loaded, output, artifacts: new MemoryArtifacts() };
}
type Fixture = Awaited<ReturnType<typeof fixture>>;
type HarnessOptions = { status?: number; malformedJson?: boolean; fetchThrows?: boolean; decodeFails?: boolean;
  noImage?: boolean; outputBytes?: Buffer; outputMime?: string; readFails?: boolean; logFails?: boolean;
  usage?: boolean; beforeRead?: () => void; provider?: IGenerationProvider; usageFails?: boolean;
  registeredProviderModel?: string; registrationCount?: number };
function harness(f: Fixture, options: HarnessOptions = {}) {
  const calls: Array<{ url: string; init?: RequestInit }> = [], inputs: GenInput[] = [], logs: ToolLogInput[] = [];
  const loadScopes: ImageArtifactScope[] = [], usage: Array<{ scope: ImageArtifactScope; value: ProviderReportedUsage }> = [];
  let generated = 0, created = 0;
  const model = f.job.input.imageModel;
  const adapter = createImageProviderAdapter({ jobs: f.repository,
    providers: Array.from({ length: options.registrationCount ?? 1 }, () => ({ imageModel: model,
      providerModel: options.registeredProviderModel ?? getImageModel(model).apiModel, create: () => {
      created += 1;
      const provider = options.provider ?? createOpenLuxImageProvider(model, {
        apiKey: () => "offline-fake-key",
        readReferences: async (input, max) => {
          inputs.push(input); assert.equal(max, 6); options.beforeRead?.();
          if (options.readFails) throw new Error("unsafe-private-reference-read");
          return input.referenceImages!.map(ref => ({ bytes: Buffer.from(ref.bytes), mime: ref.mime }));
        },
        fetch: (async (url: string | URL | Request, init?: RequestInit) => {
          calls.push({ url: String(url), init });
          if (options.fetchThrows) throw new Error("unsafe-private-fetch-error");
          const status = options.status ?? 200;
          return { status, ok: status >= 200 && status < 300, json: async () => {
            if (options.malformedJson) throw new Error("unsafe-private-provider-json");
            if (status >= 400) return { error: "unsafe-private-provider-body", usage: { input_tokens: 9 } };
            const payload = options.noImage ? {} : model === "image_25" ? { data: [{ b64_json: "QUJD" }] }
              : { candidates: [{ content: { parts: [{ inlineData: { data: "QUJD", mimeType: "image/png" } }] } }] };
            return { ...payload, ...(options.usage ? { usage: { input_tokens: 11, output_tokens: 5, total_tokens: 16 } } : {}) };
          } } as Response;
        }) as typeof fetch,
        resolveImage: async () => {
          if (options.decodeFails) throw new Error("unsafe-private-download-url");
          return { bytes: options.outputBytes ?? f.output, mime: options.outputMime ?? "image/png" };
        },
        log: async entry => { logs.push(entry); if (options.logFails) throw new Error("unsafe-private-log-error"); },
      });
      return { name: provider.name, generate: async input => { generated += 1; return provider.generate(input); } };
    } })),
    references: { load: async (scope, refs) => {
      loadScopes.push(scope); assert.deepEqual(refs, f.job.input.references); return f.loaded;
    } }, artifacts: f.artifacts,
    usage: { record: async (scope, value) => { if (options.usageFails) throw new Error("unsafe-private-usage-error"); usage.push({ scope, value }); } },
  });
  return { adapter, calls, inputs, logs, loadScopes, usage, generated: () => generated, created: () => created,
    processor: createImageProcessor(f.repository, adapter) };
}

for (const model of ["nano_banana_21", "image_25"] as const) {
  for (const count of [1, 2, 3, 4, 5, 6]) {
    test(`${model} 真实工厂 fake 链路：${count} 张固定引用、精确 prompt、唯一 POST`, async () => {
      const f = await fixture(model, count), h = harness(f, { usage: true });
      const result = await h.processor.execute(actor, f.job.id, "worker");
      assert.equal(result.status, "completed"); assert.equal(h.generated(), 1); assert.equal(h.calls.length, 1);
      assert.equal(h.inputs[0].prompt, f.job.input.prompts[0]); assert.equal(h.inputs[0].outputCount, 1);
      assert.equal(h.inputs[0].aspectRatio, "1_1"); assert.equal(h.inputs[0].referenceImageUrl, "");
      assert.equal(h.inputs[0].compositionReferenceUrl, undefined); assert.equal(h.inputs[0].referenceImages?.length, count);
      assert.deepEqual(h.inputs[0].referenceImages!.map(ref => sha(ref.bytes)), f.job.input.references.map(ref => ref.sha256));
      const wire = h.calls[0]; assert.equal(wire.init?.method, "POST");
      if (model === "nano_banana_21") {
        assert.equal(wire.url, "https://api.openlux.ai/v1beta/models/gemini-nano-banana-2.1:generateContent");
        const parts = JSON.parse(wire.init!.body as string).contents[0].parts;
        assert.equal(parts[0].text, f.job.input.prompts[0]);
        assert.deepEqual(parts.slice(1).map((p: { inlineData: { data: string } }) => p.inlineData.data), f.images.map(bytes => bytes.toString("base64")));
      } else {
        assert.equal(wire.url, "https://api.openlux.ai/v1/images/edits");
        const body = wire.init!.body as FormData;
        assert.equal(body.get("model"), getImageModel(model).apiModel); assert.equal(body.get("prompt"), f.job.input.prompts[0]);
        const attachments = body.getAll(count === 1 ? "image" : "image[]") as File[];
        assert.deepEqual(await Promise.all(attachments.map(async image => Buffer.from(await image.arrayBuffer()))), f.images);
      }
      const saved = [...f.artifacts.rows.values()][0];
      assert.equal(saved.scope.userId, actor.userId); assert.equal(saved.scope.jobId, f.job.id);
      assert.equal(saved.scope.attemptId, result.slots[0].attemptId); assert.equal(saved.sha256, sha(f.output));
      assert.deepEqual(h.usage[0].value, { source: "provider_reported", input_tokens: 11, output_tokens: 5, total_tokens: 16, cached_tokens: null });
      assert.equal(h.adapter.query, undefined);
      await h.processor.execute(actor, f.job.id, "repeat"); await h.processor.reconcile(actor, f.job.id, "repeat-recovery");
      assert.equal(h.calls.length, 1); assert.equal(f.artifacts.writes, 1);
    });
  }
  test(`${model} 参考预处理后 gate 拒绝：零 POST，不储存产物`, async () => {
    const f = await fixture(model), h = harness(f);
    const result = await h.adapter.submit(requestFor(f.job), async () => { throw new Error("unsafe-private-gate-error"); });
    assert.equal(result.kind, "unknown"); assert.equal(h.calls.length, 0); assert.equal(f.artifacts.writes, 0);
    assert.equal(h.inputs.length, 1); assert.equal(JSON.stringify(result).includes("unsafe-private"), false);
  });
  for (const [name, options] of Object.entries({ http401: { status: 401 }, http429: { status: 429 }, http500: { status: 500 },
    parse: { malformedJson: true }, no_image: { noImage: true }, download: { decodeFails: true },
    timeout: { fetchThrows: true }, log_failure: { logFails: true } } satisfies Record<string, HarnessOptions>)) {
    test(`${model} ${name} 保持 unknown，不凭错误退款或重发`, async () => {
      const f = await fixture(model), h = harness(f, options);
      const result = await h.processor.execute(actor, f.job.id, "worker");
      assert.equal(result.status, "attention"); assert.equal(result.reservation.reserved, 2); assert.equal(result.refundedCredits, 0);
      assert.equal(h.calls.length, 1); assert.equal(f.artifacts.writes, 0);
      await h.processor.reconcile(actor, f.job.id, "recovery"); await h.processor.execute(actor, f.job.id, "must-not-resubmit");
      assert.equal(h.calls.length, 1); assert.equal(h.generated(), 1);
      assert.equal(JSON.stringify([result.slots, h.logs, h.usage]).includes("unsafe-private"), false);
    });
  }
}

test("引用校验拒绝跨用户、内容变化、角色乱序及 MIME 伪装；不触发 provider", async () => {
  const mutations: Array<(f: Fixture) => void> = [
    f => { f.loaded[0].userId = "foreign-user"; }, f => { f.loaded[0].bytes = f.output; },
    f => { f.loaded.reverse(); }, f => { f.loaded[0].reference.role = "scene"; },
    f => { f.loaded[0].mime = "image/jpeg"; }, f => { f.loaded.pop(); },
  ];
  for (const mutate of mutations) {
    const f = await fixture(); mutate(f); const h = harness(f);
    const result = await h.processor.execute(actor, f.job.id, "worker");
    assert.equal(result.status, "failed"); assert.equal(result.refundedCredits, 2);
    assert.equal(h.generated(), 0); assert.equal(h.calls.length, 0); assert.equal(f.artifacts.writes, 0);
  }
});

test("成功回执中的伪图片/不匹配 MIME 不得存为产物", async () => {
  for (const options of [{ outputBytes: Buffer.from("fake png") }, { outputMime: "image/jpeg" },
    { outputBytes: Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x00]) }]) {
    const f = await fixture(), h = harness(f, options);
    const result = await h.processor.execute(actor, f.job.id, "worker");
    assert.equal(result.status, "attention"); assert.equal(result.refundedCredits, 0);
    assert.equal(h.calls.length, 1); assert.equal(f.artifacts.writes, 0);
  }
});

test("缺失 attempt 的失败保持 unknown；真实本地预检失败有证据才退款", async () => {
  const f = await fixture(), h = harness(f, { provider: { name: "missing-attempt", async generate(input) {
    await input.beforeSend?.(); return { ok: false, error: "unsafe-private-error-without-attempt" };
  } } });
  const unknown = await h.processor.execute(actor, f.job.id, "worker");
  assert.equal(unknown.status, "attention"); assert.equal(unknown.refundedCredits, 0);
  const g = await fixture(), local = harness(g, { readFails: true });
  const failed = await local.processor.execute(actor, g.job.id, "worker");
  assert.equal(failed.status, "failed"); assert.equal(failed.refundedCredits, 2);
  assert.equal(failed.slots[0].noSubmissionEvidence?.source, "local_preflight"); assert.equal(local.calls.length, 0);
});

for (const fault of ["before", "after"] as const) {
  test(`存储${fault === "before" ? "前" : "后"}崩溃：只找回原 attempt 已验证产物，无第二次 POST`, async () => {
    const f = await fixture(), h = harness(f); f.artifacts.writeFault = fault;
    const result = await h.processor.execute(actor, f.job.id, "worker");
    assert.equal(result.status, "attention"); assert.equal(result.refundedCredits, 0); assert.equal(h.calls.length, 1);
    f.artifacts.writeFault = null;
    const recovered = await createImageProcessor(f.repository, h.adapter).reconcile(actor, f.job.id, "new-worker");
    assert.equal(recovered.status, fault === "after" ? "completed" : "attention");
    if (fault === "after") assert.equal(recovered.slots[0].output?.artifactId, [...f.artifacts.rows.values()][0].artifactId);
    else assert.equal(recovered.reservation.reserved, 2);
    await h.processor.execute(actor, f.job.id, "repeat");
    await h.adapter.submit(requestFor(f.job), async () => { throw new Error("duplicate gate must not run"); });
    assert.equal(h.calls.length, 1); assert.equal(h.generated(), 1); assert.equal(f.artifacts.writes, 1);
  });
}

test("人物引用需要真实归属、版本及图片绑定；缺失或归档时零 POST", async () => {
  const valid = await fixture("image_25", 2, 1, true), passed = harness(valid);
  assert.equal((await passed.processor.execute(actor, valid.job.id, "valid-character")).status, "completed");
  const mutations: Array<(ref: LoadedImageReference) => void> = [
    ref => { delete ref.characterBinding; }, ref => { ref.characterBinding!.userId = "foreign-user"; },
    ref => { ref.characterBinding!.versionId = "different-version"; }, ref => { ref.characterBinding!.imageIndex = 1; },
    ref => { ref.characterBinding!.assetId = "different-asset"; }, ref => { ref.characterBinding!.sha256 = "0".repeat(64); },
    ref => { ref.characterBinding!.archived = true; },
  ];
  for (const mutate of mutations) {
    const f = await fixture("image_25", 2, 1, true); mutate(f.loaded[1]); const h = harness(f);
    const result = await h.processor.execute(actor, f.job.id, "invalid-character");
    assert.equal(result.status, "failed"); assert.equal(result.refundedCredits, 2);
    assert.equal(h.created(), 0); assert.equal(h.calls.length, 0);
  }
});

test("请求身份、模型、attempt 或摘要不能覆盖持久 job；注册表不一致也禁止调用", async () => {
  const mutations: Array<(request: ImageProviderRequest) => void> = [
    req => { req.userId = "foreign-user"; }, req => { req.runId = "foreign-run"; },
    req => { req.stepKey = "foreign-step"; }, req => { req.attemptId = "foreign-attempt"; },
    req => { req.outputIndex = 4; }, req => { req.inputDigest = "0".repeat(64); },
    req => { req.input.providerModel = "unapproved-provider-model"; },
    req => { req.input.imageModel = "nano_banana_21"; }, req => { req.input.prompts[0] = "changed prompt"; },
  ];
  for (const mutate of mutations) {
    const f = await fixture(), h = harness(f), request = requestFor(f.job); mutate(request);
    const result = await h.adapter.submit(request, async () => { assert.fail("invalid request reached gate"); });
    assert.equal(result.kind, "not_submitted"); assert.equal(h.created(), 0); assert.equal(h.loadScopes.length, 0);
  }
  for (const options of [{ registeredProviderModel: "unapproved-model" }, { registrationCount: 0 }, { registrationCount: 2 }]) {
    const f = await fixture(), h = harness(f, options);
    assert.equal((await h.processor.execute(actor, f.job.id, "invalid-registration")).status, "failed");
    assert.equal(h.created(), 0); assert.equal(h.loadScopes.length, 0);
  }
});

test("input 中额外 userId、路径、URL 无法进入 loader、provider 或 artifact scope", async () => {
  const f = await fixture(), h = harness(f), request = requestFor(f.job);
  Object.assign(request.input, { userId: "foreign-user", storagePath: "../../private-storage", referenceImageUrl: "https://private.invalid/image" });
  const claim = await f.repository.claim(actor, f.job.id, "trusted-worker", 60_000); assert.ok(claim);
  const result = await h.adapter.submit(request, () => f.repository.beginSubmission(claim.lease, 0));
  assert.equal(result.kind, "succeeded"); assert.equal(h.calls.length, 1);
  assert.equal(h.loadScopes[0].userId, actor.userId); assert.equal(h.inputs[0].jobId, f.job.id);
  assert.equal(h.inputs[0].referenceImageUrl, "");
  const serialized = JSON.stringify([h.loadScopes, h.inputs, [...f.artifacts.rows.values()].map(receiptOf)]);
  for (const injected of ["foreign-user", "private-storage", "private.invalid"]) assert.equal(serialized.includes(injected), false);
});

test("预处理期间授权被撤销：持久 gate 阻止真实工厂 POST", async () => {
  const f = await fixture(), h = harness(f, { beforeRead: () => {
    f.repository.setRun({ id: f.job.runId, userId: actor.userId, active: false });
  } });
  const result = await h.processor.execute(actor, f.job.id, "revoked-worker");
  assert.equal(result.status, "attention"); assert.equal(result.refundedCredits, 0);
  assert.equal(h.generated(), 1); assert.equal(h.calls.length, 0); assert.equal(f.artifacts.writes, 0);
});

test("并发 processor 和重放每张只生成一次，逐张 prompt 与稳定 attempt 分离", async () => {
  const f = await fixture("image_25", 2, 3), h = harness(f);
  await Promise.all([h.processor.execute(actor, f.job.id, "worker-one"), h.processor.execute(actor, f.job.id, "worker-two")]);
  const result = await h.processor.execute(actor, f.job.id, "worker-replay");
  assert.equal(result.status, "completed"); assert.equal(h.generated(), 3); assert.equal(h.calls.length, 3);
  assert.deepEqual(h.inputs.map(input => input.prompt), f.job.input.prompts);
  assert.deepEqual([...f.artifacts.rows.values()].map(row => row.scope.attemptId), f.job.slots.map(slot => slot.attemptId));
  assert.equal(new Set([...f.artifacts.rows.values()].map(row => row.artifactId)).size, 3);
  assert.equal(f.repository.inspect().ledger.filter(row => row.kind === "consume").length, 1);
});

test("PNG/JPEG/WebP 必须可真实解码，artifact 保留正确 MIME 和原始摘要", async () => {
  for (const format of ["png", "jpeg", "webp"] as const) {
    const f = await fixture(), bytes = await sharp(f.output).toFormat(format).toBuffer();
    const h = harness(f, { outputBytes: bytes, outputMime: `image/${format}` });
    assert.equal((await h.processor.execute(actor, f.job.id, format)).status, "completed");
    const artifact = [...f.artifacts.rows.values()][0];
    assert.equal(artifact.mime, `image/${format}`); assert.equal(artifact.sha256, sha(bytes));
  }
});

test("本地恢复拒绝错误归属/输入/产物 ID/损坏内容，保持占用且不重发", async () => {
  for (const fault of ["throw", "wrong_owner", "wrong_digest", "wrong_id", "corrupt"] as const) {
    const f = await fixture(), h = harness(f); f.artifacts.writeFault = "after";
    await h.processor.execute(actor, f.job.id, "worker"); f.artifacts.readFault = fault;
    const result = await h.processor.reconcile(actor, f.job.id, "bad-receipt");
    assert.equal(result.status, "attention"); assert.equal(result.reservation.reserved, 2); assert.equal(result.refundedCredits, 0);
    await h.processor.execute(actor, f.job.id, "cannot-retry"); assert.equal(h.calls.length, 1);
    f.artifacts.readFault = null;
    assert.equal((await h.processor.reconcile(actor, f.job.id, "valid-receipt")).status, "completed");
    assert.equal(h.calls.length, 1); assert.equal(f.artifacts.writes, 1);
  }
});

test("外部 artifactId 回执不被采信；本地产物恢复优先于远端 query", async () => {
  const f = await fixture(), h = harness(f); f.artifacts.writeFault = "wrong_id";
  assert.equal((await h.processor.execute(actor, f.job.id, "worker")).status, "attention");
  let queries = 0;
  const processor = createImageProcessor(f.repository, { ...h.adapter, query: async () => {
    queries += 1; return { kind: "unknown", code: "must_not_query" };
  } });
  const recovered = await processor.reconcile(actor, f.job.id, "recovery");
  assert.equal(recovered.status, "completed"); assert.equal(queries, 0); assert.equal(h.calls.length, 1);
  assert.notEqual(recovered.slots[0].output?.artifactId, "untrusted-external-artifact");
});

test("usage 缺失不写零；记录故障不丢弃有效产物，异常信息不外泄", async () => {
  const absent = await fixture(), missing = harness(absent);
  await missing.processor.execute(actor, absent.job.id, "missing-usage"); assert.deepEqual(missing.usage, []);
  const f = await fixture(), h = harness(f, { usage: true, usageFails: true }), warnings: unknown[][] = [];
  const previousWarn = console.warn; console.warn = (...args) => { warnings.push(args); };
  try {
    const result = await h.processor.execute(actor, f.job.id, "usage-error");
    assert.equal(result.status, "completed"); assert.equal(f.artifacts.writes, 1);
    assert.deepEqual(warnings, [["image_adapter_usage_record_failed"]]);
    assert.equal(JSON.stringify([result, warnings]).includes("unsafe-private"), false);
  } finally { console.warn = previousWarn; }
});

test("usage 仅保留报告的有效计数，不推算总量或费用", async () => {
  for (const [usage, expected] of [
    [{ source: "provider_reported", input_tokens: 3, output_tokens: -1, total_tokens: null, cached_tokens: NaN },
      { source: "provider_reported", input_tokens: 3, output_tokens: null, total_tokens: null, cached_tokens: null }],
    [{ source: "provider_reported", input_tokens: null, output_tokens: null, total_tokens: null, cached_tokens: null }, undefined],
    [{ source: "estimated", input_tokens: 3 }, undefined],
  ] as const) {
    const f = await fixture(), h = harness(f, { provider: { name: "reported-usage", async generate(input) {
      await input.beforeSend?.();
      return { ok: true, bytes: f.output, mime: "image/png", attempt: { status: "response_received", http_status: 200 },
        usage } as GenSingleResult;
    } } });
    assert.equal((await h.processor.execute(actor, f.job.id, "usage-worker")).status, "completed");
    assert.deepEqual(h.usage.map(entry => entry.value), expected ? [expected] : []);
  }
});
