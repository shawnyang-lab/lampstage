import path from "node:path";
import { fileURLToPath } from "node:url";

export async function main(args: string[]): Promise<number> {
  if (args.length === 0 || (args.length === 1 && args[0] === "--help")) {
    console.log("Offline image Agent demonstration. Run with --offline-demo to use a disposable local PostgreSQL database and PNG store. No production services are configured.");
    return 0;
  }
  if (args.length !== 1 || args[0] !== "--offline-demo") { console.error("offline_demo_invalid_arguments"); return 2; }
  const stopped = new AbortController(), stop = () => stopped.abort();
  process.once("SIGINT", stop); process.once("SIGTERM", stop);
  try {
    const { runOfflineDemo } = await import("./agent-local-demo/run");
    const report = await runOfflineDemo({ signal: stopped.signal });
    console.log(JSON.stringify(report));
    return report.success ? 0 : 1;
  } catch { console.error("offline_demo_failed"); return 1; }
  finally { process.removeListener("SIGINT", stop); process.removeListener("SIGTERM", stop); }
}
if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  void main(process.argv.slice(2)).then(code => { process.exitCode = code; });
}
