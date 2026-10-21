import path from "node:path";
import { fileURLToPath } from "node:url";
import { lstat } from "node:fs/promises";

/** 回归专用子进程；只有明确故障模式才启动真实隔离资源。 */
export async function probe(mode: string): Promise<number> {
  if (!["failure", "abort"].includes(mode)) { console.log("Use failure or abort for the isolated UI cleanup probe."); return 2; }
  const { runOfflineUi, loopbackRefused } = await import("./run");
  const stop = new AbortController(); let resources: { origin: string; backendOrigin: string; storeRoot: string } | undefined;
  const abort = () => stop.abort(), message = (value: unknown) => { if (value === "abort_offline_ui") abort(); };
  process.once("SIGINT", abort); process.once("SIGTERM", abort); process.on("message", message);
  try {
  const report = await runOfflineUi({ signal: stop.signal, observe: value => { resources = value; }, checkpoint: async phase => {
    if (phase !== "provider_waiting") return;
    if (mode === "abort") stop.abort(); else throw new Error("offline_ui_controlled_failure");
  } });
  let storeMissing = false;
  if (resources) {
    try { await lstat(resources.storeRoot); } catch (error) { storeMissing = (error as NodeJS.ErrnoException).code === "ENOENT"; }
  }
  const verified = { uiPortRefused: !!resources && await loopbackRefused(resources.origin),
    backendPortRefused: !!resources && await loopbackRefused(resources.backendOrigin), storeMissing };
  console.log(JSON.stringify({ report, verified }));
  return report.success ? 0 : 1;
  } finally {
    process.removeListener("SIGINT", abort); process.removeListener("SIGTERM", abort); process.removeListener("message", message);
    if (process.connected) process.disconnect?.();
  }
}
if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) void probe(process.argv[2] ?? "").then(code => { process.exitCode = code; })
  .catch(() => { console.log("offline_ui_probe_failed"); process.exitCode = 1; if (process.connected) process.disconnect?.(); });
