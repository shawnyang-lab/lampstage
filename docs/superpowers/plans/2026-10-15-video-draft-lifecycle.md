# Video Draft Lifecycle Implementation Plan

> For agentic workers: use the approved design below, bounded implementation ownership, and independent task review. Continue through verification and deployment; the user has already approved execution.

**Goal:** Prevent abandoned video drafts from blocking normal production, provide safe owner cancellation and automatic expiry, and expose actionable capacity information in the account page and both Expert transports.

**Architecture:** One server lifecycle service owns atomic draft creation, active admission, cancellation, expiry and summaries. The existing User row serializes per-account capacity changes; revision/status checks protect against prepare and old-worker races. Browser session and Bearer routes share that service. A bounded periodic worker sweep and write-side opportunistic expiry provide automatic cleanup without deleting media.

**Tech Stack:** Next.js 14, TypeScript, Prisma/PostgreSQL, React, existing Node worker and WorkBuddy HTTP/stdio tools.

## Approved design and boundaries

The user approved execution after discussing that 10 is simultaneous unfinished capacity, not a daily production limit. This plan implements cancellation, expiry, separated counts and recovery visibility. It does not introduce automatic paid submission, oldest-job eviction, media deletion, a new paid queue scheduler, or a new credential flow. Existing API-key fixes remain intact.

- Active limit remains 10. Draft limit is separately 10. A completed/failed/cancelled record consumes neither capacity.
- Active means every status except `draft`, `completed`, `failed`, `cancelled`; unfamiliar statuses remain counted conservatively. Known active statuses are queued/preparing/review/generating/assembling/attention.
- Every draft expires at creation plus 86,400 seconds. Reading a list or heartbeat does not extend that time. There is currently no remote draft-edit endpoint; a future edit feature must define its own retention semantics.
- Expiry uses `cancelled` with reason `draft_expired`; owner cancellation uses the same terminal status with reason `user_cancelled`. Input and audit data remain available.
- Never-started proof is fail-closed: owner, draft, revision 0, initial phase exactly `prepare` (both existing create surfaces use the schema default), both lease fields null, well-formed raw initial data, imageCalls exactly 0, and no evidence of preparation/payment/results. Any permit row, including a released permit, blocks cancellation.
- Planned six-reference segments with attempt 0 are valid draft content. Nonempty segments alone are not evidence of execution.
- Reject cancellation on malformed/unknown raw data, snapshots/generated media, progress, consent, attempts/history, submission intents, provider/build IDs, or output metadata. Do not normalize questionable JSON with `videoData()` before this check.
- A cancelled task cannot be prepared again. Returning a non-draft 200 must not disguise cancelled as accepted preparation.
- Cloud draft release is not media byte reclamation. No COS or local media is deleted by this feature.
- Existing create→prepare is preserved. Expert keeps planning locally, creates only after explicit submission, stores the returned ID, and reuses it. An uncertain create result stops automatic retries and uses list/status recovery; this release does not claim server create-idempotency support.

## Frozen public contract v1

New routes:

| Method | Bearer API | Session API |
| --- | --- | --- |
| GET | `/api/v1/account/usage` | usage included in the list response |
| GET | `/api/v1/video-jobs` | `/api/account/video-jobs` |
| POST | `/api/v1/video-jobs/:id/cancel` | `/api/account/video-jobs/:id/cancel` |

Session management requires login and ownership, not video beta eligibility. Session mutations validate same-origin requests. All responses are no-store; list/usage GETs do not mutate job status. Bearer authentication can retain its existing last-used audit update.

GET list accepts `status=all|draft|active|history` (default all), `limit` integer 1–50 (default 20), and an opaque cursor. Stable order is created_at descending then id descending; pagination and all filters retain owner isolation. Invalid filter/cursor is 400. The counts cover the entire account, not just the current page.

Usage shape (this same object is named `usage` in both usage and list responses):

```ts
type VideoJobUsage = {
  observed_at: string;
  active: {
    count: number; limit: number; remaining: number;
    counted_statuses: string[]; includes_unknown_statuses: true;
  };
  drafts: { count: number; limit: number; remaining: number; ttl_seconds: number };
  terminal_statuses: string[];
};
```

List and item shape:

