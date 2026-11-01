/**
 * 后台"帐号池"页面。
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
import { ACCOUNT_TYPE_LABELS, CREDENTIAL_REF_PLACEHOLDER, PROVIDER_OPTIONS } from "@/lib/video/account-pool-constants";

type PoolAccount = {
  id: string;
  account_type?: string;
  account_type_label?: string;
  provider?: string;
  provider_label: string;
  label: string | null;
  credential_ref: string | null;
  credential_configured: boolean;
  api_base_url?: string | null;
  model?: string | null;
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
  const [form, setForm] = useState<{
    id: string;
    account_type: "video" | "image";
    provider: string;
    label: string;
    credential_ref: string;
    api_key: string;
    api_base_url: string;
    model: string;
    max_concurrency: number;
    enabled: boolean;
    capabilities: string[];
  }>({ id: "", account_type: "video", provider: "runninghub", label: "", credential_ref: "", api_key: "", api_base_url: "https://www.runninghub.cn", model: "", max_concurrency: 5, enabled: false, capabilities: ["single_call", "original_images"] });
  const [editingId, setEditingId] = useState("");
  const [permitOpen, setPermitOpen] = useState(false);
  const [permitAccountId, setPermitAccountId] = useState("");
  const [permitAttemptId, setPermitAttemptId] = useState("");
  const requestNo = useRef(0);

  const load = useCallback(async (): Promise<boolean> => {
    const current = ++requestNo.current;
    setState("loading");
    try {
      const r = await fetch("/api/admin/video-accounts", { cache: "no-store" });
      if (r.status === 403) { setNotice("无权限访问管理后台。"); setState("error"); return false; }
      if (!r.ok) throw new Error(`HTTP ${r.status}`);
      const d = await r.json();
      if (!Array.isArray(d.accounts)) throw new Error("Invalid response");
      if (current !== requestNo.current) return false;
      setAccounts(d.accounts);
      setSummary(d.summary ?? { usable_count: 0, total_free: 0 });
      setState("ready"); return true;
    } catch {
      if (current === requestNo.current) setState("error"); return false;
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
      if (!r.ok) { setNotice(`操作失败：${d.error || r.status}`); return false; }
      await load();
      return true;
    } catch {
      setNotice("操作失败：网络错误");
      return false;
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

  const resetForm = () => {
    setForm({ id: "", account_type: "video", provider: "runninghub", label: "", credential_ref: "", api_key: "", api_base_url: "https://www.runninghub.cn", model: "", max_concurrency: 5, enabled: false, capabilities: ["single_call", "original_images"] });
    setEditingId("");
  };

  const toggleCapability = (value: string, checked: boolean) => {
    setForm((prev) => ({
      ...prev,
      capabilities: checked ? [...prev.capabilities, value] : prev.capabilities.filter((c) => c !== value),
    }));
  };

  const saveAccount = async () => {
    const id = form.id.trim();
    if (!id) { setNotice("请先填写账号 ID。"); return; }
    setNotice(null);
    try {
      const r = await fetch("/api/admin/video-accounts", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({
          id,
          account_type: form.account_type,
          provider: form.provider,
          label: form.label.trim(),
          credential_ref: form.credential_ref.trim(),
          api_key: form.api_key,
          api_base_url: form.api_base_url.trim(),
          model: form.model.trim(),
          max_concurrency: Math.max(1, Math.trunc(form.max_concurrency) || 5),
          weight: 100,
          enabled: form.enabled,
          capabilities: form.capabilities,
        }),
      });
      const d = await r.json().catch(() => ({}));
      if (!r.ok) { setNotice(`保存失败：${d.error || r.status}`); return; }
      resetForm();
      await load();
    } catch {
      setNotice("保存失败：网络错误");
    }
  };

  const beginEdit = (account: PoolAccount) => {
    setForm({
      id: account.id,
      account_type: account.account_type === "image" ? "image" : "video",
      provider: account.provider ?? "runninghub",
      label: account.label ?? "",
      credential_ref: account.credential_ref ?? "",
      api_key: "",
      api_base_url: account.api_base_url ?? (account.provider === "openlux" ? "https://api.openlux.ai" : "https://www.runninghub.cn"),
      model: account.model ?? "",
      max_concurrency: account.max_concurrency,
      enabled: account.enabled,
      capabilities: account.capabilities,
    });
    setEditingId(account.id);
    setNotice(null);
    document.getElementById("video-account-form")?.scrollIntoView({ behavior: "smooth", block: "start" });
  };

  const removeAccount = async (account: PoolAccount) => {
    if (!window.confirm(`确认删除账号 ${account.id}？历史任务与审计会保留；有在途或待核查任务时无法删除。`)) return;
    setBusy(account.id); setNotice(null);
    try {
      const r = await fetch("/api/admin/video-accounts", { method: "DELETE", headers: { "content-type": "application/json" }, body: JSON.stringify({ account_id: account.id }) });
      if (!r.ok) {
        setNotice(r.status === 409 ? "无法删除：账号仍有在途或待核查任务。请先核对原任务，勿重复提交。" : r.status === 403 ? "删除失败：需要管理员权限，请重新登录。" : r.status === 404 ? "账号不存在或已移除，请刷新列表。" : "删除失败：服务暂时不可用，请稍后刷新核对。");
        return;
      }
      if (editingId === account.id) resetForm();
      const refreshed = await load();
      setNotice(refreshed ? "账号已从账号池移除，历史任务与审计记录已保留。" : "删除请求已成功，但列表未能刷新；请重新登录核对后再操作。");
    } catch { setNotice("网络中断，删除结果尚未确认，请刷新列表核对后再操作。"); }
    finally { setBusy(null); }
  };

  const openPermitDialog = async (accountId: string) => {
    setNotice(null);
    setPermitAttemptId("");
    await loadPermits(accountId);
    setPermitAccountId(accountId);
    setPermitOpen(true);
  };

  const closePermitDialog = () => {
    if (permitAttemptId) return;
    setPermitOpen(false);
    setPermitAttemptId("");
  };

  const resolvePermit = async (attemptId: string, outcome: "charged" | "released") => {
    if (permitAttemptId) return;
    const note = window.prompt("填写核对依据（上游控制台任务号 / 最终状态 / 核对时间）：", "");
    if (note === null) return;
    if (!note.trim()) { setNotice("核清名额必须填写核对依据，本次未提交。"); return; }
    setPermitAttemptId(attemptId);
    try {
      const succeeded = await act(permitAccountId, "resolve_permit", { attempt_id: attemptId, outcome, note: note.trim() });
      if (!succeeded) return;
      await loadPermits(permitAccountId);
      setPermitOpen(false);
    } finally {
      setPermitAttemptId("");
    }
  };

  // 仍使用同一份 notice；对话框打开时把提示放到遮罩内，便于失败后直接重试。
  const noticeView = notice && (
    <div role="alert" className="mb-4 rounded-xl border border-[var(--color-border)] bg-[var(--color-surface)] px-4 py-3 text-[13px] text-[var(--color-danger)]">
      {notice}
    </div>
  );

  return (
    <main className="page-container min-h-screen py-8 text-[var(--color-text)] md:py-12">
      <div className="mb-8 flex flex-wrap items-center justify-between gap-3">
        <h1 className="text-3xl font-semibold tracking-tight">帐号池</h1>
        <a href="/admin" className="text-[13px] font-medium text-[var(--color-accent)] hover:underline">← 返回管理后台</a>
      </div>

      {!permitOpen && noticeView}

      <div className="mb-6 flex flex-wrap gap-4 text-[13px] text-[var(--color-muted)]">
        <span>可用账号 <strong className="text-[var(--color-text)]">{summary.usable_count}</strong></span>
        <span>剩余并发 <strong className="text-[var(--color-text)]">{summary.total_free}</strong></span>
      </div>

      {/* WO-002:ACCOUNT_FORM_BEGIN */}
      <form
        id="video-account-form"
        onSubmit={(e) => { e.preventDefault(); void saveAccount(); }}
        className="mb-6 rounded-xl border border-[var(--color-border)] bg-[var(--color-surface)] p-5"
      >
        <div className="mb-4 flex flex-wrap items-center justify-between gap-2">
          <h2 className="text-[15px] font-semibold">{editingId ? `编辑账号 ${editingId}` : "新增账号"}</h2>
          <span className="text-[12px] text-[var(--color-muted)]">帐号池同时管理视频生成账号和图片生成账号；保存已存在的 ID 即为更新。</span>
        </div>
        <div className="grid gap-4 md:grid-cols-2 lg:grid-cols-3">
          <label className="block">
            <span className="mb-1 block text-[12px] text-[var(--color-muted)]">账号类型</span>
            <select
              aria-label="账号类型"
              value={form.account_type}
              disabled={Boolean(editingId)}
              onChange={(e) => {
                const accountType = e.target.value as "video" | "image";
                const provider = PROVIDER_OPTIONS.find(option => option.type === accountType)!;
                setForm({ ...form, account_type: accountType, provider: provider.value, api_base_url: provider.baseUrl, credential_ref: "", api_key: "", model: "", capabilities: accountType === "video" ? ["single_call", "original_images"] : ["image_generation", "image_edit"] });
              }}
              className="w-full rounded-md border border-[var(--color-border)] bg-[var(--color-surface)] px-3 py-2 text-[14px] outline-none focus:border-[var(--color-accent)]"
            >
              {Object.entries(ACCOUNT_TYPE_LABELS).map(([value, label]) => <option key={value} value={value}>{label}</option>)}
            </select>
          </label>
          <label className="block">
            <span className="mb-1 block text-[12px] text-[var(--color-muted)]">生成接口</span>
            <select
              aria-label="生成接口"
              value={form.provider}
              disabled={Boolean(editingId)}
              onChange={(e) => { const provider = PROVIDER_OPTIONS.find(option => option.value === e.target.value)!; setForm({ ...form, provider: provider.value, api_base_url: provider.baseUrl, credential_ref: "", api_key: "", model: "" }); }}
              className="w-full rounded-md border border-[var(--color-border)] bg-[var(--color-surface)] px-3 py-2 text-[14px] outline-none focus:border-[var(--color-accent)]"
            >
              {PROVIDER_OPTIONS.filter(option => option.type === form.account_type).map(option => <option key={option.value} value={option.value}>{option.label}</option>)}
            </select>
          </label>
          <label className="block">
            <span className="mb-1 block text-[12px] text-[var(--color-muted)]">账号 ID</span>
            <input
              value={form.id}
              readOnly={Boolean(editingId)}
              onChange={(e) => setForm({ ...form, id: e.target.value })}
              required
              placeholder="rh-03"
              className="w-full rounded-md border border-[var(--color-border)] bg-[var(--color-surface)] px-3 py-2 text-[14px] outline-none focus:border-[var(--color-accent)]"
            />
          </label>
          <label className="block">
            <span className="mb-1 block text-[12px] text-[var(--color-muted)]">标签</span>
            <input
              value={form.label}
              onChange={(e) => setForm({ ...form, label: e.target.value })}
              placeholder="RH-03"
              className="w-full rounded-md border border-[var(--color-border)] bg-[var(--color-surface)] px-3 py-2 text-[14px] outline-none focus:border-[var(--color-accent)]"
            />
          </label>
          <label className="block">
            <span className="mb-1 block text-[12px] text-[var(--color-muted)]">{form.provider === "runninghub" ? "RunningHub API Key" : "API Key"}</span>
            <input type="password" autoComplete="new-password" value={form.api_key}
              onChange={e => setForm({ ...form, api_key: e.target.value })}
              required={!editingId && !form.credential_ref}
              placeholder={editingId ? "留空保留现有 Key，填写则替换" : "填写新账号的 API Key"}
              className="w-full rounded-md border border-[var(--color-border)] bg-[var(--color-surface)] px-3 py-2 text-[14px] outline-none focus:border-[var(--color-accent)]" />
            <span className="mt-1 block text-[11px] text-[var(--color-muted)]">密钥加密保存，保存后不回显。编辑时留空即可保留。</span>
          </label>
          <label className="block">
            <span className="mb-1 block text-[12px] text-[var(--color-muted)]">环境变量引用（已有部署可选）</span>
            <input
              value={form.credential_ref}
              onChange={(e) => setForm({ ...form, credential_ref: e.target.value })}
              placeholder={PROVIDER_OPTIONS.find(option => option.value === form.provider)?.keyPrefix + "03" || CREDENTIAL_REF_PLACEHOLDER}
              className="w-full rounded-md border border-[var(--color-border)] bg-[var(--color-surface)] px-3 py-2 text-[14px] outline-none focus:border-[var(--color-accent)]"
            />
            <span className="mt-1 block text-[11px] text-[var(--color-muted)]">已填写 API Key 时无需填写此项。</span>
          </label>
          <label className="block">
            <span className="mb-1 block text-[12px] text-[var(--color-muted)]">接口地址</span>
            <input type="url" required readOnly={form.account_type === "video"} value={form.api_base_url} onChange={(e) => setForm({ ...form, api_base_url: e.target.value })} placeholder="https://…" className="w-full rounded-md border border-[var(--color-border)] bg-[var(--color-surface)] px-3 py-2 text-[14px] outline-none focus:border-[var(--color-accent)]" />
          </label>
          <label className="block">
            <span className="mb-1 block text-[12px] text-[var(--color-muted)]">模型</span>
            {form.account_type === "video" ? <p className="py-2 text-[13px] text-[var(--color-muted)]">使用已配置的 RunningHub 视频工作流</p> : <input required={form.provider === "openai"} value={form.model} onChange={(e) => setForm({ ...form, model: e.target.value })} placeholder={form.provider === "openai" ? "必填，如 gpt-image-2" : "留空支持默认两种模型"} className="w-full rounded-md border border-[var(--color-border)] bg-[var(--color-surface)] px-3 py-2 text-[14px] outline-none focus:border-[var(--color-accent)]" />}
          </label>
          <label className={form.account_type === "image" ? "hidden" : "block"}>
            <span className="mb-1 block text-[12px] text-[var(--color-muted)]">并发上限</span>
            <input
              type="number"
              min={1}
              max={form.account_type === "video" ? 5 : 100}
              value={form.max_concurrency}
              onChange={(e) => setForm({ ...form, max_concurrency: Number(e.target.value) })}
              className="w-full rounded-md border border-[var(--color-border)] bg-[var(--color-surface)] px-3 py-2 text-[14px] outline-none focus:border-[var(--color-accent)]"
            />
          </label>
        </div>
        <fieldset className="mt-4">
          <legend className="mb-2 text-[12px] text-[var(--color-muted)]">能力</legend>
          <div className="flex flex-wrap gap-4 text-[13px]">
            {((form.account_type === "video"
              ? [["single_call", "参考视频"], ["original_images", "原创视频"], ["sixref", "六图参考"], ["multi_reference", "多图参考"]]
              : [["image_generation", "图片生成"], ["image_edit", "图片编辑"]]) as [string, string][]).map(([value, label]) => (
              <label key={value} className="flex items-center gap-2">
                <input
                  type="checkbox"
                  checked={form.capabilities.includes(value)}
                  onChange={(e) => toggleCapability(value, e.target.checked)}
                />
                <span>{label}</span>
              </label>
            ))}
          </div>
        </fieldset>
        <div className="mt-4 flex flex-wrap items-center gap-3">
          <label className="flex items-center gap-2 text-[13px]">
            <input
              type="checkbox"
              checked={form.enabled}
              onChange={(e) => setForm({ ...form, enabled: e.target.checked })}
            />
            <span>启用</span>
          </label>
            <span className="text-[11px] text-[var(--color-muted)]">视频账号默认使用 RunningHub；填好 API Key 和所需配置后可启用。</span>
        </div>
        <div className="mt-5 flex flex-wrap gap-2">
          <button type="submit" className="rounded-md bg-[var(--color-accent)] px-4 py-2 text-[14px] font-medium text-[var(--color-on-accent)]">保存账号</button>
          <button type="button" onClick={resetForm} className="rounded-md border border-[var(--color-border-strong)] px-4 py-2 text-[14px] font-medium text-[var(--color-text)] hover:bg-[var(--color-hover)]">清空表单</button>
        </div>
      </form>
      {/* WO-002:ACCOUNT_FORM_END */}

      {state !== "ready" && <LoadNotice state={state} retry={() => void load()} />}

      {state === "ready" && (
        <div className="overflow-x-auto rounded-xl border border-[var(--color-border)]">
          <table className="min-w-[1100px] w-full text-[13px]">
            <thead className="bg-[var(--color-raised)] text-left text-[var(--color-muted)]">
              <tr>
                <th className="px-4 py-3">账号</th>
                <th className="px-4 py-3">接口 / 密钥引用</th>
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
                  <td className="px-4 py-3">
                    <div className="font-medium">{a.label || a.id}</div>
                    <div className="text-[12px] text-[var(--color-muted)]">{a.id}</div>
                    <div className="mt-1 text-[12px] text-[var(--color-accent)]">{a.account_type_label || (a.account_type === "image" ? "图片生成账号" : "视频生成账号")}</div>
                  </td>
                  <td className="px-4 py-3">
                    <div>{a.provider_label}</div>
                    <div>{a.credential_ref || "—"}</div>
                    <div className="text-[12px] text-[var(--color-muted)]">{a.credential_configured ? "已配置" : "未配置"}</div>
                    {a.api_base_url && <div className="max-w-[260px] truncate text-[11px] text-[var(--color-muted)]" title={a.api_base_url}>{a.api_base_url}</div>}
                  </td>
                  <td className="px-4 py-3">
                    <div>{a.health_label}</div>
                    {!a.enabled && <div className="text-[12px] text-[var(--color-muted)]">未启用</div>}
                    {!a.usable && a.skip_reason_label && <div className="text-[12px] text-[var(--color-danger)]">{a.skip_reason_label}</div>}
                  </td>
                  <td className="px-4 py-3">
                    {a.account_type === "image" ? <span className="text-[12px] text-[var(--color-muted)]">按图片接口配额</span> : <>
                      <div className="font-semibold">{a.active_permits} / {a.max_concurrency}</div>
                      <div className="text-[12px] text-[var(--color-muted)]">剩余 {a.free}</div>
                    </>}
                    {a.unknown_permits > 0 && <div className="text-[12px] text-[var(--color-danger)]">待核清 {a.unknown_permits}</div>}
                  </td>
                  <td className="px-4 py-3">{a.capability_labels.length > 0 ? a.capability_labels.join("、") : "—"}</td>
                  <td className="px-4 py-3 text-[var(--color-muted)]">
                    <div>{fmt(a.cooldown_until)}</div>
                    <div className="mt-1 text-[12px]">{a.last_error_code ? `${a.last_error_code} · ${fmt(a.last_error_at)}` : "—"}</div>
                  </td>
                  <td className="px-4 py-3">
                    <div className="flex flex-wrap gap-1.5">
                      <button
                        type="button"
                        disabled={busy === a.id}
                        onClick={() => void act(a.id, a.enabled ? "disable" : "enable")}
                        className={a.enabled
                          ? "rounded bg-[var(--color-danger-bg)] px-2 py-1 text-[12px] font-medium text-[var(--color-danger)] disabled:opacity-50"
                          : "rounded bg-[var(--color-raised)] px-2 py-1 text-[12px] font-medium text-[var(--color-accent)] hover:bg-[var(--color-hover)] disabled:opacity-50"}
                      >
                        {a.enabled ? "停用" : "启用"}
                      </button>
                      <button type="button" aria-label={`删除账号 ${a.id}`} disabled={busy !== null} onClick={() => void removeAccount(a)} className="rounded bg-[var(--color-danger-bg)] px-2 py-1 text-[12px] font-medium text-[var(--color-danger)] disabled:opacity-50">删除</button>
                      <button
                        type="button"
                        onClick={() => beginEdit(a)}
                        className="rounded bg-[var(--color-raised)] px-2 py-1 text-[12px] font-medium text-[var(--color-accent)] hover:bg-[var(--color-hover)]"
                      >
                        编辑
                      </button>
                      {a.health !== "ok" && (
                        <button
                          type="button"
                          disabled={busy === a.id}
                          onClick={() => void act(a.id, "restore")}
                          className="rounded bg-[var(--color-raised)] px-2 py-1 text-[12px] font-medium text-[var(--color-accent)] hover:bg-[var(--color-hover)] disabled:opacity-50"
                        >
                          恢复健康
                        </button>
                      )}
                      {a.unknown_permits > 0 && (
                        <button
                          type="button"
                          onClick={() => void openPermitDialog(a.id)}
                          className="rounded bg-[var(--color-raised)] px-2 py-1 text-[12px] font-medium text-[var(--color-accent)] hover:bg-[var(--color-hover)]"
                        >
                          核清名额
                        </button>
                      )}
                    </div>
                  </td>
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
      {permitOpen && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4"
          onClick={closePermitDialog}
        >
          <div
            role="dialog"
            aria-modal="true"
            aria-label="核清未确认名额"
            onClick={(e) => e.stopPropagation()}
            className="max-h-[80vh] w-full max-w-2xl overflow-y-auto rounded-xl border border-[var(--color-border)] bg-[var(--color-surface)] p-5"
          >
            <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
              <h2 className="text-[15px] font-semibold">核清未确认名额 · {permitAccountId}</h2>
              <button
                type="button"
                onClick={closePermitDialog}
                disabled={Boolean(permitAttemptId)}
                className="rounded-md border border-[var(--color-border-strong)] px-3 py-1.5 text-[13px] font-medium text-[var(--color-text)] hover:bg-[var(--color-hover)]"
              >
                关闭
              </button>
            </div>
            <p className="mb-3 text-[12px] text-[var(--color-muted)]">
              先到上游控制台核对任务号与最终状态，再确认。核对依据必填，会记入审计日志。
            </p>
            <div className="space-y-2">
              {noticeView}
              {(permits[permitAccountId] ?? []).map((p) => (
                <div key={p.attempt_id} className="rounded-lg border border-[var(--color-border)] bg-[var(--color-raised)] p-3 text-[13px]">
                  <div className="font-medium">{p.attempt_id}</div>
                  <div className="mt-1 text-[12px] text-[var(--color-muted)]">
                    任务 {p.job_id} · 分段 {p.segment_index} · 未确认于 {fmt(p.unknown_at)}
                  </div>
                  <div className="mt-2 flex flex-wrap gap-1.5">
                    <button
                      type="button"
                      disabled={Boolean(permitAttemptId)}
                      onClick={() => void resolvePermit(p.attempt_id, "charged")}
                      className="rounded bg-[var(--color-raised)] px-2 py-1 text-[12px] font-medium text-[var(--color-accent)] hover:bg-[var(--color-hover)] disabled:opacity-50"
                    >
                      确认已扣费
                    </button>
                    <button
                      type="button"
                      disabled={Boolean(permitAttemptId)}
                      onClick={() => void resolvePermit(p.attempt_id, "released")}
                      className="rounded bg-[var(--color-raised)] px-2 py-1 text-[12px] font-medium text-[var(--color-accent)] hover:bg-[var(--color-hover)] disabled:opacity-50"
                    >
                      确认未提交
                    </button>
                  </div>
                </div>
              ))}
              {(permits[permitAccountId] ?? []).length === 0 && (
                <div className="text-[13px] text-[var(--color-muted)]">该账号没有待核清的名额。</div>
              )}
            </div>
          </div>
        </div>
      )}
      {/* WO-002:PERMIT_DIALOG_END */}
    </main>
  );
}

