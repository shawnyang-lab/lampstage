import type { ModelRequest } from '../desktop-model/contracts'
import type { GatewayChunk, GatewayProvider } from './contracts'

export interface FakeModelProviderOptions {
  mode?: 'text' | 'tool' | 'missing-usage' | 'throw'
  delayMs?: number
  onCall?: () => void
}

function aborted(): Error { return new Error('synthetic aborted') }
function wait(delayMs: number, signal: AbortSignal): Promise<void> {
  if (signal.aborted) return Promise.reject(aborted())
  if (!delayMs) return Promise.resolve()
  return new Promise((resolve, reject) => {
    const timer = setTimeout(() => { signal.removeEventListener('abort', onAbort); resolve() }, delayMs)
    const onAbort = () => { clearTimeout(timer); signal.removeEventListener('abort', onAbort); reject(aborted()) }
    signal.addEventListener('abort', onAbort, { once: true })
    if (signal.aborted) onAbort()
  })
}

export function createFakeModelProvider(options: FakeModelProviderOptions = {}): GatewayProvider {
  const mode = options.mode ?? 'text'
  const delayMs = options.delayMs ?? 0
  if (!Number.isSafeInteger(delayMs) || delayMs < 0 || delayMs > 60_000) throw new TypeError('invalid fake delay')
  return {
    async *stream(request: ModelRequest, signal: AbortSignal): AsyncIterable<GatewayChunk> {
      if (signal.aborted) throw aborted()
      options.onCall?.()
      if (mode === 'throw') throw new Error('synthetic provider failure')
      const chunks: GatewayChunk[] = []
      if (mode === 'tool') {
        const id = 'fake-tool-0'
        const name = 'lampstage_demo_image'
        const argumentsDelta = JSON.stringify({ actionId: request.boundaryId })
        chunks.push(
          { type: 'block-start', index: 0, blockType: 'tool-call' },
          { type: 'tool-call-delta', index: 0, id, name, argumentsDelta },
          { type: 'block-end', index: 0, block: { type: 'tool-call', id, name, arguments: argumentsDelta } },
        )
      } else {
        const reasoning = '这是固定的模拟推理。'
        const text = '这是固定的模拟回复。'
        chunks.push(
          { type: 'block-start', index: 0, blockType: 'reasoning' },
          { type: 'reasoning-delta', index: 0, text: reasoning },
          { type: 'block-end', index: 0, block: { type: 'reasoning', text: reasoning } },
          { type: 'block-start', index: 1, blockType: 'text' },
          { type: 'text-delta', index: 1, text },
          { type: 'block-end', index: 1, block: { type: 'text', text } },
        )
      }
      if (mode !== 'missing-usage') chunks.push({ type: 'usage', usage: { inputTokens: 8, outputTokens: 12, reasoningTokens: mode === 'tool' ? 0 : 4, cacheReadTokens: 0, cacheWriteTokens: 0, totalTokens: 20 } })
      chunks.push({ type: 'finish', reason: { kind: mode === 'tool' ? 'tool-calls' : 'stop' } })
      for (const chunk of chunks) {
        await wait(delayMs, signal)
        if (signal.aborted) throw aborted()
        yield chunk
      }
    },
  }
}
