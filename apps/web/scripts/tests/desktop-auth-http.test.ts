import assert from 'node:assert/strict'
import test from 'node:test'
import { createHash } from 'node:crypto'
import { connect } from 'node:net'
import { request as httpRequest } from 'node:http'
import { createDesktopAuthService, createMemoryDesktopAuthRepository } from '../../lib/desktop-auth'
import { createDesktopAuthHttp, listenDesktopAuthHttp } from '../../lib/desktop-auth-http'
import { createLocalDesktopAuthFixture } from '../../lib/desktop-auth-http/fixture'

const verifier = 'A'.repeat(43)
const state = 'B'.repeat(43)
const redirectUri = 'http://127.0.0.1:49152/oauth/callback'
const challenge = createHash('sha256').update(verifier).digest('base64url')

// 原生端口不能使用会自动附加Sec-Fetch-Mode的Node fetch。
async function nativeFetch(url: string, init: { method?: string; headers?: Record<string, string>; body?: string } = {}): Promise<Response> {
  return new Promise((resolve, reject) => {
    const req = httpRequest(url, { method: init.method ?? 'GET', headers: init.headers, agent: false }, response => {
      const chunks: Buffer[] = []
      response.on('data', chunk => chunks.push(Buffer.from(chunk)))
      response.on('error', reject)
      response.on('end', () => resolve(new Response(response.statusCode === 204 ? null : Buffer.concat(chunks), { status: response.statusCode, headers: response.headers as Record<string, string> })))
    })
    req.on('error', () => reject(new Error('test_native_http_failed')))
    req.end(init.body)
  })
}

function fixture() {
  let now = 1_700_000_000_000
  const service = createDesktopAuthService({
    repository: createMemoryDesktopAuthRepository(), now: () => now,
    authenticateBrowser: async context => typeof context === 'string' && ['owner', 'other'].includes(context)
      ? { accountId: context, allowedScopes: ['account.read'] } : null,
    resolveAccount: async accountId => ['owner', 'other'].includes(accountId)
      ? { accountId, allowedScopes: ['account.read'] } : null,
  })
  const factory = (origin: string) => createDesktopAuthHttp({
    origin, service, now: () => now,
    browserIdentity: async request => {
      const match = /(?:^|;\s*)id=(owner|other)(?:;|$)/.exec(request.headers.get('cookie') ?? '')
      return match ? { subject: match[1], label: match[1] === 'owner' ? '<owner&"\'>' : 'Other', context: match[1] } : null
    },
  })
  const params = new URLSearchParams({ clientId: 'lampstage-desktop', redirectUri, state, codeChallenge: challenge,
    codeChallengeMethod: 'S256', scopes: 'account.read' })
  return { service, factory, params, advance: (ms: number) => { now += ms } }
}

function form(html: string) {
  const intent = /name="intent" value="([^"]+)"/.exec(html)?.[1]
  const csrf = /name="csrf" value="([^"]+)"/.exec(html)?.[1]
  assert.ok(intent && csrf)
  return { intent, csrf }
}

function assertConsentPageHeaders(response: Response) {
  assert.equal(response.headers.get('referrer-policy'), 'same-origin')
  const policy = response.headers.get('content-security-policy')
  assert.equal(policy, `default-src 'none'; form-action 'self' ${new URL(redirectUri).origin}; base-uri 'none'; frame-ancestors 'none'`)
  assert.doesNotMatch(policy!, /\*/)
}

function assertFixturePageHeaders(response: Response) {
  assert.equal(response.headers.get('referrer-policy'), 'same-origin')
  const policy = response.headers.get('content-security-policy')
  assert.equal(policy, "default-src 'none'; form-action 'self'; base-uri 'none'; frame-ancestors 'none'")
  assert.doesNotMatch(policy!, /\*/)
}

async function open(origin: string, params: URLSearchParams) {
  const response = await fetch(`${origin}/desktop-auth/authorize?${params}`, { headers: { Cookie: 'id=owner' } })
  assert.equal(response.status, 200)
  assertConsentPageHeaders(response)
  const page = await response.text()
  return { ...form(page), page, cookie: response.headers.get('set-cookie')!.split(';')[0] }
}

async function confirm(origin: string, data: { intent: string; csrf: string; cookie: string }, options: {
  cookie?: string; csrf?: string; identity?: string; origin?: string; decision?: string; fetchSite?: string
} = {}) {
  return fetch(`${origin}/desktop-auth/confirm`, {
    method: 'POST', redirect: 'manual',
    headers: { Origin: options.origin ?? origin, 'Content-Type': 'application/x-www-form-urlencoded',
      Cookie: `id=${options.identity ?? 'owner'}; ${options.cookie ?? data.cookie}`,
      ...(options.fetchSite ? { 'Sec-Fetch-Site': options.fetchSite } : {}) },
    body: new URLSearchParams({ intent: data.intent, csrf: options.csrf ?? data.csrf, decision: options.decision ?? 'approve' }),
  })
}

