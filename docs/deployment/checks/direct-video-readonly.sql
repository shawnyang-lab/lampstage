-- 仅供既有授权数据库通道；不含连接信息。psql -X，禁止用户启动文件。
\set ON_ERROR_STOP on
\pset pager off
BEGIN TRANSACTION ISOLATION LEVEL REPEATABLE READ READ ONLY;
SET LOCAL statement_timeout = '5s';
SET LOCAL lock_timeout = '1s';
SET LOCAL idle_in_transaction_session_timeout = '15s';
SET LOCAL TIME ZONE 'UTC';
SELECT 'transaction' AS check_name, current_setting('transaction_read_only') AS read_only,
       current_setting('server_version') AS server_version, CURRENT_TIMESTAMP AS captured_at;

-- 这里只检查本SQL所用列，并非候选应用的完整schema验收。
-- 缺少时不执行依赖这些列的查询，更不迁移/修复。
WITH required(table_name, column_name) AS (VALUES
 ('VideoJob','id'),('VideoJob','status'),('VideoJob','phase'),('VideoJob','data'),('VideoJob','lease_until'),
 ('VideoPermit','job_id'),('VideoPermit','account_id'),('VideoPermit','status'),('VideoPermit','attempt_id'),('VideoPermit','backend_id'),('VideoPermit','segment_index'),
 ('VideoPermitAccount','id'),('VideoPermitAccount','provider'),('VideoPermitAccount','credential_ref'),
 ('VideoPermitAccount','enabled'),('VideoPermitAccount','health'),('VideoPermitAccount','max_concurrency'),
 ('VideoPermitAccount','capabilities'),('VideoPermitAccount','cooldown_until'),
 ('VideoWorker','id'),('VideoWorker','heartbeat_at'),('VideoWorker','video_ready'),('VideoWorker','detail'),
 ('_prisma_migrations','finished_at'),('_prisma_migrations','rolled_back_at')
)
SELECT NOT EXISTS (
 SELECT 1 FROM required r LEFT JOIN information_schema.columns c
 ON c.table_schema='public' AND c.table_name=r.table_name AND c.column_name=r.column_name
 WHERE c.column_name IS NULL
) AS schema_ready \gset
SELECT 'query_schema_only' AS check_name, :'schema_ready'::boolean AS passed;
\if :schema_ready
SELECT 'migration_summary' AS check_name, count(*) AS total,
 count(*) FILTER (WHERE finished_at IS NULL AND rolled_back_at IS NULL) AS unfinished,
 count(*) FILTER (WHERE rolled_back_at IS NOT NULL) AS rolled_back FROM public."_prisma_migrations";

SELECT 'job_summary' AS check_name,
 CASE WHEN data->>'backendId'='runninghub-direct:single_call:v1' THEN 'direct'
      WHEN data->>'backendId' IS NULL OR data->>'backendId' LIKE 'hypit-%' THEN 'legacy' ELSE 'other' END AS route,
 CASE WHEN status IN ('draft','queued','preparing','review','generating','assembling','attention','completed','failed','cancelled') THEN status ELSE 'other' END AS status,
 CASE WHEN phase IN ('prepare','render','reconcile','assemble') THEN phase ELSE 'other' END AS phase,
 count(*) AS total FROM public."VideoJob" GROUP BY 2,3,4 ORDER BY 2,3,4;

