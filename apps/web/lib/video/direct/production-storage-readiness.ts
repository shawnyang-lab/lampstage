import { HeadBucketCommand, HeadObjectCommand, type S3Client } from "@aws-sdk/client-s3";
import { validatePrivateKey } from "../storage";

export const PRODUCTION_STORAGE_PROBE_BYTES = Buffer.from("lampstage-video-storage-probe@1\n");
const PROBE_KEY = /^videos\/system-readiness\/[A-Za-z0-9_-]+(?:[.-][A-Za-z0-9_-]+)*\.txt$/;

/** 默认验证桶权限；显式配置时仅验证专用对象的只读身份与长度。 */
export async function verifyProductionStorageReadiness(
  client: Pick<S3Client, "send">, bucket: string, probeKey?: string, signal?: AbortSignal,
): Promise<void> {
  if (probeKey !== undefined && (!PROBE_KEY.test(validatePrivateKey(probeKey)) || probeKey.includes("..")))
    throw new Error("direct_storage_probe_invalid");
  const abortSignal = signal ? AbortSignal.any([signal, AbortSignal.timeout(10_000)]) : AbortSignal.timeout(10_000);
  abortSignal.throwIfAborted();
  if (probeKey === undefined) {
    await client.send(new HeadBucketCommand({ Bucket: bucket }), { abortSignal });
    return;
  }
  const head = await client.send(new HeadObjectCommand({ Bucket: bucket, Key: probeKey }), { abortSignal });
  if (head.ContentLength !== PRODUCTION_STORAGE_PROBE_BYTES.length || head.Metadata?.["lampstage-storage-probe"] !== "1")
    throw new Error("direct_storage_probe_mismatch");
}
