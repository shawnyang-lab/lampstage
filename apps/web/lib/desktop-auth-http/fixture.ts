import { randomBytes, timingSafeEqual } from 'node:crypto'
import type { DesktopAuthService } from '../desktop-auth/contracts'
import { parseAuthorization } from '../desktop-auth/validation'
import { createDesktopAuthHttp } from './handler'
import type { DesktopAuthHttpHandler } from './contracts'

const random = (): string => randomBytes(32).toString('base64url')
const escape = (value: string): string => value.replace(/[&<>"']/g, character => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[character]!)
const headers = { 'Cache-Control': 'no-store', 'Referrer-Policy': 'same-origin', 'X-Content-Type-Options': 'nosniff',
  'Content-Security-Policy': "default-src 'none'; form-action 'self'; base-uri 'none'; frame-ancestors 'none'" }
const failed = (): Response => new Response('本地验证请求无效。', { status: 400, headers })
function cookie(request: Request, name: string): string | undefined {
  const found = (request.headers.get('cookie') ?? '').split(';').map(part => part.trim()).filter(part => part.startsWith(`${name}=`))
  const value = found.length === 1 ? found[0]!.slice(name.length + 1) : ''
  return /^[A-Za-z0-9_-]{43}$/.test(value) ? value : undefined
}
function equal(left: string | undefined, right: string): boolean {
  return left !== undefined && left.length === right.length && timingSafeEqual(Buffer.from(left), Buffer.from(right))
}
function unique(params: URLSearchParams, names: readonly string[]): boolean {
  return params.size === names.length && names.every(name => params.getAll(name).length === 1)
}

/** 只在隔离库/loopback使用；模拟账户选择不是密码登录，也不能接入生产用户。 */
export function createLocalDesktopAuthFixture(options: {
  origin: string; service: DesktopAuthService
  accounts: readonly [{ id: string; label: string }, { id: string; label: string }]
}): DesktopAuthHttpHandler {
  const { origin, service, accounts } = options
  if (!/^http:\/\/127\.0\.0\.1:[1-9][0-9]{0,4}$/.test(origin) || new URL(origin).origin !== origin
    || accounts[0].id === accounts[1].id) throw new Error('desktop_auth_fixture_invalid')
  const login = new Map<string, { csrf: string; binding: string; target: string; expiresAt: number }>()
  const sessions = new Map<string, { account: typeof accounts[number]; expiresAt: number }>()
  const continuations = new Map<string, { session: string; target: string; expiresAt: number }>()
  let disposed = false
  const clean = (): void => {
    const now = Date.now()
    for (const map of [login, sessions, continuations]) for (const [key, entry] of map) if (entry.expiresAt <= now) map.delete(key)
  }
  const identity = async (request: Request) => {
    clean()
    const session = sessions.get(cookie(request, 'lampstage_fixture_session') ?? '')
    return session ? { subject: session.account.id, label: session.account.label, context: session.account.id } : null
  }
  const core = createDesktopAuthHttp({ origin, service, browserIdentity: identity })
  return {
    async handle(request) {
      try {
        if (disposed || request.signal.aborted || request.url.length > 4096) return failed()
        const url = new URL(request.url)
        if (url.origin !== origin || url.hash || url.username || url.password) return failed()
        clean()
        if (request.method === 'GET' && url.pathname === '/desktop-auth/authorize') {
          const names = ['clientId', 'redirectUri', 'state', 'codeChallenge', 'codeChallengeMethod', 'scopes']
          if (url.searchParams.has('deviceLabel')) names.push('deviceLabel')
          if (!unique(url.searchParams, names) || !request.url.startsWith(`${origin}/desktop-auth/authorize?`)) return failed()
          const input = Object.fromEntries(url.searchParams)
          parseAuthorization({ ...input, scopes: input.scopes!.split(' ') })
          if (login.size >= 128) return failed()
          const id = random(), csrf = random(), binding = random()
          login.set(id, { csrf, binding, target: url.pathname + url.search, expiresAt: Date.now() + 300_000 })
          return new Response(`<!doctype html><html lang="zh-CN"><meta charset="utf-8"><title>Lampstage 本地账号验证</title><main><h1>Lampstage 本地账号验证</h1><p>此页面使用隔离测试数据，请选择模拟商家。不会连接真实账号或产生费用。</p><form method="post" action="/fixture/login"><input type="hidden" name="intent" value="${id}"><input type="hidden" name="csrf" value="${csrf}">${accounts.map((account, index) => `<button name="merchant" value="${index}" type="submit">使用${escape(account.label)}</button>`).join('')}</form></main></html>`, {
            headers: { ...headers, 'Content-Type': 'text/html; charset=utf-8', 'Set-Cookie': `lampstage_fixture_login=${binding}; HttpOnly; SameSite=Strict; Path=/fixture` },
          })
        }
        if (request.method === 'POST' && url.pathname === '/fixture/login' && !url.search) {
          if (request.headers.get('origin') !== origin || (request.headers.has('sec-fetch-site') && request.headers.get('sec-fetch-site') !== 'same-origin')
            || !/^application\/x-www-form-urlencoded(?:;\s*charset=utf-8)?$/i.test(request.headers.get('content-type') ?? '')) return failed()
          // Node宿主先限16KiB；这里再限制fixture表单的独立入口。
          const reader = request.body?.getReader()
          if (!reader) return failed()
          let size = 0
          const parts: Uint8Array[] = []
          const lifetime = AbortSignal.any([request.signal, AbortSignal.timeout(5000)])
          let stop!: () => void
          const aborted = new Promise<never>((_, reject) => {
            stop = () => reject(new Error('fixture_request_aborted'))
            lifetime.addEventListener('abort', stop, { once: true })
            if (lifetime.aborted) stop()
          })
          try {
            for (;;) {
              const chunk = await Promise.race([reader.read(), aborted])
              if (chunk.done) break
              size += chunk.value.byteLength
              if (size > 4096) return failed()
              parts.push(chunk.value)
            }
          } finally { lifetime.removeEventListener('abort', stop); void reader.cancel().catch(() => {}) }
          const data = new URLSearchParams(new TextDecoder('utf-8', { fatal: true }).decode(Buffer.concat(parts)))
          if (!unique(data, ['intent', 'csrf', 'merchant']) || !['0', '1'].includes(data.get('merchant')!)) return failed()
          const id = data.get('intent')!, entry = login.get(id)
          if (!entry || !equal(data.get('csrf') ?? undefined, entry.csrf) || !equal(cookie(request, 'lampstage_fixture_login'), entry.binding)
            || entry.expiresAt <= Date.now() || request.signal.aborted || sessions.size >= 256 || continuations.size >= 128) return failed()
          login.delete(id)
          const session = random(), ticket = random()
          sessions.set(session, { account: accounts[Number(data.get('merchant'))]!, expiresAt: Date.now() + 3_600_000 })
          continuations.set(ticket, { session, target: entry.target, expiresAt: Date.now() + 300_000 })
          return new Response(null, { status: 303, headers: { ...headers, Location: `/fixture/continue?ticket=${ticket}`,
            'Set-Cookie': `lampstage_fixture_session=${session}; HttpOnly; SameSite=Strict; Path=/` } })
        }
        if (request.method === 'GET' && url.pathname === '/fixture/continue' && unique(url.searchParams, ['ticket'])) {
          const id = url.searchParams.get('ticket')!, entry = continuations.get(id)
          if (!entry || !equal(cookie(request, 'lampstage_fixture_session'), entry.session)) return failed()
          continuations.delete(id)
          return core.handle(new Request(`${origin}${entry.target}`, { headers: request.headers, signal: request.signal }))
        }
        return core.handle(request)
      } catch { return failed() }
    },
    dispose() { disposed = true; login.clear(); sessions.clear(); continuations.clear(); core.dispose() },
  }
}
