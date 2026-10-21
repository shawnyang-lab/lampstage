import { ImageJobError, type ImageLease, type ImageRepositoryPort } from "./image-contracts";
import { createImageWorkScope, type ImageWorkScope } from "./image-work-scope";

export interface ImageHeartbeatOptions { intervalMs: number; timeoutMs?: number }
/** 单次续租结束才安排下一次；停止后不再启动数据库操作。 */
export function startImageHeartbeat(repository: ImageRepositoryPort, lease: ImageLease, leaseMs: number,
  scope: ImageWorkScope, options?: ImageHeartbeatOptions) {
  if (!options) return { close: async () => {} };
  const timeout = options.timeoutMs ?? Math.max(1, Math.min(10_000, Math.floor(leaseMs / 3)));
  if (!Number.isSafeInteger(options.intervalMs) || options.intervalMs < 1 || !Number.isSafeInteger(timeout) || timeout < 1 || timeout > 600_000 ||
      options.intervalMs + timeout >= leaseMs) throw new ImageJobError("bad_image_heartbeat");
  let closing = false, timer: ReturnType<typeof setTimeout> | undefined, pending: Promise<void> | undefined, operation: Promise<void> | undefined;
  const schedule = () => { if (!closing && !scope.stopped) timer = setTimeout(tick, options.intervalMs); };
  const tick = () => {
    if (closing || scope.stopped) return;
    pending = (async () => {
      const attempt = createImageWorkScope(timeout, scope.signal);
      try { await attempt.wait(() => { operation = repository.heartbeat(lease, leaseMs, attempt.signal); return operation; }); }
      catch { scope.stop("image_heartbeat_lost"); }
      finally { attempt.dispose(); }
    })();
    void pending.then(schedule, () => scope.stop("image_heartbeat_lost"));
  };
  schedule();
  return { async close() {
    closing = true; if (timer) clearTimeout(timer); await pending;
    // 超时包装不代表数据库事务已经停止；等待真实有界续租完成后方可清理调用方资源。
    await operation?.catch(() => undefined);
  } };
}
