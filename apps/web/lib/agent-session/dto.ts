import type { ActorContext, AgentRun, RunSnapshot, RunStatus, SessionApprovalResult } from "../agent/contracts";
import { budgetUnits, reservationHeld, reservationUnresolved, sessionApprovalValidity } from "../agent/policy";
import { imageInputFromAction } from "../jobs/image-business-preparer";
import type { ImageAssetReference } from "../image-reference-contract";
import type { ImageModelId } from "../image-models";
import { activeImageAspects } from "../image-portrait";

const reasons: Record<RunStatus, string | null> = { queued: "queued", running: "running", waiting_approval: "approval_required",
  waiting_job: "job_pending", waiting_review: "human_review", attention: "human_attention", cancel_requested: "cancellation_pending",
  completed: null, failed: "run_failed", cancelled: null };
function publicReferences(refs: readonly ImageAssetReference[]): ImageAssetReference[] {
  return refs.map(ref => ({ asset_id: ref.asset_id, role: ref.role, label: ref.label,
    ...(ref.character_version_id === undefined ? {} : { character_version_id: ref.character_version_id, image_index: ref.image_index }) }));
}
export function runReceipt(run: AgentRun) { return { runId: run.id, status: run.status }; }
/** 明确枚举字段；任何私有 plan/input/sessionRequest/outcome 都不能直接展开到返回值。 */
export function projectSessionRun(snapshot: RunSnapshot, actor: ActorContext, now: number) {
  const { run, approvals, reservations } = snapshot;
  let image: { modelId: ImageModelId; aspectRatio: "1_1" | "9_16"; platformStyle: "brand_site" | "domestic_ecommerce"; references: ImageAssetReference[]; outputCount: number } | null = null;
  if (run.plan.actions.length === 1 && run.plan.actions[0].toolName === "image.generate") {
    try {
      const input = imageInputFromAction(run.plan.actions[0].input);
      image = { modelId: input.imageModel, aspectRatio: input.aspectRatio, platformStyle: input.platformStyle, references: publicReferences(input.references), outputCount: input.prompts.length };
    } catch { /* 旧计划不能猜测为已支持图片能力，保留安全基础状态。 */ }
  }
  const approval = approvals.filter(a => a.planDigest === run.planDigest).at(-1) ?? approvals.at(-1);
  const validity = approval ? sessionApprovalValidity(approval, run, actor, now) : "none" as const;
  const closed = ["completed", "failed", "cancel_requested", "cancelled"].includes(run.status);
  return {
    id: run.id, status: run.status, revision: run.revision, planDigest: run.planDigest,
    plan: { revision: run.plan.revision, actionCount: run.plan.actions.length, outputCount: image?.outputCount ?? 0,
      toolCategories: run.plan.actions.map(a => a.toolName === "image.generate" ? "image" : "unsupported"), image },
    capabilities: { imageAspectRatios: activeImageAspects(), visualReview: "not_performed" },
    budget: { basis: "authorization_upper_bound" as const, units: budgetUnits.map(unit => {
      const rows = reservations.filter(r => r.unit === unit);
      return { unit, authorizedUpperBound: run.limits.budget[unit] ?? 0, held: rows.reduce((sum, r) => sum + reservationHeld(r), 0),
        confirmedSettled: rows.reduce((sum, r) => sum + (r.settledAmount ?? 0), 0), confirmedReleased: rows.reduce((sum, r) => sum + r.releasedAmount, 0),
        unresolved: rows.reduce((sum, r) => sum + reservationUnresolved(r), 0) };
    }) },
    approval: { validity, expiresAt: approval?.expiresAt ?? null },
    actions: { approve: !closed && !!image && validity !== "active" && run.plan.actions.every(a => actor.permissions.includes(a.toolName)), cancel: !closed },
    waitingReason: reasons[run.status],
  };
}
export function approvalReceipt(result: SessionApprovalResult) {
  return { created: result.created, scope: "full_plan" as const, planDigest: result.approval.planDigest,
    expiresAt: result.approval.expiresAt, validity: result.validity };
}
export type SessionRunDTO = ReturnType<typeof projectSessionRun>;