async function raw(origin: string, request: string): Promise<string> {
  const port = Number(new URL(origin).port)
  return new Promise((resolve, reject) => {
    const socket = connect(port, '127.0.0.1')
    let output = ''
    socket.setEncoding('utf8')
    socket.on('connect', () => socket.end(request))
    socket.on('data', data => { output += data })
    socket.on('end', () => resolve(output))
    socket.on('error', reject)
  })
}

test('浏览器授权确认绑定可信身份、cookie和CSRF，重放不能再签发', async () => {
  const f = fixture()
  const server = await listenDesktopAuthHttp(f.factory)
  try {
    const data = await open(server.origin, f.params)
    assert.match(data.page, /&lt;owner&amp;&quot;&#39;&gt;/)
    assert.doesNotMatch(data.page, /<owner/)
    assert.match(data.page, /name="decision" value="approve"/)
    const wrongSubject = await confirm(server.origin, data, { identity: 'other' })
    assert.equal(wrongSubject.status, 403)
    const wrongCookie = await confirm(server.origin, data, { cookie: 'lampstage_desktop_intent=' + 'Z'.repeat(43) })
    assert.equal(wrongCookie.status, 403)
    const wrongCsrf = await confirm(server.origin, data, { csrf: 'Z'.repeat(43) })
    assert.equal(wrongCsrf.status, 403)
    assert.equal((await confirm(server.origin, data, { origin: 'https://evil.example' })).status, 403)
    assert.equal((await confirm(server.origin, data, { origin: 'null' })).status, 403)
    assert.equal((await confirm(server.origin, data, { fetchSite: 'cross-site' })).status, 403)
    const approved = await confirm(server.origin, data)
    assert.equal(approved.status, 303)
    assert.equal(approved.headers.get('referrer-policy'), 'no-referrer')
    const callback = new URL(approved.headers.get('location')!)
    assert.equal(callback.origin + callback.pathname, redirectUri)
    assert.equal(callback.searchParams.get('state'), state)
    const code = callback.searchParams.get('code')!
    assert.equal(/^dca_[A-Za-z0-9_-]{43}$/.test(code), true)
    assert.equal((await confirm(server.origin, data)).status, 403)
    const exchanged = await nativeFetch(`${server.origin}/desktop-auth/exchange`, { method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ clientId: 'lampstage-desktop', redirectUri, code, codeVerifier: verifier }) })
    assert.equal(exchanged.status, 200)
    assert.equal(exchanged.headers.get('referrer-policy'), 'no-referrer')
    const grant = await exchanged.json() as { accessToken: string; refreshToken: string }
    const me = await nativeFetch(`${server.origin}/desktop-auth/me`, { headers: { Authorization: `Bearer ${grant.accessToken}` } })
    assert.equal(me.status, 200)
    const principal = await me.json() as Record<string, unknown>
    assert.equal(principal.accountId, 'owner')
    assert.equal('accessToken' in principal, false)
    const refreshed = await nativeFetch(`${server.origin}/desktop-auth/refresh`, { method: 'POST',
      headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ clientId: 'lampstage-desktop', refreshToken: grant.refreshToken }) })
    assert.equal(refreshed.status, 200)
    const next = await refreshed.json() as { refreshToken: string }
    assert.equal((await nativeFetch(`${server.origin}/desktop-auth/revoke`, { method: 'POST', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ clientId: 'lampstage-desktop', refreshToken: next.refreshToken }) })).status, 204)
  } finally { await server.close() }
})

