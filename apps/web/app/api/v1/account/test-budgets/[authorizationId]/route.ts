import { apiJson, requireApiUser } from "@/lib/public-api";
import { readTestBudgetAuthorization } from "@/lib/test-budget-authorizations";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function GET(request: Request, { params }: { params: { authorizationId: string } }) {
  const auth = await requireApiUser(request);
  if (auth.response) return auth.response;
  try { return apiJson({ budget: await readTestBudgetAuthorization(auth.auth.user.id, params.authorizationId) }); }
  catch (error) {
    if (error instanceof Error && error.message === "not_found") return apiJson({ error: "not_found" }, { status: 404 });
    return apiJson({ error: "unavailable" }, { status: 503 });
  }
}
