CREATE TABLE "TestBudgetAuthorization" (
    "id" TEXT NOT NULL,
    "user_id" TEXT NOT NULL,
    "project" TEXT NOT NULL,
    "revision_id" TEXT NOT NULL,
    "request_id" TEXT NOT NULL,
    "max_credits" INTEGER NOT NULL,
    "account_hold_credits" INTEGER NOT NULL DEFAULT 0,
    "committed_credits" INTEGER NOT NULL DEFAULT 0,
    "reserved_credits" INTEGER NOT NULL DEFAULT 0,
    "max_video_attempts" INTEGER NOT NULL,
    "used_video_attempts" INTEGER NOT NULL DEFAULT 0,
    "unit" TEXT NOT NULL DEFAULT 'platform_credits',
    "status" TEXT NOT NULL DEFAULT 'active',
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,
    CONSTRAINT "TestBudgetAuthorization_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX "TestBudgetAuthorization_user_id_project_revision_id_request_id_key"
ON "TestBudgetAuthorization"("user_id", "project", "revision_id", "request_id");
CREATE INDEX "TestBudgetAuthorization_user_id_status_idx"
ON "TestBudgetAuthorization"("user_id", "status");
ALTER TABLE "TestBudgetAuthorization" ADD CONSTRAINT "TestBudgetAuthorization_user_id_fkey"
FOREIGN KEY ("user_id") REFERENCES "User"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
