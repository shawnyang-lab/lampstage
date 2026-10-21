import type { PreparedJsonSampler, PreparedTextRequest, Projection, SampleCode, SampleResult, SamplerOptions, TextMessage } from "./contracts";
import { SampleLifetime } from "./lifecycle";
import { projectCompletion } from "./projection";
import { createDeepSeekRequestCompiler } from "./request";
import { ProtocolFailure, validateConfiguration, validateSignalOptions } from "./validation";

function warn(code: SampleCode) {
  try { console.warn("agent_model_sample_failed", code); } catch { /* 日志端口不能扩大失败或泄露异常。 */ }
}
function failure(status: "not_submitted" | "unknown" | "response_received", code: SampleCode): SampleResult {
  warn(code); return { status, code, cleanup: "settled" };
}

/** 检查解码后的字符串，不能用JSON序列化文本匹配而遗漏引号/反斜杠。 */
function echoesCredential(value: unknown, credential: string): boolean {
  if (typeof value === "string") return value.includes(credential);
  if (value === null || typeof value === "number" || typeof value === "boolean") return String(value).includes(credential);
  if (Array.isArray(value)) return value.some(item => echoesCredential(item, credential));
  if (value !== null && typeof value === "object") {
    return Object.entries(value).some(([key, item]) => key.includes(credential) || echoesCredential(item, credential));
  }
  return false;
}

function unsafeProjection(projection: Projection, credential: string): boolean {
  if (projection.usage && echoesCredential(projection.usage, credential)) return true;
  return projection.ok && (projection.providerRequestId.includes(credential) || projection.model.includes(credential)
    || echoesCredential(projection.json, credential));
}

/** 只有显式注入的端口可执行 I/O；本模块不引用 fetch、SDK 或环境变量。 */
export function createDeepSeekJsonSampler(configuration: SamplerOptions): PreparedJsonSampler {
  const config = validateConfiguration(configuration);
  const compiler = config ? createDeepSeekRequestCompiler(config) : null;
  let sampler: PreparedJsonSampler;
  sampler = Object.freeze({
    async sample(messages: readonly TextMessage[], options?: Readonly<{ signal?: AbortSignal }>): Promise<SampleResult> {
      let prepared: PreparedTextRequest;
      try { prepared = sampler.prepare(messages); }
      catch (error) { return failure("not_submitted", error instanceof ProtocolFailure ? error.code : "invalid_messages"); }
      return sampler.samplePrepared(prepared, options);
    },
    prepare(messages: readonly TextMessage[]): PreparedTextRequest {
      if (!compiler) throw new ProtocolFailure("invalid_configuration");
      return compiler.prepare(messages);
    },
    async samplePrepared(prepared: PreparedTextRequest, options?: Readonly<{ signal?: AbortSignal }>): Promise<SampleResult> {
      if (!config || !compiler) return failure("not_submitted", "invalid_configuration");
      let signal: AbortSignal | undefined, body: string;
      try {
        signal = validateSignalOptions(options);
        body = compiler.bodyOf(prepared);
        if (signal?.aborted) return failure("not_submitted", "aborted");
      } catch (error) { return failure("not_submitted", error instanceof ProtocolFailure ? error.code : "invalid_messages"); }

      const lifetime = new SampleLifetime(config.timeoutMs, signal);
      let evidence: "not_submitted" | "unknown" | "response_received" = "not_submitted";
      let code: SampleCode = "invalid_response", projection: Projection | null = null;
      let reader: ReadableStreamDefaultReader<Uint8Array> | null = null;
      let received: Response | null = null;
      let credential: string | null = null;
      let cancellation: Promise<unknown> | null = null;
      const cancelBody = (response: Response) => {
        if (!cancellation) cancellation = lifetime.track(() => response.body?.cancel());
        return cancellation;
      };
      try {
        lifetime.check();
        credential = await lifetime.wait(lifetime.track(() => config.credential(lifetime.controller.signal)), "credential_unavailable");
        lifetime.check();
        if (typeof credential !== "string" || !/^[\x21-\x7e]{1,4096}$/.test(credential)) throw new ProtocolFailure("credential_invalid");
        const request = Object.freeze({ method: "POST" as const, headers: Object.freeze({ "Content-Type": "application/json" as const, Authorization: `Bearer ${credential}` }), body, signal: lifetime.controller.signal, redirect: "error" as const, credentials: "omit" as const, cache: "no-store" as const });
        lifetime.check();
        // 从这一行起，即使端口同步抛出也不能声称从未发出。
        evidence = "unknown";
        const transport = lifetime.track(() => config.transport(config.endpoint, request)).then(async response => {
          if (!(response instanceof Response)) throw new ProtocolFailure("invalid_response");
          evidence = "response_received"; received = response;
          if (lifetime.isStopped) await cancelBody(response);
          return response;
        });
        // 追踪上面的晚回处理本身，确保其取消逻辑也纳入实际清理。
        const response = await lifetime.wait(lifetime.track(() => transport), "transport_failed");
        lifetime.check();
        if (response.redirected || (response.url && response.url !== config.endpoint)) throw new ProtocolFailure("invalid_response");
        if (response.status !== 200) throw new ProtocolFailure("http_error");
        if (!/^application\/json(?:\s*;\s*charset=utf-8)?\s*$/i.test(response.headers.get("Content-Type") ?? "") || !response.body) throw new ProtocolFailure("invalid_response");
        reader = response.body.getReader();
        const chunks: Uint8Array[] = []; let size = 0;
        while (true) {
          lifetime.check();
          const item = await lifetime.wait(lifetime.track(() => reader!.read()), "invalid_response");
          lifetime.check();
          if (item.done) break;
          if (!(item.value instanceof Uint8Array)) throw new ProtocolFailure("invalid_response");
          size += item.value.byteLength;
          if (size > config.maxResponseBytes) throw new ProtocolFailure("response_too_large");
          chunks.push(new Uint8Array(item.value));
        }
        lifetime.check();
        const bytes = new Uint8Array(size); let offset = 0;
        for (const chunk of chunks) { bytes.set(chunk, offset); offset += chunk.length; }
        let value: unknown;
        try { value = JSON.parse(new TextDecoder("utf-8", { fatal: true, ignoreBOM: true }).decode(bytes)); }
        catch { throw new ProtocolFailure("invalid_response"); }
        lifetime.check();
        projection = projectCompletion(value, config.model);
        if (unsafeProjection(projection, credential)) {
          projection = null; code = "unsafe_response";
        }
        lifetime.check();
        if (projection && !projection.ok) code = projection.code;
      } catch (error) {
        code = lifetime.reason ?? (error instanceof ProtocolFailure ? error.code : "invalid_response");
        projection = null;
      }
      credential = null;
      const cleanup = await lifetime.cleanup(config.cleanupGraceMs, reader ? () => reader!.cancel() : received ? () => cancelBody(received!) : undefined);
      try { reader?.releaseLock(); } catch { /* 已等待读与取消实际 settle；不暴露端口异常。 */ }
      if (projection?.ok) return { status: "response_received", json: projection.json, usage: projection.usage, providerRequestId: projection.providerRequestId, model: projection.model, cleanup };
      // cleanup 可能取得晚回 Response，返回状态依据实际证据重新读取。
      warn(code);
      return { status: evidence, code, ...(projection && !projection.ok && projection.usage ? { usage: projection.usage } : {}), cleanup };
    },
  });
  return sampler;
}
