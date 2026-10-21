import assert from "node:assert/strict";
import test, { type TestContext } from "node:test";
import { NextRequest } from "next/server";
import { prisma } from "../../lib/db";
import { GET } from "../../app/api/v1/jobs/[id]/route";
import { dispatchMcp } from "../../lib/mcp-tools";
import { applyCandidateReview, candidateReviewToken } from "../../lib/video/candidate-review";
import type { CandidateTiming } from "../../lib/video/candidate-quality";
import { CandidateReviewError } from "../../lib/video/candidate-review-error";
import { checkReviewToken } from "../../lib/video/consent";
import type { VideoJobData } from "../../lib/video/types";

const jobId = "timing-fixture";
const hash = "a".repeat(64);
const request = (pathname = `/api/v1/jobs/${jobId}`) => new NextRequest(`https://lampstage.test${pathname}`, {
  headers: { authorization: "Bearer lmp_live_synthetic_timing_test" },
});

function candidateData(): VideoJobData {
  return { version: 1, generationMode: "six_references", workflowProfile: "sixref-v1", imageCalls: 0,
    sourceDuration: 3.711, referenceImages: [], segments: [{ index: 0, start: 0, duration: 4, trimStart: 0,
      sourceWindowDuration: 3.711, instructions: "完成完整动作", beforeState: "动作开始", afterState: "动作完成",
      referenceImages: [{ assetId: "opening", role: "start_state", label: "完整起态", key: `videos/${jobId}/opening.png`, sha256: hash }],
      candidateKey: `videos/${jobId}/candidate.mp4`, candidateSha256: hash,
      tailKey: `videos/${jobId}/tail.png`, tailSha256: hash,
      candidateMedia: { duration: 107 / 24, width: 704, height: 1280, fps: 24, frameCount: 107 } }] };
}

function stub(t: TestContext, target: object, method: string, replacement: () => Promise<unknown>) {
  const delegate = target as Record<string, () => Promise<unknown>>;
  const original = delegate[method];
  delegate[method] = replacement;
  t.after(() => { delegate[method] = original; });
}

function fixture(t: TestContext, data = candidateData()) {
  const previousEndpoint = process.env.R2_ENDPOINT;
  process.env.R2_ENDPOINT = "";
  t.after(() => { if (previousEndpoint === undefined) delete process.env.R2_ENDPOINT; else process.env.R2_ENDPOINT = previousEndpoint; });
  t.mock.method(globalThis, "fetch", async () => { throw new Error("查询回归不允许联网"); });
  stub(t, prisma.apiKey, "findUnique", async () => ({ id: "fixture-key", revoked_at: null, user: { id: "owner" } }));
  stub(t, prisma.apiKey, "update", async () => ({}));
  stub(t, prisma.generationJob, "findFirst", async () => null);
  stub(t, prisma.videoJob, "findFirst", async () => ({ id: jobId, user_id: "owner", phase: "render", status: "review",
    data, stage: "候选待审阅", created_at: new Date(0), updated_at: new Date(0) }));
  stub(t, prisma.videoJob, "updateMany", async () => { throw new Error("查询不得修改视频任务"); });
}

function assertTiming(timing: CandidateTiming | undefined) {
  assert.ok(timing);
  assert.equal(timing?.status, "incompatible");
  assert.equal(timing?.reason, "duration_out_of_range");
  assert.equal(timing?.actual_duration, 107 / 24);
  assert.equal(timing?.source_duration, 3.711);
  assert.equal(timing?.requested_duration, 4);
  assert.equal(timing?.delivery_duration, 3.7);
  assert.ok(timing.allowed_kept_duration);
  assert.ok(Math.abs(timing.allowed_kept_duration.max - 4.255) < 1e-9);
  assert.equal(timing?.max_retime_ratio, 1.15);
  assert.equal(timing?.visual_review_required, true);
}

test("公开任务 GET 返回这组真实数值的时长诊断且不改变候选", async t => {
  const data = candidateData(), before = structuredClone(data);
  fixture(t, data);
  const response = await GET(request(), { params: { id: jobId } });
  assert.ok(response);
  assert.equal(response.status, 200);
  const body = await response.json();
  assertTiming(body.segments[0].candidate_timing);
  assert.equal(body.segments[0].accepted, false);
  assert.deepEqual(data, before);
});

test("MCP get_job 经实际公开查询路由返回相同时长诊断", async t => {
  fixture(t);
  const reply = await dispatchMcp({ jsonrpc: "2.0", id: 1, method: "tools/call", params: {
    name: "get_job", arguments: { job_id: jobId } } }, request("/api/mcp"), { logCall: () => {} }) as {
      result: { isError?: boolean; structuredContent: { segments: { candidate_timing?: CandidateTiming }[] }; content: { text: string }[] };
    };
  assert.equal(reply.result.isError, undefined);
  assertTiming(reply.result.structuredContent.segments[0].candidate_timing);
  assert.deepEqual(JSON.parse(reply.result.content[0].text), reply.result.structuredContent);
});

test("没有候选的片段不声称已有候选时长诊断", async t => {
  const data = candidateData();
  delete data.segments[0].candidateKey;
  delete data.segments[0].candidateMedia;
  fixture(t, data);
  const response = await GET(request(), { params: { id: jobId } });
  assert.ok(response);
  assert.equal(response.status, 200);
  assert.equal((await response.json()).segments[0].candidate_timing, undefined);
});

test("仅推进九小时不使摘要失效；未裁剪接受仍因时长拒绝", t => {
  const data = candidateData();
  t.mock.method(Date, "now", () => 1_800_000_000_000);
  const before = candidateReviewToken(jobId, data);
  t.mock.method(Date, "now", () => 1_800_000_000_000 + 9 * 60 * 60 * 1000);
  const after = candidateReviewToken(jobId, data);
  assert.equal(after, before);
  assert.deepEqual(checkReviewToken(before, after), { ok: true });
  assert.throws(() => applyCandidateReview(data, [{ segment_index: 0, candidate_sha256: hash, action: "accept" }]),
    (error: unknown) => error instanceof CandidateReviewError && error.reason === "duration_incompatible" && error.segmentIndex === 0);
  assert.equal(data.segments[0].accepted, undefined);
});
