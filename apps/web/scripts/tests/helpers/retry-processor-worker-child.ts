import { PrismaClient } from "@prisma/client";
import { claimJob } from "../../../lib/video/repository";
import { processDirectSingleCall } from "../../../lib/video/direct/processor";
import { directConfiguration } from "../../../lib/video/direct/production-profile";
import { originalConfiguration } from "../../../lib/video/direct/original-profile";
import { candidateKey, candidateIdentityDigest } from "../../../lib/video/backend-runtime/collector";
import { videoData } from "../../../lib/video/types";
import type { DirectRuntime } from "../../../lib/video/direct/contracts";
import type { VideoTerminalFailure } from "../../../lib/video/backends/contracts";
import { directAttemptIndex, retrySubmissionReady } from "../../../lib/video/direct/attempts";
import { videoWorkerPaused } from "../../../lib/video/control";

const url = process.env.DATABASE_URL;
const [jobId, owner, requestedMode] = process.argv.slice(2);
if (!url || !jobId || !owner) throw new Error("retry_processor_worker_child_arguments");

async function main() {
  const db = new PrismaClient({ datasourceUrl: url, log: [] });
  const startedAt = new Date().toISOString();
  const events: string[] = [];
  try {
    const before = await db.videoJob.findUniqueOrThrow({ where: { id: jobId } });
    const data = videoData(before.data);
    const historicalBinding = data.directBinding ?? data.directAttempts?.failures[0]?.binding;
    if (!historicalBinding) throw new Error("retry_processor_worker_child_binding_missing");
    const mode = requestedMode === "original_images" ? "original_images" : "reference_video";
    const configuration = (accountId: string) => mode === "original_images"
      ? originalConfiguration(accountId, historicalBinding.width, historicalBinding.height)
      : directConfiguration(accountId, historicalBinding.width, historicalBinding.height);
    const credentialRef = historicalBinding.credentialRef;
    const runtime: DirectRuntime = {
      mode,
      env: { ...process.env, NODE_ENV: "test", VIDEO_EXECUTION_MODE: "formal", VIDEO_PAID_GENERATION_ENABLED: "true",
        VIDEO_WORKER_PAUSED: "false", VIDEO_SINGLE_CALL_QUOTE_CREDITS: "10", VIDEO_ORIGINAL_QUOTE_CREDITS: "10",
        VIDEO_DIRECT_BOUNDED_RETRY_ENABLED: "true" },
      configuration,
      credentialConfigured: ref => ref === credentialRef,
      recoveryConfigured: binding => binding.credentialRef === credentialRef,
      prepare: async (_call, binding) => { events.push("prepare"); return { ...configuration(binding.accountId), values: { prompt: "offline processor recovery" } }; },
      backend: (binding, gate) => ({
        backendId: binding.backendId,
        capabilities: { submit: true, status: true, results: true, cancel: false, billing: false, enabledModes: [],
          sixReferences: { enabled: false, verification: "unknown" }, sourceWindow: { enabled: false, verification: "unknown" },
          audio: { enabled: false, verification: "unknown" } },
        submit: async request => {
          events.push("submit");
          const input = { ...configuration(binding.accountId), values: request.values };
          const decision = await gate.claim(request.intent, input);
          if (decision !== "claimed") return { kind: "definite_not_submitted", code: "authorization_denied" };
          return { kind: "accepted", taskId: String(900000000 + (process.pid % 99_999_999)) };
        },
        status: async task => {
          events.push(`status:${task.taskId}`);
          const failure: VideoTerminalFailure = { version: 1, provider: "runninghub", taskId: task.taskId,
            reason: "execution_timeout", observedAt: new Date().toISOString() };
          return { kind: "failed", code: "provider_task_failed", failure };
        },
        results: async task => ({ kind: "failed", code: "provider_task_failed", failure: {
          version: 1, provider: "runninghub", taskId: task.taskId, reason: "execution_timeout", observedAt: new Date().toISOString(),
        } }),
      }),
      collector: {
        recover: async () => null,
        collect: async () => { throw new Error("retry_processor_worker_child_unexpected_collect"); },
      },
      collectOutputs: async identity => ({ identityDigest: candidateIdentityDigest(identity), key: candidateKey(identity),
        sha256: "a".repeat(64), sizeBytes: 1024, duration: identity.requestedDuration, width: identity.width, height: identity.height }),
    };
    const claimed = await claimJob(owner, db, { mode });
    events.push(claimed ? "claimed" : "not_claimed");
    const claimedData = claimed ? videoData(claimed.data) : null;
    const preflight = claimed && claimedData ? {
      status: claimed.status, phase: claimed.phase, revision: claimed.revision, leaseOwner: claimed.lease_owner,
      attempt: directAttemptIndex(claimedData, claimed.id), retryReady: retrySubmissionReady(claimedData, claimed.id, runtime.env),
      paused: videoWorkerPaused(runtime.env), nextAttemptAt: claimedData.directAttempts?.nextAttemptAt ?? null,
    } : null;
    const result = claimed ? await processDirectSingleCall(claimed, owner, { db, runtime }) : null;
    events.push(`result:${result ?? "null"}`);
    const after = await db.videoJob.findUniqueOrThrow({ where: { id: jobId }, select: {
      status: true, phase: true, error: true, revision: true, lease_owner: true, lease_until: true, not_before: true, data: true,
    } });
    const afterData = videoData(after.data);
    console.log(JSON.stringify({ pid: process.pid, startedAt, endedAt: new Date().toISOString(), claimed: Boolean(claimed), result,
      events, preflight,
      state: { status: after.status, phase: after.phase, error: after.error, revision: after.revision, leaseOwner: after.lease_owner,
        leaseUntil: after.lease_until, notBefore: after.not_before, attempt: afterData.directAttempts?.current ?? null,
        nextAttemptAt: afterData.directAttempts?.nextAttemptAt ?? null, bindingState: afterData.directBinding?.state ?? null } }));
  } finally {
    await db.$disconnect();
  }
}

void main().catch(error => { console.error(error); process.exitCode = 1; });
