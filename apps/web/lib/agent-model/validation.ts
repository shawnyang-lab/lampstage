import type { SamplerOptions, SampleCode, TextMessage } from "./contracts";

export class ProtocolFailure extends Error {
  constructor(readonly code: SampleCode) { super(code); this.name = "ProtocolFailure"; }
}
const reject = (code: SampleCode): never => { throw new ProtocolFailure(code); };
const owns = (object: object, key: string) => Object.prototype.hasOwnProperty.call(object, key);

/** 仅允许自有数据字段；检查描述符时不求值 getter。 */
function dataRecord(value: unknown, allowed: readonly string[]): Record<string, unknown> {
  if (!value || typeof value !== "object" || Array.isArray(value)) throw new Error("invalid_data");
  const prototype: unknown = Object.getPrototypeOf(value);
  if (prototype !== Object.prototype && prototype !== null) throw new Error("invalid_data");
  const result: Record<string, unknown> = {};
  for (const key of Reflect.ownKeys(value)) {
    if (typeof key !== "string" || !allowed.includes(key)) throw new Error("invalid_data");
    const descriptor = Object.getOwnPropertyDescriptor(value, key);
    if (!descriptor || !("value" in descriptor) || !descriptor.enumerable) throw new Error("invalid_data");
    Object.defineProperty(result, key, { value: descriptor.value, enumerable: true });
  }
  return result;
}
const positive = (value: unknown, maximum: number): value is number => typeof value === "number" && Number.isSafeInteger(value) && value > 0 && value <= maximum;

/** 显式配置只作本地复制与校验；导入、构造均不获取凭据。 */
export function validateConfiguration(value: unknown): Readonly<SamplerOptions> | null {
  try {
    const keys = ["transport", "credential", "endpoint", "model", "maxRequestBytes", "maxResponseBytes", "timeoutMs", "cleanupGraceMs", "maxTokens"] as const;
    const row = dataRecord(value, keys);
    if (keys.some(key => !owns(row, key)) || typeof row.transport !== "function" || typeof row.credential !== "function"
      || row.endpoint !== "https://api.deepseek.com/chat/completions"
      || (row.model !== "deepseek-flash" && row.model !== "deepseek-v4-pro")
      || !positive(row.maxRequestBytes, 4 * 1024 * 1024) || !positive(row.maxResponseBytes, 4 * 1024 * 1024)
      || !positive(row.timeoutMs, 120_000) || !positive(row.cleanupGraceMs, 30_000) || !positive(row.maxTokens, 393_216)) return null;
    return Object.freeze({ ...row }) as unknown as Readonly<SamplerOptions>;
  } catch { return null; }
}

export function validateSignalOptions(value: unknown): AbortSignal | undefined {
  try {
    if (value === undefined) return undefined;
    const row = dataRecord(value, ["signal"]);
    if (row.signal === undefined) return undefined;
    if (!(row.signal instanceof AbortSignal)) return reject("invalid_messages");
    // 读取原生 signal 的状态也属于本地校验。
    void row.signal.aborted;
    return row.signal;
  } catch { return reject("invalid_messages"); }
}

export function validateMessages(value: unknown): readonly TextMessage[] {
  try {
    if (!Array.isArray(value) || Object.getPrototypeOf(value) !== Array.prototype || value.length < 1 || value.length > 64) return reject("invalid_messages");
    const keys = Reflect.ownKeys(value);
    if (keys.length !== value.length + 1 || keys.some(key => typeof key !== "string" || (key !== "length" && !/^(0|[1-9]\d*)$/.test(key)))) return reject("invalid_messages");
    const result: TextMessage[] = [];
    for (let index = 0; index < value.length; index++) {
      const descriptor = Object.getOwnPropertyDescriptor(value, String(index));
      if (!descriptor || !("value" in descriptor)) return reject("invalid_messages");
      const row = dataRecord(descriptor.value, ["role", "content"]);
      if ((row.role !== "system" && row.role !== "user" && row.role !== "assistant") || typeof row.content !== "string"
        || !row.content.trim() || row.content.length > 32_000 || !row.content.isWellFormed()
        || /[\x00-\x08\x0b\x0c\x0e-\x1f\x7f]/.test(row.content)
        || /data:(?:image|application|audio|video)\//i.test(row.content) || /!\[[^\]]*\]\(/.test(row.content)
        || /^(?:https?:)?\/\/\S+$/i.test(row.content.trim())) return reject("invalid_messages");
      result.push(Object.freeze({ role: row.role, content: row.content }));
    }
    const jsonInstruction = result.some(message => message.role === "system" && /\bjson\b/i.test(message.content)
      && /\b(?:return|respond|output|generate|produce)\b|返回|输出|生成/i.test(message.content));
    if (!jsonInstruction) return reject("invalid_messages");
    return Object.freeze(result);
  } catch { return reject("invalid_messages"); }
}
