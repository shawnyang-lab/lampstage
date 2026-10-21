import type { ImageModelId } from "../image-models";
import type { IGenerationProvider, ProviderReportedUsage } from "../providers/types";
import type { ImageRepositoryPort, PinnedImageReference } from "./image-contracts";

/** 此 scope 只能从账户范围读取到的持久 job/slot 构建，不接收存储路径或外部 URL。 */
export type ImageArtifactScope = {
  userId: string; runId: string; stepKey: string; jobId: string;
  attemptId: string; outputIndex: number; inputDigest: string;
  imageModel: ImageModelId; providerModel: string;
};
export type LoadedImageReference = {
  userId: string;
  reference: PinnedImageReference;
  bytes: Buffer;
  mime: string;
  /** 来自真实人物/内容关系校验，不能只回显请求中的版本字段。 */
  characterBinding?: { userId: string; versionId: string; imageIndex: number;
    assetId: string; sha256: string; archived: boolean };
};
export interface ImageReferenceLoaderPort {
  /** 批量查归属后读取固定原始内容，按 manifest 顺序返回；角色/人物版本/内容均须来自可信记录。 */
  load(scope: ImageArtifactScope, references: PinnedImageReference[]): Promise<LoadedImageReference[]>;
}
export type ImageArtifactReceipt = {
  scope: ImageArtifactScope;
  artifactId: string;
  sha256: string;
  mime: "image/png" | "image/jpeg" | "image/webp";
  sizeBytes: number;
};
export type StoredImageArtifact = ImageArtifactReceipt & { bytes: Buffer };
export interface ImageArtifactWriterPort {
  /**
   * 唯一键 (userId,jobId,attemptId,outputIndex)，原子绑定 scope、artifactId、摘要和不可变内容。
   * 完整对象保存并可查后才发布记录；同 scope/摘要重放同一 receipt，不同内容冲突，绝不能覆盖。
   * 事务外完成媒体 IO；落对象后记录未发布的孤儿对象不能当成成功产物。
   */
  writeOnce(artifact: StoredImageArtifact): Promise<ImageArtifactReceipt>;
  /** 仅返回本用户此 attempt 已完整提交且能读回的对象；无记录返回 null。不得触发供应商请求。 */
  find(scope: ImageArtifactScope): Promise<StoredImageArtifact | null>;
}
export type ImageProviderRegistration = {
  imageModel: ImageModelId;
  providerModel: string;
  /** 工厂由服务端显式配置依赖；adapter 无自动读取环境/凭据的默认工厂。 */
  create(): IGenerationProvider;
};
export interface ImageUsageRecorderPort {
  /** 按同一 attempt 幂等保存报告值；不累加重放、不推算价格，缺 usage 不写成 0。 */
  record(scope: ImageArtifactScope, usage: ProviderReportedUsage): Promise<void>;
}
export type ImageProviderAdapterDependencies = {
  jobs: Pick<ImageRepositoryPort, "get">;
  providers: readonly ImageProviderRegistration[];
  references: ImageReferenceLoaderPort;
  artifacts: ImageArtifactWriterPort;
  usage?: ImageUsageRecorderPort;
  requestTimeoutMs?: number;
};
