import { createCipheriv, createDecipheriv, createHash, randomBytes } from "node:crypto";

function encryptionKey(env: Partial<NodeJS.ProcessEnv>) {
  const secret = env.API_KEY_ENCRYPTION_SECRET?.trim();
  if (!secret) throw new Error("credential_encryption_unconfigured");
  return createHash("sha256").update(`account-pool:${secret}`).digest();
}

/** 密文仅在服务端存储；每次写入使用独立随机 nonce。 */
export function encryptPoolCredential(value: string, env: Partial<NodeJS.ProcessEnv> = process.env): string {
  const nonce = randomBytes(12), cipher = createCipheriv("aes-256-gcm", encryptionKey(env), nonce);
  const bytes = Buffer.concat([cipher.update(value, "utf8"), cipher.final()]);
  return [nonce, bytes, cipher.getAuthTag()].map(part => part.toString("base64url")).join(".");
}

/** 同时兼容旧环境引用；解密失败关闭该凭据，绝不记录密文或明文。 */
export function resolvePoolCredential(row: { credential_ref: string | null; secret_ciphertext?: string | null }, env: Partial<NodeJS.ProcessEnv> = process.env): string | null {
  try {
    if (!row.secret_ciphertext) return row.credential_ref ? env[row.credential_ref]?.trim() || null : null;
    const parts = row.secret_ciphertext.split(".");
    if (parts.length !== 3) return null;
    const [nonce, bytes, tag] = parts.map(part => Buffer.from(part, "base64url"));
    const cipher = createDecipheriv("aes-256-gcm", encryptionKey(env), nonce);
    cipher.setAuthTag(tag);
    return Buffer.concat([cipher.update(bytes), cipher.final()]).toString("utf8") || null;
  } catch { return null; }
}
