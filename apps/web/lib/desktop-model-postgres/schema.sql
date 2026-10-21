-- D2C2 隔离库显式加载；不属于 Prisma 迁移。所有写事务使用固定全局
-- pg_advisory_xact_lock(1818325863, 1684890418)，与身份锁区分。
CREATE TABLE "DesktopModelPolicy" (
  "accountId" text PRIMARY KEY REFERENCES "User"("id") ON DELETE CASCADE,
  "budgetId" text NOT NULL,
  "revision" bigint NOT NULL CHECK ("revision" > 0),
  "body" jsonb NOT NULL
);

CREATE TABLE "DesktopModelBudget" (
  "accountId" text NOT NULL REFERENCES "User"("id") ON DELETE CASCADE,
  "budgetId" text NOT NULL,
  "requests" bigint NOT NULL CHECK ("requests" >= 0),
  "inputUsed" bigint NOT NULL CHECK ("inputUsed" >= 0),
  "outputUsed" bigint NOT NULL CHECK ("outputUsed" >= 0),
  "inputReserved" bigint NOT NULL CHECK ("inputReserved" >= 0),
  "outputReserved" bigint NOT NULL CHECK ("outputReserved" >= 0),
  "blocked" boolean NOT NULL,
  PRIMARY KEY ("accountId", "budgetId")
);

CREATE TABLE "DesktopModelOperation" (
  "accountId" text NOT NULL REFERENCES "User"("id") ON DELETE CASCADE,
  "operationId" uuid NOT NULL,
  "requestKey" uuid NOT NULL,
  "requestDigest" text NOT NULL,
  "request" jsonb NOT NULL,
  "budgetId" text NOT NULL,
  "policyRevision" bigint NOT NULL,
  "inputReservation" bigint NOT NULL,
  "outputReservation" bigint NOT NULL,
  "phase" text NOT NULL CHECK ("phase" IN ('prepared','submitting','completed','not_sent','unknown')),
  "unsettled" boolean NOT NULL,
  "createdAt" bigint NOT NULL,
  "updatedAt" bigint NOT NULL,
  "cancelRequestedAt" bigint,
  "handleHash" text,
  "evidence" jsonb,
  PRIMARY KEY ("accountId", "operationId"),
  UNIQUE ("accountId", "requestKey"),
  FOREIGN KEY ("accountId", "budgetId") REFERENCES "DesktopModelBudget"("accountId", "budgetId") ON DELETE CASCADE
);
CREATE UNIQUE INDEX "DesktopModelOperation_one_unsettled" ON "DesktopModelOperation"("accountId") WHERE "unsettled";

CREATE TABLE "DesktopModelStream" (
  "accountId" text NOT NULL,
  "operationId" uuid NOT NULL,
  "nextSeq" integer NOT NULL DEFAULT 0 CHECK ("nextSeq" BETWEEN 0 AND 4096),
  "totalBytes" bigint NOT NULL DEFAULT 0 CHECK ("totalBytes" BETWEEN 0 AND 2097152),
  "terminal" boolean NOT NULL DEFAULT false,
  PRIMARY KEY ("accountId", "operationId"),
  FOREIGN KEY ("accountId", "operationId") REFERENCES "DesktopModelOperation"("accountId", "operationId") ON DELETE CASCADE
);

CREATE TABLE "DesktopModelEvent" (
  "accountId" text NOT NULL,
  "operationId" uuid NOT NULL,
  "seq" integer NOT NULL CHECK ("seq" BETWEEN 0 AND 4095),
  "chunk" jsonb NOT NULL,
  "lineBytes" integer NOT NULL CHECK ("lineBytes" > 0 AND "lineBytes" <= 65536),
  PRIMARY KEY ("accountId", "operationId", "seq"),
  FOREIGN KEY ("accountId", "operationId") REFERENCES "DesktopModelStream"("accountId", "operationId") ON DELETE CASCADE
);
