---
name: video-production-director
description: Produce, adapt, repair, and review editable videos from briefs, reference videos, supplied media, and reusable components. Use when a WorkBuddy expert needs a Hypit-like general video-production workflow with reference cloning as one production mode.
metadata:
  version: "0.2.6-dev"
---

# Video Production Director

This is the WorkBuddy expert''s general video-production skill. It owns the production decision and the editable project; providers supply individual media capabilities.

The skill supports these production modes:

- reference_clone: reproduce a reference video''s structure, performance, and visual systems;
- reference_adaptation: retain useful reference relationships while changing people, products, language, setting, or audience;
- brief_to_video: create a new production from a brief and supplied material;
- variant: derive a child version from an accepted parent project;
- repair: change only the diagnosed defect and preserve locked material;
- continuation: recover a project after interruption and continue from its recorded state;
- family_template: derive a new production from several accepted projects with explicit evidence for inherited rules.

Reference replication is an entry mode, not the product boundary.

For `reference_clone`, preserve the observed shot order, cut and transition structure, action sequence, timing, and rhythm. For `reference_adaptation`, record each authorized change and re-check inherited actions or cuts whose dependencies changed.

## Ownership

The expert and this skill own:

- brief and intent interpretation;
- whole-work reference reading;
- timeline, script, action, and state planning;
- material roles and dependency decisions;
- semantic production structure and reusable components;
- provider capability matching and single-call requests;
- local editing, compositing, assembly, rendering, and delivery;
- candidate review, recovery, cost records, and acceptance state.

A provider owns only the individual capability requested from it. A provider success status never selects a candidate or proves that a video satisfies the brief.

## Start here

1. Read HANDOFF.md in this project root.
2. Read the relevant documents in docs/ before changing the project model.
3. Identify the production mode and the current parent or baseline.
4. Freeze the user brief, required changes, locked elements, output contract, budget, and review requirements.
5. Build a Reference Archive when a reference video or prior production is involved.
6. Build a material ownership plan before choosing a model:
   - retain source material;
   - perform a deterministic local edit;
   - generate a new image, video, audio, or graphic;
   - compose multiple materials in the semantic timeline.
7. Match each high-risk shot to a provider capability. Run a pilot for the highest-risk shot before broad generation.
8. Save every request, response, candidate, decision, hash, cost observation, and limitation.
9. Accept only candidates that pass the required technical, visual, action, audio, playback, and user-acceptance checks.
10. Produce the final media together with the editable project record and a recovery handoff.

## Reference reading

Read the whole reference before writing prompts or selecting a provider. Preserve observations separately from interpretation.

For each important event record:

- source time and evidence frames;
- starting state;
- action or transition;
- contact, occlusion, and object continuity;
- result state;
- what the source actually shows;
- what remains unknown or intentionally omitted;
- the intended viewer effect when relevant.

Use dense continuous evidence around reported defects, hand contact, reveals, cuts, and state changes. A start image or completed-state image does not prove that an intermediate action occurred.

## Material and component rules

Give every input an explicit role such as identity, product, motion, scene, composition, script, audio, or effect. Do not pass every known reference to every shot.

Treat the following as separate decisions:

- what remains source-owned;
- what is locally edited;
- what is newly generated;
- what is authored as a semantic component;
- what is allowed to vary in a child version.

When a product changes, check piece count, closures, geometry, occlusion, contact, and unknown back-side facts before reusing an action. Mark a source action as adapted, omitted, or invalidated when the new product cannot support it.

## Provider and execution rules

Use the provider contract and capability registry in this project. Route by capability, not by habit or a fixed application ID.

Before submission, verify:

- input types, order, duration, and resolution;
- motion/reference semantics;
- hard frame or region-edit support if requested;
- audio behavior;
- output and download behavior;
- recovery and idempotency behavior;
- current cost evidence;
- authentication readiness through the host''s supported credential configuration.

A generation request is not a production plan. A platform task ID is not an acceptance decision. A local timeout is not proof of remote failure. An unknown submission is queried or preserved as unknown; it is never blindly resubmitted.

Keep dry-run files, temporary downloads, candidate outputs, and accepted results in separate directories. A dry-run must never write over a reviewed candidate or a final output.

## Quality and acceptance

Use the quality model in docs/QUALITY-MODEL.md. Keep these dimensions separate:

- technical;
- visual;
- action;
- audio;
- playback;
- user acceptance.

A generated segment can be technically valid and still fail the action or product contract. A sampled contact sheet cannot stand in for normal-speed playback and listening. Bind acceptance to the exact reviewed file hash.

## Project records

A project must be recoverable from its files. At minimum keep:

- project and brief;
- reference archive and timeline;
- material and component records;
- provider capabilities and request/job events;
- candidate and result lineage;
- EDL or semantic timeline;
- QA and cost events;
- current progress and handoff.

Accepted parent projects are immutable. A variant records its change set, locked set, impact map, regression checks, and new acceptance state.

## Commercial and clean-room boundary

This implementation is independent of Hypit. Do not import, execute, authenticate through, or distribute Hypit Runtime, CLI, SVML, SVS, SVRun, private endpoints, private credentials, or copied source code. Use this project''s own contracts, local tools, provider adapters, and project records.

Do not include customer credentials, personal provider keys, test media, or old research project directories in a release package. Record provenance and third-party licenses in provenance/.

## Current development status

This directory is a clean implementation boundary. It is not a released commercial package. Read HANDOFF.md for the current version, completed work, open risks, and next tasks.

