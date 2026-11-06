# Local Closeout, Processor Recovery, and Candidate-only Follow-up Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Complete the remaining local-only processor, C0/C5, and approved candidate-only closeout work with reproducible evidence while preserving the production and private-artifact boundaries.

**Architecture:** Start with a read-only workspace snapshot and focused regression. Reuse the already-proven `claimJob → processDirectSingleCall → synthetic backend → directAttempts.nextAttemptAt` path unless a fresh isolated run fails. Reconcile C0/C5 from path, source, byte count, and SHA metadata, then audit the existing approved-policy candidate output without deploying or changing the production policy.

**Tech Stack:** TypeScript, Node `node:test`, `tsx`, Prisma with isolated embedded PostgreSQL, Python 3.14 SHA/manifest checks, PowerShell Git/status capture, JSON/Markdown evidence.

---

## Fixed boundaries for every task

- Work only in `C:/Users/boss0/Desktop/05-项目文件夹/网站制作/lamp-saas-mvp-next` on `codex/opencode-longrun-20261104`.
- Do not modify `infra/tencent/formal-input-policy.json`.
- Do not create `apps/web/app/api/v1/video-calls/[id]/output/route.ts`.
- Do not modify Prisma schema/migrations, production data/configuration, Token rules, MCP/connection configuration, or permissions.
- Do not call a real provider, upload/submit/generate, deploy, install over WorkBuddy, push, merge, reset, clean, or delete unknown artifacts.
- Do not read or copy secret/env/private authorization/budget/ledger/memory/media contents; sensitive paths are recorded by path and status only.
- Never use `git add .`; every staged path must be listed and reviewed before commit.
- C3 connection-budget failure is evidence only; do not close processes or change connections.

## File map and responsibilities

| Path | Responsibility in this plan |
|---|---|
| `.codex-tmp/opencode-rework-20261104/processor-retry-20261106/` | New timestamped command logs, status snapshots, SHA ledgers, and recovery checkpoint; ignored/local only |
| `apps/web/scripts/tests/retry-v2-postgres.test.ts` | Existing focused retry/processor regression; modify only if a fresh failure proves a missing assertion or test defect |
| `apps/web/scripts/tests/helpers/retry-processor-worker-child.ts` | Existing real child-worker harness; modify only if the fresh failure is in the harness rather than production behavior |
| `apps/web/lib/video/direct/processor.ts`, `store.ts`, `attempts.ts`, `failure.ts`, `repository.ts` | Read-only diagnosis first; at most one directly implicated production file changes only after a reproducible fresh regression |
| `.codex-tmp/opencode-rework-20261104/c0-ordinary-recovery-20261105/` | Existing 1599-file ordinary C0 copy; verify, do not rebuild over it or delete the original 1600-file copy |
| `docs/opencode/2026-11-05/C5-DISPOSITION-20261105.json` and `.md` | Historical C5 record; preserve original facts and do not rewrite its historical HEAD |
| `docs/opencode/2026-11-06/C5-CLOSEOUT-DELTA-20261106.json` and `.md` | Current C5 delta against execution-start HEAD `7586db2`; per-path outcome, source, SHA/status, recovery path, and exact reason |
| `docs/opencode/2026-11-06/LOCAL-CLOSEOUT-20261106.md` | Current execution report, verification matrix, stop conditions, commits, and unique next action |
| `.codex-tmp/opencode-rework-20261104/d4-formal-source-20261105/` and `d4-formal-output-20261105/` | Existing approved candidate-only input/output; audit only, never deploy or mutate |
| `docs/superpowers/specs/2026-11-06-local-closeout-processor-c0-c5-candidate-design.md` | Approved design, committed as `7586db2`; do not rewrite during execution |

## Task 1: Save a new local baseline and checkpoint

**Files:**
- Create: `.codex-tmp/opencode-rework-20261104/processor-retry-20261106/`
- Create: `baseline-status.json`, `baseline-status.txt`, `baseline-tracked-diff.txt`, `baseline-untracked.txt`, `baseline-ignored.txt`, `checkpoint.json`

