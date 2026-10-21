import type { ActorContext } from "../agent/contracts";
import type { AssetDTO, ImageMime } from "../agent-session/read/contracts";

export type { AssetDTO, ImageMime };
export const MAX_UPLOAD_BYTES = 5 * 1024 * 1024;
export const MAX_MULTIPART_BYTES = MAX_UPLOAD_BYTES + 64 * 1024;
export const MAX_UPLOAD_PIXELS = 40_000_000;
export interface UploadControl { signal: AbortSignal; deadline: number }
export interface VerifiedUpload {
  sha256: string; mime: ImageMime; ext: "jpg" | "png" | "webp";
  sizeBytes: number; width: number; height: number;
}
/** 每个底层操作必须在取消后最终settle；调用方始终等待真实工作结束。 */
export interface AgentUploadStore {
  read(key: string, maxBytes: number, control: UploadControl): Promise<{ bytes: Buffer; mime: ImageMime }>;
  putIfAbsent(key: string, bytes: Buffer, mime: ImageMime, control: UploadControl): Promise<void>;
}
export interface AgentAssetUploadService {
  upload(actor: ActorContext, input: { bytes: Buffer; mime: string }, control: UploadControl): Promise<{ asset: AssetDTO; reused: boolean }>;
}
