import { createServer, type IncomingMessage, type ServerResponse } from 'node:http'
import type { Socket } from 'node:net'
import { TextDecoder } from 'node:util'
import { DesktopModelError, type ModelErrorCode } from '../desktop-model/contracts'
import { parseOperationId } from '../desktop-model/validation'
import type { DesktopModelGateway, GatewayEnvelope } from './contracts'

const BODY_LIMIT = 256 * 1024
const BODY_TIMEOUT = 5000
const HEADERS = {
  'Cache-Control': 'no-store',
  'X-Content-Type-Options': 'nosniff',
  'Connection': 'close',
  'Content-Type': 'application/json; charset=utf-8',
} as const
const EVENT_HEADERS = { ...HEADERS, 'Content-Type': 'application/x-ndjson; charset=utf-8' }
const COLLECTION = '/desktop-model/operations'
const ERROR_STATUS: Record<ModelErrorCode, number> = {
  invalid_request: 400, unauthenticated: 401, forbidden: 403, not_found: 404,
  conflict: 409, policy_changed: 409, quota_exceeded: 429,
  request_unsettled: 409, capacity_exceeded: 503, backend_unavailable: 503,
  aborted: 503,
}

function failure(error: unknown): { code: ModelErrorCode; status: number } {
  const code = error instanceof DesktopModelError ? error.code : 'backend_unavailable'
  return { code, status: ERROR_STATUS[code] }
}

function send(response: ServerResponse, status: number, body: unknown): void {
  if (response.destroyed || response.writableEnded) return
  if (!response.headersSent) response.writeHead(status, HEADERS)
  response.end(JSON.stringify(body))
}

function bad(): never { throw new DesktopModelError('invalid_request') }

function headerValues(request: IncomingMessage, name: string): string[] {
  const values: string[] = []
  for (let index = 0; index < request.rawHeaders.length; index += 2) {
    if (request.rawHeaders[index].toLowerCase() === name) values.push(request.rawHeaders[index + 1])
  }
  return values
}

function checkHeaders(request: IncomingMessage, host: string): string {
  const hosts = headerValues(request, 'host')
  const authorizations = headerValues(request, 'authorization')
  if (hosts.length !== 1 || hosts[0] !== host || authorizations.length !== 1) bad()
  for (let index = 0; index < request.rawHeaders.length; index += 2) {
    const name = request.rawHeaders[index].toLowerCase()
    if (name === 'origin' || name === 'cookie' || name.startsWith('sec-fetch-') || name === 'content-encoding') bad()
  }
  const authorization = authorizations[0]
  if (authorization.length > 4096 || !/^Bearer [^\s]+$/.test(authorization)) {
    throw new DesktopModelError('unauthenticated')
  }
  return authorization.slice(7)
}

function parseTarget(request: IncomingMessage): { kind: 'create' | 'read' | 'events' | 'cancel'; id?: string; after?: number } {
  const raw = request.url
  if (!raw || raw.length > 4096 || !raw.startsWith('/') || raw.startsWith('//') || raw.includes('#') || /[\u0000-\u001f\u007f]/.test(raw)) bad()
  let target: URL
  try { target = new URL(raw, 'http://127.0.0.1') } catch { return bad() }
  if (`${target.pathname}${target.search}` !== raw) bad()
  if (target.pathname === COLLECTION && request.method === 'POST' && !target.search) return { kind: 'create' }
  const match = /^\/desktop-model\/operations\/([^/]+)(\/events|\/cancel)?$/.exec(target.pathname)
  if (!match) bad()
  const id = parseOperationId(match[1])
  if (match[2] === '/events' && request.method === 'GET') {
    if (target.searchParams.size !== 1 || !target.searchParams.has('after')) bad()
    const rawAfter = target.searchParams.get('after')
    if (!rawAfter || !/^(?:-1|0|[1-9][0-9]*)$/.test(rawAfter)) bad()
    const after = Number(rawAfter)
    if (!Number.isSafeInteger(after)) bad()
    return { kind: 'events', id, after }
  }
  if (target.search) bad()
  if (!match[2] && request.method === 'GET') return { kind: 'read', id }
  if (match[2] === '/cancel' && request.method === 'POST') return { kind: 'cancel', id }
  return bad()
}

