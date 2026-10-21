"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { ArrowsClockwise, Copy, Key, PauseCircle, PencilSimple, PlayCircle, Plus, Trash } from "@phosphor-icons/react";
import { LoginModal } from "@/components/auth/LoginModal";
import { notifySessionExpired, SESSION_CHANGE_EVENT, SESSION_LOGOUT_STORAGE_KEY } from "@/components/auth/session-events";
import { SiteHeader } from "@/components/site/SiteHeader";
import { SiteFooter } from "@/components/site/SiteFooter";
import { useLang } from "@/components/i18n/LangProvider";
import { Dialog } from "@/components/ui/Dialog";
import { VideoJobManager } from "@/components/account/VideoJobManager";
import { VideoTemplateManager } from "@/components/account/VideoTemplateManager";
import { CharacterLibraryManager } from "@/components/account/CharacterLibraryManager";
import { AccountBilling } from "@/components/account/AccountBilling";

type KeyStatus = "active" | "disabled" | "expired" | "exhausted";
type ApiKey = {
  id: string; name: string; prefix: string; created_at: string; last_used_at: string | null; revoked_at: string | null;
  usage_count: number; usage_limit: number | null; credit_limit: number | null; credits_used: number; expires_at: string | null; copyable: boolean; status: KeyStatus;
};
type KeyDialog = { kind: "edit" | "reset" | "deactivate" | "delete"; key: ApiKey };
type Pending = "create" | "copy" | "dialog" | "activate" | null;

