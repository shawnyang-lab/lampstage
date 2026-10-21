import type { ImageObservation, ImageProviderPort, ImageProviderRequest } from "./image-contracts";

export type FakeImageReply = ImageObservation | "throw_before_send" | "throw_after_send";
/** 仅离线测试用；没有网络、凭据或生产模型选择逻辑。 */
export class FakeImageProvider implements ImageProviderPort {
  readonly submissions: ImageProviderRequest[] = [];
  readonly queries: Array<ImageProviderRequest & { taskId?: string }> = [];
  readonly results = new Map<string, ImageObservation>();
  constructor(private readonly replies: FakeImageReply[] = []) {}
  async submit(request: ImageProviderRequest, beforeSend: () => Promise<void>): Promise<ImageObservation> {
    const reply = this.replies.shift();
    if (reply === "throw_before_send") throw new Error("fake_preparation_failure");
    await beforeSend();
    this.submissions.push(structuredClone(request));
    if (reply === "throw_after_send") throw new Error("fake_connection_lost");
    const result: ImageObservation = reply ?? { kind: "unknown", code: "fake_no_result" };
    this.results.set(request.attemptId, structuredClone(result));
    return structuredClone(result);
  }
  async query(request: ImageProviderRequest & { taskId?: string }): Promise<ImageObservation> {
    this.queries.push(structuredClone(request));
    return structuredClone(this.results.get(request.attemptId) ?? { kind: "unknown", code: "fake_no_evidence" });
  }
}
