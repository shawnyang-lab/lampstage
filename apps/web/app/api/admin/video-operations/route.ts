/** 管理员只读诊断。查询覆盖历史尝试，队列统计独立于搜索分页。 */
import { NextResponse } from "next/server";
import { isAdmin } from "@/lib/auth";
import { prisma } from "@/lib/db";
import { activeOperationStatuses, adminTaskIdentity, adminAttempts, adminDiagnosis, adminOutputEvidence, adminRetryAlert } from "@/lib/video/admin-operations";
import { operationsQuery } from "@/lib/video/admin-operations-query";
import { buildReconciliationQueue } from "@/lib/video/reconciliation-queue";
export const runtime = "nodejs";
export const dynamic = "force-dynamic";
const headers = { "Cache-Control": "no-store" };

export async function GET(request: Request) {
  if (!(await isAdmin())) return NextResponse.json({ error: "forbidden" }, { status: 403, headers });
  let query;
  try { query = operationsQuery(new URL(request.url).searchParams); }
  catch { return NextResponse.json({ error: "invalid_query" }, { status: 400, headers }); }
  const now = Date.now();
  const [ids, counts, oldest, workers, accounts, permits, alertAudits, unresolved] = await Promise.all([
    prisma.$queryRaw<{ id: string }[]>(query.sql),
    prisma.videoJob.groupBy({ by: ["status"], where: { status: { in: activeOperationStatuses } }, _count: { _all: true } }),
    prisma.videoJob.findFirst({ where: { status: { in: activeOperationStatuses } }, orderBy: { created_at: "asc" }, select: { created_at: true } }),
    prisma.videoWorker.findMany({ orderBy: { heartbeat_at: "desc" }, take: 20 }),
    prisma.videoPermitAccount.findMany({ where: { deleted_at: null }, orderBy: { id: "asc" }, select: { id: true, label: true, provider: true, enabled: true, health: true,
      cooldown_until: true, max_concurrency: true, capabilities: true, last_error_code: true, last_error_at: true, credential_ref: true } }),
    prisma.videoPermit.groupBy({ by: ["account_id", "status"], _count: { _all: true } }),
    prisma.videoAccountAudit.findMany({ where: { action: "alert:retry_exhausted" }, orderBy: { created_at: "desc" }, take: 20,
      select: { id: true, action: true, detail: true } }).catch(() => { console.warn("管理员重试告警读取失败"); return []; }),
    prisma.$queryRaw<Array<{ attempt_id: string; job_id: string; segment_index: number; status: string; unknown_at: Date | null; created_at: Date;
      backend_id: string | null; account_id: string; provider: string; account_health: string; account_enabled: boolean; account_last_error: string | null;
      job_status: string; job_phase: string; job_stage: string | null; job_updated_at: Date }>>`
      SELECT p.attempt_id, p.job_id, p.segment_index, p.status, p.unknown_at, p.created_at, p.backend_id, p.account_id,
        a.provider, a.health AS account_health, a.enabled AS account_enabled, a.last_error_code AS account_last_error,
        j.status AS job_status, j.phase AS job_phase, j.stage AS job_stage, j.updated_at AS job_updated_at
      FROM "VideoPermit" p
      JOIN "VideoPermitAccount" a ON a.id = p.account_id
      JOIN "VideoJob" j ON j.id = p.job_id
      WHERE p.status = 'unknown'
      ORDER BY p.unknown_at ASC NULLS LAST, p.created_at ASC
      LIMIT 100`,
  ]);
  const jobs = await prisma.videoJob.findMany({ where: { id: { in: ids.slice(0, 50).map(x => x.id) } }, orderBy: [{ created_at: "desc" }, { id: "desc" }],
    select: { id: true, status: true, phase: true, stage: true, created_at: true, updated_at: true, data: true } });
  const workerRows = workers.map(w => ({ id: w.id, heartbeat_at: w.heartbeat_at.toISOString(), heartbeat_age_seconds: Math.max(0, Math.floor((now-w.heartbeat_at.getTime())/1000)),
    fresh: w.heartbeat_at.getTime() > now-60000, image_ready: w.image_ready, video_ready: w.video_ready, sixref_ready: w.sixref_ready,
    detail: null, readiness_reasons: w.detail?.match(/; readiness=([a-z0-9_,]+)/)?.[1].split(",") ?? [] }));
  const jobViews = jobs.map(job => ({ id: job.id, status: job.status, phase: job.phase, created_at: job.created_at.toISOString(), updated_at: job.updated_at.toISOString(),
    ...adminTaskIdentity(job.data), attempts: adminAttempts(job.data), diagnosis: adminDiagnosis(job.data, job.status), output_evidence: adminOutputEvidence(job.data) }));
  const accountRows = accounts.map(a => ({ id: a.id, label: a.label, provider: a.provider, enabled: a.enabled, health: a.health,
    cooldown_until: a.cooldown_until?.toISOString() ?? null, max_concurrency: a.max_concurrency,
    active_permits: permits.find(p => p.account_id === a.id && p.status === "active")?._count._all ?? 0,
    unknown_permits: permits.find(p => p.account_id === a.id && p.status === "unknown")?._count._all ?? 0,
    capabilities: a.capabilities, credential_configured: Boolean(a.credential_ref), last_error_code: null, last_error_at: null }));
  const reconciliation = buildReconciliationQueue(unresolved.map(row => ({
    ...row, status: "unknown" as const,
  })));
  return NextResponse.json({ observed_at: new Date(now).toISOString(), queue: {
    active_count: counts.reduce((sum, row) => sum+row._count._all, 0), queued_count: counts.find(row => row.status === "queued")?._count._all ?? 0,
    oldest_age_seconds: oldest ? Math.max(0, Math.floor((now-oldest.created_at.getTime())/1000)) : 0,
    execution_active_count: counts.filter(row => row.status !== "attention").reduce((sum, row) => sum+row._count._all, 0),
    reconciliation_count: reconciliation.length,
  },
    reconciliation,
    pagination: { page: query.page, has_more: ids.length > 50, scope: query.scope }, jobs: jobViews, workers: workerRows, accounts: accountRows,
    urgent_alerts: alertAudits.map(adminRetryAlert).filter((alert): alert is NonNullable<typeof alert> => alert !== null),
    worker_summary: { fresh_count: workerRows.filter(w => w.fresh).length, ready_count: workerRows.filter(w => w.fresh && w.video_ready).length,
      readiness_observability_gap: workerRows.some(w => w.fresh && !w.video_ready) } }, { headers });
}
