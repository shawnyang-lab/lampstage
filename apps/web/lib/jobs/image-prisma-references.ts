import type { PrismaClient } from "@prisma/client";
import { digest } from "../agent/policy";
import { ImageJobError, type PinnedImageReference } from "./image-contracts";
import type { ImageReferenceLoaderPort, LoadedImageReference } from "./image-provider-adapter-contracts";
import { assertArtifactScope, imageSafe, readImageRow, type ImageTransaction } from "./image-prisma-shared";
import { inspectImageBytes } from "./image-provider-adapter";
import { originalImageKey, type ImageStorageConfig, type ImmutableImageStore } from "./image-storage-port";

export type ImageReferenceLocation = { assetId: string; contentId: string; assetLocation: string; contentLocation: string;
  key: string; mime: string; sizeBytes: number };
type ReferenceDb = Pick<ImageTransaction, "uploadedAsset" | "characterVersion">;
/** 仅数据库读取，准备器/gate 可在持有账户锁的事务内调用；不执行对象 IO。 */
export async function checkImageReferenceRows(db: ReferenceDb, userId: string, refs: readonly PinnedImageReference[], config: ImageStorageConfig) {
  const assets = await db.uploadedAsset.findMany({ where: { user_id: userId, id: { in: refs.map(r => r.asset_id) } }, include: { image_content: true } });
  const result: Array<{ location: ImageReferenceLocation; binding?: LoadedImageReference["characterBinding"] }> = [];
  for (const ref of refs) {
    const asset = assets.find(a => a.id === ref.asset_id), content = asset?.image_content;
    if (!asset || !content || content.user_id !== userId || content.sha256 !== ref.sha256)
      throw new ImageJobError("image_reference_content_changed");
    const key = originalImageKey(userId, content.storage_url, config);
    // 旧资产按 user/SHA 去重后可能保留不同的原 URL；两条归属路径独立固定，读取 canonical content。
    originalImageKey(userId, asset.image_url, config);
    if (content.size_bytes < 1 || content.size_bytes > 5 * 1024 * 1024 ||
        !["image/png", "image/jpeg", "image/webp"].includes(content.mime)) throw new ImageJobError("image_reference_content_changed");
    let binding: LoadedImageReference["characterBinding"];
    if (ref.character_version_id) {
      const version = await db.characterVersion.findFirst({ where: { id: ref.character_version_id, character: { user_id: userId } },
        include: { character: true, images: { where: { position: ref.image_index }, include: { image_content: true } } } });
      const image = version?.images[0];
      if (!version || !image || version.character.archived || image.asset_id !== ref.asset_id || image.image_content_id !== content.id ||
          image.image_content.user_id !== userId || image.image_content.sha256 !== ref.sha256)
        throw new ImageJobError("image_character_binding_changed");
      binding = { userId, versionId: version.id, imageIndex: image.position, assetId: asset.id, sha256: content.sha256, archived: false };
    }
    result.push({ location: { assetId: asset.id, contentId: content.id, assetLocation: asset.image_url, contentLocation: content.storage_url,
      key, mime: content.mime, sizeBytes: content.size_bytes }, ...(binding ? { binding } : {}) });
  }
  return result;
}
export function createPrismaImageReferenceLoader(client: PrismaClient, store: ImmutableImageStore, config: ImageStorageConfig = {}): ImageReferenceLoaderPort {
  return { load: (scope, references) => imageSafe(async () => {
    const row = await readImageRow(client, { userId: scope.userId }, scope.jobId);
    assertArtifactScope(row, scope);
    const saved = row.input as unknown as { references: PinnedImageReference[] };
    if (digest(saved.references) !== digest(references)) throw new ImageJobError("image_reference_manifest_changed");
    const checked = await checkImageReferenceRows(client, scope.userId, references, config);
    if (digest(checked.map(r => r.location)) !== digest(row.reference_locations)) throw new ImageJobError("image_reference_location_changed");
    const loaded: LoadedImageReference[] = [];
    for (const [i, item] of checked.entries()) {
      const bytes = await store.read(item.location.key, 5 * 1024 * 1024);
      const meta = await inspectImageBytes(bytes, item.location.mime, 5 * 1024 * 1024);
      if (meta.sha256 !== references[i].sha256 || meta.sizeBytes !== item.location.sizeBytes) throw new ImageJobError("image_reference_content_changed");
      loaded.push({ userId: scope.userId, reference: { ...references[i] }, bytes: Buffer.from(bytes), mime: meta.mime,
        ...(item.binding ? { characterBinding: item.binding } : {}) });
    }
    return loaded;
  }) };
}
