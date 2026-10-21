import { types } from 'node:util'
import {
  DESKTOP_MODEL_ROUTE, DesktopModelError,
  type ModelAdmission, type ModelEvidence, type ModelJson,
  type ModelPolicy, type ModelUsage,
} from './contracts'

const bad = (): never => { throw new DesktopModelError('invalid_request') }
const MAX_BYTES = 256 * 1024
const MAX_STRING_BYTES = 128 * 1024
const MAX_NODES = 8192
const forbidden = new Set(['__proto__', 'prototype', 'constructor'])
type JsonObject = Record<string, ModelJson>

// 按 JSON.stringify 的转义规则计字节；逐字符累计避免生成超额临时字符串。
function jsonStringBytes(value: string): number {
  if (value.length > MAX_STRING_BYTES) bad()
  let rawBytes = 0
  let jsonBytes = 2
  for (let index = 0; index < value.length; index++) {
    const code = value.charCodeAt(index)
    let raw = 0
    let escaped = 0
    if (code >= 0xd800 && code <= 0xdbff && index + 1 < value.length) {
      const next = value.charCodeAt(index + 1)
      if (next >= 0xdc00 && next <= 0xdfff) {
        raw = escaped = 4
        index++
      }
    }
    if (!raw) {
      raw = code <= 0x7f ? 1 : code <= 0x7ff ? 2 : 3
      escaped = code === 34 || code === 92 || code === 8 || code === 9 || code === 10 || code === 12 || code === 13
        ? 2 : code <= 31 || code >= 0xd800 && code <= 0xdfff ? 6 : raw
    }
    rawBytes += raw
    jsonBytes += escaped
    if (rawBytes > MAX_STRING_BYTES || jsonBytes > MAX_BYTES) bad()
  }
  return jsonBytes
}

// 先完整检查并复制，再做请求级校验或序列化；不调用输入的 toJSON/getter。
function boundedCopy(input: unknown): ModelJson {
  const seen = new Set<object>()
  let nodes = 0
  let bytes = 0
  const add = (size: number) => { bytes += size; if (bytes > MAX_BYTES) bad() }
  const visit = (value: unknown, depth: number): ModelJson => {
    if (++nodes > MAX_NODES || depth > 12) bad()
    if (value === null) { add(4); return null }
    if (typeof value === 'string') {
      add(jsonStringBytes(value))
      return value
    }
    if (typeof value === 'number') {
      if (!Number.isFinite(value)) bad()
      add(String(value).length)
      return value
    }
    if (typeof value === 'boolean') { add(value ? 4 : 5); return value }
    if (typeof value !== 'object' || seen.has(value)) bad()
    const source = value as object
    // Proxy 的反射 trap 可执行用户代码，必须在任何属性或原型访问前拒绝。
    if (types.isProxy(source)) bad()
    const proto = Object.getPrototypeOf(source)
    if (Array.isArray(value)) {
      if (proto !== Array.prototype || Object.getOwnPropertySymbols(value).length) bad()
      if (value.length > MAX_NODES - nodes) bad()
      seen.add(value)
      const result: ModelJson[] = []
      add(2)
      for (let index = 0; index < value.length; index++) {
        const descriptor = Object.getOwnPropertyDescriptor(value, String(index))
        if (!descriptor || !('value' in descriptor)) bad()
        if (index) add(1)
        result.push(visit((descriptor as PropertyDescriptor).value, depth + 1))
      }
      if (Object.keys(value).length !== value.length) bad()
      seen.delete(source)
      return result
    }
    if (proto !== Object.prototype && proto !== null) bad()
    if (Object.getOwnPropertySymbols(source).length) bad()
    seen.add(source)
    const result: JsonObject = Object.create(null) as JsonObject
    add(2)
    const keys = Object.keys(source)
    if (keys.length > MAX_NODES - nodes) bad()
    for (const [index, key] of keys.entries()) {
      if (forbidden.has(key)) bad()
      const descriptor = Object.getOwnPropertyDescriptor(value, key)
      if (!descriptor || !('value' in descriptor)) bad()
      if (index) add(1)
      add(jsonStringBytes(key) + 1)
      result[key] = visit((descriptor as PropertyDescriptor).value, depth + 1)
    }
    seen.delete(source)
    return result
  }
  const result = visit(input, 0)
  return result
}

function object(value: unknown): JsonObject {
  if (value === null || typeof value !== 'object' || Array.isArray(value)) bad()
  return value as JsonObject
}
function fields(value: unknown, required: string[], optional: string[] = []): JsonObject {
  const row = object(value)
  const allowed = new Set([...required, ...optional])
  for (const key of Object.keys(row)) if (!allowed.has(key)) bad()
  for (const key of required) if (!Object.hasOwn(row, key)) bad()
  return row
}
function string(value: unknown, max: number, nonempty = true): string {
  if (typeof value !== 'string' || value.length > max || (nonempty && !value.length) || /[\x00-\x1f\x7f]/u.test(value)) bad()
  return value as string
}
function count(value: unknown, positive = false): number {
  if (typeof value !== 'number' || !Number.isSafeInteger(value) || value < (positive ? 1 : 0) || value > 1e9) bad()
  return value as number
}
function positiveSafeInteger(value: unknown): void {
  if (typeof value !== 'number' || !Number.isSafeInteger(value) || value <= 0) bad()
}
export function parseOperationId(input: unknown): string {
  if (typeof input !== 'string' || input.length !== 36 || !/^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/.test(input)) bad()
  return input as string
}

