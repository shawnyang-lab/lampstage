import { AgentError, type ActorContext, type AgentRun } from "../agent/contracts";
import type { AgentSessionRepository } from "../agent/repository";
import { assertRevision, assertSessionKey, normalizeSessionInput, sessionRequestDigest } from "../agent/policy";
import type { SessionCompiler } from "./compiler";
import { approvalReceipt, projectSessionRun, runReceipt } from "./dto";

export interface WakeHint { enqueue(hint: { userId: string; runId: string; reason: "created" | "approved" | "cancelled" }): Promise<void> }
export interface AgentSessionDependencies { repository: AgentSessionRepository; compiler: SessionCompiler; wake: WakeHint; now?: () => number }
export function assertSessionActor(actor: ActorContext): void {
  if (!actor?.userId || actor.source !== "session" || !Array.isArray(actor.permissions)) throw new AgentError("human_approval_required");
}
export function createAgentSessionService(deps: AgentSessionDependencies) {
  const repo = deps.repository, now = deps.now ?? Date.now;
  const notify = async (actor: ActorContext, runId: string, reason: "created" | "approved" | "cancelled") => {
    try { await deps.wake.enqueue({ userId: actor.userId, runId, reason }); }
    catch { console.warn("[agent-session] wake_hint_unavailable"); }
  };
  function replay(run: AgentRun, expectedDigest: string) {
    if (!run.plan.sessionRequest || run.plan.sessionRequest.requestDigest !== expectedDigest) throw new AgentError("idempotency_conflict");
    return runReceipt(run);
  }
  return {
    async createThread(actor: ActorContext) {
      assertSessionActor(actor); const thread = await repo.createThread(actor);
      return { id: thread.id, createdAt: thread.createdAt };
    },
    async getThread(actor: ActorContext, id: string) {
      assertSessionActor(actor); const thread = await repo.loadThread(actor, id);
      return { id: thread.id, createdAt: thread.createdAt };
    },
    async createRun(actor: ActorContext, threadId: string, key: string, value: unknown) {
      assertSessionActor(actor); assertSessionKey(key);
      const request = normalizeSessionInput(value), identity = sessionRequestDigest(request);
      await repo.loadThread(actor, threadId);
      const existing = await repo.findRunByClientRequestId(actor, threadId, key);
      if (existing) return replay(existing, identity);
      const compiled = await deps.compiler.compile(actor, request);
      if (compiled.plan.sessionRequest?.requestDigest !== identity) throw new AgentError("invalid_session_request");
      let run: AgentRun;
      try { run = await repo.createRun(actor, { threadId, clientRequestId: key, plan: compiled.plan, limits: compiled.limits }); }
      catch (error) {
        if (!(error instanceof AgentError) || error.code !== "idempotency_conflict") throw error;
        const winner = await repo.findRunByClientRequestId(actor, threadId, key);
        if (!winner) throw new AgentError("repository_failure");
        return replay(winner, identity);
      }
      await notify(actor, run.id, "created");
      return runReceipt(run);
    },
    async getRun(actor: ActorContext, id: string) {
      assertSessionActor(actor); return projectSessionRun(await repo.load(actor, id), actor, now());
    },
    async events(actor: ActorContext, id: string, after: number, signal?: AbortSignal) {
      assertSessionActor(actor); return repo.publicEventPage(actor, id, after, 100, signal);
    },
    async approve(actor: ActorContext, runId: string, key: string, input: { expectedRevision: number; planDigest: string }) {
      assertSessionActor(actor); assertSessionKey(key); assertRevision(input.expectedRevision);
      const result = await repo.grantSessionApproval(actor, { runId, clientRequestId: key, expectedRevision: input.expectedRevision, planDigest: input.planDigest });
      if (result.created) await notify(actor, runId, "approved");
      return approvalReceipt(result);
    },
    async cancel(actor: ActorContext, runId: string, input: { expectedRevision: number }) {
      assertSessionActor(actor); assertRevision(input.expectedRevision);
      const result = await repo.cancelRun(actor, runId, input.expectedRevision);
      if (result.changed) await notify(actor, runId, "cancelled");
      return runReceipt((await repo.load(actor, runId)).run);
    },
  };
}
export type AgentSessionService = ReturnType<typeof createAgentSessionService>;
