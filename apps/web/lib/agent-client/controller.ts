import type { AgentApi } from "./api";
import { createRunObserver, type ObserverOptions } from "./observer";
import { normalizeCreateRun } from "./schemas";
import { snapshotUploadFile } from "./upload";
import { ClientError, errorMessage, type Asset, type CreateRunInput, type RunSnapshot } from "./types";
import type { Directory, StudioActions, StudioState, UploadSummary, WriteKind } from "./studio-types";

const directory = <T>(): Directory<T> => ({ items: [], nextCursor: null, loading: false, loaded: false, error: null });
const emptyUpload = (): UploadSummary => ({ status: "idle", sizeBytes: null, mime: null, error: null, reused: null });
export function initialStudioState(identityVersion = 0, uploadsEnabled = false): StudioState {
  return { identityVersion, sessionExpired: false, uploadsEnabled, upload: emptyUpload(), assets: directory(), threads: directory(), runs: directory(), artifacts: directory(), threadId: null, runId: null, run: null, events: [], pending: null, navigationBlocked: false, writeLocked: false, notice: null, error: null, stale: false, observation: "idle" };
}
type Observer = ReturnType<typeof createRunObserver>;
type Intent = { kind: "create_thread" } | { kind: "create_run"; target: string; key: string; input: CreateRunInput }
  | { kind: "approve"; target: string; key: string; input: { expectedRevision: number; planDigest: string } }
  | { kind: "cancel"; target: string; input: { expectedRevision: number } };
type ListKey = "assets" | "threads" | "runs" | "artifacts";
export interface StudioControllerOptions {
  api: AgentApi;
  sessionEpoch: string | number;
  uploadsEnabled?: boolean;
  onSessionExpired(): void;
  randomKey?: () => string;
  observerFactory?: (options: ObserverOptions) => Observer;
}

