import path from "node:path";
import { fileURLToPath } from "node:url";

export async function main(args: string[]): Promise<number> {
  if (!args.length || args.length === 1 && args[0] === "--help") {
    console.log("Isolated offline AgentStudio browser regression. Use --offline-ui for a bounded local PostgreSQL/PNG/browser run with complete cleanup."); return 0;
  }
  if (args.length !== 1 || args[0] !== "--offline-ui") { console.error("offline_ui_invalid_arguments"); return 2; }
  const stop = new AbortController(), abort = () => stop.abort(); process.once("SIGINT", abort); process.once("SIGTERM", abort);
  try {
    const { runOfflineUi } = await import("./agent-local-ui/run"); const report = await runOfflineUi({ signal: stop.signal });
    console.log(JSON.stringify(report)); return report.success ? 0 : 1;
  } catch { console.error("offline_ui_failed"); return 1; }
  finally { process.removeListener("SIGINT", abort); process.removeListener("SIGTERM", abort); }
}
if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) void main(process.argv.slice(2)).then(code => { process.exitCode = code; });
