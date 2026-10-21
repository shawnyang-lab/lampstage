import { randomBytes, timingSafeEqual } from 'node:crypto'
import { DesktopAuthError, type DesktopAuthErrorCode, type DesktopAuthorizationRequest } from '../desktop-auth/contracts'
import { parseAuthorization } from '../desktop-auth/validation'
import type { BrowserIdentity, DesktopAuthHttpHandler, DesktopAuthHttpOptions } from './contracts'

const PREFIX = '/desktop-auth'
const LIMIT = 16 * 1024
const TTL = 5 * 60 * 1000
const MAX_INTENTS = 256
const COOKIE = 'lampstage_desktop_intent'
const BASE_HEADERS = { 'Cache-Control': 'no-store', 'Referrer-Policy': 'no-referrer', 'X-Content-Type-Options': 'nosniff' }
const ERROR_STATUS: Record<DesktopAuthErrorCode, number> = {
  invalid_request: 400, invalid_grant: 400, unauthenticated: 401, forbidden: 403,
  capacity_exceeded: 429, backend_unavailable: 503, storage_unavailable: 503, aborted: 503,
}
type Intent = { subject: string; request: DesktopAuthorizationRequest; cookie: string; csrf: string; expiresAt: number }

function error(code: DesktopAuthErrorCode): Response {
  return new Response(JSON.stringify({ error: code }), { status: ERROR_STATUS[code], headers: { ...BASE_HEADERS, 'Content-Type': 'application/json; charset=utf-8' } })
}
function safeCode(cause: unknown): DesktopAuthErrorCode {
  return cause instanceof DesktopAuthError && Object.hasOwn(ERROR_STATUS, cause.code) ? cause.code : 'backend_unavailable'
}
function random(): string { return randomBytes(32).toString('base64url') }
function equal(a: string, b: string): boolean {
  const x = Buffer.from(a), y = Buffer.from(b)
  return x.length === y.length && timingSafeEqual(x, y)
}
function escape(value: string): string {
  return value.replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]!)
}
function fields(params: URLSearchParams, required: readonly string[], optional: readonly string[] = []): Record<string, string> {
  const allowed = new Set([...required, ...optional])
  const result: Record<string, string> = Object.create(null)
  for (const [key, value] of params) {
    if (!allowed.has(key) || Object.hasOwn(result, key)) throw new DesktopAuthError('invalid_request')
    result[key] = value
  }
  if (required.some(key => !Object.hasOwn(result, key))) throw new DesktopAuthError('invalid_request')
  return result
}
async function body(request: Request): Promise<Uint8Array> {
  if (!request.body) return new Uint8Array()
  const reader = request.body.getReader()
  const chunks: Uint8Array[] = []
  let size = 0
  const lifetime = AbortSignal.any([request.signal, AbortSignal.timeout(5000)])
  let stop!: () => void
  const aborted = new Promise<never>((_, reject) => {
    stop = () => reject(new DesktopAuthError('aborted'))
    lifetime.addEventListener('abort', stop, { once: true })
    if (lifetime.aborted) stop()
  })
  try {
    for (;;) {
      const { done, value } = await Promise.race([reader.read(), aborted])
      if (done) break
      size += value.byteLength
      if (size > LIMIT) throw new DesktopAuthError('invalid_request')
      chunks.push(value)
    }
  } finally { lifetime.removeEventListener('abort', stop); void reader.cancel().catch(() => {}) }
  const bytes = new Uint8Array(size)
  let offset = 0
  for (const chunk of chunks) { bytes.set(chunk, offset); offset += chunk.byteLength }
  return bytes
}
function decode(bytes: Uint8Array): string {
  try { return new TextDecoder('utf-8', { fatal: true }).decode(bytes) }
  catch { throw new DesktopAuthError('invalid_request') }
}
function cookieValue(request: Request): string | null {
  const raw = request.headers.get('cookie')
  if (!raw) return null
  const matches = raw.split(';').map(part => part.trim()).filter(part => part.startsWith(`${COOKIE}=`))
  if (matches.length !== 1) return null
  const value = matches[0].slice(COOKIE.length + 1)
  return /^[A-Za-z0-9_-]{43}$/.test(value) ? value : null
}
function native(request: Request): void {
  if (request.headers.has('origin')) throw new DesktopAuthError('forbidden')
  for (const [key] of request.headers) if (key.toLowerCase().startsWith('sec-fetch-')) throw new DesktopAuthError('forbidden')
}
function validIdentity(identity: BrowserIdentity | null): identity is BrowserIdentity {
  return !!identity && typeof identity.subject === 'string' && identity.subject.length > 0 && identity.subject.length <= 256 &&
    typeof identity.label === 'string' && identity.label.length <= 256
}
function html(intentId: string, csrf: string, label: string, redirectUri: string): Response {
  const content = `<!doctype html><html lang="zh"><head><meta charset="utf-8"><title>桌面授权</title></head><body><main><h1>授权桌面应用</h1><p>当前账号：${escape(label)}</p><form method="post" action="${PREFIX}/confirm"><input type="hidden" name="intent" value="${escape(intentId)}"><input type="hidden" name="csrf" value="${escape(csrf)}"><button name="decision" value="approve" type="submit">允许</button><button name="decision" value="deny" type="submit">拒绝</button></form></main></body></html>`
  // 保留同源POST的Origin；跨源回调不带Referer。CSP只放行本次已校验的loopback端口。
  const callbackOrigin = new URL(redirectUri).origin
  return new Response(content, { status: 200, headers: { ...BASE_HEADERS, 'Referrer-Policy': 'same-origin', 'Content-Type': 'text/html; charset=utf-8',
    'Content-Security-Policy': `default-src 'none'; form-action 'self' ${callbackOrigin}; base-uri 'none'; frame-ancestors 'none'` } })
}