function requireJson(request: IncomingMessage): void {
  const values = headerValues(request, 'content-type')
  if (values.length !== 1 || !/^application\/json(?:;\s*charset=utf-8)?$/i.test(values[0])) bad()
}

async function receiveJson(request: IncomingMessage, signal: AbortSignal, timeoutMs: number): Promise<unknown> {
  requireJson(request)
  if (signal.aborted) throw new DesktopModelError('aborted')
  const chunks: Buffer[] = []
  let remaining = BODY_LIMIT
  const timeout = setTimeout(() => { request.destroy() }, timeoutMs)
  const onAbort = () => request.destroy()
  signal.addEventListener('abort', onAbort, { once: true })
  if (signal.aborted) onAbort()
  try {
    for await (const chunk of request.iterator({ destroyOnReturn: false })) {
      if (signal.aborted) throw new DesktopModelError('aborted')
      const bytes: Buffer = Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk)
      if (bytes.length > remaining) bad()
      remaining -= bytes.length
      chunks.push(Buffer.from(bytes))
    }
    const decoded = new TextDecoder('utf-8', { fatal: true }).decode(Buffer.concat(chunks, BODY_LIMIT - remaining))
    return JSON.parse(decoded) as unknown
  } catch (error) {
    if (signal.aborted) throw new DesktopModelError('aborted')
    if (error instanceof DesktopModelError) throw error
    return bad()
  } finally {
    clearTimeout(timeout)
    signal.removeEventListener('abort', onAbort)
  }
}

async function requireNoBody(request: IncomingMessage, signal: AbortSignal): Promise<void> {
  if (request.headers['content-length'] !== undefined && request.headers['content-length'] !== '0') bad()
  if (request.headers['transfer-encoding'] !== undefined) bad()
  if (signal.aborted) throw new DesktopModelError('aborted')
  const onAbort = () => request.destroy()
  signal.addEventListener('abort', onAbort, { once: true })
  if (signal.aborted) onAbort()
  try {
    for await (const chunk of request) {
      if (signal.aborted) throw new DesktopModelError('aborted')
      if (Buffer.byteLength(chunk) !== 0) bad()
    }
  } finally {
    signal.removeEventListener('abort', onAbort)
  }
}

function writeFrame(response: ServerResponse, frame: GatewayEnvelope, signal: AbortSignal, timeoutMs: number): Promise<void> {
  if (signal.aborted || response.destroyed) return Promise.reject(new DesktopModelError('aborted'))
  if (response.write(`${JSON.stringify(frame)}\n`)) return Promise.resolve()
  return new Promise<void>((resolve, reject) => {
    const cleanup = () => {
      clearTimeout(timeout)
      response.off('drain', onDrain)
      response.off('close', onClose)
      response.off('error', onClose)
      signal.removeEventListener('abort', onClose)
    }
    const onDrain = () => { cleanup(); resolve() }
    const onClose = () => { cleanup(); reject(new DesktopModelError('aborted')) }
    const timeout = setTimeout(onClose, timeoutMs)
    response.once('drain', onDrain)
    response.once('close', onClose)
    response.once('error', onClose)
    signal.addEventListener('abort', onClose, { once: true })
    if (signal.aborted || response.destroyed) onClose()
  })
}

