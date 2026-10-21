import { createHash, timingSafeEqual } from 'node:crypto'
import { DesktopAuthError, type DesktopPrincipal } from '../desktop-auth/contracts'
import { DesktopModelError, type ModelEvidence, type ModelOperationRow } from '../desktop-model/contracts'
import { createDesktopModelService } from '../desktop-model/service'
import { canonicalJson, parseAdmission, parseOperationId } from '../desktop-model/validation'
import type {
  DesktopModelGateway, GatewayChunk, GatewayDependencies, GatewayRecords, GatewaySnapshot,
} from './contracts'
import { createGatewayProtocol } from './protocol'

interface Job {
  controller: AbortController
  promise: Promise<void>
  ready: Promise<void>
}
const jobKey = (accountId: string, operationId: string) => `${accountId.length}:${accountId}${operationId}`
const abortCheck = (signal?: AbortSignal) => { if (signal?.aborted) throw new DesktopModelError('aborted') }
const emptyStream = () => ({ nextSeq: 0, totalBytes: 0, terminal: false })
const hashHandle = (handle: string) => createHash('sha256').update(handle).digest('hex')

function verifyHandle(row: ModelOperationRow | null, handle: string): asserts row is ModelOperationRow {
  if (!row) throw new DesktopModelError('not_found')
  if (!row.handleHash || row.handleHash.length !== 64
    || !timingSafeEqual(Buffer.from(row.handleHash, 'hex'), Buffer.from(hashHandle(handle), 'hex'))) {
    throw new DesktopModelError('forbidden')
  }
}
function boundedOption(value: number | undefined, fallback: number, max: number): number {
  const actual = value ?? fallback
  if (!Number.isSafeInteger(actual) || actual < 1 || actual > max) throw new DesktopModelError('invalid_request')
  return actual
}
async function fixed<T>(operation: () => Promise<T>): Promise<T> {
  try { return await operation() } catch (error) {
    if (error instanceof DesktopModelError) throw error
    if (error instanceof DesktopAuthError && ['unauthenticated', 'forbidden', 'aborted'].includes(error.code)) {
      throw new DesktopModelError(error.code as 'unauthenticated' | 'forbidden' | 'aborted')
    }
    console.warn('[desktop-model-gateway] backend_unavailable')
    throw new DesktopModelError('backend_unavailable')
  }
}
function wait(ms: number, signal?: AbortSignal): Promise<void> {
  return new Promise(resolve => {
    if (signal?.aborted) { resolve(); return }
    const finish = () => { clearTimeout(timer); signal?.removeEventListener('abort', finish); resolve() }
    const timer = setTimeout(finish, ms)
    signal?.addEventListener('abort', finish, { once: true })
  })
}