```ts
type VideoJobSummary = {
  id: string; title: string; status: string; stage: string; revision: number;
  created_at: string; updated_at: string; progress_updated_at: string | null;
  counts_toward_limit: boolean;
  quota_bucket: 'draft' | 'active' | null;
  can_cancel: boolean;
  cancel_blocked_reason: string | null;
  draft_expires_at: string | null;
  cancelled_at: string | null;
  cancellation_reason: 'user_cancelled' | 'draft_expired' | null;
};
type VideoJobList = { jobs: VideoJobSummary[]; next_cursor: string | null; usage: VideoJobUsage };
type VideoJobUsageResponse = { usage: VideoJobUsage };
type VideoJobCancelResponse = { id: string; status: 'cancelled'; revision: number; job: VideoJobSummary; usage: VideoJobUsage };
```

`counts_toward_limit` means the active limit only; `quota_bucket` removes ambiguity for drafts. Summary fields contain no provider receipts, storage paths, credentials or signed media URLs. `progress_updated_at` comes from saved business progress, not updated_at lease heartbeats. `draft_expires_at` is only presented as an automatic expiry promise when the eligibility guard permits expiry; protected draft records have a blocked reason instead.

Cancellation has no required body. Repeating owner cancellation of an already-cancelled record succeeds with 200 and the original audit timestamp. Missing/foreign ID returns 404. Unsafe or non-draft cancellation returns 409 `video_job_not_cancellable` with stable `reason`, safe `message` and current summary. Cancelled prepare returns 409 `video_job_cancelled`; a newly expired prepare request returns the same terminal result, never queues it.

Quota errors are HTTP 429:

```ts
type VideoQuotaError = {
  error: 'video_draft_limit_reached' | 'video_job_limit_reached';
  scope: 'account'; quota_bucket: 'draft' | 'active';
  limit: number; count: number; remaining: number; retryable: false;
  message: string; usage: VideoJobUsage;
  actions: ('list_video_jobs' | 'cancel_video_job' | 'continue_existing_job')[];
};
```

Draft-full actions may include safe cancellation. Active-full actions must not imply that cancelling a draft releases active capacity. Structural quota errors have no invented Retry-After or repeated-POST recommendation.

MCP adds `get_account_usage {}`, `list_video_jobs {status?,limit?,cursor?}`, and `cancel_video_job {job_id}`. Remote and stdio retain the safe structured quota/cancellation body through their error handling; no raw upstream diagnostic or authorization value is echoed. The public capabilities catalog advertises lifecycle version 1, the endpoints, draft TTL and the independent limits. Provider concurrency remains separate and unchanged.

Discovery is fixed at `capabilities[id=video.replicate].lifecycle`: `{version:1,draft_limit:10,active_limit:10,draft_ttl_seconds:86400,cancellation:'never_started_drafts',terminal_statuses:['completed','failed','cancelled']}`. Values come from the service's actual constants. The top-level endpoint map adds `account_usage:'/api/v1/account/usage'` and `video_cancel:'/api/v1/video-jobs/:id/cancel'`; existing `video_jobs` now supports GET as well as POST.

## Ownership and file boundaries

| Task | Owner | Files |
| --- | --- | --- |
| Server service, routes, MCP, worker | 腾讯云部署 | new `apps/web/lib/video/job-lifecycle.ts`, `job-quota.ts` as useful; existing `types.ts`, `http.ts`, `repository.ts` only where needed; API create/prepare routes; new management routes; `apps/web/lib/mcp-tools.ts`; public capabilities; `apps/web/scripts/video-worker.ts`; matching backend tests |
| Account task management | 网页设计 | `apps/web/app/account/page.tsx`; new `apps/web/components/account/VideoJobManager.tsx`; necessary UI-only fixture/tests; existing `app/video-workspace/page.tsx` only for cancelled display/poll handling if needed |
| Expert transport and guidance | Expert | `workbuddy-expert/**`, corresponding root `scripts/tests/video-*-expert.test.mjs` / bridge tests; release package generation |
| Contract, acceptance, deployment coordination | 项目统筹 | this plan, implementation reports, independent audits; no simultaneous edits to delegated files |