/** 所有私有状态只活在本组件生命周期。写互斥在第一个 await 之前取得。 */
export function createStudioController(options: StudioControllerOptions) {
  const { api } = options;
  let state = initialStudioState(0, options.uploadsEnabled === true), epoch = options.sessionEpoch, identity = 0, view = 0;
  let disposed = false, visible = true, intent: Intent | null = null;
  let observer: Observer | null = null, observerVersion = 0;
  let artifactsExpanded = false;
  let writeAbort: AbortController | null = null;
  // 文件只存在于此闭包；公开快照没有 Blob、文件名或可持久化的原 bytes。
  let uploadIntent: Blob | null = null, uploadAttempt = 0, uploadAbort: AbortController | null = null;
  let lastUploaded: Asset | null = null, assetDirectoryItems: Asset[] = [];
  const listeners = new Set<() => void>(), reads = new Map<string, AbortController>();
  const cursors = new Map<string, number>();
  const available = () => !disposed && !state.sessionExpired;
  const uploadBlocksNewWork = () => state.uploadsEnabled && (state.upload.status === "sending" || state.upload.status === "unknown");
  const assetsWithReceipt = (items: Asset[]): Asset[] => lastUploaded && !items.some(item => item.id === lastUploaded!.id) ? [...items, lastUploaded] : items;
  const emit = (patch: Partial<StudioState>) => {
    if (disposed) return;
    state = { ...state, ...patch }; for (const listener of listeners) listener();
  };
  const abortReads = (all = true) => {
    for (const [key, abort] of reads) if (all || key === "run" || key === "artifacts") { abort.abort(); reads.delete(key); }
  };
  function stopObserver() {
    observerVersion++;
    if (observer && state.runId) cursors.set(state.runId, observer.getCursor());
    observer?.stop(); observer = null;
  }
  function stopUpload() {
    uploadAttempt++; uploadAbort?.abort(); uploadAbort = null; uploadIntent = null;
  }
  function reset(expired: boolean) {
    identity++; view++; stopObserver(); abortReads(); writeAbort?.abort(); writeAbort = null;
    stopUpload(); lastUploaded = null; assetDirectoryItems = [];
    intent = null; cursors.clear(); artifactsExpanded = false;
    state = { ...initialStudioState(state.identityVersion + 1, state.uploadsEnabled), sessionExpired: expired };
    for (const listener of listeners) listener();
  }
  function expire(error: unknown): boolean {
    if (error && typeof error === "object" && "status" in error && error.status === 401) {
      if (!state.sessionExpired) { reset(true); options.onSessionExpired(); }
      return true;
    }
    return false;
  }
  function setPending(kind: WriteKind, status: "sending" | "unknown" | "conflict") {
    emit({ pending: { kind, status, canRetry: status === "unknown" && kind !== "create_thread" }, writeLocked: status === "sending", navigationBlocked: true });
  }
  function clearPending() { intent = null; emit({ pending: null, writeLocked: false, navigationBlocked: false }); }
  function acceptSnapshot(run: RunSnapshot) {
    if (run.id !== state.runId || state.run && run.revision < state.run.revision) return false;
    emit({ run, stale: false, error: null, runs: { ...state.runs, items: state.runs.items.map(item => item.id === run.id && item.revision <= run.revision ? { id: run.id, status: run.status, revision: run.revision } : item) } }); return true;
  }
  async function loadList<K extends ListKey>(key: K, append: boolean): Promise<void> {
    if (!available() || !visible || state[key].loading || (append && !state[key].nextCursor)) return;
    const target = key === "runs" ? state.threadId : key === "artifacts" ? state.runId : null;
    if ((key === "runs" || key === "artifacts") && !target) return;
    const capturedIdentity = identity, capturedView = view, abort = new AbortController();
    reads.get(key)?.abort(); reads.set(key, abort);
    const query = { limit: 24, ...(append ? { cursor: state[key].nextCursor } : {}) };
    if (key === "artifacts" && append) artifactsExpanded = true;
    emit({ [key]: { ...state[key], loading: true, error: null } });
    const current = () => available() && identity === capturedIdentity && reads.get(key) === abort && (key === "assets" || key === "threads" || key === "runs" ? key !== "runs" || state.threadId === target : view === capturedView);
    try {
      const page = key === "assets" ? await api.assets(query, abort.signal) : key === "threads" ? await api.threads(query, abort.signal) : key === "runs" ? await api.runs(target!, query, abort.signal) : await api.artifacts(target!, query, abort.signal);
      if (!current()) return;
      const old = append ? key === "assets" ? assetDirectoryItems : state[key].items : [];
      const items = [...old, ...page.items].filter((item, index, all) => all.findIndex(other => other.id === item.id) === index);
      if (key === "assets") assetDirectoryItems = items as Asset[];
      emit({ [key]: { items: key === "assets" ? assetsWithReceipt(assetDirectoryItems) : items, nextCursor: page.nextCursor, loading: false, loaded: true, error: null } });
    } catch (error) {
      if (!current() || expire(error)) return;
      emit({ [key]: { ...state[key], loading: false, error: errorMessage(error) }, stale: key === "artifacts" ? true : state.stale });
    } finally { if (reads.get(key) === abort) reads.delete(key); }
  }
  async function readRun(): Promise<boolean> {
    if (!available() || !visible || !state.runId) return false;
    const id = state.runId, capturedIdentity = identity, capturedView = view, abort = new AbortController();
    reads.get("run")?.abort(); reads.set("run", abort);
    const current = () => available() && identity === capturedIdentity && view === capturedView && reads.get("run") === abort;
    try {
      const run = await api.getRun(id, abort.signal);
      if (!current()) return false;
      return acceptSnapshot(run);
    } catch (error) {
      if (current() && !expire(error)) emit({ error: errorMessage(error), stale: true, observation: "manual" });
      return false;
    } finally { if (reads.get("run") === abort) reads.delete("run"); }
  }
  function observe() {
    if (!available() || !visible || !state.runId || state.writeLocked) return;
    stopObserver();
    const id = state.runId, capturedIdentity = identity, capturedView = view, version = observerVersion;
    const current = () => available() && visible && identity === capturedIdentity && view === capturedView && version === observerVersion && state.runId === id;
    observer = (options.observerFactory ?? createRunObserver)({
      api, runId: id, initialCursor: cursors.get(id) ?? 0, initialSnapshot: state.run ?? undefined,
      onSnapshot(run, page) {
        if (!current() || !acceptSnapshot(run)) return;
        const previous = state.artifacts;
        const items = artifactsExpanded ? [...page.items, ...previous.items].filter((item, index, all) => all.findIndex(other => other.id === item.id) === index) : page.items;
        emit({ artifacts: { items, nextCursor: artifactsExpanded ? previous.nextCursor : page.nextCursor, loading: previous.loading, loaded: true, error: previous.error } });
      },
      onEvent(event) {
        if (!current()) return;
        cursors.set(id, event.seq);
        emit({ events: [...state.events.filter(old => old.seq !== event.seq), event].slice(-50) });
      },
      onError(error) { if (current() && !expire(error)) emit({ stale: true, error: errorMessage(error) }); },
      onStop(reason) { if (current()) emit({ observation: reason === "settled" ? "idle" : reason === "paused" ? "paused" : "manual" }); },
    });
    emit({ observation: "active" }); observer.start();
  }
  function clearRun() {
    stopObserver(); abortReads(false); view++; artifactsExpanded = false;
    emit({ runId: null, run: null, artifacts: directory(), events: [], stale: false, error: null, observation: "idle" });
  }
  async function selectRun(id: string) {
    if (!available() || state.navigationBlocked || !state.threadId || !/^[A-Za-z0-9_-]{1,128}$/.test(id)) return;
    clearRun(); emit({ runId: id });
    if (await readRun()) observe();
  }
  async function refreshCurrent() {
    if (!available() || !visible || state.writeLocked || !state.runId) return;
    stopObserver(); emit({ stale: true });
    if (await readRun()) observe();
  }
  async function perform(currentIntent: Intent): Promise<void> {
    if (!available() || state.writeLocked || currentIntent.kind !== "cancel" && uploadBlocksNewWork()) return;
    intent = currentIntent; setPending(currentIntent.kind, "sending");
    stopObserver(); abortReads(false);
    emit({ error: null, notice: null, observation: "idle", artifacts: { ...state.artifacts, loading: false } });
    const capturedIdentity = identity, abort = new AbortController(); writeAbort = abort;
    const current = () => available() && identity === capturedIdentity && intent === currentIntent;
    try {
      if (currentIntent.kind === "create_thread") {
        const receipt = await api.createThread(abort.signal);
        if (!current()) return;
        clearPending(); clearRun();
        emit({ threadId: receipt.id, runs: directory(), notice: "会话已创建。", threads: { ...state.threads, items: [{ id: receipt.id, createdAt: new Date(receipt.createdAt).toISOString() }, ...state.threads.items.filter(item => item.id !== receipt.id)] } });
        await loadList("runs", false);
      } else if (currentIntent.kind === "create_run") {
        const receipt = await api.createRun(currentIntent.target, currentIntent.key, currentIntent.input, abort.signal);
        if (!current()) return;
        clearPending(); emit({ notice: "任务已创建，正在读取当前范围。" });
        await selectRun(receipt.runId); await loadList("runs", false);
      } else if (currentIntent.kind === "approve") {
        const receipt = await api.approve(currentIntent.target, currentIntent.key, currentIntent.input, abort.signal);
        if (!current()) return;
        clearPending();
        const validity: Record<string, string> = { active: "授权当前有效", expired: "授权已过期", revoked: "授权已撤回", plan_changed: "范围已变化", none: "未授权", run_closed: "任务已关闭", permission_missing: "缺少权限", scope_insufficient: "授权范围不足" };
        emit({ notice: receipt.created && receipt.validity === "active" ? "本次范围授权已记录，正在刷新任务状态。" : `收到${receipt.created ? "审批" : "历史审批"}回执：${validity[receipt.validity]}。请以当前任务状态为准。` });
        await refreshCurrent();
      } else {
        await api.cancel(currentIntent.target, currentIntent.input, abort.signal);
        if (!current()) return;
        clearPending(); emit({ notice: "停止请求已记录，正在读取当前状态。" }); await refreshCurrent();
      }
    } catch (error) {
      if (!current() || expire(error)) return;
      if (error instanceof ClientError && (error.code === "revision_conflict" || error.code === "plan_changed")) {
        clearPending(); emit({ stale: true, notice: "任务状态或范围已变化，请重新审阅后明确操作。", error: errorMessage(error) }); await refreshCurrent();
      } else if (error instanceof ClientError && error.code === "idempotency_conflict") {
        setPending(currentIntent.kind, "conflict"); emit({ error: errorMessage(error) });
      } else if (!(error instanceof ClientError) || error.unknownOutcome) {
        setPending(currentIntent.kind, "unknown");
        emit({ error: errorMessage(error), notice: currentIntent.kind === "create_thread" ? "创建会话的结果未知。请刷新会话目录查找已创建会话；明确放弃本地意图后才可选择或另建。" : "本次请求结果未知。重试将发送相同请求；放弃本地意图不代表服务器取消。" });
      } else { clearPending(); emit({ error: errorMessage(error) }); }
    } finally { if (writeAbort === abort) writeAbort = null; }
  }
  async function performUpload(retry: boolean): Promise<void> {
    if (!available() || !state.uploadsEnabled || state.pending || state.writeLocked || !uploadIntent || state.upload.status !== (retry ? "unknown" : "ready")) return;
    const original = uploadIntent, attempt = ++uploadAttempt, capturedIdentity = identity, abort = new AbortController();
    uploadAbort = abort;
    const current = () => available() && state.uploadsEnabled && identity === capturedIdentity && uploadAttempt === attempt && uploadIntent === original;
    emit({ upload: { ...state.upload, status: "sending", error: null, reused: null } });
    try {
      const receipt = await api.uploadAsset(original, abort.signal);
      if (!current()) return;
      // 先使旧 read（含旧 401 与 finally）失效，再发布回执和新第一页请求。
      const oldRead = reads.get("assets"); reads.delete("assets"); oldRead?.abort();
      lastUploaded = Object.freeze({ ...receipt.asset }); uploadIntent = null;
      emit({ upload: { ...state.upload, status: "success", error: null, reused: receipt.reused }, assets: { ...state.assets, items: assetsWithReceipt(assetDirectoryItems), loading: false, loaded: false, nextCursor: null, error: null } });
      await loadList("assets", false);
    } catch (error) {
      if (!current() || expire(error)) return;
      const unknown = !(error instanceof ClientError) || error.unknownOutcome;
      if (!unknown) uploadIntent = null;
      emit({ upload: { ...state.upload, status: unknown ? "unknown" : "failed", error: errorMessage(error), reused: null } });
    } finally { if (uploadAbort === abort) uploadAbort = null; }
  }
  const canWrite = () => available() && !state.navigationBlocked && !state.writeLocked;
  const newKey = () => (options.randomKey ?? (() => crypto.randomUUID()))();
  const actions: StudioActions = {
    selectUpload(files) {
      if (!available() || !state.uploadsEnabled || state.pending || state.writeLocked || uploadBlocksNewWork()) return;
      stopUpload();
      try {
        if (!Array.isArray(files) || files.length !== 1) throw new ClientError("upload_single_file");
        uploadIntent = snapshotUploadFile(files[0]);
        emit({ upload: { status: "ready", sizeBytes: uploadIntent.size, mime: uploadIntent.type, error: null, reused: null } });
      } catch (error) { emit({ upload: { ...emptyUpload(), status: "failed", error: errorMessage(error) } }); }
    },
    upload: () => performUpload(false), retryUpload: () => performUpload(true),
    cancelUpload() {
      if (!available() || state.upload.status !== "sending") return;
      uploadAttempt++; uploadAbort?.abort(); uploadAbort = null;
      emit({ upload: { ...state.upload, status: "unknown", error: "已停止等待，服务器可能已收到图片。请用原文件重试或放弃本地上传。", reused: null } });
    },
    abandonUpload() { if (available()) { stopUpload(); emit({ upload: emptyUpload() }); } },
    refreshAssets: () => loadList("assets", false), loadMoreAssets: () => loadList("assets", true),
    refreshThreads: () => loadList("threads", false), loadMoreThreads: () => loadList("threads", true),
    refreshRuns: () => loadList("runs", false), loadMoreRuns: () => loadList("runs", true),
    loadMoreArtifacts: () => loadList("artifacts", true), selectRun, refreshCurrent,
    async selectThread(id) {
      if (!available() || state.navigationBlocked || !/^[A-Za-z0-9_-]{1,128}$/.test(id)) return;
      clearRun(); reads.get("runs")?.abort(); reads.delete("runs");
      emit({ threadId: id, runs: directory(), notice: null }); await loadList("runs", false);
    },
    async createThread() { if (canWrite() && !uploadBlocksNewWork()) await perform({ kind: "create_thread" }); },
    async createRun(input) {
      if (!canWrite() || uploadBlocksNewWork() || !state.threadId) return;
      try {
        const snapshot = normalizeCreateRun(input);
        snapshot.reference_assets.forEach(Object.freeze); Object.freeze(snapshot.reference_assets); Object.freeze(snapshot);
        const request: Intent = { kind: "create_run", target: state.threadId, key: newKey(), input: snapshot };
        clearRun(); await perform(request);
      } catch (error) { emit({ error: errorMessage(error) }); }
    },
    async approve() {
      if (canWrite() && !uploadBlocksNewWork() && !state.stale && state.run?.actions.approve) await perform({ kind: "approve", target: state.run.id, key: newKey(), input: Object.freeze({ expectedRevision: state.run.revision, planDigest: state.run.planDigest }) });
    },
    async cancel() {
      if (canWrite() && !state.stale && state.run?.actions.cancel) await perform({ kind: "cancel", target: state.run.id, input: Object.freeze({ expectedRevision: state.run.revision }) });
    },
    async retryPending() { if (available() && intent && state.pending?.canRetry && !state.writeLocked) await perform(intent); },
    abandonPending() {
      if (!available() || !intent || state.writeLocked) return;
      clearPending(); emit({ notice: "已放弃本地待确认意图；这不代表服务器取消。请刷新目录和任务状态。" });
    },
  };
  return {
    actions, getState: () => state,
    subscribe(listener: () => void) { listeners.add(listener); return () => { listeners.delete(listener); }; },
    async start() { if (available()) await Promise.all([actions.refreshAssets(), actions.refreshThreads()]); },
    setSessionEpoch(value: string | number) { if (!disposed && value !== epoch) { epoch = value; reset(false); void this.start(); } },
    setUploadsEnabled(value: boolean) {
      if (disposed || state.uploadsEnabled === value) return;
      stopUpload(); emit({ uploadsEnabled: value, upload: emptyUpload() });
    },
    setVisible(value: boolean) {
      if (!available() || value === visible) return;
      visible = value;
      if (!value) {
        stopObserver(); abortReads();
        emit({ assets: { ...state.assets, loading: false }, threads: { ...state.threads, loading: false }, runs: { ...state.runs, loading: false }, artifacts: { ...state.artifacts, loading: false }, observation: "paused" });
      } else emit({ observation: "manual" });
    },
    dispose() { if (disposed) return; stopObserver(); abortReads(); writeAbort?.abort(); stopUpload(); lastUploaded = null; assetDirectoryItems = []; state = { ...state, upload: emptyUpload() }; intent = null; cursors.clear(); disposed = true; listeners.clear(); },
  };
}
