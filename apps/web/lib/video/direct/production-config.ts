import { createHash } from "node:crypto";
import { DIRECT_MAPPING_VERSION, DIRECT_SCHEMA_EVIDENCE } from "./production-profile";
import { ORIGINAL_MAPPING_VERSION, ORIGINAL_SCHEMA_EVIDENCE } from "./original-profile";
import { DIRECT_OUTPUT_POLICY } from "./output-contract";

export const DIRECT_WORKER_PREFIX = "video-direct-single-call-v1-";
export const ORIGINAL_WORKER_PREFIX = "video-direct-original-images-v2-";
export function originalProductionConfig(env: Partial<NodeJS.ProcessEnv> = process.env) {
  const base = directProductionConfig({ ...env, VIDEO_DIRECT_SINGLE_CALL_ENABLED: env.VIDEO_ORIGINAL_ENABLED,
    VIDEO_DIRECT_OUTPUT_WIDTH: env.VIDEO_ORIGINAL_OUTPUT_WIDTH, VIDEO_DIRECT_OUTPUT_HEIGHT: env.VIDEO_ORIGINAL_OUTPUT_HEIGHT,
    VIDEO_DIRECT_DOWNLOAD_HOSTS: env.VIDEO_ORIGINAL_DOWNLOAD_HOSTS, VIDEO_DIRECT_OUTPUT_POLICY: undefined });
  // 这里只判技术参数；普通账户报价仍由 callBillingPolicy 独立拦截。
  const valid = Number.isSafeInteger(base.width) && Number.isSafeInteger(base.height) && base.width >= 32 && base.height <= 4096 &&
    base.width % 32 === 0 && base.height % 32 === 0 && base.height > base.width && Math.abs(base.width / base.height - 9 / 16) < 0.025 &&
    base.hosts.length > 0 && base.hosts.every(h => /^(?:[a-z0-9](?:[a-z0-9-]*[a-z0-9])?\.)+[a-z]{2,}$/.test(h));
  const configurationId = createHash("sha256").update(JSON.stringify({ mode: "original_images", version: 2,
    mapping: ORIGINAL_MAPPING_VERSION, evidence: ORIGINAL_SCHEMA_EVIDENCE, profile: base.configurationId,
    quote: env.VIDEO_ORIGINAL_QUOTE_CREDITS ?? null })).digest("hex");
  return { ...base, valid, configurationId };
}
export const originalWorkerDetail = (configurationId: string) => `original-v2:${configurationId}`;
/** 输出尺寸是交付验收条件，不能由公开节点参数推算为供应商承诺。 */
export function directProductionConfig(env: Partial<NodeJS.ProcessEnv> = process.env) {
  const width = Number(env.VIDEO_DIRECT_OUTPUT_WIDTH), height = Number(env.VIDEO_DIRECT_OUTPUT_HEIGHT);
  const outputPolicy = env.VIDEO_DIRECT_OUTPUT_POLICY === DIRECT_OUTPUT_POLICY ? DIRECT_OUTPUT_POLICY : undefined;
  const hosts = (env.VIDEO_DIRECT_DOWNLOAD_HOSTS ?? "").split(",").map(s => s.trim().toLowerCase()).filter(Boolean).sort();
  const valid = Number.isSafeInteger(width) && Number.isSafeInteger(height) && width >= 144 && height <= 8192 &&
    height > width && Math.abs(width / height - 9 / 16) < 0.025 && hosts.length > 0 &&
    (env.VIDEO_DIRECT_OUTPUT_POLICY === undefined || (outputPolicy === DIRECT_OUTPUT_POLICY && width === 720 && height === 1280)) &&
    hosts.every(h => /^(?:[a-z0-9](?:[a-z0-9-]*[a-z0-9])?\.)+[a-z]{2,}$/.test(h));
  const enabled = env.VIDEO_DIRECT_SINGLE_CALL_ENABLED === "true";
  const configurationId = createHash("sha256").update(JSON.stringify({ version: env.VIDEO_DIRECT_OUTPUT_POLICY === undefined ? 1 : 2,
    outputs: env.VIDEO_DIRECT_OUTPUT_POLICY ?? "unique-validated-media-v1", mapping: DIRECT_MAPPING_VERSION,
    evidence: DIRECT_SCHEMA_EVIDENCE, width, height, hosts,
    storage: env.VIDEO_R2_BUCKET ? [env.R2_ENDPOINT, env.VIDEO_R2_BUCKET] : env.VIDEO_STORAGE_DIR ?? "default-local",
    storageProbeKey: env.VIDEO_STORAGE_PROBE_KEY ?? null })).digest("hex");
  return { valid, enabled, width, height, hosts, configurationId, outputPolicy };
}
export const directWorkerDetail = (configurationId: string) => `direct-v1:${configurationId}`;
export function directWorkerMatches(worker: { id: string; video_ready: boolean; heartbeat_at: Date; detail: string | null }, configurationId: string, now = Date.now()) {
  return worker.id.startsWith(DIRECT_WORKER_PREFIX) && worker.video_ready && worker.heartbeat_at.getTime() > now - 60_000 &&
    worker.detail === directWorkerDetail(configurationId);
}
