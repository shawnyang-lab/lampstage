import { assertFormalStartup } from "../lib/video/execution-policy";

// 在配置加载、数据库或执行模块导入之前失败关闭；没有旧运行时分支。
async function main() {
  assertFormalStartup();
  const { loadEnvConfig } = await import("@next/env");
  loadEnvConfig(process.cwd());
  assertFormalStartup();
  const { runDirectWorker } = await import("./video-worker-direct");
  await runDirectWorker();
}
void main().catch(() => { console.error("Video worker could not start: formal execution configuration required."); process.exitCode = 1; });
