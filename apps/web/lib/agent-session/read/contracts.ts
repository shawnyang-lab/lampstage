import type { ActorContext, RunStatus } from "../../agent/contracts";

export type ReadErrorCode = "invalid_path" | "invalid_query" | "invalid_cursor" | "invalid_request"
  | "unauthorized" | "not_found" | "request_aborted" | "content_unavailable" | "content_timeout" | "read_unavailable";
export class AgentReadError extends Error {
  constructor(readonly code: ReadErrorCode) { super(code); }
}
export type ListKind = "assets" | "threads" | "runs" | "artifacts";
export type ListCursor = { v: 1; kind: ListKind; id: string; createdAt?: string };
export interface PageRequest { limit: number; cursor: ListCursor | null }
export interface ReadPage<T> { items: T[]; nextCursor: string | null }
export type ImageMime = "image/png" | "image/jpeg" | "image/webp";
export interface AssetDTO { id: string; mime: ImageMime; width: number; height: number; createdAt: string; contentPath: string }
export interface ThreadDTO { id: string; createdAt: string }
/** AgentRun 没有创建时间；目录按 id 升序，不能解释为时间顺序。 */
export interface RunDTO { id: string; status: RunStatus; revision: number }
export interface ArtifactDTO {
  id: string; kind: "image"; planDigest: string; stepNumber: number; position: number;
  mime: ImageMime; sizeBytes: number; createdAt: string; contentPath: string; downloadPath: string; visualReview: "not_performed";
}
/** 仅内部对象读取契约；不得直接序列化到公开响应。 */
export interface VerifiedMedia {
  kind: "asset" | "artifact"; id: string; key: string; sha256: string; mime: ImageMime; sizeBytes: number;
  width?: number; height?: number;
}
export interface AgentReadRepository {
  listAssets(actor: ActorContext, page: PageRequest, signal?: AbortSignal): Promise<ReadPage<AssetDTO>>;
  listThreads(actor: ActorContext, page: PageRequest, signal?: AbortSignal): Promise<ReadPage<ThreadDTO>>;
  listRuns(actor: ActorContext, threadId: string, page: PageRequest, signal?: AbortSignal): Promise<ReadPage<RunDTO>>;
  listArtifacts(actor: ActorContext, runId: string, page: PageRequest, signal?: AbortSignal): Promise<ReadPage<ArtifactDTO>>;
  assetContent(actor: ActorContext, id: string, signal?: AbortSignal): Promise<VerifiedMedia>;
  artifactContent(actor: ActorContext, id: string, signal?: AbortSignal): Promise<VerifiedMedia>;
}
export function assertReadActor(actor: ActorContext): void {
  if (!actor || actor.source !== "session" || typeof actor.userId !== "string" || !/^[A-Za-z0-9_-]{1,128}$/.test(actor.userId)
    || !Array.isArray(actor.permissions)) throw new AgentReadError("unauthorized");
}
export function assertReadId(value: unknown): asserts value is string {
  if (typeof value !== "string" || !/^[A-Za-z0-9_-]{1,128}$/.test(value)) throw new AgentReadError("invalid_path");
}
export function assertReadActive(signal?: AbortSignal): void {
  if (signal?.aborted) throw new AgentReadError("request_aborted");
}