export function parseAdmission(input: unknown): ModelAdmission {
  const root = fields(boundedCopy(input), ['operationId', 'requestKey', 'request'])
  parseOperationId(root.operationId)
  parseOperationId(root.requestKey)
  const request = fields(root.request, ['version', 'route', 'sessionId', 'boundaryId', 'messages'], ['system', 'tools'])
  if (request.version !== 1 || request.route !== DESKTOP_MODEL_ROUTE) bad()
  string(request.sessionId, 160)
  string(request.boundaryId, 160)
  if (request.system !== undefined && typeof request.system !== 'string') bad()
  if (!Array.isArray(request.messages) || request.messages.length < 1 || request.messages.length > 128) bad()
  const ids = new Set<string>()
  for (const rawMessage of request.messages as ModelJson[]) {
    const message = fields(rawMessage, ['id', 'role', 'content'], ['toolCallId', 'isError'])
    const id = string(message.id, 160)
    if (ids.has(id)) bad()
    ids.add(id)
    if (!['system', 'developer', 'user', 'assistant', 'tool'].includes(message.role as string)) bad()
    if (message.role === 'tool') {
      if (!Object.hasOwn(message, 'toolCallId')) bad()
      string(message.toolCallId, 160)
      if (Object.hasOwn(message, 'isError') && typeof message.isError !== 'boolean') bad()
    } else if (Object.hasOwn(message, 'toolCallId') || Object.hasOwn(message, 'isError')) bad()
    if (!Array.isArray(message.content) || message.content.length > 64) bad()
    for (const rawBlock of message.content as ModelJson[]) {
      const block = object(rawBlock)
      if (block.type === 'tool-call') {
        fields(block, ['type', 'id', 'name', 'arguments'])
        if (message.role !== 'assistant') bad()
        string(block.id, 160)
        string(block.name, 100)
        if (typeof block.arguments !== 'string') bad()
      } else {
        fields(block, ['type', 'text'])
        if (block.type !== 'text' && block.type !== 'reasoning') bad()
        if (block.type === 'reasoning' && message.role !== 'assistant') bad()
        if (typeof block.text !== 'string') bad()
      }
    }
  }
  if (request.tools !== undefined) {
    if (!Array.isArray(request.tools) || request.tools.length > 16) bad()
    const names = new Set<string>()
    for (const rawTool of request.tools as ModelJson[]) {
      const tool = fields(rawTool, ['name', 'description', 'parameters'])
      const name = string(tool.name, 100)
      if (names.has(name)) bad()
      names.add(name)
      if (typeof tool.description !== 'string') bad()
      object(tool.parameters)
    }
  }
  return root as unknown as ModelAdmission
}

function usage(input: unknown): ModelUsage {
  const row = fields(input, ['inputTokens', 'outputTokens'], ['cacheReadTokens', 'cacheWriteTokens', 'reasoningTokens', 'totalTokens'])
  const inputTokens = count(row.inputTokens)
  const outputTokens = count(row.outputTokens)
  const cacheRead = row.cacheReadTokens === undefined ? 0 : count(row.cacheReadTokens)
  const cacheWrite = row.cacheWriteTokens === undefined ? 0 : count(row.cacheWriteTokens)
  const reasoning = row.reasoningTokens === undefined ? 0 : count(row.reasoningTokens)
  const actualInput = inputTokens + cacheRead + cacheWrite
  const total = actualInput + outputTokens
  if (!Number.isSafeInteger(total) || actualInput > 1e9 || total > 1e9 || reasoning > outputTokens) bad()
  if (row.totalTokens !== undefined && count(row.totalTokens) !== total) bad()
  return row as unknown as ModelUsage
}

export function parseEvidence(input: unknown): ModelEvidence {
  const row = object(boundedCopy(input))
  if (row.kind === 'not_sent' || row.kind === 'unknown') {
    fields(row, ['kind'])
  } else if (row.kind === 'completed') {
    fields(row, ['kind', 'finishKind', 'outputDigest', 'usage'])
    if (!['stop', 'tool-calls', 'max-tokens', 'aborted', 'error'].includes(row.finishKind as string)) bad()
    if (typeof row.outputDigest !== 'string' || row.outputDigest.length !== 64 || !/^[0-9a-f]{64}$/.test(row.outputDigest)) bad()
    if (row.usage !== null) usage(row.usage)
  } else bad()
  return row as unknown as ModelEvidence
}

export function validatePolicy(policy: ModelPolicy): void {
  const row = fields(boundedCopy(policy), ['accountId', 'budgetId', 'revision', 'enabled', 'expiresAt', 'route', 'maxRequests', 'maxInputTokens', 'maxOutputTokens', 'inputReservation', 'outputReservation'])
  string(row.accountId, 160)
  string(row.budgetId, 160)
  count(row.revision, true)
  positiveSafeInteger(row.expiresAt)
  if (typeof row.enabled !== 'boolean' || row.route !== DESKTOP_MODEL_ROUTE) bad()
  count(row.maxRequests, true)
  const maxInput = count(row.maxInputTokens, true)
  const maxOutput = count(row.maxOutputTokens, true)
  const inputReservation = count(row.inputReservation, true)
  const outputReservation = count(row.outputReservation, true)
  if (inputReservation > maxInput || outputReservation > maxOutput) bad()
}

export function canonicalJson(value: unknown): string {
  const copy = boundedCopy(value)
  const ordered = (item: ModelJson): ModelJson => {
    if (Array.isArray(item)) return item.map(ordered)
    if (item !== null && typeof item === 'object') {
      const result: JsonObject = Object.create(null) as JsonObject
      for (const key of Object.keys(item).sort()) result[key] = ordered(item[key])
      return result
    }
    return item
  }
  return JSON.stringify(ordered(copy))
}
