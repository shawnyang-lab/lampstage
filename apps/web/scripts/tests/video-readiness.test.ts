import assert from "node:assert/strict";
import test from "node:test";
import { readVideoReadiness } from "../../lib/video-calls/readiness";

test("账户就绪快照按模式调用检查，不把参考视频与原创图片对调", async () => {
  const modes: boolean[] = [];
  const result = await readVideoReadiness(async original => {
    modes.push(original === true);
    return { available: true, reasons: [] };
  }, () => new Date("2026-11-15T00:00:00.000Z"));

  assert.deepEqual(modes, [false, true]);
  assert.equal(result.reference_video.available, true);
  assert.equal(result.original_images.available, true);
  assert.equal(result.checked_at, "2026-11-15T00:00:00.000Z");
});
