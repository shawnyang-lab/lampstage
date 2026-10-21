import assert from "node:assert/strict";
import test from "node:test";
import type { PrismaClient } from "@prisma/client";
import { createPrismaAgentReadRepository } from "../../lib/agent-session/read/repository";
import { AgentReadError } from "../../lib/agent-session/read/contracts";
import { decodeCursor } from "../../lib/agent-session/read/pagination";
import { digest } from "../../lib/agent/policy";
import { imageInputDigest, imageQuoteDigest, normalizeImageInput } from "../../lib/jobs/image-service";
import { imageArtifactId } from "../../lib/jobs/image-provider-adapter";
import { generatedImageKey } from "../../lib/jobs/image-storage-port";

const actor = { userId: "owner", source: "session" as const, permissions: [] };
const date = new Date("2026-10-17T00:00:00.000Z");
const page = { limit: 2, cursor: null };
const code = (value: string) => (error: unknown) => error instanceof AgentReadError && error.code === value;
type Call = { model: string; method: string; args: any };
function database(reply: (call: Call) => unknown) {
  const calls: Call[] = [];
  const client = Object.fromEntries(["uploadedAsset", "agentThread", "agentRun", "agentImageSlot"].map(model => [model,
    Object.fromEntries(["findMany", "findFirst"].map(method => [method, async (args: unknown) => {
      const call = { model, method, args }; calls.push(call); return reply(call);
    }])),
  ])) as unknown as PrismaClient;
  return { client, calls };
}
function asset(id = "asset-a") {
  return { id, user_id: actor.userId, image_url: `/uploads/${actor.userId}/alias.png`, image_content_id: "content",
    created_at: date, image_content: { id: "content", user_id: actor.userId, storage_url: `/uploads/${actor.userId}/canonical.png`,
      sha256: "a".repeat(64), mime: "image/png", size_bytes: 80, width: 2, height: 3 } };
}
function artifact() {
  const actionInput = { imageModel: "image_25" as const, aspectRatio: "1_1" as const, platformStyle: "brand_site" as const,
    prompts: ["private prompt one", "private prompt two"], references: [{ asset_id: "asset-a", role: "scene" as const, label: "scene", sha256: "a".repeat(64) }] };
  const input = normalizeImageInput(actionInput), quote = { pricingVersion: "price", outputCredits: [2, 2] }, coreQuote = { image_credit: 4 };
  const scope = { userId: actor.userId, runId: "run", stepKey: "step", jobId: "job", attemptId: "slot", outputIndex: 0,
    inputDigest: imageInputDigest(input), imageModel: input.imageModel, providerModel: input.providerModel };
  const id = imageArtifactId(scope);
  return { attempt_id: "slot", job_id: "job", user_id: actor.userId, run_id: "run", core_attempt_id: "core", output_index: 0,
    quoted_credits: 2, status: "succeeded", submission_fence: 1, submission_at: date, output_id: id,
    output: { id, job_id: "job", created_at: date }, artifact: { id, attempt_id: "slot", job_id: "job", user_id: actor.userId,
      output_index: 0, scope, sha256: "b".repeat(64), mime: "image/png", size_bytes: 80, storage_key: generatedImageKey(id, "image/png") },
    job: { job_id: "job", user_id: actor.userId, run_id: "run", core_attempt_id: "core", step_key: "step", plan_digest: "c".repeat(64),
      approval_id: "approval", approval_revision: 1, core_input_digest: digest(actionInput), core_quote_digest: digest(coreQuote),
      input_digest: imageInputDigest(input), quote_digest: imageQuoteDigest(quote), input, quote, job: { id: "job", user_id: actor.userId },
      step: { attempt_id: "core", user_id: actor.userId, run_id: "run", job_id: "job", step_key: "step", step_index: 7,
        tool_name: "image.generate", plan_digest: "c".repeat(64), business_managed: true, requires_approval: true,
        approval_id: "approval", approval_revision: 1, input_digest: digest(actionInput),
        quote_digest: digest(coreQuote), input: actionInput, quote: coreQuote } } };
}

