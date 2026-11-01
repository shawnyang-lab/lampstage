import type { Prisma } from "@prisma/client";
import { videoData } from "../types";
import { DIRECT_SINGLE_CALL_ROUTE, ORIGINAL_SINGLE_CALL_ROUTE } from "./route";
import { directRecoveryTaskId } from "./contracts";
import { directAttemptIndex } from "./attempts";

export interface PermitIdentity { attemptId: string; accountId: string; jobId: string; segmentIndex: number; backendId?: string | null }
export interface DirectJobLease { id: string; status: string; phase: string; owner: string | null; until: number | null; data?: unknown }
/** 已受理的持久等待态不是孤儿；未知或失效租约的提交中状态仍须隔离。 */
export function liveDirectPermit(job: DirectJobLease | undefined, permit: PermitIdentity, now: number): boolean {
  if (!job) return false;
  const data = videoData(job.data), b = data.directBinding;
  if (![DIRECT_SINGLE_CALL_ROUTE, ORIGINAL_SINGLE_CALL_ROUTE].includes(data.backendId ?? "") || !b || b.version !== 1 || b.accountId !== permit.accountId ||
    b.attemptId !== permit.attemptId || permit.jobId !== job.id || permit.segmentIndex !== 0 || directAttemptIndex(data, job.id) === null || b.attemptId !== `${job.id}:0:${directAttemptIndex(data, job.id)}` ||
    b.backendId !== permit.backendId || b.inputDigest !== data.singleCall?.input_digest || data.cancellation ||
    (data.backendId === ORIGINAL_SINGLE_CALL_ROUTE && b.state === "accepted" && !directRecoveryTaskId(data, job.id))) return false;
  if (job.status === "queued" && job.phase === "reconcile" && b.state === "accepted" && b.taskId && b.intentAt &&
    data.singleCall?.provider_task_id === b.taskId) return true;
  return job.status === "generating" && ["render", "reconcile"].includes(job.phase) && Boolean(job.owner) && Boolean(job.until && job.until > now) &&
    ["bound", "submitting", "accepted"].includes(b.state);
}

/** 调用方已持有账号锁；扫描同账号所有名额，崩溃窗口也必须阻止继续花费。 */
export async function quarantineStalePoolPermits(tx: Prisma.TransactionClient, accountId: string) {
  const permits = await tx.videoPermit.findMany({ where: { account_id: accountId, status: { in: ["active", "unknown"] } } });
  const jobs = await tx.videoJob.findMany({ where: { id: { in: [...new Set(permits.map(p => p.job_id))] } } });
  let unresolved = false;
  for (const p of permits) {
    if (p.status === "unknown") { unresolved = true; continue; }
    const j = jobs.find(job => job.id === p.job_id);
    const data = videoData(j?.data), s = data.segments.find(segment => segment.index === p.segment_index);
    const direct = [DIRECT_SINGLE_CALL_ROUTE, ORIGINAL_SINGLE_CALL_ROUTE].includes(data.backendId ?? "");
    const live = direct ? liveDirectPermit(j ? { id: j.id, status: j.status, phase: j.phase, owner: j.lease_owner, until: j.lease_until?.getTime() ?? null, data: j.data } : undefined,
      { attemptId: p.attempt_id, accountId: p.account_id, jobId: p.job_id, segmentIndex: p.segment_index, backendId: p.backend_id }, Date.now())
      : Boolean(j && j.status === "generating" && j.phase === "render" && j.lease_owner && j.lease_until && j.lease_until.getTime() > Date.now() && s && p.attempt_id === `${j.id}:${s.index}:${s.attempt ?? 0}`);
    if (!live) {
      await tx.videoPermit.update({ where: { attempt_id: p.attempt_id }, data: { status: "unknown", unknown_at: new Date() } });
      unresolved = true;
    }
  }
  if (unresolved) {
    const updated = await tx.videoPermitAccount.updateMany({ where: { id: accountId, health: { not: "quarantined" } }, data: { health: "quarantined", last_error_code: "unresolved_permit", last_error_at: new Date() } });
    if (updated.count) await tx.videoAccountAudit.create({ data: { account_id: accountId, action: "health:quarantined", detail: "存在中断或未核清名额", actor: "system" } });
  }
}
