/**
 * S2 视频账号池：选号算法（纯函数，无 IO、无数据库）。
 *
 * 规则要点：
 * - 只在"启用 + 健康 + 冷却已过 + 密钥已配置 + 支持该能力 + 有空闲并发"的账号里选。
 * - 有 unknown 名额的账号一律不选（未核清的上游任务可能还在烧钱）。
 * - 选择偏好：空闲比例高者优先；同样空闲时按权重；再同则按轮转序号，避免固定偏向同一个账号。
 * - 一个账号上的 unknown 名额不等于占用并发，但会让它退出选择。
 *
 * 本文件不读取环境变量、不打印密钥、不认识具体供应商名（provider 只是分组标签）。
 */

/** 上游能力标签。号池只按标签匹配，不绑定具体供应商实现。 */
export type VideoPoolCapability = "single_call" | "original_images" | "sixref" | "multi_reference" | "image_generation" | "image_edit";

export type VideoPoolHealth =
  | "ok"
  | "quarantined"        // 人工隔离
  | "insufficient_funds" // 余额不足
  | "cooling"            // 冷却中（限流/短时失败）
  | "auth_failed";       // 密钥失效

export interface VideoPoolAccount {
  id: string;
  deletedAt?: Date | null;
  accountType?: string;
  provider: string;
  label: string | null;
  /** 环境变量名；为空表示未配置密钥。算法只看"是否有值"，不读值。 */
  credentialRef: string | null;
  credentialConfigured?: boolean;
  apiBaseUrl?: string | null;
  model?: string | null;
  enabled: boolean;
  health: VideoPoolHealth;
  cooldownUntil: Date | null;
  maxConcurrency: number;
  weight: number;
  capabilities: readonly VideoPoolCapability[];
  /** 当前该账号上的活跃名额数（active permit）。 */
  activePermits: number;
  /** 当前该账号上的未核清名额数（unknown permit）。 */
  unknownPermits: number;
  /** 最近一次失败时间，用于冷却退避的抖动。 */
  lastErrorAt: Date | null;
}

export interface VideoPoolSelection {
  readonly account: VideoPoolAccount;
  /** 选中的理由，写进日志便于排查，不含密钥。 */
  readonly reason: string;
  /** 被跳过的账号与原因，按顺序返回。 */
  readonly skipped: readonly { id: string; reason: string }[];
}

export type VideoPoolSkipReason =
  | "disabled"
  | "health_not_ok"
  | "cooling"
  | "credential_missing"
  | "capability_missing"
  | "no_free_slot"
  | "unresolved_permit";

/** 冷却是否已经到期。到期后 health 仍是 "cooling" 的账号自动恢复可用。 */
export function cooldownExpired(account: VideoPoolAccount, now: Date): boolean {
  return account.health === "cooling" && Boolean(account.cooldownUntil) &&
    (account.cooldownUntil as Date).getTime() <= now.getTime();
}

export function skipReason(account: VideoPoolAccount, capability: VideoPoolCapability, now: Date): VideoPoolSkipReason | null {
  if (account.deletedAt || !account.enabled) return "disabled";
  // 冷却到期的账号视为正常；其他健康状态（人工隔离/余额不足/密钥失效）不会自动恢复。
  if (account.health !== "ok" && !cooldownExpired(account, now)) return "health_not_ok";
  if (account.cooldownUntil && account.cooldownUntil.getTime() > now.getTime()) return "cooling";
  if (!account.credentialRef) return "credential_missing";
  if (!account.capabilities.includes(capability)) return "capability_missing";
  if (account.unknownPermits > 0) return "unresolved_permit";
  if (account.maxConcurrency <= 0 || account.activePermits >= account.maxConcurrency) return "no_free_slot";
  return null;
}

/**
 * 冷却退避时长：基础 5 分钟，随连续失败次数指数增长，上限 2 小时。
 * 连续失败次数由调用方按 lastErrorAt 间隔推算，这里只给基础退避。
 */
export const POOL_COOLDOWN_BASE_MS = 5 * 60_000;
export const POOL_COOLDOWN_MAX_MS = 2 * 60 * 60_000;

export function cooldownMs(consecutiveFailures: number): number {
  const n = Number.isSafeInteger(consecutiveFailures) && consecutiveFailures > 0 ? consecutiveFailures : 1;
  const raw = POOL_COOLDOWN_BASE_MS * 2 ** (n - 1);
  return Math.min(raw, POOL_COOLDOWN_MAX_MS);
}

/**
 * 选出下一个可用账号。
 * @param accounts 全部候选账号
 * @param capability 本次任务需要的能力
 * @param now 当前时间（注入便于测试）
 * @param exclude 已被本次逻辑占用、需要排除的账号（例如同一 job 已绑定账号）
 * @param rotation 轮转序号；同样条件下用它做稳定轮转，避免永远偏向前几个账号
 */
export function selectPoolAccount(
  accounts: readonly VideoPoolAccount[],
  capability: VideoPoolCapability,
  now: Date = new Date(),
  exclude: ReadonlySet<string> = new Set(),
  rotation: number = 0,
): VideoPoolSelection | null {
  const skipped: { id: string; reason: string }[] = [];
  const eligible: VideoPoolAccount[] = [];
  for (const account of accounts) {
    if (exclude.has(account.id)) { skipped.push({ id: account.id, reason: "excluded" }); continue; }
    const reason = skipReason(account, capability, now);
    if (reason) { skipped.push({ id: account.id, reason }); continue; }
    eligible.push(account);
  }
  if (!eligible.length) return null;
  // 先按负载与权重排序，再按轮转序号在"完全等价"的账号之间打散。
  const ranked = [...eligible].sort((a, b) => {
    const loadA = a.maxConcurrency > 0 ? a.activePermits / a.maxConcurrency : 1;
    const loadB = b.maxConcurrency > 0 ? b.activePermits / b.maxConcurrency : 1;
    if (loadA !== loadB) return loadA - loadB;
    const weightA = Number.isSafeInteger(a.weight) && a.weight > 0 ? a.weight : 1;
    const weightB = Number.isSafeInteger(b.weight) && b.weight > 0 ? b.weight : 1;
    if (weightA !== weightB) return weightB - weightA;
    return a.id.localeCompare(b.id);
  });
  const offset = ((rotation % ranked.length) + ranked.length) % ranked.length;
  const account = [...ranked.slice(offset), ...ranked.slice(0, offset)][0];
  return { account, reason: `least_loaded(capacity=${account.maxConcurrency},active=${account.activePermits})`, skipped };
}

/**
 * 按容量比例把任务数分摊到各账号（用于人工预估与容量提示）。
 * 只用于提示，不参与真实提交决策。
 */
export function planCapacity(accounts: readonly VideoPoolAccount[], now: Date = new Date()): { id: string; label: string | null; free: number; usable: boolean }[] {
  return accounts.map(account => ({
    id: account.id,
    label: account.label,
    free: Math.max(0, account.maxConcurrency - account.activePermits),
    usable: skipReason(account, "single_call", now) === null,
  }));
}
