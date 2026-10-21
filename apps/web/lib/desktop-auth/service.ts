import { randomUUID } from 'node:crypto'
import {
  DesktopAuthError, type DesktopAccount, type DesktopAuthDependencies, type DesktopAuthErrorCode,
  type DesktopAuthPolicy, type DesktopAuthService, type DesktopCodeExchange,
  type DesktopCodeRow, type DesktopFamilyRow, type DesktopGrant, type DesktopScope,
} from './contracts'
import { createToken, matchesChallenge, tokenHash } from './crypto'
import { parseAccount, parseAuthorization, parseExchange, parseFamilyId, parseRefresh, parseScopes, parseToken } from './validation'
import type { DesktopAuthRecordTransaction } from './records'

const DAY = 86_400_000
const DEFAULT_POLICY: DesktopAuthPolicy = {
  codeTtlMs: 120_000, accessTtlMs: 300_000, refreshIdleTtlMs: 7 * DAY, familyTtlMs: 30 * DAY,
  maxRows: 10_000, maxPendingCodesPerAccount: 8, maxActiveFamiliesPerAccount: 16,
}
const ERROR_CODES: readonly DesktopAuthErrorCode[] = [
  'invalid_request', 'invalid_grant', 'unauthenticated', 'forbidden',
  'capacity_exceeded', 'backend_unavailable', 'storage_unavailable', 'aborted',
]
type Outcome<T> = { ok: true; value: T } | { ok: false; code: DesktopAuthErrorCode }
const success = <T>(value: T): Outcome<T> => ({ ok: true, value })
const failure = <T = never>(code: DesktopAuthErrorCode): Outcome<T> => ({ ok: false, code })
function unwrap<T>(outcome: Outcome<T>): T {
  if (!outcome.ok) throw new DesktopAuthError(outcome.code)
  return outcome.value
}
function safeError(error: unknown, fallback: DesktopAuthErrorCode): DesktopAuthError {
  // 重建错误，不把来自外部端口的message、stack、cause带出模块。
  return new DesktopAuthError(error instanceof DesktopAuthError && ERROR_CODES.includes(error.code) ? error.code : fallback)
}
function abort(signal?: AbortSignal): void {
  if (signal?.aborted) throw new DesktopAuthError('aborted')
}
function input<T>(read: () => T): T {
  try { return read() } catch { throw new DesktopAuthError('invalid_request') }
}
function policyFrom(overrides: Partial<DesktopAuthPolicy> = {}): DesktopAuthPolicy {
  const policy = { ...DEFAULT_POLICY, ...overrides }
  const maximum: DesktopAuthPolicy = {
    codeTtlMs: 600_000, accessTtlMs: 3_600_000, refreshIdleTtlMs: 31 * DAY, familyTtlMs: 366 * DAY,
    maxRows: 1_000_000, maxPendingCodesPerAccount: 1000, maxActiveFamiliesPerAccount: 1000,
  }
  for (const key of Object.keys(policy) as (keyof DesktopAuthPolicy)[]) {
    if (!Object.hasOwn(maximum, key) || !Number.isSafeInteger(policy[key]) || policy[key] < 1 || policy[key] > maximum[key]) {
      throw new DesktopAuthError('invalid_request')
    }
  }
  if (policy.maxRows < 4) throw new DesktopAuthError('invalid_request')
  return policy
}
function active(family: DesktopFamilyRow, now: number): boolean {
  return family.revokedAt === null && family.expiresAt > now && family.idleExpiresAt > now
}
async function revokeFamily(records: DesktopAuthRecordTransaction, id: string, now: number): Promise<void> {
  const family = await records.getFamily(id)
  if (family && family.revokedAt === null) {
    family.revokedAt = now
    await records.putFamily(family)
  }
}
function accountPermits(account: DesktopAccount | null, accountId: string, scopes: DesktopScope[]): boolean {
  return !!account && account.accountId === accountId && scopes.every(scope => account.allowedScopes.includes(scope))
}
async function reserve(records: DesktopAuthRecordTransaction, policy: DesktopAuthPolicy, rows: number): Promise<void> {
  const total = await records.countRows()
  if (total + rows > policy.maxRows) throw new DesktopAuthError('capacity_exceeded')
}
async function provenCode(records: DesktopAuthRecordTransaction, hash: string, request: DesktopCodeExchange, now: number): Promise<DesktopCodeRow | null> {
  const code = await records.getCode(hash)
  if (!code || code.expiresAt <= now || code.redirectUri !== request.redirectUri ||
      !matchesChallenge(request.codeVerifier, code.challenge)) return null
  return code
}
async function mint(records: DesktopAuthRecordTransaction, family: DesktopFamilyRow, policy: DesktopAuthPolicy, now: number): Promise<DesktopGrant> {
  const accessToken = createToken('access')
  const refreshToken = createToken('refresh')
  const accessHash = tokenHash('access', accessToken)
  const refreshHash = tokenHash('refresh', refreshToken)
  if (await records.getAccess(accessHash) || await records.getRefresh(refreshHash)) throw new DesktopAuthError('backend_unavailable')
  const accessExpiresAt = Math.min(now + policy.accessTtlMs, family.idleExpiresAt, family.expiresAt)
  await records.putAccess({ hash: accessHash, familyId: family.id, generation: family.generation, expiresAt: accessExpiresAt })
  await records.putRefresh({ hash: refreshHash, familyId: family.id, generation: family.generation, used: false })
  return {
    tokenType: 'Bearer', accessToken, refreshToken, accessExpiresAt,
    refreshExpiresAt: family.idleExpiresAt, familyId: family.id, scopes: [...family.scopes],
  }
}

