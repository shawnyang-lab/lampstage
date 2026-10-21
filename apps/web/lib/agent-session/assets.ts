import type { PrismaClient } from "@prisma/client";
import { AgentError, type ActorContext } from "../agent/contracts";
import { ImageInputError, parseImageReferences, type ImageAssetReference } from "../image-reference-contract";
import { ImageJobError, type PinnedImageReference } from "../jobs/image-contracts";
import { checkImageReferenceRows } from "../jobs/image-prisma-references";
import type { ImageStorageConfig } from "../jobs/image-storage-port";

export interface OwnedSessionAssetResolver {
  resolve(actor: ActorContext, references: readonly ImageAssetReference[]): Promise<PinnedImageReference[]>;
}

function unavailable(): never { throw new AgentError("reference_unavailable"); }
const isRecord = (value: unknown): value is Record<string, unknown> =>
  !!value && typeof value === "object" && !Array.isArray(value) &&
  (Object.getPrototypeOf(value) === Object.prototype || Object.getPrototypeOf(value) === null);

/** 仅验证会话请求格式；SHA、归属和人物绑定一律从数据库取得。 */
function validateReferences(actor: ActorContext, references: readonly ImageAssetReference[]): ImageAssetReference[] {
  if (!isRecord(actor) || Object.keys(actor).some(key => !["userId", "source", "permissions"].includes(key)) ||
      typeof actor.userId !== "string" || !/^[A-Za-z0-9_-]{1,128}$/.test(actor.userId) ||
      actor.source !== "session" || !Array.isArray(actor.permissions) ||
      actor.permissions.some(permission => typeof permission !== "string")) unavailable();
  if (!Array.isArray(references) || references.length < 1 || references.length > 6 ||
      references.some(ref => !isRecord(ref) || Object.keys(ref).some(key =>
        !["asset_id", "role", "label", "character_version_id", "image_index"].includes(key)))) unavailable();
  try {
    return parseImageReferences({ reference_assets: references, custom_prompt: "session asset validation", image_count: 1 })!;
  } catch (error) {
    if (error instanceof ImageInputError) unavailable();
    throw error;
  }
}

/** 创建请求只查本地数据库；对象字节由执行阶段的现有准备器复验。 */
export function createPrismaSessionAssetResolver(client: PrismaClient, storage: ImageStorageConfig = {}): OwnedSessionAssetResolver {
  return { async resolve(actor, references) {
    let checkedInput: ImageAssetReference[];
    try { checkedInput = validateReferences(actor, references); }
    catch (error) {
      if (error instanceof AgentError) throw error;
      throw new AgentError("reference_unavailable");
    }
    try {
      const assets = await client.uploadedAsset.findMany({ where: {
        user_id: actor.userId, id: { in: checkedInput.map(ref => ref.asset_id) },
      }, include: { image_content: true } });
      const pinned: PinnedImageReference[] = [];
      const hashes = new Set<string>();
      for (const ref of checkedInput) {
        const asset = assets.find(row => row.id === ref.asset_id);
        const content = asset?.image_content;
        if (!asset || !content || content.user_id !== actor.userId ||
            typeof content.sha256 !== "string" || !/^[a-f0-9]{64}$/.test(content.sha256) ||
            hashes.has(content.sha256)) unavailable();
        hashes.add(content.sha256);
        pinned.push({ ...ref, sha256: content.sha256 });
      }
      // 此纯数据库检查覆盖存储路径归属、内容大小/MIME 及人物版本绑定。
      await checkImageReferenceRows(client, actor.userId, pinned, storage);
      return pinned;
    } catch (error) {
      if (error instanceof AgentError || error instanceof ImageJobError || error instanceof ImageInputError)
        unavailable();
      console.warn("session_asset_repository_failure");
      throw new AgentError("repository_failure");
    }
  } };
}
