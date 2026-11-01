import { AgentError, type ActorContext, type JsonObject, type Plan, type RunLimits, type SessionInput } from "../agent/contracts";
import { digest, makeSessionRequest, normalizeSessionInput, validatePlan, validatePrivateJson } from "../agent/policy";
import { isImageModelId, type ImageModelId } from "../image-models";
import { imageSelectionOptions } from "../image-portrait";
import type { ImageAssetReference } from "../image-reference-contract";
import type { ImageLocalPricing } from "../jobs/image-business-preparer";
import { imageInputFromAction } from "../jobs/image-business-preparer";
import { validateImageQuote } from "../jobs/image-service";
import type { OwnedSessionAssetResolver } from "./assets";

export interface SessionCompilerPolicy {
  compilerVersion: string;
  imageModel: ImageModelId;
  platformStyle: "brand_site" | "domestic_ecommerce";
  aspectRatio?: "1_1" | "9_16";
  maxModelCalls: number;
}
/** W3A 只允许离线注入，真实收费 planner 必须先实现持久 claim/预算。 */
export interface OfflineSessionPlanner {
  readonly mode: "offline";
  propose(input: { brief: string; references: ImageAssetReference[]; imageCount: number }): Promise<unknown>;
}
export interface CompiledSessionPlan { plan: Plan; limits: RunLimits }
export interface SessionCompiler { compile(actor: ActorContext, input: unknown): Promise<CompiledSessionPlan> }
export interface SessionCompilerDependencies {
  assets: OwnedSessionAssetResolver;
  planner: OfflineSessionPlanner;
  pricing: ImageLocalPricing;
  policy: SessionCompilerPolicy;
}
export function createSessionCompiler(deps: SessionCompilerDependencies): SessionCompiler {
  const policy = structuredClone(deps.policy);
  return { async compile(actor, value) {
    if (actor.source !== "session") throw new AgentError("human_approval_required");
    if (!actor.permissions.includes("image.generate")) throw new AgentError("tool_forbidden");
    const request: SessionInput = normalizeSessionInput(value);
    if (deps.planner.mode !== "offline" || !isImageModelId(policy.imageModel) || !["brand_site", "domestic_ecommerce"].includes(policy.platformStyle)
      || !Number.isSafeInteger(policy.maxModelCalls) || policy.maxModelCalls < 1 || policy.maxModelCalls > 10) throw new AgentError("capability_unavailable");
    const sessionRequest = makeSessionRequest(request, policy.compilerVersion);
    const references = await deps.assets.resolve(structuredClone(actor), structuredClone(request.reference_assets));
    if (!Array.isArray(references) || references.length !== request.reference_assets.length || references.some((ref, i) => {
      const { sha256: _sha, ...manifest } = ref;
      void _sha;
      return digest(manifest) !== digest(request.reference_assets[i]);
    })) throw new AgentError("reference_unavailable");
    let candidate: unknown;
    try { candidate = await deps.planner.propose({ brief: request.brief, references: structuredClone(request.reference_assets), imageCount: request.image_count }); }
    catch { throw new AgentError("planner_unavailable"); }
    try {
      validatePrivateJson(candidate);
      if (!candidate || typeof candidate !== "object" || Array.isArray(candidate) || Object.keys(candidate).some(k => k !== "prompts")) throw new Error();
      const prompts = (candidate as { prompts?: unknown }).prompts;
      if (!Array.isArray(prompts) || prompts.length !== request.image_count || prompts.some(p => typeof p !== "string" || !p.trim() || p.trim().length > 12000)) throw new Error();
    } catch { throw new AgentError("invalid_planner_reply"); }
    const prompts = (candidate as { prompts: string[] }).prompts;
    const aspectRatio = policy.aspectRatio ?? "1_1";
    if (!imageSelectionOptions().nativePortraitEnabled && aspectRatio === "9_16") throw new AgentError("capability_unavailable");
    const actionInput = { imageModel: policy.imageModel, aspectRatio, platformStyle: policy.platformStyle, prompts: [...prompts], references: structuredClone(references) };
    let normalized;
    try { normalized = imageInputFromAction(actionInput); }
    catch { throw new AgentError("reference_unavailable"); }
    let quote;
    try {
      quote = deps.pricing.quote(structuredClone(normalized));
      validateImageQuote(quote, request.image_count);
    } catch { throw new AgentError("pricing_unavailable"); }
    const total = quote.outputCredits.reduce((sum, value) => sum + value, 0);
    const plan: Plan = { revision: 1, pricingVersion: quote.pricingVersion, sessionRequest, actions: [{
      actionKey: "session_image_batch_v1", toolName: "image.generate", input: actionInput as unknown as JsonObject,
      quote: { image_credit: total }, requiresApproval: true,
    }] };
    validatePlan(plan);
    return { plan, limits: { maxToolCalls: 1, maxModelCalls: policy.maxModelCalls, budget: { image_credit: total } } };
  } };
}