export function createDesktopAuthService(dependencies: DesktopAuthDependencies): DesktopAuthService {
  const policy = policyFrom(dependencies.policy)
  const clock = dependencies.now ?? Date.now
  function now(): number {
    const value = clock()
    if (!Number.isSafeInteger(value) || value < 0 || value > Number.MAX_SAFE_INTEGER - 366 * DAY) {
      throw new DesktopAuthError('backend_unavailable')
    }
    return value
  }
  async function transaction<T>(operation: (records: DesktopAuthRecordTransaction, time: number) => Promise<T>, signal?: AbortSignal): Promise<T> {
    abort(signal)
    try {
      return await dependencies.repository.transact(async records => {
        abort(signal)
        const time = now()
        await records.prune(time)
        abort(signal)
        const result = await operation(records, time)
        abort(signal)
        return result
      })
    } catch (error) { throw safeError(error, 'storage_unavailable') }
  }
  async function account(read: () => Promise<DesktopAccount | null>, signal?: AbortSignal): Promise<DesktopAccount | null> {
    abort(signal)
    let result: DesktopAccount | null
    try { result = parseAccount(await read()) } catch { throw new DesktopAuthError('backend_unavailable') }
    abort(signal)
    return result
  }
  async function browser(context: unknown, signal?: AbortSignal): Promise<DesktopAccount> {
    const result = await account(() => dependencies.authenticateBrowser(context), signal)
    if (!result) throw new DesktopAuthError('unauthenticated')
    return result
  }
  async function guarded<T>(work: () => Promise<T>): Promise<T> {
    try { return await work() } catch (error) { throw safeError(error, 'backend_unavailable') }
  }

  return {
    authorize: (raw, context, signal) => guarded(async () => {
      const request = input(() => parseAuthorization(raw))
      const identity = await browser(context, signal)
      if (!accountPermits(identity, identity.accountId, request.scopes)) throw new DesktopAuthError('forbidden')
      const code = createToken('code')
      const hash = tokenHash('code', code)
      return transaction(async (records, time) => {
        const pending = await records.countPendingCodes(identity.accountId)
        if (pending >= policy.maxPendingCodesPerAccount) throw new DesktopAuthError('capacity_exceeded')
        await reserve(records, policy, 1)
        if (await records.getCode(hash)) throw new DesktopAuthError('backend_unavailable')
        const expiresAt = time + policy.codeTtlMs
        await records.putCode({
          hash, accountId: identity.accountId, redirectUri: request.redirectUri, challenge: request.codeChallenge,
          scopes: [...request.scopes], deviceLabel: request.deviceLabel ?? null, expiresAt, consumedFamilyId: null,
        })
        return { code, state: request.state, redirectUri: request.redirectUri, expiresAt }
      }, signal)
    }),

    exchange: (raw, signal) => guarded(async () => {
      const request = input(() => parseExchange(raw))
      const hash = tokenHash('code', request.code)
      const initial = unwrap(await transaction(async (records, time): Promise<Outcome<DesktopCodeRow>> => {
        const code = await provenCode(records, hash, request, time)
        if (!code) return failure('invalid_grant')
        if (code.consumedFamilyId !== null) {
          await revokeFamily(records, code.consumedFamilyId, time)
          return failure('invalid_grant')
        }
        return success(code)
      }, signal))
      const current = await account(() => dependencies.resolveAccount(initial.accountId), signal)
      return unwrap(await transaction(async (records, time): Promise<Outcome<DesktopGrant>> => {
        const code = await provenCode(records, hash, request, time)
        if (!code) return failure('invalid_grant')
        if (code.consumedFamilyId !== null) {
          await revokeFamily(records, code.consumedFamilyId, time)
          return failure('invalid_grant')
        }
        if (!accountPermits(current, code.accountId, code.scopes)) {
          await records.deleteCode(hash)
          return failure('invalid_grant')
        }
        const familyCount = await records.countActiveFamilies(code.accountId, time)
        if (familyCount >= policy.maxActiveFamiliesPerAccount) throw new DesktopAuthError('capacity_exceeded')
        await reserve(records, policy, 3)
        const family: DesktopFamilyRow = {
          id: `df_${randomUUID()}`, accountId: code.accountId, scopes: [...code.scopes], deviceLabel: code.deviceLabel,
          createdAt: time, expiresAt: time + policy.familyTtlMs,
          idleExpiresAt: time + Math.min(policy.refreshIdleTtlMs, policy.familyTtlMs), generation: 1, revokedAt: null,
        }
        await records.putFamily(family)
        code.consumedFamilyId = family.id
        await records.putCode(code)
        return success(await mint(records, family, policy, time))
      }, signal))
    }),

    refresh: (raw, signal) => guarded(async () => {
      const request = input(() => parseRefresh(raw))
      const hash = tokenHash('refresh', request.refreshToken)
      const initial = unwrap(await transaction(async (records, time): Promise<Outcome<DesktopFamilyRow>> => {
        const token = await records.getRefresh(hash)
        const family = token && await records.getFamily(token.familyId)
        if (!token || !family) return failure('invalid_grant')
        if (token.used) {
          await revokeFamily(records, family.id, time)
          return failure('invalid_grant')
        }
        if (!active(family, time) || token.generation !== family.generation) return failure('invalid_grant')
        return success(family)
      }, signal))
      const current = await account(() => dependencies.resolveAccount(initial.accountId), signal)
      return unwrap(await transaction(async (records, time): Promise<Outcome<DesktopGrant>> => {
        const token = await records.getRefresh(hash)
        const family = token && await records.getFamily(token.familyId)
        if (!token || !family) return failure('invalid_grant')
        if (token.used) {
          await revokeFamily(records, family.id, time)
          return failure('invalid_grant')
        }
        if (!active(family, time) || token.generation !== family.generation) return failure('invalid_grant')
        if (!accountPermits(current, family.accountId, family.scopes)) {
          await revokeFamily(records, family.id, time)
          return failure('invalid_grant')
        }
        await reserve(records, policy, 2)
        token.used = true
        family.generation += 1
        family.idleExpiresAt = Math.min(time + policy.refreshIdleTtlMs, family.expiresAt)
        await records.putRefresh(token)
        await records.putFamily(family)
        return success(await mint(records, family, policy, time))
      }, signal))
    }),

    authenticate: (raw, required = [], signal) => guarded(async () => {
      let access: string
      try { access = parseToken(raw, 'access') } catch { throw new DesktopAuthError('unauthenticated') }
      const scopes = input(() => parseScopes(required, true))
      const hash = tokenHash('access', access)
      const initial = unwrap(await transaction(async (records, time): Promise<Outcome<DesktopFamilyRow>> => {
        const token = await records.getAccess(hash)
        const family = token && await records.getFamily(token.familyId)
        if (!token || !family || token.expiresAt <= time || !active(family, time) || token.generation !== family.generation) {
          return failure('unauthenticated')
        }
        return success(family)
      }, signal))
      const current = await account(() => dependencies.resolveAccount(initial.accountId), signal)
      return unwrap(await transaction(async (records, time) => {
        const token = await records.getAccess(hash)
        const family = token && await records.getFamily(token.familyId)
        if (!token || !family || token.expiresAt <= time || !active(family, time) || token.generation !== family.generation) {
          return failure('unauthenticated')
        }
        if (!accountPermits(current, family.accountId, family.scopes)) {
          await revokeFamily(records, family.id, time)
          return failure('unauthenticated')
        }
        if (scopes.some(scope => !family.scopes.includes(scope))) return failure('forbidden')
        return success({ accountId: family.accountId, familyId: family.id, generation: family.generation, scopes: [...family.scopes], expiresAt: token.expiresAt })
      }, signal))
    }),

    revoke: (raw, signal) => guarded(async () => {
      const request = input(() => parseRefresh(raw))
      const hash = tokenHash('refresh', request.refreshToken)
      await transaction(async (records, time) => {
        const token = await records.getRefresh(hash)
        if (token) await revokeFamily(records, token.familyId, time)
      }, signal)
    }),

    listDevices: (context, signal) => guarded(async () => {
      const identity = await browser(context, signal)
      return transaction(async records => (await records.listFamilies(identity.accountId))
        .sort((a, b) => b.createdAt - a.createdAt || a.id.localeCompare(b.id))
        .map(family => ({
          familyId: family.id, deviceLabel: family.deviceLabel, scopes: [...family.scopes],
          createdAt: family.createdAt, expiresAt: Math.min(family.expiresAt, family.idleExpiresAt), revokedAt: family.revokedAt,
        })), signal)
    }),

    revokeDevice: (raw, context, signal) => guarded(async () => {
      const id = input(() => parseFamilyId(raw))
      const identity = await browser(context, signal)
      await transaction(async (records, time) => {
        if ((await records.getFamily(id))?.accountId === identity.accountId) await revokeFamily(records, id, time)
      }, signal)
    }),
  }
}