- [ ] **Step 1: Capture branch, HEAD, index state, and status without changing the index.**

Run from the repository root:

```powershell
$log = '.codex-tmp/opencode-rework-20261104/processor-retry-20261106'
New-Item -ItemType Directory -Force -Path $log | Out-Null
git status --short --branch | Set-Content "$log/baseline-status.txt" -Encoding utf8
git diff --name-status | Set-Content "$log/baseline-tracked-diff.txt" -Encoding utf8
git ls-files --others --exclude-standard | Set-Content "$log/baseline-untracked.txt" -Encoding utf8
git ls-files --others --ignored --exclude-standard | Set-Content "$log/baseline-ignored.txt" -Encoding utf8
git branch --show-current
git rev-parse HEAD
```

Expected: branch `codex/opencode-longrun-20261104`; no staged paths added by this task; existing modifications and unknown paths remain listed.

- [ ] **Step 2: Record non-secret policy and candidate fingerprints.**

Run:

```powershell
C:/Python314/python.exe -X utf8 -B -c "import hashlib,json; from pathlib import Path; r=Path('.'); p=r/'infra/tencent/formal-input-policy.json'; l=r/'.codex-tmp/opencode-rework-20261104/d4-formal-input-ledger-20261105.json'; print(json.dumps({'head':__import__('subprocess').check_output(['git','rev-parse','HEAD'],text=True).strip(),'branch':__import__('subprocess').check_output(['git','branch','--show-current'],text=True).strip(),'workingTreePolicySha256':hashlib.sha256(p.read_bytes()).hexdigest(),'ledgerSha256':hashlib.sha256(l.read_bytes()).hexdigest()},ensure_ascii=False))"
```

Expected: working-tree policy SHA remains `ce9494555d7db6db3b0be91bf246871f302661f24caf203f0a7ab88d203cc798`.

- [ ] **Step 3: Write the checkpoint before testing.**

`checkpoint.json` must contain the UTC/local timestamp, branch, HEAD, allowed write paths, explicit prohibited actions, and the next step `processor-focused-regression`. It must not contain environment values or secret contents.

## Task 2: Re-run the existing processor recovery path before editing code

**Files:**
- Read: `apps/web/lib/video/direct/processor.ts`, `store.ts`, `attempts.ts`, `failure.ts`, `apps/web/lib/video/repository.ts`
- Read: `apps/web/scripts/tests/retry-v2-postgres.test.ts`, `apps/web/scripts/tests/helpers/retry-processor-worker-child.ts`, `apps/web/scripts/tests/helpers/direct-postgres.ts`
- Create: `processor-retry-20261106/retry-regression.log`, `retry-regression-command.json`, `true-processor-recovery-20261106.json`

- [ ] **Step 1: Verify the fixture command and the production target path are unchanged.**

Confirm the test still imports `startDirectPostgres`, starts a separate child worker for the processor path, and calls `processDirectSingleCall`. Confirm the child path does not call a real provider and the task ID fixture is numeric. Record file SHA values in `source-fingerprints.json`.

- [ ] **Step 2: Run the focused isolated regression with the required fixture flags.**

From `apps/web` in one PowerShell process:

```powershell
$env:ADMIN_RELEASE_FIXTURE_SCHEMA = '1'
$env:ADMIN_RELEASE_FIXTURE_POOL = '1'
npx.cmd tsx --test scripts/tests/retry-v2-postgres.test.ts 2>&1 | Tee-Object ..\..\.codex-tmp\opencode-rework-20261104\processor-retry-20261106\retry-regression.log
$exit = $LASTEXITCODE
```

Expected: exit `0`, `# tests 12`, `# pass 12`, `# fail 0`, `# skipped 0`. The fixture flags are process-local and must not be written to any environment file.

- [ ] **Step 3: Verify the durable recovery evidence, not only the TAP count.**

Read the newly written or existing recovery JSON and assert:

