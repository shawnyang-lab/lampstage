/**
 * S2 排队调度：名额不足时把任务推迟到稍后再取，而不是让它一直占着工作进程。
 *
 * 关键点：被推迟的任务不算"处理中断"，不进入 attention 状态；它的租约被释放，
 * 到点后重新排队。工作进程只领取到点的任务。
 */
import type { PrismaClient, VideoJob } from "@prisma/client";
import { prisma } from "@/lib/db";

export const QUEUE_DELAY_MS = 30_000;
export const QUEUE_MAX_DELAY_MS = 10 * 60_000;

export type QueueDb = Pick<PrismaClient, "videoJob">;

/** 推迟一个任务；不改变业务错误信息，状态回到 queued，到点再被领取。 */
export async function deferJob(jobId: string, owner: string, delayMs: number = QUEUE_DELAY_MS, db: QueueDb = prisma): Promise<VideoJob | null> {
  const delay = Number.isSafeInteger(delayMs) && delayMs > 0 ? Math.min(delayMs, QUEUE_MAX_DELAY_MS) : QUEUE_DELAY_MS;
  const notBefore = new Date(Date.now() + delay);
  const result = await db.videoJob.updateMany({
    where: { id: jobId, lease_owner: owner, status: { in: ["queued", "preparing", "generating"] } },
    data: { status: "queued", lease_owner: null, lease_until: null, not_before: notBefore, revision: { increment: 1 } },
  });
  if (result.count !== 1) return null;
  return db.videoJob.findUnique({ where: { id: jobId } });
}

/** 到点的排队任务数（供后台页面展示排队情况）。 */
export async function countReadyQueue(db: QueueDb, now: Date = new Date()): Promise<{ ready: number; waiting: number }> {
  const [ready, waiting] = await Promise.all([
    db.videoJob.count({ where: { status: "queued", OR: [{ not_before: null }, { not_before: { lte: now } }] } }),
    db.videoJob.count({ where: { status: "queued", not_before: { gt: now } } }),
  ]);
  return { ready, waiting };
}
