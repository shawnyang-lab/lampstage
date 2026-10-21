import { ClientError, type ApprovalReceipt, type Artifact, type Asset, type AssetUploadReceipt, type CreateRunInput, type Page, type ReferenceInput, type RunItem, type RunReceipt, type RunSnapshot, type ThreadItem, type ThreadReceipt } from "./types";

const fail = (): never => { throw new ClientError("invalid_response"); };
const object = (value: unknown): Record<string, unknown> => value && typeof value === "object" && !Array.isArray(value) ? value as Record<string, unknown> : fail();
const string = (value: unknown): string => typeof value === "string" ? value : fail();
const bool = (value: unknown): boolean => typeof value === "boolean" ? value : fail();
const integer = (value: unknown, minimum = 0): number => typeof value === "number" && Number.isSafeInteger(value) && value >= minimum ? value : fail();
const member = <T extends string>(value: unknown, options: readonly T[]): T => options.includes(value as T) ? value as T : fail();
const nullable = <T>(value: unknown, parse: (value: unknown) => T): T | null => value === null ? null : parse(value);
const id = (value: unknown): string => /^[A-Za-z0-9_-]{1,128}$/.test(string(value)) ? value as string : fail();
const digest = (value: unknown): string => /^[a-f0-9]{64}$/.test(string(value)) ? value as string : fail();
const iso = (value: unknown): string => {
  const text = string(value);
  try { if (new Date(text).toISOString() === text) return text; } catch { /* 非法日期 */ }
  return fail();
};
const statuses = ["queued", "running", "waiting_approval", "waiting_job", "waiting_review", "attention", "completed", "failed", "cancel_requested", "cancelled"] as const;
const roles = ["character", "product", "product_detail", "scene", "start_state", "end_state"] as const;
const mimes = ["image/png", "image/jpeg", "image/webp"] as const;
const validity = ["none", "active", "expired", "revoked", "plan_changed", "run_closed", "permission_missing", "scope_insufficient"] as const;
const budgetUnits = ["usd_micros", "image_credit", "video_second"] as const;
const reasons = ["queued", "running", "approval_required", "job_pending", "human_review", "human_attention", "run_failed", "cancellation_pending"] as const;

function media(value: unknown, kind: "assets" | "artifacts", itemId: string, download = false): string {
  const expected = `/api/agent/${kind}/${encodeURIComponent(itemId)}/content${download ? "?download=1" : ""}`;
  return string(value) === expected ? expected : fail();
}
function reference(value: unknown): ReferenceInput & { character_version_id?: string; image_index?: number } {
  const row = object(value), asset_id = id(row.asset_id), role = member(row.role, roles), label = string(row.label);
  if (!label.trim() || label.trim().length > 80 || /[\x00-\x1f\x7f]/.test(label)) fail();
  const result: ReferenceInput & { character_version_id?: string; image_index?: number } = { asset_id, role, label };
  const hasVersion = Object.hasOwn(row, "character_version_id"), hasIndex = Object.hasOwn(row, "image_index");
  if (hasVersion !== hasIndex) fail();
  if (hasVersion) {
    if (role !== "character") fail();
    result.character_version_id = id(row.character_version_id);
    result.image_index = integer(row.image_index);
    if (result.image_index > 5) fail();
  }
  return result;
}

