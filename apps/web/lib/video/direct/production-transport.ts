import dns from "node:dns/promises";
import https from "node:https";
import net from "node:net";
import { mcpDownloadInternals } from "../../mcp-download";
import type { CandidateDownloadTransport } from "../backend-runtime/collector";
import type { RunningHubV2Transport } from "../backends/runninghub-v2-protocol";
import { DIRECT_APP_ID, matchingPublishedSchema } from "./production-profile";
import { ORIGINAL_APP_ID, matchingOriginalPublishedSchema } from "./original-profile";

const ORIGIN = "https://www.runninghub.cn";
const MAX_RESPONSE = 2 * 1024 * 1024;
export type DirectFetch = (input: string | URL, init?: RequestInit) => Promise<Response>;
async function bounded<T>(outer: AbortSignal | undefined, ms: number, work: (signal: AbortSignal) => Promise<T>): Promise<T> {
  outer?.throwIfAborted();
  const controller = new AbortController(), signal = outer ? AbortSignal.any([outer, controller.signal]) : controller.signal;
  let stopped: (() => void) | undefined;
  const abort = new Promise<never>((_, reject) => { stopped = () => reject(new Error("direct_request_timeout")); signal.addEventListener("abort", stopped, { once: true }); });
  const timer = setTimeout(() => controller.abort(), ms);
  try { return await Promise.race([work(signal), abort]); }
  finally { clearTimeout(timer); signal.removeEventListener("abort", stopped!); controller.abort(); }
}
async function fetchChecked(send: DirectFetch, url: string | URL, init: RequestInit & { signal: AbortSignal }) {
  init.signal.throwIfAborted();
  const response = await send(url, init);
  if (init.signal.aborted) { void response.body?.cancel().catch(() => undefined); init.signal.throwIfAborted(); }
  return response;
}
async function responseBody(response: Response): Promise<string> {
  if (!response.body) throw new Error("direct_response_missing");
  const reader = response.body.getReader(), chunks: Uint8Array[] = []; let total = 0;
  try {
    for (;;) { const part = await reader.read(); if (part.done) break; total += part.value.byteLength;
      if (total > MAX_RESPONSE) throw new Error("direct_response_too_large"); chunks.push(part.value); }
    return Buffer.concat(chunks, total).toString("utf8");
  } finally { void reader.cancel().catch(() => undefined); try { reader.releaseLock(); } catch { /* 迟到读取由取消清理。 */ } }
}
function credential(value: string): void { if (!value || /\s/.test(value)) throw new Error("direct_credential_unavailable"); }
/** 固定供应商路径、禁止跳转、不重试；异常正文及请求绝不透传。 */
export function directHttpTransport(send: DirectFetch = fetch, outer?: AbortSignal, mode: "reference_video" | "original_images" = "reference_video"): RunningHubV2Transport {
  const appId = mode === "original_images" ? ORIGINAL_APP_ID : DIRECT_APP_ID;
  return async request => {
    if (![`${ORIGIN}/openapi/v2/run/ai-app/${appId}`, `${ORIGIN}/openapi/v2/query`].includes(request.url) || request.method !== "POST" || request.redirect !== "error") throw new Error("direct_request_rejected");
    try {
      return await bounded(outer ? (request.signal ? AbortSignal.any([outer, request.signal]) : outer) : request.signal, 30_000, async signal => {
        const response = await fetchChecked(send, request.url, { method: "POST", headers: request.headers, body: request.body, redirect: "error", signal });
        return { status: response.status, body: await responseBody(response) };
      });
    } catch { throw new Error("direct_transport_unavailable"); }
  };
}
export async function verifyDirectAccess(key: string, send: DirectFetch = fetch, outer?: AbortSignal, mode: "reference_video" | "original_images" = "reference_video"): Promise<{ authenticated: boolean; schemaMatches: boolean }> {
  const unavailable = { authenticated: false, schemaMatches: false };
  try {
    credential(key);
    // 官方只读接口同时声明 apiKey 参数和 Bearer；URL仅在此函数内使用，永不写日志。
    const url = new URL(`${ORIGIN}/api/webapp/apiCallDemo`); url.searchParams.set("webappId", mode === "original_images" ? ORIGINAL_APP_ID : DIRECT_APP_ID); url.searchParams.set("apiKey", key);
    return await bounded(outer, 10_000, async signal => {
      const response = await fetchChecked(send, url, { method: "GET", headers: { Authorization: `Bearer ${key}` }, redirect: "error", signal });
      if (!response.ok) { void response.body?.cancel().catch(() => undefined); return unavailable; }
      const data = JSON.parse(await responseBody(response));
      // 沿用既有带凭据只读响应合同；HTTP成功或公开页面本身不算认证。
      const authenticated = data?.code === 0 && Array.isArray(data.data?.nodeInfoList);
      return { authenticated, schemaMatches: authenticated && (mode === "original_images" ? matchingOriginalPublishedSchema : matchingPublishedSchema)(data.data.nodeInfoList) };
    });
  } catch { return unavailable; }
}
export async function verifyDirectCredentialAndSchema(key: string, send: DirectFetch = fetch, outer?: AbortSignal): Promise<boolean> {
  const result = await verifyDirectAccess(key, send, outer);
  return result.authenticated && result.schemaMatches;
}
export async function uploadDirectAsset(key: string, file: { name: string; mime: string; bytes: Buffer }, send: DirectFetch = fetch, outer?: AbortSignal): Promise<string> {
  credential(key);
  if (!/^[a-zA-Z0-9_.-]{1,100}$/.test(file.name) || !file.bytes.length || file.bytes.length > 150 * 1024 * 1024) throw new Error("direct_upload_invalid");
  try {
    const form = new FormData(); form.append("file", new Blob([new Uint8Array(file.bytes)], { type: file.mime }), file.name);
    return await bounded(outer, 120_000, async signal => {
    const response = await fetchChecked(send, `${ORIGIN}/openapi/v2/media/upload/binary`, { method: "POST", headers: { Authorization: `Bearer ${key}` }, body: form, redirect: "error", signal });
    const body = JSON.parse(await responseBody(response)), name = body?.data?.fileName;
    // 官方文档：ComfyUI节点使用 fileName，禁止误用标准模型的 download_url。
    if (!response.ok || body?.code !== 0 || typeof name !== "string" || !name.length || name.length > 500 ||
      !/^[A-Za-z0-9_./-]+$/.test(name) || name.startsWith("/") || name.split("/").some(p => !p || p === "." || p === "..")) throw new Error("invalid_upload_reply");
    return name;
    });
  } catch { throw new Error("direct_upload_unavailable"); }
}

