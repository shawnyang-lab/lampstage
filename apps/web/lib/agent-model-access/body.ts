import { ModelAccessError, type AccessCode } from "./contracts";

const MAX_BODY_BYTES = 32 * 1024;
const MAX_EMPTY_CHUNKS = 64;
const JSON_MEDIA_TYPE = /^application\/json(?:\s*;\s*charset\s*=\s*utf-8)?\s*$/i;
const typedArrayByteLength = Object.getOwnPropertyDescriptor(Object.getPrototypeOf(Uint8Array.prototype), "byteLength")!.get!;

/** 只读取有界JSON对象；所有流和解码故障均转换为固定错误。 */
export async function readModelAccessBody(request: Request, signal: AbortSignal): Promise<Record<string, unknown>> {
  const ownErrors = new WeakSet<ModelAccessError>();
  const fixed = (code: AccessCode): ModelAccessError => {
    const error = new ModelAccessError(code);
    ownErrors.add(error);
    return error;
  };
  const body = request.body;
  let reader: ReadableStreamDefaultReader<Uint8Array> | undefined;
  try { reader = body?.getReader(); }
  catch { throw fixed("invalid_json"); }
  let cancellation: Promise<void> | undefined;
  let activeRead: Promise<ReadableStreamReadResult<Uint8Array>> | undefined;
  let abortResolve!: () => void;
  const aborted = new Promise<void>((resolve) => { abortResolve = resolve; });

  // 同一次取消只保留一个Promise，所有退出路径均等待底层cancel完成。
  const cancelOnce = (): Promise<void> => {
    if (!reader) return Promise.resolve();
    if (!cancellation) {
      try { cancellation = Promise.resolve(reader.cancel()).then(() => undefined, () => undefined); }
      catch { cancellation = Promise.resolve(); }
    }
    return cancellation;
  };
  const onAbort = (): void => {
    cancellation = cancelOnce();
    abortResolve();
  };

  signal.addEventListener("abort", onAbort, { once: true });
  if (signal.aborted) onAbort();

  try {
    if (signal.aborted) throw fixed("request_aborted");
    if (!JSON_MEDIA_TYPE.test(request.headers.get("content-type") ?? "")) {
      await cancelOnce();
      throw fixed("json_required");
    }
    if (!reader) throw fixed("invalid_json");

    const chunks: Uint8Array[] = [];
    let total = 0, emptyChunks = 0;
    while (true) {
      if (signal.aborted) throw fixed("request_aborted");
      activeRead = reader.read();
      const result = await Promise.race([
        activeRead,
        aborted.then(() => { throw fixed("request_aborted"); }),
      ]);
      activeRead = undefined;
      if (signal.aborted) throw fixed("request_aborted");
      if (result.done) break;
      if (!(result.value instanceof Uint8Array)) {
        await cancelOnce();
        throw fixed("invalid_json");
      }
      // 先检查真实长度，不能因单个超大chunk先产生无界副本。
      const length = typedArrayByteLength.call(result.value) as number;
      if (length === 0) {
        if (++emptyChunks > MAX_EMPTY_CHUNKS) {
          await cancelOnce();
          throw fixed("invalid_json");
        }
        continue;
      }
      if (length > MAX_BODY_BYTES - total) {
        await cancelOnce();
        throw fixed("body_too_large");
      }
      // 分配只使用已验证长度；拷贝防producer复用，源长度变化则由set安全拒绝。
      const chunk = new Uint8Array(length);
      chunk.set(result.value);
      total += length;
      chunks.push(chunk);
    }

    const bytes = new Uint8Array(total);
    let offset = 0;
    for (const chunk of chunks) { bytes.set(chunk, offset); offset += chunk.byteLength; }
    const parsed: unknown = JSON.parse(new TextDecoder("utf-8", { fatal: true }).decode(bytes));
    if (parsed === null || typeof parsed !== "object" || Array.isArray(parsed)) {
      throw fixed("invalid_json");
    }
    const safe: Record<string, unknown> = Object.create(null) as Record<string, unknown>;
    for (const key of Object.keys(parsed)) {
      const descriptor = Object.getOwnPropertyDescriptor(parsed, key);
      if (!descriptor || !("value" in descriptor)) throw fixed("invalid_json");
      Object.defineProperty(safe, key, { value: descriptor.value, enumerable: true, writable: true, configurable: true });
    }
    if (signal.aborted) throw fixed("request_aborted");
    return safe;
  } catch (error) {
    if (signal.aborted) {
      await cancelOnce();
      throw fixed("request_aborted");
    }
    if (!(error instanceof ModelAccessError) || !ownErrors.has(error) || error.code === "invalid_json") await cancelOnce();
    throw error instanceof ModelAccessError && ownErrors.has(error) ? error : fixed("invalid_json");
  } finally {
    if (cancellation) await cancellation;
    if (activeRead) await Promise.allSettled([activeRead]);
    signal.removeEventListener("abort", onAbort);
    reader?.releaseLock();
  }
}
