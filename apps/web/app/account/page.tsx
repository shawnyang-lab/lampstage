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
import styles from "./account.module.css";

type KeyStatus = "active" | "disabled" | "expired" | "exhausted";
type ApiKey = {
  id: string; name: string; prefix: string; created_at: string; last_used_at: string | null; revoked_at: string | null;
  usage_count: number; usage_limit: number | null; credit_limit: number | null; credits_used: number; expires_at: string | null; copyable: boolean; status: KeyStatus;
  copy_state?: "available" | "not_stored" | "unavailable";
};
type KeyDialog = { kind: "edit" | "reset" | "deactivate" | "delete"; key: ApiKey };
type Pending = "create" | "copy" | "dialog" | "activate" | null;
const sectionIds = ["api-keys", "billing", "video-jobs", "characters", "video-templates"] as const;
type AccountSection = typeof sectionIds[number];
function sectionFromUrl(url: URL): AccountSection {
  const hash = url.hash.slice(1);
  if ((sectionIds as readonly string[]).includes(hash)) return hash as AccountSection;
  const order = url.searchParams.get("recharge_order");
  return order && order.length <= 128 ? "billing" : "api-keys";
}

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
  const [sessionState, setSessionState] = useState<"loading" | "ready" | "unauth" | "error">("loading");
  const [state, setState] = useState<"loading" | "ready" | "error">("loading");
  const [loginOpen, setLoginOpen] = useState(false);
  const [workbuddySetup, setWorkbuddySetup] = useState(false);
  const [activeSection, setActiveSection] = useState<AccountSection>("api-keys");
  const sectionRef = useRef<AccountSection>("api-keys");
  const navigationLocked = useRef(false);
  const [createOpen, setCreateOpen] = useState(false);
  const [createAdvancedOpen, setCreateAdvancedOpen] = useState(false);
  const setupFocused = useRef(false);
  const createNameInput = useRef<HTMLInputElement>(null);
  const [name, setName] = useState("WorkBuddy");
  const [createLimit, setCreateLimit] = useState("");
  const [createCreditLimit, setCreateCreditLimit] = useState("");
  const [createExpiry, setCreateExpiry] = useState("");
  const [newKey, setNewKey] = useState<{ id: string; secret: string; reason: "created" | "reset" | "copied" } | null>(null);
  const [pending, setPending] = useState<Pending>(null);
  const pendingRef = useRef(false);
  const sessionEpoch = useRef(0);
  const sessionVerified = useRef(false);
  const sessionRequest = useRef<AbortController | null>(null);
  const keyRequest = useRef(0);
  const [jobsBusy, setJobsBusy] = useState(false);
  const [templatesBusy, setTemplatesBusy] = useState(false);
  const [charactersBusy, setCharactersBusy] = useState(false);
  const [billingBusy, setBillingBusy] = useState(false);
  const [characterRefresh, setCharacterRefresh] = useState(0);
  const [templateRefresh, setTemplateRefresh] = useState(0);
  const accountBusy = jobsBusy || templatesBusy || charactersBusy || billingBusy;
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
  const sectionSwitchBlocked = useCallback(() => navigationLocked.current || pendingRef.current || Boolean(
    // 子模块的忙态通知提交前，也不能隐藏已经显示的模态窗口。
    document.querySelector(`#account-panel-${sectionRef.current} [role="dialog"][aria-modal="true"]`)
  ), []);
  const activeCount = keys.filter(key => !key.revoked_at).length;
  const today = isoToDateInput(new Date().toISOString());

  const invalidateSession = useCallback(() => {
    sessionEpoch.current++; keyRequest.current++; sessionVerified.current = false;
    sessionRequest.current?.abort();
  }, []);
  const resetPrivateState = useCallback(() => {
    invalidateSession(); pendingRef.current = false; setPending(null);
    setupFocused.current = false;
    setKeys([]); setNewKey(null); setDialog(null); setDialogError(""); setNotice(null);
    setState("loading"); setSessionState("unauth"); setLoginOpen(false);
    setName("WorkBuddy"); setCreateLimit(""); setCreateCreditLimit(""); setCreateExpiry("");
    setCreateOpen(false); setCreateAdvancedOpen(false);
    setEditName(""); setEditLimit(""); setEditCreditLimit(""); setEditExpiry("");
    setJobsBusy(false); setTemplatesBusy(false); setCharactersBusy(false); setBillingBusy(false);
  }, [invalidateSession]);
  const clearSession = useCallback(() => {
    resetPrivateState();
    notifySessionExpired();
  }, [resetPrivateState]);
  const jobSessionExpired = useCallback(() => {
    clearSession();
    setNotice({ text: lang === "zh" ? "登录已过期，请重新登录。" : "Your session expired. Please sign in again.", error: true });
  }, [clearSession, lang]);

  const load = useCallback(async () => {
    if (!sessionVerified.current) return;
    const epoch = sessionEpoch.current;
    const request = ++keyRequest.current;
    const current = () => epoch === sessionEpoch.current && request === keyRequest.current;
    setState("loading");
    try {
      const response = await fetch("/api/account/api-keys", { cache: "no-store", credentials: "same-origin" });
      if (!current()) return;
      if (response.status === 401) { clearSession(); return; }
      if (!response.ok) throw new Error("load failed");
      const data = await response.json();
      if (!current()) return;
      if (!Array.isArray(data?.keys)) throw new Error("invalid_key_list");
      const loadedKeys: ApiKey[] = data.keys.map(normalizeKey);
      setKeys(loadedKeys);
      setNewKey(current => current && !loadedKeys.some(key => key.id === current.id) ? null : current);
      setState("ready");
    } catch {
      if (current()) { console.warn("account_keys_load_failed"); setState("error"); }
    }
  }, [clearSession]);

  const verifySession = useCallback(async () => {
    // 新登录或重试先清除旧账号状态，再以现有会话接口确认身份。
    resetPrivateState(); setSessionState("loading");
    const epoch = sessionEpoch.current;
    const controller = new AbortController();
    sessionRequest.current = controller;
    const timeout = window.setTimeout(() => controller.abort(), 10_000);
    try {
      const response = await fetch("/api/me", { cache: "no-store", credentials: "same-origin", signal: controller.signal });
      if (epoch !== sessionEpoch.current) return;
      if (response.status === 401) { clearSession(); return; }
      if (!response.ok) throw new Error("session_unavailable");
      const data: unknown = await response.json();
      if (epoch !== sessionEpoch.current) return;
      if (!data || typeof data !== "object" || !("id" in data) || typeof data.id !== "string" || !data.id) {
        throw new Error("invalid_session_response");
      }
      sessionVerified.current = true; setSessionState("ready");
      void load();
    } catch {
      if (epoch === sessionEpoch.current) { console.warn("account_session_load_failed"); setSessionState("error"); }
    } finally {
      window.clearTimeout(timeout);
      if (sessionRequest.current === controller) sessionRequest.current = null;
    }
  }, [clearSession, load, resetPrivateState]);
  useEffect(() => {
    const onSessionChange = (event: Event) => {
      if ((event as CustomEvent).detail === "expired") resetPrivateState();
      else void verifySession();
    };
    const onStorage = (event: StorageEvent) => {
      if (event.key === SESSION_LOGOUT_STORAGE_KEY && event.newValue) resetPrivateState();
    };
    window.addEventListener(SESSION_CHANGE_EVENT, onSessionChange);
    window.addEventListener("storage", onStorage);
    void verifySession();
    return () => {
      invalidateSession();
      window.removeEventListener(SESSION_CHANGE_EVENT, onSessionChange);
      window.removeEventListener("storage", onStorage);
    };
  }, [invalidateSession, resetPrivateState, verifySession]);

  useEffect(() => {
    // 只识别固定场景标记，不读取或执行任意returnTo/外部URL。
    setWorkbuddySetup(new URLSearchParams(window.location.search).get("setup") === "workbuddy");
  }, []);
  useEffect(() => {
    const followLocation = () => {
      const next = sectionFromUrl(new URL(window.location.href));
      if (sectionSwitchBlocked() && next !== sectionRef.current) {
        const url = new URL(window.location.href); url.hash = sectionRef.current;
        window.history.replaceState(null, "", url);
        return;
      }
      sectionRef.current = next;
      setActiveSection(next);
      if (next !== "api-keys") setNewKey(null);
    };
    followLocation();
    window.addEventListener("hashchange", followLocation);
    window.addEventListener("popstate", followLocation);
    return () => {
      window.removeEventListener("hashchange", followLocation);
      window.removeEventListener("popstate", followLocation);
    };
  }, [sectionSwitchBlocked]);
  useEffect(() => {
    if (sessionState !== "ready") return;
    const frame = requestAnimationFrame(() => {
      const panel = document.getElementById(`account-panel-${activeSection}`);
      if (window.location.hash === `#${activeSection}`) panel?.scrollIntoView({ block: "start" });
      panel?.focus({ preventScroll: true });
    });
    return () => cancelAnimationFrame(frame);
  }, [activeSection, sessionState]);
  useEffect(() => {
    if (!workbuddySetup || activeSection !== "api-keys" || sessionState !== "ready" || state !== "ready" || setupFocused.current) return;
    const frame = requestAnimationFrame(() => {
      const section = document.getElementById("api-keys");
      if (!section) return;
      setupFocused.current = true;
      section?.scrollIntoView({ block: "start" });
      section?.focus({ preventScroll: true });
    });
    return () => cancelAnimationFrame(frame);
  }, [workbuddySetup, activeSection, sessionState, state]);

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
      case "secret_unavailable_reset_required": return t("这把密钥无法再次复制。可以新建替代密钥，原有连接不变；只有你确认重置时，旧密钥才会失效。", "This key cannot be copied again. Create a replacement to keep existing connections working; the old key is invalidated only if you confirm a reset.");
      case "key_storage_unavailable": return t("服务器暂时无法保存可再次复制的密钥，未生成或重置密钥；原有密钥保持不变。请稍后重试或联系服务支持。", "Repeat-copy storage is temporarily unavailable. No key was created or reset; existing keys are unchanged. Retry later or contact support.");
      case "invalid_repeat_copy_requirement": return t("密钥请求参数无效，请刷新后重试。", "The key request is invalid. Refresh and retry.");
      default: return t("操作失败，请稍后重试。", "The action failed. Please try again.");
    }
  };
  const upsertKey = (credential: Partial<ApiKey> & { id: string }) => {
    const next = normalizeKey(credential);
    setKeys(current => current.some(key => key.id === next.id) ? current.map(key => key.id === next.id ? next : key) : [next, ...current]);
  };

  /** 统一的请求包装：处理会话过期、并发锁、会话切换后的过期响应。 */
  async function run(kind: Exclude<Pending, null>, action: (epoch: number) => Promise<void>, onNetworkError: () => void) {
    if (!sessionVerified.current || pendingRef.current || accountBusy) return;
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
        body: JSON.stringify({ name, usage_limit: usageLimit, credit_limit: creditLimit, expires_at: dateInputToIso(createExpiry), require_repeat_copy: true }),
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
      if (!response.ok || typeof data.key !== "string") {
        if (data?.error === "secret_unavailable_reset_required") setKeys(current => current.map(item => item.id === key.id ? { ...item, copyable: false, copy_state: "unavailable" } : item));
        setNotice({ text: errorText(data?.error), error: true }); return;
      }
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
  function prepareReplacementKey(key: ApiKey) {
    if (!sessionVerified.current || pendingRef.current || accountBusy || dialog) return;
    setName(`${key.name}${zh ? "（替代）" : " (replacement)"}`.slice(0, 80));
    setCreateLimit(key.usage_limit == null ? "" : String(key.usage_limit));
    setCreateCreditLimit(key.credit_limit == null ? "" : String(key.credit_limit));
    setCreateExpiry(isoToDateInput(key.expires_at));
    setCreateOpen(true); setCreateAdvancedOpen(true);
    setNewKey(null);
    setNotice({ text: t("已准备新密钥表单，请核对额度和有效期后点击生成。旧密钥状态不变，不会自动停用或重置。", "A replacement form is ready. Check the limits and expiry before creating it. The existing key's status is unchanged; it is not disabled or reset."), error: false });
    requestAnimationFrame(() => { createNameInput.current?.scrollIntoView({ block: "center" }); createNameInput.current?.focus(); });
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
    } else if (kind === "reset") request = { url: `${base}/reset`, init: { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ require_repeat_copy: true }) } };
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
  navigationLocked.current = busy || dialog !== null;
  function selectSection(next: AccountSection) {
    if (sectionSwitchBlocked() || next === sectionRef.current) return;
    const url = new URL(window.location.href); url.hash = next;
    window.history.pushState(null, "", url);
    sectionRef.current = next; setActiveSection(next);
    if (next !== "api-keys") setNewKey(null);
  }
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

  const accountSections: [AccountSection, string][] = [
    ["api-keys", t("API 密钥", "API keys")],
    ["billing", t("余额与充值", "Balance & recharge")],
    ["video-jobs", t("视频任务", "Video tasks")],
    ["characters", t("人物库", "Characters")],
    ["video-templates", t("私人模板", "Private templates")],
  ];

  return <div className="flex min-h-screen flex-col bg-[var(--color-bg)]"><SiteHeader active="account" /><main className="flex-1">
    <div className={styles.page}>
      <header className={styles.head}>
        <span className={`${styles.mono} ${styles.kicker}`}>{t("账户中心", "YOUR ACCOUNT")}</span>
        <h1>{t("账户中心", "Your account")}</h1>
        <p>{t("选择需要管理的内容。连接 WorkBuddy，请进入 API 密钥。", "Choose a section to manage. To connect WorkBuddy, open API keys.")}</p>
      </header>
      <div className={sessionState === "ready" ? styles.layout : styles.layoutSingle}>
        {sessionState === "ready" && <nav aria-label={t("账户区域", "Account sections")} className={styles.nav}>
          {accountSections.map(([id, label], index) => <a key={id} href={`#${id}`} aria-current={activeSection === id ? "page" : undefined}
            aria-disabled={navigationLocked.current || undefined} onClick={event => { event.preventDefault(); selectSection(id); }}><span>{String(index + 1).padStart(2, "0")}</span>{label}</a>)}
          <div className={styles.navFoot}><span>{t("账户中心", "ACCOUNT")}</span><a href="/help">{t("遇到问题？查看帮助", "Need help? Read the guide")}</a></div>
        </nav>}
        <div className={styles.body}>
          {sessionState === "ready" && <>
            <div id="account-panel-billing" tabIndex={-1} className={styles.panel} hidden={activeSection !== "billing"}>
              <AccountBilling onSessionExpired={jobSessionExpired} active={activeSection === "billing"} onBusyChange={setBillingBusy} />
            </div>
            <div id="account-panel-video-jobs" tabIndex={-1} className={styles.panel} hidden={activeSection !== "video-jobs"}>
              <VideoJobManager onSessionExpired={jobSessionExpired} disabled={pending !== null || dialog !== null || templatesBusy || charactersBusy || billingBusy} onBusyChange={setJobsBusy} onTemplateSaved={templateSaved} onCharacterSaved={characterSaved} />
            </div>
            <div id="account-panel-characters" tabIndex={-1} className={styles.panel} hidden={activeSection !== "characters"}>
              <CharacterLibraryManager onSessionExpired={jobSessionExpired} disabled={pending !== null || dialog !== null || jobsBusy || templatesBusy || billingBusy} onBusyChange={setCharactersBusy} refreshKey={characterRefresh} />
            </div>
            <div id="account-panel-video-templates" tabIndex={-1} className={styles.panel} hidden={activeSection !== "video-templates"}>
              <VideoTemplateManager onSessionExpired={jobSessionExpired} disabled={pending !== null || dialog !== null || jobsBusy || charactersBusy || billingBusy} onBusyChange={setTemplatesBusy} refreshKey={templateRefresh} />
            </div>
          </>}
          <div id="account-panel-api-keys" tabIndex={-1} className={styles.panel} hidden={sessionState === "ready" && activeSection !== "api-keys"}>
          <section id="api-keys" tabIndex={-1} className={styles.keys}>
            <div className={styles.sectionHead}><h2>{t("API 密钥", "API keys")}</h2><span className={styles.mono}>BEARER / MCP</span></div>
      {workbuddySetup && <div className="surface mt-4 p-5">
        <h3 className="font-semibold">{t("连接 WorkBuddy", "Connect WorkBuddy")}</h3>
        <p className="mt-2 text-sm text-[var(--color-muted)]">{t("在这里创建或复制你的 API Key，然后返回 WorkBuddy 的原生连接窗口，粘贴并保存。每条连接需要分别配置；不要把密钥发送到聊天。", "Create or copy your API key here, then return to WorkBuddy's native connection form to paste and save it. Configure each connection separately; never send a key in chat.")}</p>
        <a className="mt-2 inline-block text-sm underline" href="/connect/workbuddy">{t("查看连接步骤", "View connection steps")}</a>
      </div>}
      {notice && <p role={notice.error ? "alert" : "status"} className={`mt-4 text-sm ${notice.error ? "text-[var(--color-danger)]" : "text-[var(--color-body)]"}`}>{notice.text}</p>}
      {(sessionState === "loading" || (sessionState === "ready" && state === "loading")) && <div className={styles.createCard}>{t("正在加载…", "Loading…")}</div>}
      {sessionState === "unauth" && <div className="surface mt-8 p-7 text-center"><Key size={34} className="mx-auto text-[var(--color-accent)]" /><p className="mt-4 text-[var(--color-muted)]">{t("登录后查看视频任务，生成和管理 API 密钥。", "Sign in to view video tasks and manage API keys.")}</p><button className="btn btn-primary mt-5" type="button" onClick={() => setLoginOpen(true)}>{t("登录 / 注册", "Sign in / Register")}</button></div>}
      {sessionState === "error" && <div role="alert" className={styles.createCard}>{t("暂时无法确认登录状态，请重试。", "Could not verify your session. Please retry.")}<button type="button" className="btn btn-outline ml-3" onClick={() => void verifySession()}>{t("重试", "Retry")}</button></div>}
      {sessionState === "ready" && state === "error" && <div role="alert" className={styles.createCard}>{t("暂时无法加载密钥，其他账户功能仍可使用。", "Could not load your keys. Other account sections remain available.")}<button type="button" className="btn btn-outline ml-3" onClick={() => void load()}>{t("重试", "Retry")}</button></div>}
      {sessionState === "ready" && state === "ready" && <>
        <div className={styles.keyToolbar}>
          <p>{t("复制已有密钥即可连接应用，也可以为不同用途单独新建。", "Copy an existing key to connect an app, or create one for a separate purpose.")}</p>
          <button className="btn btn-primary" type="button" disabled={busy} aria-expanded={createOpen} aria-controls="create-api-key" onClick={() => setCreateOpen(value => !value)}><Plus size={18} />{createOpen ? t("收起新建", "Close form") : t("新建密钥", "New key")}</button>
        </div>
        {createOpen && <div id="create-api-key" className={styles.createCard}>
          <h2 className="text-lg font-semibold">{t("生成新密钥", "Create a key")}</h2>
          <div className={styles.createBasic}>
            <label className="flex flex-col gap-1 text-sm">{t("名称", "Name")}<input ref={createNameInput} className="input min-w-0" value={name} onChange={event => setName(event.target.value)} maxLength={80} /></label>
            <button className="btn btn-primary" type="button" onClick={() => void createKey()} disabled={busy}><Plus size={18} />{pending === "create" ? "…" : t("生成 API 密钥", "Create API key")}</button>
          </div>
          <details className={styles.advanced} open={createAdvancedOpen} onToggle={event => setCreateAdvancedOpen(event.currentTarget.open)}>
            <summary>{t("高级设置", "Advanced settings")}</summary>
            <div className="mt-4 grid gap-3 sm:grid-cols-2">
            <label className="flex flex-col gap-1 text-sm">{t("Token 额度（选填）", "Token allowance (optional)")}<input className="input min-w-0" inputMode="numeric" placeholder={t("留空 = 不单独限制", "Empty = no per-key cap")} value={createCreditLimit} onChange={event => setCreateCreditLimit(event.target.value.replace(/[^\d]/g, ""))} /></label>
            <label className="flex flex-col gap-1 text-sm">{t("调用次数上限（选填）", "Call limit (optional)")}<input className="input min-w-0" inputMode="numeric" placeholder={t("留空 = 不限", "Empty = unlimited")} value={createLimit} onChange={event => setCreateLimit(event.target.value.replace(/[^\d]/g, ""))} /></label>
            <label className="flex flex-col gap-1 text-sm">{t("有效期至（选填）", "Expires on (optional)")}<input className="input min-w-0" type="date" min={today} value={createExpiry} onChange={event => setCreateExpiry(event.target.value)} /></label>
          </div>
          <p className="mt-3 text-xs text-[var(--color-muted)]">{t("Token 额度限制这把密钥在已接入扣费的任务中可使用的账户 Token，仍受账户余额限制；实际退款会归还相应额度。调用次数统计通过 API Key 鉴权的请求，包含查询，后续业务失败也可能计入。未设置次数上限时为异步尽力记录，不能用于精确账务核算。两项均可留空。", "The Token allowance caps this key's spending on tasks covered by billing, subject to your account balance; actual refunds restore the corresponding allowance. Calls count requests that pass API key authentication, including reads and requests whose business operation later fails. With no call limit, counts are recorded asynchronously on a best-effort basis, not as an exact billing record. Both limits are optional.")}</p>
          </details>
        </div>}
          {newKey && <div className="mt-5 rounded-xl border border-[var(--color-success-border)] bg-[var(--color-success-bg)] p-4">
            <p className="text-sm font-semibold">{newKey.reason === "reset" ? t("新密钥（重置后）", "New secret (after reset)") : newKey.reason === "copied" ? t("密钥", "Key") : t("新密钥", "New key")} · {keys.find(key => key.id === newKey.id)?.name}</p>
            <code className="mt-2 block break-all text-xs text-[var(--color-success)]">{newKey.secret}</code>
            <div className="mt-3 flex flex-wrap gap-2"><button type="button" className="btn btn-outline !min-h-0 !py-2" onClick={() => void copyNewKey()} disabled={busy}><Copy size={16} />{t("复制密钥", "Copy key")}</button><button type="button" className="btn btn-outline !min-h-0 !py-2" onClick={() => setNewKey(null)}>{t("隐藏", "Hide")}</button></div>
          </div>}
        <div className={styles.keyList}>
          <h2 ref={keysHeading} tabIndex={-1} className={styles.keysTitle}>{t("我的密钥", "Your keys")} ({keys.length}) <span className="text-sm font-normal text-[var(--color-muted)]">· {t(`启用中 ${activeCount}/10`, `${activeCount}/10 enabled`)}</span></h2>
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
                </div>
              </div>
              <div className="mt-3 flex flex-wrap gap-2">
                <button type="button" className="btn btn-outline !min-h-0 !py-1.5 text-sm" disabled={busy || !key.copyable} title={key.copyable ? undefined : t("当前无法再次复制；可新建替代，或在确认影响后重置。", "Repeat-copy unavailable. Create a replacement, or reset after reviewing its impact.")} onClick={() => void copyStoredKey(key)}><Copy size={15} />{t("复制", "Copy")}</button>
                {!key.copyable && <button type="button" className="btn btn-outline !min-h-0 !py-1.5 text-sm" disabled={busy} onClick={() => prepareReplacementKey(key)}><Plus size={15} />{t("新建替代密钥", "Create a replacement")}</button>}
              </div>
              <details className={styles.keyDetails}>
                <summary>{t("管理与详情", "Manage and details")}</summary>
                <p className="mt-3 text-xs text-[var(--color-muted)]">{t("创建于", "Created")} {formatDate(key.created_at)}{key.last_used_at ? ` · ${t("最近使用", "Last used")} ${formatDate(key.last_used_at)}` : ""}</p>
                {!key.copyable && <p className="mt-2 text-xs text-[var(--color-muted)]">{key.copy_state === "not_stored"
                  ? t("这把旧密钥没有可再次读取的副本，无法还原。可以新建替代密钥，旧密钥状态保持不变。", "This older key has no recoverable copy. Creating a replacement does not change its status.")
                  : t("此密钥暂时无法再次读取。可稍后重试，或新建替代密钥；已有密钥不会自动失效。", "This key is temporarily unreadable. Retry later or create a replacement; existing keys are not automatically invalidated.")}</p>}
              <div className="mt-3 flex flex-wrap gap-2">
                <button type="button" className="btn btn-outline !min-h-0 !py-1.5 text-sm" disabled={busy} onClick={() => openDialog("edit", key)}><PencilSimple size={15} />{t("修改", "Edit")}</button>
                <button type="button" className="btn btn-outline !min-h-0 !py-1.5 text-sm" disabled={busy} onClick={() => openDialog("reset", key)}><ArrowsClockwise size={15} />{t("重置", "Reset")}</button>
                {key.revoked_at
                  ? <button type="button" className="btn btn-outline !min-h-0 !py-1.5 text-sm" disabled={busy} onClick={() => void activate(key)}><PlayCircle size={15} />{pending === "activate" ? "…" : t("启用", "Enable")}</button>
                  : <button type="button" className="btn btn-outline !min-h-0 !py-1.5 text-sm" disabled={busy} onClick={() => openDialog("deactivate", key)}><PauseCircle size={15} />{t("停用", "Disable")}</button>}
                <button type="button" className="btn btn-outline !min-h-0 !py-1.5 text-sm !text-[var(--color-danger)]" disabled={busy} onClick={() => openDialog("delete", key)}><Trash size={15} />{t("删除", "Delete")}</button>
              </div>
              </details>
            </div>;
          })}
        </div>
      </>}
          </section>
          </div>
        </div>
      </div>
    </div>
  </main><SiteFooter /><LoginModal open={loginOpen} onClose={() => setLoginOpen(false)} onSignedIn={() => { setLoginOpen(false); }} />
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

