import { randomUUID } from "node:crypto";
import { AgentError, type ActorContext, type AgentRun, type AgentThread, type PublicEvent } from "./contracts";
import { assertActor, assertEventPage, assertSessionKey, digest } from "./policy";
import type { CreateRunRequest } from "./repository";
import { AgentRepositoryBase, createRunState, type StoredRun } from "./repository-base";
export { isResolved, isUnresolved } from "./repository-base";

/** 仅离线参考：单进程同步 clone-and-commit，不支持进程间锁或重启持久化。 */
export class MemoryAgentRepository extends AgentRepositoryBase {
  private readonly records = new Map<string, StoredRun>();
  private readonly requestKeys = new Map<string, string>();
  private readonly threads = new Map<string, AgentThread>();
  private readonly now: () => number;
  constructor(options: { now?: () => number } = {}) { super(); this.now = options.now ?? Date.now; }
  async createThread(actor: ActorContext): Promise<AgentThread> {
    if (!actor?.userId || !["session", "api_key", "worker"].includes(actor.source) || !Array.isArray(actor.permissions)) throw new AgentError("not_found");
    const thread = { id: randomUUID(), userId: actor.userId, createdAt: this.now() };
    this.threads.set(thread.id, thread);
    return structuredClone(thread);
  }
  async loadThread(actor: ActorContext, threadId: string): Promise<AgentThread> {
    const thread = this.threads.get(threadId);
    if (!thread || !actor?.userId || actor.userId !== thread.userId || !["session", "api_key", "worker"].includes(actor.source)
      || !Array.isArray(actor.permissions)) throw new AgentError("not_found");
    return structuredClone(thread);
  }
  async findRunByClientRequestId(actor: ActorContext, threadId: string, clientRequestId: string): Promise<AgentRun | null> {
    await this.loadThread(actor, threadId);
    assertSessionKey(clientRequestId);
    const id = this.requestKeys.get(JSON.stringify([actor.userId, threadId, clientRequestId]));
    return id ? structuredClone(this.owned(actor, id).snapshot.run) : null;
  }
  async publicEventPage(actor: ActorContext, runId: string, after: number, take: number, signal?: AbortSignal): Promise<PublicEvent[]> {
    assertEventPage(after, take, signal);
    return structuredClone(this.owned(actor, runId).events.filter(e => e.seq > after).slice(0, take));
  }
  private owned(actor: ActorContext, runId: string): StoredRun {
    const record = this.records.get(runId);
    if (!record) throw new AgentError("not_found");
    assertActor(actor, record.snapshot.run);
    return record;
  }
  protected async readState(actor: ActorContext, runId: string): Promise<StoredRun> {
    return structuredClone(this.owned(actor, runId));
  }
  protected async atomic<T>(actor: ActorContext, runId: string, change: (draft: StoredRun) => T, signal?: AbortSignal): Promise<T> {
    this.assertNotAborted(signal);
    const draft = structuredClone(this.owned(actor, runId));
    draft.now = this.now();
    const beforeDigest = digest([draft.snapshot, draft.events]);
    this.assertNotAborted(signal);
    const result = change(draft);
    this.assertNotAborted(signal);
    if (beforeDigest === digest([draft.snapshot, draft.events])) return structuredClone(result);
    draft.snapshot.run.revision++;
    this.records.set(runId, draft);
    return structuredClone(result);
  }
  async createRun(actor: ActorContext, input: CreateRunRequest): Promise<AgentRun> {
    const record = createRunState(actor, input, this.now());
    const key = JSON.stringify([actor.userId, input.threadId, input.clientRequestId]);
    const existing = this.requestKeys.get(key);
    if (existing) {
      const run = this.owned(actor, existing).snapshot.run;
      if (run.creationDigest !== record.snapshot.run.creationDigest) throw new AgentError("idempotency_conflict");
      return structuredClone(run);
    }
    this.records.set(record.snapshot.run.id, record);
    this.requestKeys.set(key, record.snapshot.run.id);
    return structuredClone(record.snapshot.run);
  }
}
