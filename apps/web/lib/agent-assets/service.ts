import type { Prisma, PrismaClient } from "@prisma/client";
import { assetSelect, checkedAsset } from "../agent-session/read/records";
import type { ImageStorageConfig } from "../jobs/image-storage-port";
import { MAX_UPLOAD_BYTES, type AgentAssetUploadService, type AgentUploadStore, type AssetDTO, type UploadControl, type VerifiedUpload } from "./contracts";
import { assertUploadActive, assertUploadActor } from "./control";
import { AgentAssetUploadError, safeUploadError } from "./errors";
import { inspectAgentUploadImage } from "./image";
import { canonicalUploadKey, existingUploadKey, uploadLocation } from "./paths";

const contentSelect = { id: true, user_id: true, sha256: true, storage_url: true, mime: true,
  size_bytes: true, width: true, height: true, created_at: true } satisfies Prisma.ImageContentSelect;
type Content = Prisma.ImageContentGetPayload<{ select: typeof contentSelect }>;
type Registration = { retry: true } | { retry: false; value: { asset: AssetDTO; reused: boolean } };
const conflict = () => new AgentAssetUploadError("content_conflict");
const uniqueConflict = (error: unknown) => !!error && typeof error === "object" && "code" in error && error.code === "P2002";
function sameImage(row: Pick<Content, "sha256" | "mime" | "size_bytes" | "width" | "height">, image: VerifiedUpload): boolean {
  return row.sha256 === image.sha256 && row.mime === image.mime && row.size_bytes === image.sizeBytes &&
    row.width === image.width && row.height === image.height;
}
function sameSnapshot(left: Content | null, right: Content | null): boolean {
  if (!left || !right) return left === right;
  return left.id === right.id && left.user_id === right.user_id && left.sha256 === right.sha256 &&
    left.storage_url === right.storage_url && left.mime === right.mime && left.size_bytes === right.size_bytes &&
    left.width === right.width && left.height === right.height && left.created_at.getTime() === right.created_at.getTime();
}

/**
 * 显式同一个client + store + storage配置；无全局db/env/生产存储回退。
 * 内容身份是(owner,原bytes SHA)，unknown响应由同bytes重放收敛，不删除完整孤儿对象。
 */
