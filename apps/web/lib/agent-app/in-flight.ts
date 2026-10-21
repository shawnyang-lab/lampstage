/** 只记录已显式启动的真实 Promise；不以超时 race 代替底层完成。 */
export function createInFlightTracker() {
  const pending = new Set<Promise<unknown>>();
  const track = <T>(operation: () => Promise<T>): Promise<T> => {
    const actual = Promise.resolve().then(operation);
    pending.add(actual);
    void actual.then(() => pending.delete(actual), () => pending.delete(actual));
    return actual;
  };
  return {
    track,
    /** 宿主须先停止接收新请求、停止自己的唤醒；依赖必须有界结束。 */
    async waitForIdle() {
      while (pending.size) await Promise.allSettled([...pending]);
    },
  };
}
