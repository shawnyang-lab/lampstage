// 基于已归档质量门离线数据库fixture；只写隔离临时PostgreSQL。
import assert from "node:assert/strict";
import test from "node:test";
import { randomUUID } from "node:crypto";
import type { Prisma, PrismaClient } from "@prisma/client";
import { startDirectPostgres } from "./helpers/direct-postgres";
import { callIdentity, inputDigest, parseCallInput, type SingleCall } from "../../lib/video-calls/contract";
import { consumeVideoCallCredits } from "../../lib/credits";
import { candidateKey, candidateIdentityDigest } from "../../lib/video/backend-runtime/collector";
import { processDirectSingleCall } from "../../lib/video/direct/processor";
import { DirectCallStore, frozenCallDigest } from "../../lib/video/direct/store";
import { DirectOutputQualityError, type DirectOutputEvidence } from "../../lib/video/direct/output-errors";
import type { DirectBinding, DirectRuntime } from "../../lib/video/direct/contracts";
import { DIRECT_SINGLE_CALL_ROUTE } from "../../lib/video/direct/route";
import { directConfiguration } from "../../lib/video/direct/production-profile";
import { videoData } from "../../lib/video/types";

const owner = "offline-quality-worker";
const configuration = { backendId: "offline.quality.v1", applicationId: "offline-app", mappingVersion: "fixture-v1", configurationDigest: "a".repeat(64), width: 432, height: 768 };
const candidate = { sha256: "c".repeat(64), sizeBytes: 1000, duration: 5, width: 720, height: 1280, fullDecodeVerified: true as const };

