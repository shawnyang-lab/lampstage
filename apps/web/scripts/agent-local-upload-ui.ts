import path from "node:path";
import { fileURLToPath } from "node:url";

export async function main(args: string[]): Promise<number> {
  if (!args.length || (args.length === 1 && args[0] === "--help")) {
    console.log("Offline upload UI verification. Explicit --offline-upload-ui runs disposable PostgreSQL, local uploads and browser checks; model/provider are fake.");
    return 0;
  }
  if (args.length !== 1 || args[0] !== "--offline-upload-ui") { console.error("upload_ui_invalid_arguments"); return 2; }
  const stopped = new AbortController(), stop = () => stopped.abort();
  process.once("SIGINT", stop); process.once("SIGTERM", stop);
  try {
    const { runOfflineUploadUi } = await import("./agent-local-upload-ui/run");
    const report = await runOfflineUploadUi({ signal: stopped.signal });
    console.log(JSON.stringify(report)); return report.success ? 0 : 1;
  } catch { console.error("upload_ui_failed"); return 1; }
  finally { process.removeListener("SIGINT", stop); process.removeListener("SIGTERM", stop); }
}
if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  void main(process.argv.slice(2)).then(code => { process.exitCode = code; });
}
