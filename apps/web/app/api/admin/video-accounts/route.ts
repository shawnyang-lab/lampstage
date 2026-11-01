/**
 * /api/admin/video-accounts —— 后台"视频账号池"的读写接口（仅管理员）。
 *
 * 这是后台页面的唯一数据来源：页面只负责表单与展示，不含选号逻辑。
 * 约定：
 * - 原生密码字段只写密钥，加密保存，响应永不返回密钥或密文。
 * - 供应商名不出现��接口返回的标签里，只给中性名称。
 * - 人工核清 unknown 名额必须带核对依据，写进审计日志。
 */
import { NextResponse } from "next/server";
import { getCurrentUser, isAdminUser, isAdmin } from "@/lib/auth";
import { prisma } from "@/lib/db";
import {
  CAPABILITY_LABELS, HEALTH_LABELS, PROVIDER_LABELS, SKIP_LABELS,
} from "@/lib/video/account-pool-constants";
import {
  AccountPoolError, poolSnapshot, resolvePoolPermit, restoreAccountHealth,
  setAccountEnabled, upsertPoolAccount, validCredentialRef, deletePoolAccount,
} from "@/lib/video/account-pool-store";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

function view(row: Awaited<ReturnType<typeof poolSnapshot>>["accounts"][number]) {
  return {
    id: row.id,
    account_type: row.accountType ?? "video",
    account_type_label: row.accountType === "image" ? "图片生成账号" : "视频生成账号",
    provider: row.provider,
    provider_label: PROVIDER_LABELS[row.provider] ?? row.provider,
    label: row.label,
    credential_ref: row.credentialRef,
    credential_configured: row.credentialConfigured === true,
    api_base_url: row.apiBaseUrl,
    model: row.model,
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

  if (!body || typeof body !== "object" || Array.isArray(body)) return NextResponse.json({ error: "bad_request" }, { status: 400 });
  if (body.mode !== undefined && body.mode !== "create" && body.mode !== "update") return NextResponse.json({ error: "bad_request" }, { status: 400 });
  const id = typeof body.id === "string" ? body.id.trim() : "";
  if (!id) return NextResponse.json({ error: "bad_request" }, { status: 400 });

  const accountType = typeof body.account_type === "string" ? body.account_type : "video";
  const provider = typeof body.provider === "string" ? body.provider : "runninghub";

  if (body.api_key !== undefined && typeof body.api_key !== "string") {
    return NextResponse.json({ error: "invalid_api_key" }, { status: 400 });
  }
  // 旧环境引用继续兼容；原生 Key 在持久层加密后保存。
  const credentialRef = typeof body.credential_ref === "string" ? body.credential_ref.trim() : "";
  if (credentialRef && !validCredentialRef(credentialRef, provider)) {
    return NextResponse.json({ error: "invalid_credential_ref" }, { status: 400 });
  }

  try {
    const row = await upsertPoolAccount({
      id,
      mode: body.mode as "create" | "update" | undefined,
      accountType,
      provider,
      label: typeof body.label === "string" ? body.label.trim() : null,
      credentialRef: credentialRef || null,
      apiKey: typeof body.api_key === "string" ? body.api_key : undefined,
      apiBaseUrl: typeof body.api_base_url === "string" ? body.api_base_url.trim() : null,
      model: typeof body.model === "string" ? body.model.trim() : null,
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

/** DELETE /api/admin/video-accounts —— 删除空闲账号，历史记录保留。 */
export async function DELETE(req: Request) {
  const actor = await getCurrentUser();
  if (!actor || !isAdminUser(actor)) return NextResponse.json({ error: "forbidden" }, { status: 403 });
  let body: unknown;
  try { body = await req.json(); } catch { return NextResponse.json({ error: "invalid_json" }, { status: 400 }); }
  const id = body && typeof body === "object" && "account_id" in body ? body.account_id : null;
  if (typeof id !== "string" || !id.trim()) return NextResponse.json({ error: "bad_request" }, { status: 400 });
  try {
    await deletePoolAccount(id.trim(), prisma, { actor: actor.id });
    return NextResponse.json({ ok: true });
  } catch (error) {
    if (error instanceof AccountPoolError) return NextResponse.json({ error: error.code }, {
      status: error.code === "account_not_found" ? 404 : error.code === "account_in_use" ? 409 : 400,
    });
    throw error;
  }
}
