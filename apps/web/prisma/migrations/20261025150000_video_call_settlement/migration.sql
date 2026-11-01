BEGIN;

ALTER TABLE "VideoJob" ADD CONSTRAINT "VideoJob_user_id_id_key"
  UNIQUE ("user_id", "id");

ALTER TABLE "CreditTransaction"
  ADD COLUMN "related_video_job_id" TEXT,
  ADD COLUMN "refund_of_transaction_id" TEXT;
ALTER TABLE "CreditTransaction" ADD CONSTRAINT "CreditTransaction_video_shape_check" CHECK (
  ("related_video_job_id" IS NULL AND "refund_of_transaction_id" IS NULL) OR
  ("related_video_job_id" IS NOT NULL AND "related_job_id" IS NULL AND (
    ("type" = 'consume' AND "amount" < 0 AND "refund_of_transaction_id" IS NULL) OR
    ("type" = 'refund' AND "amount" > 0 AND "refund_of_transaction_id" IS NOT NULL)
  ))
);
ALTER TABLE "CreditTransaction" ADD CONSTRAINT "CreditTransaction_video_owner_fk"
  FOREIGN KEY ("user_id", "related_video_job_id")
  REFERENCES "VideoJob" ("user_id", "id") ON DELETE NO ACTION;
ALTER TABLE "CreditTransaction" ADD CONSTRAINT "CreditTransaction_video_identity_key"
  UNIQUE ("user_id", "related_video_job_id", "id");
ALTER TABLE "CreditTransaction" ADD CONSTRAINT "CreditTransaction_video_type_key"
  UNIQUE ("user_id", "related_video_job_id", "type");
ALTER TABLE "CreditTransaction" ADD CONSTRAINT "CreditTransaction_video_refund_fk"
  FOREIGN KEY ("user_id", "related_video_job_id", "refund_of_transaction_id")
  REFERENCES "CreditTransaction" ("user_id", "related_video_job_id", "id")
  ON DELETE NO ACTION;
CREATE INDEX "CreditTransaction_user_created_id_idx"
  ON "CreditTransaction" ("user_id", "created_at", "id");

CREATE TABLE "VideoCallSettlement" (
  "video_job_id" TEXT PRIMARY KEY,
  "user_id" TEXT NOT NULL,
  "revision" INTEGER NOT NULL CHECK ("revision" > 0),
  "billing_mode" TEXT,
  "state" TEXT NOT NULL,
  "charged" INTEGER,
  "refunded" INTEGER,
  "debit_id" TEXT,
  "refund_id" TEXT,
  "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updated_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "VideoCallSettlement_owner_fk"
    FOREIGN KEY ("user_id", "video_job_id")
    REFERENCES "VideoJob" ("user_id", "id") ON DELETE NO ACTION,
  CONSTRAINT "VideoCallSettlement_debit_fk"
    FOREIGN KEY ("user_id", "video_job_id", "debit_id")
    REFERENCES "CreditTransaction" ("user_id", "related_video_job_id", "id")
    ON DELETE NO ACTION,
  CONSTRAINT "VideoCallSettlement_refund_fk"
    FOREIGN KEY ("user_id", "video_job_id", "refund_id")
    REFERENCES "CreditTransaction" ("user_id", "related_video_job_id", "id")
    ON DELETE NO ACTION,
  CONSTRAINT "VideoCallSettlement_mode_check" CHECK (
    "billing_mode" IS NULL OR "billing_mode" IN ('standard', 'internal_test')
  ),
  CONSTRAINT "VideoCallSettlement_facts_check" CHECK (
    ("state" = 'unknown' AND "charged" IS NULL AND "refunded" IS NULL
      AND "debit_id" IS NULL AND "refund_id" IS NULL) OR
    ("state" = 'no_charge' AND "billing_mode" IS NOT NULL
      AND "billing_mode" = 'internal_test'
      AND "charged" IS NOT NULL AND "charged" = 0
      AND "refunded" IS NOT NULL AND "refunded" = 0
      AND "debit_id" IS NULL AND "refund_id" IS NULL) OR
    ("state" = 'charged' AND "billing_mode" IS NOT NULL
      AND "billing_mode" = 'standard'
      AND "charged" IS NOT NULL AND "charged" > 0
      AND "refunded" IS NOT NULL AND "refunded" = 0
      AND "debit_id" IS NOT NULL AND "refund_id" IS NULL) OR
    ("state" = 'refunded' AND "billing_mode" IS NOT NULL
      AND "billing_mode" = 'standard'
      AND "charged" IS NOT NULL AND "charged" > 0
      AND "refunded" IS NOT NULL AND "refunded" = "charged"
      AND "debit_id" IS NOT NULL AND "refund_id" IS NOT NULL
      AND "debit_id" <> "refund_id")
  )
);
CREATE UNIQUE INDEX "VideoCallSettlement_user_job_key"
  ON "VideoCallSettlement" ("user_id", "video_job_id");
COMMIT;
