"use client";

import { ArrowClockwise, Copy, MagnifyingGlass } from "@phosphor-icons/react";
import { useEffect, useState } from "react";
import type { adminTaskIdentity, adminAttempts, adminDiagnosis, adminOutputEvidence, adminRetryAlert } from "@/lib/video/admin-operations";

type Job = ReturnType<typeof adminTaskIdentity> & { id: string; status: string; phase: string; created_at: string; updated_at: string; attempts: ReturnType<typeof adminAttempts>; diagnosis: ReturnType<typeof adminDiagnosis>; output_evidence?: ReturnType<typeof adminOutputEvidence> };
type Account = { id: string; enabled: boolean; health: string; max_concurrency: number; active_permits: number; unknown_permits: number; credential_configured: boolean };
type Data = { accounts?: Account[]; urgent_alerts?: NonNullable<ReturnType<typeof adminRetryAlert>>[]; observed_at: string; jobs: Job[]; queue: { active_count: number; queued_count: number; oldest_age_seconds: number }; pagination: { page: number; has_more: boolean }; worker_summary: { fresh_count: number; ready_count: number }; workers: { id: string; fresh: boolean; video_ready: boolean; heartbeat_at: string; readiness_reasons: string[] }[] };

const date = (s: string | null) => s ? new Date(s).toLocaleString("zh-CN", { hour12: false }) : "未记录";
const fieldClass = "mt-1 block min-h-10 w-full rounded border border-[var(--color-border)] bg-[var(--color-raised)] px-3 py-2 text-sm text-[var(--color-text)]";
const buttonClass = "inline-flex min-h-10 items-center justify-center gap-2 rounded border border-[var(--color-border-strong)] px-3 py-2 text-sm font-medium hover:bg-[var(--color-hover)] disabled:cursor-not-allowed disabled:opacity-40";
const statusLabels: Record<string, string> = { queued: "排队中", preparing: "准备中", generating: "生成中", assembling: "合成中", attention: "待核查", completed: "已完成", failed: "失败", cancelled: "已取消" };
const retryReasonLabels: Record<string, string> = { execution_timeout: "执行超时", model_timeout: "模型超时", model_capacity: "模型容量不足" };
const knownHistoricalSixSecondIds = new Set([
  "vc_8334606bb417dc3370e515413c7b4520ec15318577927406e455b7e912e774b3",
  "vc_413a55146d55737f67b2f533e0009e904ab0e1375252fb5418ae7ba8ce1abcd4",
  "vc_fa7ce8012386f7c4226e33027396df840bdd1dc2af28791d2b00a5fb5f5b9e06",
]);

function diagnosisView(job: Job) {
  if (job.diagnosis.code === "output_contract_rejected") return { label: "平台质量门拒收", layer: "产物验收层", tone: "border-[var(--color-danger-border)] bg-[var(--color-danger-bg)] text-[var(--color-danger)]" };
  if (job.diagnosis.code === "platform_completed") return { label: "平台记录已完成", layer: "平台任务层", tone: "border-[var(--color-success-border)] bg-[var(--color-success-bg)] text-[var(--color-success)]" };
  if (job.diagnosis.code === "provider_failed") return { label: "供应商明确失败", layer: "供应商生成层", tone: "border-[var(--color-danger-border)] bg-[var(--color-danger-bg)] text-[var(--color-danger)]" };
  if (job.diagnosis.code === "needs_evidence") return { label: "证据不足", layer: "故障层级未确认", tone: "border-[var(--color-border)] bg-[var(--color-raised)] text-[var(--color-body)]" };
  return { label: "产物收取需核查", layer: "产物收取或存储层", tone: "border-[var(--color-warning-border)] bg-[var(--color-warning-bg)] text-[var(--color-warning)]" };
}
function observationLabel(value: string) {
  if (value === "completed_observed") return "已记录供应商完成观测";
  if (value === "failed_observed") return "已记录供应商失败观测";
  return "未保存独立供应商观测";
}

