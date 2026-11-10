import { randomUUID } from "node:crypto";
import type { PrismaClient } from "@prisma/client";
import { prisma } from "./db";

const IDENTIFIER = /^[A-Za-z0-9._:-]{1,128}$/;
const PROJECT = /^[A-Za-z0-9._:/\\-]{1,256}$/;
const UNIT = "platform_credits" as const;

export type TestBudgetInput = {
  userId: string;
  project: string;
  revisionId: string;
  requestId: string;
  maxCredits: number;
  maxVideoAttempts: number;
};

function validate(input: TestBudgetInput) {
  if (!input.userId || !PROJECT.test(input.project) || !IDENTIFIER.test(input.revisionId) || !IDENTIFIER.test(input.requestId) ||
      !Number.isSafeInteger(input.maxCredits) || input.maxCredits < 1 || input.maxCredits > 1_000 ||
      !Number.isSafeInteger(input.maxVideoAttempts) || input.maxVideoAttempts < 1 || input.maxVideoAttempts > 100) {
    throw new Error("invalid_test_budget");
  }
}

function receipt(row: {
  id: string; project: string; revision_id: string; request_id: string; max_credits: number;
  committed_credits: number; reserved_credits: number; max_video_attempts: number; used_video_attempts: number;
  unit: string; status: string; created_at: Date;
}, balance: number) {
  return {
    authorization_id: row.id,
    project: row.project,
    revision: row.revision_id,
    request_id: row.request_id,
    max_credits: row.max_credits,
    committed: row.committed_credits,
    reserved: row.reserved_credits,
    remaining: row.max_credits - row.committed_credits - row.reserved_credits,
    max_video_attempts: row.max_video_attempts,
    video_attempts_used: row.used_video_attempts,
    video_attempts_remaining: row.max_video_attempts - row.used_video_attempts,
    unit: row.unit,
    status: row.status,
    account_balance: balance,
    created_at: row.created_at.toISOString(),
  };
}

export async function createTestBudgetAuthorization(input: TestBudgetInput, db: PrismaClient = prisma) {
  validate(input);
  return db.$transaction(async tx => {
    const users = await tx.$queryRaw<Array<{ credit_balance: number; credits_unlimited: boolean }>>`
      SELECT "credit_balance", "credits_unlimited" FROM "User" WHERE "id" = ${input.userId} FOR UPDATE`;
    if (!users.length) throw new Error("user_not_found");
    if (users[0].credits_unlimited) throw new Error("unlimited_account_not_supported");
    const existing = await tx.testBudgetAuthorization.findUnique({ where: {
      user_id_project_revision_id_request_id: { user_id: input.userId, project: input.project, revision_id: input.revisionId, request_id: input.requestId },
    } });
    if (existing) return { created: false, receipt: receipt(existing, users[0].credit_balance) };
    const held = await tx.testBudgetAuthorization.aggregate({
      where: { user_id: input.userId, status: "active" },
      _sum: { account_hold_credits: true },
    });
    const activeHeld = held._sum.account_hold_credits ?? 0;
    if (users[0].credit_balance - activeHeld < input.maxCredits) throw new Error("insufficient_account_balance");
    const row = await tx.testBudgetAuthorization.create({ data: {
      id: `tb_${randomUUID().replaceAll("-", "")}`,
      user_id: input.userId, project: input.project, revision_id: input.revisionId, request_id: input.requestId,
      max_credits: input.maxCredits, account_hold_credits: input.maxCredits, max_video_attempts: input.maxVideoAttempts, unit: UNIT,
    } });
    return { created: true, receipt: receipt(row, users[0].credit_balance) };
  });
}

export async function readTestBudgetAuthorization(userId: string, authorizationId: string, db: PrismaClient = prisma) {
  if (!IDENTIFIER.test(authorizationId)) throw new Error("not_found");
  const row = await db.testBudgetAuthorization.findFirst({ where: { id: authorizationId, user_id: userId } });
  if (!row) throw new Error("not_found");
  const user = await db.user.findUnique({ where: { id: userId }, select: { credit_balance: true } });
  if (!user) throw new Error("not_found");
  return receipt(row, user.credit_balance);
}

export async function releaseTestBudgetAuthorization(userId: string, authorizationId: string, db: PrismaClient = prisma) {
  if (!IDENTIFIER.test(authorizationId)) throw new Error("not_found");
  return db.$transaction(async tx => {
    await tx.$queryRaw`SELECT "credit_balance" FROM "User" WHERE "id" = ${userId} FOR UPDATE`;
    const row = await tx.testBudgetAuthorization.findFirst({ where: { id: authorizationId, user_id: userId } });
    if (!row) throw new Error("not_found");
    if (row.status === "released") return row;
    return tx.testBudgetAuthorization.update({ where: { id: row.id }, data: { status: "released", account_hold_credits: 0 } });
  });
}
