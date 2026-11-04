import { PrismaClient } from "@prisma/client";
import { claimDirectRecovery } from "../../../lib/video/direct/recovery";

const url = process.env.DATABASE_URL;
const [jobId, owner, nowValue, mode] = process.argv.slice(2);
if (!url || !jobId || !owner || !nowValue) throw new Error("retry_worker_child_arguments");
async function main() {
  const db = new PrismaClient({ datasourceUrl: url, log: [] });
  try {
    const job = await claimDirectRecovery(owner, db, { jobId, mode: mode === "original_images" ? "original_images" : "reference_video", now: new Date(nowValue) });
    const observed = await db.videoJob.findUnique({ where: { id: jobId }, select: { status: true, phase: true, source_mode: true, lease_owner: true, lease_until: true, not_before: true, revision: true } });
    console.log(JSON.stringify({ claimed: Boolean(job), jobId: job?.id ?? null, revision: job?.revision ?? null, observed }));
  } finally {
    await db.$disconnect();
  }
}
void main().catch(error => { console.error(error); process.exitCode = 1; });
