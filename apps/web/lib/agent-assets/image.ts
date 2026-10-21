import { createHash } from "node:crypto";
import sharp from "sharp";
import { assertUploadActive } from "./control";
import { MAX_UPLOAD_BYTES, MAX_UPLOAD_PIXELS, type UploadControl, type VerifiedUpload } from "./contracts";
import { AgentAssetUploadError } from "./errors";

type SupportedFormat = "jpeg" | "png" | "webp";
const formatInfo = {
  jpeg: { mime: "image/jpeg", ext: "jpg" },
  png: { mime: "image/png", ext: "png" },
  webp: { mime: "image/webp", ext: "webp" },
} as const;

function invalid(): never { throw new AgentAssetUploadError("invalid_image"); }

function detectFormat(bytes: Buffer): SupportedFormat {
  if (bytes.length >= 3 && bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff) return "jpeg";
  if (bytes.length >= 8 && bytes.subarray(0, 8).equals(Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]))) return "png";
  if (bytes.length >= 12 && bytes.toString("ascii", 0, 4) === "RIFF" && bytes.toString("ascii", 8, 12) === "WEBP") return "webp";
  throw new AgentAssetUploadError("unsupported_media_type");
}

/** Check container structure and animation markers that metadata.pages can miss. */
function checkContainer(bytes: Buffer, format: SupportedFormat): void {
  if (format === "png") {
    let pos = 8; let ended = false;
    while (pos + 12 <= bytes.length) {
      const length = bytes.readUInt32BE(pos);
      if (length > bytes.length - pos - 12) invalid();
      const type = bytes.toString("ascii", pos + 4, pos + 8);
      if (type === "acTL" || type === "fcTL" || type === "fdAT") invalid();
      pos += length + 12;
      if (type === "IEND") { ended = true; break; }
    }
    if (!ended || pos !== bytes.length) invalid();
  } else if (format === "webp") {
    if (bytes.length < 20 || bytes.readUInt32LE(4) !== bytes.length - 8) invalid();
    let pos = 12;
    while (pos + 8 <= bytes.length) {
      const type = bytes.toString("ascii", pos, pos + 4);
      const length = bytes.readUInt32LE(pos + 4);
      if (length > bytes.length - pos - 8 || (length & 1) && pos + 8 + length >= bytes.length) invalid();
      if (type === "ANIM" || type === "ANMF" || (type === "VP8X" && length >= 1 && (bytes[pos + 8] & 0x02))) invalid();
      pos += 8 + length + (length & 1);
    }
    if (pos !== bytes.length) invalid();
  } else {
    // Walk every marker and entropy scan. FF00 is escaped image data; restart
    // markers stay inside a scan. Progressive JPEG may contain multiple SOS.
    let pos = 2; let inEntropy = false; let sawScan = false;
    while (pos < bytes.length) {
      if (inEntropy) {
        while (pos < bytes.length && bytes[pos] !== 0xff) pos++;
        if (pos === bytes.length) invalid();
      } else if (bytes[pos] !== 0xff) invalid();
      while (pos < bytes.length && bytes[pos] === 0xff) pos++;
      if (pos === bytes.length) invalid();
      const marker = bytes[pos++];
      if (inEntropy && marker === 0x00) continue;
      if (marker >= 0xd0 && marker <= 0xd7) {
        if (!inEntropy) invalid();
        continue;
      }
      if (marker === 0x01) continue;
      inEntropy = false;
      if (marker === 0xd9) {
        if (!sawScan || pos !== bytes.length) invalid();
        return;
      }
      if (marker === 0x00 || marker === 0xd8) invalid();
      if (pos + 2 > bytes.length) invalid();
      const length = bytes.readUInt16BE(pos);
      if (length < 2 || length > bytes.length - pos) invalid();
      if (marker === 0xe2 && length >= 6 && bytes.toString("ascii", pos + 2, pos + 6) === "MPF\0") invalid();
      if (marker === 0xda) { inEntropy = true; sawScan = true; }
      pos += length;
    }
    invalid();
  }
}

function nativeTimeoutSeconds(control: UploadControl): number {
  assertUploadActive(control);
  return Math.max(1, Math.ceil((control.deadline - Date.now()) / 1000));
}

export async function inspectAgentUploadImage(bytes: Buffer, declaredMime: string, control: UploadControl): Promise<VerifiedUpload> {
  assertUploadActive(control);
  if (!Buffer.isBuffer(bytes) || bytes.length === 0) invalid();
  if (bytes.length > MAX_UPLOAD_BYTES) throw new AgentAssetUploadError("file_too_large");
  const original = Buffer.from(bytes);
  assertUploadActive(control);
  const normalizedMime = declaredMime === "image/jpg" ? "image/jpeg" : declaredMime;
  if (normalizedMime !== "image/jpeg" && normalizedMime !== "image/png" && normalizedMime !== "image/webp")
    throw new AgentAssetUploadError("unsupported_media_type");
  assertUploadActive(control);
  const format = detectFormat(original);
  if (formatInfo[format].mime !== normalizedMime) throw new AgentAssetUploadError("unsupported_media_type");
  checkContainer(original, format);
  assertUploadActive(control);

  const inputOptions = { failOn: "warning" as const, limitInputPixels: MAX_UPLOAD_PIXELS, animated: true };
  let metadata: sharp.Metadata;
  try {
    const image = sharp(original, inputOptions);
    let warned = false;
    image.on("warning", () => { warned = true; });
    metadata = await image.timeout({ seconds: nativeTimeoutSeconds(control) }).metadata();
    assertUploadActive(control);
    if (warned) invalid();
  } catch (error) {
    assertUploadActive(control);
    if (error instanceof AgentAssetUploadError) throw error;
    invalid();
  }
  const width = metadata.width, height = metadata.height;
  if (metadata.format !== format || typeof width !== "number" || typeof height !== "number" ||
      !Number.isSafeInteger(width) || !Number.isSafeInteger(height) ||
      width <= 0 || height <= 0 || width * height > MAX_UPLOAD_PIXELS ||
      (metadata.pages ?? 1) !== 1) invalid();
  assertUploadActive(control);

  // stats() forces a complete decode without retaining a decoded pixel buffer in JS.
  try {
    const image = sharp(original, inputOptions);
    let warned = false;
    image.on("warning", () => { warned = true; });
    await image.timeout({ seconds: nativeTimeoutSeconds(control) }).stats();
    assertUploadActive(control);
    if (warned) invalid();
  } catch (error) {
    assertUploadActive(control);
    if (error instanceof AgentAssetUploadError) throw error;
    invalid();
  }
  assertUploadActive(control);
  const sha256 = createHash("sha256").update(original).digest("hex");
  assertUploadActive(control);
  return {
    sha256,
    mime: formatInfo[format].mime, ext: formatInfo[format].ext,
    sizeBytes: original.length, width, height,
  };
}
