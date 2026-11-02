import { createHash } from "node:crypto";
import { candidateIdentityDigest, candidateSourceIdentity, createCandidateCollector, downloadCandidateMedia,
  type CandidateCollectorDependencies, type CollectorIdentity, type DownloadedCandidate } from "../backend-runtime/collector";
import type { VideoBackendOutput } from "../backends/contracts";
import { DirectOutputQualityError, type DirectOutputEvidence } from "./output-errors";
import { DIRECT_OUTPUT_POLICY, matchesDirectOutput } from "./output-contract";

export interface DirectOutputDependencies extends CandidateCollectorDependencies {
  normalize?: (bytes: Uint8Array, signal: AbortSignal) => Promise<Uint8Array>;
}

/** 全部原片完整验证后唯一选取；接受合理竖屏与±1秒，补边模式保留原件再标准化。 */
export async function collectDirectOutputs(deps: DirectOutputDependencies, identity: CollectorIdentity,
  outputs: readonly VideoBackendOutput[], cancel: () => void) {
  if (!outputs.length || outputs.length > 8) throw new Error("direct_outputs_invalid");
  const videos = outputs.filter(o => o.mediaType === "video");
  if (!videos.length || videos.length > 4 || new Set(videos.map(o => o.downloadUrl)).size !== videos.length) throw new Error("direct_outputs_ambiguous");
  const controller = new AbortController();
  const signal = deps.signal ? AbortSignal.any([deps.signal, controller.signal]) : controller.signal;
  let timer: ReturnType<typeof setTimeout> | undefined;
  const check = () => { if (signal.aborted) throw new Error("direct_output_selection_timeout"); };
  // 每次 IO 启动前重验总截止；下层生产存储也接收同一取消信号。
  const bounded = { ...deps, signal, policy: { ...deps.policy, portraitOutput: true }, storage: {
    read: async (key: string) => { check(); return deps.storage.read(key); },
    putIfAbsent: async (...args: Parameters<typeof deps.storage.putIfAbsent>) => { check(); return deps.storage.putIfAbsent(...args); },
  } };
  const persistent = createCandidateCollector(bounded);
  const timeout = new Promise<never>((_, reject) => { timer = setTimeout(() => {
    controller.abort(); cancel(); reject(new Error("direct_output_selection_timeout"));
  }, deps.policy.timeoutMs); });
  try {
    return await Promise.race([(async () => {
      const prior = await persistent.recover(identity);
      if (prior) return prior;
      let selected: DownloadedCandidate | undefined, matches = 0;
      const evidence: DirectOutputEvidence = { version: 1, identityDigest: candidateIdentityDigest(identity), candidates: [], reason: "no_matching_output" };
      for (const output of videos) {
        check();
        const candidate = await downloadCandidateMedia(bounded, output.downloadUrl);
        check();
        const { bytes, info } = candidate;
        evidence.candidates.push({ sha256: createHash("sha256").update(bytes).digest("hex"), sizeBytes: bytes.length,
          duration: info.duration, width: info.width, height: info.height, fullDecodeVerified: true });
        if (matchesDirectOutput(identity, info)) { matches++; selected = candidate; }
      }
      check();
      if (!selected || matches !== 1) {
        evidence.reason = matches > 1 ? "ambiguous_outputs" : "no_matching_output";
        throw new DirectOutputQualityError(evidence);
      }
      if (identity.outputPolicy === undefined) return persistent.collectBytes(identity, selected.bytes);
      const info = selected.info;
      if (identity.outputPolicy === DIRECT_OUTPUT_POLICY && (info.rotation !== 0 || info.geometryConflict === true ||
        (info.sampleAspectRatio !== 1 && !(info.sampleAspectRatio === undefined && info.unspecifiedSquarePixels === true)))) throw new Error("direct_output_geometry_unverified");
      if (!deps.normalize) throw new Error("direct_output_normalizer_unavailable");
      const sourceIdentity = candidateSourceIdentity(identity, { ...selected.info, sha256: createHash("sha256").update(selected.bytes).digest("hex") });
      const source = await persistent.collectBytes(sourceIdentity, selected.bytes);
      check();
      const bytes = await deps.normalize(selected.bytes, signal);
      check();
      return persistent.collectBytes(identity, bytes, source);
    })(), timeout]);
  } finally { if (timer) clearTimeout(timer); }
}
