import type { CleanupEvidence, SampleCode } from "./contracts";
import { ProtocolFailure } from "./validation";

const stopped = Symbol("stopped");

/** 主动停止生产性工作，另行等待所有已启动端口真正结束。 */
export class SampleLifetime {
  readonly controller = new AbortController();
  private readonly startedAt = performance.now();
  private readonly operations = new Set<Promise<unknown>>();
  private readonly stopPromise: Promise<typeof stopped>;
  private resolveStop!: (value: typeof stopped) => void;
  private readonly timer: ReturnType<typeof setTimeout>;
  private readonly onAbort = () => this.stop("aborted");
  private closed = false;
  reason: "aborted" | "deadline_exceeded" | null = null;

  constructor(private readonly timeoutMs: number, private readonly external?: AbortSignal) {
    this.stopPromise = new Promise(resolve => { this.resolveStop = resolve; });
    this.timer = setTimeout(() => this.stop("deadline_exceeded"), timeoutMs);
    external?.addEventListener("abort", this.onAbort, { once: true });
    if (external?.aborted) this.stop("aborted");
  }
  get isStopped() { return this.closed || this.reason !== null; }
  private stop(reason: "aborted" | "deadline_exceeded") {
    if (this.closed || this.reason) return;
    this.reason = reason;
    this.controller.abort(); this.resolveStop(stopped);
  }
  check() {
    // 同步解码/JSON 解析可能暂时占用事件循环，解析前后均核对实际时钟。
    if (!this.closed && !this.reason && performance.now() - this.startedAt >= this.timeoutMs) this.stop("deadline_exceeded");
    if (this.reason) throw new ProtocolFailure(this.reason);
    if (this.closed) throw new ProtocolFailure("aborted");
  }
  track<T>(operation: () => T | Promise<T>): Promise<T> {
    let promise: Promise<T>;
    try { promise = Promise.resolve(operation()); } catch (error) { promise = Promise.reject(error); }
    this.operations.add(promise);
    void promise.then(() => { this.operations.delete(promise); }, () => { this.operations.delete(promise); });
    return promise;
  }
  async wait<T>(operation: Promise<T>, failure: SampleCode): Promise<T> {
    this.check();
    try {
      const value = await Promise.race([operation, this.stopPromise]);
      this.check();
      if (value === stopped) throw new ProtocolFailure(this.reason ?? "aborted");
      return value as T;
    } catch (error) {
      this.check();
      throw error instanceof ProtocolFailure ? error : new ProtocolFailure(failure);
    }
  }
  async cleanup(graceMs: number, cancelReader?: () => Promise<unknown>): Promise<CleanupEvidence> {
    const cleanupStarted = performance.now();
    clearTimeout(this.timer); this.external?.removeEventListener("abort", this.onAbort);
    this.closed = true; this.controller.abort();
    if (cancelReader) this.track(cancelReader);
    // 晚回 transport 可以在完成前启动其正文取消；循环等待这类实际子操作。
    while (this.operations.size) await Promise.allSettled([...this.operations]);
    return performance.now() - cleanupStarted > graceMs ? "grace_exceeded" : "settled";
  }
}
