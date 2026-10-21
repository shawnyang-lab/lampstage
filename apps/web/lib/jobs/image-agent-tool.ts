import type { AgentStep, JsonObject, ToolContext, ToolDefinition } from "../agent/contracts";
import type { AgentRepository } from "../agent/repository";
import { digest } from "../agent/policy";
import { createImageBusinessPreparer, imageInputFromAction, type ImageBusinessOptions } from "./image-business-preparer";
import { ImageJobError, type ImageRepositoryPort } from "./image-contracts";
import { imageInputDigest, validateImageQuote } from "./image-service";
import { imageBusinessOutcome } from "./image-prisma-repository";

export interface ImageToolReads { core: Pick<AgentRepository, "load">; images: Pick<ImageRepositoryPort, "get"> }

/** 同一份显式本地定价同时用于 Tool 与事务准备器，不包含发送或创建服务。 */
export function createImageAgentBinding(options: Omit<ImageBusinessOptions, "toolName">) {
  const settings: ImageBusinessOptions = { ...options, toolName: "image.generate" };
  const quote = (value: JsonObject) => {
    const input = imageInputFromAction(value), result = settings.pricing.quote(structuredClone(input));
    validateImageQuote(result, input.prompts.length);
    return { pricingVersion: result.pricingVersion, budget: { image_credit: result.outputCredits.reduce((a, b) => a + b, 0) } };
  };
  return {
    preparer: createImageBusinessPreparer(settings),
    createTool(reads: ImageToolReads): ToolDefinition {
      const read = async (context: ToolContext, input: JsonObject, suppliedStep?: AgentStep) => {
        if (!context.jobId) throw new ImageJobError("image_tool_job_required");
        const state = await reads.core.load(context.actor, context.runId);
        const step = state.steps.find(s => s.stepKey === context.stepKey);
        if (state.run.id !== context.runId || state.run.userId !== context.actor.userId || !context.actor.permissions.includes("image.generate") ||
            !step || step.userId !== context.actor.userId || step.runId !== context.runId || step.attemptId !== context.attemptId ||
            step.jobId !== context.jobId || step.toolName !== "image.generate" || !step.requiresApproval || !step.businessManaged ||
            step.inputDigest !== context.inputDigest || digest(input) !== step.inputDigest || digest(step.input) !== step.inputDigest ||
            (suppliedStep && digest(suppliedStep) !== digest(step))) throw new ImageJobError("image_tool_binding_changed");
        const job = await reads.images.get(context.actor, context.jobId), normalized = imageInputFromAction(step.input);
        if (job.userId !== context.actor.userId || job.id !== context.jobId || job.runId !== context.runId || job.stepKey !== context.stepKey ||
            job.coreAttemptId !== context.attemptId || job.inputDigest !== imageInputDigest(normalized) ||
            imageInputDigest(job.input) !== job.inputDigest || job.input.providerModel !== normalized.providerModel)
          throw new ImageJobError("image_tool_binding_changed");
        return imageBusinessOutcome(job);
      };
      return { name: "image.generate", requiresApproval: true,
        validateInput: input => { try { imageInputFromAction(input); return true; } catch { return false; } }, quote,
        execute: (context, input) => read(context, input), recover: (context, step) => read(context, step.input, step) };
    },
  };
}
