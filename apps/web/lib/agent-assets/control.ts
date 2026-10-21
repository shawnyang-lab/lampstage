import type { ActorContext } from "../agent/contracts";
import type { UploadControl } from "./contracts";
import { AgentAssetUploadError } from "./errors";

export function assertUploadActor(actor: ActorContext): void {
  if (!actor || actor.source !== "session" || typeof actor.userId !== "string" ||
      !/^[A-Za-z0-9_-]{1,128}$/.test(actor.userId) || !Array.isArray(actor.permissions) ||
      actor.permissions.some(permission => typeof permission !== "string")) throw new AgentAssetUploadError("unauthorized");
  if (!actor.permissions.includes("agent.assets.upload")) throw new AgentAssetUploadError("forbidden");
}

export function assertUploadActive(control: UploadControl): void {
  if (!control || !Number.isFinite(control.deadline) || !control.signal) throw new AgentAssetUploadError("upload_unavailable");
  if (control.signal.aborted) {
    const timeout = control.signal.reason instanceof AgentAssetUploadError && control.signal.reason.code === "upload_timeout";
    throw new AgentAssetUploadError(timeout ? "upload_timeout" : "request_aborted");
  }
  if (Date.now() >= control.deadline) throw new AgentAssetUploadError("upload_timeout");
}

/** 只发停止信号，不以race丢弃工作。run必须真实settle后才能清除作用域。 */
export async function withUploadDeadline<T>(run: (control: UploadControl) => Promise<T>, options: {
  signal?: AbortSignal; timeoutMs?: number;
} = {}): Promise<T> {
  const timeoutMs = options.timeoutMs ?? 30_000;
  if (!Number.isSafeInteger(timeoutMs) || timeoutMs < 1 || timeoutMs > 60_000) throw new AgentAssetUploadError("upload_unavailable");
  const controller = new AbortController();
  const stop = () => controller.abort(new AgentAssetUploadError("request_aborted"));
  options.signal?.addEventListener("abort", stop, { once: true });
  if (options.signal?.aborted) stop();
  const control = { signal: controller.signal, deadline: Date.now() + timeoutMs };
  const timer = setTimeout(() => controller.abort(new AgentAssetUploadError("upload_timeout")), timeoutMs);
  try {
    assertUploadActive(control);
    const result = await run(control);
    assertUploadActive(control);
    return result;
  } catch (error) {
    if (error instanceof AgentAssetUploadError && error.code === "upload_unavailable") throw error;
    assertUploadActive(control);
    throw error;
  } finally { clearTimeout(timer); options.signal?.removeEventListener("abort", stop); }
}