/** 日期输入框（本地日期）→ 当天 23:59:59 的 ISO 时间；空值表示永久有效。 */
function dateInputToIso(value: string) {
  if (!value) return null;
  const date = new Date(`${value}T23:59:59`);
  return Number.isFinite(date.getTime()) ? date.toISOString() : null;
}
function isoToDateInput(value: string | null) {
  if (!value) return "";
  const date = new Date(value);
  const pad = (n: number) => String(n).padStart(2, "0");
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}`;
}
function limitInputToValue(value: string): number | null | "invalid" {
  const trimmed = value.trim();
  if (!trimmed) return null;
  const parsed = Number(trimmed);
  return Number.isSafeInteger(parsed) && parsed >= 1 && parsed <= 1_000_000_000 ? parsed : "invalid";
}
function normalizeKey(raw: Partial<ApiKey> & { id: string }): ApiKey {
  return {
    name: "", prefix: "", created_at: new Date().toISOString(), last_used_at: null, revoked_at: null,
    usage_count: 0, usage_limit: null, credit_limit: null, credits_used: 0, expires_at: null, copyable: false, status: "active", ...raw,
  } as ApiKey;
}

export default function AccountPage() {
  const { lang } = useLang();
  const zh = lang === "zh";
  const [keys, setKeys] = useState<ApiKey[]>([]);
  const [state, setState] = useState<"loading" | "ready" | "unauth" | "error">("loading");
  const [loginOpen, setLoginOpen] = useState(false);
  const [name, setName] = useState("WorkBuddy");
  const [createLimit, setCreateLimit] = useState("");
  const [createCreditLimit, setCreateCreditLimit] = useState("");
  const [createExpiry, setCreateExpiry] = useState("");
  const [newKey, setNewKey] = useState<{ id: string; secret: string; reason: "created" | "reset" | "copied" } | null>(null);
  const [pending, setPending] = useState<Pending>(null);
  const pendingRef = useRef(false);
  const sessionEpoch = useRef(0);
  const [jobsBusy, setJobsBusy] = useState(false);
  const [templatesBusy, setTemplatesBusy] = useState(false);
  const [charactersBusy, setCharactersBusy] = useState(false);
  const [characterRefresh, setCharacterRefresh] = useState(0);
  const [templateRefresh, setTemplateRefresh] = useState(0);
  const accountBusy = jobsBusy || templatesBusy || charactersBusy;
  const templateSaved = useCallback(() => setTemplateRefresh(value => value + 1), []);
  const characterSaved = useCallback(() => setCharacterRefresh(value => value + 1), []);
  const [notice, setNotice] = useState<{ text: string; error: boolean } | null>(null);
  const [dialog, setDialog] = useState<KeyDialog | null>(null);
  const [dialogError, setDialogError] = useState("");
  const [editName, setEditName] = useState("");
  const [editLimit, setEditLimit] = useState("");
  const [editCreditLimit, setEditCreditLimit] = useState("");
  const [editExpiry, setEditExpiry] = useState("");
  const keysHeading = useRef<HTMLHeadingElement>(null);
  const activeCount = keys.filter(key => !key.revoked_at).length;
  const today = isoToDateInput(new Date().toISOString());

  const resetPrivateState = useCallback(() => {
    sessionEpoch.current++; pendingRef.current = false; setPending(null);
    setKeys([]); setNewKey(null); setDialog(null); setDialogError(""); setNotice(null); setState("unauth");
  }, []);
  const clearSession = useCallback(() => {
    resetPrivateState();
    notifySessionExpired();
  }, [resetPrivateState]);
  useEffect(() => {
    const onSessionChange = (event: Event) => {
      if ((event as CustomEvent).detail === "expired") resetPrivateState();
    };
    const onStorage = (event: StorageEvent) => {
      if (event.key === SESSION_LOGOUT_STORAGE_KEY && event.newValue) resetPrivateState();
    };
    window.addEventListener(SESSION_CHANGE_EVENT, onSessionChange);
    window.addEventListener("storage", onStorage);
    return () => {
      window.removeEventListener(SESSION_CHANGE_EVENT, onSessionChange);
      window.removeEventListener("storage", onStorage);
    };
  }, [resetPrivateState]);
  const jobSessionExpired = useCallback(() => {
    clearSession();
    setNotice({ text: lang === "zh" ? "登录已过期，请重新登录。" : "Your session expired. Please sign in again.", error: true });
  }, [clearSession, lang]);

  const load = useCallback(async () => {
    const epoch = sessionEpoch.current;
    setState("loading");
    try {
      const response = await fetch("/api/account/api-keys", { cache: "no-store" });
      if (epoch !== sessionEpoch.current) return;
      if (response.status === 401) { clearSession(); return; }
      if (!response.ok) throw new Error("load failed");
      const data = await response.json();
      if (epoch !== sessionEpoch.current) return;
      const loadedKeys: ApiKey[] = Array.isArray(data.keys) ? data.keys.map(normalizeKey) : [];
      setKeys(loadedKeys);
      setNewKey(current => current && !loadedKeys.some(key => key.id === current.id) ? null : current);
      setState("ready");
    } catch { if (epoch === sessionEpoch.current) setState("error"); }
  }, [clearSession]);
  useEffect(() => { void load(); }, [load]);

  const t = (zhText: string, enText: string) => (zh ? zhText : enText);
  const sessionExpiredNotice = () => {
    clearSession();
    setNotice({ text: t("登录已过期，请重新登录。", "Your session expired. Please sign in again."), error: true });
  };
  const errorText = (code: string | undefined) => {
    switch (code) {
      case "key_limit_reached": return t("有效密钥已达到 10 个上限，请先停用或删除不用的密钥。", "You have reached the limit of 10 active keys. Disable or delete an unused key first.");
      case "invalid_usage_limit": return t("调用次数上限需为 1 到 10 亿之间的整数，留空表示不限。", "The call limit must be a whole number between 1 and 1,000,000,000, or empty for unlimited.");
      case "invalid_credit_limit": return t("Token 额度需为 1 到 10 亿之间的整数，留空表示不单独限制。", "The Token allowance must be a whole number between 1 and 1,000,000,000, or empty for no per-key cap.");
      case "invalid_expiry": return t("有效期需晚于今天，留空表示永久有效。", "The expiry must be later than today, or empty for no expiry.");
      case "invalid_name": return t("名称不能为空。", "The name cannot be empty.");
      case "invalid_origin": return t("请求来源校验未通过，请直接在 lampstage.com 账号页操作。", "The request origin was rejected. Please use the account page on lampstage.com directly.");
      case "not_found": return t("未找到该密钥，请刷新页面后重试。", "This key could not be found. Refresh the page and try again.");
      case "secret_unavailable_reset_required": return t("这把密钥创建于旧版本，服务器只保存了校验信息，无法再次复制。请点「重置」生成新密钥。", "This key was created before repeat-copy was available and cannot be copied again. Use Reset to issue a new secret.");
      default: return t("操作失败，请稍后重试。", "The action failed. Please try again.");
    }
  };
  const upsertKey = (credential: Partial<ApiKey> & { id: string }) => {
    const next = normalizeKey(credential);
    setKeys(current => current.some(key => key.id === next.id) ? current.map(key => key.id === next.id ? next : key) : [next, ...current]);
  };

  /** 统一的请求包装：处理会话过期、并发锁、会话切换后的过期响应。 */
  async function run(kind: Exclude<Pending, null>, action: (epoch: number) => Promise<void>, onNetworkError: () => void) {
    if (pendingRef.current || accountBusy) return;
    const epoch = sessionEpoch.current;
    pendingRef.current = true; setPending(kind);
    try { await action(epoch); }
    catch { if (epoch === sessionEpoch.current) onNetworkError(); }
    finally { if (epoch === sessionEpoch.current) { pendingRef.current = false; setPending(null); } }
  }

  async function createKey() {
    const usageLimit = limitInputToValue(createLimit);
    const creditLimit = limitInputToValue(createCreditLimit);
    if (usageLimit === "invalid") { setNotice({ text: errorText("invalid_usage_limit"), error: true }); return; }
    if (creditLimit === "invalid") { setNotice({ text: errorText("invalid_credit_limit"), error: true }); return; }
    setNewKey(null); setNotice(null);
    await run("create", async epoch => {
      const response = await fetch("/api/account/api-keys", {
        method: "POST", headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ name, usage_limit: usageLimit, credit_limit: creditLimit, expires_at: dateInputToIso(createExpiry) }),
      });
      if (epoch !== sessionEpoch.current) return;
      if (response.status === 401) { sessionExpiredNotice(); return; }
      const data = await response.json();
      if (epoch !== sessionEpoch.current) return;
      if (!response.ok || typeof data.key !== "string" || typeof data.credential?.id !== "string") {
        setNotice({ text: errorText(data?.error), error: true }); return;
      }
      setNewKey({ id: data.credential.id, secret: data.key, reason: "created" });
      upsertKey(data.credential);
      setCreateLimit(""); setCreateCreditLimit(""); setCreateExpiry("");
      setNotice({
        text: data.credential.copyable
          ? t("密钥已生成。之后也可以在列表里随时再次复制。请粘贴到 WorkBuddy 的凭据或 secrets 字段，不要粘贴到聊天。", "Key created. You can copy it again from the list later. Paste it into WorkBuddy's credential or secrets field, never into chat.")
          : t("密钥已生成，但服务器暂未开启重复复制，请现在保存好。请粘贴到 WorkBuddy 的凭据或 secrets 字段，不要粘贴到聊天。", "Key created, but repeat-copy is not enabled on the server yet. Save it now, into WorkBuddy's credential or secrets field, never into chat."),
        error: false,
      });
    }, () => setNotice({ text: t("网络异常，未能确认是否生成。请刷新页面核对。", "A network error occurred. Refresh the page to check whether the key was created."), error: true }));
  }

  async function writeClipboard(secret: string) {
    if (!navigator.clipboard?.writeText) throw new Error("clipboard_unavailable");
    await navigator.clipboard.writeText(secret);
  }

  async function copyNewKey() {
    if (!newKey) return;
    setNotice(null);
    await run("copy", async epoch => {
      try { await writeClipboard(newKey.secret); }
      catch {
        if (epoch === sessionEpoch.current) setNotice({ text: t("复制失败，请手动选中上方密钥复制。", "Copy failed. Select the key above and copy it manually."), error: true });
        return;
      }
      if (epoch === sessionEpoch.current) setNotice({ text: t("已复制。", "Copied."), error: false });
    }, () => undefined);
  }

  async function copyStoredKey(key: ApiKey) {
    setNotice(null);
    await run("copy", async epoch => {
      const response = await fetch(`/api/account/api-keys/${encodeURIComponent(key.id)}`, { cache: "no-store" });
      if (epoch !== sessionEpoch.current) return;
      if (response.status === 401) { sessionExpiredNotice(); return; }
      const data = await response.json();
      if (epoch !== sessionEpoch.current) return;
      if (!response.ok || typeof data.key !== "string") { setNotice({ text: errorText(data?.error), error: true }); return; }
      try {
        await writeClipboard(data.key);
        if (epoch === sessionEpoch.current) setNotice({ text: t(`已复制「${key.name}」。`, `Copied "${key.name}".`), error: false });
      } catch {
        // 剪贴板不可用（如非 HTTPS）时，把密钥显示出来供手动复制。
        if (epoch === sessionEpoch.current) {
          setNewKey({ id: key.id, secret: data.key, reason: "copied" });
          setNotice({ text: t("浏览器不允许自动复制，密钥已显示在上方，请手动复制。", "The browser blocked clipboard access. The key is shown above for manual copy."), error: true });
        }
      }
    }, () => setNotice({ text: t("网络异常，复制失败，请重试。", "A network error occurred. Please try again."), error: true }));
  }

  async function activate(key: ApiKey) {
    setNotice(null);
    await run("activate", async epoch => {
      const response = await fetch(`/api/account/api-keys/${encodeURIComponent(key.id)}/activate`, { method: "POST" });
      if (epoch !== sessionEpoch.current) return;
      if (response.status === 401) { sessionExpiredNotice(); return; }
      const data = await response.json();
      if (epoch !== sessionEpoch.current) return;
      if (!response.ok) { setNotice({ text: errorText(data?.error), error: true }); return; }
      upsertKey(data.credential);
      setNotice({ text: t(`「${key.name}」已启用。`, `"${key.name}" is enabled.`), error: false });
    }, () => setNotice({ text: t("网络异常，请刷新页面核对状态。", "A network error occurred. Refresh the page to check the status."), error: true }));
  }

  function openDialog(kind: KeyDialog["kind"], key: ApiKey) {
    if (pendingRef.current || accountBusy) return;
    setDialogError("");
    if (kind === "edit") {
      setEditName(key.name);
      setEditLimit(key.usage_limit == null ? "" : String(key.usage_limit));
      setEditCreditLimit(key.credit_limit == null ? "" : String(key.credit_limit));
      setEditExpiry(isoToDateInput(key.expires_at));
    }
    setDialog({ kind, key });
  }
  function closeDialog() {
    if (pendingRef.current) return;
    setDialog(null); setDialogError("");
  }

  async function confirmDialog() {
    if (!dialog) return;
    const { kind, key } = dialog;
    let request: { url: string; init: RequestInit };
    const base = `/api/account/api-keys/${encodeURIComponent(key.id)}`;
    if (kind === "edit") {
      const usageLimit = limitInputToValue(editLimit);
      const creditLimit = limitInputToValue(editCreditLimit);
      if (!editName.trim()) { setDialogError(errorText("invalid_name")); return; }
      if (usageLimit === "invalid") { setDialogError(errorText("invalid_usage_limit")); return; }
      if (creditLimit === "invalid") { setDialogError(errorText("invalid_credit_limit")); return; }
      const body: Record<string, unknown> = { name: editName, usage_limit: usageLimit, credit_limit: creditLimit };
      // 有效期未改动时不提交，避免已过期密钥因为“过去时间”校验而无法修改名称。
      if (editExpiry !== isoToDateInput(key.expires_at)) body.expires_at = dateInputToIso(editExpiry);
      request = { url: base, init: { method: "PATCH", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) } };
    } else if (kind === "reset") request = { url: `${base}/reset`, init: { method: "POST" } };
    else if (kind === "deactivate") request = { url: `${base}/deactivate`, init: { method: "POST" } };
    else request = { url: base, init: { method: "DELETE" } };
    setDialogError(""); setNotice(null);
    await run("dialog", async epoch => {
      const response = await fetch(request.url, request.init);
      if (epoch !== sessionEpoch.current) return;
      if (response.status === 401) { setDialog(null); sessionExpiredNotice(); return; }
      const data = await response.json();
      if (epoch !== sessionEpoch.current) return;
      if (!response.ok) { setDialogError(errorText(data?.error)); return; }
      if (kind === "delete") {
        setKeys(current => current.filter(item => item.id !== key.id));
        setNewKey(current => current?.id === key.id ? null : current);
        setNotice({ text: t(`「${key.name}」已永久删除。`, `"${key.name}" was permanently deleted.`), error: false });
      } else {
        upsertKey(data.credential);
        if (kind === "reset" && typeof data.key === "string") {
          setNewKey({ id: key.id, secret: data.key, reason: "reset" });
          setNotice({ text: t("已重置，旧密钥立即失效。请把新密钥更新到 WorkBuddy。", "Reset complete. The old secret no longer works; update WorkBuddy with the new one."), error: false });
        } else if (kind === "deactivate") {
          setNewKey(current => current?.id === key.id ? null : current);
          setNotice({ text: t(`「${key.name}」已停用，可随时重新启用。`, `"${key.name}" is disabled. You can enable it again at any time.`), error: false });
        } else {
          setNotice({ text: t("已保存。", "Saved."), error: false });
        }
      }
      setDialog(null);
      requestAnimationFrame(() => keysHeading.current?.focus());
    }, () => setDialogError(t("网络异常，无法确认结果。请重试或刷新页面核对。", "A network error prevented confirmation. Retry or refresh to check.")));
  }

  const formatDate = (value: string) => new Date(value).toLocaleString(zh ? "zh-CN" : "en-US");
  const formatDay = (value: string) => new Date(value).toLocaleDateString(zh ? "zh-CN" : "en-US");
  const statusLabel: Record<KeyStatus, { text: string; className: string }> = {
    active: { text: t("可用", "Active"), className: "border-[var(--color-success-border)] text-[var(--color-success)]" },
    disabled: { text: t("已停用", "Disabled"), className: "border-[var(--color-border)] text-[var(--color-muted)]" },
    expired: { text: t("已过期", "Expired"), className: "border-[var(--color-danger-border)] text-[var(--color-danger)]" },
    exhausted: { text: t("次数已用完", "Limit reached"), className: "border-[var(--color-danger-border)] text-[var(--color-danger)]" },
  };
  const busy = pending !== null || accountBusy;
  const dialogTitle = dialog && {
    edit: t("修改 API 密钥", "Edit API key"),
    reset: t("重置 API 密钥？", "Reset API key?"),
    deactivate: t("停用 API 密钥？", "Disable API key?"),
    delete: t("永久删除 API 密钥？", "Permanently delete API key?"),
  }[dialog.kind];
  const dialogBody = dialog && {
    edit: "",
    reset: t("会生成一把新密钥，旧密钥立即失效，正在使用它的 WorkBuddy 需要更新。名称、调用上限、有效期和已用次数保持不变。", "A new secret is issued and the old one stops working immediately; update WorkBuddy afterwards. Name, call limit, expiry and usage count are kept."),
    deactivate: t("停用后，使用此密钥的应用将暂时无法调用 API。之后可以随时重新启用，密钥本身不变。", "Applications using this key lose API access until you enable it again. The secret itself is not changed."),
    delete: t("删除后无法恢复，使用此密钥的应用将永久失去 API 访问。如果只是暂时不用，建议选择「停用」。", "This cannot be undone and applications using this key lose API access permanently. To pause it instead, use Disable."),
  }[dialog.kind];
  const dialogConfirm = dialog && {
    edit: t("保存", "Save"), reset: t("确认重置", "Reset key"), deactivate: t("确认停用", "Disable key"), delete: t("永久删除", "Delete permanently"),
  }[dialog.kind];
  const dangerous = dialog?.kind === "delete" || dialog?.kind === "reset";

  return <div className="flex min-h-screen flex-col bg-[var(--color-bg)]"><SiteHeader active="account" /><main className="page-container flex-1 py-10 md:py-16">
    <section className="mx-auto max-w-3xl"><span className="section-kicker">{t("账户中心", "YOUR ACCOUNT")}</span><h1 className="page-heading mt-3">{t("余额、任务与 API 密钥", "Balance, tasks & API keys")}</h1><p className="page-description mt-3">{t("管理云端视频任务，连接你的 WorkBuddy Expert。每个账号拥有独立额度和密钥。", "Manage your cloud video tasks and connect your WorkBuddy Expert. Each account has its own capacity and keys.")}</p>
      {state === "ready" && <><nav aria-label={t("账户区域", "Account sections")} className="mt-5 flex flex-wrap gap-4 text-sm"><a className="underline underline-offset-4" href="#billing">{t("余额与充值", "Balance & recharge")}</a><a className="underline underline-offset-4" href="#video-jobs">{t("视频任务", "Video tasks")}</a><a className="underline underline-offset-4" href="#characters">{t("人物库", "Characters")}</a><a className="underline underline-offset-4" href="#video-templates">{t("私人模板", "Private templates")}</a><a className="underline underline-offset-4" href="#api-keys">{t("API 密钥", "API keys")}</a></nav><AccountBilling onSessionExpired={jobSessionExpired} /><VideoJobManager onSessionExpired={jobSessionExpired} disabled={pending !== null || dialog !== null || templatesBusy || charactersBusy} onBusyChange={setJobsBusy} onTemplateSaved={templateSaved} onCharacterSaved={characterSaved} /><CharacterLibraryManager onSessionExpired={jobSessionExpired} disabled={pending !== null || dialog !== null || jobsBusy || templatesBusy} onBusyChange={setCharactersBusy} refreshKey={characterRefresh} /><VideoTemplateManager onSessionExpired={jobSessionExpired} disabled={pending !== null || dialog !== null || jobsBusy || charactersBusy} onBusyChange={setTemplatesBusy} refreshKey={templateRefresh} /></>}
      <h2 id="api-keys" className="mt-8 text-xl font-semibold">{t("API 密钥", "API keys")}</h2>
      {notice && <p role={notice.error ? "alert" : "status"} className={`mt-4 text-sm ${notice.error ? "text-[var(--color-danger)]" : "text-[var(--color-body)]"}`}>{notice.text}</p>}
      {state === "loading" && <div className="surface mt-8 p-7">{t("正在加载…", "Loading…")}</div>}
      {state === "unauth" && <div className="surface mt-8 p-7 text-center"><Key size={34} className="mx-auto text-[var(--color-accent)]" /><p className="mt-4 text-[var(--color-muted)]">{t("登录后查看视频任务，生成和管理 API 密钥。", "Sign in to view video tasks and manage API keys.")}</p><button className="btn btn-primary mt-5" type="button" onClick={() => setLoginOpen(true)}>{t("登录 / 注册", "Sign in / Register")}</button></div>}
      {state === "error" && <div className="surface mt-8 p-7">{t("暂时无法加载，请重试。", "Could not load your keys. Retry shortly.")}<button type="button" className="btn btn-outline ml-3" onClick={() => void load()}>{t("重试", "Retry")}</button></div>}
      {state === "ready" && <>
        <div className="surface mt-8 p-7">
          <h2 className="text-lg font-semibold">{t("生成新密钥", "Create a key")}</h2>
          <div className="mt-4 grid gap-3 sm:grid-cols-2">
            <label className="flex flex-col gap-1 text-sm sm:col-span-2">{t("名称", "Name")}<input className="input min-w-0" value={name} onChange={event => setName(event.target.value)} maxLength={80} /></label>
            <label className="flex flex-col gap-1 text-sm">{t("Token 额度（选填）", "Token allowance (optional)")}<input className="input min-w-0" inputMode="numeric" placeholder={t("留空 = 不单独限制", "Empty = no per-key cap")} value={createCreditLimit} onChange={event => setCreateCreditLimit(event.target.value.replace(/[^\d]/g, ""))} /></label>
            <label className="flex flex-col gap-1 text-sm">{t("调用次数上限（选填）", "Call limit (optional)")}<input className="input min-w-0" inputMode="numeric" placeholder={t("留空 = 不限", "Empty = unlimited")} value={createLimit} onChange={event => setCreateLimit(event.target.value.replace(/[^\d]/g, ""))} /></label>
            <label className="flex flex-col gap-1 text-sm">{t("有效期至（选填）", "Expires on (optional)")}<input className="input min-w-0" type="date" min={today} value={createExpiry} onChange={event => setCreateExpiry(event.target.value)} /></label>
            <div className="flex items-end sm:col-span-1"><button className="btn btn-primary w-full" type="button" onClick={() => void createKey()} disabled={busy}><Plus size={18} />{pending === "create" ? "…" : t("生成 API 密钥", "Create API key")}</button></div>
          </div>
          <p className="mt-3 text-xs text-[var(--color-muted)]">{t("Token 额度：这把密钥最多能花掉账户多少 Token（图片、视频按实际任务扣费，失败退款会还回额度），同时仍受账户余额限制。调用次数：这把密钥成功调用接口的次数，查询类请求也计入。两项都可留空。", "Token allowance caps how many account Tokens this key may spend on image and video tasks (refunds are returned to the allowance); the account balance still applies. Call limit counts every API request made with the key, including read-only ones. Both are optional.")}</p>
          {newKey && <div className="mt-5 rounded-xl border border-[var(--color-success-border)] bg-[var(--color-success-bg)] p-4">
            <p className="text-sm font-semibold">{newKey.reason === "reset" ? t("新密钥（重置后）", "New secret (after reset)") : newKey.reason === "copied" ? t("密钥", "Key") : t("新密钥", "New key")} · {keys.find(key => key.id === newKey.id)?.name}</p>
            <code className="mt-2 block break-all text-xs text-[var(--color-success)]">{newKey.secret}</code>
            <div className="mt-3 flex flex-wrap gap-2"><button type="button" className="btn btn-outline !min-h-0 !py-2" onClick={() => void copyNewKey()} disabled={busy}><Copy size={16} />{t("复制密钥", "Copy key")}</button><button type="button" className="btn btn-outline !min-h-0 !py-2" onClick={() => setNewKey(null)}>{t("隐藏", "Hide")}</button></div>
          </div>}
        </div>
        <div className="mt-6 space-y-3">
          <h2 ref={keysHeading} tabIndex={-1} className="text-lg font-semibold">{t("我的密钥", "Your keys")} ({keys.length}) <span className="text-sm font-normal text-[var(--color-muted)]">· {t(`启用中 ${activeCount}/10`, `${activeCount}/10 enabled`)}</span></h2>
          {keys.length === 0 && <div className="surface p-7 text-sm text-[var(--color-muted)]">{t("还没有 API 密钥。", "No API keys yet.")}</div>}
          {keys.map(key => {
            const status = statusLabel[key.status] ?? statusLabel.active;
            return <div className="surface p-5" key={key.id}>
              <div className="flex flex-wrap items-start justify-between gap-3">
                <div className="min-w-0">
                  <p className="flex flex-wrap items-center gap-2 break-words font-semibold">{key.name}<span className={`rounded-full border px-2 py-0.5 text-xs font-normal ${status.className}`}>{status.text}</span></p>
                  <code className="break-all text-xs text-[var(--color-muted)]">{key.prefix}••••••••</code>
                  <p className="mt-1 text-xs text-[var(--color-muted)]">
                    {t("已用 Token", "Tokens used")} {key.credits_used.toLocaleString()} / {key.credit_limit == null ? t("不单独限制", "no per-key cap") : key.credit_limit.toLocaleString()}
                    {key.credit_limit != null && key.credits_used >= key.credit_limit ? ` · ${t("额度已用完", "allowance used up")}` : ""}
                  </p>
                  <p className="mt-1 text-xs text-[var(--color-muted)]">
                    {t("已调用", "Calls")} {key.usage_count.toLocaleString()} / {key.usage_limit == null ? t("不限", "unlimited") : key.usage_limit.toLocaleString()} {t("次", "")}
                    {" · "}{key.expires_at ? `${t("有效期至", "Expires")} ${formatDay(key.expires_at)}` : t("永久有效", "No expiry")}
                  </p>
                  <p className="mt-1 text-xs text-[var(--color-muted)]">{t("创建于", "Created")} {formatDate(key.created_at)}{key.last_used_at ? ` · ${t("最近使用", "Last used")} ${formatDate(key.last_used_at)}` : ""}</p>
                  {!key.copyable && <p className="mt-1 text-xs text-[var(--color-muted)]">{t("此密钥不能再次复制，需要时请「重置」。", "This key cannot be copied again; use Reset if you need the secret.")}</p>}
                </div>
              </div>
              <div className="mt-3 flex flex-wrap gap-2">
                <button type="button" className="btn btn-outline !min-h-0 !py-1.5 text-sm" disabled={busy || !key.copyable} title={key.copyable ? undefined : t("需重置后可复制", "Reset to enable copying")} onClick={() => void copyStoredKey(key)}><Copy size={15} />{t("复制", "Copy")}</button>
                <button type="button" className="btn btn-outline !min-h-0 !py-1.5 text-sm" disabled={busy} onClick={() => openDialog("edit", key)}><PencilSimple size={15} />{t("修改", "Edit")}</button>
                <button type="button" className="btn btn-outline !min-h-0 !py-1.5 text-sm" disabled={busy} onClick={() => openDialog("reset", key)}><ArrowsClockwise size={15} />{t("重置", "Reset")}</button>
                {key.revoked_at
                  ? <button type="button" className="btn btn-outline !min-h-0 !py-1.5 text-sm" disabled={busy} onClick={() => void activate(key)}><PlayCircle size={15} />{pending === "activate" ? "…" : t("启用", "Enable")}</button>
                  : <button type="button" className="btn btn-outline !min-h-0 !py-1.5 text-sm" disabled={busy} onClick={() => openDialog("deactivate", key)}><PauseCircle size={15} />{t("停用", "Disable")}</button>}
                <button type="button" className="btn btn-outline !min-h-0 !py-1.5 text-sm !text-[var(--color-danger)]" disabled={busy} onClick={() => openDialog("delete", key)}><Trash size={15} />{t("删除", "Delete")}</button>
              </div>
            </div>;
          })}
        </div>
      </>}
    </section></main><SiteFooter /><LoginModal open={loginOpen} onClose={() => setLoginOpen(false)} onSignedIn={() => { setLoginOpen(false); setNotice(null); void load(); }} />
    <Dialog open={dialog !== null} onClose={closeDialog} titleId="key-dialog-title">
      <h2 id="key-dialog-title" className="text-xl font-semibold">{dialogTitle}</h2>
      {dialog && dialog.kind !== "edit" && <p className="mt-4 break-words font-semibold">{dialog.key.name}</p>}
      {dialog?.kind === "edit"
        ? <div className="mt-4 grid gap-3">
            <label className="flex flex-col gap-1 text-sm">{t("名称", "Name")}<input className="input" value={editName} maxLength={80} onChange={event => setEditName(event.target.value)} /></label>
            <label className="flex flex-col gap-1 text-sm">{t("Token 额度（留空 = 不单独限制）", "Token allowance (empty = no per-key cap)")}<input className="input" inputMode="numeric" value={editCreditLimit} onChange={event => setEditCreditLimit(event.target.value.replace(/[^\d]/g, ""))} /></label>
            <p className="text-xs text-[var(--color-muted)]">{t(`这把密钥已用 ${dialog.key.credits_used.toLocaleString()} Token。额度设得比已用值低，之后的图片/视频任务会被拒绝，但不影响查询。`, `${dialog.key.credits_used.toLocaleString()} Tokens used so far. An allowance below that blocks new image/video tasks but not read-only calls.`)}</p>
            <label className="flex flex-col gap-1 text-sm">{t("调用次数上限（留空 = 不限）", "Call limit (empty = unlimited)")}<input className="input" inputMode="numeric" value={editLimit} onChange={event => setEditLimit(event.target.value.replace(/[^\d]/g, ""))} /></label>
            <p className="text-xs text-[var(--color-muted)]">{t(`当前已调用 ${dialog.key.usage_count.toLocaleString()} 次。上限设得比已用次数低，密钥会立即无法调用。`, `${dialog.key.usage_count.toLocaleString()} calls used so far. A limit below that blocks the key immediately.`)}</p>
            <label className="flex flex-col gap-1 text-sm">{t("有效期至（留空 = 永久）", "Expires on (empty = never)")}<input className="input" type="date" min={today} value={editExpiry} onChange={event => setEditExpiry(event.target.value)} /></label>
          </div>
        : <p className="mt-3 text-sm text-[var(--color-muted)]">{dialogBody}</p>}
      {dialogError && <p role="alert" className="mt-4 text-sm text-[var(--color-danger)]">{dialogError}</p>}
      <div className="mt-6 flex flex-wrap justify-end gap-3">
        <button type="button" className="btn btn-outline" onClick={closeDialog} disabled={pending !== null}>{t("取消", "Cancel")}</button>
        <button type="button" className={`btn ${dangerous ? "btn-outline !border-[var(--color-danger-border)] !text-[var(--color-danger)]" : "btn-primary"}`} onClick={() => void confirmDialog()} disabled={busy} aria-busy={pending === "dialog"}>{pending === "dialog" ? t("处理中…", "Working…") : dialogConfirm}</button>
      </div>
    </Dialog></div>;
}
