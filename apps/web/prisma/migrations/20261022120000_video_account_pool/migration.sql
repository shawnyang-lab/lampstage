-- S2 号池：为 VideoPermitAccount 增加登记、并发上限、健康状态与密钥引用名；VideoPermit 增加 backend_id。
-- 只做加法：现有 runninghub.account01 行的语义不变（enabled=false、capabilities={}，号池不会选到它）。

ALTER TABLE "VideoPermitAccount"
    ADD COLUMN "provider" TEXT NOT NULL DEFAULT 'runninghub',
    ADD COLUMN "label" TEXT,
    ADD COLUMN "credential_ref" TEXT,
    ADD COLUMN "max_concurrency" INTEGER NOT NULL DEFAULT 5,
    ADD COLUMN "enabled" BOOLEAN NOT NULL DEFAULT false,
    ADD COLUMN "health" TEXT NOT NULL DEFAULT 'ok',
    ADD COLUMN "cooldown_until" TIMESTAMP(3),
    ADD COLUMN "last_error_code" TEXT,
    ADD COLUMN "last_error_at" TIMESTAMP(3),
    ADD COLUMN "weight" INTEGER NOT NULL DEFAULT 100,
    ADD COLUMN "capabilities" TEXT[] NOT NULL DEFAULT ARRAY[]::TEXT[],
    ADD COLUMN "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    ADD COLUMN "updated_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP;

ALTER TABLE "VideoPermitAccount"
    ADD CONSTRAINT "VideoPermitAccount_health_check"
    CHECK ("health" IN ('ok', 'quarantined', 'insufficient_funds', 'cooling', 'auth_failed'));

ALTER TABLE "VideoPermitAccount"
    ADD CONSTRAINT "VideoPermitAccount_max_concurrency_check" CHECK ("max_concurrency" >= 0 AND "max_concurrency" <= 100);

ALTER TABLE "VideoPermitAccount"
    ADD CONSTRAINT "VideoPermitAccount_credential_ref_check"
    CHECK ("credential_ref" IS NULL OR "credential_ref" ~ '^RUNNINGHUB_API_KEY_[A-Za-z0-9_]+$');

ALTER TABLE "VideoPermit"
    ADD COLUMN "backend_id" TEXT;

ALTER TABLE "VideoJob"
    ADD COLUMN "not_before" TIMESTAMP(3);

CREATE INDEX "VideoJob_status_not_before_idx" ON "VideoJob"("status", "not_before");

CREATE INDEX "VideoPermitAccount_provider_enabled_health_idx" ON "VideoPermitAccount"("provider", "enabled", "health");

CREATE TABLE "VideoAccountAudit" (
    "id" TEXT NOT NULL,
    "account_id" TEXT NOT NULL,
    "action" TEXT NOT NULL,
    "detail" TEXT NOT NULL DEFAULT '',
    "actor" TEXT NOT NULL DEFAULT '',
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "VideoAccountAudit_pkey" PRIMARY KEY ("id")
);

CREATE INDEX "VideoAccountAudit_account_id_created_at_idx" ON "VideoAccountAudit"("account_id", "created_at");

ALTER TABLE "VideoAccountAudit"
    ADD CONSTRAINT "VideoAccountAudit_account_id_fkey" FOREIGN KEY ("account_id")
    REFERENCES "VideoPermitAccount"("id") ON DELETE CASCADE ON UPDATE CASCADE;
