/**
 * 后台"视频账号池"页面。
 *
 * 数据来源固定为两个接口，页面只负责表单与展示，不含选号逻辑：
 *   GET   /api/admin/video-accounts                        列表 + 池总览
 *   POST  /api/admin/video-accounts                        登记/更新账号
 *   PATCH /api/admin/video-accounts                        启停 / 恢复健康 / 核清名额
 *   GET   /api/admin/video-accounts/permits?account_id=...  待核清名额
 *
 * 页面里不出现供应商名，只用接口返回的中性标签。
 */
"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { CREDENTIAL_REF_PLACEHOLDER } from "@/lib/video/account-pool-constants";

type PoolAccount = {
  id: string;
  provider_label: string;
  label: string | null;
  credential_ref: string | null;
  credential_configured: boolean;
  enabled: boolean;
  health: string;
  health_label: string;
  cooldown_until: string | null;
  max_concurrency: number;
  active_permits: number;
  unknown_permits: number;
  free: number;
  usable: boolean;
  skip_reason: string | null;
  skip_reason_label: string | null;
  weight: number;
  capabilities: string[];
  capability_labels: string[];
  last_error_code: string | null;
  last_error_at: string | null;
};

type UnresolvedPermit = {
  attempt_id: string;
  job_id: string;
  segment_index: number;
  created_at: string;
  unknown_at: string | null;
};

type LoadState = "loading" | "ready" | "error";

const fmt = (s: string | null) =>
  s ? new Date(s).toLocaleString("zh-CN", { hour12: false }) : "—";

function LoadNotice({ state, retry }: { state: LoadState; retry: () => void }) {
  if (state === "ready") return null;
  return (
    <div className="rounded-xl border border-[var(--color-border)] bg-[var(--color-surface)] p-6 text-sm text-[var(--color-muted)]" role={state === "error" ? "alert" : "status"}>
      {state === "loading" ? "加载中…" : <>加载失败，请检查网络后重试。
        <button type="button" onClick={retry} className="ml-3 rounded-lg border border-[var(--color-border-strong)] px-3 py-1.5 font-medium text-[var(--color-accent)] hover:bg-[var(--color-hover)]">重试</button>
      </>}
    </div>
  );
}

export default function VideoAccountsPage() {
  const [accounts, setAccounts] = useState<PoolAccount[]>([]);
  const [summary, setSummary] = useState({ usable_count: 0, total_free: 0 });
  const [state, setState] = useState<LoadState>("loading");
  const [busy, setBusy] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [permits, setPermits] = useState<Record<string, UnresolvedPermit[]>>({});
  const requestNo = useRef(0);

  const load = useCallback(async () => {
    const current = ++requestNo.current;
    setState("loading");
    try {
      const r = await fetch("/api/admin/video-accounts", { cache: "no-store" });
      if (r.status === 403) { setNotice("无权限访问管理后台。"); return; }
      if (!r.ok) throw new Error(`HTTP ${r.status}`);
      const d = await r.json();
      if (!Array.isArray(d.accounts)) throw new Error("Invalid response");
      if (current !== requestNo.current) return;
      setAccounts(d.accounts);
      setSummary(d.summary ?? { usable_count: 0, total_free: 0 });
      setState("ready");
    } catch {
      if (current === requestNo.current) setState("error");
    }
  }, []);

  useEffect(() => { void load(); }, [load]);

  const act = useCallback(async (accountId: string, action: string, extra: Record<string, unknown> = {}) => {
    setBusy(accountId);
    setNotice(null);
    try {
      const r = await fetch("/api/admin/video-accounts", {
        method: "PATCH",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ account_id: accountId, action, ...extra }),
      });
      const d = await r.json().catch(() => ({}));
      if (!r.ok) { setNotice(`操作失败：${d.error || r.status}`); return; }
      await load();
    } catch {
      setNotice("操作失败：网络错误");
    } finally {
      setBusy(null);
    }
  }, [load]);

  const loadPermits = useCallback(async (accountId: string) => {
    try {
      const r = await fetch(`/api/admin/video-accounts/permits?account_id=${encodeURIComponent(accountId)}`, { cache: "no-store" });
      if (!r.ok) { setNotice("读取待核清名额失败。"); return; }
      const d = await r.json();
      setPermits(prev => ({ ...prev, [accountId]: Array.isArray(d.permits) ? d.permits : [] }));
    } catch {
      setNotice("读取待核清名额失败：网络错误");
    }
  }, []);

  return (
    <main className="page-container min-h-screen py-8 text-[var(--color-text)] md:py-12">
      <div className="mb-8 flex flex-wrap items-center justify-between gap-3">
        <h1 className="text-3xl font-semibold tracking-tight">视频账号池</h1>
        <a href="/admin" className="text-[13px] font-medium text-[var(--color-accent)] hover:underline">← 返回管理后台</a>
      </div>

      {notice && (
        <div role="alert" className="mb-4 rounded-xl border border-[var(--color-border)] bg-[var(--color-surface)] px-4 py-3 text-[13px] text-[var(--color-danger)]">
          {notice}
        </div>
      )}

      <div className="mb-6 flex flex-wrap gap-4 text-[13px] text-[var(--color-muted)]">
        <span>可用账号 <strong className="text-[var(--color-text)]">{summary.usable_count}</strong></span>
        <span>剩余并发 <strong className="text-[var(--color-text)]">{summary.total_free}</strong></span>
      </div>

      {/* WO-002:ACCOUNT_FORM_BEGIN */}
      {/* WO-002:ACCOUNT_FORM_END */}

      {state !== "ready" && <LoadNotice state={state} retry={() => void load()} />}

      {state === "ready" && (
        <div className="overflow-x-auto rounded-xl border border-[var(--color-border)]">
          <table className="min-w-[1100px] w-full text-[13px]">
            <thead className="bg-[var(--color-raised)] text-left text-[var(--color-muted)]">
              <tr>
                <th className="px-4 py-3">账号</th>
                <th className="px-4 py-3">密钥引用</th>
                <th className="px-4 py-3">状态</th>
                <th className="px-4 py-3">并发</th>
                <th className="px-4 py-3">能力</th>
                <th className="px-4 py-3">冷却 / 最近错误</th>
                <th className="px-4 py-3">操作</th>
              </tr>
            </thead>
            <tbody>
              {accounts.map((a) => (
                <tr key={a.id} className="border-t border-[var(--color-border)]">
                  {/* WO-002:ROW_CELLS_BEGIN */}
                  {/* WO-002:ROW_CELLS_END */}
                </tr>
              ))}
              {accounts.length === 0 && (
                <tr>
                  <td colSpan={7} className="px-4 py-8 text-center text-[var(--color-muted)]">
                    还没有登记账号，请用上面的表单新增。
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        </div>
      )}

      {/* WO-002:PERMIT_DIALOG_BEGIN */}
      {/* WO-002:PERMIT_DIALOG_END */}
    </main>
  );
}
