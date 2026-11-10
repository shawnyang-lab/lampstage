/**
 * 未确认供应商提交的隔离队列。
 *
 * 该队列只负责观察和告警。它不会释放名额、改变任务状态或触发新的供应商请求。
 */
export const RECONCILIATION_ALERT_AFTER_SECONDS = 15 * 60;

export type ReconciliationPermit = {
  attempt_id: string;
  job_id: string;
  segment_index: number;
  status: "unknown";
  unknown_at: Date | string | null;
  created_at: Date | string;
  backend_id: string | null;
  account_id: string;
  provider: string;
  account_health: string;
  account_enabled: boolean;
  account_last_error: string | null;
  job_status: string;
  job_phase: string;
  job_stage: string | null;
  job_updated_at: Date | string;
};

export type ReconciliationItem = {
  queue: "reconciliation";
  state: "awaiting_manual_reconciliation" | "alert_due";
  severity: "warning" | "urgent";
  age_seconds: number;
  attempt_id: string;
  job_id: string;
  segment_index: number;
  unknown_at: string | null;
  created_at: string;
  job_status: string;
  job_phase: string;
  job_stage: string | null;
  account_id: string;
  provider: string;
  account_health: string;
  account_enabled: boolean;
  account_last_error: string | null;
  backend_id: string | null;
  action: "read_provider_status_then_resolve_manually";
};

function iso(value: Date | string): string {
  return (value instanceof Date ? value : new Date(value)).toISOString();
}

function ageSeconds(value: Date | string | null, now: number): number {
  if (!value) return 0;
  const timestamp = value instanceof Date ? value.getTime() : Date.parse(value);
  return Number.isFinite(timestamp) ? Math.max(0, Math.floor((now - timestamp) / 1000)) : 0;
}

export function buildReconciliationItem(row: ReconciliationPermit, now = Date.now()): ReconciliationItem {
  const age = ageSeconds(row.unknown_at ?? row.created_at, now);
  const due = age >= RECONCILIATION_ALERT_AFTER_SECONDS;
  return {
    queue: "reconciliation",
    state: due ? "alert_due" : "awaiting_manual_reconciliation",
    severity: due ? "urgent" : "warning",
    age_seconds: age,
    attempt_id: row.attempt_id,
    job_id: row.job_id,
    segment_index: row.segment_index,
    unknown_at: row.unknown_at ? iso(row.unknown_at) : null,
    created_at: iso(row.created_at),
    job_status: row.job_status,
    job_phase: row.job_phase,
    job_stage: row.job_stage,
    account_id: row.account_id,
    provider: row.provider,
    account_health: row.account_health,
    account_enabled: row.account_enabled,
    account_last_error: row.account_last_error,
    backend_id: row.backend_id,
    action: "read_provider_status_then_resolve_manually",
  };
}

export function buildReconciliationQueue(rows: ReconciliationPermit[], now = Date.now()): ReconciliationItem[] {
  return rows.map(row => buildReconciliationItem(row, now)).sort((a, b) =>
    Date.parse(a.unknown_at ?? a.created_at) - Date.parse(b.unknown_at ?? b.created_at));
}
