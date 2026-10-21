import assert from "node:assert/strict";
import test from "node:test";
import { lstat } from "node:fs/promises";
import { request } from "node:http";
import { setTimeout as delay } from "node:timers/promises";
import type { Prisma, PrismaClient } from "@prisma/client";
import { withOfflineHost, sha256, OfflineHostError, type OfflineHost } from "../agent-local-demo/offline-host";
import { createApprovedRun, executeOfflineWorkflow, json, verifyCompleted } from "../agent-local-demo/workflow";
import { runOfflineDemo } from "../agent-local-demo/run";
import { PrismaImageRepository } from "../../lib/jobs/image-prisma-repository";
import { createPrismaImageArtifactStore } from "../../lib/jobs/image-prisma-artifacts";
import { imageArtifactId } from "../../lib/jobs/image-provider-adapter";

function gate(host: OfflineHost) {
  let resume!: () => void, entered!: () => void;
  const ready = new Promise<void>(resolve => { entered = resolve; });
  const wait = new Promise<void>(resolve => { resume = resolve; });
  // 故障桩有独立上限；finally 无论何时进入都可释放，不制造永不结束的依赖。
  const timer = setTimeout(resume, 5000), release = () => { clearTimeout(timer); resume(); };
  host.onCleanup(release);
  return { entered, ready, wait, release };
}
const wake = (h: OfflineHost, runId: string, signal = h.signal) => h.app.wakeOwnedRun(h.owner, runId, { signal });
const cleaned = (result: { cleanup: object }) => assert.ok(Object.values(result.cleanup).every(value => value === true));
async function closed(resource: { origin: string; root: string }) {
  await assert.rejects(lstat(resource.root), { code: "ENOENT" });
  await new Promise<void>((resolve, reject) => {
    const req = request(resource.origin, { agent: false, timeout: 1000 });
    req.on("response", () => { req.destroy(); reject(new Error("port_still_open")); });
    req.on("error", error => (error as NodeJS.ErrnoException).code === "ECONNREFUSED" ? resolve() : reject(new Error("port_not_verified")));
    req.on("timeout", () => { req.destroy(); reject(new Error("port_check_timeout")); }); req.end();
  });
}

