export function BrandLockup({ className = "" }: { className?: string }) {
  return <span className={`brand-lockup ${className}`.trim()}>
    <img className="brand-lockup-mark" src="/brand/lampstage-mark.svg" alt="" width={27} height={27} />
    <img className="brand-lockup-word" src="/brand/lampstage-wordmark.svg" alt="Lampstage" width={110} height={27} />
  </span>;
}