```text
child 1 PID != child 2 PID
child 1 persisted current=1 and status=queued/phase=render
child 2 claimed after nextAttemptAt and persisted current=2
first delay is approximately 30 seconds
second delay is approximately 120 seconds
task/provider IDs remain the synthetic numeric fixture identity
no real provider call, refund, or production write occurred
```

Write the normalized result to `true-processor-recovery-20261106.json` with PIDs, timestamps, revision, lease owner, `nextAttemptAt`, and exit codes. Do not copy command lines containing credentials.

- [ ] **Step 4: Record the no-code-change result when the regression passes.**

If Steps 2–3 pass, do not edit `apps/web/lib/video/direct/*.ts` or the repository. Mark processor recovery `DONE: local evidence refreshed`, retain the previous implementation unchanged, and proceed to Task 3.

## Task 2B: Only if Task 2 fails, diagnose and make one minimal processor fix

Execute this task only when Task 2 produces a fresh, reproducible failure in the real processor path.

- [ ] **Step 1: Preserve the complete first failure before editing.**

Record the exact failing phase, PID, job revision, lease owner, `directAttempts` digest, task ID, error, and database state in `processor-first-failure.json`. Do not rerun with altered assertions before this record exists.

- [ ] **Step 2: Trace the failure backward through the target path.**

Compare the failing value against the guards in `store.ts` (`direct_state_conflict`, CAS/revision/lease checks), `attempts.ts` (`nextAttemptAt`/policy checks), `processor.ts` (status transitions), and `repository.ts` (claim/lease). Identify one exact mismatched precondition and name one directly implicated file.

- [ ] **Step 3: Add or tighten one regression assertion before implementation.**

The assertion must exercise the same two-process path and fail for the captured mismatch. It must not weaken `unknown`, `read_error`, completed-download, CAS, lease, or billing protections.

- [ ] **Step 4: Change only the directly implicated implementation file.**

The permitted production edit is one of `apps/web/lib/video/direct/processor.ts`, `store.ts`, `attempts.ts`, `failure.ts`, or `apps/web/lib/video/repository.ts`, selected from the trace in Step 2. Do not change schema, migrations, policy, account limits, or retry counts.

- [ ] **Step 5: Re-run the focused regression and compare the protection matrix.**

Run the exact Task 2 command again. Expected: 12/12 pass and the captured state conflict is gone without changing unknown/no-retry/completed-download behavior. If the same failure remains, stop after one fix attempt and record the new evidence; do not stack speculative fixes.

## Task 3: Reconcile the C0 ordinary recovery copy

**Files:**
- Read: `.codex-tmp/opencode-rework-20261104/c0-recovery/`
- Read: `.codex-tmp/opencode-rework-20261104/c0-ordinary-recovery-20261105/`
- Create: `c0-verification-20261106.json`, `c0-verification-20261106.log`

- [ ] **Step 1: Enumerate only relative paths and aliases.**

Use the existing C0 source manifest and ordinary-copy manifest. Do not open `human-budget-authorization.json` or any credential/env/budget/ledger/memory file. Confirm that the ordinary copy excludes exactly:

```text
workbuddy-expert/projects/kids-clothing-source-visible-test-20261103/evidence/human-budget-authorization.json
```

- [ ] **Step 2: Verify ordinary-copy count and per-file bytes/SHA.**

Run the existing verification entry point if present; otherwise use a Python script that reads only allowed files and compares source/copy `relative_path`, `size`, and SHA256. Expected: source ordinary set `1599`, excluded set `1`, `copyOk=true`, no missing allowed file, no extra copied private path.

- [ ] **Step 3: Preserve both recovery locations.**

Record the original 1600-file copy and the corrected 1599-file copy in the JSON result. Do not delete, overwrite, upload, or add either copy to Git.

## Task 4: Refresh C5 current delta without rewriting the historical report

**Files:**
- Read: `docs/opencode/2026-11-05/C5-DISPOSITION-20261105.json`
- Read: `docs/opencode/2026-11-05/C5-DISPOSITION-20261105.md`
- Create: `docs/opencode/2026-11-06/C5-CLOSEOUT-DELTA-20261106.json`
- Create: `docs/opencode/2026-11-06/C5-CLOSEOUT-DELTA-20261106.md`

