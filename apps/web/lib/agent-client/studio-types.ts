import type { Artifact, Asset, CreateRunInput, RunItem, RunSnapshot, ThreadItem } from "./types";
import type { BrowserEvent } from "./events";

export interface Directory<T> {
  items: T[];
  nextCursor: string | null;
  loading: boolean;
  loaded: boolean;
  error: string | null;
}
export type WriteKind = "create_thread" | "create_run" | "approve" | "cancel";
export interface PendingSummary { kind: WriteKind; status: "sending" | "unknown" | "conflict"; canRetry: boolean }
export interface UploadSummary {
  status: "idle" | "ready" | "sending" | "unknown" | "failed" | "success";
  sizeBytes: number | null;
  mime: string | null;
  error: string | null;
  reused: boolean | null;
}
export interface StudioState {
  identityVersion: number;
  sessionExpired: boolean;
  uploadsEnabled: boolean;
  upload: UploadSummary;
  assets: Directory<Asset>;
  threads: Directory<ThreadItem>;
  runs: Directory<RunItem>;
  artifacts: Directory<Artifact>;
  threadId: string | null;
  runId: string | null;
  run: RunSnapshot | null;
  events: BrowserEvent[];
  pending: PendingSummary | null;
  navigationBlocked: boolean;
  writeLocked: boolean;
  notice: string | null;
  error: string | null;
  stale: boolean;
  observation: "idle" | "active" | "paused" | "manual";
}
export interface StudioActions {
  selectUpload(files: readonly Blob[]): void;
  upload(): Promise<void>;
  cancelUpload(): void;
  retryUpload(): Promise<void>;
  abandonUpload(): void;
  refreshAssets(): Promise<void>;
  loadMoreAssets(): Promise<void>;
  refreshThreads(): Promise<void>;
  loadMoreThreads(): Promise<void>;
  selectThread(id: string): Promise<void>;
  refreshRuns(): Promise<void>;
  loadMoreRuns(): Promise<void>;
  selectRun(id: string): Promise<void>;
  createThread(): Promise<void>;
  createRun(input: CreateRunInput): Promise<void>;
  approve(): Promise<void>;
  cancel(): Promise<void>;
  retryPending(): Promise<void>;
  abandonPending(): void;
  refreshCurrent(): Promise<void>;
  loadMoreArtifacts(): Promise<void>;
}
