import { GetObjectCommand, PutObjectCommand, type GetObjectCommandOutput, type S3Client } from "@aws-sdk/client-s3";
import { ImageJobError } from "./image-contracts";
import type { ImmutableImageStore } from "./image-storage-port";

type S3Transport = Pick<S3Client, "send">;
type Config = { client: S3Transport; bucket: string; timeoutMs?: number; signal?: AbortSignal };
const generated = /^generated\/agent-images\/image-[a-f0-9]{64}\.(png|jpeg|webp)$/;
const upload = /^uploads\/[A-Za-z0-9_.-]+\/[A-Za-z0-9_.\/-]+$/;
const mimeByExtension: Record<string, string> = { png: "image/png", jpeg: "image/jpeg", webp: "image/webp" };
const MAX_BYTES = 32 * 1024 * 1024;

function checkKey(key: string, writing: boolean): void {
  if (typeof key !== "string" || key.startsWith("/") || key.includes("\\") || key.includes("%") ||
      key.split("/").some(part => !part || part === "." || part === ".." || part.endsWith(".") || /^(con|prn|aux|nul|com[0-9]|lpt[0-9])(?:\.|$)/i.test(part)) ||
      !(generated.test(key) || (!writing && upload.test(key)))) {
    throw new ImageJobError("unsafe_image_storage_key", 400);
  }
}

function errorCode(error: unknown): string {
  if (!error || typeof error !== "object") return "";
  const value = error as { name?: unknown; Code?: unknown; $metadata?: { httpStatusCode?: unknown } };
  if (value.$metadata?.httpStatusCode === 412 || value.name === "PreconditionFailed" || value.Code === "PreconditionFailed") return "precondition";
  if (value.$metadata?.httpStatusCode === 404 || value.name === "NoSuchKey" || value.Code === "NoSuchKey") return "missing";
  return "other";
}

/** 同时限制 transport 和流迭代；超时后即使原 Promise 晚到，也不执行后续步骤。 */
async function bounded<T>(work: (signal: AbortSignal) => Promise<T>, ms: number, outer?: AbortSignal): Promise<T> {
  if (outer?.aborted) throw new ImageJobError("image_storage_aborted");
  const controller = new AbortController();
  let stopCode: string | undefined;
  let timer: ReturnType<typeof setTimeout> | undefined;
  let onAbort: (() => void) | undefined;
  const stopped = new Promise<never>((_, reject) => {
    const stop = (code: string) => {
      if (stopCode) return;
      stopCode = code;
      // 先固定停止结果，再通知 transport，防止同步 AbortError 抢先改变语义。
      reject(new ImageJobError(code)); controller.abort();
    };
    onAbort = () => stop("image_storage_aborted");
    outer?.addEventListener("abort", onAbort, { once: true });
    timer = setTimeout(() => stop("image_storage_timeout"), ms);
  });
  try {
    const value = await Promise.race([work(controller.signal), stopped]);
    if (stopCode) throw new ImageJobError(stopCode);
    return value;
  } catch (error) { if (stopCode) throw new ImageJobError(stopCode); throw error; }
  finally { if (timer) clearTimeout(timer); if (onAbort) outer?.removeEventListener("abort", onAbort); }
}

