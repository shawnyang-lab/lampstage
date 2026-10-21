import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { test } from "node:test";
import sharp from "sharp";
import { inspectAgentUploadImage } from "../../lib/agent-assets/image";
import { AgentAssetUploadError } from "../../lib/agent-assets/errors";
import { MAX_UPLOAD_BYTES } from "../../lib/agent-assets/contracts";

const control = () => ({ signal: new AbortController().signal, deadline: Date.now() + 10_000 });
const pixel = Buffer.from([255, 0, 0, 255]);
const source = () => sharp(pixel, { raw: { width: 1, height: 1, channels: 4 } });
const formatCases = [
  { mime: "image/png", ext: "png", make: () => source().png().toBuffer() },
  { mime: "image/jpeg", ext: "jpg", make: () => source().jpeg().toBuffer() },
  { mime: "image/webp", ext: "webp", make: () => source().webp().toBuffer() },
] as const;

async function rejectsCode(bytes: Buffer, mime: string, code: string, c = control()) {
  await assert.rejects(inspectAgentUploadImage(bytes, mime, c), error =>
    error instanceof AgentAssetUploadError && error.code === code);
}

for (const entry of formatCases) test(`valid ${entry.ext} retains original bytes identity`, async () => {
  const bytes = await entry.make();
  const result = await inspectAgentUploadImage(bytes, entry.mime, control());
  assert.deepEqual(result, {
    sha256: createHash("sha256").update(bytes).digest("hex"), mime: entry.mime,
    ext: entry.ext, sizeBytes: bytes.length, width: 1, height: 1,
  });
});

test("image/jpg alias is normalized to image/jpeg", async () => {
  const bytes = await source().jpeg().toBuffer();
  assert.equal((await inspectAgentUploadImage(bytes, "image/jpg", control())).mime, "image/jpeg");
});

test("rejects mismatch and unsupported declarations", async () => {
  const png = await source().png().toBuffer();
  await rejectsCode(png, "image/jpeg", "unsupported_media_type");
  await rejectsCode(png, "image/gif", "unsupported_media_type");
});

test("rejects empty and oversized originals", async () => {
  await rejectsCode(Buffer.alloc(0), "image/png", "invalid_image");
  await rejectsCode(Buffer.alloc(MAX_UPLOAD_BYTES + 1), "image/png", "file_too_large");
});

test("rejects disguised SVG, GIF, AVIF and arbitrary bytes", async () => {
  const inputs = [Buffer.from('<svg xmlns="http://www.w3.org/2000/svg"></svg>'),
    await source().gif().toBuffer(), await source().avif().toBuffer(), Buffer.from("not a png")];
  for (const bytes of inputs) await rejectsCode(bytes, "image/png", "unsupported_media_type");
});

test("rejects truncated PNG, JPEG and WebP", async () => {
  for (const entry of formatCases) {
    const bytes = await entry.make();
    await rejectsCode(bytes.subarray(0, Math.floor(bytes.length * 0.65)), entry.mime, "invalid_image");
  }
});

// Minimal two-frame GIF for Sharp's animated WebP encoder.
const twoFrameGif = Buffer.from("R0lGODlhAQABAIAAAAAAAP///yH5BAAAAAAALAAAAAABAAEAAAIBRAA7", "base64");
async function animatedGif(): Promise<Buffer> {
  const frame = twoFrameGif.subarray(0, twoFrameGif.length - 1);
  const image = Buffer.from(frame.subarray(19)); // graphic control extension + image descriptor + data
  image[image.length - 2] = 0x4c; // LZW pixel index 1; first frame uses index 0
  return Buffer.concat([frame, image, Buffer.from([0x3b])]);
}

