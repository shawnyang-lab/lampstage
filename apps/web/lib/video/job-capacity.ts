import type { Prisma } from "@prisma/client";
import { VIDEO_ACTIVE_LIMIT, VIDEO_DRAFT_LIMIT, VIDEO_ACTIVE_STATUSES, VIDEO_TERMINAL_STATUSES } from "./capacity-policy";
import { VIDEO_DRAFT_TTL_SECONDS, videoJobCapacity, type ClosePermit, type VideoJobUsage } from "./job-lifecycle";

type CapacityDb = Pick<Prisma.TransactionClient, "videoJob" | "videoPermit">;

/** 受理方持有User锁；只读方使用RepeatableRead。历史终态无需加载JSON。 */
export async function readVideoCapacity(tx: CapacityDb, userId: string, now = new Date()) {
  // 同一行快照推导总数和分类，避免groupBy与详情读取之间状态变化造成负数。
  const jobs = await tx.videoJob.findMany({ where: { user_id: userId, status: { notIn: [...VIDEO_TERMINAL_STATUSES] } },
    select: { id: true, status: true, phase: true, revision: true, lease_owner: true, lease_until: true, error: true, data: true } });
  let drafts = 0, active = 0;
  const activity = { processing: 0, review: { count: 0, occupying: 0 }, attention: { count: 0, occupying: 0 } };
  const stopped = jobs.filter(row => row.status === "review" || row.status === "attention");
  const permits = stopped.length ? await tx.videoPermit.findMany({ where: { job_id: { in: stopped.map(row => row.id) } },
    select: { job_id: true, attempt_id: true, status: true } }) : [];
  const byJob = new Map<string, ClosePermit[]>();
  for (const permit of permits) { const own = byJob.get(permit.job_id) ?? []; own.push(permit); byJob.set(permit.job_id, own); }
  const inactiveJobIds: string[] = [];
  for (const row of jobs) {
    const capacity = videoJobCapacity(row, byJob.get(row.id) ?? []);
    if (capacity.quota_bucket === "draft") drafts++;
    if (capacity.quota_bucket === "active") active++;
    if (capacity.activity_bucket === "processing") activity.processing++;
    if (capacity.activity_bucket === "review" || capacity.activity_bucket === "attention") {
      activity[capacity.activity_bucket].count++;
      if (capacity.counts_toward_limit) activity[capacity.activity_bucket].occupying++;
      else inactiveJobIds.push(row.id);
    }
  }
  const usage: VideoJobUsage = { observed_at: now.toISOString(),
    active: { count: active, limit: VIDEO_ACTIVE_LIMIT, remaining: Math.max(0, VIDEO_ACTIVE_LIMIT - active),
      counted_statuses: [...VIDEO_ACTIVE_STATUSES], conditional_statuses: ["review", "attention"], includes_unknown_statuses: true },
    drafts: { count: drafts, limit: VIDEO_DRAFT_LIMIT, remaining: Math.max(0, VIDEO_DRAFT_LIMIT - drafts), ttl_seconds: VIDEO_DRAFT_TTL_SECONDS },
    terminal_statuses: [...VIDEO_TERMINAL_STATUSES], activity };
  return { usage, inactiveJobIds };
}
