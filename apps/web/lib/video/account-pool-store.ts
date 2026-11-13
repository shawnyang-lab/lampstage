/**
 * S2 号池持久层：账号登记、状态读取与健康变更。
 *
 * 凭据支持旧环境引用和原生加密字段，任何响应都不得直接序列化数据库账号行。
 * 选中账号时的并发判定必须在事务里做（见 selectAndBindAccount）。
 */
import { Prisma, type PrismaClient, type VideoPermitAccount } from "@prisma/client";
import { cooldownMs, selectPoolAccount, skipReason, type VideoPoolAccount, type VideoPoolCapability, type VideoPoolHealth } from "./account-pool";
import { CREDENTIAL_REF_PREFIX, ACCOUNT_TYPES, PROVIDER_OPTIONS } from "./account-pool-constants";
import { randomBytes } from "node:crypto";
import { encryptPoolCredential, resolvePoolCredential } from "./pool-credentials";

export type PoolDb = Pick<PrismaClient, "videoPermitAccount" | "videoPermit" | "videoAccountAudit" | "$transaction">;
/** 只允许数据库写入；绑定与名额必须一起提交或回滚，不得在回调里做网络/文件 IO。 */
export interface PoolBindingHooks {
  credentialConfigured(ref: string): boolean;
  beforeBind?(tx: Prisma.TransactionClient, accountId: string): Promise<void>;
  backendIdForAccount?(accountId: string): string;
  onBound(tx: Prisma.TransactionClient, account: VideoPermitAccount, existing: boolean): Promise<void>;
}
const HEALTHS: readonly VideoPoolHealth[] = ["ok", "quarantined", "insufficient_funds", "cooling", "auth_failed"];
const CAPABILITIES: readonly VideoPoolCapability[] = ["single_call", "original_images", "sixref", "multi_reference", "image_generation", "image_edit"];

export class AccountPoolError extends Error {
  constructor(readonly code: string) { super(code); this.name = "AccountPoolError"; }
}
export function poolFail(code: string): never { throw new AccountPoolError(code); }

/** 环境变量名白名单：只允许登记 RUNNINGHUB_API_KEY_* 形式的名字，绝不接受密钥值。 */
export function validCredentialRef(value: string, provider = "runninghub"): boolean {
  const prefix = PROVIDER_OPTIONS.find(option => option.value === provider)?.keyPrefix ?? CREDENTIAL_REF_PREFIX;
  return new RegExp(`^${prefix}[A-Za-z0-9_]{1,64}$`).test(value);
}
export function validAccountId(value: string): boolean {
  return /^[a-zA-Z0-9][a-zA-Z0-9._-]{1,63}$/.test(value);
}
export function validCapabilities(value: readonly string[]): VideoPoolCapability[] {
  const out: VideoPoolCapability[] = [];
  for (const item of value) {
    if (!CAPABILITIES.includes(item as VideoPoolCapability)) poolFail("invalid_capability");
    if (!out.includes(item as VideoPoolCapability)) out.push(item as VideoPoolCapability);
  }
  return out;
}

export interface UpsertAccountInput {
  id: string;
  mode?: "create" | "update";
  accountType?: string;
  provider?: string;
  label?: string | null;
  credentialRef?: string | null;
  apiKey?: string;
  apiBaseUrl?: string | null;
  model?: string | null;
  maxConcurrency?: number;
  enabled?: boolean;
  capabilities?: string[];
  weight?: number;
}

