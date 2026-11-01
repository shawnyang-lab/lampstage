import type { Prisma, PrismaClient, VideoJob } from "@prisma/client";
import { verifiedSingleCall } from "../../video-calls/settlement";
import { executionJobScope, isFormalVideoData } from "../execution-policy";
import { LEASE_MS } from "../repository";
import { videoData } from "../types";
import { directObservationTaskId, directBindingValid, originalBindingValid } from "./contracts";
import { directDigest, frozenCallDigest } from "./store";

export const DIRECT_RECOVERY_LIMIT = 12;
export interface DirectRecoveryProgress { version: 1; probes: number; lastProbeAt: string; nextProbeAt: string }

/** 保守验证完整的原调用；缺失回执绝不通过换号或再次提交补齐。 */
export function recoverableDirectTask(job: VideoJob): string | null {
  try {
    const data = videoData(job.data), call = verifiedSingleCall(job), b = data.directBinding;
    if (!isFormalVideoData(data) || data.cancellation || call.output || data.outputKey || call.terminal_failure ||
      !b || b.callDigest !== frozenCallDigest(call) || !["render", "reconcile"].includes(job.phase) ||
      !(call.version === 2 ? originalBindingValid(b) : directBindingValid(b))) return null;
    return directObservationTaskId(data, job.id);
  } catch { return null; }
}

export function directRecoveryProgress(data: unknown): DirectRecoveryProgress | null {
  const p = (data as { directRecovery?: DirectRecoveryProgress } | null)?.directRecovery;
  return p?.version === 1 && Number.isSafeInteger(p.probes) && p.probes >= 1 && p.probes <= DIRECT_RECOVERY_LIMIT &&
    Number.isFinite(Date.parse(p.lastProbeAt)) && Number.isFinite(Date.parse(p.nextProbeAt)) ? p : null;
}

/** 与常规提交一致的 Account -> Job 锁序。领取事务内不访问供应商。 */
export async function claimDirectRecovery(owner: string, db: PrismaClient,
  options: { mode?: "reference_video" | "original_images"; jobId?: string; now?: Date } = {}): Promise<VideoJob | null> {
  const now = options.now ?? new Date();
  if (!owner.trim()) throw new Error("direct_recovery_owner_required");
  const eligible = (job: VideoJob) =>
    (job.status === "attention" ? !job.lease_owner && (!job.lease_until || job.lease_until <= now)
      : job.status === "generating" && !!job.lease_until && job.lease_until <= now) &&
    (!job.not_before || job.not_before <= now);
  // 分页跳过不可自动恢复的记录，不能让第一批坏记录永久挡住后续任务。
  let cursor: string | undefined;
  for (;;) {
    const rows = await db.videoJob.findMany({ where: {
      ...(options.jobId ? { id: options.jobId } : {}), ...(options.mode ? { source_mode: options.mode } : {}),
      phase: { in: ["render", "reconcile"] }, AND: [executionJobScope(),
        { OR: [{ status: "attention", lease_owner: null }, { status: "generating", lease_until: { lte: now } }] },
        { OR: [{ not_before: null }, { not_before: { lte: now } }] },
      ] }, orderBy: { id: "asc" }, take: 50, ...(cursor ? { cursor: { id: cursor }, skip: 1 } : {}) });
    for (const candidate of rows) {
      if (!eligible(candidate) || !recoverableDirectTask(candidate)) continue;
      const data = videoData(candidate.data), b = data.directBinding!;
      const progress = directRecoveryProgress(candidate.data);
      // 不收养格式损坏的恢复计数，避免绕过次数上限。
      if ((data.directRecovery && !progress) || (progress && progress.probes >= DIRECT_RECOVERY_LIMIT)) continue;
      const claimed = await db.$transaction(async tx => {
        await tx.$queryRaw`SELECT id FROM "VideoPermitAccount" WHERE id = ${b.accountId} FOR UPDATE`;
        await tx.$queryRaw`SELECT id FROM "VideoJob" WHERE id = ${candidate.id} FOR UPDATE`;
        const current = await tx.videoJob.findUnique({ where: { id: candidate.id } });
        if (!current || current.revision !== candidate.revision || !eligible(current) || !recoverableDirectTask(current) ||
          directDigest(videoData(current.data).directBinding) !== directDigest(b)) return null;
        const account = await tx.videoPermitAccount.findUnique({ where: { id: b.accountId } });
        const permit = await tx.videoPermit.findUnique({ where: { attempt_id: b.attemptId } });
        if (!account || account.provider !== "runninghub" || account.credential_ref !== b.credentialRef || !permit ||
          !["active", "unknown"].includes(permit.status) || permit.job_id !== current.id || permit.account_id !== b.accountId ||
          permit.backend_id !== b.backendId || permit.segment_index !== 0) return null;
        const probes = (progress?.probes ?? 0) + 1;
        const next = new Date(now.getTime() + Math.min(300_000, 30_000 * 2 ** (probes - 1)));
        const updated = videoData(current.data);
        updated.directRecovery = { version: 1, probes, lastProbeAt: now.toISOString(), nextProbeAt: next.toISOString() };
        const changed = await tx.videoJob.updateMany({ where: { id: current.id, revision: current.revision,
          status: current.status, lease_owner: current.lease_owner, lease_until: current.lease_until }, data: {
          status: "generating", phase: "reconcile", stage: "正在核查原生成任务", error: null,
          data: updated as unknown as Prisma.InputJsonValue, not_before: next, lease_owner: owner,
          lease_until: new Date(now.getTime() + LEASE_MS), revision: { increment: 1 },
        } });
        if (changed.count !== 1) return null;
        await tx.videoAccountAudit.create({ data: { account_id: b.accountId, actor: "system", action: "recovery:claimed",
          detail: JSON.stringify({ jobId: current.id, attemptId: b.attemptId, taskId: b.taskId, probe: probes }) } });
        return tx.videoJob.findUniqueOrThrow({ where: { id: current.id } });
      });
      if (claimed) return claimed;
    }
    if (rows.length < 50 || options.jobId) return null;
    cursor = rows.at(-1)!.id;
  }
}
