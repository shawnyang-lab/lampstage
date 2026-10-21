import {
  DESKTOP_CLIENT_ID, DESKTOP_SCOPES, DesktopAuthError,
  type DesktopAccount, type DesktopAuthorizationRequest, type DesktopCodeExchange,
  type DesktopRefreshRequest, type DesktopScope,
} from './contracts'

function invalid(): never { throw new DesktopAuthError('invalid_request') }

// 先读属性描述符，不执行输入的getter；在任何异步端口前建立自己的快照。
function record(value: unknown, required: string[], optional: string[] = []): Record<string, unknown> {
  if (!value || typeof value !== 'object') return invalid()
  const proto = Object.getPrototypeOf(value)
  if (proto !== Object.prototype && proto !== null) return invalid()
  const allowed = new Set([...required, ...optional])
  const output: Record<string, unknown> = Object.create(null)
  for (const key of Reflect.ownKeys(value)) {
    if (typeof key !== 'string' || !allowed.has(key)) return invalid()
    const descriptor = Object.getOwnPropertyDescriptor(value, key)
    if (!descriptor || !('value' in descriptor) || !descriptor.enumerable) return invalid()
    output[key] = descriptor.value
  }
  if (required.some(key => !Object.hasOwn(output, key))) return invalid()
  return output
}

export function parseScopes(value: unknown, allowEmpty = false): DesktopScope[] {
  if (!Array.isArray(value) || Object.getPrototypeOf(value) !== Array.prototype) return invalid()
  if (value.length > DESKTOP_SCOPES.length || (!allowEmpty && value.length === 0)) return invalid()
  if (Reflect.ownKeys(value).length !== value.length + 1) return invalid()
  const result: DesktopScope[] = []
  for (let i = 0; i < value.length; i++) {
    const descriptor = Object.getOwnPropertyDescriptor(value, String(i))
    if (!descriptor || !('value' in descriptor) || !descriptor.enumerable) return invalid()
    const scope: unknown = descriptor.value
    if (typeof scope !== 'string' || !(DESKTOP_SCOPES as readonly string[]).includes(scope)) return invalid()
    if (result.includes(scope as DesktopScope)) return invalid()
    result.push(scope as DesktopScope)
  }
  return result
}

function client(value: unknown): typeof DESKTOP_CLIENT_ID {
  if (value !== DESKTOP_CLIENT_ID) return invalid()
  return DESKTOP_CLIENT_ID
}
function redirect(value: unknown): string {
  if (typeof value !== 'string') return invalid()
  const match = /^http:\/\/(?:127\.0\.0\.1|\[::1\]):([1-9][0-9]{0,4})\/oauth\/callback$/.exec(value)
  if (!match || Number(match[1]) > 65535) return invalid()
  return value
}
function base64url32(value: unknown): string {
  if (typeof value !== 'string' || !/^[A-Za-z0-9_-]{43}$/.test(value)) return invalid()
  return value
}
export function parseToken(value: unknown, kind: 'code' | 'access' | 'refresh'): string {
  const prefix = { code: 'dca_', access: 'dat_', refresh: 'drt_' }[kind]
  if (typeof value !== 'string' || !value.startsWith(prefix)) return invalid()
  base64url32(value.slice(prefix.length))
  return value
}
export function parseAuthorization(input: unknown): DesktopAuthorizationRequest {
  const r = record(input, ['clientId', 'redirectUri', 'state', 'codeChallenge', 'codeChallengeMethod', 'scopes'], ['deviceLabel'])
  if (r.codeChallengeMethod !== 'S256') return invalid()
  let deviceLabel: string | undefined
  if (Object.hasOwn(r, 'deviceLabel')) {
    if (typeof r.deviceLabel !== 'string' || r.deviceLabel.length < 1 || r.deviceLabel.length > 80 ||
        !r.deviceLabel.trim() || /[\p{Cc}\p{Cf}]/u.test(r.deviceLabel)) return invalid()
    deviceLabel = r.deviceLabel
  }
  return {
    clientId: client(r.clientId), redirectUri: redirect(r.redirectUri), state: base64url32(r.state),
    codeChallenge: base64url32(r.codeChallenge), codeChallengeMethod: 'S256', scopes: parseScopes(r.scopes),
    ...(deviceLabel === undefined ? {} : { deviceLabel }),
  }
}
export function parseExchange(input: unknown): DesktopCodeExchange {
  const r = record(input, ['clientId', 'redirectUri', 'code', 'codeVerifier'])
  if (typeof r.codeVerifier !== 'string' || !/^[A-Za-z0-9._~-]{43,128}$/.test(r.codeVerifier)) return invalid()
  return { clientId: client(r.clientId), redirectUri: redirect(r.redirectUri), code: parseToken(r.code, 'code'), codeVerifier: r.codeVerifier }
}
export function parseRefresh(input: unknown): DesktopRefreshRequest {
  const r = record(input, ['clientId', 'refreshToken'])
  return { clientId: client(r.clientId), refreshToken: parseToken(r.refreshToken, 'refresh') }
}
export function parseFamilyId(value: unknown): string {
  if (typeof value !== 'string' || !/^df_[0-9a-f-]{36}$/.test(value)) return invalid()
  return value
}
export function parseAccount(input: unknown): DesktopAccount | null {
  if (input === null) return null
  const r = record(input, ['accountId', 'allowedScopes'])
  if (typeof r.accountId !== 'string' || r.accountId.length < 1 || r.accountId.length > 128 || /[\p{Cc}\p{Cf}]/u.test(r.accountId)) return invalid()
  return { accountId: r.accountId, allowedScopes: parseScopes(r.allowedScopes, true) }
}
