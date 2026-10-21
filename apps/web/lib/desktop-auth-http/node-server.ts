import { createServer, type IncomingMessage, type ServerResponse } from 'node:http'
import type { Socket } from 'node:net'
import type { DesktopAuthHttpHandler, DesktopAuthHttpServer } from './contracts'

const LIMIT = 16 * 1024
const TIMEOUT = 5000
const HEADERS = { 'Cache-Control': 'no-store', 'Referrer-Policy': 'no-referrer', 'Content-Type': 'application/json; charset=utf-8' }

function reject(response: ServerResponse): void {
  if (!response.headersSent) response.writeHead(400, HEADERS)
  if (!response.writableEnded) response.end('{"error":"invalid_request"}')
}

async function receive(request: IncomingMessage): Promise<Uint8Array> {
  const chunks: Buffer[] = []
  let length = 0
  for await (const chunk of request) {
    const bytes = Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk)
    length += bytes.length
    if (length > LIMIT) throw new Error('body_limit')
    chunks.push(bytes)
  }
  return Buffer.concat(chunks, length)
}

export async function listenDesktopAuthHttp(factory: (origin: string) => DesktopAuthHttpHandler): Promise<DesktopAuthHttpServer> {
  const sockets = new Set<Socket>()
  let handler: DesktopAuthHttpHandler | undefined
  let origin = ''
  const operations = new Set<Promise<void>>()
  const controllers = new Set<AbortController>()
  const handle = async (request: IncomingMessage, response: ServerResponse): Promise<void> => {
    const controller = new AbortController()
    controllers.add(controller)
    const deadline = setTimeout(() => { controller.abort(); request.socket.destroy() }, TIMEOUT)
    response.once('close', () => { clearTimeout(deadline); if (!response.writableFinished) controller.abort() })
    try {
      const target = request.url
      const hosts = request.rawHeaders.filter((_, index) => index % 2 === 0 && request.rawHeaders[index].toLowerCase() === 'host')
      if (!handler || hosts.length !== 1 || request.headers.host !== new URL(origin).host ||
          !target || target.length > 4096 || !target.startsWith('/') || target.startsWith('//') ||
          target.includes('#') || /[\u0000-\u001f\u007f]/.test(target)) return reject(response)
      const bytes = await receive(request)
      const headers = new Headers()
      for (const [key, value] of Object.entries(request.headers)) {
        if (typeof value === 'string') headers.set(key, value)
        else if (Array.isArray(value)) for (const item of value) headers.append(key, item)
      }
      const webRequest = new Request(`${origin}${target}`, {
        method: request.method,
        headers,
        body: bytes.length ? Uint8Array.from(bytes).buffer : undefined,
        signal: controller.signal,
      })
      const result = await handler.handle(webRequest)
      response.writeHead(result.status, Object.fromEntries(result.headers))
      response.end(Buffer.from(await result.arrayBuffer()))
    } catch { reject(response) }
    finally { controllers.delete(controller); clearTimeout(deadline) }
  }
  const server = createServer((request, response) => {
    const operation = handle(request, response)
    operations.add(operation)
    void operation.then(() => operations.delete(operation), () => operations.delete(operation))
  })
  server.maxConnections = 64
  server.requestTimeout = TIMEOUT
  server.headersTimeout = TIMEOUT
  server.timeout = TIMEOUT
  server.keepAliveTimeout = TIMEOUT
  server.on('connection', socket => {
    sockets.add(socket)
    socket.setTimeout(TIMEOUT, () => socket.destroy())
    socket.on('close', () => sockets.delete(socket))
  })
  try {
    await new Promise<void>((resolve, rejectListen) => {
      server.once('error', rejectListen)
      server.listen(0, '127.0.0.1', () => { server.off('error', rejectListen); resolve() })
    })
    const address = server.address()
    if (!address || typeof address === 'string') throw new Error('listen')
    origin = `http://127.0.0.1:${address.port}`
    handler = factory(origin)
  } catch {
    for (const socket of sockets) socket.destroy()
    await new Promise<void>(resolve => server.close(() => resolve()))
    throw new Error('desktop_auth_http_unavailable')
  }
  let closed = false
  return {
    origin,
    async close() {
      if (closed) return
      closed = true
      handler?.dispose()
      for (const controller of controllers) controller.abort()
      for (const socket of sockets) socket.destroy()
      await new Promise<void>(resolve => server.close(() => resolve()))
      await Promise.allSettled([...operations])
    },
  }
}