- [ ] **Step 1: Recompute current path inventory and counts.**

Capture `git status --short`, `git diff --name-status`, `git ls-files --others --exclude-standard`, and the required ignored-path list without reading private contents. Record current branch/HEAD `7586db2` (the execution-start HEAD including the committed design document) and compare it to the historical C5 JSON HEAD `d701230`.

- [ ] **Step 2: Recalculate per-entry state from the existing C5 records.**

For each of the 176 historical entries, write a delta record with these exact fields: `path`, `priorOutcome`, `currentExists`, `currentSha256`, `currentBytes`, `currentGitState`, `finalOutcome`, `recoveryPath`, and `reason`. Use only these `currentGitState` values: `tracked-modified`, `tracked-clean`, `untracked`, `ignored`, or `missing`. Use only these `finalOutcome` values: `selected_closure`, `local_candidate_preserved`, `local_evidence_preserved`, `sensitive_path_only`, `restricted_local_only`, or `unresolved`. Populate every value from the actual current path/inventory result; do not use a default or guessed value.

Sensitive/restricted entries must have `currentSha256=null`, `currentBytes=null`, and an explicit `contentRead=false`; do not compute or print their content hash.

- [ ] **Step 3: Select only the verified closure group.**

The selected group may include the D4 execution report, the new closeout delta, the current local test/fixture closure, and this plan only when their source, scope, and checks are independently verified. Do not stage media, private authorization, budget state, ignored private data, or unresolved candidate code.

- [ ] **Step 4: Write the human-readable C5 delta.**

Include counts for all six outcomes, the exact selected paths, all unresolved paths with concrete reasons, original/recovery locations, and a statement that no unknown artifact was deleted. Preserve `C5-DISPOSITION-20261105.*` as historical evidence.

## Task 5: Audit the existing approved-policy candidate-only output

**Files:**
- Read: `.codex-tmp/opencode-rework-20261104/d4-formal-input-ledger-20261105.json`
- Read: `.codex-tmp/opencode-rework-20261104/d4-formal-source-20261105/`
- Read: `.codex-tmp/opencode-rework-20261104/d4-formal-output-20261105/formal-input/manifest.json`
- Read: `infra/tencent/formal-input-policy.json` as bytes only for SHA comparison
- Create: `candidate-only-audit-20261106.json`, `candidate-only-audit-20261106.log`

- [ ] **Step 1: Assert the approved policy and source ledger.**

Run an independent Python audit with these exact assertions:

```text
approved policy SHA = 7babe363b1d82a9ad91196e220a5755ff07e7f008943f39ca0f6dd992ea19b0c
current worktree policy SHA = ce9494555d7db6db3b0be91bf246871f302661f24caf203f0a7ab88d203cc798
ledger input count = 372
approved-candidate origin = 371
current-worktree origin = 1 (apps/web/lib/video/direct/store.ts)
approved-only set = 16
current-only route copied = false
```

- [ ] **Step 2: Assert the existing output without rerunning staging.**

Confirm the output remains `ready`, `candidateOnly=true`, `files=375`, `sources=374`, and manifest SHA `c1477935b6d887ca6d7a85ce5a89778cbba17cf8fbb394d311b562a23d9c306a`. Confirm all 16 approved-only files exist and the forbidden stale route does not exist.

- [ ] **Step 3: Record candidate-only status and stop.**

Write that the candidate is locally auditable but not release-ready. Do not run a deploy, build against production inputs, policy replacement, database migration, or provider call. If any assertion fails, stop and write the mismatch; do not silently rebuild or change the policy.

## Task 6: Run affected verification and create the current closeout report

**Files:**
- Create: `docs/opencode/2026-11-06/LOCAL-CLOSEOUT-20261106.md`
- Update only if necessary: `docs/opencode/2026-11-05/D4-FORMAL-RECONCILIATION-20261105.md` (append current evidence; preserve prior text)
- Create: `processor-retry-20261106/closeout-command-index.json`

