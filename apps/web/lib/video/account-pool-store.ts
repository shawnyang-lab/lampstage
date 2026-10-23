/**
 * S2 号池持久层：账号登记、状态读取与健康变更。
 *
 * 只用注入的 Prisma client，不读环境密钥值；密钥只以环境变量名（credential_ref）登记。
 * 选中账号时的并发判定必须在事务里做（见 selectAndBindAccount）。
 */
import { Prisma, type PrismaClient, type VideoPermitAccount } from "@prisma/client";
import { cooldownMs, selectPoolAccount, skipReason, type VideoPoolAccount, type VideoPoolCapability, type VideoPoolHealth } from "./account-pool";
import { CREDENTIAL_REF_PREFIX } from "./account-pool-constants";

export type PoolDb = Pick<PrismaClient, "videoPermitAccount" | "videoPermit" | "videoAccountAudit" | "$transaction">;

const HEALTHS: readonly VideoPoolHealth[] = ["ok", "quarantined", "insufficient_funds", "cooling", "auth_failed"];
const CAPABILITIES: readonly VideoPoolCapability[] = ["single_call", "sixref", "multi_reference"];

export class AccountPoolError extends Error {
  constructor(readonly code: string) { super(code); this.name = "AccountPoolError"; }
}
export function poolFail(code: string): never { throw new AccountPoolError(code); }

/** 环境变量名白名单：只允许登记 RUNNINGHUB_API_KEY_* 形式的名字，绝不接受密钥值。 */
export function validCredentialRef(value: string): boolean {
  return new RegExp(`^${CREDENTIAL_REF_PREFIX}[A-Za-z0-9_]{1,64}$`).test(value);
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
  provider?: string;
  label?: string | null;
  credentialRef?: string | null;
  maxConcurrency?: number;
  enabled?: boolean;
  capabilities?: string[];
  weight?: number;
}

/** 登记或更新一个账号。不会写入任何密钥值。 */
export async function upsertPoolAccount(input: UpsertAccountInput, db: PoolDb): Promise<VideoPermitAccount> {
  if (!validAccountId(input.id)) poolFail("invalid_account_id");
  if (input.credentialRef && !validCredentialRef(input.credentialRef)) poolFail("invalid_credential_ref");
  const maxConcurrency = input.maxConcurrency ?? 5;
  if (!Number.isSafeInteger(maxConcurrency) || maxConcurrency < 0 || maxConcurrency > 100) poolFail("invalid_concurrency");
  const weight = input.weight ?? 100;
  if (!Number.isSafeInteger(weight) || weight < 1 || weight > 1000) poolFail("invalid_weight");
  const capabilities = validCapabilities(input.capabilities ?? []);
  return db.videoPermitAccount.upsert({
    where: { id: input.id },
    create: { id: input.id, provider: input.provider ?? "runninghub", label: input.label ?? null,
      credential_ref: input.credentialRef ?? null, max_concurrency: maxConcurrency,
      enabled: input.enabled ?? false, health: "ok", weight, capabilities },
    update: { provider: input.provider, label: input.label, credential_ref: input.credentialRef,
      max_concurrency: maxConcurrency, enabled: input.enabled, weight, capabilities },
  });
}

/** 读取账号及其当前名额占用；unknown 名额单独统计。 */
export async function listPoolAccounts(db: PoolDb): Promise<(VideoPermitAccount & { activePermits: number; unknownPermits: number })[]> {
  const accounts = await db.videoPermitAccount.findMany({ orderBy: { id: "asc" } });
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
    provider: row.provider,
    label: row.label,
    credentialRef: row.credential_ref,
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
  if (!account.credentialRef) return "credential_missing";
  if (!account.capabilities.length) return "capability_missing";
  if (account.unknownPermits > 0) return "unresolved_permit";
  if (account.maxConcurrency <= 0 || account.activePermits >= account.maxConcurrency) return "no_free_slot";
  return null;
}

/**
 * 在事务中选号并占用一个名额。
 * 判定与写入必须在同一事务里完成，否则并发下会超卖并发额度。
 */
export async function selectAndBindAccount(
  jobId: string,
  attemptId: string,
  segmentIndex: number,
  capability: VideoPoolCapability,
  db: PoolDb,
  options: { maxCoins: number; reservedCoins?: number | null; backendId?: string; exclude?: ReadonlySet<string>; rotation?: number; now?: Date } ,
): Promise<{ accountId: string; reason: string }> {
  const now = options.now ?? new Date();
  return db.$transaction(async tx => {
    const rows = await tx.videoPermitAccount.findMany({ orderBy: { id: "asc" } });
    if (!rows.length) poolFail("no_account");
    const permits = await tx.videoPermit.findMany({
      where: { account_id: { in: rows.map(r => r.id) }, status: { in: ["active", "unknown"] } },
      select: { account_id: true, status: true },
    });
    const accounts = rows.map(row => {
      const base = toPoolAccount({ ...row, activePermits: 0, unknownPermits: 0 });
      return { ...base,
        activePermits: permits.filter(p => p.account_id === row.id && p.status === "active").length,
        unknownPermits: permits.filter(p => p.account_id === row.id && p.status === "unknown").length };
    });
    const selection = selectPoolAccount(accounts, capability, now, options.exclude ?? new Set(), options.rotation ?? 0);
    if (!selection) poolFail("no_available_account");
    const account = selection.account;
    // 写前再核一次账号行没被并发改坏（健康状态/并发上限可能被人工改）。
    const fresh = await tx.videoPermitAccount.findUnique({ where: { id: account.id } });
    if (!fresh || !fresh.enabled || fresh.health !== "ok" || fresh.max_concurrency <= account.activePermits) poolFail("no_available_account");
    await tx.videoPermitAccount.update({ where: { id: account.id }, data: { lock_version: { increment: 1 } } });
    const existing = await tx.videoPermit.findUnique({ where: { attempt_id: attemptId } });
    if (existing) {
      if (existing.status === "active") return { accountId: existing.account_id, reason: "already_acquired" };
      poolFail("attempt_conflict");
    }
    await tx.videoPermit.create({ data: { attempt_id: attemptId, account_id: account.id, job_id: jobId,
      segment_index: segmentIndex, max_coins: options.maxCoins,
      reserved_coins: options.reservedCoins ?? null, status: "active",
      ...(options.backendId ? { backend_id: options.backendId } : {}) } });
    return { accountId: account.id, reason: selection.reason };
  }, { maxWait: 10_000, timeout: 20_000 });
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
    await tx.videoPermitAccount.update({ where: { id: accountId }, data: {
      health: "ok", cooldown_until: null, last_error_code: null, last_error_at: null,
      ...(detail.enable === undefined ? {} : { enabled: detail.enable }) } });
    await tx.videoAccountAudit.create({ data: { account_id: accountId, action: "health:restored",
      detail: detail.note ?? "", actor: detail.actor ?? "" } });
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