test("rejects actual APNG and animated WebP", async () => {
  const gif = await animatedGif();
  assert.equal((await sharp(gif, { animated: true }).metadata()).pages, 2);
  const png = await source().png().toBuffer();
  const chunks: Array<{ type: string; data: Buffer }> = [];
  for (let pos = 8; pos < png.length;) {
    const length = png.readUInt32BE(pos);
    chunks.push({ type: png.toString("ascii", pos + 4, pos + 8), data: png.subarray(pos + 8, pos + 8 + length) });
    pos += length + 12;
  }
  const chunk = (type: string, data: Buffer) => {
    const header = Buffer.alloc(8); header.writeUInt32BE(data.length, 0); header.write(type, 4, "ascii");
    let crc = 0xffffffff;
    for (const byte of Buffer.concat([header.subarray(4), data])) {
      crc ^= byte;
      for (let i = 0; i < 8; i++) crc = (crc >>> 1) ^ ((crc & 1) ? 0xedb88320 : 0);
    }
    const tail = Buffer.alloc(4); tail.writeUInt32BE((crc ^ 0xffffffff) >>> 0);
    return Buffer.concat([header, data, tail]);
  };
  const idat = chunks.find(c => c.type === "IDAT")!.data;
  const frameControl = (seq: number) => {
    const data = Buffer.alloc(26); data.writeUInt32BE(seq, 0); data.writeUInt32BE(1, 4);
    data.writeUInt32BE(1, 8); data.writeUInt16BE(1, 20); data.writeUInt16BE(10, 22);
    return chunk("fcTL", data);
  };
  const animationControl = Buffer.alloc(8); animationControl.writeUInt32BE(2, 0);
  const sequence = Buffer.alloc(4); sequence.writeUInt32BE(2, 0);
  const apng = Buffer.concat([
    png.subarray(0, 8), chunk("IHDR", chunks[0].data), chunk("acTL", animationControl),
    frameControl(0), chunk("IDAT", idat), frameControl(1),
    chunk("fdAT", Buffer.concat([sequence, idat])), chunk("IEND", Buffer.alloc(0)),
  ]);
  // libvips exposes APNG's first frame as PNG, so validate both real compressed
  // frame payloads through the static decoder and inspect the APNG frame count.
  assert.equal(apng.readUInt32BE(8 + 12 + chunks[0].data.length + 8), 2);
  await sharp(apng).stats();
  await rejectsCode(apng, "image/png", "invalid_image");
  const webp = await sharp(gif, { animated: true }).webp().toBuffer();
  assert.equal((await sharp(webp, { animated: true }).metadata()).pages, 2);
  await rejectsCode(webp, "image/webp", "invalid_image");
});

test("rejects pixel count beyond 40 million using an IHDR-only edited PNG", async () => {
  const original = await source().png().toBuffer();
  const bytes = Buffer.from(original);
  bytes.writeUInt32BE(10_000, 16);
  bytes.writeUInt32BE(4_001, 20);
  let crc = 0xffffffff;
  for (const byte of bytes.subarray(12, 29)) {
    crc ^= byte;
    for (let i = 0; i < 8; i++) crc = (crc >>> 1) ^ ((crc & 1) ? 0xedb88320 : 0);
  }
  bytes.writeUInt32BE((crc ^ 0xffffffff) >>> 0, 29);
  await rejectsCode(bytes, "image/png", "invalid_image");
});

test("rejects a two-image MPO JPEG with MPF index", async () => {
  const first = await source().jpeg().toBuffer();
  const second = await sharp(Buffer.from([0, 0, 255, 255]), { raw: { width: 1, height: 1, channels: 4 } }).jpeg().toBuffer();
  const tiff = Buffer.alloc(82);
  tiff.write("MM", 0, "ascii"); tiff.writeUInt16BE(42, 2); tiff.writeUInt32BE(8, 4);
  tiff.writeUInt16BE(3, 8);
  // MPFVersion, NumberOfImages, MPEntry; the two 16-byte entries start at TIFF offset 50.
  tiff.writeUInt16BE(0xb000, 10); tiff.writeUInt16BE(7, 12); tiff.writeUInt32BE(4, 14); tiff.write("0100", 18, "ascii");
  tiff.writeUInt16BE(0xb001, 22); tiff.writeUInt16BE(4, 24); tiff.writeUInt32BE(1, 26); tiff.writeUInt32BE(2, 30);
  tiff.writeUInt16BE(0xb002, 34); tiff.writeUInt16BE(7, 36); tiff.writeUInt32BE(32, 38); tiff.writeUInt32BE(50, 42);
  const app2 = Buffer.concat([Buffer.from([0xff, 0xe2, 0, 88]), Buffer.from("MPF\0"), tiff]);
  const firstSize = first.length + app2.length;
  tiff.writeUInt32BE(0x200000, 50); tiff.writeUInt32BE(firstSize, 54);
  tiff.writeUInt32BE(second.length, 66); tiff.writeUInt32BE(firstSize - 10, 70);
  const mpo = Buffer.concat([first.subarray(0, 2), app2, first.subarray(2), second]);
  assert.equal(mpo.readUInt32BE(2 + 4 + 4 + 30), 2);
  assert.equal((await sharp(mpo.subarray(0, firstSize)).metadata()).format, "jpeg");
  assert.equal((await sharp(mpo.subarray(firstSize)).metadata()).format, "jpeg");
  await rejectsCode(mpo, "image/jpeg", "invalid_image");
});

