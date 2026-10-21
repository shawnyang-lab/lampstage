import type { Prisma, PrismaClient } from '@prisma/client'
import { types } from 'node:util'
import { DesktopModelError, type ModelBudgetRow, type ModelOperationRow, type ModelPolicy, type ModelRecords } from '../desktop-model/contracts'
import { canonicalJson, parseAdmission, parseEvidence, parseOperationId, validatePolicy } from '../desktop-model/validation'
import {
  MODEL_FRAME_BYTES, MODEL_STREAM_BYTES, MODEL_STREAM_FRAMES,
  type GatewayChunk, type GatewayEnvelope, type GatewayRecords, type GatewayRepository, type GatewayStreamState,
} from '../desktop-model-gateway/contracts'

type Tx = Prisma.TransactionClient
type DbPolicy = { body: ModelPolicy }
type DbBudget = Omit<ModelBudgetRow, 'requests' | 'inputUsed' | 'outputUsed' | 'inputReserved' | 'outputReserved'> & {
  requests: bigint; inputUsed: bigint; outputUsed: bigint; inputReserved: bigint; outputReserved: bigint
}
type DbOperation = Omit<ModelOperationRow, 'policyRevision' | 'inputReservation' | 'outputReservation' | 'createdAt' | 'updatedAt' | 'cancelRequestedAt'> & {
  policyRevision: bigint; inputReservation: bigint; outputReservation: bigint; createdAt: bigint; updatedAt: bigint; cancelRequestedAt: bigint | null
}
type DbStream = Omit<GatewayStreamState, 'totalBytes'> & { totalBytes: bigint }
type DbEvent = { seq: number; chunk: GatewayChunk }

