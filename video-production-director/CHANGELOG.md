# Changelog

## 0.2.6-dev — 2026-10-31

- Added offline single-shot Pilot preflight, highest-risk scene selection, request-hash binding, budget/rights/credential/rollback checks, stop conditions, and fake outcomes.
- Kept live Pilot execution behind explicit authorization and verified Provider capability.

## 0.2.5-dev — 2026-10-31

- Added a Lampstage adapter with injected transport, request/parent hash binding, recovery, download normalization, bounded attempts, and distinct failure classes.
- Kept live transport unverified and network-free in tests.

## 0.2.4-dev — 2026-10-31

- Added WorkBuddy package manifest validation for Skill version, hashes, runtime commands, ffmpeg/ffprobe declarations, supported modes, and host-native credential policy.
- Added offline readiness output that records credential state only as configured or unconfigured.

## 0.2.3-dev — 2026-10-31

- Added an offline local edit and repair plan with normalized regions, context frames, tracking-gap handling, product locks, and parent/child hashes.
- Added CLI inspection and unchanged-clip hash validation without media rendering.

## 0.2.2-dev — 2026-10-31

- Added reusable semantic component records for Script, Caption, Audio, Graphic, Effect, and B-roll.
- Preserved component graph version lineage and added locked variant impact reporting.

## 0.2.1-dev — 2026-10-31

- Added a side-effect-free provider adapter contract check.
- Extended the offline mock provider with prepare, recovery, and truthful manifest-only download metadata.
- Added offline contract coverage for missing methods and unknown recovery states.

## 0.2.0-dev

- Created a clean implementation boundary.
- Broadened the product scope from narrow video replication to general Agent video production.
- Reserved separate areas for contracts, providers, local media, semantic planning, review, tests, templates, and provenance.
- Added PRD, SPEC, architecture, quality, commercial-boundary, and implementation-plan documents.
- Added versioned JSON contracts, project templates, provider capability routing, Pilot Gate, recovery, EDL, layered QA, candidate promotion, CLI, and offline mock-provider tests.

## 0.1.0-dev

- Created the initial clean scaffold.
