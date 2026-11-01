# Video Production Director Next Phase Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development or superpowers:executing-plans to implement this plan task-by-task. Do not commit, push, deploy, or call a real Provider without explicit user authorization.

**Goal:** Stabilize the offline production contracts, prepare a formal WorkBuddy handoff, and make one authorized Provider Pilot safe and traceable.

**Architecture:** Keep the existing project, timeline, component graph, Candidate/Result lineage, QA, and recovery contracts. Add pure-data local edit and component records first. Treat WorkBuddy readiness, Provider readiness, and real generation as separate gates.

**Tech Stack:** Python 3, `unittest`, JSON schemas/templates, existing CLI, host-native WorkBuddy credentials.

---

## Task 1: Complete the offline semantic component layer

**Files:**
- Modify: `schemas/semantic-component.schema.json`
- Create: `scripts/project/component_records.py`
- Create: `tests/unit/test_component_records.py`
- Modify: `scripts/project/component_graph.py`
- Modify: `docs/SPEC.md`

- [x] Write failing tests for Script, Caption, Audio, Graphic, Effect, and B-roll records. Each record must include owner, rights, version, input hashes, output references, Provider suitability, and known limitations.
- [x] Run `python -m unittest tests.unit.test_component_records -v` and confirm failure because the record API is absent.
- [x] Implement record creation and validation using the existing `ComponentGraph`; keep media bytes outside JSON and store only hashes/references.
- [x] Test child variants with changed/locked components and impact scope.
- [x] Run `python -m unittest discover -s tests -q` and `python -m compileall -q scripts tests`.

## Task 2: Add an offline local-edit and repair plan

**Files:**
- Create: `schemas/local-edit.schema.json`
- Create: `scripts/media/local_edit.py`
- Create: `tests/unit/test_local_edit.py`
- Modify: `scripts/cli.py`
- Modify: `docs/SPEC.md`
- Modify: `docs/ARCHITECTURE.md`

- [x] Write failing tests for normalized coordinates, time ranges, context-frame padding, product-protection locks, tracking gaps, parent hash preservation, and new child versions.
- [x] Run `python -m unittest tests.unit.test_local_edit -v` and confirm failure.
- [x] Implement only an auditable plan: alignment points, context frames, mask source, tracking status, product lock, audio policy, and reinsert range. Do not claim pixel editing or computer-vision tracking.
- [x] Add a CLI command that prints the plan without overwriting a parent Candidate or Result.
- [x] Add a simulated repair test proving unaffected clip hashes remain unchanged.

## Task 3: Formalize the WorkBuddy package handoff

**Files:**
- Create: `adapters/workbuddy/manifest.json`
- Create: `templates/workbuddy/host-readiness.json`
- Modify: `scripts/integration/workbuddy.py`
- Modify: `tests/unit/test_workbuddy_integration.py`
- Modify: `docs/INTEGRATION.md`
- Modify: `HANDOFF.md`

- [x] Add failing tests for Skill version, required local commands, supported modes, host-native credentials, and rejection of literal credential fields.
- [x] Run the focused WorkBuddy tests and confirm failure.
- [x] Implement manifest validation without installing packages, authenticating, contacting a Provider, or serializing connector state.
- [x] Run `python -m scripts.cli init .codex-tmp/next-phase-workbuddy-project` followed by `python -m scripts.cli workbuddy-check .codex-tmp/next-phase-workbuddy-project --skill-root . --mode offline`.
- [x] Record this as offline verification only in `HANDOFF.md`.

## Task 4: Choose and scaffold the first real Provider adapter

Before coding, choose one Provider from its official public API documentation and record its supported input, output, duration, reference, recovery, download, and error semantics. Do not read Hypit source or request a key in chat.

**Files:**
- Create: `adapters/lampstage/adapter.py`
- Create: `adapters/lampstage/README.md`
- Create: `tests/unit/test_lampstage_adapter.py`
- Modify: `scripts/providers/registry.py`
- Modify: `schemas/provider-capability.schema.json`
- Modify: `schemas/provider-request-job.schema.json`

- [x] Write fake-transport tests for accepted submission, queued/completed status, unknown status, download transport failure, and unsupported-duration rejection.
- [x] Run `python -m unittest tests.unit.test_lampstage_adapter -v` and confirm failure because the adapter is absent.
- [x] Implement `getCapability`, `prepare`, `submit`, `getStatus`, `recover`, `download`, `cancel`, and `normalizeResult` behind an injected transport.
- [x] Preserve request hash, parent hash, attempt, remote ID, and failure class; never auto-resubmit unknown calls.
- [x] Run focused tests, the full suite, compileall, and JSON parsing. No live call belongs in this task.

## Task 5: Run the first authorized single-shot Pilot

Do not start automatically. After Tasks 1–4 pass, ask the user to select the Provider and authorize one highest-risk shot. The user configures credentials through the host-native dialog or secret field; never paste a key into chat.

- [x] Add offline single-shot preflight for highest-risk selection, input completeness, capability, request hash, budget, rights, credential state, rollback, and stop conditions.
- [x] Add a `pilot-preflight` CLI and fake outcome record with explicit `network=false`, `paid_service=false`, and `acceptance=unverified`.

- [ ] Create a new isolated project and freeze the exact input hashes, duration, aspect ratio, budget, and acceptance predicates.
- [ ] Run readiness and `prepare` first; do not submit if capability or credential state is unknown.
- [ ] Submit one shot only and record request hash, remote ID, status, recovery, download, error class, and cost observation.
- [ ] Store the output as Candidate, run technical/visual/action/audio/playback/user-acceptance QA, and promote only after evidence passes.
- [ ] If the Pilot fails, stop broad generation and choose Provider change, shot-plan change, local edit, human footage, or an explicit unknown capability.

## After the Pilot

Only after one traceable Pilot passes should the project validate reference adaptation, variant, repair, and brief-to-video in isolated projects. Run dependency/license inventory, clean-environment installation, packaging, and commercial acceptance last. Update `HANDOFF.md` after each task and label offline, WorkBuddy replay, real execution, and unverified states separately.
