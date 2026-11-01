# WorkBuddy integration contract

The WorkBuddy expert loads SKILL.md and uses the project files as the production memory. The skill may call the local CLI for planning, inspection, recovery, QA, and candidate promotion.

The host must provide:

- the selected project root;
- the user's Brief and authorized media;
- local Python and FFmpeg/ffprobe when media inspection or assembly is required;
- a native credential configuration for any external Provider;
- a review surface for normal-speed playback and listening.

The host must not send secrets through chat or write them into project files. A missing or expired credential is an execution-blocked state. A Provider response is an individual call result; the expert remains responsible for the production plan, candidate choice, QA, and delivery.

The first integration acceptance run must be offline or use an explicitly authorized Provider call. It must create a new project, run the highest-risk Pilot, record the result, and show a recoverable handoff. Existing Hypit projects or Hypit runtime state are not valid integration fixtures.

For the offline readiness step, run `python -m scripts.cli workbuddy-check <project-root> --skill-root <skill-root> --manifest <skill-root>/adapters/workbuddy/manifest.json --require-manifest --mode offline`. The manifest binds the Skill version and entrypoint hash, declares Python plus ffmpeg/ffprobe requirements, and records supported modes. For a live connector preflight, pass only non-secret readiness flags with `--connector-state`; operational checks may distinguish `not_configured`, `auth_failed`, `network_failed`, and `provider_rejected`, while `credential_status` is only `configured` or `unconfigured` and credential values are never inspected.

Run `python -m scripts.cli pilot-preflight <pilot-plan.json> --dry-run-outcome completed` to generate a single-shot offline checklist and fake outcome. This command never submits a Provider request. A live Pilot remains a separate, explicitly authorized operation.
