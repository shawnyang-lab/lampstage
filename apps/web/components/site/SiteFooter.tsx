"use client";

import Link from "next/link";
import { BrandLockup } from "@/components/brand/BrandLockup";
import { useLang } from "@/components/i18n/LangProvider";
import { BRAND } from "@/lib/brand";

export function SiteFooter() {
  const { t, lang } = useLang();
  const zh = lang === "zh";
  return <footer className="site-footer">
    <div className="site-footer-inner">
      <div className="footer-grid">
        <div className="footer-brand">
          <Link href="/" className="footer-logo" aria-label={zh ? "创境首页" : "Lampstage home"}><BrandLockup /></Link>
          <p>{zh ? "让 WorkBuddy Expert 安全调用你的业务 API。" : "Let WorkBuddy Experts call your business API safely."}</p>
        </div>
        <nav className="footer-col" aria-label={zh ? "产品" : "Product"}>
          <span>{zh ? "产品" : "Product"}</span>
          <Link href="/developers">{zh ? "开发者" : "Developers"}</Link>
          <Link href="/account">{zh ? "账户" : "Account"}</Link>
          <Link href="/help">{t("nav_help")}</Link>
        </nav>
        <div className="footer-col">
          <span>{zh ? "联系" : "Contact"}</span>
          <a href={`mailto:${BRAND.email}`}>{BRAND.email}</a>
          <Link href="/developers#quickstart">{zh ? "开始接入" : "Start integrating"}</Link>
        </div>
      </div>
      <div className="footer-meta">
        <span>© {new Date().getFullYear()} LAMPSTAGE · {BRAND.cn}</span>
        <span>MCP · API V1 · {zh ? "异步任务" : "ASYNC JOBS"}</span>
      </div>
    </div>
  </footer>;
}
