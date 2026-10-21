import { randomUUID } from "node:crypto";
import type { SessionRunDTO } from "../../lib/agent-session/dto";
import { sha256, type OfflineHost } from "./offline-host";
import type { OfflineHttpResult } from "./http-client";

export function check(condition: unknown, code: string): asserts condition {
  if (!condition) throw new Error(`offline_check_${code}`);
}
export function json<T>(response: { bytes: Buffer }): T { return JSON.parse(response.bytes.toString("utf8")) as T; }
export const events = (bytes: Buffer) => [...bytes.toString("utf8").matchAll(/^id: (\d+)$/gm)].map(match => Number(match[1]));
export async function createApprovedRun(host: OfflineHost, count = 1, concurrent = 1) {
  const stages: Record<string, number> = {};
  const record = (name: string, response: { status: number }, expected: number) => {
    stages[name] = response.status; check(response.status === expected, name); return response;
  };
  record("assets", await host.http.request("/api/agent/assets"), 200);
  const thread = json<{ id: string }>(record("thread", await host.http.request("/api/agent/threads", { method: "POST", body: {} }), 201) as OfflineHttpResult);
  const body = { brief: "Create offline PNG color samples", image_count: count,
    reference_assets: [{ asset_id: host.assetId, role: "product", label: "Sample" }] };
  const key = randomUUID(), request = { method: "POST", headers: { "Idempotency-Key": key }, body };
  const path = `/api/agent/threads/${thread.id}/runs`;
  const replies = await Promise.all(Array.from({ length: concurrent }, () => host.http.request(path, request)));
  for (const reply of replies) record("create", reply, 202);
  const ids = replies.map(reply => json<{ runId: string }>(reply).runId);
  check(new Set(ids).size === 1, "create_idempotency");
  const runId = ids[0];
  check(await host.db.agentRun.count({ where: { thread_id: thread.id } }) === 1, "one_run");
  record("keyConflict", await host.http.request(path, { ...request, body: { ...body, brief: "Different offline request" } }), 409);
  const view = json<SessionRunDTO>(record("plan", await host.http.request(`/api/agent/runs/${runId}`), 200) as OfflineHttpResult);
  check(view.plan.image?.aspectRatio === "1_1" && view.plan.outputCount === count, "plan");
  check(view.budget.units.find(u => u.unit === "image_credit")?.authorizedUpperBound === count * 2, "quote");
  check(await host.db.agentImageJob.count({ where: { run_id: runId } }) === 0, "approval_before_job");
  const approvals = { method: "POST", headers: { "Idempotency-Key": randomUUID() }, body: { expectedRevision: view.revision, planDigest: view.planDigest } };
  const approved = record("approve", await host.http.request(`/api/agent/runs/${runId}/approve`, approvals), 200) as OfflineHttpResult;
  const replay = record("approveReplay", await host.http.request(`/api/agent/runs/${runId}/approve`, approvals), 200) as OfflineHttpResult;
  check(json<{ created: boolean }>(approved).created && !json<{ created: boolean }>(replay).created, "approval_replay");
  check(await host.db.agentApproval.count({ where: { run_id: runId } }) === 1, "one_approval");
  return { runId, threadId: thread.id, body, stages };
}

export async function verifyCompleted(host: OfflineHost, runId: string, count: number) {
  const steps = await host.db.agentStep.findMany({ where: { run_id: runId } });
  check(steps.length === 1 && steps[0].business_managed && steps[0].job_id, "step_mapping");
  const jobId = steps[0].job_id;
  check(await host.db.agentImageJob.count({ where: { run_id: runId } }) === 1, "one_image_job");
  check(await host.db.generationJob.count({ where: { id: jobId } }) === 1, "business_job");
  check(await host.db.creditTransaction.count({ where: { related_job_id: jobId, type: "consume" } }) === 1, "one_debit");
  check(await host.db.outputImage.count({ where: { job_id: jobId } }) === count, "outputs");
  const receipts = await host.db.agentImageArtifact.findMany({ where: { job_id: jobId } });
  check(receipts.length === count && receipts.every(r => r.sha256 === sha256(host.output)), "real_receipts");
  const slots = await host.db.agentImageSlot.findMany({ where: { job_id: jobId } });
  check(slots.length === count && slots.every(s => s.status === "succeeded" && s.output_id && receipts.some(r => r.attempt_id === s.attempt_id)), "output_receipt_link");
  const turns = await host.db.agentModelTurn.findMany({ where: { run_id: runId }, orderBy: { turn_index: "asc" } });
  check(turns.length === 2 && turns[1].finish === "completed", "two_model_turns");
  const view = json<SessionRunDTO>(await host.http.request(`/api/agent/runs/${runId}`));
  check(view.status === "completed" && view.budget.units.find(u => u.unit === "image_credit")?.confirmedSettled === count * 2, "settled_budget");
  return { jobId, stepId: steps[0].attempt_id, slotIds: slots.map(s => s.attempt_id) };
}

