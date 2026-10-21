import type { ImageStorageConfig } from "../jobs/image-storage-port";
import { originalImageKey } from "../jobs/image-storage-port";
import type { ImageMime, VerifiedUpload } from "./contracts";
import { AgentAssetUploadError } from "./errors";

const device = /^(?:con|prn|aux|nul|com[1-9]|lpt[1-9])(?:\.|$)/i;
export function parseUploadKey(key: string, canonical = false): { owner: string; name: string; mime: ImageMime } {
  if (typeof key !== "string") throw new AgentAssetUploadError("content_conflict");
  const match = /^uploads\/([A-Za-z0-9_-]{1,128})\/([A-Za-z0-9_-]{1,240})\.(jpg|jpeg|png|webp)$/.exec(key);
  if (!match || device.test(match[1]) || device.test(match[2]) ||
      canonical && (!/^[a-f0-9]{64}$/.test(match[2]) || match[3] === "jpeg")) throw new AgentAssetUploadError("content_conflict");
  const mime: ImageMime = match[3] === "jpg" || match[3] === "jpeg" ? "image/jpeg" : match[3] === "png" ? "image/png" : "image/webp";
  return { owner: match[1], name: `${match[2]}.${match[3]}`, mime };
}

export function canonicalUploadKey(owner: string, image: VerifiedUpload): string {
  const key = `uploads/${owner}/${image.sha256}.${image.ext}`;
  parseUploadKey(key, true); return key;
}

export function uploadLocation(owner: string, key: string, storage: ImageStorageConfig): string {
  parseUploadKey(key);
  if (!storage || typeof storage !== "object" || storage.publicBase !== undefined && typeof storage.publicBase !== "string")
    throw new AgentAssetUploadError("upload_unavailable");
  const location = `${storage.publicBase?.replace(/\/+$/, "") ?? ""}/${key}`;
  try {
    if (originalImageKey(owner, location, storage) !== key) throw new Error();
  } catch { throw new AgentAssetUploadError("content_conflict"); }
  return location;
}

export function existingUploadKey(owner: string, location: string, storage: ImageStorageConfig): string {
  try {
    const key = originalImageKey(owner, location, storage);
    if (parseUploadKey(key).owner !== owner) throw new Error();
    return key;
  } catch { throw new AgentAssetUploadError("content_conflict"); }
}
