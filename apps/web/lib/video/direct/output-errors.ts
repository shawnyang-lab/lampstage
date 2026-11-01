export interface DirectOutputEvidence {
  version: 1;
  identityDigest: string;
  candidates: { sha256: string; sizeBytes: number; duration: number; width: number; height: number; fullDecodeVerified: true }[];
  reason: "no_matching_output" | "ambiguous_outputs";
}

/** 仅在全部视频完整下载、完整解码后表示明确的交付质量失败。 */
export class DirectOutputQualityError extends Error {
  readonly code: "direct_outputs_no_match" | "direct_outputs_ambiguous";
  constructor(readonly evidence: DirectOutputEvidence) {
    super(evidence.reason === "no_matching_output" ? "direct_outputs_no_match" : "direct_outputs_ambiguous");
    this.name = "DirectOutputQualityError";
    this.code = evidence.reason === "no_matching_output" ? "direct_outputs_no_match" : "direct_outputs_ambiguous";
  }
}
