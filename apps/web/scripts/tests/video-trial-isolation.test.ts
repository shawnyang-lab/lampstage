import test from "node:test";
import assert from "node:assert/strict";
import { draftCancellationBlock, summarizeVideoJob, videoJobClosureBlock } from "../../lib/video/job-lifecycle";

test("单次任务的已付费状态不能被旧关闭和草稿取消 API 消费", () => {
  const job = { id: "vc_example", title: "single", stage: "attention", status: "attention", phase: "render", revision: 2,
    lease_owner: null, lease_until: null, error: null, created_at: new Date(), updated_at: new Date(),
    data: { version: 1, generationMode: "single_call", segments: [], imageCalls: 0, singleCall: { billing: { charged_credits: 2 } } } };
  assert.equal(videoJobClosureBlock(job, []), "single_call_api_required");
  assert.equal(draftCancellationBlock({ ...job, status: "draft", phase: "prepare", revision: 0 }, false), "single_call_api_required");
  const view = summarizeVideoJob(job, false, []);
  assert.equal(view.kind, "single_call");
  assert.equal(view.can_close, false);
  assert.equal(view.can_cancel, false);
  assert.equal(view.counts_toward_limit, true);
});

test("损坏的 singleCall 标记也必须隔离，不能落入旧流程", () => {
  const job = { id: "vc_bad", status: "attention", phase: "render", revision: 0, lease_owner: null, lease_until: null, error: null,
    data: { version: 1, imageCalls: 0, segments: [], singleCall: null } };
  assert.equal(videoJobClosureBlock(job, []), "single_call_api_required");
});
