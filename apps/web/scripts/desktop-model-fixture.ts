import { writeFile } from 'node:fs/promises'
import path from 'node:path'
import { parseArgs } from 'node:util'
import { withDesktopCombinedFixture } from './fixtures/desktop-combined'

/** Explicit local-only fake model fixture. Stdout contains public loopback origins only. */
async function main(): Promise<void> {
  const { values } = parseArgs({ options: {
    'isolated-local-model-fixture': { type: 'boolean' },
    'ready-file': { type: 'string' },
    'audit-file': { type: 'string' },
    'delay-ms': { type: 'string' },
  } })
  if (!values['isolated-local-model-fixture']) throw new Error('combined_fixture_explicit_flag_required')
  const rawDelay = values['delay-ms']
  if (rawDelay !== undefined && !/^(?:0|[1-9][0-9]{0,3})$/.test(rawDelay)) {
    throw new Error('combined_fixture_delay_invalid')
  }
  const delayMs = rawDelay === undefined ? undefined : Number(rawDelay)
  if (delayMs !== undefined && delayMs > 2000) throw new Error('combined_fixture_delay_invalid')

  let resolveStop!: () => void
  const stop = new Promise<void>(resolve => { resolveStop = resolve })
  const requestStop = (): void => resolveStop()
  const timeout = setTimeout(requestStop, 30 * 60 * 1000)
  process.once('SIGINT', requestStop)
  process.once('SIGTERM', requestStop)
  process.stdin.setEncoding('utf8')
  process.stdin.on('data', input => { if (String(input).trim() === 'stop') requestStop() })
  process.stdin.once('end', requestStop)
  process.stdin.resume()
  try {
    await withDesktopCombinedFixture(async fixture => {
      const ready = { authOrigin: fixture.authOrigin, modelOrigin: fixture.modelOrigin,
        mode: 'isolated-local-model-fixture' as const, pid: process.pid }
      if (values['ready-file']) await writeFile(path.resolve(values['ready-file']), JSON.stringify(ready),
        { encoding: 'utf8', mode: 0o600 })
      process.stdout.write(`${JSON.stringify(ready)}\n`)
      await stop
    }, { delayMs, auditFile: values['audit-file'] })
  } finally {
    clearTimeout(timeout)
    process.removeListener('SIGINT', requestStop)
    process.removeListener('SIGTERM', requestStop)
    process.stdin.pause()
  }
}

void main().catch(() => { process.stderr.write('desktop_model_fixture_failed\n'); process.exitCode = 1 })
