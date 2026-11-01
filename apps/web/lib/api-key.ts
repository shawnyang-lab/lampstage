import { createCipheriv, createDecipheriv, createHash, randomBytes } from "node:crypto";
import type { Prisma } from "@prisma/client";
import { prisma } from "@/lib/db";

const PREFIX = "lmp_live_";
const ENCRYPTION_ALGORITHM = "aes-256-gcm";
const NONCE_BYTES = 12;

function encryptionKey() {
  const configured = process.env.API_KEY_ENCRYPTION_SECRET?.trim();
  if (!configured) throw new Error("api_key_encryption_unconfigured");
  return createHash("sha256").update(configured).digest();
}

export function generateApiKey() {
  const secret = `${PREFIX}${randomBytes(32).toString("base64url")}`;
  return {
    secret,
    prefix: secret.slice(0, 16),
    hash: hashApiKey(secret),
  };
}

export function hashApiKey(secret: string) {
  return createHash("sha256").update(secret).digest("hex");
}

/** Encrypt the complete secret for the owning account's repeat-copy flow. */
export function encryptApiKey(secret: string) {
  const nonce = randomBytes(NONCE_BYTES);
  const cipher = createCipheriv(ENCRYPTION_ALGORITHM, encryptionKey(), nonce);
  const ciphertext = Buffer.concat([cipher.update(secret, "utf8"), cipher.final()]);
  const tag = cipher.getAuthTag();
  return [nonce, ciphertext, tag].map(value => value.toString("base64url")).join(".");
}

/**
 * 尝试加密保存密钥；未配置 API_KEY_ENCRYPTION_SECRET 时降级为 null（只保存哈希）。
 * 降级后密钥仍可正常鉴权，只是不能在账号页重复复制，配置后重置一次即可恢复。
 */
export function tryEncryptApiKey(secret: string): string | null {
  try {
    return encryptApiKey(secret);
  } catch (error) {
    console.warn("[api-key] 未能加密保存密钥，本次仅保存哈希", error instanceof Error ? error.message : "unknown");
    return null;
  }
}

/** 解密失败（无密文、密钥未配置或已更换）统一返回 null，不向客户端暴露原因细节。 */
export function tryDecryptApiKey(payload: string | null | undefined): string | null {
  if (!payload) return null;
  try {
    return decryptApiKey(payload);
  } catch (error) {
    console.warn("[api-key] 无法解密已保存的密钥", error instanceof Error ? error.message : "unknown");
    return null;
  }
}

/** 字段解析结果：absent = 请求未提供该字段；invalid = 提供了但不合法。 */
export type FieldResult<T> = { kind: "absent" } | { kind: "invalid" } | { kind: "value"; value: T };

/** 新的网页流程可要求持久加密副本，避免生成后才发现不能再次复制。 */
export function parseRepeatCopyRequirement(value: unknown): FieldResult<boolean> {
  if (value === undefined) return { kind: "absent" };
  return typeof value === "boolean" ? { kind: "value", value } : { kind: "invalid" };
}

export const API_KEY_ACTIVE_LIMIT = 10;
export const ACTIVE_LIMIT_REACHED = Symbol("api_key_active_limit_reached");

/**
 * 严格的“每账号最多 10 个启用中密钥”：锁住用户行后再计数并写入，
 * 同一用户的并发创建／启用会排队执行，不会超出上限。
 */
export async function withActiveKeySlot<T>(userId: string, write: (tx: Prisma.TransactionClient) => Promise<T>): Promise<T | typeof ACTIVE_LIMIT_REACHED> {
  return prisma.$transaction(async tx => {
    await tx.$queryRaw`SELECT id FROM "User" WHERE id = ${userId} FOR UPDATE`;
    const active = await tx.apiKey.count({ where: { user_id: userId, revoked_at: null } });
    if (active >= API_KEY_ACTIVE_LIMIT) return ACTIVE_LIMIT_REACHED;
    return write(tx);
  });
}
const USAGE_LIMIT_MAX = 1_000_000_000;

export function parseKeyName(value: unknown): FieldResult<string> {
  if (value === undefined) return { kind: "absent" };
  if (typeof value !== "string" || !value.trim()) return { kind: "invalid" };
  return { kind: "value", value: value.trim().slice(0, 80) };
}

/** 调用次数上限：null/空 表示不限；必须是 1 到 10 亿之间的整数。 */
export function parseUsageLimit(value: unknown): FieldResult<number | null> {
  if (value === undefined) return { kind: "absent" };
  if (value === null || value === "") return { kind: "value", value: null };
  if (typeof value !== "number" || !Number.isSafeInteger(value) || value < 1 || value > USAGE_LIMIT_MAX) return { kind: "invalid" };
  return { kind: "value", value };
}

/** Token 额度上限：null/空 表示不单独限制（仍受账户余额约束）；必须是 1 到 10 亿之间的整数。 */
export const parseCreditLimit = parseUsageLimit;

/** 有效期：null/空 表示永久有效；必须是未来时间。 */
export function parseExpiry(value: unknown): FieldResult<Date | null> {
  if (value === undefined) return { kind: "absent" };
  if (value === null || value === "") return { kind: "value", value: null };
  if (typeof value !== "string") return { kind: "invalid" };
  const date = new Date(value);
  if (!Number.isFinite(date.getTime()) || date <= new Date()) return { kind: "invalid" };
  return { kind: "value", value: date };
}