/** 只使用已检查的IPv4地址；IPv6-only结果保守拒绝，避免地址表示别名绕过。 */
export const directPublicAddress = (address: string) => net.isIPv4(address) && mcpDownloadInternals.isPublicAddress(address);
export function directDownloadTransport(outer?: AbortSignal): CandidateDownloadTransport {
  return {
    resolveAddresses: async (host, signal) => {
      if (signal.aborted || outer?.aborted) throw new Error("direct_download_aborted");
      return (await dns.lookup(host, { all: true, family: 4, verbatim: true })).map(row => row.address);
    },
    request: ({ url, connectAddress, signal }) => new Promise((resolve, reject) => {
      if (url.protocol !== "https:" || url.username || url.password || url.port || !directPublicAddress(connectAddress)) return reject(new Error("direct_download_rejected"));
      const combined = outer ? AbortSignal.any([outer, signal]) : signal;
      const req = https.request(url, { method: "GET", agent: false, servername: url.hostname, signal: combined, maxHeaderSize: 32768,
        lookup: (_host, options, callback) => {
          if (options.all) callback(null, [{ address: connectAddress, family: 4 }]); else callback(null, connectAddress, 4);
        } }, response => {
          if (response.statusCode !== 200) { response.destroy(); req.destroy(); resolve({ status: response.statusCode ?? 0, body: (async function* () {})() }); return; }
          resolve({ status: response.statusCode ?? 0, body: (async function* () {
          try { for await (const chunk of response) yield Buffer.from(chunk); } finally { response.destroy(); req.destroy(); }
        })() }); });
      req.on("error", () => reject(new Error("direct_download_unavailable"))); req.end();
    }),
  };
}