test('拒绝、到期、严格字段和原生请求来源限制', async () => {
  const f = fixture()
  const server = await listenDesktopAuthHttp(f.factory)
  try {
    const data = await open(server.origin, f.params)
    const denied = await confirm(server.origin, data, { decision: 'deny' })
    assert.equal(denied.status, 303)
    const location = new URL(denied.headers.get('location')!)
    assert.equal(location.searchParams.get('error'), 'access_denied')
    assert.equal(location.searchParams.get('state'), state)
    assert.equal(location.searchParams.has('code'), false)
    const expired = await open(server.origin, f.params)
    f.advance(300_000)
    assert.equal((await confirm(server.origin, expired)).status, 403)
    const duplicate = new URLSearchParams(f.params)
    duplicate.append('state', state)
    assert.equal((await fetch(`${server.origin}/desktop-auth/authorize?${duplicate}`, { headers: { Cookie: 'id=owner' } })).status, 400)
    const extra = new URLSearchParams(f.params)
    extra.set('accountId', 'other')
    assert.equal((await fetch(`${server.origin}/desktop-auth/authorize?${extra}`, { headers: { Cookie: 'id=owner' } })).status, 400)
    const native = `${server.origin}/desktop-auth/exchange`
    const forbiddenHeaders: Array<Record<string, string>> = [{ Origin: server.origin }, { 'Sec-Fetch-Site': 'none' }]
    for (const headers of forbiddenHeaders) {
      const response = await nativeFetch(native, { method: 'POST', headers: { ...headers, 'Content-Type': 'application/json' }, body: '{}' })
      assert.equal(response.status, 403)
    }
    const oversized = await nativeFetch(native, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: ' '.repeat(16385) })
    assert.equal(oversized.status, 400)
    const duplicateBody = await fetch(`${server.origin}/desktop-auth/confirm`, { method: 'POST',
      headers: { Origin: server.origin, 'Content-Type': 'application/x-www-form-urlencoded', Cookie: `id=owner; ${data.cookie}` },
      body: `intent=${data.intent}&csrf=${data.csrf}&decision=approve&decision=deny` })
    assert.equal(duplicateBody.status, 400)
    const poisoned = await nativeFetch(native, { method: 'POST', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ clientId: 'lampstage-desktop', code: 'SECRET_SHOULD_NOT_LEAK', redirectUri, codeVerifier: verifier }) })
    const problem = await poisoned.text()
    assert.equal(poisoned.status, 400)
    assert.equal(problem.includes('SECRET_SHOULD_NOT_LEAK'), false)
    assert.deepEqual(JSON.parse(problem), { error: 'invalid_request' })
  } finally { await server.close() }
})

test('真实socket拒绝重复Host、absolute-form及错误Host', async () => {
  const f = fixture()
  const server = await listenDesktopAuthHttp(f.factory)
  try {
    const host = new URL(server.origin).host
    const requests = [
      `GET /desktop-auth/me HTTP/1.1\r\nHost: ${host}\r\nHost: ${host}\r\nConnection: close\r\n\r\n`,
      `GET http://${host}/desktop-auth/me HTTP/1.1\r\nHost: ${host}\r\nConnection: close\r\n\r\n`,
      `GET /desktop-auth/me HTTP/1.1\r\nHost: evil.example\r\nConnection: close\r\n\r\n`,
    ]
    for (const request of requests) {
      const result = await raw(server.origin, request)
      assert.match(result, /^HTTP\/1\.1 400 /)
      assert.equal(result.includes('evil.example'), false)
    }
  } finally { await server.close() }
})

// fixture的账户只能由服务端固定映射，浏览器提交的merchant不是账户ID。
function localFixture() {
  const f = fixture()
  return { params: f.params, server: listenDesktopAuthHttp(origin => createLocalDesktopAuthFixture({
    origin, service: f.service,
    accounts: [{ id: 'owner', label: '模拟商家A <&>' }, { id: 'other', label: '模拟商家B' }],
  })) }
}

async function selection(origin: string, params: URLSearchParams) {
  const response = await fetch(`${origin}/desktop-auth/authorize?${params}`, { redirect: 'manual' })
  assert.equal(response.status, 200)
  assertFixturePageHeaders(response)
  const page = await response.text()
  const fields = form(page)
  const cookie = response.headers.get('set-cookie')!
  return { ...fields, page, cookie: cookie.split(';')[0], attributes: cookie }
}

async function selectMerchant(origin: string, data: { intent: string; csrf: string; cookie: string }, merchant: string,
  options: { csrf?: string; cookie?: string; origin?: string; fetchSite?: string; extra?: string } = {}) {
  return fetch(`${origin}/fixture/login`, { method: 'POST', redirect: 'manual', headers: {
    Origin: options.origin ?? origin, 'Content-Type': 'application/x-www-form-urlencoded',
    Cookie: options.cookie ?? data.cookie,
    ...(options.fetchSite ? { 'Sec-Fetch-Site': options.fetchSite } : {}),
  }, body: `intent=${encodeURIComponent(data.intent)}&csrf=${encodeURIComponent(options.csrf ?? data.csrf)}&merchant=${encodeURIComponent(merchant)}${options.extra ?? ''}` })
}

