import { randomUUID, createHash } from "node:crypto";
import { lstat, mkdir, mkdtemp, readdir, readFile, realpath, rm, writeFile } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";
import sharp from "sharp";
import { PrismaClient } from "@prisma/client";
import { withIsolatedAgentPostgres } from "../tests/helpers/isolated-agent-postgres";
import { createAgentApp, type AgentApp, type AgentAppExecutionPolicy } from "../../lib/agent-app/factory";
import { createAgentAppDispatcher } from "../../lib/agent-app/http-dispatcher";
import { startAgentLoopbackServer } from "../../lib/agent-app/node-http";
import { createLocalImageStore } from "../../lib/jobs/image-local-store";
import type { ImmutableImageStore } from "../../lib/jobs/image-storage-port";
import { getImageModel } from "../../lib/image-models";
import type { ActorContext } from "../../lib/agent/contracts";
import type { GenInput, GenSingleResult } from "../../lib/providers/types";
import { createOfflineHttpClient } from "./http-client";

const webRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../..");
export const reportParent = path.resolve(webRoot, "../../.codex-tmp/commerce-agent/image/w4a");
export const sha256 = (bytes: Buffer) => createHash("sha256").update(bytes).digest("hex");
export interface CleanupEvidence {
  httpClosed: boolean; clientsClosed: boolean; workDrained: boolean;
  databaseDisconnected: boolean; postgresCleaned: boolean; storeRemoved: boolean;
}
export class OfflineHostError extends Error {
  constructor(readonly stage: string, readonly cleanup: CleanupEvidence) { super("offline_demo_failed"); }
}
export interface OfflineControl {
  generate?: (input: GenInput, index: number) => Promise<GenSingleResult>;
  beforeRead?: () => Promise<void>;
  beforeWrite?: () => Promise<void>;
}
export interface OfflineHostOptions {
  signal?: AbortSignal;
  observe?: (resource: { origin: string; root: string }) => void;
}
const execution: AgentAppExecutionPolicy = {
  workerId: "offline-demo", timeoutMs: 15000, coreLeaseMs: 10000, imageLeaseMs: 10000,
  heartbeat: { intervalMs: 2500, timeoutMs: 2000 }, maxModelCallsPerWake: 4,
  maxOutputsPerWake: 4, maxRecoveriesPerWake: 4, providerRequestTimeoutMs: 10000, mediaTimeoutMs: 5000,
};

