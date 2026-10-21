import type { AssetDTO, ArtifactDTO, RunDTO, ThreadDTO } from "../agent-session/read/contracts";
import type { SessionRunDTO } from "../agent-session/dto";

export type Asset = AssetDTO;
export type AssetUploadReceipt = { asset: Asset; reused: boolean };
export type ThreadItem = ThreadDTO;
export type RunItem = RunDTO;
export type Artifact = ArtifactDTO;
export type RunSnapshot = SessionRunDTO;

export type ReferenceInput = {
  asset_id: string;
  role: "character" | "product" | "product_detail" | "scene" | "start_state" | "end_state";
  label: string;
};
export type CreateRunInput = { brief: string; reference_assets: ReferenceInput[]; image_count: number };
export type Page<T> = { items: T[]; nextCursor: string | null };
export type PageQuery = { limit?: number; cursor?: string | null };
export type ThreadReceipt = { id: string; createdAt: number };
export type RunReceipt = { runId: string; status: RunItem["status"] };
export type ApprovalReceipt = {
  created: boolean;
  scope: "full_plan";
  planDigest: string;
  expiresAt: number;
  validity: RunSnapshot["approval"]["validity"];
};

export class ClientError extends Error {
  constructor(readonly code: string, readonly status: number | null = null, readonly unknownOutcome = false) {
    super(code);
    this.name = "ClientError";
  }
}

/** 只返回固定文案，服务器原始错误和异常内容均不进入界面。 */
export function errorMessage(error: unknown): string {
  const code = error instanceof ClientError ? error.code : "unknown";
  const messages: Record<string, string> = {
    unauthorized: "登录已失效，请重新登录。",
    invalid_request: "请求内容不符合要求，请检查后重试。",
    invalid_path: "请求目标无效。",
    invalid_query: "分页参数无效，请刷新列表。",
    invalid_cursor: "分页位置已失效，请刷新列表。",
    body_too_large: "请求内容过大，请缩短需求后重试。",
    idempotency_conflict: "本次请求与先前提交的内容冲突，请停止重试。",
    revision_conflict: "任务状态已变化，请刷新后重新审阅。",
    plan_changed: "任务范围已变化，请刷新后重新审阅。",
    not_found: "内容不存在或已不可访问。",
    agent_unavailable: "服务暂时不可用，请稍后重试。",
    read_unavailable: "暂时无法读取，请稍后重试。",
    timeout: "请求超时，请检查当前状态。",
    request_aborted: "请求已中止。",
    invalid_response: "服务返回的数据无法读取，请刷新后重试。",
    network_error: "网络连接失败，请检查当前状态。",
    upload_invalid_file: "请选择一张有效图片。",
    upload_single_file: "每次只能选择一张图片。",
    upload_empty: "图片为空，请重新选择。",
    upload_too_large: "图片不能超过 5 MiB。",
    upload_type: "仅支持 JPEG、PNG、WebP 图片。",
    upload_rejected: "图片上传被拒绝，请检查后重试。",
  };
  return messages[code] ?? "操作未完成，请刷新状态后重试。";
}