export interface WorkflowReport {
  stages: Record<string, number>; artifactCount: number; bytesVerified: boolean;
  duplicateRequestsSuppressed: boolean; recoveryReusedOriginal: boolean; lostHintRecovered: boolean;
  sseCursorVerified: boolean; modelTurns: number;
}
export async function executeOfflineWorkflow(host: OfflineHost, checkpoint?: (stage: string, host: OfflineHost) => Promise<void>): Promise<WorkflowReport> {
  const f = await createApprovedRun(host, 2, 10);
  await checkpoint?.("approved", host);
  const before = { ...host.counters };
  const first = await host.http.request(`/api/agent/runs/${f.runId}/events`, { stopAfterFirstEvent: true });
  check(first.status === 200 && first.interrupted, "sse_disconnect");
  const seen = events(first.bytes), cursor = seen.at(-1)!;
  check(seen.length > 0 && host.counters.posts === before.posts && host.counters.modelCalls === before.modelCalls, "read_no_wake");
  check(await host.db.agentImageJob.count({ where: { run_id: f.runId } }) === 0, "lost_hint_no_auto_drain");
  await checkpoint?.("before_wake", host);
  const waking = host.app.wakeOwnedRun(host.owner, f.runId, { signal: host.signal });
  // 宿主登记后的 wake 由 app 持续追踪，即使 checkpoint 抛错也由 finally drain。
  void waking.catch(() => undefined);
  await checkpoint?.("wake_started", host);
  check((await waking).status === "completed", "wake_complete");
  const original = await verifyCompleted(host, f.runId, 2), sent = host.counters.posts;
  await host.app.wakeOwnedRun(host.owner, f.runId, { signal: host.signal });
  const rebuilt = host.buildApp({ client: host.createClient() }); host.useApp(rebuilt);
  await rebuilt.wakeOwnedRun(host.owner, f.runId, { signal: host.signal });
  const recovered = await verifyCompleted(host, f.runId, 2);
  check(JSON.stringify(recovered) === JSON.stringify(original) && host.counters.posts === sent && sent === 2, "repeat_recovery");
  const remaining = await host.http.request(`/api/agent/runs/${f.runId}/events?after=0`, { headers: { "Last-Event-ID": String(cursor) } });
  f.stages.events = remaining.status;
  const after = events(remaining.bytes), persistent = await host.db.agentEvent.findMany({ where: { run_id: f.runId }, orderBy: { event_seq: "asc" } });
  check(remaining.status === 200 && after.every((seq, i) => seq > (i ? after[i - 1] : cursor)), "cursor_monotonic");
  check(JSON.stringify([...seen, ...after]) === JSON.stringify(persistent.map(e => e.event_seq)), "persistent_events");
  const list = await host.http.request(`/api/agent/runs/${f.runId}/artifacts`); f.stages.artifacts = list.status;
  const artifacts = json<{ items: Array<{ contentPath: string; downloadPath: string }> }>(list).items;
  check(list.status === 200 && artifacts.length === 2, "artifact_list");
  for (const artifact of artifacts) {
    const bytes = await host.http.request(artifact.contentPath), download = await host.http.request(artifact.downloadPath);
    f.stages.content = bytes.status; f.stages.download = download.status;
    check(bytes.status === 200 && download.status === 200 && sha256(bytes.bytes) === sha256(host.output) &&
      sha256(download.bytes) === sha256(host.output) && download.headers["content-disposition"]?.startsWith("attachment"), "download_hash");
  }
  check((await host.db.user.findUniqueOrThrow({ where: { id: host.owner.userId } })).credit_balance === 96, "balance");
  return { stages: f.stages, artifactCount: artifacts.length, bytesVerified: true, duplicateRequestsSuppressed: true,
    recoveryReusedOriginal: true, lostHintRecovered: true, sseCursorVerified: true, modelTurns: host.counters.modelCalls };
}