async function collect(body: unknown, maxBytes: number, ms: number, outer?: AbortSignal): Promise<Buffer> {
  if (!body || typeof body !== "object" || !(Symbol.asyncIterator in body)) throw new ImageJobError("image_storage_read_failed");
  const stream = body as AsyncIterable<Uint8Array> & { destroy?: () => void };
  const iterator = stream[Symbol.asyncIterator]();
  const chunks: Buffer[] = [];
  let size = 0, iterations = 0;
  const deadline = Date.now() + ms;
  try {
    return await bounded(async internalSignal => {
      while (true) {
        if (Date.now() >= deadline) throw new ImageJobError("image_storage_timeout");
        if (++iterations > 65536) throw new ImageJobError("image_storage_read_failed");
        // 立即完成的空 chunk 也不能饿死总时限和外部中止定时器。
        if (iterations % 64 === 0) await new Promise<void>(resolve => setImmediate(resolve));
        if (internalSignal.aborted) throw new ImageJobError("image_storage_aborted");
        const step = await iterator.next();
        if (internalSignal.aborted) throw new ImageJobError("image_storage_aborted");
        if (step.done) break;
        if (!(step.value instanceof Uint8Array)) throw new ImageJobError("image_storage_read_failed");
        size += step.value.byteLength;
        if (size > maxBytes) throw new ImageJobError("image_storage_too_large");
        if (step.value.byteLength) chunks.push(Buffer.from(step.value));
      }
      return Buffer.concat(chunks, size);
    }, ms, outer);
  } catch (error) {
    try { stream.destroy?.(); } catch { /* 不暴露 transport 清理异常。 */ }
    throw error;
  }
}

export function createS3ImageStore({ client, bucket, timeoutMs = 15_000, signal }: Config): ImmutableImageStore {
  if (!client || typeof client.send !== "function" || typeof bucket !== "string" || !bucket ||
      !Number.isSafeInteger(timeoutMs) || timeoutMs <= 0 || timeoutMs > 300_000) {
    throw new ImageJobError("bad_image_storage_config", 400);
  }

  async function get(key: string, maxBytes: number): Promise<{ bytes: Buffer; mime: string | undefined }> {
    let response: GetObjectCommandOutput;
    try {
      response = await bounded(s => client.send(new GetObjectCommand({ Bucket: bucket, Key: key }), { abortSignal: s }), timeoutMs, signal);
    } catch (error) {
      if (error instanceof ImageJobError) throw error;
      if (errorCode(error) === "missing") throw new ImageJobError("image_storage_missing", 404);
      throw new ImageJobError("image_storage_read_failed");
    }
    try { return { bytes: await collect(response.Body, maxBytes, timeoutMs, signal), mime: response.ContentType }; }
    catch (error) { if (error instanceof ImageJobError) throw error; throw new ImageJobError("image_storage_read_failed"); }
  }

  return {
    async read(key, maxBytes) {
      checkKey(key, false);
      if (!Number.isSafeInteger(maxBytes) || maxBytes <= 0 || maxBytes > MAX_BYTES) throw new ImageJobError("bad_image_storage_limit", 400);
      const value = await get(key, maxBytes), extension = key.slice(key.lastIndexOf(".") + 1);
      if (!value.bytes.length || !value.mime || !Object.values(mimeByExtension).includes(value.mime) ||
          (generated.test(key) && value.mime !== mimeByExtension[extension])) throw new ImageJobError("image_storage_read_failed");
      return value.bytes;
    },
    async putIfAbsent(key, input, mime) {
      checkKey(key, true);
      const extension = key.slice(key.lastIndexOf(".") + 1);
      if (!Buffer.isBuffer(input) || !input.length || input.length > MAX_BYTES || mimeByExtension[extension] !== mime)
        throw new ImageJobError("bad_image_artifact", 400);
      const bytes = Buffer.from(input);
      try {
        await bounded(s => client.send(new PutObjectCommand({ Bucket: bucket, Key: key, Body: bytes,
          ContentType: mime, IfNoneMatch: "*" }), { abortSignal: s }), timeoutMs, signal);
      } catch (error) {
        if (error instanceof ImageJobError) throw error;
        // 412 或传输回包不明都只读回核验；绝不重试写入。
      }
      let observed: { bytes: Buffer; mime: string | undefined };
      try { observed = await get(key, bytes.length); }
      catch (error) {
        if (error instanceof ImageJobError && error.code === "image_storage_too_large")
          throw new ImageJobError("image_storage_conflict");
        if (error instanceof ImageJobError && (error.code === "image_storage_timeout" || error.code === "image_storage_aborted")) throw error;
        throw new ImageJobError("image_storage_unconfirmed");
      }
      if (observed.mime !== mime || !observed.bytes.equals(bytes)) throw new ImageJobError("image_storage_conflict");
    },
  };
}
