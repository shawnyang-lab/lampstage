export const uploadStatus = {
  invalid_request: 400, invalid_multipart: 400, invalid_image: 400,
  unauthorized: 401, forbidden: 403, not_found: 404, method_not_allowed: 405,
  content_conflict: 409, file_too_large: 413, unsupported_media_type: 415,
  request_aborted: 499, upload_unavailable: 503, upload_timeout: 504,
} as const;
export type UploadErrorCode = keyof typeof uploadStatus;
export class AgentAssetUploadError extends Error {
  constructor(readonly code: UploadErrorCode) { super(code); }
}
/** 不将数据库、解码器、文件系统或调用方异常原文带到HTTP。 */
export function safeUploadError(error: unknown): AgentAssetUploadError {
  return error instanceof AgentAssetUploadError && Object.hasOwn(uploadStatus, error.code)
    ? error : new AgentAssetUploadError("upload_unavailable");
}