export function projectAsset(value: unknown): Asset {
  const row = object(value), assetId = id(row.id);
  return { id: assetId, mime: member(row.mime, mimes), width: integer(row.width, 1), height: integer(row.height, 1), createdAt: iso(row.createdAt), contentPath: media(row.contentPath, "assets", assetId) };
}
export function projectAssetUploadReceipt(value: unknown): AssetUploadReceipt {
  const row = object(value);
  if (Object.keys(row).length !== 2 || !Object.hasOwn(row, "asset") || !Object.hasOwn(row, "reused")) fail();
  const rawAsset = object(row.asset);
  if (Object.keys(rawAsset).length !== 6 || ["id", "mime", "width", "height", "createdAt", "contentPath"].some(field => !Object.hasOwn(rawAsset, field))) fail();
  return { asset: projectAsset(rawAsset), reused: bool(row.reused) };
}
export function projectThread(value: unknown): ThreadItem {
  const row = object(value); return { id: id(row.id), createdAt: iso(row.createdAt) };
}
export function projectRunItem(value: unknown): RunItem {
  const row = object(value); return { id: id(row.id), status: member(row.status, statuses), revision: integer(row.revision) };
}
export function projectArtifact(value: unknown): Artifact {
  const row = object(value), artifactId = id(row.id);
  return { id: artifactId, kind: member(row.kind, ["image"] as const), planDigest: digest(row.planDigest), stepNumber: integer(row.stepNumber, 1), position: integer(row.position), mime: member(row.mime, mimes), sizeBytes: integer(row.sizeBytes), createdAt: iso(row.createdAt), contentPath: media(row.contentPath, "artifacts", artifactId), downloadPath: media(row.downloadPath, "artifacts", artifactId, true), visualReview: member(row.visualReview, ["not_performed"] as const) };
}
export function projectPage<T>(value: unknown, item: (value: unknown) => T): Page<T> {
  const row = object(value);
  if (!Array.isArray(row.items) || row.items.length > 50) fail();
  const items = row.items as unknown[];
  const nextCursor = row.nextCursor === null ? null : string(row.nextCursor);
  if (nextCursor !== null && (!/^[A-Za-z0-9_-]{1,512}$/.test(nextCursor))) fail();
  return { items: items.map(item), nextCursor };
}
export function projectThreadReceipt(value: unknown): ThreadReceipt {
  const row = object(value), createdAt = integer(row.createdAt);
  if (createdAt > 8640000000000000 || Number.isNaN(new Date(createdAt).getTime())) fail();
  return { id: id(row.id), createdAt };
}
export function projectRunReceipt(value: unknown): RunReceipt {
  const row = object(value); return { runId: id(row.runId), status: member(row.status, statuses) };
}
export function projectApprovalReceipt(value: unknown): ApprovalReceipt {
  const row = object(value);
  return { created: bool(row.created), scope: member(row.scope, ["full_plan"] as const), planDigest: digest(row.planDigest), expiresAt: integer(row.expiresAt), validity: member(row.validity, validity) };
}
export function projectRunSnapshot(value: unknown): RunSnapshot {
  const row = object(value), plan = object(row.plan), capabilities = object(row.capabilities), budget = object(row.budget), approval = object(row.approval), actions = object(row.actions);
  const image = plan.image === null ? null : object(plan.image);
  if (!Array.isArray(plan.toolCategories) || !Array.isArray(capabilities.imageAspectRatios) || !Array.isArray(budget.units)) fail();
  const toolCategories = plan.toolCategories as unknown[], imageAspectRatios = capabilities.imageAspectRatios as unknown[], units = budget.units as unknown[];
  const result: RunSnapshot = {
    id: id(row.id), status: member(row.status, statuses), revision: integer(row.revision), planDigest: digest(row.planDigest),
    plan: { revision: integer(plan.revision), actionCount: integer(plan.actionCount), outputCount: integer(plan.outputCount), toolCategories: toolCategories.map(category => member(category, ["image", "unsupported"] as const)),
      image: image === null ? null : { modelId: member(image.modelId, ["nano_banana_21", "image_25"] as const), aspectRatio: member(image.aspectRatio, ["1_1"] as const), platformStyle: member(image.platformStyle, ["brand_site", "domestic_ecommerce"] as const), references: Array.isArray(image.references) ? image.references.map(reference) : fail(), outputCount: integer(image.outputCount, 1) } },
    capabilities: { imageAspectRatios: imageAspectRatios.map(ratio => member(ratio, ["1_1"] as const)), visualReview: member(capabilities.visualReview, ["not_performed"] as const) },
    budget: { basis: member(budget.basis, ["authorization_upper_bound"] as const), units: units.map(value => { const unit = object(value); return { unit: member(unit.unit, budgetUnits), authorizedUpperBound: integer(unit.authorizedUpperBound), held: integer(unit.held), confirmedSettled: integer(unit.confirmedSettled), confirmedReleased: integer(unit.confirmedReleased), unresolved: integer(unit.unresolved) }; }) },
    approval: { validity: member(approval.validity, validity), expiresAt: nullable(approval.expiresAt, value => integer(value)) },
    actions: { approve: bool(actions.approve), cancel: bool(actions.cancel) }, waitingReason: nullable(row.waitingReason, value => member(value, reasons)),
  };
  if (result.plan.toolCategories.length !== result.plan.actionCount || result.plan.image && (result.plan.image.references.length < 1 || result.plan.image.references.length > 6 || result.plan.image.outputCount > 4)) fail();
  if (new Set(result.budget.units.map(unit => unit.unit)).size !== result.budget.units.length || result.budget.units.length !== 3) fail();
  return result;
}

/** 构造纯数据快照，不修改调用方对象，也不传输额外字段。 */
export function normalizeCreateRun(value: CreateRunInput): CreateRunInput {
  const row = object(value), brief = string(row.brief);
  if (!brief.trim() || brief.trim().length > 4000 || /[\x00-\x08\x0b\x0c\x0e-\x1f\x7f]/.test(brief)) throw new ClientError("invalid_request");
  if (!Array.isArray(row.reference_assets) || row.reference_assets.length < 1 || row.reference_assets.length > 6) throw new ClientError("invalid_request");
  let references: ReferenceInput[];
  try { references = row.reference_assets.map(reference).map(ref => ({ asset_id: ref.asset_id, role: ref.role, label: ref.label.trim() })); }
  catch { throw new ClientError("invalid_request"); }
  if (new Set(references.map(ref => ref.asset_id)).size !== references.length || !Number.isInteger(row.image_count) || (row.image_count as number) < 1 || (row.image_count as number) > 4) throw new ClientError("invalid_request");
  return { brief: brief.trim(), reference_assets: references, image_count: row.image_count as number };
}
