"use client";
import { useEffect, useState } from "react";
import type { adminTaskIdentity, adminAttempts, adminDiagnosis, adminOutputEvidence } from "@/lib/video/admin-operations";
type Job = ReturnType<typeof adminTaskIdentity> & { id: string; status: string; phase: string; created_at: string; updated_at: string; attempts: ReturnType<typeof adminAttempts>; diagnosis: ReturnType<typeof adminDiagnosis>; output_evidence?: ReturnType<typeof adminOutputEvidence> };
type Account = { id: string; enabled: boolean; health: string; max_concurrency: number; active_permits: number; unknown_permits: number; credential_configured: boolean };
type Data = { accounts?: Account[]; observed_at: string; jobs: Job[]; queue: { active_count: number; queued_count: number; oldest_age_seconds: number }; pagination: { page: number; has_more: boolean }; worker_summary: { fresh_count: number; ready_count: number }; workers: { id: string; fresh: boolean; video_ready: boolean; heartbeat_at: string; readiness_reasons: string[] }[] };
const date = (s: string | null) => s ? new Date(s).toLocaleString("zh-CN", { hour12: false }) : "未记录";
const inputClass = "rounded border border-[var(--color-border)] bg-[var(--color-bg)] px-3 py-2 text-sm";
export default function VideoOperationsPage() {
  const [data, setData] = useState<Data | null>(null), [error, setError] = useState<string | null>(null), [loading, setLoading] = useState(true);
  const [draft, setDraft] = useState(""), [query, setQuery] = useState(""), [scope, setScope] = useState("active"), [status, setStatus] = useState("");
  const [page, setPage] = useState(0), [refresh, setRefresh] = useState(0);
  useEffect(() => { const timer = setInterval(() => setRefresh(v => v+1), 30000); return () => clearInterval(timer); }, []);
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
  return <main className="page-container min-h-screen py-8 text-[var(--color-text)]">
    <h1 className="text-3xl font-semibold">视频运营诊断</h1>
    <p className="my-3 text-sm">按完整 LampStage 任务 ID、request_id 或第三方任务 ID 查询当前及历史尝试。只读，不重投、不扣款。</p>
    <nav className="mb-5 flex gap-4"><a href="/admin">返回后台</a><a href="/admin/video-accounts">账号池</a><button onClick={() => setRefresh(v => v+1)}>刷新</button></nav>
    <form className="mb-5 flex flex-wrap gap-3" onSubmit={e => { e.preventDefault(); setPage(0); setQuery(draft.trim()); if (draft.trim()) setScope("all"); setRefresh(v => v+1); }}>
      <label className="flex-1">完整 ID<input aria-label="完整任务 ID" className={`${inputClass} block w-full min-w-[240px]`} value={draft} onChange={e => setDraft(e.target.value)} /></label>
      <label>任务范围<select aria-label="任务范围" className={`${inputClass} block`} value={scope} onChange={e => { setPage(0); setScope(e.target.value); }}><option value="active">活跃任务</option><option value="history">历史任务</option><option value="all">全部任务</option></select></label>
      <label>状态<select aria-label="任务状态" className={`${inputClass} block`} value={status} onChange={e => { setPage(0); setStatus(e.target.value); }}><option value="">全部状态</option>{["queued","preparing","generating","assembling","attention","completed","failed","cancelled"].map(s => <option key={s}>{s}</option>)}</select></label>
      <button className={inputClass} type="submit">搜索</button><button className={inputClass} type="button" onClick={() => { setDraft(""); setQuery(""); setPage(0); setStatus(""); setScope("active"); }}>清除</button>
    </form>
    {loading && <p role="status">加载中…</p>}{error && <p role="alert">{error}</p>}
    {data && <>
      <p className="mb-4">全站活跃任务 {data.queue.active_count} · 排队中 {data.queue.queued_count} · 最老活跃任务 {Math.floor(data.queue.oldest_age_seconds/60)} 分钟 · 就绪 worker {data.worker_summary.ready_count}/{data.worker_summary.fresh_count}（统计不随搜索和翻页变化）</p>
      <section aria-label="任务查询结果" className="space-y-4">{data.jobs.length === 0 && <p>没有匹配任务</p>}{data.jobs.map(job => <article key={job.id} className="rounded border border-[var(--color-border)] p-4">
        <dl className="grid gap-2 text-sm"><dt>LampStage 任务 ID</dt><dd className="break-all font-mono select-all">{job.id}</dd><dt>request_id</dt><dd className="break-all font-mono select-all">{job.request_id ?? "未记录"}</dd><dt>平台状态 / 阶段</dt><dd>{job.status} / {job.phase}</dd><dt>诊断</dt><dd>{job.diagnosis.label}</dd><dt>供应商完成证据</dt><dd>{job.diagnosis.provider_completed_observed ? "已保存完成观测或产物核验依据" : "未记录足够证据；有任务号不代表成功"}</dd></dl>
        {job.output_evidence && <div className="mt-3 text-sm">
          <p>约定产物：{job.output_evidence.expected.duration ?? "未知"} 秒 / {job.output_evidence.expected.width ?? "未知"} × {job.output_evidence.expected.height ?? "未知"}</p>
          <p>平台产物记录：{job.output_evidence.output_recorded ? "已记录" : "未记录"}（仅展示已有依据，本次未重新校验媒体）</p>
          {job.output_evidence.candidates.map((c,i) => <p className="break-all" key={i}>拒收候选 {i+1}：{c.duration ?? "未知"} 秒 / {c.width ?? "未知"} × {c.height ?? "未知"} · 完整解码依据：{c.full_decode_verified ? "已记录" : "未记录"} · SHA256：{c.sha256 ?? "未记录"}</p>)}
        </div>}
        <h2 className="mt-4 font-semibold">第三方任务及历史尝试</h2>
        {job.attempts.map((attempt, i) => <div key={`${attempt.attempt_id ?? i}-${i}`} className="mt-2 border-t border-[var(--color-border)] py-2 text-sm">
          <p>{attempt.source === "segment" ? `片段索引 ${attempt.segment_index ?? "未记录"} · 尝试序号 ${attempt.attempt_number ?? "未记录"}` : "直连调用"} · {attempt.current ? "当前尝试" : "历史尝试"} · {attempt.state}</p>
          {attempt.build_id && <p className="break-all">构建 ID（非第三方任务 ID）：{attempt.build_id}</p>}
          <p>第三方任务 ID：<span className="break-all font-mono select-all">{attempt.provider_task_id ?? "未记录，需核查是否已经提交"}</span></p>
          <p>尝试 ID：<span className="break-all font-mono select-all">{attempt.attempt_id ?? "未记录"}</span> · 账号：{attempt.account_id ?? "未记录"}</p>
          <p>提交时间：{date(attempt.submitted_at)} · 观测：{attempt.provider_observation} · {date(attempt.observed_at)}</p>
        </div>)}
        <p className="mt-3 text-sm">下一步：按原任务号只读核查供应商状态及平台收取证据，不重新生成。更新时间：{date(job.updated_at)}</p>
      </article>)}</section>
      <div className="my-5 flex gap-4"><button disabled={page===0} onClick={() => setPage(p=>p-1)}>上一页</button><span>第 {page+1} 页</span><button disabled={!data.pagination.has_more} onClick={() => setPage(p=>p+1)}>下一页</button></div>
      <h2 className="text-lg font-semibold">Worker 心跳</h2>{data.workers.map(w => <p className="my-2 break-all text-sm" key={w.id}>{w.id} · {w.fresh ? "新鲜" : "过期"} · {w.video_ready ? "ready" : "未就绪"} · {date(w.heartbeat_at)} {w.readiness_reasons.join("、")}</p>)}
      <h2 className="mt-5 text-lg font-semibold">账号池与名额</h2>
      {(data.accounts ?? []).map(a => <p className="my-2 break-all text-sm" key={a.id}>{a.id} · {a.enabled ? "启用" : "停用"} · {a.health} · 在途 {a.active_permits}/{a.max_concurrency} · 待核查 {a.unknown_permits} · 凭据 {a.credential_configured ? "已配置" : "未配置"}</p>)}
      <p className="mt-5 text-xs">观测时间：{date(data.observed_at)}。历史记录没有细分失败码时，页面保留“证据不足”。</p>
    </>}
  </main>;
}