SELECT 'direct_risk_summary' AS check_name,
 count(*) FILTER (WHERE status NOT IN ('completed','failed','cancelled')) AS nonterminal,
 count(*) FILTER (WHERE status='attention') AS attention,
 count(*) FILTER (WHERE data#>>'{directBinding,intentAt}' IS NOT NULL AND data#>>'{directBinding,taskId}' IS NULL) AS intent_without_task,
 count(*) FILTER (WHERE data#>>'{directBinding,taskId}' IS NOT NULL AND status NOT IN ('completed','failed','cancelled')) AS existing_tasks_to_reconcile,
 count(*) FILTER (WHERE status='completed' AND data#>>'{singleCall,output,key}' IS NOT NULL) AS completed_outputs_need_compatible_reader,
 count(*) FILTER (WHERE status IN ('preparing','generating','assembling') AND (lease_until IS NULL OR lease_until < CURRENT_TIMESTAMP)) AS missing_or_expired_leases
 FROM public."VideoJob" WHERE data->>'backendId'='runninghub-direct:single_call:v1';

SELECT 'permit_summary' AS check_name,
 CASE WHEN status IN ('active','unknown','released') THEN status ELSE 'other' END AS status,
 count(*) AS total FROM public."VideoPermit" GROUP BY 2 ORDER BY 2;
SELECT 'structural_orphan_permits' AS check_name, count(*) AS total
 FROM public."VideoPermit" p LEFT JOIN public."VideoJob" j ON j.id=p.job_id
 LEFT JOIN public."VideoPermitAccount" a ON a.id=p.account_id
 WHERE p.status IN ('active','unknown') AND (j.id IS NULL OR a.id IS NULL OR j.status IN ('completed','failed','cancelled'));

SELECT 'direct_binding_mismatches' AS check_name, count(*) AS total
 FROM public."VideoPermit" p JOIN public."VideoJob" j ON j.id=p.job_id
 JOIN public."VideoPermitAccount" a ON a.id=p.account_id
 WHERE p.status IN ('active','unknown') AND j.data->>'backendId'='runninghub-direct:single_call:v1'
 AND (p.attempt_id IS DISTINCT FROM j.id||':0:0' OR p.segment_index<>0
  OR p.attempt_id IS DISTINCT FROM j.data#>>'{directBinding,attemptId}'
  OR p.account_id IS DISTINCT FROM j.data#>>'{directBinding,accountId}'
  OR p.backend_id IS DISTINCT FROM j.data#>>'{directBinding,backendId}'
  OR a.credential_ref IS DISTINCT FROM j.data#>>'{directBinding,credentialRef}'
  OR j.data#>>'{directBinding,version}' IS DISTINCT FROM '1'
  OR j.data#>>'{directBinding,inputDigest}' IS DISTINCT FROM j.data#>>'{singleCall,input_digest}');

SELECT 'account_summary' AS check_name, count(*) AS registered,
 count(*) FILTER (WHERE enabled) AS enabled,
 count(*) FILTER (WHERE enabled AND (max_concurrency<1 OR max_concurrency>5)) AS enabled_invalid_capacity,
 count(*) FILTER (WHERE credential_ref IS NULL OR credential_ref !~ '^RUNNINGHUB_API_KEY_[A-Z0-9_]+$') AS invalid_reference,
 count(*) FILTER (WHERE enabled AND 'single_call'=ANY(capabilities) AND max_concurrency BETWEEN 1 AND 5
  AND (health='ok' OR (health='cooling' AND cooldown_until<=CURRENT_TIMESTAMP))
  AND (cooldown_until IS NULL OR cooldown_until<=CURRENT_TIMESTAMP)
  AND NOT EXISTS(SELECT 1 FROM public."VideoPermit" p WHERE p.account_id=a.id AND p.status='unknown')) AS structurally_eligible_not_authenticated
 FROM public."VideoPermitAccount" a WHERE provider='runninghub';
SELECT 'duplicate_credential_references' AS check_name, count(*) AS groups
 FROM (SELECT credential_ref FROM public."VideoPermitAccount" WHERE provider='runninghub' AND credential_ref IS NOT NULL
 GROUP BY credential_ref HAVING count(*)>1) duplicates;
-- 引用名重复不等于密钥值重复；此 SQL 从不读取密钥，也不能证明认证。

SELECT 'direct_heartbeat_summary' AS check_name, video_ready,
 (heartbeat_at > CURRENT_TIMESTAMP - INTERVAL '60 seconds') AS fresh,
 CASE WHEN detail ~ '^direct-v1:[0-9a-f]{64}$' THEN right(detail,64) ELSE NULL END AS configuration_digest,
 count(*) AS workers FROM public."VideoWorker" WHERE id LIKE 'video-direct-single-call-v1-%'
 GROUP BY 2,3,4 ORDER BY 2,3,4;
\else
SELECT 'blocked_missing_schema' AS result, 'Do not migrate or infer readiness' AS action;
\endif
ROLLBACK;
