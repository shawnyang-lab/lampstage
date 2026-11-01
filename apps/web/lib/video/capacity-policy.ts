/** 用户受理容量与执行许可并发独立；此文件不依赖执行器、账本或数据库。 */
export const VIDEO_ACTIVE_LIMIT = 50;
export const VIDEO_DRAFT_LIMIT = 10;
export const VIDEO_TERMINAL_STATUSES = ["completed", "failed", "cancelled"] as const;
export const VIDEO_PROCESSING_STATUSES = ["queued", "preparing", "generating", "assembling"] as const;
export const VIDEO_ACTIVE_STATUSES = ["queued", "preparing", "review", "generating", "assembling", "attention"] as const;
export const VIDEO_JOB_FILTERS = ["all", "draft", "active", "review", "attention", "history"] as const;
export type VideoJobFilter = typeof VIDEO_JOB_FILTERS[number];
export type VideoActivityBucket = "draft" | "processing" | "review" | "attention" | "history";

export function videoActivityBucket(status: string): VideoActivityBucket {
  if (status === "draft" || status === "review") return status;
  if ((VIDEO_TERMINAL_STATUSES as readonly string[]).includes(status)) return "history";
  return (VIDEO_PROCESSING_STATUSES as readonly string[]).includes(status) ? "processing" : "attention";
}

/** 免占额的等待任务不是终态历史；客户端旧响应也按原始状态正确分类。 */
export function videoJobMatchesFilter(job: { status: string; quota_bucket: "draft" | "active" | null }, filter: VideoJobFilter): boolean {
  if (filter === "all") return true;
  if (filter === "active") return job.quota_bucket === "active";
  return videoActivityBucket(job.status) === filter;
}
