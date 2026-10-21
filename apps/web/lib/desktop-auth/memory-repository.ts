import { DesktopAuthError, type DesktopAuthMemoryRepository, type DesktopAuthState } from './contracts'
import type { DesktopAuthRecordTransaction } from './records'

function recordsFor(state: DesktopAuthState): DesktopAuthRecordTransaction {
  const reject = (): never => { throw new DesktopAuthError('storage_unavailable') }
  const same = (a: unknown, b: unknown): boolean => JSON.stringify(a) === JSON.stringify(b)
  return {
    getCode: async hash => structuredClone(state.codes.get(hash) ?? null),
    getFamily: async id => structuredClone(state.families.get(id) ?? null),
    getRefresh: async hash => structuredClone(state.refresh.get(hash) ?? null),
    getAccess: async hash => structuredClone(state.access.get(hash) ?? null),
    putCode: async row => {
      const old = state.codes.get(row.hash)
      if (old && (!same({ ...old, consumedFamilyId: null }, { ...row, consumedFamilyId: null }) ||
          (old.consumedFamilyId !== null && old.consumedFamilyId !== row.consumedFamilyId))) reject()
      if (row.consumedFamilyId !== null && state.families.get(row.consumedFamilyId)?.accountId !== row.accountId) reject()
      state.codes.set(row.hash, structuredClone(row))
    },
    putFamily: async row => {
      const old = state.families.get(row.id)
      if (old && (!same({ ...old, idleExpiresAt: 0, generation: 0, revokedAt: null }, { ...row, idleExpiresAt: 0, generation: 0, revokedAt: null }) ||
          row.generation < old.generation || (old.revokedAt !== null && old.revokedAt !== row.revokedAt))) reject()
      state.families.set(row.id, structuredClone(row))
    },
    putRefresh: async row => {
      const old = state.refresh.get(row.hash)
      if (!state.families.has(row.familyId) || (old && (!same({ ...old, used: false }, { ...row, used: false }) || (old.used && !row.used)))) reject()
      state.refresh.set(row.hash, structuredClone(row))
    },
    putAccess: async row => {
      const old = state.access.get(row.hash)
      if (!state.families.has(row.familyId) || (old && !same(old, row))) reject()
      state.access.set(row.hash, structuredClone(row))
    },
    deleteCode: async hash => { state.codes.delete(hash) },
    listFamilies: async accountId => structuredClone([...state.families.values()].filter(row => row.accountId === accountId)),
    countPendingCodes: async accountId => [...state.codes.values()].filter(row => row.accountId === accountId && row.consumedFamilyId === null).length,
    countActiveFamilies: async (accountId, now) => [...state.families.values()].filter(row => row.accountId === accountId && row.revokedAt === null && row.expiresAt > now && row.idleExpiresAt > now).length,
    countRows: async () => state.codes.size + state.families.size + state.access.size + state.refresh.size,
    prune: async now => {
      for (const [id, family] of state.families) if (family.expiresAt <= now) state.families.delete(id)
      for (const [id, code] of state.codes) {
        if (code.expiresAt <= now || (code.consumedFamilyId !== null && !state.families.has(code.consumedFamilyId))) state.codes.delete(id)
      }
      for (const [id, token] of state.access) if (token.expiresAt <= now || !state.families.has(token.familyId)) state.access.delete(id)
      for (const [id, token] of state.refresh) if (!state.families.has(token.familyId)) state.refresh.delete(id)
    },
  }
}

// 仅用于本地隔离协议验证；不作为线上服务的自动fallback。
export function createMemoryDesktopAuthRepository(): DesktopAuthMemoryRepository {
  let state: DesktopAuthState = { codes: new Map(), families: new Map(), refresh: new Map(), access: new Map() }
  let tail = Promise.resolve()
  async function run<T>(operation: (draft: DesktopAuthState) => T | Promise<T>, asyncAllowed: boolean): Promise<T> {
      const previous = tail
      let release!: () => void
      tail = new Promise<void>(resolve => { release = resolve })
      await previous
      try {
        const draft = structuredClone(state)
        const pending = operation(draft)
        if (!asyncAllowed && pending !== null && (typeof pending === 'object' || typeof pending === 'function') &&
            typeof (pending as { then?: unknown }).then === 'function') {
          // 防止错误传入async回调留下未处理拒绝；其draft永不提交。
          void Promise.resolve(pending).catch(() => undefined)
          throw new DesktopAuthError('storage_unavailable')
        }
        const detachedResult = structuredClone(await pending)
        const committed = structuredClone(draft)
        state = committed
        return detachedResult
      } finally { release() }
  }
  return {
    transaction: operation => run(operation, false),
    transact: operation => run(state => operation(recordsFor(state)), true),
  }
}
