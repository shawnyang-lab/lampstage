import type { ActorContext } from "../agent/contracts";
import type { AgentAssetUploadService, UploadControl } from "./contracts";
import { MAX_MULTIPART_BYTES, MAX_UPLOAD_BYTES, MAX_UPLOAD_PIXELS } from "./contracts";
import { assertUploadActive, withUploadDeadline } from "./control";
import { AgentAssetUploadError, safeUploadError, uploadStatus } from "./errors";

const privateHeaders = { "cache-control": "private, no-store", "content-type": "application/json; charset=utf-8" };
const targetPath = "/api/agent/assets";
const idPattern = /^[A-Za-z0-9_-]{1,128}$/;

function failure(code: keyof typeof uploadStatus, extra: Record<string, string> = {}): Response {
  return new Response(JSON.stringify({ error: code }), { status: uploadStatus[code], headers: { ...privateHeaders, ...extra } });
}

function parseMultipartBoundary(contentType: string | null): void {
  if (!contentType || !/^\s*multipart\/form-data(?:\s*;|\s*$)/i.test(contentType)) {
    throw new AgentAssetUploadError("unsupported_media_type");
  }
  const match = /^\s*multipart\/form-data\s*;\s*boundary=(?:"([^"]*)"|([^;\s]+))\s*$/i.exec(contentType);
  if (!match) throw new AgentAssetUploadError("invalid_multipart");
  const quoted = match[1] !== undefined;
  const boundary = quoted ? match[1] : match[2];
  const bchars = "[A-Za-z0-9'()+_,.\\/:=?-]";
  const valid = quoted
    ? new RegExp(`^(?:${bchars}| )*${bchars}$`).test(boundary)
    : /^[A-Za-z0-9'+._-]+$/.test(boundary);
  if (!valid || boundary.length > 70) throw new AgentAssetUploadError("invalid_multipart");
}

function stoppedError(control: UploadControl, timedOut: boolean): AgentAssetUploadError {
  if (timedOut || Date.now() >= control.deadline) return new AgentAssetUploadError("upload_timeout");
  if (control.signal.aborted) return new AgentAssetUploadError("request_aborted");
  return new AgentAssetUploadError("upload_unavailable");
}

/** Count actual stream bytes before handing a bounded Request to the platform multipart parser. */
export async function readAgentUploadFile(request: Request, control: UploadControl): Promise<{ bytes: Buffer; mime: string }> {
  assertUploadActive(control);
  parseMultipartBoundary(request.headers.get("content-type"));
  const declared = request.headers.get("content-length");
  if (declared !== null) {
    if (!/^(?:0|[1-9][0-9]*)$/.test(declared)) throw new AgentAssetUploadError("invalid_request");
    if (BigInt(declared) > BigInt(MAX_MULTIPART_BYTES)) throw new AgentAssetUploadError("file_too_large");
  }
  if (!request.body) throw new AgentAssetUploadError("invalid_multipart");

  const reader = request.body.getReader();
  const boundedBytes = Buffer.allocUnsafe(MAX_MULTIPART_BYTES);
  let total = 0;
  let timedOut = false;
  let completed = false;
  let cancelPromise: Promise<void> | null = null;
  let cancelFailed = false;
  const cancel = () => {
    if (completed || cancelPromise) return;
    try { cancelPromise = reader.cancel().then(() => {}, () => { cancelFailed = true; }); }
    catch { cancelFailed = true; cancelPromise = Promise.resolve(); }
  };
  const onAbort = () => cancel();
  control.signal.addEventListener("abort", onAbort, { once: true });
  const remaining = Math.max(0, control.deadline - Date.now());
  const timer = setTimeout(() => { timedOut = true; cancel(); }, remaining);
  try {
    if (control.signal.aborted || remaining === 0) {
      if (remaining === 0) timedOut = true;
      cancel();
      throw stoppedError(control, timedOut);
    }
    while (true) {
      const result = await reader.read();
      if (timedOut || control.signal.aborted || Date.now() >= control.deadline) throw stoppedError(control, timedOut);
      if (result.done) { completed = true; break; }
      if (!(result.value instanceof Uint8Array)) throw new AgentAssetUploadError("invalid_request");
      const nextTotal = total + result.value.byteLength;
      if (nextTotal > MAX_MULTIPART_BYTES) throw new AgentAssetUploadError("file_too_large");
      boundedBytes.set(result.value, total);
      total = nextTotal;
    }
  } catch (error) {
    cancel();
    if (timedOut || control.signal.aborted || Date.now() >= control.deadline) throw stoppedError(control, timedOut);
    throw error;
  } finally {
    clearTimeout(timer);
    control.signal.removeEventListener("abort", onAbort);
    try { if (cancelPromise) await cancelPromise; }
    finally { reader.releaseLock(); }
    if (cancelFailed) throw new AgentAssetUploadError("upload_unavailable");
  }

  assertUploadActive(control);
  const bounded = new Request(request.url, { method: "POST", headers: { "content-type": request.headers.get("content-type")! }, body: new Uint8Array(boundedBytes.subarray(0, total)) });
  let form: FormData;
  try { form = await bounded.formData(); }
  catch { throw new AgentAssetUploadError("invalid_multipart"); }
  assertUploadActive(control);
  const fields = [...form.entries()];
  const entry = fields[0]?.[1];
  if (fields.length !== 1 || fields[0][0] !== "file" || !(entry instanceof File)) {
    throw new AgentAssetUploadError("invalid_multipart");
  }
  const file = entry;
  if (file.size > MAX_UPLOAD_BYTES) throw new AgentAssetUploadError("file_too_large");
  if (file.size === 0) throw new AgentAssetUploadError("invalid_multipart");
  const mime = file.type === "image/jpg" ? "image/jpeg" : file.type;
  if (mime !== "image/jpeg" && mime !== "image/png" && mime !== "image/webp") {
    throw new AgentAssetUploadError("unsupported_media_type");
  }
  const bytes = Buffer.from(await file.arrayBuffer());
  assertUploadActive(control);
  return { bytes, mime };
}

