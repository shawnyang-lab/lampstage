"use client";

import Link from "next/link";
import { useCallback, useEffect, useRef, useState } from "react";
import { ArrowRight, Check, Key } from "@phosphor-icons/react";
import { LoginModal } from "@/components/auth/LoginModal";
import { SESSION_CHANGE_EVENT, SESSION_LOGOUT_STORAGE_KEY } from "@/components/auth/session-events";
import { useLang } from "@/components/i18n/LangProvider";
import { SiteHeader } from "@/components/site/SiteHeader";
import { SiteFooter } from "@/components/site/SiteFooter";
import styles from "./workbuddy.module.css";

type SessionState = "checking" | "ready" | "unauth" | "error";
const ACCOUNT_DESTINATION = "/account?setup=workbuddy#api-keys";

const content = {
  zh: {
    eyebrow: "WORKBUDDY 连接指南",
    title: "连接你的 Lampstage 账户",
    intro: "先登录或注册 Lampstage，再到账号页创建或复制个人 API Key。回到 WorkBuddy 的原生连接窗口，手动填写并保存。",
    statusChecking: "正在确认当前登录状态…",
    statusReady: "已登录，可以前往账号页管理密钥。",
    statusUnauth: "请先登录或注册，随后前往账号页获取密钥。",
    statusError: "暂时无法确认登录状态。请重试。",
    retry: "重试",
    login: "登录 / 注册",
    keys: "前往账号页获取密钥",
    stepsTitle: "按这三步完成连接",
    steps: [
      ["登录或注册", "使用你自己的 Lampstage 账号。新用户在登录窗口输入邮箱后，可按提示完成注册。"],
      ["创建或复制 Key", "在账号页的 API 密钥区创建个人密钥；已有可复制的密钥可直接复制。密钥只应在安全的凭据表单中填写。"],
      ["返回 WorkBuddy", "回到刚才的原生连接窗口，粘贴 Key 并保存。每条 Lampstage 连接都需分别配置和验证。"],
    ],
    noteTitle: "填写位置",
    note: "请只在 WorkBuddy 原生凭据表单中填写 API Key。网页不会自动把密钥传回 WorkBuddy；不要把密钥发到聊天或放进网址。",
    cancel: "暂不连接，返回首页",
  },
  en: {
    eyebrow: "WORKBUDDY CONNECTION GUIDE",
    title: "Connect your Lampstage account",
    intro: "Sign in or register, then create or copy your personal API key on the account page. Return to WorkBuddy's native connection form and enter it there.",
    statusChecking: "Checking your current sign-in status…",
    statusReady: "You're signed in. Continue to your account to manage keys.",
    statusUnauth: "Sign in or register first, then get a key from your account.",
    statusError: "We couldn't confirm your sign-in status. Please retry.",
    retry: "Retry",
    login: "Sign in / Register",
    keys: "Get a key from your account",
    stepsTitle: "Connect in three steps",
    steps: [
      ["Sign in or register", "Use your own Lampstage account. New users can enter an email in the sign-in form and follow the registration steps."],
      ["Create or copy a key", "Create a personal key in the API keys section, or copy an existing key when copying is available."],
      ["Return to WorkBuddy", "Paste the key into the native connection form you just left, then save it. Configure and verify each Lampstage connection separately."],
    ],
    noteTitle: "Where to enter your key",
    note: "Enter your API key only in WorkBuddy's native credential form. This page does not send it back to WorkBuddy. Never put it in chat or a URL.",
    cancel: "Not now, return home",
  },
};

export default function WorkbuddyConnectPage() {
  const { lang } = useLang();
  const c = content[lang];
  const [session, setSession] = useState<SessionState>("checking");
  const [loginOpen, setLoginOpen] = useState(false);
  const requestRef = useRef<AbortController | null>(null);
  const requestId = useRef(0);

  const invalidateSession = useCallback(() => {
    requestId.current++;
    requestRef.current?.abort();
  }, []);

  const checkSession = useCallback(async () => {
    requestRef.current?.abort();
    const controller = new AbortController();
    requestRef.current = controller;
    const id = ++requestId.current;
    const timeout = window.setTimeout(() => controller.abort(), 10_000);
    setSession("checking");
    try {
      const response = await fetch("/api/me", { cache: "no-store", credentials: "same-origin", signal: controller.signal });
      if (id !== requestId.current) return;
      if (response.status === 401) { setSession("unauth"); return; }
      if (!response.ok) { setSession("error"); return; }
      const data: unknown = await response.json();
      if (id !== requestId.current) return;
      setSession(data && typeof data === "object" && "id" in data && typeof data.id === "string" && data.id ? "ready" : "error");
    } catch {
      if (id === requestId.current) setSession("error");
    } finally {
      window.clearTimeout(timeout);
      if (requestRef.current === controller) requestRef.current = null;
    }
  }, []);

  useEffect(() => {
    const onSessionChange = (event: Event) => {
      if ((event as CustomEvent).detail === "expired") {
        invalidateSession();
        setSession("unauth");
      } else void checkSession();
    };
    const onStorage = (event: StorageEvent) => {
      if (event.key === SESSION_LOGOUT_STORAGE_KEY && event.newValue) {
        invalidateSession();
        setSession("unauth");
      }
    };
    window.addEventListener(SESSION_CHANGE_EVENT, onSessionChange);
    window.addEventListener("storage", onStorage);
    void checkSession();
    return () => {
      invalidateSession();
      window.removeEventListener(SESSION_CHANGE_EVENT, onSessionChange);
      window.removeEventListener("storage", onStorage);
    };
  }, [checkSession, invalidateSession]);

  const statusText = session === "checking" ? c.statusChecking : session === "ready" ? c.statusReady : session === "unauth" ? c.statusUnauth : c.statusError;

  return <>
    <SiteHeader />
    <main className={styles.page}>
      <header className={styles.intro}>
        <span className={styles.eyebrow}>{c.eyebrow}</span>
        <h1>{c.title}</h1>
        <p>{c.intro}</p>
      </header>

      <section className={styles.sessionCard} aria-live="polite">
        <div className={styles.sessionIcon}><Key size={23} aria-hidden="true" /></div>
        <div className={styles.sessionContent}>
          <p role={session === "error" ? "alert" : undefined}>{statusText}</p>
          <div className={styles.actions}>
            {session === "ready" && <Link href={ACCOUNT_DESTINATION} className={styles.primary}>{c.keys}<ArrowRight size={17} aria-hidden="true" /></Link>}
            {session === "unauth" && <button type="button" className={styles.primary} onClick={() => setLoginOpen(true)}>{c.login}<ArrowRight size={17} aria-hidden="true" /></button>}
            {session === "error" && <button type="button" className={styles.secondary} onClick={() => void checkSession()}>{c.retry}</button>}
          </div>
        </div>
      </section>

      <section className={styles.guide} aria-labelledby="connect-steps-title">
        <h2 id="connect-steps-title">{c.stepsTitle}</h2>
        <ol className={styles.steps}>{c.steps.map(([title, body], index) =>
          <li key={title}><span className={styles.number}>0{index + 1}</span><h3>{title}</h3><p>{body}</p></li>
        )}</ol>
      </section>

      <aside className={styles.note}>
        <Check size={20} aria-hidden="true" />
        <div><h2>{c.noteTitle}</h2><p>{c.note}</p></div>
      </aside>
      <Link href="/" className={styles.cancel}>{c.cancel}</Link>
    </main>
    <SiteFooter />
    <LoginModal open={loginOpen} onClose={() => setLoginOpen(false)} onSignedIn={() => { setLoginOpen(false); void checkSession(); }} />
  </>;
}
