/** 所有故障门都可由内层 finally 主动释放，并有独立上限。 */
export function createUiGate(signal: AbortSignal, timeoutMs = 8000) {
  let opened = false, reached = false, resolve!: () => void, entered!: () => void, notEntered!: (error: Error) => void;
  const ready = new Promise<void>((yes, no) => { entered = yes; notEntered = no; });
  void ready.catch(() => undefined);
  const wait = new Promise<void>(yes => { resolve = yes; });
  const release = () => {
    if (opened) return;
    opened = true; clearTimeout(timer); signal.removeEventListener("abort", abort); resolve();
    if (!reached) notEntered(new Error("offline_ui_gate_not_reached"));
  };
  const abort = () => release();
  const timer = setTimeout(release, timeoutMs);
  signal.addEventListener("abort", abort, { once: true });
  if (signal.aborted) release();
  return { ready, wait, release, entered() { if (!opened) { reached = true; entered(); } } };
}
