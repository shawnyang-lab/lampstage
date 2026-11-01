import { randomUUID } from "node:crypto";
import type { PrismaClient, VideoJob } from "@prisma/client";
import type { createProductionDirectState as DirectStateFactory } from "../lib/video/direct/production-factory";
import { assertExecutableData, assertFormalStartup, executionMode } from "../lib/video/execution-policy";
import { runWorkerCycle, paidWorkerReady } from "../lib/video/worker-loop";
import { shouldClaimJobs, videoWorkerPaused } from "../lib/video/control";
import { claimDirectRecovery } from "../lib/video/direct/recovery";

type DirectReadiness = { ready: boolean; recoveryReady: boolean; reasons?: readonly string[] };
const readinessDetail = (base: string, ready: boolean, reasons: readonly string[]) => {
  if (ready) return base;
  const safeReasons = reasons.filter(reason => /^[a-z0-9_]+$/.test(reason)).slice(0, 8);
  return `${base}; readiness=${safeReasons.join(",") || "unavailable"}`;
};
/** 生产循环和离线回归共用此接线，恢复领取不依赖付费开关。 */
export async function runDirectWorkerCycle<T extends Pick<VideoJob, "data" | "phase">>(deps: {
  readiness: DirectReadiness; halted: boolean; stopping: boolean; env?: NodeJS.ProcessEnv;
  claim: (options: { recoveryOnly: boolean }) => Promise<T | null>;
  process: (job: T) => Promise<"safe" | "needs_review">;
  log?: (message: string, detail?: unknown) => void;
}) {
  const env = deps.env ?? process.env;
  const blocked = () => deps.halted || deps.stopping || videoWorkerPaused(env);
  const submissionReady = deps.readiness.ready && shouldClaimJobs(env);
  const recoveryOnly = !submissionReady;
  return runFormalWorkerCycle({
    shouldClaim: () => !blocked() && (submissionReady || deps.readiness.recoveryReady),
    claim: () => deps.claim({ recoveryOnly }),
    process: async job => {
      if (blocked() || (recoveryOnly && job.phase !== "reconcile")) throw new Error("formal_work_scope_changed");
      return deps.process(job);
    },
    log: deps.log,
  });
}

/** 无配置加载/自动启动副作用；测试仅注入假领取和处理函数。 */
export async function runFormalWorkerCycle<T extends Pick<VideoJob, "data" | "phase">>(deps: {
  shouldClaim: () => boolean; claim: () => Promise<T | null>; process: (job: T) => Promise<"safe" | "needs_review">;
  log?: (message: string, detail?: unknown) => void;
}) {
  assertFormalStartup();
  return runWorkerCycle({ ...deps, shouldClaim: () => executionMode() === "formal" && deps.shouldClaim(),
    process: async (job: T) => {
      assertFormalStartup(); assertExecutableData(job.data);
      if (!["render", "reconcile"].includes(job.phase)) throw new Error("invalid_formal_phase");
      return deps.process(job);
    } });
}

