-- 保留既有权限与账号；上线前先应用这两个向后兼容字段。
ALTER TABLE "User" ADD COLUMN "admin_revoked" BOOLEAN NOT NULL DEFAULT false;
ALTER TABLE "VideoPermitAccount" ADD COLUMN "deleted_at" TIMESTAMP(3);