- [ ] **Step 1: Run formal typecheck.**

From `apps/web`:

```powershell
npm.cmd run typecheck:formal
```

Expected: exit `0`. Record the command, timestamp, HEAD, and log path.

- [ ] **Step 2: Run the processor regression with isolated fixture flags.**

Use the exact Task 2 command and record `12/12`, or record the exact failure and stop code-editing at the Task 2 boundary.

- [ ] **Step 3: Run the existing formal stage checker only against the existing candidate output.**

From the repository root:

```powershell
node apps/web/scripts/check-formal-stage.mjs --context-root .codex-tmp/opencode-rework-20261104/d4-formal-output-20261105
```

Expected: exit `0`, `status=ready`, `candidateOnly=true`; this is a checker, not a deployment or production build.

- [ ] **Step 4: Run the C0/C5/candidate-only independent audits and `git diff --check`.**

Expected: all metadata audits exit `0`; `git diff --check` has no new whitespace errors. Any baseline lint/full-suite failure is reported separately and is not converted into a pass.

- [ ] **Step 5: Write `LOCAL-CLOSEOUT-20261106.md`.**

The report must include:

```text
scope and owner
baseline branch/HEAD/staged/unstaged/untracked/ignored counts
processor command, exact pass/fail/skip result, PID evidence, and code-change decision
C0 source/copy counts, excluded path, and SHA result
C5 six-way outcome counts, selected paths, unresolved paths, and recovery locations
candidate-only policy/input/output counts and SHA result
every command with timestamp, exit code, and log path
not run: production/deploy/provider/DB/connection changes
C3 result if checked, with no process/config action taken
current commits and uncommitted paths
one unique next action and the exact stop condition
```

## Task 7: Selective local commit and final handoff

**Files:**
- Stage only the reviewed closure paths listed in `C5-CLOSEOUT-DELTA-20261106.json`
- Update: `docs/opencode/2026-11-06/LOCAL-CLOSEOUT-20261106.md` with actual commit(s)

- [ ] **Step 1: Review the exact staged allowlist.**

Run:

```powershell
git diff --cached --name-status
git diff --cached --check
```

Expected: every staged path appears in the C5 selected closure list; no media, private, ignored, unresolved, or unrelated owner path is staged.

- [ ] **Step 2: Commit only the verified local closure group.**

When the C5 selected list contains the three current closeout documents, use this explicit-path command:

```powershell
git add -- docs/opencode/2026-11-06/C5-CLOSEOUT-DELTA-20261106.json docs/opencode/2026-11-06/C5-CLOSEOUT-DELTA-20261106.md docs/opencode/2026-11-06/LOCAL-CLOSEOUT-20261106.md
git diff --cached --name-status
git commit -m "docs: record local closeout and candidate audit"
```

If Task 2B changes a production/test file, commit that exact file in a separate reviewed commit before this documentation commit; never infer or expand the path list. Do not merge, push, or alter `master`.

- [ ] **Step 3: Verify the post-commit state.**

Run `git status --short --branch`, `git log --oneline -3`, and the policy/candidate SHA audit. Confirm only the selected closure paths moved into a commit; all other pre-existing paths remain recoverable and unmodified.

- [ ] **Step 4: Write the final checkpoint.**

Update `checkpoint.json` with the final HEAD, commit list, report paths, all failed/skipped/not-run checks, C3 state, exact remaining external dependency, and the unique next action. Do not label production, provider, WorkBuddy, or content acceptance as complete.

## Stop conditions and expected results

Stop code changes immediately when the focused processor test passes, when a failure is outside the target path, when the first minimal fix does not resolve the captured failure, or when any requested action would touch production/database/Token/connection/secret/real-provider boundaries. The expected successful local result is: processor evidence refreshed without unnecessary source edits; C0 ordinary copy verified; C5 has concrete per-path outcomes instead of blanket `retain_for_review`; approved candidate-only output independently verified; and all remaining blockers are recorded with a recoverable checkpoint.
