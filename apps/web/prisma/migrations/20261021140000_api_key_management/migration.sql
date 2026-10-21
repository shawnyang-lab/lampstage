-- Additive API key lifecycle fields. Existing keys keep working; their
-- secret_ciphertext remains NULL and can be copied after a reset.
ALTER TABLE "ApiKey"
  ADD COLUMN "secret_ciphertext" TEXT,
  ADD COLUMN "usage_count" INTEGER NOT NULL DEFAULT 0,
  ADD COLUMN "usage_limit" INTEGER,
  ADD COLUMN "updated_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  ADD COLUMN "expires_at" TIMESTAMP(3);