const unavailable = (): never => { throw new DesktopModelError('backend_unavailable') }
const conflict = (): never => { throw new DesktopModelError('conflict') }
function integer(value: number): bigint {
  if (!Number.isSafeInteger(value) || value < 0) unavailable()
  return BigInt(value)
}
function number(value: bigint): number {
  const result = Number(value)
  if (!Number.isSafeInteger(result) || result < 0) unavailable()
  return result
}
function account(value: string): string {
  if (typeof value !== 'string' || !value.length || value.length > 160 || /[\x00-\x1f\x7f]/.test(value)) unavailable()
  return value
}
function same(a: unknown, b: unknown): boolean { return canonicalJson(a) === canonicalJson(b) }
function clone<T>(value: T): T { return structuredClone(value) }
function one(value: number): void { if (value !== 1) conflict() }
function budget(row: DbBudget): ModelBudgetRow {
  return { ...row, requests: number(row.requests), inputUsed: number(row.inputUsed), outputUsed: number(row.outputUsed),
    inputReserved: number(row.inputReserved), outputReserved: number(row.outputReserved) }
}
function operation(row: DbOperation): ModelOperationRow {
  return { ...row, request: clone(row.request), evidence: clone(row.evidence), policyRevision: number(row.policyRevision),
    inputReservation: number(row.inputReservation), outputReservation: number(row.outputReservation),
    createdAt: number(row.createdAt), updatedAt: number(row.updatedAt),
    cancelRequestedAt: row.cancelRequestedAt === null ? null : number(row.cancelRequestedAt) }
}
function checkedOperation(row: ModelOperationRow, owner: string): ModelOperationRow {
  if (row.accountId !== owner) unavailable()
  parseOperationId(row.operationId)
  parseOperationId(row.requestKey)
  const admission = parseAdmission({ operationId: row.operationId, requestKey: row.requestKey, request: row.request })
  if (!/^[0-9a-f]{64}$/.test(row.requestDigest) || !same(admission.request, row.request)
    || typeof row.budgetId !== 'string' || !row.budgetId.length || row.budgetId.length > 160
    || !['prepared', 'submitting', 'completed', 'not_sent', 'unknown'].includes(row.phase)
    || typeof row.unsettled !== 'boolean' || (row.handleHash !== null && !/^[0-9a-f]{64}$/.test(row.handleHash))) unavailable()
  for (const item of [row.policyRevision, row.inputReservation, row.outputReservation, row.createdAt, row.updatedAt]) integer(item)
  if (row.cancelRequestedAt !== null) integer(row.cancelRequestedAt)
  if (row.evidence !== null) parseEvidence(row.evidence)
  return clone(row)
}
function checkedBudget(row: ModelBudgetRow, owner: string): ModelBudgetRow {
  if (row.accountId !== owner || typeof row.budgetId !== 'string' || !row.budgetId.length || row.budgetId.length > 160
    || typeof row.blocked !== 'boolean') unavailable()
  for (const item of [row.requests, row.inputUsed, row.outputUsed, row.inputReserved, row.outputReserved]) integer(item)
  return clone(row)
}
function plainObject(value: unknown): value is Record<string, unknown> {
  if (!value || typeof value !== 'object' || Array.isArray(value) || types.isProxy(value)) return false
  return Object.getPrototypeOf(value) === Object.prototype || Object.getPrototypeOf(value) === null
}
function fields(value: unknown, required: string[], optional: string[] = []): value is Record<string, unknown> {
  if (!plainObject(value)) return false
  const allowed = new Set([...required, ...optional])
  return required.every(key => Object.hasOwn(value, key)) && Object.keys(value).every(key => allowed.has(key)
    && 'value' in Object.getOwnPropertyDescriptor(value, key)!)
}
function cleanChunk(input: GatewayChunk): GatewayChunk {
  // 仓库是最后一道持久化边界，拒绝附加私有字段及可执行 getter。
  const chunk = JSON.parse(canonicalJson(input)) as GatewayChunk
  if (!plainObject(chunk) || typeof chunk.type !== 'string') unavailable()
  const str = (v: unknown) => typeof v === 'string'
  const index = (v: unknown) => Number.isSafeInteger(v) && (v as number) >= 0 && (v as number) < 4096
  switch (chunk.type) {
    case 'block-start':
      if (!fields(chunk, ['type', 'index', 'blockType']) || !index(chunk.index)
        || !['text', 'reasoning', 'tool-call'].includes(chunk.blockType)) unavailable()
      break
    case 'text-delta': case 'reasoning-delta':
      if (!fields(chunk, ['type', 'index', 'text']) || !index(chunk.index) || !str(chunk.text)) unavailable()
      break
    case 'tool-call-delta':
      if (!fields(chunk, ['type', 'index', 'id', 'argumentsDelta'], ['name']) || !index(chunk.index)
        || !str(chunk.id) || !str(chunk.argumentsDelta) || (chunk.name !== undefined && !str(chunk.name))) unavailable()
      break
    case 'block-end':
      if (!fields(chunk, ['type', 'index', 'block']) || !index(chunk.index)
        || !(fields(chunk.block, ['type', 'text']) && ['text', 'reasoning'].includes(chunk.block.type as string)
          && str((chunk.block as { text?: unknown }).text) || fields(chunk.block, ['type', 'id', 'name', 'arguments'])
          && chunk.block.type === 'tool-call' && str(chunk.block.id) && str(chunk.block.name) && str(chunk.block.arguments))) unavailable()
      break
    case 'usage':
      if (!fields(chunk, ['type', 'usage'])) unavailable()
      parseEvidence({ kind: 'completed', finishKind: 'stop', outputDigest: '0'.repeat(64), usage: chunk.usage })
      break
    case 'finish':
      if (!fields(chunk, ['type', 'reason']) || !plainObject(chunk.reason)) unavailable()
      if (chunk.reason.kind === 'error' || chunk.reason.kind === 'aborted') {
        if (!fields(chunk.reason, ['kind', 'failure']) || !fields(chunk.reason.failure, ['code', 'message'])
          || !str(chunk.reason.failure.code) || !str(chunk.reason.failure.message)) unavailable()
      } else if (!fields(chunk.reason, ['kind']) || !['stop', 'tool-calls', 'max-tokens'].includes(chunk.reason.kind)) unavailable()
      break
    default: unavailable()
  }
  return chunk
}