test("素材候选一次最多limit+1，坏页可为空且游标推进；仅投影canonical内容", async () => {
  const brokenA = asset("z"), brokenB = asset("y"), valid = asset("x");
  brokenA.image_url = "/uploads/foreign/secret.png"; brokenB.image_content.sha256 = "bad";
  const db = database(() => [brokenA, brokenB, valid]);
  const result = await createPrismaAgentReadRepository(db.client).listAssets(actor, page);
  assert.deepEqual(result.items, []); assert.ok(result.nextCursor);
  assert.equal(decodeCursor(result.nextCursor, "assets").id, "y"); assert.equal(db.calls.length, 1);
  assert.equal(db.calls[0].args.take, 3); assert.equal(db.calls[0].args.where.user_id, actor.userId);
  assert.equal(db.calls[0].args.where.image_content.is.user_id, actor.userId);
  assert.deepEqual(db.calls[0].args.orderBy, [{ created_at: "desc" }, { id: "desc" }]);
  const goodDb = database(() => [valid]);
  const good = await createPrismaAgentReadRepository(goodDb.client).listAssets(actor, { limit: 2, cursor: decodeCursor(result.nextCursor, "assets") });
  assert.deepEqual(good.items, [{ id: "x", mime: "image/png", width: 2, height: 3, createdAt: date.toISOString(), contentPath: "/api/agent/assets/x/content" }]);
  assert.equal(good.nextCursor, null); assert.equal(goodDb.calls[0].args.where.OR[1].id.lt, "y");
});
test("thread/run目录owned keyset查询，run不伪造时间，父归属失败不继续查", async () => {
  const db = database(call => call.model === "agentThread" ? (call.method === "findMany"
    ? [{ id: "z", user_id: actor.userId, created_at: date }, { id: "y", user_id: actor.userId, created_at: date }, { id: "x", user_id: actor.userId, created_at: date }]
    : { id: "thread" }) : [{ id: "run-a", status: "queued", revision: 0 }]);
  const repo = createPrismaAgentReadRepository(db.client), threads = await repo.listThreads(actor, page);
  assert.deepEqual(threads.items.map(item => item.id), ["z", "y"]); assert.equal(decodeCursor(threads.nextCursor!, "threads").id, "y");
  const runs = await repo.listRuns(actor, "thread", page);
  assert.deepEqual(runs.items, [{ id: "run-a", status: "queued", revision: 0 }]);
  assert.equal(db.calls[2].args.where.thread_id, "thread"); assert.equal(db.calls[2].args.where.user_id, actor.userId);
  assert.deepEqual(db.calls[2].args.orderBy, { id: "asc" }); assert.equal(db.calls[2].args.take, 3);
  const denied = database(() => null);
  await assert.rejects(createPrismaAgentReadRepository(denied.client).listRuns(actor, "foreign", page), code("not_found"));
  assert.equal(denied.calls.length, 1);
});
test("只读入口拒绝API key，归属查询后abort不再查询条目，数据库错误固定", async () => {
  const controller = new AbortController(), db = database(() => { controller.abort(); return { id: "thread" }; });
  const repo = createPrismaAgentReadRepository(db.client);
  await assert.rejects(repo.listRuns(actor, "thread", page, controller.signal), code("request_aborted"));
  assert.equal(db.calls.length, 1);
  await assert.rejects(repo.listAssets({ ...actor, source: "api_key" }, page), code("unauthorized")); assert.equal(db.calls.length, 1);
  const failing = database(() => { throw new Error("postgres://private:credential@host/private prompt"); });
  await assert.rejects(createPrismaAgentReadRepository(failing.client).listAssets(actor, page), code("read_unavailable"));
});
test("成功作品按OutputImage id分页，保持历史计划且只选择所需验证字段", async () => {
  const row = artifact(), db = database(call => call.model === "agentRun" ? { id: "run" } : [row]);
  const result = await createPrismaAgentReadRepository(db.client).listArtifacts(actor, "run", page);
  assert.deepEqual(result.items, [{ id: row.output.id, kind: "image", planDigest: "c".repeat(64), stepNumber: 8, position: 1,
    mime: "image/png", sizeBytes: 80, createdAt: date.toISOString(), contentPath: `/api/agent/artifacts/${row.output.id}/content`,
    downloadPath: `/api/agent/artifacts/${row.output.id}/content?download=1`, visualReview: "not_performed" }]);
  assert.equal(/private|sha256|storage|attempt|provider/.test(JSON.stringify(result)), false);
  assert.equal(db.calls[1].args.take, 3); assert.equal(db.calls[1].args.where.run_id, "run"); assert.equal(db.calls[1].args.where.user_id, actor.userId);
  assert.deepEqual(db.calls[1].args.orderBy, { output_id: "asc" });
  assert.deepEqual(db.calls[0].args.select, { id: true });
  assert.equal(db.calls[1].args.select.job.select.step.select.turns, undefined);
});
test("损坏作品scope/hash/key/绑定固定失败，内容查询先owned定位及父级再完整验证", async () => {
  for (const mutate of [
    (row: ReturnType<typeof artifact>) => { row.artifact.scope.outputIndex = 1; },
    (row: ReturnType<typeof artifact>) => { row.artifact.sha256 = "bad"; },
    (row: ReturnType<typeof artifact>) => { row.artifact.storage_key = "uploads/foreign/private.png"; },
    (row: ReturnType<typeof artifact>) => { row.output.job_id = "other"; },
    (row: ReturnType<typeof artifact>) => { row.job.step.business_managed = false; },
    (row: ReturnType<typeof artifact>) => { row.job.step.plan_digest = "d".repeat(64); },
    (row: ReturnType<typeof artifact>) => { row.job.quote.outputCredits = [1, 3]; },
  ]) {
    const row = artifact(); mutate(row);
    const db = database(call => call.model === "agentRun" ? { id: "run" } : [row]);
    await assert.rejects(createPrismaAgentReadRepository(db.client).listArtifacts(actor, "run", page), code("content_unavailable"));
  }
  const row = artifact(), db = database(call => call.model === "agentRun" ? { id: "run" }
    : call.args.select.run_id === true && !call.args.select.job ? { run_id: "run" } : row);
  const media = await createPrismaAgentReadRepository(db.client).artifactContent(actor, row.output.id);
  assert.equal(media.key, row.artifact.storage_key); assert.equal(db.calls.length, 3);
  assert.equal(db.calls[0].args.where.user_id, actor.userId); assert.equal(db.calls[2].args.where.run_id, "run");
  const orphan = database(() => null);
  await assert.rejects(createPrismaAgentReadRepository(orphan.client).artifactContent(actor, row.output.id), code("not_found"));
  assert.equal(orphan.calls.length, 1);
});
