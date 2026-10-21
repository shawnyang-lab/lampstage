import { ImageJobError } from "./image-contracts";

/** 有界执行控制；停止后不可恢复，迟到结果只被消费，不启动下一步。 */
export interface ImageWorkScope {
  readonly signal: AbortSignal;
  readonly stopped: boolean;
  readonly reason: string | undefined;
  check(): void;
  stop(reason: string): void;
  wait<T>(operation: () => Promise<T>): Promise<T>;
  dispose(): void;
}
export function createImageWorkScope(timeoutMs?: number, external?: AbortSignal): ImageWorkScope {
  if (timeoutMs !== undefined && (!Number.isSafeInteger(timeoutMs) || timeoutMs <= 0 || timeoutMs > 600_000))
    throw new ImageJobError("bad_image_execution_timeout");
  const controller = new AbortController(), deadline = timeoutMs === undefined ? Infinity : Date.now() + timeoutMs;
  let reason: string | undefined, disposed = false;
  const stop = (code: string) => { if (!controller.signal.aborted) { reason = code; controller.abort(new ImageJobError(code)); } };
  const onAbort = () => stop("image_execution_aborted");
  const timer = timeoutMs === undefined ? undefined : setTimeout(() => stop("image_execution_timeout"), timeoutMs);
  external?.addEventListener("abort", onAbort, { once: true });
  if (external?.aborted) onAbort();
  const check = () => {
    if (disposed) throw new ImageJobError("image_execution_closed");
    if (Date.now() >= deadline) stop("image_execution_timeout");
    if (controller.signal.aborted) throw new ImageJobError(reason!);
  };
  return { signal: controller.signal, get stopped() { return controller.signal.aborted; }, get reason() { return reason; }, check, stop,
    async wait<T>(operation: () => Promise<T>): Promise<T> {
      check();
      return new Promise<T>((resolve, reject) => {
        const aborted = () => reject(new ImageJobError(reason ?? "image_execution_aborted"));
        controller.signal.addEventListener("abort", aborted, { once: true });
        const done = () => controller.signal.removeEventListener("abort", aborted);
        Promise.resolve().then(() => { check(); return operation(); }).then(value => {
          done(); try { check(); resolve(value); } catch (error) { reject(error); }
        }, error => { done(); reject(error); });
      });
    },
    dispose() { disposed = true; if (timer) clearTimeout(timer); external?.removeEventListener("abort", onAbort); },
  };
}