export function createDesktopModelGateway(deps: GatewayDependencies): DesktopModelGateway {
  const maxJobs = boundedOption(deps.maxJobs, 8, 32)
  const pollMs = boundedOption(deps.pollIntervalMs, 100, 1000)
  const runMs = boundedOption(deps.runTimeoutMs, 30_000, 120_000)
  const streamMs = boundedOption(deps.streamTimeoutMs, 35_000, 180_000)
  const maxOperations = boundedOption(deps.maxOperations, 128, 10_000)
  const jobs = new Map<string, Job>()
  const pendingCreates = new Set<Promise<unknown>>()
  let closed = false
  let closePromise: Promise<void> | undefined
  let storageFailure = false

  async function principal(token: unknown, signal?: AbortSignal): Promise<DesktopPrincipal> {
    abortCheck(signal)
    const result = await deps.auth.authenticate(token, ['model.execute'], signal)
    abortCheck(signal)
    if (!result.scopes.includes('model.execute')) throw new DesktopModelError('forbidden')
    if (!Number.isSafeInteger(result.expiresAt) || result.expiresAt <= (deps.now ?? Date.now)()) {
      throw new DesktopModelError('unauthenticated')
    }
    return result
  }
  function ledger(accountId: string) {
    return createDesktopModelService({ repository: deps.repository, now: deps.now, maxOperations,
      auth: { authenticate: async (token, _scopes, signal) => {
        const current = await principal(token, signal)
        if (current.accountId !== accountId) throw new DesktopModelError('unauthenticated')
        return current
      } },
    })
  }
  async function snapshot(records: GatewayRecords, operationId: string): Promise<GatewaySnapshot> {
    const row = await records.getOperation(operationId)
    if (!row) throw new DesktopModelError('not_found')
    return {
      operation: {
        operationId: row.operationId, phase: row.phase, unsettled: row.unsettled,
        cancelRequested: row.cancelRequestedAt !== null,
        usage: row.evidence?.kind === 'completed' ? structuredClone(row.evidence.usage) : null,
        finishKind: row.evidence?.kind === 'completed' ? row.evidence.finishKind : null,
      },
      stream: await records.getStream(operationId) ?? emptyStream(),
    }
  }
  async function ownedRead(accountId: string, operationId: string): Promise<GatewaySnapshot> {
    return deps.repository.transactStream(accountId, records => snapshot(records, operationId))
  }
  async function finalEvidence(accountId: string, operationId: string, handle: string, evidence: ModelEvidence,
    finish: Extract<GatewayChunk, { type: 'finish' }>, signal?: AbortSignal): Promise<void> {
    await deps.repository.transactStream(accountId, async records => {
      const row = await records.getOperation(operationId)
      verifyHandle(row, handle)
      const priorStream = await records.getStream(operationId)
      const committingCompletion = evidence.kind === 'completed' && !priorStream?.terminal
      if (committingCompletion) {
        abortCheck(signal)
        if (row.cancelRequestedAt !== null) throw new DesktopModelError('aborted')
      }
      // 原子组合只绑定当前账户/当前数据库事务；recordEvidence 不做身份或其他外部 IO。
      const bound = createDesktopModelService({
        repository: { transact: async (requestedAccount, operation) => {
          if (requestedAccount !== accountId) throw new DesktopModelError('forbidden')
          return operation(records)
        } },
        auth: deps.auth, now: deps.now, maxOperations,
      })
      await bound.recordEvidence(accountId, operationId, handle, evidence)
      const stream = await records.getStream(operationId)
      if (stream?.terminal) {
        const last = await records.readEvents(operationId, stream.nextSeq - 2, 1)
        if (last.length !== 1 || canonicalJson(last[0].chunk) !== canonicalJson(finish)) throw new DesktopModelError('conflict')
        return
      }
      await records.appendEvent(operationId, finish)
      if (committingCompletion) abortCheck(signal)
    })
  }
  async function saveFinal(accountId: string, operationId: string, handle: string, evidence: ModelEvidence,
    finish: Extract<GatewayChunk, { type: 'finish' }>, signal?: AbortSignal): Promise<void> {
    // 只重复幂等写入原始事实，不重新进入 provider；提交后丢响应时同一终态不会追加两帧。
    try { await finalEvidence(accountId, operationId, handle, evidence, finish, signal) }
    catch { await finalEvidence(accountId, operationId, handle, evidence, finish, signal) }
  }
  async function cancelOwned(accountId: string, token: unknown, operationId: string): Promise<void> {
    const active = jobs.get(jobKey(accountId, operationId))
    let failure: unknown
    try { await ledger(accountId).cancel(token, operationId) } catch (error) { failure = error }
    finally {
      active?.controller.abort()
      await active?.promise
    }
    if (failure) throw failure
  }
  function launch(accountId: string, token: unknown, operationId: string, callerSignal?: AbortSignal): Job {
    const key = jobKey(accountId, operationId)
    const existing = jobs.get(key)
    if (existing) return existing
    if (jobs.size >= maxJobs) throw new DesktopModelError('capacity_exceeded')
    const controller = new AbortController()
    let resolveReady!: () => void, rejectReady!: (error: unknown) => void
    const ready = new Promise<void>((resolve, reject) => { resolveReady = resolve; rejectReady = reject })
    const callerAbort = () => controller.abort()
    callerSignal?.addEventListener('abort', callerAbort, { once: true })
    if (callerSignal?.aborted || closed) controller.abort()
    const job: Job = { controller, ready, promise: Promise.resolve() }
    jobs.set(key, job)
    job.promise = Promise.resolve().then(async () => {
      let handle: string | undefined
      let invoked = false
      let monitor: Promise<void> | undefined
      const monitorStop = new AbortController()
      const deadline = setTimeout(() => controller.abort(), runMs)
      try {
        const service = ledger(accountId)
        const dispatch = await service.beginDispatch(token, operationId, controller.signal)
        resolveReady()
        if (dispatch.kind === 'existing') return
        handle = dispatch.completionHandle
        if (controller.signal.aborted || closed) {
          await service.cancel(token, operationId).catch(() => undefined)
          await saveFinal(accountId, operationId, handle, { kind: 'not_sent' }, {
            type: 'finish', reason: { kind: 'aborted', failure: { code: 'GATEWAY_NOT_SENT', message: 'Model request was not sent.' } },
          })
          return
        }
        monitor = (async () => {
          while (!monitorStop.signal.aborted) {
            await wait(pollMs, monitorStop.signal)
            if (monitorStop.signal.aborted) return
            try {
              const current = await principal(token)
              if (current.accountId !== accountId) { controller.abort(); return }
              const cancelled = await deps.repository.transactStream(accountId, async records =>
                (await records.getOperation(operationId))?.cancelRequestedAt !== null)
              if (cancelled) { controller.abort(); return }
            } catch { controller.abort(); return }
          }
        })()
        const protocol = createGatewayProtocol()
        invoked = true
        for await (const input of deps.provider.stream(dispatch.request, controller.signal)) {
          abortCheck(controller.signal)
          const chunk = protocol.push(input)
          if (chunk.type !== 'finish') await deps.repository.transactStream(accountId, async records => {
            const row = await records.getOperation(operationId)
            verifyHandle(row, handle!)
            if (row.phase !== 'submitting') throw new DesktopModelError('conflict')
            await records.appendEvent(operationId, chunk)
          })
        }
        abortCheck(controller.signal)
        const result = protocol.finish()
        await saveFinal(accountId, operationId, handle, {
          kind: 'completed', finishKind: result.chunk.reason.kind, outputDigest: result.outputDigest, usage: result.usage,
        }, result.chunk, controller.signal)
      } catch (error) {
        if (error instanceof DesktopModelError && error.code === 'aborted') controller.abort()
        rejectReady(error)
        if (controller.signal.aborted) {
          // 身份失效或存储故障不妨碍本地 abort 与真实任务排空。
          await ledger(accountId).cancel(token, operationId).catch(() => undefined)
        }
        if (handle) {
          const evidence: ModelEvidence = invoked ? { kind: 'unknown' } : { kind: 'not_sent' }
          const aborted = controller.signal.aborted
          const finish: Extract<GatewayChunk, { type: 'finish' }> = { type: 'finish', reason: {
            kind: aborted ? 'aborted' : 'error', failure: {
              code: invoked ? 'GATEWAY_RESULT_UNKNOWN' : 'GATEWAY_NOT_SENT',
              message: invoked ? 'Model result is unknown.' : 'Model request was not sent.',
            },
          } }
          try { await saveFinal(accountId, operationId, handle, evidence, finish) }
          catch {
            // 可能已经提交了真实终态；查询确认，绝不把原成功回执覆盖成 unknown。
            const stored = await ownedRead(accountId, operationId).catch(() => null)
            if (!stored?.stream.terminal) {
              storageFailure = true
              console.warn('[desktop-model-gateway] receipt_unavailable')
            }
          }
        }
      } finally {
        clearTimeout(deadline)
        monitorStop.abort()
        await monitor
        callerSignal?.removeEventListener('abort', callerAbort)
        jobs.delete(key)
      }
    })
    return job
  }

  const gateway: DesktopModelGateway = {
    create(token, input, signal) {
      if (closed) return Promise.reject(new DesktopModelError('aborted'))
      const pending = fixed(async () => {
        const admission = parseAdmission(input)
        const identity = await principal(token, signal)
        if (closed) throw new DesktopModelError('aborted')
        const key = jobKey(identity.accountId, admission.operationId)
        if (!jobs.has(key) && jobs.size >= maxJobs) throw new DesktopModelError('capacity_exceeded')
        await ledger(identity.accountId).admit(token, admission, signal)
        if (closed || signal?.aborted) {
          await cancelOwned(identity.accountId, token, admission.operationId).catch(() => undefined)
          throw new DesktopModelError('aborted')
        }
        const job = launch(identity.accountId, token, admission.operationId, signal)
        await job.ready
        abortCheck(signal)
        return ownedRead(identity.accountId, admission.operationId)
      })
      pendingCreates.add(pending)
      void pending.then(() => pendingCreates.delete(pending), () => pendingCreates.delete(pending))
      return pending
    },
    read: (token, input, signal) => fixed(async () => {
      const operationId = parseOperationId(input)
      const identity = await principal(token, signal)
      const result = await ownedRead(identity.accountId, operationId)
      abortCheck(signal)
      return result
    }),
    cancel: (token, input, signal) => fixed(async () => {
      const operationId = parseOperationId(input)
      const identity = await principal(token, signal)
      await cancelOwned(identity.accountId, token, operationId)
      return ownedRead(identity.accountId, operationId)
    }),
    async *events(token, input, after, signal) {
      const operationId = parseOperationId(input)
      if (!Number.isSafeInteger(after) || after < -1 || after >= 4096) throw new DesktopModelError('invalid_request')
      let accountId: string | undefined
      let terminal = false
      let consumerAttached = false
      let cursor = after
      let lastAuthentication = 0
      let expiresAt = 0
      const deadline = Date.now() + streamMs
      try {
        while (!consumerAttached || !closed && !signal?.aborted && Date.now() < deadline) {
          // 首次握手即使已经断连，也先验证所有权/游标，再对合法订阅取消并排空。
          const identity = await fixed(() => principal(token, consumerAttached ? signal : undefined))
          lastAuthentication = Date.now()
          expiresAt = identity.expiresAt
          accountId ??= identity.accountId
          if (identity.accountId !== accountId) throw new DesktopModelError('unauthenticated')
          const page = await fixed(() => deps.repository.transactStream(accountId!, async records => {
            const current = await snapshot(records, operationId)
            if (cursor >= current.stream.nextSeq && cursor !== -1) throw new DesktopModelError('invalid_request')
            return { ...current, events: await records.readEvents(operationId, cursor, 64) }
          }))
          consumerAttached = true
          abortCheck(signal)
          if (closed) throw new DesktopModelError('aborted')
          for (const event of page.events) {
            abortCheck(signal)
            // 背压可能跨越token有效期；一个批次里的后续帧也要重新检查身份。
            if (Date.now() - lastAuthentication >= pollMs || (deps.now ?? Date.now)() >= expiresAt) {
              const current = await fixed(() => principal(token, signal))
              if (current.accountId !== accountId) throw new DesktopModelError('unauthenticated')
              lastAuthentication = Date.now()
              expiresAt = current.expiresAt
            }
            if (event.seq !== cursor + 1) throw new DesktopModelError('backend_unavailable')
            cursor = event.seq
            yield event
          }
          if (page.stream.terminal && cursor === page.stream.nextSeq - 1) { terminal = true; return }
          if (!page.events.length) await wait(pollMs, signal)
        }
      } finally {
        if (!terminal && consumerAttached && accountId) await cancelOwned(accountId, token, operationId).catch(() => undefined)
      }
    },
    close() {
      if (!closePromise) {
        closed = true
        for (const job of jobs.values()) job.controller.abort()
        closePromise = (async () => {
          await Promise.allSettled([...pendingCreates])
          for (const job of jobs.values()) job.controller.abort()
          await Promise.allSettled([...jobs.values()].map(job => job.promise))
          if (storageFailure) throw new DesktopModelError('backend_unavailable')
        })()
      }
      return closePromise
    },
  }
  return gateway
}
