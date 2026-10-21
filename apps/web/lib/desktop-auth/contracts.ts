export const DESKTOP_CLIENT_ID = 'lampstage-desktop' as const
export const DESKTOP_SCOPES = [
  'account.read', 'model.execute', 'assets.read', 'assets.write',
  'images.read', 'images.propose', 'images.approve', 'images.submit',
] as const
export type DesktopScope = typeof DESKTOP_SCOPES[number]

export type DesktopAuthErrorCode =
  | 'invalid_request' | 'invalid_grant' | 'unauthenticated' | 'forbidden'
  | 'capacity_exceeded' | 'backend_unavailable' | 'storage_unavailable' | 'aborted'

export class DesktopAuthError extends Error {
  constructor(readonly code: DesktopAuthErrorCode) {
    super(code)
    this.name = 'DesktopAuthError'
  }
}

export interface DesktopAuthorizationRequest {
  clientId: typeof DESKTOP_CLIENT_ID
  redirectUri: string
  state: string
  codeChallenge: string
  codeChallengeMethod: 'S256'
  scopes: DesktopScope[]
  deviceLabel?: string
}
export interface DesktopCodeExchange {
  clientId: typeof DESKTOP_CLIENT_ID
  redirectUri: string
  code: string
  codeVerifier: string
}
export interface DesktopRefreshRequest {
  clientId: typeof DESKTOP_CLIENT_ID
  refreshToken: string
}
export interface DesktopAuthorization {
  code: string
  state: string
  redirectUri: string
  expiresAt: number
}
export interface DesktopGrant {
  tokenType: 'Bearer'
  accessToken: string
  refreshToken: string
  accessExpiresAt: number
  refreshExpiresAt: number
  familyId: string
  scopes: DesktopScope[]
}
export interface DesktopPrincipal {
  accountId: string
  familyId: string
  generation: number
  scopes: DesktopScope[]
  expiresAt: number
}
export interface DesktopAccount {
  accountId: string
  allowedScopes: DesktopScope[]
}
export interface DesktopDevice {
  familyId: string
  deviceLabel: string | null
  scopes: DesktopScope[]
  createdAt: number
  expiresAt: number
  revokedAt: number | null
}

// 持久记录仅包含令牌摘要；下方Map聚合仅供内存测试使用。
export interface DesktopCodeRow {
  hash: string
  accountId: string
  redirectUri: string
  challenge: string
  scopes: DesktopScope[]
  deviceLabel: string | null
  expiresAt: number
  consumedFamilyId: string | null
}
export interface DesktopFamilyRow {
  id: string
  accountId: string
  scopes: DesktopScope[]
  deviceLabel: string | null
  createdAt: number
  expiresAt: number
  idleExpiresAt: number
  generation: number
  revokedAt: number | null
}
export interface DesktopRefreshRow { hash: string; familyId: string; generation: number; used: boolean }
export interface DesktopAccessRow { hash: string; familyId: string; generation: number; expiresAt: number }
export interface DesktopAuthState {
  codes: Map<string, DesktopCodeRow>
  families: Map<string, DesktopFamilyRow>
  refresh: Map<string, DesktopRefreshRow>
  access: Map<string, DesktopAccessRow>
}
export interface DesktopAuthRepository extends DesktopAuthRecordRepository {}
// 只供内存测试检查状态，PG不实现此入口。
export interface DesktopAuthMemoryRepository extends DesktopAuthRepository {
  transaction<T>(operation: (state: DesktopAuthState) => T): Promise<T>
}
export interface DesktopAuthPolicy {
  codeTtlMs: number
  accessTtlMs: number
  refreshIdleTtlMs: number
  familyTtlMs: number
  maxRows: number
  maxPendingCodesPerAccount: number
  maxActiveFamiliesPerAccount: number
}
export interface DesktopAuthDependencies {
  repository: DesktopAuthRepository
  authenticateBrowser(context: unknown): Promise<DesktopAccount | null>
  resolveAccount(accountId: string): Promise<DesktopAccount | null>
  now?: () => number
  policy?: Partial<DesktopAuthPolicy>
}
export interface DesktopAuthService {
  authorize(input: unknown, browserContext: unknown, signal?: AbortSignal): Promise<DesktopAuthorization>
  exchange(input: unknown, signal?: AbortSignal): Promise<DesktopGrant>
  refresh(input: unknown, signal?: AbortSignal): Promise<DesktopGrant>
  authenticate(accessToken: unknown, requiredScopes?: readonly DesktopScope[], signal?: AbortSignal): Promise<DesktopPrincipal>
  revoke(input: unknown, signal?: AbortSignal): Promise<void>
  listDevices(browserContext: unknown, signal?: AbortSignal): Promise<DesktopDevice[]>
  revokeDevice(familyId: unknown, browserContext: unknown, signal?: AbortSignal): Promise<void>
}
import type { DesktopAuthRecordRepository } from './records'

