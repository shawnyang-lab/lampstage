# WorkBuddy host adapter

The current adapter is a local readiness contract, not an installer or a live connector. `scripts/integration/workbuddy.py` checks a project root, an independently supplied Skill root, the package manifest, optional `ffmpeg`/`ffprobe`, and non-secret connector state flags.

Use `offline` or `dry-run` for the first integration acceptance run. In `live` mode the checker reports `not_configured`, `auth_failed`, `network_failed`, or `provider_rejected` without reading or printing credential values; the separate `credential_status` field is only `configured` or `unconfigured`. A `ready` report only means the host flags passed; it is not evidence that a Provider generated or delivered media.
