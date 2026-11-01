-- 只在B04新建隔离测试库验证；生产应用需独立发布授权。
ALTER TABLE "VideoJob"
  ALTER COLUMN "source_asset_id" DROP NOT NULL,
  ADD COLUMN "source_mode" TEXT NOT NULL DEFAULT 'reference_video';
ALTER TABLE "VideoJob" ADD CONSTRAINT "VideoJob_source_mode_check" CHECK (
  ("source_mode" = 'reference_video' AND "source_asset_id" IS NOT NULL) OR
  ("source_mode" = 'original_images' AND "source_asset_id" IS NULL)
);
