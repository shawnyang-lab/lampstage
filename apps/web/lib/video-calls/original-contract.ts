import { isDeliveryPolicy, type DeliveryPolicy } from "./delivery-policy";
import { isVideoDuration, type VideoDuration } from "../video/duration";
import { sha256, VideoCallError, type FrozenAsset, type ReferenceSingleCall } from "./contract";

export interface ReviewBinding {
  version: 1;
  project_id: string;
  revision_id: string;
  script_digest: string;
  plan_digest: string;
  frozen_input_digest: string;
}
export interface OriginalCallInput {
  input_contract: "video-call-input@2";
  mode: "original_images";
  reference_assets: { asset_id: string; role?: string; label?: string }[];
  prompt: string;
  duration: VideoDuration;
  request_id?: string;
  max_credits?: number;
  review_binding?: ReviewBinding;
  delivery_policy?: DeliveryPolicy;
}
export interface OriginalSingleCall extends Omit<ReferenceSingleCall, "version" | "input" | "motion"> {
  version: 2;
  input: OriginalCallInput;
}
const record = (v: unknown): v is Record<string, unknown> => !!v && typeof v === "object" && !Array.isArray(v);
const hash = (v: unknown): v is string => typeof v === "string" && /^[a-f0-9]{64}$/.test(v);
const id = (v: unknown): v is string => typeof v === "string" && /^[A-Za-z0-9_-]{1,128}$/.test(v);
const fail = (code = "invalid_original_input"): never => { throw new VideoCallError(code); };

export function parseOriginalCallInput(value: unknown, preview = false): OriginalCallInput {
  if (!record(value)) return fail();
  const allowed = ["input_contract", "mode", "reference_assets", "prompt", "duration", ...(!preview ? ["request_id", "max_credits", "review_binding"] : []), "delivery_policy"];
  if (Object.keys(value).some(k => !allowed.includes(k))) return fail("unknown_field");
  if ("delivery_policy" in value && !isDeliveryPolicy(value.delivery_policy)) return fail("invalid_delivery_policy");
  if (value.input_contract !== "video-call-input@2" || value.mode !== "original_images") return fail();
  if (typeof value.prompt !== "string" || !value.prompt.trim() || value.prompt.length > 10000 || /[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f]/.test(value.prompt)) return fail("invalid_prompt");
  if (!isVideoDuration(value.duration)) return fail("invalid_duration");
  if (!Array.isArray(value.reference_assets) || value.reference_assets.length !== 3) return fail("invalid_references");
  const refs = [...value.reference_assets].map(r => {
    if (!record(r) || Object.keys(r).some(k => !["asset_id", "role", "label"].includes(k)) || !id(r.asset_id)) return fail("invalid_reference");
    for (const k of ["role", "label"]) if (r[k] !== undefined && (typeof r[k] !== "string" || !(r[k] as string).trim() || (r[k] as string).length > 80 || /[\u0000-\u001f\u007f]/.test(r[k] as string))) return fail("invalid_reference_label");
    return { asset_id: r.asset_id, ...(r.role !== undefined ? { role: r.role as string } : {}), ...(r.label !== undefined ? { label: r.label as string } : {}) };
  });
  if (new Set(refs.map(r => r.asset_id)).size !== 3) return fail("duplicate_references");
  const base = { input_contract: "video-call-input@2" as const, mode: "original_images" as const, reference_assets: refs, prompt: value.prompt, duration: value.duration };
  if (preview) return { ...base, ...(isDeliveryPolicy(value.delivery_policy) ? { delivery_policy: value.delivery_policy } : {}) };
  if (typeof value.request_id !== "string" || !/^[A-Za-z0-9._:-]{1,128}$/.test(value.request_id)) return fail("invalid_request_id");
  if (!Number.isSafeInteger(value.max_credits) || (value.max_credits as number) < 0 || (value.max_credits as number) > 1000000) return fail("invalid_max_credits");
  const r = value.review_binding;
  if (!record(r) || Object.keys(r).sort().join(",") !== "frozen_input_digest,plan_digest,project_id,revision_id,script_digest,version" || r.version !== 1 || !id(r.project_id) ||
    !id(r.revision_id) || !hash(r.script_digest) || !hash(r.plan_digest) || !hash(r.frozen_input_digest)) return fail("invalid_review_binding");
  return { ...base, request_id: value.request_id, max_credits: value.max_credits as number,
    review_binding: { version: 1, project_id: r.project_id, revision_id: r.revision_id, script_digest: r.script_digest, plan_digest: r.plan_digest, frozen_input_digest: r.frozen_input_digest },
    ...(isDeliveryPolicy(value.delivery_policy) ? { delivery_policy: value.delivery_policy } : {}) };
}

/** JSONB字段顺序无关；图片顺序、角色和服务器实测SHA均为身份的一部分。 */
function frozenReferences(input: OriginalCallInput, refs: (FrozenAsset & { role?: string; label?: string })[]) {
  if (refs.length !== 3 || new Set(refs.map(r => r.sha256)).size !== 3) return fail("duplicate_reference_content");
  return refs.map((r, i) => {
    const expected = input.reference_assets[i];
    if (!expected || r.asset_id !== expected.asset_id || r.role !== expected.role || r.label !== expected.label || !hash(r.sha256) ||
      !["image/jpeg", "image/png", "image/webp"].includes(r.mime) || !Number.isSafeInteger(r.size_bytes) || r.size_bytes <= 0) return fail("invalid_frozen_references");
    return { asset_id: r.asset_id, sha256: r.sha256, ...(r.role !== undefined ? { role: r.role } : {}), ...(r.label !== undefined ? { label: r.label } : {}) };
  });
}
export function originalFrozenInputDigest(input: OriginalCallInput, refs: OriginalSingleCall["references"]) {
  return sha256(JSON.stringify({ domain: "video-call-frozen-input@2", input_contract: input.input_contract, mode: input.mode,
    reference_assets: frozenReferences(input, refs), prompt: input.prompt, duration: input.duration }));
}
export function originalInputDigest(input: OriginalCallInput, refs: OriginalSingleCall["references"]) {
  const parsed = parseOriginalCallInput(input);
  const frozen = originalFrozenInputDigest(parsed, refs);
  if (parsed.review_binding!.frozen_input_digest !== frozen) throw new VideoCallError("review_binding_mismatch", 409);
  return sha256(JSON.stringify({ domain: "video-call-input-digest@2", input: parsed, frozen_input_digest: frozen }));
}