test("W4A 真实 PG/store/HTTP 的完整闭环、防重、归属和晚回工作", { timeout: 180000 }, async t => {
  let resource!: { origin: string; root: string };
  const result = await withOfflineHost(async h => {
    await t.test("十次并发、审批、两模型回合、SSE cursor、正式 receipt/output/下载与新 client 重建", async () => {
      const report = await executeOfflineWorkflow(h);
      assert.equal(report.artifactCount, 2); assert.equal(report.modelTurns, 2); assert.ok(report.bytesVerified);
      assert.ok(h.counters.hints > 1); assert.equal(h.counters.providerCalls, 2);
    });
    await t.test("双账户 run/events/asset/artifact 404、零对象读取/零执行；同源与可信wake边界", async () => {
      const run = await h.db.agentRun.findFirstOrThrow({ where: { user_id: h.owner.userId } });
      const artifact = await h.db.outputImage.findFirstOrThrow({ where: { job: { user_id: h.owner.userId } } });
      const before = { ...h.counters }, paths = [`/api/agent/runs/${run.id}`, `/api/agent/runs/${run.id}/events`,
        `/api/agent/runs/${run.id}/artifacts`, `/api/agent/assets/${h.assetId}/content`, `/api/agent/artifacts/${artifact.id}/content`];
      for (const path of paths) assert.equal((await h.http.request(path, { headers: { "x-offline-account": "other" } })).status, 404);
      assert.equal(h.counters.storeReads, before.storeReads); assert.equal(h.counters.posts, before.posts); assert.equal(h.counters.modelCalls, before.modelCalls);
      assert.equal((await h.http.request("/api/agent/threads", { method: "POST", body: {}, headers: { Origin: "http://foreign.invalid" } })).status, 403);
      assert.equal((await h.http.request("/api/agent/assets", { headers: { "x-offline-account": "unknown", "x-api-key": "offline-marker" } })).status, 401);
      await assert.rejects(h.app.wakeOwnedRun(h.other, run.id), { code: "not_found" });
      await assert.rejects(h.app.wakeOwnedRun({ ...h.owner, permissions: [] }, run.id), { code: "human_approval_required" });
      assert.equal(h.counters.posts, before.posts);
    });
    await t.test("准备事务提交后回执丢失，新client复用原step/job/slot且只扣一次", async () => {
      const f = await createApprovedRun(h), beforePosts = h.counters.posts;
      let faulted = false; const stoppedAfterCommit = new AbortController();
      const lostReply = new Proxy(h.db, { get(target, key) {
        if (key === "$transaction") return async (work: (tx: Prisma.TransactionClient) => Promise<unknown>, options?: object) => {
          const value = await target.$transaction(work, options);
          if (!faulted && await target.agentImageJob.count({ where: { run_id: f.runId } })) {
            faulted = true; stoppedAfterCommit.abort(); throw new Error("offline_committed_reply_lost");
          }
          return value;
        };
        const value = Reflect.get(target, key, target); return typeof value === "function" ? value.bind(target) : value;
      } }) as PrismaClient;
      h.useApp(h.buildApp({ client: lostReply }));
      assert.equal((await wake(h, f.runId, stoppedAfterCommit.signal)).status, "stopped"); await h.app.waitForIdle();
      assert.ok(faulted); assert.equal(h.counters.posts, beforePosts);
      const step = await h.db.agentStep.findFirstOrThrow({ where: { run_id: f.runId } });
      const slot = await h.db.agentImageSlot.findFirstOrThrow({ where: { job_id: step.job_id! } });
      h.useApp(h.buildApp({ client: h.createClient() }));
      assert.equal((await wake(h, f.runId)).status, "completed");
      const restored = await verifyCompleted(h, f.runId, 1);
      assert.equal(restored.jobId, step.job_id); assert.equal(restored.stepId, step.attempt_id); assert.deepEqual(restored.slotIds, [slot.attempt_id]);
      assert.equal(h.counters.posts, beforePosts + 1);
    });
    await t.test("已POST后unknown不重发；原正式receipt到达后恢复原映射", async () => {
      const f = await createApprovedRun(h), beforePosts = h.counters.posts;
      h.control.generate = async input => { await input.beforeSend!(); throw new Error("offline_unknown_after_post"); };
      await wake(h, f.runId);
      const step = await h.db.agentStep.findFirstOrThrow({ where: { run_id: f.runId } });
      const slot = await h.db.agentImageSlot.findFirstOrThrow({ where: { job_id: step.job_id! } });
      assert.equal(slot.status, "unknown"); assert.equal(h.counters.posts, beforePosts + 1);
      h.control.generate = undefined; h.useApp(h.buildApp({ client: h.createClient() }));
      await wake(h, f.runId); await wake(h, f.runId);
      assert.equal(h.counters.posts, beforePosts + 1);
      assert.equal(await h.db.agentImageJob.count({ where: { run_id: f.runId } }), 1);
      assert.equal(await h.db.outputImage.count({ where: { job_id: step.job_id! } }), 0);
      const job = await new PrismaImageRepository(h.db, { pricing: { quote: input => ({ pricingVersion: "offline-demo-v1", outputCredits: input.prompts.map(() => 2) }) } }).get(h.owner, step.job_id!);
      const scope = { userId: job.userId, runId: job.runId, stepKey: job.stepKey, jobId: job.id, attemptId: slot.attempt_id,
        outputIndex: slot.output_index, inputDigest: job.inputDigest, imageModel: job.input.imageModel, providerModel: job.input.providerModel };
      await createPrismaImageArtifactStore(h.db, h.store).writeOnce({ scope, artifactId: imageArtifactId(scope),
        sha256: sha256(h.output), bytes: h.output, mime: "image/png", sizeBytes: h.output.length });
      assert.equal((await wake(h, f.runId)).status, "completed");
      const recovered = await verifyCompleted(h, f.runId, 1);
      assert.equal(recovered.jobId, job.id); assert.deepEqual(recovered.slotIds, [slot.attempt_id]); assert.equal(h.counters.posts, beforePosts + 1);
    });
    await t.test("wake超时后provider与正式artifact晚回仍被waitForIdle等待", async () => {
      const f = await createApprovedRun(h), hold = gate(h), stop = new AbortController();
      h.useApp(h.buildApp({ execution: { imageLeaseMs: 500, heartbeat: { intervalMs: 150, timeoutMs: 100 } } }));
      let providerEnded = false, wrote = false, idle = false;
      h.control.generate = async input => { await input.beforeSend!(); hold.entered(); await hold.wait; providerEnded = true;
        return { ok: true, bytes: h.output, mime: "image/png", attempt: { status: "response_received", http_status: 200 } }; };
      h.control.beforeWrite = async () => { wrote = true; await h.db.$queryRaw`SELECT 1`; };
      const pending = wake(h, f.runId, stop.signal);
      await hold.ready; stop.abort(); assert.equal((await pending).status, "stopped");
      const draining = h.app.waitForIdle().then(() => { idle = true; });
      await delay(30); assert.equal(idle, false); assert.equal(providerEnded, false);
      hold.release(); await draining;
      assert.ok(providerEnded && wrote); h.control.generate = undefined; h.control.beforeWrite = undefined;
      // 停止后的冻结 processor 保留原租约；真实过期前不能接管，也不能重新生成。
      const job = await h.db.agentImageJob.findFirstOrThrow({ where: { run_id: f.runId } });
      assert.ok(job.lease_expires_at);
      const remaining = Math.max(0, job.lease_expires_at.getTime() - Date.now() + 20);
      assert.ok(remaining < 1000); await delay(remaining);
      h.useApp(h.buildApp({ client: h.createClient() }));
      assert.equal((await wake(h, f.runId)).status, "completed"); await verifyCompleted(h, f.runId, 1);
    });
    await t.test("媒体超时响应不能使真实store.read脱离drain", async () => {
      const hold = gate(h); let idle = false, finished = false;
      h.useApp(h.buildApp({ execution: { mediaTimeoutMs: 100 } }));
      h.control.beforeRead = async () => { hold.entered(); await hold.wait; finished = true; };
      const reading = h.http.request(`/api/agent/assets/${h.assetId}/content`);
      await hold.ready; assert.equal((await reading).status, 502);
      const draining = h.app.waitForIdle().then(() => { idle = true; });
      await delay(30); assert.equal(idle, false); assert.equal(finished, false);
      hold.release(); await draining; assert.ok(finished); h.control.beforeRead = undefined;
    });
  }, { observe: value => { resource = value; } });
  cleaned(result); await closed(resource);
});

