/**
 * GET /api/admin/video-accounts/permits?account_id=xxx
 *
 * 列出该账号上尚未人工核清的名额（unknown）。只返回核对需要的信息，
 * 不含任何密钥值，也不含上游响应正文。
 */
import { NextResponse } from "next/server";
import { isAdmin } from "@/lib/auth";
import { prisma } from "@/lib/db";
import { listUnresolvedPoolPermits } from "@/lib/video/account-pool-store";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function GET(req: Request) {
  if (!(await isAdmin())) {
    return NextResponse.json({ error: "forbidden" }, { status: 403 });
  }
  const accountId = new URL(req.url).searchParams.get("account_id") ?? "";
  if (!accountId) return NextResponse.json({ error: "bad_request" }, { status: 400 });
  const rows = await listUnresolvedPoolPermits(accountId, prisma);
  return NextResponse.json({
    permits: rows.map(row => ({
      attempt_id: row.attempt_id,
      job_id: row.job_id,
      segment_index: row.segment_index,
      created_at: row.created_at.toISOString(),
      unknown_at: row.unknown_at ? row.unknown_at.toISOString() : null,
    })),
  });
}