export function createDesktopAuthHttp(options: DesktopAuthHttpOptions): DesktopAuthHttpHandler {
  const origin = new URL(options.origin)
  if (origin.origin !== options.origin || origin.pathname !== '/' || origin.search || origin.hash || origin.username || origin.password
    || (origin.protocol !== 'https:' && !(origin.protocol === 'http:' && origin.hostname === '127.0.0.1' && origin.port))) throw new DesktopAuthError('invalid_request')
  const intents = new Map<string, Intent>()
  const clock = options.now ?? Date.now
  let disposed = false
  function currentTime(): number {
    const value = clock()
    if (!Number.isSafeInteger(value) || value < 0 || value > Number.MAX_SAFE_INTEGER - TTL) throw new DesktopAuthError('backend_unavailable')
    return value
  }
  function prune(now: number): void { for (const [id, entry] of intents) if (entry.expiresAt <= now) intents.delete(id) }
  return {
    async handle(request) {
      try {
        if (disposed) throw new DesktopAuthError('backend_unavailable')
        if (request.signal.aborted) throw new DesktopAuthError('aborted')
        if (request.url.length > 4096) throw new DesktopAuthError('invalid_request')
        const url = new URL(request.url)
        if (url.origin !== options.origin || !request.url.startsWith(`${options.origin}/`) || url.hash || url.username || url.password ||
            (request.headers.has('host') && request.headers.get('host') !== origin.host)) throw new DesktopAuthError('invalid_request')
        const rawTarget = request.url.slice(options.origin.length)
        const rawPath = rawTarget.split('?')[0]
        if (rawPath !== url.pathname || !/^\/desktop-auth\/[a-z]+$/.test(rawPath)) throw new DesktopAuthError('invalid_request')
        const path = url.pathname
        if (request.method === 'GET' && path === `${PREFIX}/authorize`) {
          const data = fields(url.searchParams, ['clientId', 'redirectUri', 'state', 'codeChallenge', 'codeChallengeMethod', 'scopes'], ['deviceLabel'])
          const parsed = parseAuthorization({ ...data, scopes: data.scopes.split(' ') })
          const identity = await options.browserIdentity(request)
          if (request.signal.aborted) throw new DesktopAuthError('aborted')
          if (!validIdentity(identity)) throw new DesktopAuthError('unauthenticated')
          const now = currentTime()
          prune(now)
          if (intents.size >= MAX_INTENTS) throw new DesktopAuthError('capacity_exceeded')
          const id = random(), csrf = random(), binding = random()
          intents.set(id, { subject: identity.subject, request: parsed, cookie: binding, csrf, expiresAt: now + TTL })
          const response = html(id, csrf, identity.label, parsed.redirectUri)
          response.headers.set('Set-Cookie', `${COOKIE}=${binding}; HttpOnly; SameSite=Strict; Path=${PREFIX}${origin.protocol === 'https:' ? '; Secure' : ''}`)
          return response
        }
        if (rawTarget.includes('?')) throw new DesktopAuthError('invalid_request')
        if (request.method === 'POST' && path === `${PREFIX}/confirm`) {
          if (request.headers.get('origin') !== options.origin ||
              (request.headers.has('sec-fetch-site') && request.headers.get('sec-fetch-site') !== 'same-origin')) throw new DesktopAuthError('forbidden')
          if (!/^application\/x-www-form-urlencoded(?:;\s*charset=utf-8)?$/i.test(request.headers.get('content-type') ?? '')) throw new DesktopAuthError('invalid_request')
          const data = fields(new URLSearchParams(decode(await body(request))), ['intent', 'csrf', 'decision'])
          if (!['approve', 'deny'].includes(data.decision)) throw new DesktopAuthError('invalid_request')
          const identity = await options.browserIdentity(request)
          if (request.signal.aborted) throw new DesktopAuthError('aborted')
          if (!validIdentity(identity)) throw new DesktopAuthError('unauthenticated')
          const now = currentTime()
          prune(now)
          const intent = intents.get(data.intent)
          const binding = cookieValue(request)
          if (!intent || !binding || !equal(intent.cookie, binding) || !equal(intent.csrf, data.csrf) || intent.subject !== identity.subject) throw new DesktopAuthError('forbidden')
          // 异步授权前先领取，确保并发确认只能生成一个授权码。
          intents.delete(data.intent)
          const redirect = new URL(intent.request.redirectUri)
          if (data.decision === 'approve') {
            const granted = await options.service.authorize(intent.request, identity.context, request.signal)
            redirect.searchParams.set('code', granted.code)
            redirect.searchParams.set('state', granted.state)
          } else {
            redirect.searchParams.set('error', 'access_denied')
            redirect.searchParams.set('state', intent.request.state)
          }
          return new Response(null, { status: 303, headers: { ...BASE_HEADERS, Location: redirect.toString() } })
        }
        if (path === `${PREFIX}/exchange` || path === `${PREFIX}/refresh` || path === `${PREFIX}/revoke`) {
          if (request.method !== 'POST') throw new DesktopAuthError('invalid_request')
          native(request)
          if (!/^application\/json(?:;\s*charset=utf-8)?$/i.test(request.headers.get('content-type') ?? '')) throw new DesktopAuthError('invalid_request')
          let payload: unknown
          try { payload = JSON.parse(decode(await body(request))) } catch { throw new DesktopAuthError('invalid_request') }
          if (path === `${PREFIX}/revoke`) {
            await options.service.revoke(payload, request.signal)
            return new Response(null, { status: 204, headers: BASE_HEADERS })
          }
          const grant = path === `${PREFIX}/exchange` ? await options.service.exchange(payload, request.signal) : await options.service.refresh(payload, request.signal)
          return new Response(JSON.stringify(grant), { status: 200, headers: { ...BASE_HEADERS, 'Content-Type': 'application/json; charset=utf-8' } })
        }
        if (path === `${PREFIX}/me`) {
          if (request.method !== 'GET') throw new DesktopAuthError('invalid_request')
          native(request)
          const authorization = request.headers.get('authorization')
          if (!authorization || !/^Bearer dat_[A-Za-z0-9_-]{43}$/.test(authorization)) throw new DesktopAuthError('unauthenticated')
          const principal = await options.service.authenticate(authorization.slice(7), ['account.read'], request.signal)
          return new Response(JSON.stringify(principal), { status: 200, headers: { ...BASE_HEADERS, 'Content-Type': 'application/json; charset=utf-8' } })
        }
        throw new DesktopAuthError('invalid_request')
      } catch (cause) { return error(safeCode(cause)) }
    },
    dispose() { disposed = true; intents.clear() },
  }
}
