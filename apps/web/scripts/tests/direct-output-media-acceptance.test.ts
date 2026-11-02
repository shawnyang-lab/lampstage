import test from "node:test";
import assert from "node:assert/strict";
import { execFile } from "node:child_process";
import { promisify } from "node:util";
import { mkdtemp, readFile, writeFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { inspectVideoOutput, normalizeDirectOutput } from "../../lib/video/media";
import { matchesDirectOutput } from "../../lib/video/direct/output-contract";

const execute = promisify(execFile);
test("真实FFmpeg完整解码与补边接受非9:16小竖屏，保留时长音轨；拒绝损坏媒体", { timeout: 180000 }, async t => {
  const dir = await mkdtemp(path.join(tmpdir(), "lamp-output-acceptance-"));
  t.after(() => rm(dir, { recursive: true, force: true }));
  const source = path.join(dir, "source.mp4"), normalized = path.join(dir, "normalized.mp4");
  await execute(process.env.VIDEO_FFMPEG_PATH || "ffmpeg", ["-nostdin", "-v", "error", "-f", "lavfi", "-i", "color=s=480x640:r=24:d=6.583333",
    "-f", "lavfi", "-i", "sine=frequency=440:duration=6.583333", "-c:v", "libx264", "-preset", "ultrafast", "-c:a", "aac", "-shortest", source], { windowsHide: true });
  const info = await inspectVideoOutput(source);
  assert.equal(info.width, 480); assert.equal(info.height, 640); assert.equal(info.hasAudio, true);
  assert.ok(Math.abs(info.duration - 6.583333) < 0.1);
  const id = { userId: "offline", jobId: "offline", segmentIndex: 0, attempt: 0, inputDigest: "a".repeat(64),
    width: 720, height: 1280, requestedDuration: 6, outputPolicy: "portrait-fit-pad-v2" as const };
  assert.equal(matchesDirectOutput(id, info), true);
  const final = await normalizeDirectOutput(source, normalized);
  assert.equal(final.width, 720); assert.equal(final.height, 1280); assert.equal(final.hasAudio, true);
  assert.equal(matchesDirectOutput(id, final), true);
  const broken = path.join(dir, "broken.mp4"), truncated = path.join(dir, "truncated.mp4");
  await writeFile(broken, "invalid media");
  const bytes = await readFile(source); await writeFile(truncated, bytes.subarray(0, Math.floor(bytes.length / 2)));
  await assert.rejects(inspectVideoOutput(broken)); await assert.rejects(inspectVideoOutput(truncated));
});
