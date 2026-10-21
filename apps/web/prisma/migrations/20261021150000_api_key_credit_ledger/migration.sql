-- 按 API Key 记录 Token 扣费：只新增可空列／带默认值的列与索引，不改动已有数据。
-- 历史账本 api_key_id 保持 NULL（无法回溯归属）；已有 Key 的 credits_used 从 0 开始。
ALTER TABLE "ApiKey"
  ADD COLUMN "credit_limit" INTEGER,
  ADD COLUMN "credits_used" INTEGER NOT NULL DEFAULT 0;

ALTER TABLE "CreditTransaction" ADD COLUMN "api_key_id" TEXT;

CREATE INDEX "CreditTransaction_api_key_id_created_at_idx" ON "CreditTransaction"("api_key_id", "created_at");
