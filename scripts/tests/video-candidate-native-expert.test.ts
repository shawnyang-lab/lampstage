import assert from "node:assert/strict";
import test from "node:test";
import { dispatchMcp, mcpToolInternals } from "../../apps/web/lib/mcp-tools";

// 运行真实 dispatcher/routeResult；仅以合成路由响应替代业务调用，不鉴权或访问数据库。
type Reply = { result: { isError?: boolean; structuredContent?: Record<string, unknown>; content: { type: string; text: string }[] } };
async function rejected(status: number, body: object) {
  let calls = 0;
  const reply = await dispatchMcp({ jsonrpc: "2.0", id: 1, method: "tools/call", params: {
    name: "review_video_segments", arguments: { job_id: "synthetic-job" },
  } }, new Request("https://lampstage.test/api/mcp"), {
    invokeTool: async () => { calls += 1; return mcpToolInternals.routeResult(Response.json(body, { status })); },
    logCall: () => {},
  }) as Reply;
  assert.equal(calls, 1);
  return reply;
}

test("原生 MCP 用业务错误封装保留两个层级的时长原因", async () => {
  const timing = { status: "incompatible", reason: "duration_out_of_range", source_duration: 3.711,
    requested_duration: 4, actual_duration: 4.458333, trim_start: 0, kept_duration: 4.458333,
    delivery_duration: 3.7, retime_ratio: 1.2049548648648647, max_retime_ratio: 1.15,
    allowed_kept_duration: { min: 3.2269565217391305, max: 4.255 }, visual_review_required: true };
  const reply = await rejected(400, { error: "invalid_candidate_review", reason: "duration_incompatible",
    segment_index: 0, timing: { ...timing, token: "private-synthetic-marker" }, message: "private-synthetic-marker" });
  assert.equal(reply.result.isError, true);
  const safe = reply.result.structuredContent;
  assert.equal(safe?.error, "invalid_candidate_review");
  assert.equal(safe?.reason, "duration_incompatible");
  assert.deepEqual(safe?.timing, timing);
  assert.deepEqual(JSON.parse(reply.result.content[0].text), safe);
  assert.equal(JSON.stringify(reply).includes("private-synthetic-marker"), false);
});

test("原生 MCP 旧端裸拒绝不会伪造 reason 或 timing", async () => {
  const reply = await rejected(400, { error: "invalid_candidate_review", message: "private-synthetic-marker" });
  assert.equal(reply.result.isError, true);
  assert.equal(reply.result.structuredContent, undefined);
  assert.deepEqual(reply.result.content, [{ type: "text", text: "invalid_candidate_review" }]);
});

test("原生 MCP review_changed 保留独立错误码且不回显旧摘要", async () => {
  const reply = await rejected(409, { error: "review_changed", review_token: "private-synthetic-marker",
    candidate_review_token: "private-synthetic-marker", reason: "duration_incompatible" });
  assert.equal(reply.result.isError, true);
  assert.equal(reply.result.structuredContent, undefined);
  assert.deepEqual(reply.result.content, [{ type: "text", text: "review_changed" }]);
});

test("原生 MCP 未知拒绝原因不变成可接受诊断", async () => {
  const reply = await rejected(400, { error: "invalid_candidate_review", reason: "unknown_future_reason",
    timing: { status: "compatible" }, message: "private-synthetic-marker" });
  assert.equal(reply.result.isError, true);
  assert.equal(reply.result.structuredContent, undefined);
  assert.deepEqual(reply.result.content, [{ type: "text", text: "invalid_candidate_review" }]);
});