test("rejects two complete JPEGs concatenated without an MPF index", async () => {
  const first = await source().jpeg().toBuffer();
  const second = await source().jpeg().toBuffer();
  await rejectsCode(Buffer.concat([first, second]), "image/jpeg", "invalid_image");
});

test("accepts a progressive JPEG with multiple scans", async () => {
  const bytes = await source().jpeg({ progressive: true }).toBuffer();
  assert.equal((await inspectAgentUploadImage(bytes, "image/jpeg", control())).sha256,
    createHash("sha256").update(bytes).digest("hex"));
});

test("inspects a snapshot when caller mutates its Buffer after invocation", async () => {
  const bytes = await source().png().toBuffer();
  const expectedHash = createHash("sha256").update(bytes).digest("hex");
  const inspecting = inspectAgentUploadImage(bytes, "image/png", control());
  bytes.fill(0);
  const result = await inspecting;
  assert.equal(result.sha256, expectedHash);
  assert.equal(result.width, 1);
});

test("abort during metadata waits for that operation and does not start stats", async () => {
  const bytes = await source().png().toBuffer();
  const controller = new AbortController();
  let signalStarted!: () => void;
  const started = new Promise<void>(resolve => { signalStarted = resolve; });
  let release!: () => void;
  const gate = new Promise<void>(resolve => { release = resolve; });
  const metadataDescriptor = Object.getOwnPropertyDescriptor(sharp.prototype, "metadata")!;
  const statsDescriptor = Object.getOwnPropertyDescriptor(sharp.prototype, "stats")!;
  const originalMetadata = sharp.prototype.metadata;
  let statsCalls = 0;
  Object.defineProperty(sharp.prototype, "metadata", {
    ...metadataDescriptor,
    value: function (this: sharp.Sharp) {
      const native = originalMetadata.call(this);
      void native.catch(() => undefined);
      signalStarted();
      return gate.then(() => native);
    },
  });
  Object.defineProperty(sharp.prototype, "stats", {
    ...statsDescriptor,
    value: function () { statsCalls++; throw new Error("stats should not start after abort"); },
  });
  let inspecting: ReturnType<typeof inspectAgentUploadImage> | undefined;
  try {
    inspecting = inspectAgentUploadImage(bytes, "image/png", {
      signal: controller.signal, deadline: Date.now() + 10_000,
    });
    let settled = false;
    void inspecting.then(() => { settled = true; }, () => { settled = true; });
    let startTimer: ReturnType<typeof setTimeout> | undefined;
    try {
      await Promise.race([started, new Promise<never>((_, reject) => {
        startTimer = setTimeout(() => reject(new Error("metadata did not start")), 2_000);
      })]);
    } finally { clearTimeout(startTimer); }
    controller.abort();
    await new Promise(resolve => setImmediate(resolve));
    assert.equal(settled, false, "inspection must await metadata settlement");
    release();
    await assert.rejects(inspecting, error => error instanceof AgentAssetUploadError && error.code === "request_aborted");
    assert.equal(statsCalls, 0);
  } finally {
    release();
    if (inspecting) await Promise.allSettled([inspecting]);
    Object.defineProperty(sharp.prototype, "metadata", metadataDescriptor);
    Object.defineProperty(sharp.prototype, "stats", statsDescriptor);
  }
});

test("honors already aborted and expired controls", async () => {
  const bytes = await source().png().toBuffer();
  const controller = new AbortController(); controller.abort();
  await rejectsCode(bytes, "image/png", "request_aborted", { signal: controller.signal, deadline: Date.now() + 10_000 });
  await rejectsCode(bytes, "image/png", "upload_timeout", { signal: new AbortController().signal, deadline: Date.now() - 1 });
});
