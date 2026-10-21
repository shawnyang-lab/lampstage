/** 独立低层协议，不实现现有内核的 ModelClient。 */
export type DeepSeekModel = "deepseek-flash" | "deepseek-v4-pro";
export type JsonValue = null | boolean | number | string | JsonValue[] | { [key: string]: JsonValue };
export type JsonObject = { [key: string]: JsonValue };
export type TextMessage = Readonly<{ role: "system" | "user" | "assistant"; content: string }>;
export type Usage = Readonly<{
  source: "provider_reported";
  state: "complete" | "missing" | "invalid";
  inputTokens: number | null;
  outputTokens: number | null;
  totalTokens: number | null;
  cacheHitTokens: number | null;
  cacheMissTokens: number | null;
}>;
export type SampleCode = "invalid_configuration" | "invalid_messages" | "request_too_large"
  | "aborted" | "deadline_exceeded" | "credential_unavailable" | "credential_invalid"
  | "transport_failed" | "http_error" | "invalid_response" | "response_too_large"
  | "model_mismatch" | "invalid_choice" | "invalid_content" | "invalid_json" | "unsafe_response";
/** cleanupGraceMs 是注入端口的停止契约；超时仍等待实际结束，不能丢弃操作。 */
export type CleanupEvidence = "settled" | "grace_exceeded";
export type SampleSuccess = Readonly<{
  status: "response_received";
  json: JsonObject;
  usage: Usage;
  providerRequestId: string;
  model: DeepSeekModel;
  cleanup: CleanupEvidence;
}>;
export type SampleFailure = Readonly<{
  status: "not_submitted" | "unknown" | "response_received";
  code: SampleCode;
  usage?: Usage;
  cleanup: CleanupEvidence;
}>;
export type SampleResult = SampleSuccess | SampleFailure;
export type ModelTransport = (endpoint: string, request: Readonly<{
  method: "POST";
  headers: Readonly<{ "Content-Type": "application/json"; Authorization: string }>;
  body: string;
  signal: AbortSignal;
  redirect: "error";
  credentials: "omit";
  cache: "no-store";
}>) => Promise<Response>;
export interface SamplerOptions {
  transport: ModelTransport;
  credential: (signal: AbortSignal) => Promise<string>;
  endpoint: "https://api.deepseek.com/chat/completions";
  model: DeepSeekModel;
  maxRequestBytes: number;
  maxResponseBytes: number;
  timeoutMs: number;
  cleanupGraceMs: number;
  maxTokens: number;
}
export interface JsonSampler {
  sample(messages: readonly TextMessage[], options?: Readonly<{ signal?: AbortSignal }>): Promise<SampleResult>;
}
/** 公开的准备结果只承载账本所需元数据；正文与消息快照由采样器私有持有。 */
export type PreparedTextRequest = Readonly<{
  requestDigest: string;
  requestVersion: string;
  byteLength: number;
  provider: "deepseek";
  model: DeepSeekModel;
  maxTokens: number;
}>;
export interface PreparedJsonSampler extends JsonSampler {
  prepare(messages: readonly TextMessage[]): PreparedTextRequest;
  samplePrepared(prepared: PreparedTextRequest, options?: Readonly<{ signal?: AbortSignal }>): Promise<SampleResult>;
}
export type Projection = { ok: true; json: JsonObject; usage: Usage; providerRequestId: string; model: DeepSeekModel }
  | { ok: false; code: "invalid_response" | "model_mismatch" | "invalid_choice" | "invalid_content" | "invalid_json"; usage?: Usage };