export default function VideoOperationsPage() {
  const [data, setData] = useState<Data | null>(null), [error, setError] = useState<string | null>(null), [loading, setLoading] = useState(true);
  const [draft, setDraft] = useState(""), [query, setQuery] = useState(""), [scope, setScope] = useState("active"), [status, setStatus] = useState("");
  const [page, setPage] = useState(0), [refresh, setRefresh] = useState(0), [copied, setCopied] = useState<string | null>(null);
  useEffect(() => { const timer = setInterval(() => setRefresh(v => v + 1), 30000); return () => clearInterval(timer); }, []);
  useEffect(() => {
    const controller = new AbortController(); setLoading(true); setError(null); setData(null);
    const params = new URLSearchParams({ q: query, scope, status, page: String(page) });
    void fetch(`/api/admin/video-operations?${params}`, { cache: "no-store", signal: controller.signal }).then(async r => {
      if (!r.ok) throw new Error(r.status === 403 ? "需要管理员权限，请重新登录。" : r.status === 400 ? "筛选参数无效，请检查 ID。" : "读取失败，请稍后刷新。");
      const result = await r.json() as Data;
      if (!result.queue || !Array.isArray(result.jobs)) throw new Error("响应不完整，请稍后刷新。");
      if (!controller.signal.aborted) setData(result);
    }).catch(e => { if (!controller.signal.aborted) setError(e instanceof Error ? e.message : "读取失败"); }).finally(() => { if (!controller.signal.aborted) setLoading(false); });
    return () => controller.abort();
  }, [query, scope, status, page, refresh]);
  const copyId = async (value: string, key: string) => {
    try { await navigator.clipboard.writeText(value); setCopied(key); }
    catch { console.warn("诊断 ID 复制失败"); setCopied(null); }
  };
  const idField = (value: string | null, key: string) => <span className="flex min-w-0 items-start gap-2">
    <span className="min-w-0 break-all font-mono text-xs leading-6 select-all">{value ?? "未记录"}</span>
    {value && <button type="button" className="inline-flex min-h-7 shrink-0 items-center gap-1 text-xs text-[var(--color-accent)] hover:underline" title="复制 ID" aria-label={`复制${key}`} onClick={() => void copyId(value, key)}><Copy size={14} aria-hidden="true" />{copied === key ? "已复制" : "复制"}</button>}
  </span>;

  return <main className="mx-auto min-h-screen w-full max-w-[1320px] px-4 py-6 text-[var(--color-text)] sm:px-8 sm:py-8">
    <header className="flex flex-wrap items-start justify-between gap-4 border-b border-[var(--color-border)] pb-5">
      <div><p className="text-xs text-[var(--color-muted)]">管理后台 / 视频</p><h1 className="mt-1 text-2xl font-semibold sm:text-3xl">运营诊断</h1><p className="mt-2 text-sm text-[var(--color-muted)]">任务、尝试与产物证据</p></div>
      <nav aria-label="诊断导航" className="flex flex-wrap items-center gap-3 text-sm"><a className="hover:underline" href="/admin">返回后台</a><a className="hover:underline" href="/admin/video-accounts">账号池</a><button className={buttonClass} type="button" onClick={() => setRefresh(v => v + 1)}><ArrowClockwise size={16} aria-hidden="true" />刷新</button></nav>
    </header>
    {data && (data.urgent_alerts?.length ?? 0) > 0 && <section aria-label="紧急告警" className="mt-5 border-l-4 border-[var(--color-danger)] bg-[var(--color-danger-bg)] p-4 text-sm">
      <h2 className="font-semibold text-[var(--color-danger)]">紧急告警 · 自动重试次数已用尽</h2>
      <p className="mt-1 text-xs text-[var(--color-muted)]">最近 20 条持久审计告警，独立于下方任务筛选；请按任务 ID 核查。</p>
      <div className="mt-3 divide-y divide-[var(--color-danger-border)]">{data.urgent_alerts!.map(alert => <div className="grid gap-2 py-3 sm:grid-cols-[170px_minmax(0,1fr)]" key={alert.id}>
        <time className="text-xs text-[var(--color-muted)]" dateTime={alert.observed_at}>{date(alert.observed_at)}</time>
        <div className="min-w-0"><p className="break-all font-mono text-xs">{alert.job_id}</p><p className="mt-1 text-xs">{alert.attempts} 次尝试 · 诊断码 {alert.code} · 管理员原因：{retryReasonLabels[alert.reason]}</p><p className="mt-1 break-all text-xs text-[var(--color-muted)]">尝试 ID {alert.attempt_id} · 第三方任务 ID {alert.task_id}</p></div>
      </div>)}</div>
    </section>}
    <form className="grid gap-3 border-b border-[var(--color-border)] py-5 sm:grid-cols-2 sm:items-end lg:grid-cols-[minmax(220px,1fr)_150px_150px_auto]" onSubmit={e => { e.preventDefault(); setPage(0); setQuery(draft.trim()); if (draft.trim()) setScope("all"); setRefresh(v => v + 1); }}>
      <label className="min-w-0 text-xs font-medium">完整任务 ID / request_id / 第三方任务 ID<input aria-label="完整任务 ID" className={fieldClass} value={draft} onChange={e => setDraft(e.target.value)} /></label>
      <label className="text-xs font-medium">任务范围<select aria-label="任务范围" className={fieldClass} value={scope} onChange={e => { setPage(0); setScope(e.target.value); }}><option value="active">活跃任务</option><option value="history">历史任务</option><option value="all">全部任务</option></select></label>
      <label className="text-xs font-medium">状态<select aria-label="任务状态" className={fieldClass} value={status} onChange={e => { setPage(0); setStatus(e.target.value); }}><option value="">全部状态</option>{Object.entries(statusLabels).map(([value, label]) => <option key={value} value={value}>{label}</option>)}</select></label>
      <div className="flex gap-2"><button className={`${buttonClass} flex-1`} type="submit"><MagnifyingGlass size={16} aria-hidden="true" />搜索</button><button className={buttonClass} type="button" onClick={() => { setDraft(""); setQuery(""); setPage(0); setStatus(""); setScope("active"); }}>清除</button></div>
    </form>
    {loading && <p className="py-8 text-sm" role="status">加载中…</p>}{error && <p className="my-5 border-l-4 border-[var(--color-danger)] bg-[var(--color-danger-bg)] p-3 text-sm" role="alert">{error}</p>}
    {data && <>
      <section aria-label="全站队列概况" className="grid gap-3 border-b border-[var(--color-border)] py-5 sm:grid-cols-2 lg:grid-cols-4">
        {[["全站活跃", data.queue.active_count], ["全站排队", data.queue.queued_count], ["最早未结案任务（含待核查）", `${Math.floor(data.queue.oldest_age_seconds / 60)} 分钟`], ["就绪 / 新鲜 worker", `${data.worker_summary.ready_count} / ${data.worker_summary.fresh_count}`]].map(([label, value]) => <div key={String(label)} className="border-l-2 border-[var(--color-border-strong)] pl-3"><p className="text-xs text-[var(--color-muted)]">{label}</p><p className="mt-1 text-xl font-semibold tabular-nums">{value}</p></div>)}
      </section>
      <div className="flex flex-wrap items-baseline justify-between gap-2 py-5"><h2 className="text-lg font-semibold">查询结果</h2><p className="text-xs text-[var(--color-muted)]">当前页 {data.jobs.length} 条 · 第 {data.pagination.page + 1} 页 · 每页最多 50 条{data.pagination.has_more ? " · 仍有后续页" : ""}</p></div>
      <section aria-label="任务查询结果" className="space-y-4">{data.jobs.length === 0 && <p className="border-y border-[var(--color-border)] py-8 text-sm">没有匹配任务</p>}{data.jobs.map(job => {
        const diagnosis = diagnosisView(job);
        return <article key={job.id} className="rounded border border-[var(--color-border)] bg-[var(--color-surface)] p-4 sm:p-5">
          <div className="flex flex-wrap items-start justify-between gap-3"><div className="min-w-0 flex-1"><p className="text-xs text-[var(--color-muted)]">平台任务 ID</p>{idField(job.id, `平台任务 ${job.id}`)}</div><span className="text-xs text-[var(--color-muted)]">{statusLabels[job.status] ?? job.status} / {job.phase}</span></div>
          <div className={`mt-4 border-l-4 p-3 ${diagnosis.tone}`}><div className="flex flex-wrap items-baseline gap-x-4 gap-y-1"><strong className="text-sm">{diagnosis.label}</strong><span className="text-xs">处理层级：{diagnosis.layer}</span></div><p className="mt-1 text-sm">{job.diagnosis.label}</p></div>
          <dl className="mt-4 grid gap-x-6 gap-y-3 text-sm sm:grid-cols-2"><div><dt className="text-xs text-[var(--color-muted)]">请求 ID</dt><dd>{idField(job.request_id, `请求 ID ${job.id}`)}</dd></div><div><dt className="text-xs text-[var(--color-muted)]">供应商终态依据</dt><dd className="mt-1">{job.diagnosis.provider_completed_observed ? "已记录完成观测或产物核验依据" : job.diagnosis.provider_failed_observed ? "已记录原任务明确失败观测" : "未记录足够依据；第三方任务 ID 不证明终态"}</dd></div></dl>
          {job.output_evidence && <section aria-label="产物证据" className="mt-5 border-t border-[var(--color-border)] pt-4 text-sm"><h3 className="font-semibold">产物证据</h3><p className="mt-2">约定：{job.output_evidence.expected.duration ?? "未知"} 秒 · {job.output_evidence.expected.width ?? "未知"} × {job.output_evidence.expected.height ?? "未知"}；平台产物：{job.output_evidence.output_recorded ? "已有平台产物记录（本页未重新回读）" : "未记录（不能视为已交付）"}</p>
            {job.output_evidence.candidates.length > 0 && <><p className="mt-2 text-xs text-[var(--color-muted)]">{knownHistoricalSixSecondIds.has(job.id) ? "这条存量任务按当时 6±0.5 秒规则拒收；当前容差 ±1 秒不改写原结论。" : "历史拒收记录；当前容差 ±1 秒不改写原结论。"}本页展示落库证据，不重新判定或验证媒体。</p><div className="mt-2 divide-y divide-[var(--color-border)] border-y border-[var(--color-border)]">{job.output_evidence.candidates.map((c, i) => <div className="grid gap-1 py-2 sm:grid-cols-[80px_1fr]" key={i}><span className="font-medium">候选 {i + 1}</span><span className="min-w-0 break-all">{c.duration ?? "未知"} 秒 · {c.width ?? "未知"} × {c.height ?? "未知"} · 完整解码依据{c.full_decode_verified ? "已记录" : "未记录"} · SHA256 {c.sha256 ?? "未记录"}</span></div>)}</div></>}
          </section>}
          <section aria-label="第三方尝试" className="mt-5 border-t border-[var(--color-border)] pt-4"><h3 className="text-sm font-semibold">第三方任务及历史尝试 <span className="font-normal text-[var(--color-muted)]">({job.attempts.length})</span></h3>{job.attempts.length === 0 && <p className="mt-2 text-sm text-[var(--color-muted)]">未记录尝试</p>}{job.attempts.map((attempt, i) => <div key={`${attempt.attempt_id ?? i}-${i}`} className="grid gap-2 border-b border-[var(--color-border)] py-3 text-sm last:border-0 sm:grid-cols-[minmax(130px,1fr)_minmax(0,2fr)]"><div><p className="font-medium">{attempt.source === "segment" ? `片段 ${attempt.segment_index ?? "?"} · 第 ${attempt.attempt_number ?? "?"} 次` : "直连调用"}</p><p className="text-xs text-[var(--color-muted)]">{attempt.current ? "当前尝试" : "历史尝试"} · {attempt.state}</p></div><div className="min-w-0 space-y-1"><p className="text-xs text-[var(--color-muted)]">第三方任务 ID</p>{idField(attempt.provider_task_id, `第三方任务 ${job.id} ${i}`)}{attempt.build_id && <p className="break-all text-xs">构建 ID（非第三方任务 ID）：{attempt.build_id}</p>}<p className="break-all text-xs text-[var(--color-muted)]">尝试 ID：{attempt.attempt_id ?? "未记录"} · 账号：{attempt.account_id ?? "未记录"}</p><p className="text-xs text-[var(--color-muted)]">提交：{date(attempt.submitted_at)} · 观测：{attempt.provider_observation} / {date(attempt.observed_at)}{attempt.failure_reason && ` · 失败原因：${retryReasonLabels[attempt.failure_reason]}`}</p></div></div>)}</section>
          <section aria-label="第三方尝试" className="mt-5 border-t border-[var(--color-border)] pt-4"><h3 className="text-sm font-semibold">第三方任务及历史尝试 <span className="font-normal text-[var(--color-muted)]">({job.attempts.length})</span></h3>{job.attempts.length === 0 && <p className="mt-2 text-sm text-[var(--color-muted)]">未记录尝试</p>}{job.attempts.map((attempt, i) => <div key={`${attempt.attempt_id ?? i}-${i}`} className="grid gap-2 border-b border-[var(--color-border)] py-3 text-sm last:border-0 sm:grid-cols-[minmax(130px,1fr)_minmax(0,2fr)]"><div><p className="font-medium">{attempt.source === "segment" ? `片段 ${attempt.segment_index ?? "?"} · 第 ${attempt.attempt_number ?? "?"} 次` : "直连调用"}</p><p className="text-xs text-[var(--color-muted)]">{attempt.current ? "当前尝试" : "历史尝试"} · {attempt.state}</p></div><div className="min-w-0 space-y-1"><p className="text-xs text-[var(--color-muted)]">第三方任务 ID</p>{idField(attempt.provider_task_id, `第三方任务 ${job.id} ${i}`)}{attempt.build_id && <p className="break-all text-xs">构建 ID（非第三方任务 ID）：{attempt.build_id}</p>}<p className="break-all text-xs text-[var(--color-muted)]">尝试 ID：{attempt.attempt_id ?? "未记录"} · 账号：{attempt.account_id ?? "未记录"}</p><p className="text-xs text-[var(--color-muted)]">提交：{date(attempt.submitted_at)} · 观测：{observationLabel(attempt.provider_observation)} / {date(attempt.observed_at)}{attempt.failure_reason && ` · 失败原因：${retryReasonLabels[attempt.failure_reason]}`}</p></div></div>)}</section>
          <p className="mt-3 border-t border-[var(--color-border)] pt-3 text-xs text-[var(--color-muted)]">下一步：按原任务号只读核查供应商状态及平台收取证据，不重新生成。更新于 {date(job.updated_at)}</p>
        </article>;
      })}</section>
      <nav aria-label="结果分页" className="flex items-center justify-between gap-3 border-b border-[var(--color-border)] py-5 text-sm"><button className={buttonClass} disabled={page === 0} onClick={() => setPage(p => p - 1)}>上一页</button><span>第 {data.pagination.page + 1} 页</span><button className={buttonClass} disabled={!data.pagination.has_more} onClick={() => setPage(p => p + 1)}>下一页</button></nav>
      <div className="grid gap-6 py-6 md:grid-cols-2"><section aria-label="Worker 心跳"><h2 className="text-base font-semibold">Worker 心跳</h2>{data.workers.length === 0 && <p className="mt-2 text-sm">未记录 worker</p>}{data.workers.map(w => <p className="mt-3 break-all border-t border-[var(--color-border)] pt-2 text-xs" key={w.id}>{w.id} · {w.fresh ? "新鲜" : "过期"} · {w.video_ready ? "就绪" : "未就绪"} · {date(w.heartbeat_at)} {w.readiness_reasons.join("、")}</p>)}</section><section aria-label="账号池与名额"><h2 className="text-base font-semibold">账号池与名额</h2>{(data.accounts ?? []).length === 0 && <p className="mt-2 text-sm">未记录账号</p>}{(data.accounts ?? []).map(a => <p className="mt-3 break-all border-t border-[var(--color-border)] pt-2 text-xs" key={a.id}>{a.id} · {a.enabled ? "启用" : "停用"} · {a.health} · 在途 {a.active_permits}/{a.max_concurrency} · 待核查 {a.unknown_permits} · 凭据 {a.credential_configured ? "已配置" : "未配置"}</p>)}</section></div>
      <p className="pb-6 text-xs text-[var(--color-muted)]">观测时间：{date(data.observed_at)}。历史记录没有细分失败码时，结论保留“证据不足”。</p>
    </>}
  </main>;
}