/** 登记或更新账号，原生密钥仅以密文写入。 */
export async function upsertPoolAccount(input: UpsertAccountInput, db: PoolDb): Promise<VideoPermitAccount> {
  if (!validAccountId(input.id)) poolFail("invalid_account_id");
  const accountType = input.accountType ?? "video";
  if (!ACCOUNT_TYPES.includes(accountType as typeof ACCOUNT_TYPES[number])) poolFail("invalid_account_type");
  const provider = input.provider ?? "runninghub";
  const providerMeta = PROVIDER_OPTIONS.find(option => option.value === provider);
  if (!providerMeta || providerMeta.type !== accountType) poolFail("invalid_provider");
  if (input.credentialRef && !validCredentialRef(input.credentialRef, provider)) poolFail("invalid_credential_ref");
  const maxConcurrency = input.maxConcurrency ?? 5;
  if (!Number.isSafeInteger(maxConcurrency) || maxConcurrency < 0 || maxConcurrency > 100) poolFail("invalid_concurrency");
  const weight = input.weight ?? 100;
  if (!Number.isSafeInteger(weight) || weight < 1 || weight > 1000) poolFail("invalid_weight");
  const capabilities = validCapabilities(input.capabilities ?? []);
  if (capabilities.some(c => c.startsWith("image_") !== (accountType === "image"))) poolFail("invalid_capability");
  if (provider === "runninghub" && maxConcurrency > 5) poolFail("invalid_concurrency");
  const apiBaseUrl = input.apiBaseUrl?.replace(/\/+$/, "") || providerMeta.baseUrl;
  let parsed: URL;
  try { parsed = new URL(apiBaseUrl); } catch { return poolFail("invalid_api_base_url"); }
  if (parsed.protocol !== "https:" || parsed.username || parsed.password || parsed.search || parsed.hash ||
    !parsed.hostname.includes(".") || /^(localhost|127\.|10\.|192\.168\.|169\.254\.|172\.(1[6-9]|2\d|3[01])\.)/.test(parsed.hostname)) poolFail("invalid_api_base_url");
  // 视频采用已验证的 RunningHub 工作流，不接受会被运行时忽略的自定义应用。
  if (provider === "runninghub" && (apiBaseUrl !== providerMeta.baseUrl || input.model?.trim())) poolFail("unsupported_video_endpoint");
  const model = input.model?.trim() || null;
  if (model && !/^[A-Za-z0-9._:/-]{1,120}$/.test(model)) poolFail("invalid_model");
  if (provider === "openai" && !model) poolFail("model_required");
  if (provider === "openlux" && model && !["nano_banana_21", "image_25", "gemini-nano-banana-2.1", "gpt-image-2-c"].includes(model)) poolFail("invalid_model");
  const apiKey = input.apiKey?.trim();
  if (apiKey && (apiKey.length < 8 || apiKey.length > 4096 || /\s/.test(apiKey))) poolFail("invalid_api_key");
  let secretCiphertext: string | undefined;
  if (apiKey) {
    try { secretCiphertext = encryptPoolCredential(apiKey); }
    catch { return poolFail("credential_encryption_unconfigured"); }
  }
  return db.$transaction(async tx => {
    await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${input.id}))`;
    await tx.$queryRaw`SELECT id FROM "VideoPermitAccount" WHERE id = ${input.id} FOR UPDATE`;
    const existing = await tx.videoPermitAccount.findUnique({ where: { id: input.id } });
    if (existing?.deleted_at) poolFail("account_deleted");
    if (input.mode === "create" && existing) poolFail("account_exists");
    if (input.mode === "update" && !existing) poolFail("account_not_found");
    if (existing && ((existing.account_type ?? "video") !== accountType || existing.provider !== provider)) poolFail("account_type_locked");
    const credentialRef = apiKey ? `${providerMeta.keyPrefix}POOL_${randomBytes(12).toString("hex").toUpperCase()}`
      : input.credentialRef || existing?.credential_ref || null;
    const changed = existing && (Boolean(apiKey) || credentialRef !== existing.credential_ref ||
      apiBaseUrl !== (existing.api_base_url || providerMeta.baseUrl) || model !== existing.model);
    if (changed && await tx.videoPermit.count({ where: { account_id: input.id, status: { in: ["active", "unknown"] } } })) poolFail("account_in_use");
    if (input.enabled && !apiKey && !resolvePoolCredential({ credential_ref: credentialRef,
      secret_ciphertext: credentialRef === existing?.credential_ref ? existing.secret_ciphertext : null })) poolFail("credential_required");
    return tx.videoPermitAccount.upsert({
    where: { id: input.id },
    create: { id: input.id, account_type: accountType, provider, label: input.label ?? null,
      credential_ref: credentialRef, secret_ciphertext: secretCiphertext ?? null, api_base_url: apiBaseUrl, model, max_concurrency: maxConcurrency,
      enabled: input.enabled ?? false, health: "ok", weight, capabilities },
    update: { account_type: accountType, provider, label: input.label, credential_ref: credentialRef,
      ...(secretCiphertext ? { secret_ciphertext: secretCiphertext } : credentialRef !== existing?.credential_ref ? { secret_ciphertext: null } : {}), api_base_url: apiBaseUrl, model,
      max_concurrency: maxConcurrency, enabled: input.enabled, weight, capabilities },
    });
  });
}

/** 读取账号及其当前名额占用；unknown 名额单独统计。 */
export async function listPoolAccounts(db: PoolDb): Promise<(VideoPermitAccount & { activePermits: number; unknownPermits: number })[]> {
  const accounts = await db.videoPermitAccount.findMany({ where: { deleted_at: null }, orderBy: { id: "asc" } });
  if (!accounts.length) return [];
  const permits = await db.videoPermit.findMany({
    where: { account_id: { in: accounts.map(a => a.id) }, status: { in: ["active", "unknown"] } },
    select: { account_id: true, status: true },
  });
  return accounts.map(account => ({
    ...account,
    activePermits: permits.filter(p => p.account_id === account.id && p.status === "active").length,
    unknownPermits: permits.filter(p => p.account_id === account.id && p.status === "unknown").length,
  }));
}

export function toPoolAccount(row: VideoPermitAccount & { activePermits: number; unknownPermits: number }): VideoPoolAccount {
  return {
    id: row.id,
    deletedAt: row.deleted_at,
    accountType: row.account_type,
    provider: row.provider,
    label: row.label,
    credentialRef: row.credential_ref,
    credentialConfigured: Boolean(resolvePoolCredential(row)),
    apiBaseUrl: row.api_base_url,
    model: row.model,
    enabled: row.enabled,
    health: (HEALTHS.includes(row.health as VideoPoolHealth) ? row.health : "quarantined") as VideoPoolHealth,
    cooldownUntil: row.cooldown_until,
    maxConcurrency: row.max_concurrency,
    weight: row.weight,
    capabilities: row.capabilities as VideoPoolCapability[],
    activePermits: row.activePermits,
    unknownPermits: row.unknownPermits,
    lastErrorAt: row.last_error_at,
  };
}

/**
 * 读取池快照（供后台页面与调度使用）。
 * capability 为空时按"该账号至少支持一种能力"判定可用性，避免只配了 sixref
 * 的账号在后台被误显示为不可用。
 */
export async function poolSnapshot(db: PoolDb, now: Date = new Date(), capability?: VideoPoolCapability): Promise<{
  accounts: (VideoPoolAccount & { free: number; usable: boolean; skipReason: string | null })[];
  totalFree: number;
  usableCount: number;
}> {
  const rows = await listPoolAccounts(db);
  const accounts = rows.map(row => {
    const account = toPoolAccount(row);
    const reason = capability ? skipReason(account, capability, now)
      : skipReasonIgnoringCapability(account, now);
    return { ...account, free: Math.max(0, account.maxConcurrency - account.activePermits), usable: reason === null, skipReason: reason };
  });
  return { accounts, totalFree: accounts.reduce((n, a) => n + (a.usable ? a.free : 0), 0), usableCount: accounts.filter(a => a.usable).length };
}

/** 与 skipReason 相同，但不检查能力标签（后台总览用）。 */
function skipReasonIgnoringCapability(account: VideoPoolAccount, now: Date): string | null {
  if (!account.enabled) return "disabled";
  if (account.health !== "ok") return "health_not_ok";
  if (account.cooldownUntil && account.cooldownUntil.getTime() > now.getTime()) return "cooling";
  if (!account.credentialRef || account.credentialConfigured === false) return "credential_missing";
  if (!account.capabilities.length) return "capability_missing";
  if (account.unknownPermits > 0) return "unresolved_permit";
  if (account.maxConcurrency <= 0 || account.activePermits >= account.maxConcurrency) return "no_free_slot";
  return null;
}

/**
 * 在事务中选号并占用一个名额。
 *
 * 并发安全的关键：判定与写入必须在**同一个**事务里，并且判定前必须先锁住账号行。
 * 只读一遍候选账号再写（先 count 后 create）会超卖——两个事务可以同时读到
 * "active=1 < 上限 2"，然后各写一条 active 名额，第三个并发请求又看到 active=2 也通过，
 * 于是实际占用超过上限。真实验证：上限 2 的账号被并发塞进 10 个名额。
 *
 * 死锁安全：每个事务**只锁一个**账号（SPEC §3.2 第 4 条"不要同时锁多个账号"）。
 * 一个事务内依次锁 A 再锁 B，可能和另一个事务锁 B 再锁 A 撞成死锁；
 * 而"选一个 → 锁它 → 在锁内复核 → 不合格就整体回滚并换下一个重试"
 * 让任何时刻一个事务只持有一把账号锁，因此不会死锁。
 */
export async function selectAndBindAccount(
  jobId: string,
  attemptId: string,
  segmentIndex: number,
  capability: VideoPoolCapability,
  db: PoolDb,
  options: { maxCoins: number; reservedCoins?: number | null; backendId?: string; exclude?: ReadonlySet<string>; onlyAccountId?: string; rotation?: number; now?: Date; binding?: PoolBindingHooks } ,
): Promise<{ accountId: string; reason: string }> {
  const now = options.now ?? new Date();
  const exclude = options.exclude ?? new Set();

  // 候选顺序：先按快照排（剩余名额多 → 权重 → id），排不进的也留作后备，
  // 因为快照可能过时（别人刚释放了名额）。
  let snapshot = await readPoolSnapshot(db, now);
  if (!snapshot.accounts.length) poolFail("no_account");
  if (options.binding?.beforeBind) {
    // 不等失效账号再次被选中才隔离；每个事务仍然只锁一个账号。
    for (const account of snapshot.accounts) await db.$transaction(async tx => {
      await tx.$queryRaw`SELECT id FROM "VideoPermitAccount" WHERE id = ${account.id} FOR UPDATE`;
      await options.binding!.beforeBind!(tx, account.id);
    });
    snapshot = await readPoolSnapshot(db, now);
  }

  // 有未核清名额的账号一律先隔离（SPEC §3.2 第 6 条），不等它被选中才处理——
  // 否则它可能一直躺在池里被后台显示为"可用"。
  if (await quarantineAccountsWithUnresolvedPermits(db, snapshot.accounts)) {
    snapshot = await readPoolSnapshot(db, now);
  }

  const ranked = selectPoolAccount(snapshot.accounts, capability, now, exclude, options.rotation ?? 0);
  const preferred = ranked ? [ranked.account.id] : [];
  const rest = snapshot.accounts.map(a => a.id).filter(id => !preferred.includes(id) && !exclude.has(id));
  const candidates = [...preferred.filter(id => !exclude.has(id)), ...rest]
    .filter(id => !options.onlyAccountId || id === options.onlyAccountId);

  let sawUsableAccount = false;
  for (let index = 0; index < candidates.length; index++) {
    const accountId = candidates[index];
    const outcome = await db.$transaction(async tx => {
      const existing = await tx.videoPermit.findUnique({ where: { attempt_id: attemptId } });
      if (existing) {
        if (existing.status === "active") {
          if ((options.onlyAccountId && existing.account_id !== options.onlyAccountId) || exclude.has(existing.account_id) ||
            existing.job_id !== jobId || existing.segment_index !== segmentIndex ||
            (options.backendId && existing.backend_id !== options.backendId)) poolFail("attempt_conflict");
          if (options.binding) {
            await tx.$queryRaw`SELECT id FROM "VideoPermitAccount" WHERE id = ${existing.account_id} FOR UPDATE`;
            const boundAccount = await tx.videoPermitAccount.findUniqueOrThrow({ where: { id: existing.account_id } });
            await options.binding.onBound(tx, boundAccount, true);
          }
          return { kind: "acquired" as const, accountId: existing.account_id, reason: "already_acquired" };
        }
        poolFail("attempt_conflict");
      }
      // 只锁这一个账号行。
      const locked = await tx.$queryRaw<{ id: string }[]>`
        SELECT id FROM "VideoPermitAccount" WHERE id = ${accountId} FOR UPDATE`;
      if (locked.length !== 1) return { kind: "retry" as const };
      await options.binding?.beforeBind?.(tx, accountId);
      const fresh = await tx.videoPermitAccount.findUnique({ where: { id: accountId } });
      if (!fresh) return { kind: "retry" as const };
      if (options.binding && (!fresh.credential_ref || !validCredentialRef(fresh.credential_ref) ||
        !options.binding.credentialConfigured(fresh.credential_ref))) return { kind: "unusable" as const };
      // 在锁内重新统计：这是唯一的判据，快照不算数。
      const counts = await tx.videoPermit.groupBy({
        by: ["account_id", "status"],
        where: { account_id: accountId, status: { in: ["active", "unknown"] } },
        _count: { _all: true },
      });
      const activePermits = counts.find(c => c.account_id === accountId && c.status === "active")?._count._all ?? 0;
      const unknownPermits = counts.find(c => c.account_id === accountId && c.status === "unknown")?._count._all ?? 0;
      const account = toPoolAccount({ ...fresh, activePermits, unknownPermits });
      const reason = skipReason(account, capability, now);
      if (reason) {
        // 满了算"池里有号但都忙"；其他原因（含锁内才发现的未核清名额）都算不可用。
        // 未核清名额的隔离已在选号前统一处理，这里不重复写审计。
        if (reason === "no_free_slot") return { kind: "full" as const };
        return { kind: "unusable" as const };
      }
      await tx.videoPermitAccount.update({ where: { id: accountId }, data: { lock_version: { increment: 1 } } });
      await tx.videoPermit.create({ data: { attempt_id: attemptId, account_id: accountId, job_id: jobId,
        segment_index: segmentIndex, max_coins: options.maxCoins,
        reserved_coins: options.reservedCoins ?? null, status: "active",
        ...((options.binding?.backendIdForAccount?.(accountId) ?? options.backendId) ? { backend_id: options.binding?.backendIdForAccount?.(accountId) ?? options.backendId } : {}) } });
      await options.binding?.onBound(tx, fresh, false);
      return { kind: "acquired" as const, accountId, reason: `least_loaded(capacity=${account.maxConcurrency},active=${activePermits})` };
    }, { maxWait: 10_000, timeout: 20_000 });

    if (outcome.kind === "acquired") {
      return { accountId: outcome.accountId, reason: outcome.reason };
    }
    if (outcome.kind === "full") sawUsableAccount = true;
    if (outcome.kind === "retry") continue;
  }
  // 池里有账号但都满了 → pool_busy；一个可用账号都没有 → pool_unavailable。
  poolFail(sawUsableAccount ? "pool_busy" : "pool_unavailable");
}

/** 读一份池快照（不加锁，仅用于排序与展示）。 */
async function readPoolSnapshot(db: PoolDb, now: Date) {
  const rows = await listPoolAccounts(db);
  // 视频选号只允许视频账号进入候选集；图片账号共用展示池，但不会被视频任务误选。
  return { accounts: rows.filter(row => !row.account_type || row.account_type === "video").map(row => toPoolAccount(row)), now };
}

/**
 * 把"有未核清名额"的账号置为隔离。
 *
 * 上游状态不明时，这个账号可能还在烧钱，不能再接新任务。人工核清后由
 * restoreAccountHealth 恢复。这里只在健康状态还不是 quarantined 时才写，
 * 避免每次选号都产生一条审计。
 */
async function quarantineAccountsWithUnresolvedPermits(db: PoolDb, accounts: VideoPoolAccount[]): Promise<boolean> {
  const pending = accounts.filter(a => a.unknownPermits > 0 && a.health !== "quarantined");
  if (!pending.length) return false;
  await db.$transaction(async tx => {
    for (const account of pending) {
      await tx.videoPermitAccount.update({ where: { id: account.id },
        data: { health: "quarantined", last_error_code: "unresolved_permit", last_error_at: new Date() } });
      await tx.videoAccountAudit.create({ data: { account_id: account.id, action: "health:quarantined",
        detail: "存在未核清名额，自动隔离", actor: "system" } });
    }
  });
  return true;
}

export type PooledPermitRequest = {
  /** `${jobId}:${segmentIndex}:${attempt}`；恢复时必须复用同一个值。 */
  attemptId: string;
  jobId: string;
  segmentIndex: number;
  capability: VideoPoolCapability;
  reservedCoins?: number | null;
  maxCoins: number;
  backendId?: string;
  exclude?: ReadonlySet<string>;
  onlyAccountId?: string;
  rotation?: number;
};

export type PooledPermitResult =
  | { acquired: true; accountId: string; alreadyAcquired: boolean; reason: string }
  | { acquired: false; reason: "pool_busy" | "pool_unavailable" };

/**
 * 号池选号入口（SPEC §3.2）。
 *
 * 与 selectAndBindAccount 的区别：这里不抛异常，把"池满"和"池不可用"作为正常返回值，
 * 便于调用方把任务退回排队（pool_busy）或告警（pool_unavailable）。
 */
export async function acquirePooledPermit(
  request: PooledPermitRequest,
  db: PoolDb,
  binding?: PoolBindingHooks,
): Promise<PooledPermitResult> {
  if (!request.attemptId.trim() || !request.jobId.trim()) poolFail("bad_request");
  try {
    const bound = await selectAndBindAccount(request.jobId, request.attemptId, request.segmentIndex,
      request.capability, db, {
        maxCoins: request.maxCoins, reservedCoins: request.reservedCoins ?? null,
        ...(request.backendId ? { backendId: request.backendId } : {}),
        ...(request.exclude ? { exclude: request.exclude } : {}),
        ...(request.onlyAccountId ? { onlyAccountId: request.onlyAccountId } : {}),
        ...(request.rotation === undefined ? {} : { rotation: request.rotation }),
        ...(binding ? { binding } : {}),
      });
    return { acquired: true, accountId: bound.accountId,
      alreadyAcquired: bound.reason === "already_acquired", reason: bound.reason };
  } catch (error) {
    if (error instanceof AccountPoolError) {
      if (error.code === "pool_busy") return { acquired: false, reason: "pool_busy" };
      if (error.code === "pool_unavailable" || error.code === "no_account") {
        return { acquired: false, reason: "pool_unavailable" };
      }
    }
    throw error;
  }
}

/** 标记账号健康异常（余额不足/密钥失效/限流）。会自动进入冷却。 */
export async function markAccountUnhealthy(
  accountId: string,
  health: Exclude<VideoPoolHealth, "ok">,
  db: PoolDb,
  detail: { errorCode?: string; actor?: string; consecutiveFailures?: number; cooldownUntil?: Date } = {},
): Promise<void> {
  await db.$transaction(async tx => {
    await tx.videoPermitAccount.update({ where: { id: accountId }, data: {
      health,
      cooldown_until: detail.cooldownUntil ?? new Date(Date.now() + cooldownMs(detail.consecutiveFailures ?? 1)),
      last_error_code: detail.errorCode ?? null, last_error_at: new Date() } });
    await tx.videoAccountAudit.create({ data: { account_id: accountId, action: `health:${health}`,
      detail: detail.errorCode ?? "", actor: detail.actor ?? "" } });
  });
}

/** 人工核清后恢复账号健康。 */
export async function restoreAccountHealth(
  accountId: string,
  db: PoolDb,
  detail: { actor?: string; note?: string; enable?: boolean } = {},
): Promise<void> {
  await db.$transaction(async tx => {
    if ((await lockManagedAccount(tx, accountId)).deleted_at) poolFail("account_deleted");
    await tx.videoPermitAccount.update({ where: { id: accountId }, data: {
      health: "ok", cooldown_until: null, last_error_code: null, last_error_at: null,
      ...(detail.enable === undefined ? {} : { enabled: detail.enable }) } });
    await tx.videoAccountAudit.create({ data: { account_id: accountId, action: "health:restored",
      detail: detail.note ?? "", actor: detail.actor ?? "" } });
  });
}

/** 管理操作与选号使用同一行锁，避免删除后被旧表单重新启用。 */
async function lockManagedAccount(tx: Prisma.TransactionClient, accountId: string) {
  await tx.$queryRaw`SELECT id FROM "VideoPermitAccount" WHERE id = ${accountId} FOR UPDATE`;
  const account = await tx.videoPermitAccount.findUnique({ where: { id: accountId } });
  if (!account) return poolFail("account_not_found");
  return account;
}

/** 仅软删除空闲账号；历史名额、凭据和审计留存供原任务核查。 */
export async function deletePoolAccount(accountId: string, db: PoolDb, detail: { actor?: string } = {}): Promise<void> {
  if (!validAccountId(accountId)) poolFail("invalid_account_id");
  await db.$transaction(async tx => {
    const account = await lockManagedAccount(tx, accountId);
    if (account.deleted_at) return;
    const occupied = await tx.videoPermit.count({ where: { account_id: accountId, status: { in: ["active", "unknown"] } } });
    if (occupied) poolFail("account_in_use");
    await tx.videoPermitAccount.update({ where: { id: accountId }, data: { enabled: false, deleted_at: new Date() } });
    await tx.videoAccountAudit.create({ data: { account_id: accountId, action: "deleted", actor: detail.actor ?? "admin",
      detail: "管理员删除账号；保留历史任务及审计" } });
  });
}

/** 启用/停用账号。 */
export async function setAccountEnabled(
  accountId: string,
  enabled: boolean,
  db: PoolDb,
  detail: { actor?: string; note?: string } = {},
): Promise<void> {
  await db.$transaction(async tx => {
    if ((await lockManagedAccount(tx, accountId)).deleted_at) poolFail("account_deleted");
    await tx.videoPermitAccount.update({ where: { id: accountId }, data: { enabled } });
    await tx.videoAccountAudit.create({ data: { account_id: accountId, action: enabled ? "enabled" : "disabled",
      detail: detail.note ?? "", actor: detail.actor ?? "" } });
  });
}

/** 列出该账号上未核清的名额，供人工在供应商控制台核对。 */
export async function listUnresolvedPoolPermits(accountId: string, db: PoolDb) {
  return db.videoPermit.findMany({ where: { account_id: accountId, status: "unknown" },
    orderBy: { created_at: "asc" }, select: { attempt_id: true, job_id: true, segment_index: true, backend_id: true, created_at: true, unknown_at: true } });
}

/** 人工核清一条 unknown 名额：核清后释放该名额并留痕。 */
export async function resolvePoolPermit(
  attemptId: string,
  outcome: "released" | "charged",
  db: PoolDb,
  detail: { actor?: string; note?: string } = {},
): Promise<void> {
  await db.$transaction(async tx => {
    const permit = await tx.videoPermit.findUnique({ where: { attempt_id: attemptId } });
    if (!permit) poolFail("permit_missing");
    if (permit.status !== "unknown") poolFail("permit_not_unknown");
    await tx.videoPermit.update({ where: { attempt_id: attemptId },
      data: { status: "released", released_at: new Date() } });
    await tx.videoAccountAudit.create({ data: { account_id: permit.account_id,
      action: outcome === "charged" ? "permit:charged" : "permit:released",
      detail: detail.note ?? "", actor: detail.actor ?? "" } });
  });
}

export type { Prisma };