async function seed(db: PrismaClient, unlimited = false) {
  const requestId = randomUUID(), userId = `quality_${requestId}`, assetId = `asset_${requestId}`;
  const id = callIdentity(userId, requestId), accountId = `account_${requestId}`;
  await db.user.create({ data: { id: userId, credit_balance: 100, credits_unlimited: unlimited } });
  await db.videoAsset.create({ data: { id: assetId, user_id: userId, storage_key: assetId, mime: "video/mp4", size_bytes: 10 } });
  const input = parseCallInput({ request_id: requestId, motion_asset_id: assetId, reference_assets: [{ asset_id: assetId }], prompt: "离线质量退款回归", duration: 6, max_credits: 12 });
  const asset = { asset_id: assetId, key: assetId, mime: "video/mp4", size_bytes: 10, sha256: "b".repeat(64) };
  const call: SingleCall = { version: 1, kind: "single_call", request_id: requestId, input_digest: inputDigest(input), input,
    motion: asset, references: [{ ...asset, mime: "image/png" }], quote_credits: unlimited ? 0 : 12, max_credits: 12,
    billing: { mode: unlimited ? "internal_test" : "standard", charged_credits: 0, refunded_credits: 0 },
    submission_intent_at: "2026-10-27T00:00:00.000Z", provider_task_id: `original_${requestId}` };
  const binding: DirectBinding = { ...directConfiguration(accountId, 720, 1280, "portrait-fit-pad-v2"), version: 1, accountId, credentialRef: "RUNNINGHUB_API_KEY_OFFLINE_FIXTURE",
    attemptId: `${id}:0:0`, inputDigest: call.input_digest, callDigest: "", state: "accepted", intentAt: call.submission_intent_at, taskId: call.provider_task_id };
  const data = { version: 1, generationMode: "single_call", backendId: DIRECT_SINGLE_CALL_ROUTE, segments: [], imageCalls: 0, singleCall: call, directBinding: binding };
  await db.videoJob.create({ data: { id, user_id: userId, source_asset_id: assetId, product_asset_id: assetId, title: "离线测试", status: "generating", phase: "reconcile",
    lease_owner: owner, lease_until: new Date(Date.now() + 90_000), data: data as unknown as Prisma.InputJsonValue } });
  await db.$transaction(async tx => {
    const debit = await consumeVideoCallCredits(tx, userId, id, call.quote_credits);
    call.billing.charged_credits = debit.chargedCredits;
    if (debit.transactionId) call.billing.debit_id = debit.transactionId;
    binding.callDigest = frozenCallDigest(call);
    await tx.videoJob.update({ where: { id }, data: { data: data as unknown as Prisma.InputJsonValue } });
  });
  await db.videoPermitAccount.create({ data: { id: accountId, credential_ref: binding.credentialRef, enabled: true, health: "ok", max_concurrency: 1, capabilities: ["single_call"] } });
  await db.videoPermit.create({ data: { attempt_id: binding.attemptId, account_id: accountId, job_id: id, segment_index: 0, backend_id: binding.backendId, status: "active", max_coins: 0 } });

  const failed = videoData(data as unknown as Prisma.JsonValue); failed.directBinding!.state = "failed"; failed.singleCall!.terminal_failure = true;
  Object.assign(failed,{directOutputRejection:{version:1,taskId:binding.taskId,reason:"no_matching_output",observedAt:new Date().toISOString(),
    candidates:[{sha256:"c".repeat(64),sizeBytes:1000,duration:6.583333,width:832,height:1440,fullDecodeVerified:true}]}});
  await db.videoPermit.update({where:{attempt_id:binding.attemptId},data:{status:"released",released_at:new Date()}});
  const job=await db.videoJob.update({where:{id},data:{status:"failed",lease_owner:null,lease_until:null,error:"single_call_output_quality_failed",data:failed as unknown as Prisma.InputJsonValue}});
  await db.$transaction(tx=>writeVideoSettlement(tx,job,null));
  const approval={jobId:id,taskId:binding.taskId!,sourceSha256:"c".repeat(64),sourceSizeBytes:1000,operationId:`offline-recovery:${id}`};
  const identity=recoveryIdentity(job,approval);
  const sourceIdentity=candidateSourceIdentity(identity,{sha256:approval.sourceSha256,duration:6.583333,width:832,height:1440});
  const receipt={key:candidateKey(identity),identityDigest:candidateIdentityDigest(identity),sha256:"d".repeat(64),sizeBytes:1200,duration:6.584,width:720,height:1280,
    source:{key:candidateKey(sourceIdentity),identityDigest:candidateIdentityDigest(sourceIdentity),sha256:approval.sourceSha256,sizeBytes:1000,duration:6.583333,width:832,height:1440}};
  return {job,approval,receipt,binding};
}
import { recoveryIdentity, restoreQualityOutput } from "../operations/recover-quality-output";
import { writeVideoSettlement } from "../../lib/video-calls/settlement";
import { candidateSourceIdentity } from "../../lib/video/backend-runtime/collector";
import { singleCallDeliveryKey } from "../../lib/video/direct/delivery";
test("授权存量质量恢复：幂等/并发/历史证据/零计费/原名额和事务回滚",{timeout:180000},async t=>{
 const pg=await startDirectPostgres(),db=pg.db;
 try {
  await t.test("并发恢复一次，重复复用，不改账本和名额，保留旧拒收",async()=>{
   const f=await seed(db,true),beforeSettlement=await db.videoCallSettlement.findUniqueOrThrow({where:{video_job_id:f.job.id}});
   const beforePermit=await db.videoPermit.findUniqueOrThrow({where:{attempt_id:f.binding.attemptId}});
   const out=await Promise.all([0,1].map(()=>restoreQualityOutput(db,f.job,f.approval,async()=>f.receipt)));
   assert.equal(out.filter(v=>!v.reused).length,1);assert.equal(out.filter(v=>v.reused).length,1);
   const after=await db.videoJob.findUniqueOrThrow({where:{id:f.job.id}});
   assert.equal(after.status,"completed");assert.ok(singleCallDeliveryKey(after));
   assert.deepEqual((after.data as any).directOutputRejection,(f.job.data as any).directOutputRejection);
   assert.deepEqual(await db.videoCallSettlement.findUnique({where:{video_job_id:f.job.id}}),beforeSettlement);
   assert.deepEqual(await db.videoPermit.findUnique({where:{attempt_id:f.binding.attemptId}}),beforePermit);
   assert.equal(await db.creditTransaction.count({where:{user_id:f.job.user_id}}),0);
   assert.equal(await db.videoAccountAudit.count({where:{account_id:f.binding.accountId}}),1);
  });
  for(const invalid of ["sha","stale","permit","billing","attempt","version","time","route","replay","audit"] as const)await t.test(`拒绝或完整回滚：${invalid}`,async()=>{
   const f=await seed(db,true);
   if(invalid==="sha")f.receipt.source.sha256="e".repeat(64);
   if(invalid==="stale")await db.videoJob.update({where:{id:f.job.id},data:{revision:{increment:1}}});
   if(invalid==="permit")await db.videoPermit.update({where:{attempt_id:f.binding.attemptId},data:{status:"active"}});
   if(invalid==="billing")await db.videoCallSettlement.update({where:{video_job_id:f.job.id},data:{state:"unknown",charged:null,refunded:null,billing_mode:null}});
   if(["attempt","version","time","route"].includes(invalid)){
    const data=videoData(structuredClone(f.job.data));
    if(invalid==="attempt")data.directBinding!.attemptId="other:0:0";
    if(invalid==="version")(data.directBinding as any).version=2;
    if(invalid==="time")data.directBinding!.intentAt="2026-10-28T00:00:00.000Z";
    if(invalid==="route")data.backendId="other-route";
    f.job=await db.videoJob.update({where:{id:f.job.id},data:{data:data as unknown as Prisma.InputJsonValue}});
   }
   if(invalid==="replay"){
    await restoreQualityOutput(db,f.job,f.approval,async()=>f.receipt);
    const data=videoData((await db.videoJob.findUniqueOrThrow({where:{id:f.job.id}})).data);data.outputSha256="f".repeat(64);
    await db.videoJob.update({where:{id:f.job.id},data:{data:data as unknown as Prisma.InputJsonValue}});
   }
   if(invalid==="audit")await db.$executeRawUnsafe(`CREATE FUNCTION reject_recovery_audit() RETURNS trigger AS $$ BEGIN RAISE EXCEPTION 'offline audit failure'; END; $$ LANGUAGE plpgsql`);
   if(invalid==="audit")await db.$executeRawUnsafe(`CREATE TRIGGER reject_recovery_audit BEFORE INSERT ON "VideoAccountAudit" FOR EACH ROW EXECUTE FUNCTION reject_recovery_audit()`);
   await assert.rejects(restoreQualityOutput(db,f.job,f.approval,async()=>f.receipt));
   assert.equal((await db.videoJob.findUniqueOrThrow({where:{id:f.job.id}})).status,invalid==="replay"?"completed":"failed");
   assert.equal(await db.videoAccountAudit.count({where:{account_id:f.binding.accountId}}),invalid==="replay"?1:0);
   if(invalid==="audit")await db.$executeRawUnsafe(`DROP TRIGGER reject_recovery_audit ON "VideoAccountAudit"`);
  });
 }finally{await pg.close();}
});