Each owner records a before snapshot for already-dirty files and reports only their new delta. Preserve the shared project's existing uncommitted implementation and the API-key patch. Do not reset the checkout or create a clean worktree that omits those changes. File ownership is the isolation boundary for the already-authorized existing conversations.

## Task 1 — safe lifecycle and atomic quota

- [x] Write red tests for raw-data eligibility: ordinary six-reference plan is allowed; malformed data, revision>0, leases, consent, generated keys, intent/history/permit evidence are rejected.
- [x] Test the 24-hour boundary using an injected clock; only eligible expired drafts become cancelled, with original data retained.
- [x] Implement shared per-user transaction lock using parameterized SQL, e.g.:

```ts
await tx.$queryRaw`SELECT id FROM "User" WHERE id = ${userId} FOR UPDATE`;
```

- [x] Both create surfaces perform eligibility cleanup, draft count and create under that lock. Both prepare surfaces perform target expiry check, active count and draft→queued CAS under the same lock. Keep network/worker readiness checks outside transactions.
- [x] Return a structured quota denial from inside a transaction, and map it to HTTP after commit; a denial must not roll back successful expiry cleanup.
- [x] Both expiry and cancellation CAS include owner, observed revision, status=draft and null lease fields. Only expiry additionally checks created_at against cutoff. Repeating cancellation preserves its timestamp.
- [x] Add real isolated PostgreSQL tests, with independent clients, for 11 concurrent creates, two preparations competing for one slot, prepare/cancel/expiry racing, and account isolation. Assert behavior, not source text:

```ts
assert.equal(await countDrafts(userId), 10);
assert.equal(admissionResults.filter(r => r.accepted).length, 1);
assert.equal(await countActive(userId), 10);
assert.ok(['queued', 'cancelled'].includes(await readFinalStatus(jobId)));
```

- [x] Cover the user's exact throughput scenario: an account with more than 10 completed videos can still create and prepare new work if its current draft/active capacity allows it. With active=10, creating a draft may succeed but prepare must return the active quota error; cancelling another draft must not claim to release an active slot.

- [x] Keep actual production credentials and databases out of fixtures; reuse the existing embedded PostgreSQL harness pattern with a private loopback port and temporary test-only credentials.

## Task 2 — management endpoints, errors and automatic expiry

- [x] Add the exact routes/types above and shared summary generation. Test no-login, foreign ID, pagination, counts independent of page size, filters, 429 payloads and cancelled prepare behavior.
- [x] Add the same three MCP tools and safe structured errors. Verify public remote MCP and the direct HTTP surface return matching quota semantics.
- [x] Add a bounded periodic sweep (target 60-second interval) to the worker. It must not overlap itself, must have a deterministic scan cursor, and must progress past protected older drafts. It runs independently of paid generation and does not call claimJob or clear permits.
- [x] Test sweep pagination/starvation and write-side expiry fallback when periodic work is unavailable. Summary GET remains read-only.
- [x] Advertise the lifecycle contract in capabilities without claiming storage cleanup or automatic retries.

## Task 3 — account UI

- [x] Build the task manager as a component alongside existing key management, preserving the just-released key behavior.
- [x] Display independent draft and active usage; list filter, pagination, status, business progress time, expiry/cancellation reason, job ID and server-provided cancellation eligibility.
- [x] Use the existing accessible Dialog for cancellation; on success reload the current list and account totals. Disable duplicate submissions; handle 401, 409 state changes, 429 and network uncertainty visibly.
- [x] Explain that limits are simultaneous counts, not daily totals. Do not label completed videos as drafts or suggest cancelling a draft frees active capacity.
- [x] Continue existing work by copying its job ID to Expert. Do not invent `/videos/:id`; `/video-workspace` currently redirects to `/developers`, so it is not a task-detail/recovery link. Do not rebuild that retired workspace in this change.
- [x] Validate with mocked APIs and fixture credentials; cover mobile/desktop, Chinese/English and keyboard cancellation. No real job cancellation is used to test UI.

## Task 4 — Expert

