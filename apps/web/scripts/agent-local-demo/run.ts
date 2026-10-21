import { lstat, realpath, writeFile } from "node:fs/promises";
import { randomUUID } from "node:crypto";
import path from "node:path";
import { OfflineHostError, reportParent, withOfflineHost, type CleanupEvidence, type OfflineHost, type OfflineHostOptions } from "./offline-host";
import { executeOfflineWorkflow, type WorkflowReport } from "./workflow";

export interface OfflineDemoReport extends Partial<WorkflowReport> {
  offline: true; success: boolean; durationMs: number; cleanup: CleanupEvidence; reportSaved: boolean; error?: "offline_demo_failed";
}
/** hook 仅供本地测试构造有界故障；CLI 没有对应参数或环境开关。 */
export async function runOfflineDemo(options: OfflineHostOptions & { checkpoint?: (stage: string, host: OfflineHost) => Promise<void> } = {}): Promise<OfflineDemoReport> {
  const start = Date.now();
  let report: OfflineDemoReport;
  try {
    const result = await withOfflineHost(host => executeOfflineWorkflow(host, options.checkpoint), options);
    report = { offline: true, success: true, reportSaved: true, ...result.value, durationMs: Date.now() - start, cleanup: result.cleanup };
  } catch (error) {
    report = { offline: true, success: false, reportSaved: true, error: "offline_demo_failed", durationMs: Date.now() - start,
      cleanup: error instanceof OfflineHostError ? error.cleanup : { httpClosed: false, clientsClosed: false, workDrained: false,
        databaseDisconnected: false, postgresCleaned: false, storeRemoved: false } };
  }
  // 报告仅含阶段状态与验证结论；不写连接信息、身份、对象地址、私有需求或供应商原文。
  try {
    if ((await lstat(reportParent)).isSymbolicLink() || await realpath(reportParent) !== reportParent) throw new Error("unsafe_report_parent");
    await writeFile(path.join(reportParent, `demo-report-${randomUUID()}.json`), `${JSON.stringify(report, null, 2)}\n`, { encoding: "utf8", flag: "wx" });
  } catch { report = { ...report, success: false, reportSaved: false, error: "offline_demo_failed" }; }
  return report;
}
