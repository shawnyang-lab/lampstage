import { readdir, readFile, writeFile } from 'node:fs/promises'
import path from 'node:path'
import { parseArgs } from 'node:util'
import { PrismaClient } from '@prisma/client'
import { createDesktopAuthService } from '../lib/desktop-auth/service'
import { createPostgresDesktopAuthRepository } from '../lib/desktop-auth/postgres-repository'
import { listenDesktopAuthHttp } from '../lib/desktop-auth-http/node-server'
import { createLocalDesktopAuthFixture } from '../lib/desktop-auth-http/fixture'
import { withIsolatedAgentPostgres } from './tests/helpers/isolated-agent-postgres'

/** 手动本地验证服务；必须显式开启，临时数据库由现有隔离helper管理。 */
async function main(): Promise<void> {
  const { values } = parseArgs({ options: { 'isolated-local-fixture': { type: 'boolean' }, 'ready-file': { type: 'string' }, 'audit-file': { type: 'string' } } })
  if (!values['isolated-local-fixture']) throw new Error('desktop_auth_fixture_requires_explicit_flag')
  let stopped = false
  let resolveStop!: () => void
  const stop = new Promise<void>(resolve => { resolveStop = resolve })
  const requestStop = (): void => { stopped = true; resolveStop() }
  process.once('SIGINT', requestStop)
  process.once('SIGTERM', requestStop)
  process.stdin.setEncoding('utf8')
  process.stdin.on('data', text => { if (String(text).trim() === 'stop') requestStop() })
  await withIsolatedAgentPostgres(async url => {
    const client = new PrismaClient({ datasourceUrl: url, log: [] })
    let server: Awaited<ReturnType<typeof listenDesktopAuthHttp>> | undefined
    try {
      const migrations = path.resolve('prisma/migrations')
      for (const name of (await readdir(migrations)).filter(name => /^\d/.test(name)).sort()) {
        const sql = (await readFile(path.join(migrations, name, 'migration.sql'), 'utf8')).replace(/^\s*--.*$/gm, '')
        for (const statement of sql.split(';').map(part => part.trim()).filter(Boolean)) {
          try { await client.$executeRawUnsafe(statement) } catch { throw new Error('isolated_fixture_migration_failed') }
        }
      }
      const accounts = [{ id: 'fixture-merchant-a', label: '模拟商家A' }, { id: 'fixture-merchant-b', label: '模拟商家B' }] as const
      await client.user.createMany({ data: accounts.map(account => ({ id: account.id })) })
      const resolveAccount = async (id: string) => {
        if (!accounts.some(account => account.id === id)) return null
        const user = await client.user.findUnique({ where: { id }, select: { id: true } })
        return user ? { accountId: user.id, allowedScopes: ['account.read' as const] } : null
      }
      const service = createDesktopAuthService({ repository: createPostgresDesktopAuthRepository(client),
        authenticateBrowser: async context => typeof context === 'string' ? resolveAccount(context) : null, resolveAccount })
      if (stopped) return
      server = await listenDesktopAuthHttp(origin => {
        const fixture = createLocalDesktopAuthFixture({ origin, service, accounts })
        const audit: object[] = []
        let writes = Promise.resolve()
        return {
          async handle(request) {
            const response = await fixture.handle(request)
            if (values['audit-file'] && audit.length < 256) {
              const pathname = new URL(request.url).pathname
              const route = ['/desktop-auth/authorize', '/desktop-auth/confirm', '/desktop-auth/exchange', '/desktop-auth/refresh', '/desktop-auth/revoke', '/desktop-auth/me', '/fixture/login', '/fixture/continue'].includes(pathname) ? pathname : 'other'
              const supplied = request.headers.get('origin')
              const site = request.headers.get('sec-fetch-site')
              // 只记固定枚举和状态；不记录URL查询、请求体、Cookie、Authorization或身份令牌。
              audit.push({ route, method: request.method === 'GET' ? 'GET' : request.method === 'POST' ? 'POST' : 'other', status: response.status,
                origin: supplied === origin ? 'same' : supplied === null ? 'missing' : supplied === 'null' ? 'opaque' : 'other',
                site: site === null ? 'missing' : ['none', 'same-origin', 'same-site', 'cross-site'].includes(site) ? site : 'other' })
              const snapshot = JSON.stringify(audit, null, 2)
              writes = writes.then(() => writeFile(path.resolve(values['audit-file']!), snapshot, { encoding: 'utf8', mode: 0o600 }))
              await writes
            }
            return response
          },
          dispose() { fixture.dispose() },
        }
      })
      // 只输出公开loopback地址；没有数据库URL、cookie或token。
      const ready = { origin: server.origin, mode: 'isolated-local-fixture', pid: process.pid }
      if (values['ready-file']) await writeFile(path.resolve(values['ready-file']), JSON.stringify(ready), { encoding: 'utf8', mode: 0o600 })
      process.stdout.write(JSON.stringify(ready) + '\n')
      await stop
    } finally { await server?.close(); await client.$disconnect() }
  })
  process.stdin.pause()
}
void main().catch(() => { process.stderr.write('desktop_auth_fixture_failed\n'); process.exitCode = 1; process.stdin.pause() })