function records(tx: Tx, owner: string): GatewayRecords {
  const model: ModelRecords = {
    async getPolicy() {
      const rows = await tx.$queryRaw<DbPolicy[]>`SELECT "body" FROM "DesktopModelPolicy" WHERE "accountId"=${owner}`
      return rows[0] ? clone(rows[0].body) : null
    },
    async getBudget(id) {
      const rows = await tx.$queryRaw<DbBudget[]>`SELECT * FROM "DesktopModelBudget" WHERE "accountId"=${owner} AND "budgetId"=${id}`
      return rows[0] ? budget(rows[0]) : null
    },
    async putBudget(input) {
      const row = checkedBudget(input, owner)
      const affected = await tx.$executeRaw`
        INSERT INTO "DesktopModelBudget" ("accountId","budgetId","requests","inputUsed","outputUsed","inputReserved","outputReserved","blocked")
        VALUES (${owner},${row.budgetId},${integer(row.requests)},${integer(row.inputUsed)},${integer(row.outputUsed)},${integer(row.inputReserved)},${integer(row.outputReserved)},${row.blocked})
        ON CONFLICT ("accountId","budgetId") DO UPDATE SET
          "requests"=EXCLUDED."requests", "inputUsed"=EXCLUDED."inputUsed", "outputUsed"=EXCLUDED."outputUsed",
          "inputReserved"=EXCLUDED."inputReserved", "outputReserved"=EXCLUDED."outputReserved", "blocked"=EXCLUDED."blocked"
        WHERE "DesktopModelBudget"."requests" <= EXCLUDED."requests"
          AND "DesktopModelBudget"."inputUsed" <= EXCLUDED."inputUsed"
          AND "DesktopModelBudget"."outputUsed" <= EXCLUDED."outputUsed"
          AND (NOT "DesktopModelBudget"."blocked" OR EXCLUDED."blocked")`
      one(affected)
    },
    async getOperation(id) {
      const rows = await tx.$queryRaw<DbOperation[]>`SELECT * FROM "DesktopModelOperation" WHERE "accountId"=${owner} AND "operationId"=${id}::uuid`
      return rows[0] ? operation(rows[0]) : null
    },
    async getByKey(key) {
      const rows = await tx.$queryRaw<DbOperation[]>`SELECT * FROM "DesktopModelOperation" WHERE "accountId"=${owner} AND "requestKey"=${key}::uuid`
      return rows[0] ? operation(rows[0]) : null
    },
    async findUnsettled() {
      const rows = await tx.$queryRaw<DbOperation[]>`SELECT * FROM "DesktopModelOperation" WHERE "accountId"=${owner} AND "unsettled"=true LIMIT 1`
      return rows[0] ? operation(rows[0]) : null
    },
    async countOperations() {
      const [row] = await tx.$queryRaw<Array<{ n: bigint }>>`SELECT COUNT(*)::bigint AS n FROM "DesktopModelOperation"`
      return number(row.n)
    },
    async putOperation(input) {
      const row = checkedOperation(input, owner)
      const request = JSON.stringify(row.request)
      const evidence = row.evidence === null ? null : JSON.stringify(row.evidence)
      const affected = await tx.$executeRaw`
        INSERT INTO "DesktopModelOperation" ("accountId","operationId","requestKey","requestDigest","request","budgetId","policyRevision","inputReservation","outputReservation","phase","unsettled","createdAt","updatedAt","cancelRequestedAt","handleHash","evidence")
        VALUES (${owner},${row.operationId}::uuid,${row.requestKey}::uuid,${row.requestDigest},${request}::jsonb,${row.budgetId},${integer(row.policyRevision)},${integer(row.inputReservation)},${integer(row.outputReservation)},${row.phase},${row.unsettled},${integer(row.createdAt)},${integer(row.updatedAt)},${row.cancelRequestedAt === null ? null : integer(row.cancelRequestedAt)},${row.handleHash},${evidence}::jsonb)
        ON CONFLICT ("accountId","operationId") DO UPDATE SET
          "phase"=EXCLUDED."phase", "unsettled"=EXCLUDED."unsettled", "updatedAt"=EXCLUDED."updatedAt",
          "cancelRequestedAt"=EXCLUDED."cancelRequestedAt", "handleHash"=EXCLUDED."handleHash", "evidence"=EXCLUDED."evidence"
        WHERE "DesktopModelOperation"."requestKey"=EXCLUDED."requestKey"
          AND "DesktopModelOperation"."requestDigest"=EXCLUDED."requestDigest"
          AND "DesktopModelOperation"."request"=EXCLUDED."request"
          AND "DesktopModelOperation"."budgetId"=EXCLUDED."budgetId"
          AND "DesktopModelOperation"."policyRevision"=EXCLUDED."policyRevision"
          AND "DesktopModelOperation"."inputReservation"=EXCLUDED."inputReservation"
          AND "DesktopModelOperation"."outputReservation"=EXCLUDED."outputReservation"
          AND "DesktopModelOperation"."createdAt"=EXCLUDED."createdAt"
          AND "DesktopModelOperation"."updatedAt"<=EXCLUDED."updatedAt"
          AND ("DesktopModelOperation"."cancelRequestedAt" IS NULL OR "DesktopModelOperation"."cancelRequestedAt"=EXCLUDED."cancelRequestedAt")
          AND ("DesktopModelOperation"."handleHash" IS NULL OR "DesktopModelOperation"."handleHash"=EXCLUDED."handleHash")
          AND ("DesktopModelOperation"."unsettled" OR NOT EXCLUDED."unsettled")
          AND ("DesktopModelOperation"."phase"=EXCLUDED."phase"
            OR "DesktopModelOperation"."phase"='prepared' AND EXCLUDED."phase" IN ('submitting','not_sent')
            OR "DesktopModelOperation"."phase"='submitting' AND EXCLUDED."phase" IN ('completed','not_sent','unknown')
            OR "DesktopModelOperation"."phase"='unknown' AND EXCLUDED."phase" IN ('completed','not_sent'))
          AND ("DesktopModelOperation"."evidence" IS NULL
            OR "DesktopModelOperation"."evidence"=EXCLUDED."evidence"
            OR "DesktopModelOperation"."phase"='unknown' AND EXCLUDED."phase" IN ('completed','not_sent')
              AND "DesktopModelOperation"."evidence"->>'kind'='unknown'
            OR "DesktopModelOperation"."phase"='completed' AND EXCLUDED."phase"='completed'
              AND "DesktopModelOperation"."evidence"->>'kind'='completed'
              AND "DesktopModelOperation"."evidence"->'usage'='null'::jsonb
              AND EXCLUDED."evidence"->>'kind'='completed'
              AND EXCLUDED."evidence"->'usage'<>'null'::jsonb
              AND "DesktopModelOperation"."evidence"->>'finishKind'=EXCLUDED."evidence"->>'finishKind'
              AND "DesktopModelOperation"."evidence"->>'outputDigest'=EXCLUDED."evidence"->>'outputDigest')`
      one(affected)
      await tx.$executeRaw`INSERT INTO "DesktopModelStream" ("accountId","operationId") VALUES (${owner},${row.operationId}::uuid) ON CONFLICT DO NOTHING`
    },
  }
  return {
    ...model,
    async getStream(id) {
      const rows = await tx.$queryRaw<DbStream[]>`SELECT "nextSeq","totalBytes","terminal" FROM "DesktopModelStream" WHERE "accountId"=${owner} AND "operationId"=${id}::uuid`
      return rows[0] ? { nextSeq: rows[0].nextSeq, totalBytes: number(rows[0].totalBytes), terminal: rows[0].terminal } : null
    },
    async readEvents(id, after, limit) {
      if (!Number.isSafeInteger(after) || after < -1 || after >= MODEL_STREAM_FRAMES
        || !Number.isSafeInteger(limit) || limit < 1 || limit > MODEL_STREAM_FRAMES) unavailable()
      const rows = await tx.$queryRaw<DbEvent[]>`
        SELECT "seq","chunk" FROM "DesktopModelEvent" WHERE "accountId"=${owner} AND "operationId"=${id}::uuid
          AND "seq">${after} ORDER BY "seq" LIMIT ${limit}`
      return rows.map(row => ({ version: 1, operationId: id, seq: row.seq, chunk: clone(row.chunk) }))
    },
    async appendEvent(id, input) {
      parseOperationId(id)
      const chunk = cleanChunk(input)
      const [op] = await tx.$queryRaw<Array<{ phase: string }>>`
        SELECT "phase" FROM "DesktopModelOperation" WHERE "accountId"=${owner} AND "operationId"=${id}::uuid`
      if (!op) conflict()
      const finish = chunk.type === 'finish'
      if (finish ? !['completed', 'not_sent', 'unknown'].includes(op.phase) : op.phase !== 'submitting') conflict()
      const state = await this.getStream(id)
      if (!state) throw new DesktopModelError('conflict')
      if (state.terminal || state.nextSeq >= MODEL_STREAM_FRAMES || !finish && state.nextSeq >= MODEL_STREAM_FRAMES - 1) conflict()
      const envelope: GatewayEnvelope = { version: 1, operationId: id, seq: state.nextSeq, chunk }
      const lineBytes = Buffer.byteLength(JSON.stringify(envelope), 'utf8') + 1
      if (lineBytes > MODEL_FRAME_BYTES || state.totalBytes + lineBytes > MODEL_STREAM_BYTES
        || !finish && state.totalBytes + lineBytes > MODEL_STREAM_BYTES - MODEL_FRAME_BYTES) conflict()
      await tx.$executeRaw`INSERT INTO "DesktopModelEvent" ("accountId","operationId","seq","chunk","lineBytes")
        VALUES (${owner},${id}::uuid,${state.nextSeq},${JSON.stringify(chunk)}::jsonb,${lineBytes})`
      one(await tx.$executeRaw`UPDATE "DesktopModelStream" SET "nextSeq"="nextSeq"+1,
        "totalBytes"="totalBytes"+${integer(lineBytes)}, "terminal"=${finish}
        WHERE "accountId"=${owner} AND "operationId"=${id}::uuid AND "nextSeq"=${state.nextSeq} AND "terminal"=false`)
      return clone(envelope)
    },
  }
}