export async function runDirectWorker(options: {
  db?: PrismaClient; createState?: typeof DirectStateFactory; signal?: AbortSignal; wait?: () => Promise<void>;
} = {}) {
  assertFormalStartup();
  const [{ prisma }, { claimJob }, { processDirectSingleCall }, { createProductionDirectState },
    { DIRECT_WORKER_PREFIX, directWorkerDetail, ORIGINAL_WORKER_PREFIX, originalWorkerDetail }] = await Promise.all([
    import("../lib/db"), import("../lib/video/repository"), import("../lib/video/direct/processor"),
    import("../lib/video/direct/production-factory"), import("../lib/video/direct/production-config"),
  ]);
  const db = options.db ?? prisma, createState = options.createState ?? createProductionDirectState;
  const configuredModes: ("reference_video" | "original_images")[] = ["reference_video"];
  if (process.env.VIDEO_ORIGINAL_BACKEND || process.env.VIDEO_ORIGINAL_DOWNLOAD_HOSTS) configuredModes.push("original_images");
  const modes = configuredModes.map(mode => ({ mode,
    id: `${mode === "original_images" ? ORIGINAL_WORKER_PREFIX : DIRECT_WORKER_PREFIX}${randomUUID()}`,
    runtimeReady: false, recoveryReady: false, nextRecoveryScan: 0 }));
  const stop = new AbortController();
  const requestStop = () => stop.abort();
  options.signal?.addEventListener("abort", requestStop, { once: true });
  if (options.signal?.aborted) requestStop();
  process.on("SIGINT", requestStop); process.on("SIGTERM", requestStop);
  let halted = false;
  let beatPending: Promise<void> | null = null;
  const beat = (): Promise<void> => {
    if (beatPending) return beatPending;
    beatPending = (async () => {
      assertFormalStartup();
      for (const entry of modes) {
        const state = await createState({ db, signal: stop.signal, mode: entry.mode });
        try {
          entry.runtimeReady = state.readiness.ready;
          entry.recoveryReady = state.readiness.recoveryReady;
          const baseDetail = (entry.mode === "original_images" ? originalWorkerDetail : directWorkerDetail)(state.readiness.configurationId);
          const fields = { heartbeat_at: new Date(), image_ready: false, sixref_ready: false,
            video_ready: paidWorkerReady({ runtimeReady: entry.runtimeReady, halted, paused: !shouldClaimJobs(), stopping: stop.signal.aborted }),
            detail: readinessDetail(baseDetail, entry.runtimeReady, state.readiness.reasons) };
          await db.videoWorker.upsert({ where: { id: entry.id }, create: { id: entry.id, ...fields }, update: fields });
        } finally { state.runtime?.cancel?.(); }
      }
    })().catch(error => { for (const entry of modes) { entry.runtimeReady = false; entry.recoveryReady = false; } throw error; }).finally(() => { beatPending = null; });
    return beatPending;
  };
  let timer: ReturnType<typeof setInterval> | undefined;
  try {
    await beat();
    timer = setInterval(() => { void beat().catch(() => console.error("Formal video heartbeat unavailable.")); }, 20_000);
    while (!stop.signal.aborted) {
      let claimed = false;
      for (const entry of modes) {
      const cycle = await runDirectWorkerCycle({
        readiness: { ready: entry.runtimeReady, recoveryReady: entry.recoveryReady }, halted, stopping: stop.signal.aborted,
        claim: async options => {
          if (process.env.VIDEO_DIRECT_AUTO_RECOVERY_ENABLED === "true" && entry.recoveryReady && Date.now() >= entry.nextRecoveryScan) {
            const recovered = await claimDirectRecovery(entry.id, db, { mode: entry.mode });
            entry.nextRecoveryScan = Date.now() + 30_000;
            if (recovered) return recovered;
          }
          return claimJob(entry.id, db, { ...options, mode: entry.mode });
        },
        process: async job => {
          const state = await createState({ db, signal: stop.signal, mode: entry.mode });
          try { return await processDirectSingleCall(job, entry.id, { db, runtime: state.runtime, signal: stop.signal, readinessReasons: state.readiness.reasons }); }
          finally { state.runtime?.cancel?.(); }
        },
        log: () => console.error("Formal video execution requires review."),
      }).catch(() => ({ claimed: false, halted: true }));
      claimed ||= cycle.claimed;
      if (cycle.halted) {
        halted = true;
        await Promise.resolve(beatPending).catch(() => undefined);
        await db.videoWorker.updateMany({ where: { id: { in: modes.map(m => m.id) } }, data: { video_ready: false, image_ready: false, sixref_ready: false } });
      }
      }
      if (!claimed) await (options.wait ? options.wait() : new Promise(resolve => setTimeout(resolve, 2_000)));
    }
  } finally {
    if (timer) clearInterval(timer);
    await Promise.resolve(beatPending).catch(() => undefined);
    await db.videoWorker.deleteMany({ where: { id: { in: modes.map(m => m.id) } } }).catch(() => undefined);
    await db.$disconnect();
    options.signal?.removeEventListener("abort", requestStop);
    process.off("SIGINT", requestStop); process.off("SIGTERM", requestStop);
  }
}
