import type { Prisma, PrismaClient } from '@prisma/client'
import {
  DesktopAuthError, type DesktopAuthRepository, type DesktopCodeRow,
  type DesktopFamilyRow, type DesktopRefreshRow, type DesktopAccessRow,
} from './contracts'
import type { DesktopAuthRecordTransaction } from './records'
import { parseScopes } from './validation'

type TransactionClient = Prisma.TransactionClient
type DbCode = Omit<DesktopCodeRow, 'expiresAt' | 'scopes'> & { expiresAt: bigint; scopes: string[] }
type DbFamily = Omit<DesktopFamilyRow, 'createdAt' | 'expiresAt' | 'idleExpiresAt' | 'revokedAt' | 'scopes'> & {
  createdAt: bigint; expiresAt: bigint; idleExpiresAt: bigint; revokedAt: bigint | null; scopes: string[]
}
type DbRefresh = DesktopRefreshRow
type DbAccess = Omit<DesktopAccessRow, 'expiresAt'> & { expiresAt: bigint }

function millis(value: bigint): number {
  const number = Number(value)
  if (!Number.isSafeInteger(number) || number < 0) throw new DesktopAuthError('storage_unavailable')
  return number
}
function count(value: bigint): number { return millis(value) }
function scopes(value: unknown): DesktopCodeRow['scopes'] {
  try { return parseScopes(value) } catch { throw new DesktopAuthError('storage_unavailable') }
}
function code(row: DbCode): DesktopCodeRow {
  return { ...row, scopes: scopes(row.scopes), expiresAt: millis(row.expiresAt) }
}
function family(row: DbFamily): DesktopFamilyRow {
  return {
    ...row, scopes: scopes(row.scopes), createdAt: millis(row.createdAt),
    expiresAt: millis(row.expiresAt), idleExpiresAt: millis(row.idleExpiresAt),
    revokedAt: row.revokedAt === null ? null : millis(row.revokedAt),
  }
}
function access(row: DbAccess): DesktopAccessRow {
  return { ...row, expiresAt: millis(row.expiresAt) }
}
function timestamp(value: number): bigint {
  if (!Number.isSafeInteger(value) || value < 0) throw new DesktopAuthError('storage_unavailable')
  return BigInt(value)
}
function oneRow(affected: number): void {
  if (affected !== 1) throw new DesktopAuthError('storage_unavailable')
}

