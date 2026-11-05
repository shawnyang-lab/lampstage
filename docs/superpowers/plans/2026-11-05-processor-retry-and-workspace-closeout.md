# Processor Retry and Workspace Closeout Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Prove and repair the real `claimJob → processDirectSingleCall → directAttempts.nextAttemptAt` recovery across worker PIDs, refresh the approved offline candidate input, and selectively close the remaining C0/C5 workspace work without touching production or private artifacts.

**Architecture:** Keep retry state in the existing `VideoJob.data.directAttempts` JSON and reuse the production `claimJob` lease/CAS path. A test-only child worker will construct a synthetic backend from persisted job state, claim through the real queue, execute `processDirectSingleCall`, emit PID/timestamp/state evidence, and exit; no provider or network call is used. Workspace disposition will be generated from path/SHA metadata only, with sensitive and media paths retained locally.

**Tech Stack:** TypeScript, Node test runner, `tsx`, Prisma, isolated embedded PostgreSQL, PowerShell/Python SHA and manifest checks.

---

### Task 1: Reproduce the real cross-process processor path

**Files:**
- Modify: `apps/web/scripts/tests/helpers/retry-worker-child.ts`
- Modify: `apps/web/scripts/tests/retry-v2-postgres.test.ts`
- Create: `.codex-tmp/opencode-rework-20261104/processor-retry-20261105/` evidence files

- [ ] **Step 1: Add one failing child-worker mode** that calls `claimJob`, builds only a synthetic runtime, runs `processDirectSingleCall`, and prints `{pid, startedAt, claimed, result, job}`.
- [ ] **Step 2: Add the parent assertion** that child 1 schedules `nextAttemptAt` through the processor and child 2 claims/processes the persisted retry after the test clock reaches the durable deadline.
- [ ] **Step 3: Run the focused test** and preserve the first failure, including the exact phase, revision, lease owner, directAttempts digest, and error if the current implementation returns `direct_state_conflict`.

### Task 2: Repair only the confirmed state/lease defect

**Files:**
- Modify only the directly implicated file under `apps/web/lib/video/direct/` or `apps/web/lib/video/repository.ts`
- Test: `apps/web/scripts/tests/retry-v2-postgres.test.ts`

- [ ] **Step 1: Write the minimal regression assertion for the confirmed mismatch.**
- [ ] **Step 2: Make one minimal implementation change preserving unknown/no-retry/completed-download protections and the existing 30/120-second policy.**
- [ ] **Step 3: Run the focused regression and existing retry PG suite; do not weaken assertions or add a bypass around `direct_state_conflict`.**

### Task 3: Refresh candidate input and affected offline checks

**Files:**
- Modify only the approved candidate input/manifest files identified by the current formal policy
- Create: `.codex-tmp/opencode-rework-20261104/processor-retry-20261105/manifest-check.json`
- Create/update: a current execution report, without editing the orchestrator acceptance report

- [ ] **Step 1: Recompute the seven-file/current source manifest from actual files and record every SHA.**
- [ ] **Step 2: Validate path safety, policy scope, and candidate/source consistency from an independent directory.**
- [ ] **Step 3: Run only affected formal/type/retry/video checks and record command, timestamp, exit code, and source SHA.**

### Task 4: Correct C0 ordinary backup exclusion

**Files:**
- Create: a new ordinary recovery-copy manifest and verification log under `.codex-tmp/opencode-rework-20261104/processor-retry-20261105/`
- Do not modify or delete the existing restricted copy or private source files

- [ ] **Step 1: Enumerate paths and aliases without reading sensitive file contents.**
- [ ] **Step 2: Create a new copy excluding budget/authorization, credentials, env, private authorization, ledger, and memory aliases.**
- [ ] **Step 3: Verify allowed file count, size, and SHA against the source and record the excluded-path reason.**

### Task 5: Selectively disposition C5 and hand off

**Files:**
- Create: current per-path disposition report under `docs/opencode/2026-11-05/`
- Selectively stage/commit only reviewed governance/runtime/test closure files
- Keep media, private authorization, budget state, caches, and reproducible logs local with explicit recovery paths

- [ ] **Step 1: Refresh the tracked/ignored path inventory and attach source/role/SHA/status for every current path.**
- [ ] **Step 2: Commit only the approved closure group using explicit paths; never use `git add .` and never delete unknown artifacts.**
- [ ] **Step 3: Run `git diff --check`, focused tests, and final status/hash checks; write the unique next action and all unfinished items.**
