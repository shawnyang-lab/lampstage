/**
 * /api/admin/video-accounts —— 后台"视频账号池"的读写接口（仅管理员）。
 *
 * 这是后台页面的唯一数据来源：页面只负责表单与展示，不含选号逻辑。
 * 约定：
 * - 只登记密钥的**环境变量名**，永远不接受也不返回密钥值。
 * - 供应商名不出现��接口返回的标签里，只给中性名称。
 * - 人工核清 unknown 名额必须带核对依据，写进审计日志。
 */
import { NextResponse } from "next/server";
import { isAdmin } from "@/lib/auth";
import { prisma } from "@/lib/db";
import {
  CAPABILITY_LABELS, HEALTH_LABELS, PROVIDER_LABELS, SKIP_LABELS,
} from "@/lib/video/account-pool-constants";
import {
  AccountPoolError, poolSnapshot, resolvePoolPermit, restoreAccountHealth,
  setAccountEnabled, upsertPoolAccount, validCredentialRef,
} from "@/lib/video/account-pool-store";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

function view(row: Awaited<ReturnType<typeof poolSnapshot>>["accounts"][number]) {
  return {
    id: row.id,
    provider: row.provider,
    provider_label: PROVIDER_LABELS[row.provider] ?? "上游视频账号",
    label: row.label,
    credential_ref: row.credentialRef,
    credential_configured: Boolean(row.credentialRef),
    enabled: row.enabled,
    health: row.health,
    health_label: HEALTH_LABELS[row.health] ?? row.health,
    cooldown_until: row.cooldownUntil ? row.cooldownUntil.toISOString() : null,
    max_concurrency: row.maxConcurrency,
    active_permits: row.activePermits,
    unknown_permits: row.unknownPermits,
    free: row.free,
    usable: row.usable,
    skip_reason: row.skipReason,
    skip_reason_label: row.skipReason ? SKIP_LABELS[row.skipReason] ?? row.skipReason : null,
    weight: row.weight,
    capabilities: row.capabilities,
    capability_labels: row.capabilities.map(c => CAPABILITY_LABELS[c] ?? c),
    last_error_code: null,
    last_error_at: null,
  };
}

/** GET /api/admin/video-accounts —— 账号列表 + 池总览 */
export async function GET() {
  if (!(await isAdmin())) {
    return NextResponse.json({ error: "forbidden" }, { status: 403 });
  }
  const snapshot = await poolSnapshot(prisma);
  const accounts = snapshot.accounts.map(view);
  // 补上最近一次错误码与时间（只读安全码，不含响应正文）。
  const withErrors = await Promise.all(accounts.map(async account => {
    const row = await prisma.videoPermitAccount.findUnique({
      where: { id: account.id },
      select: { last_error_code: true, last_error_at: true },
    });
    return {
      ...account,
      last_error_code: row?.last_error_code ?? null,
      last_error_at: row?.last_error_at ? row.last_error_at.toISOString() : null,
    };
  }));
  return NextResponse.json({
    accounts: withErrors,
    summary: { usable_count: snapshot.usableCount, total_free: snapshot.totalFree },
  });
}

/** POST /api/admin/video-accounts —— 登记或更新一个账号 */
export async function POST(req: Request) {
  if (!(await isAdmin())) {
    return NextResponse.json({ error: "forbidden" }, { status: 403 });
  }
  let body: Record<string, unknown>;
  try { body = await req.json() as Record<string, unknown>; }
  catch { return NextResponse.json({ error: "invalid_json" }, { status: 400 }); }

  const id = typeof body.id === "string" ? body.id.trim() : "";
  if (!id) return NextResponse.json({ error: "bad_request" }, { status: 400 });

  // 密钥只登记环境变量名，绝不接受密钥值本身。
  const credentialRef = typeof body.credential_ref === "string" ? body.credential_ref.trim() : "";
  if (credentialRef && !validCredentialRef(credentialRef)) {
    return NextResponse.json({ error: "invalid_credential_ref" }, { status: 400 });
  }

  try {
    const row = await upsertPoolAccount({
      id,
      label: typeof body.label === "string" ? body.label.trim() : null,
      credentialRef: credentialRef || null,
      maxConcurrency: typeof body.max_concurrency === "number" ? Math.trunc(body.max_concurrency) : 5,
      weight: typeof body.weight === "number" ? Math.trunc(body.weight) : 100,
      enabled: body.enabled === true,
      capabilities: Array.isArray(body.capabilities)
        ? body.capabilities.filter((c): c is string => typeof c === "string") : [],
    }, prisma);
    return NextResponse.json({ ok: true, id: row.id });
  } catch (error) {
    if (error instanceof AccountPoolError) return NextResponse.json({ error: error.code }, { status: 400 });
    throw error;
  }
}

/** PATCH /api/admin/video-accounts —— 启停 / 恢复健康 / 核清名额 */
export async function PATCH(req: Request) {
  if (!(await isAdmin())) {
    return NextResponse.json({ error: "forbidden" }, { status: 403 });
  }
  let body: Record<string, unknown>;
  try { body = await req.json() as Record<string, unknown>; }
  catch { return NextResponse.json({ error: "invalid_json" }, { status: 400 }); }

  const action = typeof body.action === "string" ? body.action : "";
  const accountId = typeof body.account_id === "string" ? body.account_id : "";
  const note = typeof body.note === "string" ? body.note.slice(0, 500) : "";

  try {
    if (action === "enable" || action === "disable") {
      if (!accountId) return NextResponse.json({ error: "bad_request" }, { status: 400 });
      await setAccountEnabled(accountId, action === "enable", prisma, { actor: "admin", note });
      return NextResponse.json({ ok: true });
    }
    if (action === "restore") {
      if (!accountId) return NextResponse.json({ error: "bad_request" }, { status: 400 });
      await restoreAccountHealth(accountId, prisma, { actor: "admin", note });
      return NextResponse.json({ ok: true });
    }
    if (action === "resolve_permit") {
      const attemptId = typeof body.attempt_id === "string" ? body.attempt_id : "";
      const outcome = body.outcome === "charged" ? "charged" : "released";
      if (!attemptId) return NextResponse.json({ error: "bad_request" }, { status: 400 });
      // 人工核清必须写核对依据，否则不许放行名额。
      if (!note.trim()) return NextResponse.json({ error: "note_required" }, { status: 400 });
      await resolvePoolPermit(attemptId, outcome, prisma, { actor: "admin", note });
      return NextResponse.json({ ok: true });
    }
    return NextResponse.json({ error: "unknown_action" }, { status: 400 });
  } catch (error) {
    if (error instanceof AccountPoolError) return NextResponse.json({ error: error.code }, { status: 400 });
    throw error;
  }
}
