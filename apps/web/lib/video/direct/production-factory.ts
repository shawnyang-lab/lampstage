import { createHash } from "node:crypto";
import { access, mkdir, mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { constants } from "node:fs";
import path from "node:path";
import { S3Client } from "@aws-sdk/client-s3";
import type { PrismaClient, VideoPermitAccount } from "@prisma/client";
import { prisma } from "../../db";
import { resolvePoolCredential } from "../pool-credentials";
import { assertCallMotionReady } from "../../video-calls/assets";
import type { FrozenAsset } from "../../video-calls/contract";
import { originalInputDigest } from "../../video-calls/original-contract";
import { inspectOriginalImage } from "../../assets/image-content";
import { inspectMotionSource, inspectVideoOutput, normalizeDirectOutput, mediaReadiness, type MediaInfo } from "../media";
import { privateDownloadTo } from "../storage";
import { createCandidateCollector, type CandidateDownloadTransport, type CandidateMediaProbe, type CandidateStorage } from "../backend-runtime/collector";
import { createRunningHubV2Backend } from "../backends/runninghub-v2";
import { buildRunningHubV2QueryRequest, parseRunningHubV2Query } from "../backends/runninghub-v2-protocol";
import type { VideoResultsResult, VideoTaskReference } from "../backends/contracts";
import { directBindingValid, originalBindingValid, type DirectRuntime } from "./contracts";
import { directProductionConfig, originalProductionConfig } from "./production-config";
import { collectDirectOutputs } from "./production-outputs";
import { directApplication, directConfiguration, directValues } from "./production-profile";
import { originalApplication, originalConfiguration, originalValues } from "./original-profile";
import { configuredSingleCallRoute, configuredOriginalCallRoute, DIRECT_SINGLE_CALL_ROUTE, ORIGINAL_SINGLE_CALL_ROUTE } from "./route";
import { createDirectCandidateStorage } from "./production-storage";
import { verifyProductionStorageReadiness } from "./production-storage-readiness";
import { directDownloadTransport, directHttpTransport, directPublicAddress, uploadDirectAsset, verifyDirectAccess, type DirectFetch } from "./production-transport";
import { runningHubRetryableFailure } from "./failure";

const MAX_BYTES = 150 * 1024 * 1024;
const hash = (bytes: Uint8Array) => createHash("sha256").update(bytes).digest("hex");
type Account = Pick<VideoPermitAccount, "id" | "provider" | "credential_ref" | "enabled" | "health" | "cooldown_until" | "max_concurrency" | "capabilities"> & { secret_ciphertext?: string | null; deleted_at?: Date | null };
export interface DirectProductionDependencies {
  mode?: "reference_video" | "original_images";
  env?: NodeJS.ProcessEnv; db?: PrismaClient; signal?: AbortSignal; fetch?: DirectFetch;
  accounts?: () => Promise<(Account & { unknownPermits: number })[]>;
  storage?: CandidateStorage; download?: CandidateDownloadTransport; probeCandidate?: CandidateMediaProbe;
  normalizeCandidate?: (bytes: Uint8Array, signal: AbortSignal) => Promise<Uint8Array>;
  readAsset?: (asset: FrozenAsset) => Promise<Buffer>; probeSource?: (bytes: Buffer) => Promise<MediaInfo>;
  mediaReady?: () => Promise<boolean>;
}

async function inTemp<T>(env: NodeJS.ProcessEnv, work: (dir: string) => Promise<T>): Promise<T> {
  const root = path.resolve(env.VIDEO_WORK_ROOT || path.join(process.cwd(), ".video-work"), "direct-single-call");
  await mkdir(root, { recursive: true });
  const dir = await mkdtemp(path.join(root, "check-"));
  try { return await work(dir); } finally { if (dir.startsWith(root + path.sep)) await rm(dir, { recursive: true, force: true }); }
}
async function configuredStorage(env: NodeJS.ProcessEnv, signal?: AbortSignal) {
  const fields = [env.R2_ENDPOINT, env.R2_ACCESS_KEY_ID, env.R2_SECRET_ACCESS_KEY, env.VIDEO_R2_BUCKET];
  if (fields.some(Boolean) || env.VIDEO_STORAGE_PROBE_KEY !== undefined) {
    if (!fields.every(Boolean)) throw new Error("direct_storage_unconfigured");
    const client = new S3Client({
      endpoint: env.R2_ENDPOINT, region: env.VIDEO_R2_REGION || env.S3_REGION || "auto", maxAttempts: 1,
      forcePathStyle: env.VIDEO_R2_FORCE_PATH_STYLE !== undefined ? env.VIDEO_R2_FORCE_PATH_STYLE.trim().toLowerCase() === "true" : /r2\.cloudflarestorage\.com$/i.test(env.R2_ENDPOINT!),
      credentials: { accessKeyId: env.R2_ACCESS_KEY_ID!, secretAccessKey: env.R2_SECRET_ACCESS_KEY! },
    });
    signal?.addEventListener("abort", () => client.destroy(), { once: true });
    // 只读认证验证存储可达；显式探针配置仅检查受控对象。
    try { await verifyProductionStorageReadiness(client, env.VIDEO_R2_BUCKET!, env.VIDEO_STORAGE_PROBE_KEY, signal); }
    catch { client.destroy(); throw new Error("direct_storage_unavailable"); }
    return createDirectCandidateStorage({ signal, s3: { bucket: env.VIDEO_R2_BUCKET!, client } });
  }
  if (env.NODE_ENV === "production" && !env.VIDEO_STORAGE_DIR) throw new Error("direct_storage_unconfigured");
  const localRoot = path.resolve(env.VIDEO_STORAGE_DIR || path.join(process.cwd(), ".video-private"));
  await access(localRoot, constants.R_OK | constants.W_OK);
  return createDirectCandidateStorage({ signal, localRoot });
}

/** 装配阶段仅进行只读认证/映射核验；绝不上传、提交或创建试用任务。 */
export async function createProductionDirectState(deps: DirectProductionDependencies = {}) {
  const cancel = new AbortController();
  deps = { ...deps, signal: deps.signal ? AbortSignal.any([deps.signal, cancel.signal]) : cancel.signal };
  const env = deps.env ?? process.env, mode = deps.mode ?? "reference_video", original = mode === "original_images";
  const readConfig = () => original ? originalProductionConfig(env) : directProductionConfig(env);
  const referenceRouteReady = () => { try { return configuredSingleCallRoute(env) === DIRECT_SINGLE_CALL_ROUTE; } catch { return false; } };
  const originalRouteReady = () => { try { return configuredOriginalCallRoute(env) === ORIGINAL_SINGLE_CALL_ROUTE; } catch { return false; } };
  const config = readConfig(), reasons: string[] = [];
  const result = (runtime?: DirectRuntime, recoveryReady = false) => {
    if (!runtime) cancel.abort();
    return { runtime, readiness: { ready: reasons.length === 0, recoveryReady, reasons, configurationId: config.configurationId } };
  };
  if (!config.enabled) reasons.push("direct_disabled");
  if (!config.valid) {
    reasons.push("direct_config_unavailable");
    // 原创原ID恢复只使用冻结尺寸；新提交尺寸坏掉时仍可查询，但必须有合法下载域。
    if (!config.hosts.length || config.hosts.some(h => !/^(?:[a-z0-9](?:[a-z0-9-]*[a-z0-9])?\.)+[a-z]{2,}$/.test(h))) return result();
  }
  if (original && !originalRouteReady()) reasons.push("original_backend_unavailable");
  if (!original && !referenceRouteReady()) reasons.push("direct_route_unavailable");
  if (deps.signal?.aborted) { reasons.push("direct_interrupted"); return result(); }
  let storage: CandidateStorage, accounts: (Account & { unknownPermits: number })[];
  try { storage = deps.storage ?? await configuredStorage(env, deps.signal); }
  catch { reasons.push("direct_storage_unavailable"); return result(); }
  try {
    if (!await (deps.mediaReady ?? mediaReadiness)()) reasons.push("direct_media_unavailable");
    accounts = await (deps.accounts ?? (async () => {
      const db = deps.db ?? prisma;
      const rows = await db.videoPermitAccount.findMany({ where: { provider: "runninghub" } });
      return Promise.all(rows.map(async row => ({ ...row, unknownPermits: await db.videoPermit.count({ where: { account_id: row.id, status: "unknown" } }) })));
    }))();
  } catch { reasons.push("direct_dependencies_unavailable"); return result(); }
  const keys = new Map<string, string>(), authenticated = new Set<string>(), verified = new Set<string>();
  for (const account of accounts) {
    const ref = account.credential_ref, key = resolvePoolCredential(account, env);
    if (account.provider === "runninghub" && ref && /^RUNNINGHUB_API_KEY_[A-Z0-9_]+$/.test(ref) && key && !/\s/.test(key)) keys.set(ref, key);
  }
  const credentialUnchanged = (ref: string) => {
    const account = accounts.find(a => a.credential_ref === ref);
    return Boolean(account && resolvePoolCredential(account, env) === keys.get(ref));
  };
  // 同一凭据不能登记成多个账号来虚增并发名额。
  const duplicated = new Set<string>();
  for (const account of accounts) {
    const key = keys.get(account.credential_ref ?? "");
    if (key && accounts.filter(a => keys.get(a.credential_ref ?? "") === key).length > 1) duplicated.add(key);
  }
  await Promise.all([...keys].map(async ([ref, key]) => {
    // 关闭新提交或发布schema漂移不阻断原回执查询，原凭据仍须通过只读认证。
    const access = await verifyDirectAccess(key, deps.fetch, deps.signal, mode);
    if (access.authenticated) authenticated.add(ref);
    if (access.authenticated && access.schemaMatches) verified.add(ref);
  }));
  const eligible = accounts.some(a => a.provider === "runninghub" && a.enabled && (a.health === "ok" || (a.health === "cooling" && a.cooldown_until && a.cooldown_until.getTime() <= Date.now())) &&
    (!a.cooldown_until || a.cooldown_until.getTime() <= Date.now()) && Number.isSafeInteger(a.max_concurrency) && a.max_concurrency > 0 && a.max_concurrency <= 5 &&
    a.capabilities.includes(original ? "original_images" : "single_call") && a.unknownPermits === 0 && verified.has(a.credential_ref ?? "") && !duplicated.has(keys.get(a.credential_ref ?? "") ?? ""));
  if (!eligible) reasons.push("direct_account_unavailable");
  const readyForRecovery = () => {
    const current = readConfig();
    return JSON.stringify(current.hosts) === JSON.stringify(config.hosts) &&
      !deps.signal?.aborted && !reasons.includes("direct_media_unavailable");
  };
  const readyForSubmission = () => readConfig().enabled && readConfig().valid && readConfig().configurationId === config.configurationId &&
    (original ? originalRouteReady() : referenceRouteReady()) && readyForRecovery();
  const read = deps.readAsset ?? (asset => inTemp(env, async dir => {
    const file = path.join(dir, "asset.bin");
    await privateDownloadTo(asset.key, file, { expectedBytes: asset.size_bytes, maxBytes: MAX_BYTES, signal: deps.signal });
    return readFile(file);
  }));
  const sourceProbe = deps.probeSource ?? (bytes => inTemp(env, async dir => {
    const file = path.join(dir, "source.mp4"); await writeFile(file, bytes, { flag: "wx", signal: deps.signal });
    return inspectMotionSource(file, deps.signal);
  }));
  const media = deps.probeCandidate ?? { inspect: (bytes: Uint8Array, signal: AbortSignal) => inTemp(env, async dir => {
    const combined = deps.signal ? AbortSignal.any([deps.signal, signal]) : signal;
    const file = path.join(dir, "candidate.mp4"); await writeFile(file, bytes, { flag: "wx", signal: combined });
    return inspectVideoOutput(file, combined);
  }) };
  const normalize = deps.normalizeCandidate ?? ((bytes: Uint8Array, signal: AbortSignal) => inTemp(env, async dir => {
    const combined = deps.signal ? AbortSignal.any([deps.signal, signal]) : signal;
    const source = path.join(dir, "original.mp4"), output = path.join(dir, "normalized.mp4");
    await writeFile(source, bytes, { flag: "wx", signal: combined });
    await normalizeDirectOutput(source, output, combined);
    return readFile(output, { signal: combined });
  }));
  const collectorDeps = { storage, media, normalize, signal: deps.signal, transport: deps.download ?? directDownloadTransport(deps.signal),
    policy: { allowedHosts: config.hosts, allowAddress: directPublicAddress, maxBytes: MAX_BYTES, timeoutMs: 120_000, durationToleranceSeconds: 1, portraitOutput: true } };
  const runtime: DirectRuntime = {
    cancel: () => cancel.abort(),
    env, mode, configuration: id => original ? originalConfiguration(id, config.width, config.height) : directConfiguration(id, config.width, config.height, config.outputPolicy ?? null),
    credentialConfigured: ref => readyForSubmission() && verified.has(ref) && credentialUnchanged(ref) && !duplicated.has(keys.get(ref) ?? "") &&
      accounts.some(a => !a.deleted_at && a.credential_ref === ref && Number.isSafeInteger(a.max_concurrency) && a.max_concurrency >= 1 && a.max_concurrency <= 5),
    recoveryConfigured: binding => readyForRecovery() && (original ? originalBindingValid(binding) : directBindingValid(binding)) && authenticated.has(binding.credentialRef) && credentialUnchanged(binding.credentialRef) &&
      accounts.some(a => a.id === binding.accountId && a.provider === "runninghub" && a.credential_ref === binding.credentialRef),
    accountConfigured: (id, ref, maxConcurrency) => runtime.credentialConfigured(ref) && Number.isSafeInteger(maxConcurrency) && maxConcurrency >= 1 && maxConcurrency <= 5 &&
      accounts.some(a => !a.deleted_at && a.id === id && a.provider === "runninghub" && a.credential_ref === ref),
    async prepare(call, binding) {
      if (!runtime.credentialConfigured(binding.credentialRef)) throw new Error("direct_credential_unavailable");
      if ((call.version === 2) !== original) throw new Error("direct_mode_mismatch");
      if (!/:0:[0-2]$/.test(binding.attemptId)) throw new Error("direct_attempt_invalid");
      const jobId = binding.attemptId.replace(/:0:[0-2]$/, "");
      const all = call.version === 1 ? [call.motion, ...call.references] : call.references, bytes: Buffer[] = [];
      for (const asset of all) {
        if (deps.signal?.aborted || !asset.key.startsWith(`videos/${jobId}/single-call/`) || !Number.isSafeInteger(asset.size_bytes) || asset.size_bytes <= 0 || asset.size_bytes > MAX_BYTES) throw new Error("direct_asset_invalid");
        const value = await read(asset);
        if (value.length !== asset.size_bytes || hash(value) !== asset.sha256) throw new Error("direct_asset_changed");
        bytes.push(value);
      }
      if (call.version === 2) {
        if (!originalBindingValid(binding) || originalInputDigest(call.input, call.references) !== call.input_digest) throw new Error("direct_original_identity_invalid");
        // 上传前完整解码全部图片并核对真实类型；任何一张失败都不得部分上传。
        const images = await Promise.all(bytes.map(value => inspectOriginalImage(value)));
        if (images.some((meta, i) => meta.sha256 !== call.references[i].sha256 || meta.mime !== call.references[i].mime)) throw new Error("direct_reference_type_invalid");
        originalValues({ references: ["validated-1", "validated-2", "validated-3"], prompt: call.input.prompt, duration: call.input.duration, width: binding.width, height: binding.height });
        const references: string[] = [];
        for (const [i, asset] of call.references.entries()) references.push(await uploadDirectAsset(keys.get(binding.credentialRef)!,
          { name: `reference-${i}.${images[i].ext}`, mime: asset.mime, bytes: bytes[i] }, deps.fetch, deps.signal));
        return { applicationId: binding.applicationId, mappingVersion: binding.mappingVersion, configurationDigest: binding.configurationDigest,
          values: originalValues({ references, prompt: call.input.prompt, duration: call.input.duration, width: binding.width, height: binding.height }) };
      }
      const source = await sourceProbe(bytes[0]); assertCallMotionReady(source);
      directValues({ references: call.references.map(() => "validated"), video: "validated", prompt: call.input.prompt,
        sourceSeconds: Math.ceil(source.duration), duration: call.input.duration });
      const extensions = call.references.map(asset => ({ "image/png": "png", "image/jpeg": "jpg", "image/webp": "webp" }[asset.mime]));
      if (extensions.some(ext => !ext)) throw new Error("direct_reference_type_invalid");
      const key = keys.get(binding.credentialRef)!;
      const video = await uploadDirectAsset(key, { name: "motion.mp4", mime: call.motion.mime, bytes: bytes[0] }, deps.fetch, deps.signal);
      const references: string[] = [];
      for (const [i, asset] of call.references.entries()) {
        const ext = extensions[i];
        references.push(await uploadDirectAsset(key, { name: `reference-${i}.${ext}`, mime: asset.mime, bytes: bytes[i + 1] }, deps.fetch, deps.signal));
      }
      return { applicationId: binding.applicationId, mappingVersion: binding.mappingVersion, configurationDigest: binding.configurationDigest,
        values: directValues({ references, video, prompt: call.input.prompt, sourceSeconds: Math.ceil(source.duration), duration: call.input.duration }) };
    },
    backend(binding, gate) {
      if (original && !originalBindingValid(binding)) throw new Error("direct_original_identity_invalid");
      const key = keys.get(binding.credentialRef), transport = directHttpTransport(deps.fetch, deps.signal, mode);
      const base = createRunningHubV2Backend({ apiKey: key, application: (original ? originalApplication : directApplication)(binding.accountId), transport,
        gate: { claim: (intent, input) => runtime.credentialConfigured(binding.credentialRef) ? gate.claim(intent, input) : Promise.resolve("not_authorized") } });
      // 旧通用解析器将任意 errorCode 当作任务失败；生产层只接受原 taskId 的明确 FAILED。
      const results = async (task: VideoTaskReference): Promise<VideoResultsResult> => {
        if (task.backendId !== base.backendId) return { kind: "read_error", code: "backend_mismatch", retryable: false };
        if (!runtime.recoveryConfigured!(binding) || (binding.taskId && binding.taskId !== task.taskId)) {
          return { kind: "read_error", code: "backend_not_configured", retryable: false };
        }
        const request = buildRunningHubV2QueryRequest(key, task.taskId);
        if (!request.ok) return { kind: "read_error", code: request.code, retryable: false };
        try {
          const reply = await transport(request.request);
          if (reply.status < 200 || reply.status >= 300) return parseRunningHubV2Query(reply);
          const body = typeof reply.body === "string" ? JSON.parse(reply.body) : reply.body;
          if (!body || body.taskId !== task.taskId || (body.errorCode && body.status !== "FAILED")) return { kind: "read_error", code: "provider_response_unknown", retryable: false };
          const parsed = parseRunningHubV2Query(reply);
          if (parsed.kind === "failed") {
            const failure = runningHubRetryableFailure(body, task.taskId);
            return { ...parsed, ...(failure ? { failure } : {}) };
          }
          if (parsed.kind === "completed" && key && parsed.outputs.some(o => o.downloadUrl.includes(key) || o.downloadUrl.includes(encodeURIComponent(key)))) return { kind: "read_error", code: "provider_results_invalid", retryable: false };
          return parsed;
        } catch { return { kind: "read_error", code: "provider_transport_unavailable", retryable: true }; }
      };
      return { ...base, results, status: async task => { const r = await results(task); return r.kind === "completed" ? { kind: "completed" } : r; } };
    },
    collector: createCandidateCollector(collectorDeps),
    collectOutputs: (identity, outputs) => collectDirectOutputs(collectorDeps, identity, outputs, () => cancel.abort()),
  };
  return result(runtime, readyForRecovery() && authenticated.size > 0);
}