export function decryptApiKey(payload: string | null | undefined) {
  if (!payload) throw new Error("api_key_secret_unavailable");
  const [nonceText, ciphertextText, tagText] = payload.split(".");
  if (!nonceText || !ciphertextText || !tagText) throw new Error("api_key_secret_invalid");
  const decipher = createDecipheriv(ENCRYPTION_ALGORITHM, encryptionKey(), Buffer.from(nonceText, "base64url"));
  decipher.setAuthTag(Buffer.from(tagText, "base64url"));
  return Buffer.concat([decipher.update(Buffer.from(ciphertextText, "base64url")), decipher.final()]).toString("utf8");
}

function tokenFromRequest(request: Request) {
  const authorization = request.headers.get("authorization") || "";
  if (authorization.toLowerCase().startsWith("bearer ")) {
    return authorization.slice(7).trim();
  }
  return request.headers.get("x-api-key")?.trim() || "";
}

/** 鉴权失败原因。对调用方仍统一返回 HTTP 401，仅 error 字段区分，便于提示用户。 */
export type ApiKeyFailure = "invalid_api_key" | "api_key_disabled" | "api_key_expired" | "api_key_usage_limit_reached" | "auth_unavailable";

/** 带失败原因的 API Key 鉴权。成功时计一次调用。 */
export async function authenticateApiKeyDetailed(request: Request) {
  const token = tokenFromRequest(request);
  if (!token || !token.startsWith(PREFIX)) return { ok: false as const, reason: "invalid_api_key" as ApiKeyFailure };
  let key;
  try {
    key = await prisma.apiKey.findUnique({
      where: { key_hash: hashApiKey(token) },
      include: { user: true },
      // 鉴权结果会传给各业务路由，不携带加密后的密钥。
      omit: { secret_ciphertext: true },
    });
  } catch {
    // 凭据库不可用时不放行，也不把数据库诊断信息返回给调用方。
    return { ok: false as const, reason: "auth_unavailable" as ApiKeyFailure };
  }
  const now = new Date();
  if (!key) return { ok: false as const, reason: "invalid_api_key" as ApiKeyFailure };
  if (key.revoked_at) return { ok: false as const, reason: "api_key_disabled" as ApiKeyFailure };
  if (key.expires_at && key.expires_at <= now) return { ok: false as const, reason: "api_key_expired" as ApiKeyFailure };
  const usageLimit = key.usage_limit ?? null;
  if (usageLimit === null) {
    // 无调用上限：沿用原有行为，计数与最近使用时间异步写入，不让成功请求等待审计写入，
    // 也不因计数写入失败而拒绝已通过校验的请求。计数为尽力而为。
    void prisma.apiKey.update({
      where: { id: key.id },
      data: { usage_count: { increment: 1 }, last_used_at: now },
    }).catch(() => undefined);
    return { ok: true as const, key, user: key.user };
  }
  if (key.usage_count >= usageLimit) return { ok: false as const, reason: "api_key_usage_limit_reached" as ApiKeyFailure };
  // 有调用上限：用条件更新原子地“占用”一次额度，避免并发请求超出上限。
  const claimed = await prisma.apiKey.updateMany({
    where: {
      id: key.id,
      // 同时比对哈希：重置期间仍携带旧密钥的在途请求不会被计入或放行。
      key_hash: key.key_hash,
      revoked_at: null,
      ...(key.expires_at ? { expires_at: { gt: now } } : {}),
      usage_count: { lt: usageLimit },
    },
    data: { usage_count: { increment: 1 }, last_used_at: now },
  }).then(result => result.count, () => -1);
  if (claimed === -1) return { ok: false as const, reason: "auth_unavailable" as ApiKeyFailure };
  // 读取后到占用之间被并发请求用完、停用或重置：按次数用完处理（最常见情形）。
  if (claimed !== 1) return { ok: false as const, reason: "api_key_usage_limit_reached" as ApiKeyFailure };
  return { ok: true as const, key, user: key.user };
}

/** Authenticate a public API request without using the browser session cookie. */
export async function authenticateApiKey(request: Request) {
  const result = await authenticateApiKeyDetailed(request);
  return result.ok ? { key: result.key, user: result.user } : null;
}

export function publicApiKey(key: {
  id: string;
  name: string;
  key_prefix: string;
  created_at: Date;
  last_used_at: Date | null;
  revoked_at: Date | null;
  usage_count?: number;
  usage_limit?: number | null;
  credit_limit?: number | null;
  credits_used?: number;
  expires_at?: Date | null;
  secret_ciphertext?: string | null;
}) {
  const expired = Boolean(key.expires_at && key.expires_at <= new Date());
  const exhausted = key.usage_limit != null && (key.usage_count ?? 0) >= key.usage_limit;
  const copyState = !key.secret_ciphertext ? "not_stored"
    : process.env.API_KEY_ENCRYPTION_SECRET?.trim() ? "available" : "unavailable";
  return {
    id: key.id,
    name: key.name,
    prefix: key.key_prefix,
    created_at: key.created_at.toISOString(),
    last_used_at: key.last_used_at?.toISOString() ?? null,
    revoked_at: key.revoked_at?.toISOString() ?? null,
    usage_count: key.usage_count ?? 0,
    usage_limit: key.usage_limit ?? null,
    credit_limit: key.credit_limit ?? null,
    credits_used: key.credits_used ?? 0,
    expires_at: key.expires_at?.toISOString() ?? null,
    // 只告诉前端“能否重复复制”，密文本身永不下发。
    copyable: copyState === "available",
    copy_state: copyState,
    status: key.revoked_at ? "disabled" : expired ? "expired" : exhausted ? "exhausted" : "active",
  };
}