test('本地fixture显式选择A/B；可信session决定授权身份', async () => {
  const f = localFixture()
  const server = await f.server
  try {
    const chosen = await selection(server.origin, f.params)
    assert.equal(/使用模拟商家A &lt;&amp;&gt;/.test(chosen.page), true)
    assert.equal(/使用模拟商家B/.test(chosen.page), true)
    assert.equal(/模拟商家A <&>/.test(chosen.page), false)
    assert.equal(/HttpOnly; SameSite=Strict; Path=\/fixture/.test(chosen.attributes), true)
    assert.equal((await nativeFetch(`${server.origin}/desktop-auth/me`, { headers: { Cookie: 'id=other' } })).status, 401)
    const picked = await selectMerchant(server.origin, chosen, '1')
    assert.equal(picked.status, 303)
    const sessionCookie = picked.headers.get('set-cookie')!.split(';')[0]
    assert.equal(/HttpOnly; SameSite=Strict; Path=\//.test(picked.headers.get('set-cookie')!), true)
    const continuation = picked.headers.get('location')!
    assert.equal(new URL(continuation, server.origin).pathname, '/fixture/continue')
    const consent = await fetch(new URL(continuation, server.origin), { headers: { Cookie: `id=owner; ${sessionCookie}` } })
    assert.equal(consent.status, 200)
    assertConsentPageHeaders(consent)
    const page = await consent.text()
    assert.equal(/当前账号：模拟商家B/.test(page), true)
    const intent = form(page)
    const intentCookie = consent.headers.get('set-cookie')!.split(';')[0]
    const approved = await confirm(server.origin, { ...intent, cookie: intentCookie }, { identity: 'owner', cookie: `${sessionCookie}; ${intentCookie}` })
    assert.equal(approved.status, 303)
    const callback = new URL(approved.headers.get('location')!)
    assert.equal(callback.searchParams.get('state'), state)
    const code = callback.searchParams.get('code')!
    assert.equal(/^dca_[A-Za-z0-9_-]{43}$/.test(code), true)
    const exchanged = await nativeFetch(`${server.origin}/desktop-auth/exchange`, { method: 'POST', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ clientId: 'lampstage-desktop', redirectUri, code, codeVerifier: verifier }) })
    assert.equal(exchanged.status, 200)
    const grant = await exchanged.json() as { accessToken: string }
    const me = await nativeFetch(`${server.origin}/desktop-auth/me`, { headers: { Authorization: `Bearer ${grant.accessToken}` } })
    assert.equal(me.status, 200)
    assert.equal((await me.json() as { accountId: string }).accountId, 'other')
  } finally { await server.close() }
})

test('本地fixture登录绑定Origin、CSRF及cookie，拒绝未知商家和重复字段', async () => {
  const f = localFixture()
  const server = await f.server
  try {
    const data = await selection(server.origin, f.params)
    assert.equal((await selectMerchant(server.origin, data, '0', { origin: 'https://evil.example' })).status, 400)
    assert.equal((await selectMerchant(server.origin, data, '0', { origin: 'null' })).status, 400)
    assert.equal((await selectMerchant(server.origin, data, '0', { fetchSite: 'cross-site' })).status, 400)
    assert.equal((await selectMerchant(server.origin, data, '0', { csrf: 'Z'.repeat(43) })).status, 400)
    assert.equal((await selectMerchant(server.origin, data, '0', { cookie: 'lampstage_fixture_login=' + 'Z'.repeat(43) })).status, 400)
    assert.equal((await selectMerchant(server.origin, data, 'other')).status, 400)
    assert.equal((await selectMerchant(server.origin, data, '2')).status, 400)
    assert.equal((await selectMerchant(server.origin, data, '0', { extra: '&merchant=1' })).status, 400)
    assert.equal((await selectMerchant(server.origin, data, '0', { extra: '&accountId=other' })).status, 400)
    const valid = await selectMerchant(server.origin, data, '0')
    assert.equal(valid.status, 303)
    assert.equal((await selectMerchant(server.origin, data, '1')).status, 400)
  } finally { await server.close() }
})

test('本地fixture继续票据绑定session且只能消费一次', async () => {
  const f = localFixture()
  const server = await f.server
  try {
    const data = await selection(server.origin, f.params)
    const picked = await selectMerchant(server.origin, data, '0')
    assert.equal(picked.status, 303)
    const sessionCookie = picked.headers.get('set-cookie')!.split(';')[0]
    const continuation = new URL(picked.headers.get('location')!, server.origin)
    assert.equal((await fetch(continuation, { headers: { Cookie: 'id=owner' } })).status, 400)
    assert.equal((await fetch(continuation, { headers: { Cookie: `lampstage_fixture_session=${'Z'.repeat(43)}` } })).status, 400)
    assert.equal((await fetch(continuation, { headers: { Cookie: `${sessionCookie}; ${sessionCookie}` } })).status, 400)
    assert.equal((await fetch(`${continuation}&ticket=duplicate`, { headers: { Cookie: sessionCookie } })).status, 400)
    assert.equal((await fetch(continuation, { headers: { Cookie: sessionCookie } })).status, 200)
    assert.equal((await fetch(continuation, { headers: { Cookie: sessionCookie } })).status, 400)
  } finally { await server.close() }
})