export async function listenDesktopModelHttp(
  gateway: DesktopModelGateway,
  options: { maxConnections?: number; bodyTimeoutMs?: number; writeTimeoutMs?: number } = {},
): Promise<{ origin: string; close(): Promise<void> }> {
  const maxConnections = options.maxConnections ?? 32
  const bodyTimeoutMs = options.bodyTimeoutMs ?? BODY_TIMEOUT
  const writeTimeoutMs = options.writeTimeoutMs ?? BODY_TIMEOUT
  if (!Number.isSafeInteger(maxConnections) || maxConnections < 1 || maxConnections > 128 ||
      ![bodyTimeoutMs, writeTimeoutMs].every(value => Number.isSafeInteger(value) && value > 0 && value <= 60_000)) bad()
  const sockets = new Set<Socket>()
  const controllers = new Set<AbortController>()
  const handlers = new Set<Promise<void>>()
  let active = 0
  let closing = false
  let host = ''

  const handle = async (request: IncomingMessage, response: ServerResponse): Promise<void> => {
    const controller = new AbortController()
    controllers.add(controller)
    const abort = () => controller.abort()
    const closeResponse = () => { if (!response.writableFinished) abort() }
    request.once('aborted', abort)
    response.once('close', closeResponse)
    try {
      if (closing) throw new DesktopModelError('backend_unavailable')
      const token = checkHeaders(request, host)
      const target = parseTarget(request)
      if (target.kind === 'create' || target.kind === 'cancel') {
        const input = await receiveJson(request, controller.signal, bodyTimeoutMs)
        if (target.kind === 'cancel') {
          if (input === null || typeof input !== 'object' || Array.isArray(input) || Object.keys(input).length !== 0) bad()
          send(response, 200, await gateway.cancel(token, target.id!, controller.signal))
        } else send(response, 200, await gateway.create(token, input, controller.signal))
      } else {
        await requireNoBody(request, controller.signal)
        if (target.kind === 'read') send(response, 200, await gateway.read(token, target.id!, controller.signal))
        else {
          const iterator = gateway.events(token, target.id!, target.after!, controller.signal)[Symbol.asyncIterator]()
          try {
            // 第一帧前完成唯一握手，错误游标可以返回400；握手期间断连也有取消负责人。
            let next = await iterator.next()
            if (controller.signal.aborted) throw new DesktopModelError('aborted')
            response.writeHead(200, EVENT_HEADERS)
            while (!next.done) {
              await writeFrame(response, next.value, controller.signal, writeTimeoutMs)
              next = await iterator.next()
            }
            if (!response.writableEnded) response.end()
          } finally {
            await iterator.return?.()
          }
        }
      }
    } catch (error) {
      const result = failure(error)
      if (!response.headersSent) send(response, result.status, { error: result.code })
      else if (!response.destroyed && !response.writableEnded) response.destroy()
    } finally {
      request.off('aborted', abort)
      response.off('close', closeResponse)
      controllers.delete(controller)
    }
  }

  const server = createServer((request, response) => {
    if (closing || active >= maxConnections) {
      send(response, 503, { error: 'capacity_exceeded' })
      return
    }
    active++
    const pending = handle(request, response)
    handlers.add(pending)
    void pending.then(
      () => { handlers.delete(pending); active-- },
      () => { handlers.delete(pending); active-- },
    )
  })
  server.maxConnections = maxConnections
  server.requestTimeout = bodyTimeoutMs
  server.headersTimeout = Math.max(bodyTimeoutMs, 1000)
  server.keepAliveTimeout = bodyTimeoutMs
  server.on('connection', socket => {
    sockets.add(socket)
    socket.on('close', () => sockets.delete(socket))
  })
  try {
    await new Promise<void>((resolve, reject) => {
      const onError = (error: Error) => { server.off('listening', onListening); reject(error) }
      const onListening = () => { server.off('error', onError); resolve() }
      server.once('error', onError)
      server.once('listening', onListening)
      server.listen(0, '127.0.0.1')
    })
  } catch {
    for (const socket of sockets) socket.destroy()
    throw new DesktopModelError('backend_unavailable')
  }
  const address = server.address()
  if (!address || typeof address === 'string') {
    server.close()
    throw new DesktopModelError('backend_unavailable')
  }
  host = `127.0.0.1:${address.port}`
  let closePromise: Promise<void> | undefined
  return {
    origin: `http://${host}`,
    close() {
      if (closePromise) return closePromise
      closing = true
      closePromise = (async () => {
        const stopped = new Promise<void>(resolve => server.close(() => resolve()))
        for (const controller of controllers) controller.abort()
        let failed = false
        try { await gateway.close() } catch { failed = true }
        finally {
          await Promise.allSettled([...handlers])
          for (const socket of sockets) socket.destroy()
          await stopped
        }
        if (failed) throw new DesktopModelError('backend_unavailable')
      })()
      return closePromise
    },
  }
}
