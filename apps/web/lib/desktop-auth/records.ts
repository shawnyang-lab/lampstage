import type { DesktopAccessRow, DesktopCodeRow, DesktopFamilyRow, DesktopRefreshRow } from './contracts'

// 仅数据库操作和纯策略可进入该事务，身份解析与文件/网络IO必须放在外层。
export interface DesktopAuthRecordTransaction {
  getCode(hash: string): Promise<DesktopCodeRow | null>
  getFamily(id: string): Promise<DesktopFamilyRow | null>
  getRefresh(hash: string): Promise<DesktopRefreshRow | null>
  getAccess(hash: string): Promise<DesktopAccessRow | null>
  putCode(row: DesktopCodeRow): Promise<void>
  putFamily(row: DesktopFamilyRow): Promise<void>
  putRefresh(row: DesktopRefreshRow): Promise<void>
  putAccess(row: DesktopAccessRow): Promise<void>
  deleteCode(hash: string): Promise<void>
  listFamilies(accountId: string): Promise<DesktopFamilyRow[]>
  countPendingCodes(accountId: string): Promise<number>
  countActiveFamilies(accountId: string, now: number): Promise<number>
  countRows(): Promise<number>
  prune(now: number): Promise<void>
}

export interface DesktopAuthRecordRepository {
  transact<T>(operation: (records: DesktopAuthRecordTransaction) => Promise<T>): Promise<T>
}
