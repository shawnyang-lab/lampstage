import type { DesktopAuthService } from '../desktop-auth/contracts'
import type {
  ModelBlock, ModelOperationView, ModelPolicy, ModelRecords, ModelRepository, ModelRequest, ModelUsage,
} from '../desktop-model/contracts'

export const MODEL_FRAME_BYTES = 64 * 1024
export const MODEL_STREAM_BYTES = 2 * 1024 * 1024
export const MODEL_STREAM_FRAMES = 4096
export type GatewayFinish = { kind: 'stop' | 'tool-calls' | 'max-tokens' }
  | { kind: 'error' | 'aborted'; failure: { code: string; message: string } }
export type GatewayChunk =
  | { type: 'block-start'; index: number; blockType: 'text' | 'reasoning' | 'tool-call' }
  | { type: 'text-delta' | 'reasoning-delta'; index: number; text: string }
  | { type: 'tool-call-delta'; index: number; id: string; name?: string; argumentsDelta: string }
  | { type: 'block-end'; index: number; block: ModelBlock }
  | { type: 'usage'; usage: ModelUsage }
  | { type: 'finish'; reason: GatewayFinish }
export interface GatewayEnvelope { version: 1; operationId: string; seq: number; chunk: GatewayChunk }
export interface GatewayStreamState { nextSeq: number; totalBytes: number; terminal: boolean }
export interface GatewayRecords extends ModelRecords {
  getStream(operationId: string): Promise<GatewayStreamState | null>
  readEvents(operationId: string, after: number, limit: number): Promise<GatewayEnvelope[]>
  // 仅服务器内部调用；同事务检查顺序/字节/终态，并同时增加持久计数。
  appendEvent(operationId: string, chunk: GatewayChunk): Promise<GatewayEnvelope>
}
export interface GatewayRepository extends ModelRepository {
  transactStream<T>(accountId: string, operation: (records: GatewayRecords) => Promise<T>): Promise<T>
  // 可信服务器装配入口，不是公开HTTP功能。
  setPolicy(policy: ModelPolicy): Promise<void>
}
export interface GatewayProvider {
  // 本批只能注入明确 fake；不接受URL、密钥，也不执行工具。
  stream(request: ModelRequest, signal: AbortSignal): AsyncIterable<GatewayChunk>
}
export interface GatewayDependencies {
  repository: GatewayRepository
  auth: Pick<DesktopAuthService, 'authenticate'>
  provider: GatewayProvider
  now?: () => number
  maxOperations?: number
  maxJobs?: number
  pollIntervalMs?: number
  runTimeoutMs?: number
  streamTimeoutMs?: number
}
export interface GatewaySnapshot { operation: ModelOperationView; stream: GatewayStreamState }
export interface DesktopModelGateway {
  create(accessToken: unknown, input: unknown, signal?: AbortSignal): Promise<GatewaySnapshot>
  read(accessToken: unknown, operationId: unknown, signal?: AbortSignal): Promise<GatewaySnapshot>
  cancel(accessToken: unknown, operationId: unknown, signal?: AbortSignal): Promise<GatewaySnapshot>
  events(accessToken: unknown, operationId: unknown, after: number, signal?: AbortSignal): AsyncIterable<GatewayEnvelope>
  close(): Promise<void>
}

// 协议验证器保留有限block状态；push返回快照，finish只在iterator结束后写入。
export interface GatewayProtocol {
  push(input: unknown): GatewayChunk
  finish(): { chunk: Extract<GatewayChunk, { type: 'finish' }>; usage: ModelUsage | null; outputDigest: string }
}