/** 仅显式演示/测试使用：真实临时 PG、本地 store，所有外部业务依赖均为离线桩。 */
export async function withOfflineHost<T>(run: (host: OfflineHost) => Promise<T>, options: OfflineHostOptions = {}) {
  const cleanup: CleanupEvidence = { httpClosed: false, clientsClosed: false, workDrained: false,
    databaseDisconnected: false, postgresCleaned: false, storeRemoved: false };
  let stage = "setup", failure = false, callbackEntered = false, value: T | undefined;
  await mkdir(reportParent, { recursive: true });
  const parent = await realpath(reportParent);
  if (parent !== reportParent || (await lstat(parent)).isSymbolicLink()) throw new OfflineHostError(stage, cleanup);
  const root = await mkdtemp(path.join(parent, "offline-store-"));
  const identity = await lstat(root, { bigint: true });
  try {
    await withIsolatedAgentPostgres(async url => {
      callbackEntered = true;
      const clients: PrismaClient[] = [];
      const createClient = () => { const client = new PrismaClient({ datasourceUrl: url, log: [] }); clients.push(client); return client; };
      const db = createClient();
      const apps: AgentApp[] = [], shutdown = new AbortController(), releases: Array<() => void> = [];
      const stop = () => shutdown.abort();
      options.signal?.addEventListener("abort", stop, { once: true });
      if (options.signal?.aborted) stop();
      let server: Awaited<ReturnType<typeof startAgentLoopbackServer>> | undefined;
      let http: ReturnType<typeof createOfflineHttpClient> | undefined;
      try {
        stage = "migrations";
        for (const folder of (await readdir(path.join(webRoot, "prisma/migrations"))).filter(name => /^\d/.test(name)).sort()) {
          const sql = (await readFile(path.join(webRoot, "prisma/migrations", folder, "migration.sql"), "utf8")).replace(/^\s*--.*$/gm, "");
          for (const statement of sql.split(";").map(s => s.trim()).filter(Boolean)) await db.$executeRawUnsafe(statement);
        }
        stage = "seed";
        const control: OfflineControl = {}, counters = { providerCalls: 0, posts: 0, modelCalls: 0, finalTurns: 0, storeReads: 0, storeWrites: 0, hints: 0 };
        const output = await sharp({ create: { width: 8, height: 8, channels: 3, background: "#89a8c4" } }).png().toBuffer();
        const localStore = await createLocalImageStore({ root, timeoutMs: 30000 });
        const store: ImmutableImageStore = {
          async read(...args) { counters.storeReads++; await control.beforeRead?.(); return localStore.read(...args); },
          async putIfAbsent(...args) { counters.storeWrites++; await control.beforeWrite?.(); return localStore.putIfAbsent(...args); },
        };
        const owner: ActorContext = { userId: randomUUID(), source: "session", permissions: ["image.generate"] };
        const other: ActorContext = { userId: randomUUID(), source: "session", permissions: ["image.generate"] };
        for (const actor of [owner, other]) await db.user.create({ data: { id: actor.userId, credit_balance: 100 } });
        const assetId = randomUUID(), key = `uploads/${owner.userId}/${assetId}.png`;
        await mkdir(path.join(root, "uploads", owner.userId), { recursive: true });
        await writeFile(path.join(root, ...key.split("/")), output, { flag: "wx" });
        const content = await db.imageContent.create({ data: { user_id: owner.userId, sha256: sha256(output),
          storage_url: `/${key}`, mime: "image/png", size_bytes: output.length, width: 8, height: 8 } });
        await db.uploadedAsset.create({ data: { id: assetId, user_id: owner.userId, image_content_id: content.id,
          image_url: `/${key}`, file_type: "image/png", width: 8, height: 8 } });
        const pricing = { quote: (input: { prompts: string[] }) => ({ pricingVersion: "offline-demo-v1", outputCredits: input.prompts.map(() => 2) }) };
        let dispatch: (request: Request) => Promise<Response> = async () => Response.json({ error: "unavailable" }, { status: 503 });
        server = await startAgentLoopbackServer({ handle: request => dispatch(request), requestTimeoutMs: 15000 });
        const origin = server.origin;
        const buildApp = (overrides: { client?: PrismaClient; execution?: Partial<AgentAppExecutionPolicy> } = {}) => {
          const app = createAgentApp({ client: overrides.client ?? db, store, storage: {}, pricing,
            compilerPolicy: { compilerVersion: "offline-demo-v1", imageModel: "image_25", platformStyle: "brand_site", maxModelCalls: 4 },
            planner: { mode: "offline", propose: async input => ({ prompts: Array.from({ length: input.imageCount }, (_, i) => `Offline color sample ${i + 1}`) }) },
            model: { complete: async request => {
              counters.modelCalls++;
              if (request.history.length) { counters.finalTurns++; return { assistantText: "Offline demonstration completed", toolCalls: [], finish: "completed" }; }
              const action = request.plan.actions[0];
              return { assistantText: "", toolCalls: [{ toolCallId: "offline-image-call", actionKey: action.actionKey, toolName: action.toolName, input: action.input }] };
            } },
            providers: [{ imageModel: "image_25", providerModel: getImageModel("image_25").apiModel,
              create: () => ({ name: "offline-png", generate: async input => {
                const index = counters.providerCalls++;
                const guarded = { ...input, beforeSend: async () => { await input.beforeSend!(); counters.posts++; } };
                if (control.generate) return control.generate(guarded, index);
                await guarded.beforeSend();
                return { ok: true, bytes: output, mime: "image/png", attempt: { status: "response_received", http_status: 200 } };
              } }) }],
            authenticate: async request => {
              const selected = request.headers.get("x-offline-account");
              return selected === "owner" ? { id: owner.userId } : selected === "other" ? { id: other.userId } : null;
            },
            permissions: user => [owner.userId, other.userId].includes(user.id) ? ["image.generate"] : [],
            // 故意丢弃提示；演示始终由可信宿主显式唤醒，重复提示也不会执行。
            wakeHint: { enqueue: async () => { counters.hints++; } }, execution: { ...execution, ...overrides.execution },
          });
          apps.push(app); return app;
        };
        let app = buildApp();
        const useApp = (next: AgentApp) => { app = next; dispatch = createAgentAppDispatcher({ origin, sessionHandlers: next.sessionHandlers, readHandlers: next.readHandlers }); };
        useApp(app);
        http = createOfflineHttpClient(origin, { signal: shutdown.signal, timeoutMs: 10000 });
        options.observe?.({ origin, root });
        stage = "workflow";
        if (shutdown.signal.aborted) throw new Error("offline_demo_aborted");
        value = await run({ db, createClient, store, output, assetId, owner, other, counters, control, http, buildApp, useApp,
          get app() { return app; }, signal: shutdown.signal, onCleanup: release => releases.push(release) });
      } catch { failure = true; } finally {
        // 先停止入口与 wake，再释放可控故障，等待真实操作，最后断开 DB。
        shutdown.abort();
        for (const release of releases) { try { release(); } catch { failure = true; } }
        const stopped = await Promise.allSettled([
          Promise.resolve().then(async () => { if (http) await http.close(); cleanup.clientsClosed = true; }),
          Promise.resolve().then(async () => { if (server) await server.close(); cleanup.httpClosed = true; }),
        ]);
        const drained = await Promise.allSettled(apps.map(app => app.waitForIdle()));
        cleanup.workDrained = drained.every(result => result.status === "fulfilled");
        if (cleanup.workDrained) {
          const disconnected = await Promise.allSettled(clients.map(client => client.$disconnect()));
          cleanup.databaseDisconnected = disconnected.every(result => result.status === "fulfilled");
        }
        options.signal?.removeEventListener("abort", stop);
        if (stopped.some(result => result.status === "rejected") || !cleanup.workDrained || !cleanup.databaseDisconnected) failure = true;
      }
    });
    cleanup.postgresCleaned = true;
  } catch {
    failure = true;
    if (!callbackEntered) {
      // PG 启动失败时尚未创建应用/client；仍可安全移除本次空 store。
      cleanup.httpClosed = cleanup.clientsClosed = cleanup.workDrained = cleanup.databaseDisconnected = true;
    }
  }
  finally {
    // 回调故障已转成状态；只有 helper 正常返回才记录 PG 清理成功。
    const now = await lstat(root, { bigint: true });
    if (path.dirname(path.resolve(root)) !== parent || !path.basename(root).startsWith("offline-store-") ||
      !now.isDirectory() || now.isSymbolicLink() || await realpath(root) !== root ||
      now.ino !== identity.ino || now.dev !== identity.dev || await realpath(parent) !== parent)
      throw new OfflineHostError("cleanup", cleanup);
    if (cleanup.workDrained && cleanup.databaseDisconnected) {
      await rm(root, { recursive: true, force: true, maxRetries: 5, retryDelay: 100 }); cleanup.storeRemoved = true;
    }
  }
  if (failure) throw new OfflineHostError(stage, cleanup);
  return { value: value as T, cleanup };
}

export interface OfflineHost {
  db: PrismaClient; store: ImmutableImageStore; output: Buffer; assetId: string;
  createClient(): PrismaClient;
  owner: ActorContext; other: ActorContext; signal: AbortSignal; app: AgentApp;
  counters: { providerCalls: number; posts: number; modelCalls: number; finalTurns: number; storeReads: number; storeWrites: number; hints: number };
  control: OfflineControl; http: ReturnType<typeof createOfflineHttpClient>;
  buildApp(overrides?: { client?: PrismaClient; execution?: Partial<AgentAppExecutionPolicy> }): AgentApp;
  useApp(app: AgentApp): void; onCleanup(release: () => void): void;
}
