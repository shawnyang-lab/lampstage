import { createHash } from 'node:crypto'
import { DesktopModelError, type ModelBlock, type ModelUsage } from '../desktop-model/contracts'
import { canonicalJson, parseEvidence } from '../desktop-model/validation'
import {
  MODEL_FRAME_BYTES, MODEL_STREAM_BYTES, MODEL_STREAM_FRAMES,
  type GatewayChunk, type GatewayProtocol,
} from './contracts'

const invalid = (): never => { throw new DesktopModelError('invalid_request') }
const failure = {
  error: { code: 'GATEWAY_PROVIDER_FAILED', message: 'Provider failed' },
  aborted: { code: 'GATEWAY_PROVIDER_ABORTED', message: 'Provider aborted' },
} as const
type Row = Record<string, unknown>
type OpenBlock = { type: 'text' | 'reasoning' | 'tool-call'; text: string; closed: boolean; id?: string; name?: string }

function fields(value: unknown, required: string[], optional: string[] = []): Row {
  if (value === null || typeof value !== 'object' || Array.isArray(value)) invalid()
  const row = value as Row
  const allowed = new Set([...required, ...optional])
  if (Object.keys(row).some((key) => !allowed.has(key)) || required.some((key) => !Object.hasOwn(row, key))) invalid()
  return row
}
function index(value: unknown): number {
  if (typeof value !== 'number' || !Number.isSafeInteger(value) || value < 0 || value >= 64) invalid()
  return value as number
}
function valueString(value: unknown, nonempty = false): string {
  if (typeof value !== 'string' || (nonempty && !value.length)) invalid()
  return value as string
}
function validUsage(value: unknown): ModelUsage {
  if (value === null) invalid()
  parseEvidence({ kind: 'completed', finishKind: 'stop', outputDigest: '0'.repeat(64), usage: value })
  return value as ModelUsage
}

export function createGatewayProtocol(): GatewayProtocol {
  const blocks: OpenBlock[] = []
  const hash = createHash('sha256')
  let open = 0
  let usage: ModelUsage | null = null
  let last: Extract<GatewayChunk, { type: 'finish' }> | null = null
  let frames = 0
  let bytes = 0
  let digest: string | null = null

  return {
    push(input: unknown): GatewayChunk {
      if (last) invalid()
      // C1 的复制器拒绝代理、访问器、循环和超限 JSON；解析产生独立快照。
      const copied = JSON.parse(canonicalJson(input)) as unknown
      if (copied === null || typeof copied !== 'object' || Array.isArray(copied)) invalid()
      const root = copied as Row
      if (typeof root.type !== 'string') invalid()
      let chunk: GatewayChunk | undefined
      let commit: () => void = () => undefined
      switch (root.type) {
        case 'block-start': {
          fields(copied, ['type', 'index', 'blockType'])
          const at = index(root.index)
          if (usage || at !== blocks.length || !['text', 'reasoning', 'tool-call'].includes(root.blockType as string)) invalid()
          const kind = root.blockType as OpenBlock['type']
          chunk = { type: 'block-start', index: at, blockType: kind }
          commit = () => { blocks.push({ type: kind, text: '', closed: false }); open++ }
          break
        }
        case 'text-delta':
        case 'reasoning-delta': {
          fields(copied, ['type', 'index', 'text'])
          const at = index(root.index)
          const block = blocks[at]
          const text = valueString(root.text)
          if (usage || !block || block.closed || block.type !== (root.type === 'text-delta' ? 'text' : 'reasoning') || block.text.length + text.length > MODEL_STREAM_BYTES) invalid()
          chunk = { type: root.type, index: at, text }
          commit = () => { block.text += text }
          break
        }
        case 'tool-call-delta': {
          fields(copied, ['type', 'index', 'id', 'argumentsDelta'], ['name'])
          const at = index(root.index)
          const block = blocks[at]
          const id = valueString(root.id, true)
          const name = root.name === undefined ? undefined : valueString(root.name, true)
          const argumentsDelta = valueString(root.argumentsDelta)
          if (usage || !block || block.closed || block.type !== 'tool-call' || block.id && block.id !== id
            || block.name && name && block.name !== name || block.text.length + argumentsDelta.length > MODEL_STREAM_BYTES) invalid()
          chunk = name === undefined
            ? { type: 'tool-call-delta', index: at, id, argumentsDelta }
            : { type: 'tool-call-delta', index: at, id, name, argumentsDelta }
          commit = () => { block.id = id; if (name) block.name = name; block.text += argumentsDelta }
          break
        }
        case 'block-end': {
          fields(copied, ['type', 'index', 'block'])
          const at = index(root.index)
          const current = blocks[at]
          if (usage || !current || current.closed) invalid()
          const block = fields(root.block, current.type === 'tool-call'
            ? ['type', 'id', 'name', 'arguments'] : ['type', 'text'])
          if (block.type !== current.type) invalid()
          if (current.type === 'tool-call') {
            if (!current.id || !current.name || block.id !== current.id || block.name !== current.name || block.arguments !== current.text) invalid()
          } else if (block.text !== current.text) invalid()
          chunk = { type: 'block-end', index: at, block: block as ModelBlock }
          commit = () => { current.closed = true; open-- }
          break
        }
        case 'usage': {
          fields(copied, ['type', 'usage'])
          if (usage || open) invalid()
          const parsed = validUsage(root.usage)
          chunk = { type: 'usage', usage: parsed }
          commit = () => { usage = parsed }
          break
        }
        case 'finish': {
          fields(copied, ['type', 'reason'])
          if (open) invalid()
          const reason = fields(root.reason, ['kind'], ['failure'])
          if (reason.kind === 'error' || reason.kind === 'aborted') {
            fields(reason, ['kind', 'failure'])
            const supplied = fields(reason.failure, ['code', 'message'])
            const expected = failure[reason.kind]
            valueString(supplied.code, true)
            valueString(supplied.message, true)
            chunk = { type: 'finish', reason: { kind: reason.kind, failure: { ...expected } } }
          } else {
            fields(reason, ['kind'])
            if (reason.kind !== 'stop' && reason.kind !== 'tool-calls' && reason.kind !== 'max-tokens') invalid()
            chunk = { type: 'finish', reason: { kind: reason.kind as 'stop' | 'tool-calls' | 'max-tokens' } }
          }
          commit = () => { last = chunk as Extract<GatewayChunk, { type: 'finish' }> }
          break
        }
        default: invalid()
      }
      if (!chunk) invalid()
      const line = `${canonicalJson(chunk)}\n`
      // 以最大 UUID 和最大序号计入 envelope，保证仓库写入时仍在单帧限制内。
      const frame = JSON.stringify({ version: 1, operationId: '0'.repeat(36), seq: 4095, chunk }) + '\n'
      const frameBytes = Buffer.byteLength(frame)
      if (frameBytes > MODEL_FRAME_BYTES || frames + 1 > MODEL_STREAM_FRAMES
        || bytes + frameBytes > MODEL_STREAM_BYTES) invalid()
      commit()
      frames++
      bytes += frameBytes
      hash.update(line)
      return structuredClone(chunk as GatewayChunk)
    },
    finish() {
      if (!last) invalid()
      digest ??= hash.digest('hex')
      return structuredClone({ chunk: last as Extract<GatewayChunk, { type: 'finish' }>, usage, outputDigest: digest })
    },
  }
}