- [x] Add the frozen tools to both advertised bridge schemas and dispatch. Preserve structured quota/cancellation errors with bounded safe fields.
- [x] Update guidance: save/edit local project first; explicit submission creates one task; persist/reuse ID; query usage/list for quota; cancel only user-selected or explicitly authorized disposable drafts.
- [x] Never automatically cancel the oldest task or retry create after uncertain response. Recover by listing/querying; do not claim idempotency or draft editing APIs that this release does not provide.
- [x] Tests assert no repeated POST on quota/error, safe error shape, tool transport parity and no credentials in error output.
- [x] Build a new version after 0.4.0, validate archive/source file hashes, and supply the exact download artifact to deployment. Credentials stay in the supported native configuration, never chat or packages.

## Task 5 — integration, acceptance and release

- [x] Independently review backend races/eligibility, UI behavior and Expert contract compliance; fix material findings and retest only affected behavior.
- [x] Run final `npm.cmd run typecheck`, targeted lifecycle/database/bridge tests, existing `npm.cmd run video:test`, and production builds appropriate to changed services. Count optional skips accurately; mandatory new quota race tests must actually run.
- [x] Compare all release files against the last running web/worker/source baseline; release a precise manifest that includes only intended deltas plus the new Expert package. No dependency/schema migration is expected; justify any required addition before adding it.
- [x] Check current worker leases/queued work and disk space before a worker restart. Preserve generation/maintenance settings; do not accidentally enable paid work. If a worker is busy, use the existing safe operational boundary instead of aborting an unknown paid submission.
- [x] Deploy compatible web and worker versions with old images and source backups. Validate public page/assets, authenticated read-only lifecycle results without exposing keys, worker heartbeat, expiry schedule and unchanged paid permit policy.
- [x] For existing production drafts, first record a dry-run eligible count and reasons. Automatic 24-hour expiry may act only through the new guard; do not manually sweep recent drafts or prior paid/attention work. No media deletion.
- [x] Update the implementation/deployment records with actual enabled behavior, test results, before/after counts and remaining limitations. The user receives the current workflow and account link.

## Decisions and progress ledger

- Ruling: the approved scope is safe draft lifecycle and capacity recovery; broader media lifecycle/billing quotas, input normalization and request-idempotency from the earlier assessment remain separate work. This avoids implying media bytes are reclaimed when a draft is cancelled.
- Ruling: reuse the existing shared working directory and assigned conversations with exclusive files because it contains the deployed-but-uncommitted baseline; a fresh HEAD worktree would lose required current behavior. Take per-file snapshots before editing.
- Ruling: the prior discussion and user's explicit “执行调整” authorize implementation and verified production rollout; do not reopen design approval between tasks.
- Interface review: server produces the frozen summary/usage/errors; UI and Expert consume only those fields. Neither edits server files. Deployment is the sole production writer.
- Safety review completed before coding: native audit used actual spawn parameters `gpt-6-astra`, `high`, `fork_turns=none`; raw JSON normalization, transaction rollback-on-denial and six-reference planned segments were incorporated above.
- Implementation dispatch: server, UI and Expert owners have received this frozen contract and are proceeding independently in their assigned files.

- Local acceptance (17:48 Asia/Shanghai): 185 video/provider tests passed, 1 existing Windows-specific skip; all 3 new PostgreSQL groups actually ran. UI 24 task + 14 key tests passed; Expert 31 tests included in the video total. Production build and coordinator typecheck passed.
- Release preflight (09:47:47 UTC): 6 drafts, 4 active, 1 completed; no queued/running/leased jobs or permits. No draft reached 24 hours, so expiry dry-run eligible count is 0. The 29-file manifest and preserved API-key patch are accepted; web/worker production rollout authorized, verification pending.

- Production accepted (18:03 Asia/Shanghai): web and worker switched at 17:59:28 to sha256:36cc8da8b0c9652bfe6dec2f87e36a01a9acaad7bba56d8e214ac1fec32e911f. Public account/health/capabilities verified independently; source and account chunk hashes match. Worker observed 252 seconds without restart or expiry/heartbeat/queue errors. Deployed service read-only calls report drafts 6/10, active 4/10; task counts unchanged. No existing Bearer credential was identified, so authenticated production HTTP checks were not run and no test key/session was created.

- Final documentation accepted: docs/deployment/2026-10-15-video-draft-lifecycle.md and its manifest record the 29-file release, previous images/source, production read-only results, limitations and rollback. The earlier capacity/assessment documents now link to the deployed lifecycle behavior while keeping media cleanup and request-idempotency explicitly pending.
