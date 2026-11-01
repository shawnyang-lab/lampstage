-- 统一帐号池：兼容现有视频账号，并为图片生成接口预留类型、地址和模型字段。
ALTER TABLE "VideoPermitAccount"
    ADD COLUMN "account_type" TEXT NOT NULL DEFAULT 'video',
    ADD COLUMN "api_base_url" TEXT,
    ADD COLUMN "model" TEXT;

ALTER TABLE "VideoPermitAccount" ADD COLUMN "secret_ciphertext" TEXT;

ALTER TABLE "VideoPermitAccount" DROP CONSTRAINT IF EXISTS "VideoPermitAccount_credential_ref_check";
ALTER TABLE "VideoPermitAccount"
    ADD CONSTRAINT "VideoPermitAccount_account_type_check"
    CHECK ("account_type" IN ('video', 'image'));
ALTER TABLE "VideoPermitAccount"
    ADD CONSTRAINT "VideoPermitAccount_credential_ref_check"
    CHECK ("credential_ref" IS NULL OR "credential_ref" ~ '^(RUNNINGHUB_API_KEY_|OPENLUX_API_KEY_|OPENAI_API_KEY_)[A-Za-z0-9_]+$');

CREATE INDEX "VideoPermitAccount_account_type_provider_enabled_health_idx"
    ON "VideoPermitAccount"("account_type", "provider", "enabled", "health");


