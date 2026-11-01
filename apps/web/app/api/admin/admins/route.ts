/**
 * 总管专用管理员管理接口。
 *
 * GET    /api/admin/admins   列出管理员
 * POST   /api/admin/admins   按邮箱新增/恢复管理员
 * DELETE /api/admin/admins   按邮箱撤销管理员
 *
 * ADMIN_EMAILS 是启动配置里的引导白名单；数据库 role=ADMIN 是可在后台维护的正式角色。
 * 普通白名单账号可撤销；SUPER_ADMIN_EMAILS 中的总管和操作者本人受保护。
 */
import { NextResponse } from "next/server";
import { getCurrentUser, isSuperAdminUser } from "@/lib/auth";
import { prisma } from "@/lib/db";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const noStore = { "Cache-Control": "private, no-store" };

function configuredEmails(name: string): string[] {
  return (process.env[name] || "")
    .split(",")
    .map((value) => value.trim().toLowerCase())
    .filter(Boolean);
}

function normalizeEmail(value: unknown): string | null {
  if (typeof value !== "string") return null;
  const email = value.trim().toLowerCase();
  return /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email) ? email : null;
}

async function getSuperAdmin() {
  const user = await getCurrentUser();
  return user && isSuperAdminUser(user) ? user : null;
}

export async function GET() {
  const actor = await getSuperAdmin();
  if (!actor) return NextResponse.json({ error: "forbidden" }, { status: 403, headers: noStore });

  const configured = configuredEmails("ADMIN_EMAILS");
  const superAdmins = configuredEmails("SUPER_ADMIN_EMAILS");
  const where = configured.length || superAdmins.length
    ? { OR: [{ role: "ADMIN" as const }, { email: { in: [...configured, ...superAdmins] } }] }
    : { role: "ADMIN" as const };
  const users = await prisma.user.findMany({
    where: { AND: [where, { OR: [{ admin_revoked: false }, { email: { in: superAdmins } }] }] },
    orderBy: [{ role: "asc" }, { created_at: "asc" }],
    select: { id: true, email: true, role: true, created_at: true },
  });

  return NextResponse.json({
    admins: users
      .filter((user) => user.email)
      .map((user) => ({
        id: user.id,
        email: user.email,
        role: user.role,
        created_at: user.created_at,
        source: superAdmins.includes(user.email!.toLowerCase())
          ? "super_admin"
          : configured.includes(user.email!.toLowerCase())
            ? "config"
            : "database",
        can_remove:
          !superAdmins.includes(user.email!.toLowerCase()) &&
          user.email!.toLowerCase() !== actor.email?.toLowerCase(),
      })),
  }, { headers: noStore });
}

export async function POST(req: Request) {
  const actor = await getSuperAdmin();
  if (!actor) return NextResponse.json({ error: "forbidden" }, { status: 403, headers: noStore });

  let body: { email?: unknown };
  try {
    body = await req.json();
  } catch {
    return NextResponse.json({ error: "invalid_json" }, { status: 400, headers: noStore });
  }
  const email = normalizeEmail(body?.email);
  if (!email) return NextResponse.json({ error: "invalid_email" }, { status: 400, headers: noStore });

  const user = await prisma.user.upsert({
    where: { email },
    update: { role: "ADMIN", admin_revoked: false },
    create: { email, role: "ADMIN", credit_balance: 0 },
    select: { id: true, email: true, role: true, created_at: true },
  });
  return NextResponse.json({ ok: true, admin: user }, { headers: noStore });
}

export async function DELETE(req: Request) {
  const actor = await getSuperAdmin();
  if (!actor) return NextResponse.json({ error: "forbidden" }, { status: 403, headers: noStore });

  let body: { email?: unknown };
  try {
    body = await req.json();
  } catch {
    return NextResponse.json({ error: "invalid_json" }, { status: 400, headers: noStore });
  }
  const email = normalizeEmail(body?.email);
  if (!email) return NextResponse.json({ error: "invalid_email" }, { status: 400, headers: noStore });

  const configured = configuredEmails("ADMIN_EMAILS");
  const superAdmins = configuredEmails("SUPER_ADMIN_EMAILS");
  if (superAdmins.includes(email)) {
    return NextResponse.json({ error: "protected_admin" }, { status: 409, headers: noStore });
  }
  if (email === actor.email?.toLowerCase()) {
    return NextResponse.json({ error: "cannot_remove_self" }, { status: 409, headers: noStore });
  }

  const user = await prisma.user.findUnique({ where: { email }, select: { id: true, role: true, admin_revoked: true } });
  if (!user || user.admin_revoked || (user.role !== "ADMIN" && !configured.includes(email))) {
    return NextResponse.json({ error: "admin_not_found" }, { status: 404, headers: noStore });
  }
  await prisma.user.update({ where: { id: user.id }, data: { role: "USER", admin_revoked: true } });
  return NextResponse.json({ ok: true, email }, { headers: noStore });
}
