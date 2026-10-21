import type { ActorContext } from "../../agent/contracts";
import { AgentReadError, assertReadActive, assertReadActor, assertReadId, type AgentReadRepository, type ListKind, type PageRequest } from "./contracts";
import { assertPage } from "./pagination";
import { readVerifiedMedia, withReadDeadline, type ReadOnlyImageStore, type ReadTimers } from "./media";

export interface AgentReadDependencies { repository: AgentReadRepository; store: ReadOnlyImageStore; timeoutMs?: number; timers?: ReadTimers }
export function createAgentReadService(deps: AgentReadDependencies) {
  async function read<T>(actor: ActorContext, signal: AbortSignal | undefined, operation: () => Promise<T>): Promise<T> {
    assertReadActive(signal); assertReadActor(actor);
    try { const result = await operation(); assertReadActive(signal); return result; }
    catch (error) {
      if (error instanceof AgentReadError) throw error;
      console.warn("[agent-read] dependency_unavailable"); throw new AgentReadError("read_unavailable");
    }
  }
  function pageInput(page: PageRequest, kind: ListKind, parentId?: string) {
    assertPage(page, kind); if (parentId !== undefined) assertReadId(parentId);
  }
  function content(kind: "asset" | "artifact", actor: ActorContext, id: string, signal?: AbortSignal) {
    return read(actor, signal, async () => {
      assertReadId(id);
      return withReadDeadline(async context => {
        const media = await context.wait(() => kind === "asset"
          ? deps.repository.assetContent(actor, id, context.signal) : deps.repository.artifactContent(actor, id, context.signal));
        if (media.id !== id || media.kind !== kind) throw new AgentReadError("content_unavailable");
        return readVerifiedMedia(media, deps.store, context);
      }, { signal, timeoutMs: deps.timeoutMs, timers: deps.timers });
    });
  }
  return {
    listAssets: (actor: ActorContext, page: PageRequest, signal?: AbortSignal) => read(actor, signal, () => {
      pageInput(page, "assets"); return deps.repository.listAssets(actor, page, signal);
    }),
    listThreads: (actor: ActorContext, page: PageRequest, signal?: AbortSignal) => read(actor, signal, () => {
      pageInput(page, "threads"); return deps.repository.listThreads(actor, page, signal);
    }),
    listRuns: (actor: ActorContext, threadId: string, page: PageRequest, signal?: AbortSignal) => read(actor, signal, () => {
      pageInput(page, "runs", threadId); return deps.repository.listRuns(actor, threadId, page, signal);
    }),
    listArtifacts: (actor: ActorContext, runId: string, page: PageRequest, signal?: AbortSignal) => read(actor, signal, () => {
      pageInput(page, "artifacts", runId); return deps.repository.listArtifacts(actor, runId, page, signal);
    }),
    assetContent: (actor: ActorContext, id: string, signal?: AbortSignal) => content("asset", actor, id, signal),
    artifactContent: (actor: ActorContext, id: string, signal?: AbortSignal) => content("artifact", actor, id, signal),
  };
}
export type AgentReadService = ReturnType<typeof createAgentReadService>;