export function createAgentAssetUploadHandler(options: {
  authenticate: (request: Request) => Promise<ActorContext | null>;
  origin: string;
  service?: AgentAssetUploadService;
  timeoutMs?: number;
}): (request: Request) => Promise<Response> {
  if (!options || typeof options.authenticate !== "function" || typeof options.origin !== "string") throw new Error("invalid_upload_config");
  let trusted: URL;
  try { trusted = new URL(options.origin); } catch { throw new Error("invalid_upload_config"); }
  if ((trusted.protocol !== "http:" && trusted.protocol !== "https:") || trusted.origin !== options.origin ||
      trusted.username || trusted.password || trusted.pathname !== "/" || trusted.search || trusted.hash) throw new Error("invalid_upload_config");
  if (options.timeoutMs !== undefined && (!Number.isSafeInteger(options.timeoutMs) || options.timeoutMs < 1 || options.timeoutMs > 60_000)) throw new Error("invalid_upload_config");
  const origin = options.origin;
  const authenticate = options.authenticate;
  const upload = options.service?.upload.bind(options.service);
  const timeoutMs = options.timeoutMs;

  return async (request: Request): Promise<Response> => {
    if (request.method !== "POST") return failure("method_not_allowed", { Allow: "POST" });
    try {
      return await withUploadDeadline(async control => {
      assertUploadActive(control);
      const actor = await authenticate(request);
      assertUploadActive(control);
      if (!actor || actor.source !== "session" || typeof actor.userId !== "string" || !idPattern.test(actor.userId) ||
          !Array.isArray(actor.permissions) || actor.permissions.some(permission => typeof permission !== "string")) {
        throw new AgentAssetUploadError("unauthorized");
      }
      if (request.headers.get("origin") !== origin) throw new AgentAssetUploadError("forbidden");
      if (!actor.permissions.includes("agent.assets.upload")) throw new AgentAssetUploadError("forbidden");
      const url = new URL(request.url);
      if (url.pathname !== targetPath || request.url.includes("?") || url.hash) throw new AgentAssetUploadError("invalid_request");
      if (!upload) throw new AgentAssetUploadError("upload_unavailable");
        const input = await readAgentUploadFile(request, control);
        assertUploadActive(control);
        const result = await upload(actor, input, control);
        assertUploadActive(control);
        const value = result?.asset;
        if (!value || typeof value.id !== "string" || !idPattern.test(value.id) ||
            (value.mime !== "image/jpeg" && value.mime !== "image/png" && value.mime !== "image/webp") ||
            !Number.isSafeInteger(value.width) || value.width < 1 || !Number.isSafeInteger(value.height) || value.height < 1 ||
            value.width * value.height > MAX_UPLOAD_PIXELS ||
            typeof value.createdAt !== "string" || !/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{3}Z$/.test(value.createdAt) ||
            !Number.isFinite(Date.parse(value.createdAt)) || new Date(value.createdAt).toISOString() !== value.createdAt ||
            typeof result.reused !== "boolean") {
          throw new AgentAssetUploadError("upload_unavailable");
        }
        const asset = { id: value.id, mime: value.mime, width: value.width, height: value.height,
          createdAt: value.createdAt, contentPath: `${targetPath}/${value.id}/content` };
        return new Response(JSON.stringify({ asset, reused: result.reused }), { status: 200, headers: privateHeaders });
      }, { signal: request.signal, timeoutMs });
    } catch (error) {
      return failure(safeUploadError(error).code);
    }
  };
}
