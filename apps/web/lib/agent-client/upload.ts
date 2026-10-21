import { projectAssetUploadReceipt } from "./schemas";
import { ClientError, type AssetUploadReceipt } from "./types";

const maxFileBytes = 5 * 1024 * 1024;
const maxResponseBytes = 256 * 1024;
const mimeNames: Record<string, string> = { "image/jpeg": "upload.jpg", "image/png": "upload.png", "image/webp": "upload.webp" };

/** 从原生 Blob 的内部字节制作不可变快照，不使用可变的文件名或覆写方法。 */
export function snapshotUploadFile(file: Blob): Blob {
  if (!(file instanceof Blob) || Array.isArray(file)) throw new ClientError("upload_invalid_file");
  try {
    const size = Object.getOwnPropertyDescriptor(Blob.prototype, "size")!.get!.call(file) as number;
    if (size === 0) throw new ClientError("upload_empty");
    if (size > maxFileBytes) throw new ClientError("upload_too_large");
    const declared = Object.getOwnPropertyDescriptor(Blob.prototype, "type")!.get!.call(file) as string;
    const type = declared === "image/jpg" ? "image/jpeg" : declared;
    if (!Object.hasOwn(mimeNames, type)) throw new ClientError("upload_type");
    return Blob.prototype.slice.call(file, 0, size, type);
  } catch (error) {
    if (error instanceof ClientError) throw error;
    throw new ClientError("upload_invalid_file");
  }
}

const cancelBody = (response: Response): void => { void response.body?.cancel().catch(() => {}); };

async function readJson(response: Response, signal: AbortSignal): Promise<unknown> {
  const reader = response.body?.getReader();
  if (!reader) throw new ClientError("invalid_response", response.status, true);
  const onAbort = () => { void reader.cancel().catch(() => {}); };
  signal.addEventListener("abort", onAbort, { once: true });
  const chunks: Uint8Array[] = [];
  let size = 0;
  try {
    while (true) {
      if (signal.aborted) throw new ClientError("request_aborted", null, true);
      const next = await reader.read();
      if (next.done) break;
      size += next.value.byteLength;
      if (size > maxResponseBytes) throw new ClientError("invalid_response", response.status, true);
      chunks.push(next.value);
    }
    const result = new Uint8Array(size);
    let offset = 0;
    for (const chunk of chunks) { result.set(chunk, offset); offset += chunk.byteLength; }
    return JSON.parse(new TextDecoder("utf-8", { fatal: true }).decode(result));
  } catch (error) {
    if (error instanceof ClientError) throw error;
    throw new ClientError("invalid_response", response.status, true);
  } finally {
    signal.removeEventListener("abort", onAbort);
    void reader.cancel().catch(() => {});
    reader.releaseLock();
  }
}

/** 单次上传不自动重试；离开后到达的响应也必须释放。 */
export async function uploadAsset(fetcher: typeof fetch, timeoutMs: number, file: Blob, signal?: AbortSignal): Promise<AssetUploadReceipt> {
  const snapshot = snapshotUploadFile(file);
  if (signal?.aborted) throw new ClientError("request_aborted", null, false);
  const form = new FormData();
  form.append("file", snapshot, mimeNames[snapshot.type]);
  const controller = new AbortController();
  let ended = false, timedOut = false, aborted = false;
  let rejectAbort!: (error: ClientError) => void;
  const abortWait = new Promise<never>((_, reject) => { rejectAbort = reject; });
  const onAbort = () => { aborted = true; controller.abort(); rejectAbort(new ClientError("request_aborted", null, true)); };
  signal?.addEventListener("abort", onAbort, { once: true });
  let rejectDeadline!: (error: ClientError) => void;
  const deadline = new Promise<never>((_, reject) => { rejectDeadline = reject; });
  const timer = setTimeout(() => { timedOut = true; controller.abort(); rejectDeadline(new ClientError("timeout", null, true)); }, timeoutMs);
  try {
    if (signal?.aborted) throw new ClientError("request_aborted", null, false);
    const pending = fetcher("/api/agent/assets", {
      method: "POST", body: form, credentials: "same-origin", cache: "no-store", redirect: "error", signal: controller.signal,
    });
    const fetchResponse = pending.then(response => { if (ended || controller.signal.aborted) cancelBody(response); return response; });
    const response = await Promise.race([fetchResponse, abortWait, deadline]);
    if (timedOut || aborted) { cancelBody(response); throw new ClientError(timedOut ? "timeout" : "request_aborted", null, true); }
    if (response.redirected || (response.url && typeof location !== "undefined" && new URL(response.url, location.href).origin !== location.origin)) {
      cancelBody(response); throw new ClientError("invalid_response", response.status, true);
    }
    if (response.status !== 200) {
      cancelBody(response);
      if (response.status === 401) throw new ClientError("unauthorized", 401, false);
      const definite = [400, 403, 404, 405, 409, 413, 415].includes(response.status);
      const code = response.status === 499 ? "request_aborted" : response.status === 408 ? "timeout" : response.status >= 500 ? "agent_unavailable" : definite ? "upload_rejected" : "invalid_response";
      throw new ClientError(code, response.status, !definite);
    }
    const value = await Promise.race([readJson(response, controller.signal), abortWait, deadline]);
    if (timedOut || aborted) throw new ClientError(timedOut ? "timeout" : "request_aborted", null, true);
    try { return projectAssetUploadReceipt(value); }
    catch { throw new ClientError("invalid_response", 200, true); }
  } catch (error) {
    if (error instanceof ClientError) throw error;
    throw new ClientError(timedOut ? "timeout" : aborted ? "request_aborted" : "network_error", null, true);
  } finally {
    ended = true;
    clearTimeout(timer);
    signal?.removeEventListener("abort", onAbort);
    controller.abort();
  }
}
