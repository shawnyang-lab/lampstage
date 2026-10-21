# Six-reference RunningHub runtime rollout (2026-10-15)

Deployed and checked at 07:31 Asia/Shanghai on 2026-10-15. The [implementation record](../implementation/2026-10-15-six-reference-video.md) contains source/image hashes, backup location, migration and public capability results. The following steps also document the reusable rollout procedure.

The six-reference route uses AI App `2104148114306322433` and provider `hypit-provider-runninghub-sixref`. Its runtime profile and account sidecar are separate from the legacy three-reference runtime. Both routes use the approved account 01 credential reference; the provider package has a local concurrency limit of three, while the database permit layer enforces the account-wide limit.

## Prepare locally

From `apps/web`, generate a **new** profile path with the account 01 reference. The configurator uses exclusive file creation and never reads the credential value:

```sh
npx tsx ../../scripts/configure-video-runtime.ts \
  --route sixref-v1 \
  --path ../../infra/tencent/runtime/account01.sixref.runtime.json \
  --env \
  --package-root ./vendor/hypit
```

For a platform or OS locker, replace `--env` with `--store platform|os --key <confirmed-account01-reference>` and, if needed, `--service <locker-service>`. Verify that both the profile and its `.account.json` companion are present, and that the profile selects `hypit-provider-runninghub-sixref`, `runninghub.account01`, `instanceType: default`, `firstPassMegapixels: 0.4096`, and `upscaleFactor: 1.5`. The existing `account01.runtime.json` and its sidecar must remain intact for old job receipts.

The Dockerfile copies the new provider under `apps/web/vendor/hypit/packages/` and runs `npm ci` for that vendor root. Both legacy and six-reference provider manifests exist. `docker-compose.yml` mounts `infra/tencent/runtime/` read-only for web and worker and passes `VIDEO_SIXREF_HYPIT_RUNTIME=/srv/lampstage/runtime/account01.sixref.runtime.json` to both. `.env.prod.example` records the same path. The production rollout created the independent runtime and temporarily paused paid access, then restored the pre-existing access flags after readiness checks; it did not change credential values.

## Deployment gate

Keep `VIDEO_WORKER_PAUSED=true` and `VIDEO_PAID_GENERATION_ENABLED=false` while preparing the rollout. Stop the old worker before migrating, so it cannot create an untracked upstream request after the migration's inventory snapshot. The schema change in `apps/web/prisma/migrations/20261015120000_video_permits` adds the account permit tables and `VideoWorker.sixref_ready`; it registers historical submission intents/builds without collected candidates as unknown permits. Reconcile those original receipts to known terminal results before allowing new paid submissions. The reconciliation routes also adopt a missing permit without authorizing a new submission. Run the normal migration step before starting updated web or worker code. Then deploy an image containing the new provider, runner, and application changes, place the new profile and sidecar in the mounted runtime directory, and verify that web and worker see the new path. Keep the legacy runtime mounted as well.

Before enabling paid work, check account 01 credential readiness, the new provider route, and database permit behavior in the deployed environment. Confirm that existing build receipts still resolve through the legacy provider. The permit limit covers jobs sharing this platform database; independent external callers on the same RunningHub account must be accounted for operationally. Preserve the existing paid-access setting only after these checks; every new generation still requires its own reviewed input and budget confirmation. Deployment does not authorize a paid video test. See the dated implementation record for actual rollout status.

Local verification used fake fetch and fake CLI tests. A separate read-only smoke with the installed Hypit CLI checked a five-image, eight-second fake source and planned it against the vendored package root: `check` returned `ok: true`, and `plan` resolved exactly one request to `hypit-provider-runninghub-sixref` on `runninghub.account01` with preflight `ok: true`. The `--package-root` flag is required for `plan` to find the vendored provider. Direct Node import of the SDK is blocked by its TypeScript-in-`node_modules` layout, but the installed CLI loaded the provider successfully. No external work or `build` was run.