test("一次性demo在故障/中断时等晚回provider/媒体、关端口/DB并安全删目录", { timeout: 180000 }, async t => {
  for (const mode of ["failure", "abort"] as const) await t.test(mode, async () => {
    const stop = new AbortController(); let resource!: { origin: string; root: string }, late = false, wrote = false;
    let hold: ReturnType<typeof gate>;
    const report = await runOfflineDemo({ signal: stop.signal, observe: value => { resource = value; }, checkpoint: async (stage, h) => {
      if (stage === "before_wake") {
        hold = gate(h);
        h.control.generate = async input => { await input.beforeSend!(); hold.entered(); await hold.wait;
          await h.db.$queryRaw`SELECT 1`; late = true;
          return { ok: true, bytes: h.output, mime: "image/png", attempt: { status: "response_received", http_status: 200 } }; };
        h.control.beforeWrite = async () => { await lstat(resource.root); wrote = true; };
      }
      if (stage === "wake_started") { await hold.ready; if (mode === "abort") stop.abort(); else throw new Error("injected_offline_failure"); }
    } });
    assert.equal(report.success, false); assert.equal(report.error, "offline_demo_failed"); assert.ok(late && wrote);
    cleaned(report); await closed(resource);
    assert.doesNotMatch(JSON.stringify(report), /postgresql|127\.0\.0\.1|uploads\/|sample|userId|api.key|token/i);
  });
  await t.test("媒体在HTTP abort后晚回，清理回调抛错仍完成其余释放", async () => {
    let resource!: { origin: string; root: string }, finished = false, result: OfflineHostError | undefined;
    try {
      await withOfflineHost(async h => {
        const hold = gate(h);
        h.onCleanup(() => { throw new Error("controlled_cleanup_failure"); });
        h.control.beforeRead = async () => { hold.entered(); await hold.wait; await h.db.$queryRaw`SELECT 1`; finished = true; };
        void h.http.request(`/api/agent/assets/${h.assetId}/content`).catch(() => undefined);
        await hold.ready; throw new Error("controlled_media_failure");
      }, { observe: value => { resource = value; } });
    } catch (error) { assert.ok(error instanceof OfflineHostError); result = error; }
    assert.ok(result && finished); cleaned(result); await closed(resource);
  });
});
