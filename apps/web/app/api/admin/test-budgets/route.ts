import { NextResponse } from "next/server";
import { getCurrentUser, isAdminUser } from "@/lib/auth";
import { createTestBudgetAuthorization, releaseTestBudgetAuthorization } from "@/lib/test-budget-authorizations";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function POST(request: Request) {
  const user = await getCurrentUser();
  if (!isAdminUser(user)) return NextResponse.json({ error: "forbidden" }, { status: 403 });
  let body: Record<string, unknown>;
  try { body = await request.json(); } catch { return NextResponse.json({ error: "invalid_json" }, { status: 400 }); }
  const keys = Object.keys(body).sort();
  if (keys.join(",") !== "max_credits,max_video_attempts,project,request_id,revision_id") {
    return NextResponse.json({ error: "invalid_request" }, { status: 400 });
  }
  try {
    const result = await createTestBudgetAuthorization({ userId: user!.id, project: body.project as string,
      revisionId: body.revision_id as string, requestId: body.request_id as string,
      maxCredits: body.max_credits as number, maxVideoAttempts: body.max_video_attempts as number });
    return NextResponse.json(result, { status: result.created ? 201 : 200 });
  } catch (error) {
    const code = error instanceof Error ? error.message : "test_budget_unavailable";
    const status = code === "insufficient_account_balance" ? 409 : code === "user_not_found" ? 404 : code === "invalid_test_budget" ? 400 : 503;
    return NextResponse.json({ error: code }, { status });
  }
}

export async function DELETE(request: Request, { params }: { params: { authorizationId: string } }) {
  const user = await getCurrentUser();
  if (!isAdminUser(user)) return NextResponse.json({ error: "forbidden" }, { status: 403 });
  try {
    const result = await releaseTestBudgetAuthorization(user!.id, params.authorizationId);
    return NextResponse.json({ released: true, authorization_id: result.id, status: result.status });
  } catch (error) {
    const code = error instanceof Error ? error.message : "test_budget_unavailable";
    return NextResponse.json({ error: code }, { status: code === "not_found" ? 404 : 503 });
  }
}