export function createAgentAssetUploadService({ client, store, storage }: {
  client: PrismaClient; store: AgentUploadStore; storage: ImageStorageConfig;
}): AgentAssetUploadService {
  if (!client || typeof client.$transaction !== "function" || !store || typeof store.read !== "function" ||
      typeof store.putIfAbsent !== "function" || !storage || typeof storage !== "object") throw new AgentAssetUploadError("upload_unavailable");
  const config = Object.freeze({ publicBase: storage.publicBase });
  try { uploadLocation("configuration", `uploads/configuration/${"0".repeat(64)}.png`, config); }
  catch { throw new AgentAssetUploadError("upload_unavailable"); }
  const read = store.read.bind(store), put = store.putIfAbsent.bind(store);

  async function verifyStored(key: string, image: VerifiedUpload, control: UploadControl): Promise<void> {
    assertUploadActive(control);
    const result = await read(key, MAX_UPLOAD_BYTES, control); assertUploadActive(control);
    if (!result || !Buffer.isBuffer(result.bytes) || result.bytes.length !== image.sizeBytes || result.mime !== image.mime) throw conflict();
    let actual: VerifiedUpload;
    try { actual = await inspectAgentUploadImage(result.bytes, image.mime, control); }
    catch { assertUploadActive(control); throw conflict(); }
    if (actual.sha256 !== image.sha256 || actual.mime !== image.mime || actual.sizeBytes !== image.sizeBytes ||
        actual.width !== image.width || actual.height !== image.height) throw conflict();
    assertUploadActive(control);
  }

  return { async upload(actor, input, control) {
    assertUploadActor(actor); assertUploadActive(control);
    const owner = actor.userId;
    if (!input || !Buffer.isBuffer(input.bytes) || input.bytes.length < 1) throw new AgentAssetUploadError("invalid_image");
    if (input.bytes.length > MAX_UPLOAD_BYTES) throw new AgentAssetUploadError("file_too_large");
    const original = Buffer.from(input.bytes), declaredMime = input.mime;
    try {
      const image = await inspectAgentUploadImage(original, declaredMime, control);
      const canonical = canonicalUploadKey(owner, image), newLocation = uploadLocation(owner, canonical, config);
      for (let round = 0; round < 3; round++) {
        assertUploadActive(control);
        // 事务外获取快照并验证旧对象，绝不在锁内调用store/Sharp/用户callback。
        const snapshot = await client.imageContent.findUnique({
          where: { user_id_sha256: { user_id: owner, sha256: image.sha256 } }, select: contentSelect,
        });
        assertUploadActive(control);
        if (snapshot) {
          if (snapshot.user_id !== owner || !/^[A-Za-z0-9_-]{1,128}$/.test(snapshot.id) || !sameImage(snapshot, image) ||
              !(snapshot.created_at instanceof Date) || !Number.isFinite(snapshot.created_at.getTime())) throw conflict();
          const key = existingUploadKey(owner, snapshot.storage_url, config);
          await verifyStored(key, image, control);
        } else {
          await put(canonical, Buffer.from(original), image.mime, control); assertUploadActive(control);
          await verifyStored(canonical, image, control);
        }
        assertUploadActive(control);
        let registration: Registration;
        try {
          const remaining = Math.max(1, Math.min(15_000, Math.ceil(control.deadline - Date.now())));
          registration = await client.$transaction<Registration>(async tx => {
            assertUploadActive(control);
            const users = await tx.$queryRaw<Array<{ id: string }>>`SELECT id FROM "User" WHERE id = ${owner} FOR UPDATE`;
            assertUploadActive(control);
            if (users.length !== 1) throw new AgentAssetUploadError("not_found");
            // 固定User→内容→资产锁序，CAS基于已经在事务外验证的同一行。
            await tx.$queryRaw`SELECT id FROM "ImageContent" WHERE user_id = ${owner} AND sha256 = ${image.sha256} FOR UPDATE`;
            assertUploadActive(control);
            let content = await tx.imageContent.findUnique({
              where: { user_id_sha256: { user_id: owner, sha256: image.sha256 } }, select: contentSelect,
            });
            assertUploadActive(control);
            if (!sameSnapshot(snapshot, content)) return { retry: true };
            if (!content) {
              content = await tx.imageContent.create({ data: { user_id: owner, sha256: image.sha256,
                storage_url: newLocation, mime: image.mime, size_bytes: image.sizeBytes, width: image.width, height: image.height }, select: contentSelect });
              assertUploadActive(control);
            }
            await tx.$queryRaw`SELECT id FROM "UploadedAsset" WHERE user_id = ${owner} AND image_content_id = ${content.id}
              ORDER BY created_at ASC, id ASC FOR UPDATE`;
            assertUploadActive(control);
            const candidates = await tx.uploadedAsset.findMany({ where: { user_id: owner, image_content_id: content.id,
              image_url: content.storage_url }, orderBy: [{ created_at: "asc" }, { id: "asc" }], select: assetSelect });
            assertUploadActive(control);
            let result: { asset: AssetDTO; reused: boolean } | undefined;
            for (const candidate of candidates) {
              if (candidate.image_url !== content.storage_url) continue;
              try { result = { asset: checkedAsset(candidate, owner, config).dto, reused: true }; break; }
              catch { /* 不修改旧无效资产；按稳定顺序继续找有效行。 */ }
            }
            if (!result) {
              const created = await tx.uploadedAsset.create({ data: { user_id: owner, image_content_id: content.id,
                image_url: content.storage_url, file_type: image.ext, width: image.width, height: image.height,
                background_type: "unknown", quality_warning: null }, select: assetSelect });
              result = { asset: checkedAsset(created, owner, config).dto, reused: false };
            }
            assertUploadActive(control);
            return { retry: false, value: result };
          }, { maxWait: remaining, timeout: remaining });
        } catch (error) {
          if (error instanceof AgentAssetUploadError && error.code === "upload_unavailable") throw error;
          assertUploadActive(control);
          if (uniqueConflict(error)) continue;
          throw error;
        }
        // commit已进入最后阶段时不可承诺撤回；停止/未知响应仍由原内容重放恢复。
        assertUploadActive(control);
        if (!registration.retry) return registration.value;
      }
      throw conflict();
    } catch (error) {
      if (error instanceof AgentAssetUploadError && error.code === "upload_unavailable") throw error;
      assertUploadActive(control); throw safeUploadError(error);
    }
  } };
}
