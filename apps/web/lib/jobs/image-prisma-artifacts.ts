import type { AgentImageArtifact, PrismaClient } from "@prisma/client";
import { digest } from "../agent/policy";
import { ImageJobError } from "./image-contracts";
import type { ImageArtifactReceipt, ImageArtifactScope, ImageArtifactWriterPort, ImageUsageRecorderPort, StoredImageArtifact } from "./image-provider-adapter-contracts";
import { imageArtifactId, inspectImageBytes } from "./image-provider-adapter";
import { assertArtifactScope, imageJson, imageSafe, readImageRow, withImageLock, type ImageRow } from "./image-prisma-shared";
import { generatedImageKey, type ImmutableImageStore } from "./image-storage-port";

const MAX_BYTES = 32 * 1024 * 1024;
function receiptFromRow(row: AgentImageArtifact): ImageArtifactReceipt {
  return { scope: row.scope as unknown as ImageArtifactScope, artifactId: row.id, sha256: row.sha256,
    mime: row.mime as ImageArtifactReceipt["mime"], sizeBytes: row.size_bytes };
}
function assertWritable(row: ImageRow, scope: ImageArtifactScope) {
  assertArtifactScope(row, scope);
  const slot = row.slots[scope.outputIndex];
  if (!slot.submission_fence || slot.status === "failed") throw new ImageJobError("image_artifact_attempt_invalid");
}
function assertReceipt(row: AgentImageArtifact, scope: ImageArtifactScope) {
  if (digest(row.scope) !== digest(scope) || row.id !== imageArtifactId(scope) || row.user_id !== scope.userId ||
      row.job_id !== scope.jobId || row.attempt_id !== scope.attemptId || row.output_index !== scope.outputIndex ||
      row.storage_key !== generatedImageKey(row.id, row.mime)) throw new ImageJobError("image_artifact_scope_mismatch");
}
/** 对象 IO 完全在事务外；完整读回验证后才在数据库发布 receipt。 */
export function createPrismaImageArtifactStore(client: PrismaClient, store: ImmutableImageStore): ImageArtifactWriterPort {
  return {
    writeOnce: (artifact: StoredImageArtifact) => imageSafe(async () => {
      const scope = structuredClone(artifact.scope), bytes = Buffer.from(artifact.bytes);
      const owner = { userId: scope.userId };
      assertWritable(await readImageRow(client, owner, scope.jobId), scope);
      const meta = await inspectImageBytes(bytes, artifact.mime, MAX_BYTES);
      if (artifact.artifactId !== imageArtifactId(scope) || meta.sha256 !== artifact.sha256 || meta.sizeBytes !== artifact.sizeBytes)
        throw new ImageJobError("image_artifact_content_mismatch");
      const key = generatedImageKey(artifact.artifactId, meta.mime);
      await store.putIfAbsent(key, bytes, meta.mime);
      const returned = await store.read(key, MAX_BYTES), verified = await inspectImageBytes(returned, meta.mime, MAX_BYTES);
      if (digest(verified) !== digest(meta)) throw new ImageJobError("image_artifact_readback_failed");
      return withImageLock(client, owner, scope.jobId, async (tx, row) => {
        assertWritable(row, scope);
        const existing = await tx.agentImageArtifact.findUnique({ where: { attempt_id: scope.attemptId } });
        if (existing) {
          assertReceipt(existing, scope);
          if (existing.sha256 !== meta.sha256 || existing.mime !== meta.mime || existing.size_bytes !== meta.sizeBytes)
            throw new ImageJobError("image_artifact_conflict");
          return receiptFromRow(existing);
        }
        const saved = await tx.agentImageArtifact.create({ data: { id: artifact.artifactId, attempt_id: scope.attemptId,
          job_id: scope.jobId, user_id: scope.userId, output_index: scope.outputIndex, scope: imageJson(scope),
          sha256: meta.sha256, mime: meta.mime, size_bytes: meta.sizeBytes, storage_key: key } });
        return receiptFromRow(saved);
      });
    }),
    find: scope => imageSafe(async () => {
      const row = await readImageRow(client, { userId: scope.userId }, scope.jobId);
      assertWritable(row, scope);
      const saved = row.slots[scope.outputIndex].artifact;
      if (!saved) return null;
      assertReceipt(saved, scope);
      const bytes = await store.read(saved.storage_key, MAX_BYTES), meta = await inspectImageBytes(bytes, saved.mime, MAX_BYTES);
      if (saved.sha256 !== meta.sha256 || saved.size_bytes !== meta.sizeBytes) throw new ImageJobError("image_artifact_readback_failed");
      return { ...receiptFromRow(saved), bytes: Buffer.from(bytes) };
    }),
  };
}
/** token 值不是账单；相同 scope 重放相同报告，冲突不得覆盖或累计。 */
export function createPrismaImageUsageRecorder(client: PrismaClient): ImageUsageRecorderPort {
  return { record: (scope, usage) => withImageLock(client, { userId: scope.userId }, scope.jobId, async (tx, row) => {
    assertArtifactScope(row, scope);
    if (!usage || usage.source !== "provider_reported") throw new ImageJobError("bad_image_usage");
    const count = (value: unknown) => value === null || (typeof value === "number" && Number.isSafeInteger(value) && value >= 0);
    const value = { source: "provider_reported", input_tokens: usage.input_tokens, output_tokens: usage.output_tokens,
      total_tokens: usage.total_tokens, cached_tokens: usage.cached_tokens };
    if (![value.input_tokens, value.output_tokens, value.total_tokens, value.cached_tokens].every(count)) throw new ImageJobError("bad_image_usage");
    if ([value.input_tokens, value.output_tokens, value.total_tokens, value.cached_tokens].every(n => n === null)) return;
    const slot = row.slots[scope.outputIndex];
    if (slot.usage !== null) {
      if (digest(slot.usage) !== digest(value)) throw new ImageJobError("image_usage_conflict");
      return;
    }
    await tx.agentImageSlot.update({ where: { attempt_id: scope.attemptId }, data: { usage: imageJson(value) } });
  }) };
}
