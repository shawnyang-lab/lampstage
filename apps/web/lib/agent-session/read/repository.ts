import type { Prisma, PrismaClient } from "@prisma/client";
import type { ActorContext, RunStatus } from "../../agent/contracts";
import type { ImageStorageConfig } from "../../jobs/image-storage-port";
import { AgentReadError, assertReadActive, assertReadActor, assertReadId, type AgentReadRepository, type AssetDTO,
  type ListKind, type PageRequest, type ReadPage } from "./contracts";
import { assertPage, encodeCursor } from "./pagination";
import { artifactSelect, ASSET_MAX_BYTES, assetSelect, checkedArtifact, checkedAsset, IMAGE_MIMES } from "./records";

const statuses: RunStatus[] = ["queued", "running", "waiting_approval", "waiting_job", "waiting_review", "attention", "cancel_requested", "cancelled", "completed", "failed"];
function datedCursor(page: PageRequest) {
  return page.cursor ? { OR: [{ created_at: { lt: new Date(page.cursor.createdAt!) } },
    { created_at: new Date(page.cursor.createdAt!), id: { lt: page.cursor.id } }] } : {};
}
function pageRows<T>(rows: T[], page: PageRequest): { checked: T[]; hasMore: boolean } {
  if (!Array.isArray(rows) || rows.length > page.limit + 1) throw new AgentReadError("read_unavailable");
  return { checked: rows.slice(0, page.limit), hasMore: rows.length > page.limit };
}
function nextCursor(kind: ListKind, last: { id: string; created_at?: Date } | undefined, more: boolean): string | null {
  if (!more || !last) return null;
  return encodeCursor({ v: 1, kind, id: last.id, ...(last.created_at ? { createdAt: last.created_at.toISOString() } : {}) });
}
/** 所有查询携带账户条件；无事务写入、模型回合、对象读取或恢复操作。 */
export function createPrismaAgentReadRepository(client: PrismaClient, storage: ImageStorageConfig = {}): AgentReadRepository {
  async function safe<T>(actor: ActorContext, signal: AbortSignal | undefined, operation: () => Promise<T>): Promise<T> {
    try { assertReadActive(signal); assertReadActor(actor); const value = await operation(); assertReadActive(signal); return value; }
    catch (error) {
      if (error instanceof AgentReadError) throw error;
      console.warn("[agent-read] repository_unavailable"); throw new AgentReadError("read_unavailable");
    }
  }
  async function parent(actor: ActorContext, id: string, kind: "thread" | "run", signal?: AbortSignal) {
    assertReadId(id); assertReadActive(signal);
    const row = kind === "thread"
      ? await client.agentThread.findFirst({ where: { id, user_id: actor.userId }, select: { id: true } })
      : await client.agentRun.findFirst({ where: { id, user_id: actor.userId }, select: { id: true } });
    assertReadActive(signal);
    if (!row) throw new AgentReadError("not_found");
  }
  function artifactWhere(userId: string, runId?: string): Prisma.AgentImageSlotWhereInput {
    return { user_id: userId, ...(runId ? { run_id: runId } : {}), status: "succeeded", output_id: { not: null },
      output: { isNot: null }, artifact: { is: { user_id: userId } }, job: { is: { user_id: userId,
        ...(runId ? { run_id: runId } : {}), job: { is: { user_id: userId } }, step: { is: { user_id: userId, ...(runId ? { run_id: runId } : {}) } } } } };
  }
  return {
    listAssets: (actor, page, signal) => safe(actor, signal, async () => {
      assertPage(page, "assets");
      const rows = await client.uploadedAsset.findMany({ where: { user_id: actor.userId, ...datedCursor(page), image_content: { is: {
        user_id: actor.userId, mime: { in: IMAGE_MIMES }, size_bytes: { gte: 1, lte: ASSET_MAX_BYTES }, width: { gt: 0 }, height: { gt: 0 },
      } } }, select: assetSelect, orderBy: [{ created_at: "desc" }, { id: "desc" }], take: page.limit + 1 });
      assertReadActive(signal);
      const { checked, hasMore } = pageRows(rows, page), items: AssetDTO[] = [];
      for (const row of checked) {
        assertReadActive(signal);
        try { items.push(checkedAsset(row, actor.userId, storage).dto); }
        catch (error) { if (!(error instanceof AgentReadError) || error.code !== "content_unavailable") throw error; }
      }
      // 坏候选占用本页位置，不补扫；游标跨过最后已检查候选，额外一行只判断还有下一页。
      return { items, nextCursor: nextCursor("assets", checked.at(-1), hasMore) };
    }),
    listThreads: (actor, page, signal) => safe(actor, signal, async () => {
      assertPage(page, "threads");
      const rows = await client.agentThread.findMany({ where: { user_id: actor.userId, ...datedCursor(page) },
        select: { id: true, user_id: true, created_at: true }, orderBy: [{ created_at: "desc" }, { id: "desc" }], take: page.limit + 1 });
      assertReadActive(signal);
      const { checked, hasMore } = pageRows(rows, page);
      return { items: checked.map(row => {
        assertReadId(row.id); if (row.user_id !== actor.userId) throw new AgentReadError("not_found");
        return { id: row.id, createdAt: row.created_at.toISOString() };
      }), nextCursor: nextCursor("threads", checked.at(-1), hasMore) };
    }),
    listRuns: (actor, threadId, page, signal) => safe(actor, signal, async () => {
      assertPage(page, "runs"); await parent(actor, threadId, "thread", signal);
      const rows = await client.agentRun.findMany({ where: { user_id: actor.userId, thread_id: threadId,
        ...(page.cursor ? { id: { gt: page.cursor.id } } : {}) }, select: { id: true, status: true, revision: true }, orderBy: { id: "asc" }, take: page.limit + 1 });
      assertReadActive(signal);
      const { checked, hasMore } = pageRows(rows, page);
      return { items: checked.map(row => {
        assertReadId(row.id);
        if (!statuses.includes(row.status as RunStatus) || !Number.isSafeInteger(row.revision) || row.revision < 0) throw new AgentReadError("read_unavailable");
        return { id: row.id, status: row.status as RunStatus, revision: row.revision };
      }), nextCursor: nextCursor("runs", checked.at(-1), hasMore) };
    }),
    listArtifacts: (actor, runId, page, signal) => safe(actor, signal, async () => {
      assertPage(page, "artifacts"); await parent(actor, runId, "run", signal);
      const rows = await client.agentImageSlot.findMany({ where: { ...artifactWhere(actor.userId, runId),
        ...(page.cursor ? { output_id: { gt: page.cursor.id } } : {}) }, select: artifactSelect, orderBy: { output_id: "asc" }, take: page.limit + 1 });
      assertReadActive(signal);
      const { checked, hasMore } = pageRows(rows, page), last = checked.at(-1);
      return { items: checked.map(row => checkedArtifact(row, actor.userId, runId).dto),
        nextCursor: nextCursor("artifacts", last?.output_id ? { id: last.output_id } : undefined, hasMore) };
    }),
    assetContent: (actor, id, signal) => safe(actor, signal, async () => {
      assertReadId(id);
      const row = await client.uploadedAsset.findFirst({ where: { id, user_id: actor.userId, image_content: { is: { user_id: actor.userId } } }, select: assetSelect });
      assertReadActive(signal);
      if (!row) throw new AgentReadError("not_found");
      return checkedAsset(row, actor.userId, storage).media;
    }),
    artifactContent: (actor, id, signal) => safe(actor, signal, async () => {
      assertReadId(id);
      const where = { ...artifactWhere(actor.userId), output_id: id };
      const hint = await client.agentImageSlot.findFirst({ where, select: { run_id: true } });
      assertReadActive(signal);
      if (!hint) throw new AgentReadError("not_found");
      await parent(actor, hint.run_id, "run", signal);
      const row = await client.agentImageSlot.findFirst({ where: { ...artifactWhere(actor.userId, hint.run_id), output_id: id }, select: artifactSelect });
      assertReadActive(signal);
      if (!row) throw new AgentReadError("not_found");
      return checkedArtifact(row, actor.userId, hint.run_id).media;
    }),
  };
}