function records(tx: TransactionClient): DesktopAuthRecordTransaction {
  return {
    async getCode(hash) {
      const rows = await tx.$queryRaw<DbCode[]>`
        SELECT "hash", "accountId", "redirectUri", "challenge", "scopes", "deviceLabel", "expiresAt", "consumedFamilyId"
        FROM "DesktopAuthCode" WHERE "hash" = ${hash} FOR UPDATE`
      return rows[0] ? code(rows[0]) : null
    },
    async getFamily(id) {
      const rows = await tx.$queryRaw<DbFamily[]>`
        SELECT "id", "accountId", "scopes", "deviceLabel", "createdAt", "expiresAt", "idleExpiresAt", "generation", "revokedAt"
        FROM "DesktopAuthFamily" WHERE "id" = ${id} FOR UPDATE`
      return rows[0] ? family(rows[0]) : null
    },
    async getRefresh(hash) {
      const rows = await tx.$queryRaw<DbRefresh[]>`
        SELECT "hash", "familyId", "generation", "used" FROM "DesktopAuthRefresh" WHERE "hash" = ${hash} FOR UPDATE`
      return rows[0] ? { ...rows[0] } : null
    },
    async getAccess(hash) {
      const rows = await tx.$queryRaw<DbAccess[]>`
        SELECT "hash", "familyId", "generation", "expiresAt" FROM "DesktopAuthAccess" WHERE "hash" = ${hash} FOR UPDATE`
      return rows[0] ? access(rows[0]) : null
    },
    async putCode(row) {
      // 消费后的code只可指向同账户家族，不能换绑或恢复为未消费。
      if (row.consumedFamilyId !== null) {
        const families = await tx.$queryRaw<Array<{ accountId: string }>>`
          SELECT "accountId" FROM "DesktopAuthFamily" WHERE "id" = ${row.consumedFamilyId} FOR UPDATE`
        if (families[0]?.accountId !== row.accountId) throw new DesktopAuthError('storage_unavailable')
      }
      const affected = await tx.$executeRaw`
        INSERT INTO "DesktopAuthCode" ("hash", "accountId", "redirectUri", "challenge", "scopes", "deviceLabel", "expiresAt", "consumedFamilyId")
        VALUES (${row.hash}, ${row.accountId}, ${row.redirectUri}, ${row.challenge}, ${row.scopes}::text[], ${row.deviceLabel}, ${timestamp(row.expiresAt)}, ${row.consumedFamilyId})
        ON CONFLICT ("hash") DO UPDATE SET "consumedFamilyId" = EXCLUDED."consumedFamilyId"
        WHERE "DesktopAuthCode"."accountId" = EXCLUDED."accountId"
          AND "DesktopAuthCode"."redirectUri" = EXCLUDED."redirectUri"
          AND "DesktopAuthCode"."challenge" = EXCLUDED."challenge"
          AND "DesktopAuthCode"."scopes" = EXCLUDED."scopes"
          AND "DesktopAuthCode"."deviceLabel" IS NOT DISTINCT FROM EXCLUDED."deviceLabel"
          AND "DesktopAuthCode"."expiresAt" = EXCLUDED."expiresAt"
          AND ("DesktopAuthCode"."consumedFamilyId" IS NULL OR "DesktopAuthCode"."consumedFamilyId" = EXCLUDED."consumedFamilyId")`
      oneRow(affected)
    },
    async putFamily(row) {
      const affected = await tx.$executeRaw`
        INSERT INTO "DesktopAuthFamily" ("id", "accountId", "scopes", "deviceLabel", "createdAt", "expiresAt", "idleExpiresAt", "generation", "revokedAt")
        VALUES (${row.id}, ${row.accountId}, ${row.scopes}::text[], ${row.deviceLabel}, ${timestamp(row.createdAt)}, ${timestamp(row.expiresAt)}, ${timestamp(row.idleExpiresAt)}, ${row.generation}, ${row.revokedAt === null ? null : timestamp(row.revokedAt)})
        ON CONFLICT ("id") DO UPDATE SET
          "idleExpiresAt" = EXCLUDED."idleExpiresAt", "generation" = EXCLUDED."generation", "revokedAt" = EXCLUDED."revokedAt"
        WHERE "DesktopAuthFamily"."accountId" = EXCLUDED."accountId"
          AND "DesktopAuthFamily"."scopes" = EXCLUDED."scopes"
          AND "DesktopAuthFamily"."deviceLabel" IS NOT DISTINCT FROM EXCLUDED."deviceLabel"
          AND "DesktopAuthFamily"."createdAt" = EXCLUDED."createdAt"
          AND "DesktopAuthFamily"."expiresAt" = EXCLUDED."expiresAt"
          AND "DesktopAuthFamily"."generation" <= EXCLUDED."generation"
          AND ("DesktopAuthFamily"."revokedAt" IS NULL OR "DesktopAuthFamily"."revokedAt" = EXCLUDED."revokedAt")`
      oneRow(affected)
    },
    async putRefresh(row) {
      const affected = await tx.$executeRaw`
        INSERT INTO "DesktopAuthRefresh" ("hash", "familyId", "generation", "used")
        VALUES (${row.hash}, ${row.familyId}, ${row.generation}, ${row.used})
        ON CONFLICT ("hash") DO UPDATE SET "used" = EXCLUDED."used"
        WHERE "DesktopAuthRefresh"."familyId" = EXCLUDED."familyId"
          AND "DesktopAuthRefresh"."generation" = EXCLUDED."generation"
          AND (NOT "DesktopAuthRefresh"."used" OR EXCLUDED."used")`
      oneRow(affected)
    },
    async putAccess(row) {
      const affected = await tx.$executeRaw`
        INSERT INTO "DesktopAuthAccess" ("hash", "familyId", "generation", "expiresAt")
        VALUES (${row.hash}, ${row.familyId}, ${row.generation}, ${timestamp(row.expiresAt)})
        ON CONFLICT ("hash") DO NOTHING`
      if (affected === 1) return
      const rows = await tx.$queryRaw<DbAccess[]>`
        SELECT "hash", "familyId", "generation", "expiresAt" FROM "DesktopAuthAccess" WHERE "hash" = ${row.hash} FOR UPDATE`
      if (rows.length !== 1 || rows[0].familyId !== row.familyId || rows[0].generation !== row.generation ||
          rows[0].expiresAt !== timestamp(row.expiresAt)) throw new DesktopAuthError('storage_unavailable')
    },
    async deleteCode(hash) {
      await tx.$executeRaw`DELETE FROM "DesktopAuthCode" WHERE "hash" = ${hash}`
    },
    async listFamilies(accountId) {
      const rows = await tx.$queryRaw<DbFamily[]>`
        SELECT "id", "accountId", "scopes", "deviceLabel", "createdAt", "expiresAt", "idleExpiresAt", "generation", "revokedAt"
        FROM "DesktopAuthFamily" WHERE "accountId" = ${accountId} ORDER BY "createdAt" DESC, "id" FOR UPDATE`
      return rows.map(family)
    },
    async countPendingCodes(accountId) {
      const [row] = await tx.$queryRaw<Array<{ n: bigint }>>`
        SELECT COUNT(*)::bigint AS n FROM "DesktopAuthCode" WHERE "accountId" = ${accountId} AND "consumedFamilyId" IS NULL`
      return count(row.n)
    },
    async countActiveFamilies(accountId, now) {
      const [row] = await tx.$queryRaw<Array<{ n: bigint }>>`
        SELECT COUNT(*)::bigint AS n FROM "DesktopAuthFamily"
        WHERE "accountId" = ${accountId} AND "revokedAt" IS NULL
          AND "expiresAt" > ${timestamp(now)} AND "idleExpiresAt" > ${timestamp(now)}`
      return count(row.n)
    },
    async countRows() {
      const [row] = await tx.$queryRaw<Array<{ n: bigint }>>`
        SELECT ((SELECT COUNT(*) FROM "DesktopAuthCode") + (SELECT COUNT(*) FROM "DesktopAuthFamily")
          + (SELECT COUNT(*) FROM "DesktopAuthRefresh") + (SELECT COUNT(*) FROM "DesktopAuthAccess"))::bigint AS n`
      return count(row.n)
    },
    async prune(now) {
      const time = timestamp(now)
      await tx.$executeRaw`DELETE FROM "DesktopAuthCode" WHERE "expiresAt" <= ${time}`
      await tx.$executeRaw`DELETE FROM "DesktopAuthFamily" WHERE "expiresAt" <= ${time}`
      await tx.$executeRaw`DELETE FROM "DesktopAuthAccess" WHERE "expiresAt" <= ${time}`
    },
  }
}

// 调用者注入PrismaClient；事务外不保留身份状态，也不读取运行环境。
export function createPostgresDesktopAuthRepository(client: PrismaClient): DesktopAuthRepository {
  return {
    async transact<T>(operation: (records: DesktopAuthRecordTransaction) => Promise<T>): Promise<T> {
      try {
        return await client.$transaction(async tx => {
          await tx.$executeRaw`SET LOCAL lock_timeout = '2s'`
          await tx.$executeRaw`SET LOCAL statement_timeout = '5s'`
          await tx.$queryRaw<Array<{ locked: boolean }>>`
            SELECT true AS locked FROM pg_advisory_xact_lock(1818325863, 1684370288)`
          return operation(records(tx))
        }, { timeout: 10_000, maxWait: 5_000 })
      } catch (error) {
        // 错误对象可能含SQL参数或连接信息，重建固定错误，不透出message/cause。
        if (error instanceof DesktopAuthError) throw new DesktopAuthError(error.code)
        throw new DesktopAuthError('storage_unavailable')
      }
    },
  }
}
