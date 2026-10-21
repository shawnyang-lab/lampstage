import type { DesktopAuthService } from '../desktop-auth/contracts'

/** 身份由服务器可信cookie适配器提供，context不来源于客户端账号字段。 */
export interface BrowserIdentity { subject: string; label: string; context: unknown }
export interface DesktopAuthHttpOptions {
  origin: string
  service: DesktopAuthService
  browserIdentity(request: Request): Promise<BrowserIdentity | null>
  now?: () => number
}
export interface DesktopAuthHttpHandler { handle(request: Request): Promise<Response>; dispose(): void }
export interface DesktopAuthHttpServer { origin: string; close(): Promise<void> }
