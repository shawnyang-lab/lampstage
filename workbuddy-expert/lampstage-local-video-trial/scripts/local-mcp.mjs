import { createInterface } from 'node:readline';
import { pathToFileURL } from 'node:url';
import { createLocalTools, toolCatalog, readExpertVersion } from './local-tools.mjs';

function errorResult(message) { return { isError: true, content: [{ type: 'text', text: JSON.stringify({ error: message }) }] }; }
function localResult(value) {
  const { images = [], ...result } = value;
  return { content: [{ type: 'text', text: JSON.stringify(result) }, ...images], structuredContent: result };
}
export function createMcpDispatcher({ localTools = createLocalTools(), apiTools = null, apiToolCatalog = [] } = {}) {
  const local = new Set(toolCatalog.map(x => x.name));
  const api = new Set(apiToolCatalog.map(x => x.name));
  if ([...local].some(name => api.has(name))) throw new Error('duplicate tool name');
  return async function dispatch(request) {
    if (!request || request.jsonrpc !== '2.0' || typeof request.method !== 'string') return request?.id === undefined ? null : { jsonrpc: '2.0', id: request.id ?? null, error: { code: -32600, message: 'Invalid Request' } };
    if (request.id === undefined) return null;
    const base = { jsonrpc: '2.0', id: request.id };
    try {
      if (request.method === 'initialize') return { ...base, result: { protocolVersion: '2024-11-05', capabilities: { tools: {} }, serverInfo: { name: 'lampstage-local-video-trial', version: await readExpertVersion() } } };
      if (request.method === 'ping') return { ...base, result: {} };
      if (request.method === 'tools/list') return { ...base, result: { tools: [...toolCatalog, ...apiToolCatalog] } };
      if (request.method === 'tools/call') {
        const name = request.params?.name;
        if (local.has(name)) return { ...base, result: localResult(await localTools.call(name, request.params?.arguments ?? {})) };
        if (api.has(name) && apiTools) return { ...base, result: await apiTools.call(name, request.params?.arguments ?? {}) };
        return { ...base, result: errorResult('unknown tool') };
      }
      return { ...base, error: { code: -32601, message: 'Method not found' } };
    } catch (e) {
      return { ...base, result: errorResult(e?.message || 'tool failed') };
    }
  };
}

export async function runStdio() {
  let apiTools = null, apiToolCatalog = [];
  try {
    const mod = await import('./api-tools.mjs');
    apiToolCatalog = mod.apiToolCatalog;
    apiTools = mod.createApiTools();
  } catch (e) {
    if (e?.code !== 'ERR_MODULE_NOT_FOUND' || !String(e.message).includes('api-tools.mjs')) throw e;
  }
  const dispatch = createMcpDispatcher({ apiTools, apiToolCatalog });
  const lines = createInterface({ input: process.stdin, crlfDelay: Infinity });
  for await (const line of lines) {
    let response;
    try { response = await dispatch(JSON.parse(line)); }
    catch { response = { jsonrpc: '2.0', id: null, error: { code: -32700, message: 'Parse error' } }; }
    if (response !== null) process.stdout.write(JSON.stringify(response) + '\n');
  }
}

if (process.argv[1] && pathToFileURL(process.argv[1]).href === import.meta.url) {
  runStdio().catch(() => { process.exitCode = 1; });
}
