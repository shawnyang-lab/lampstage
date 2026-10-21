import { createHash } from "node:crypto";
import type { DeepSeekModel, PreparedTextRequest, TextMessage } from "./contracts";
import { ProtocolFailure, validateMessages } from "./validation";

export const DEEPSEEK_JSON_REQUEST_VERSION = "deepseek-json-v1";
const encoder = new TextEncoder();
type RequestConfig = Readonly<{ model: DeepSeekModel; maxTokens: number; maxRequestBytes: number }>;

/** 唯一序列化入口；准备结果只公开摘要，正文和验证后的消息留在闭包中。 */
export function createDeepSeekRequestCompiler(config: RequestConfig): Readonly<{
  prepare(messages: readonly TextMessage[]): PreparedTextRequest;
  bodyOf(prepared: PreparedTextRequest): string;
}> {
  const sealed = new WeakMap<PreparedTextRequest, Readonly<{ body: string; messages: readonly TextMessage[] }>>();
  return Object.freeze({
    prepare(messages: readonly TextMessage[]): PreparedTextRequest {
      const snapshot = validateMessages(messages);
      const body = JSON.stringify({ model: config.model, messages: snapshot, stream: false, response_format: { type: "json_object" }, thinking: { type: "disabled" }, max_tokens: config.maxTokens });
      const bytes = encoder.encode(body);
      if (bytes.byteLength > config.maxRequestBytes) throw new ProtocolFailure("request_too_large");
      const metadata: PreparedTextRequest = Object.freeze({
        requestDigest: createHash("sha256").update(bytes).digest("hex"),
        requestVersion: DEEPSEEK_JSON_REQUEST_VERSION,
        byteLength: bytes.byteLength,
        provider: "deepseek",
        model: config.model,
        maxTokens: config.maxTokens,
      });
      sealed.set(metadata, Object.freeze({ body, messages: snapshot }));
      return metadata;
    },
    bodyOf(prepared: PreparedTextRequest): string {
      const record = sealed.get(prepared);
      if (!record) throw new ProtocolFailure("invalid_messages");
      return record.body;
    },
  });
}