// 全局容量与账户写入共用独立固定锁；行级读取仍按账户及主键索引查询。
export function createPostgresModelRepository(client: PrismaClient): GatewayRepository {
  async function transact<T>(owner: string, callback: (record: GatewayRecords) => Promise<T>): Promise<T> {
    try {
      account(owner)
      return await client.$transaction(async tx => {
        await tx.$executeRaw`SET LOCAL lock_timeout = '2s'`
        await tx.$executeRaw`SET LOCAL statement_timeout = '5s'`
        await tx.$queryRaw<Array<{ locked: boolean }>>`
          SELECT true AS locked FROM pg_advisory_xact_lock(1818325863, 1684890418)`
        let active = true
        const scoped = new Proxy(records(tx, owner), {
          get(target, property, receiver) {
            const value = Reflect.get(target, property, receiver)
            if (typeof value !== 'function') return value
            return (...args: unknown[]) => {
              if (!active) unavailable()
              return Reflect.apply(value, receiver, args)
            }
          },
        })
        try {
          // 提交前克隆，克隆失败随事务一起回滚。
          return clone(await callback(scoped))
        } finally {
          active = false
        }
      }, { timeout: 10_000, maxWait: 5_000 })
    } catch (error) {
      if (error instanceof DesktopModelError) throw new DesktopModelError(error.code)
      throw new DesktopModelError('backend_unavailable')
    }
  }
  return {
    transact: (owner, callback) => transact(owner, callback),
    transactStream: (owner, callback) => transact(owner, callback),
    async setPolicy(input) {
      try {
        validatePolicy(input)
        const policy = clone(input)
        await client.$transaction(async tx => {
          await tx.$executeRaw`SET LOCAL lock_timeout = '2s'`
          await tx.$executeRaw`SET LOCAL statement_timeout = '5s'`
          await tx.$queryRaw<Array<{ locked: boolean }>>`
            SELECT true AS locked FROM pg_advisory_xact_lock(1818325863, 1684890418)`
          const [existing] = await tx.$queryRaw<Array<{ budgetId: string; revision: bigint; body: ModelPolicy }>>`
            SELECT "budgetId","revision","body" FROM "DesktopModelPolicy" WHERE "accountId"=${policy.accountId}`
          if (existing && (existing.budgetId !== policy.budgetId || number(existing.revision) > policy.revision
            || number(existing.revision) === policy.revision && !same(existing.body, policy))) conflict()
          if (existing && number(existing.revision) === policy.revision) return
          one(await tx.$executeRaw`INSERT INTO "DesktopModelPolicy" ("accountId","budgetId","revision","body")
            VALUES (${policy.accountId},${policy.budgetId},${integer(policy.revision)},${JSON.stringify(policy)}::jsonb)
            ON CONFLICT ("accountId") DO UPDATE SET "revision"=EXCLUDED."revision", "body"=EXCLUDED."body"
            WHERE "DesktopModelPolicy"."budgetId"=EXCLUDED."budgetId" AND "DesktopModelPolicy"."revision"<EXCLUDED."revision"`)
        }, { timeout: 10_000, maxWait: 5_000 })
      } catch (error) {
        if (error instanceof DesktopModelError) throw new DesktopModelError(error.code)
        throw new DesktopModelError('backend_unavailable')
      }
    },
  }
}
