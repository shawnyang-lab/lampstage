# Reusable character library and image deduplication

> Owner: main coordinator. Execute the approved feature in isolated file ownership groups; preserve the existing deployed dirty working tree, including the static Logo release. The user has approved development and requires no duplicate saving. No further design approval is required for the concrete choices below.

**Goal:** Customers explicitly save reusable characters independently of video satisfaction, then combine a fixed character version with any compatible action template. Saving a character or template must not duplicate the original image bytes or create the other entity automatically.

**Architecture:** Immutable character versions reference owned image assets backed by a per-account content registry. Action templates keep motion/timing/dependencies and refer to character versions by slot. Jobs resolve and pin versions when created, while preserving the existing preparation, snapshots, review, consent, lease and paid-permit rules.

**Stack:** Next.js, TypeScript, Prisma/PostgreSQL, existing COS/local image storage, existing remote MCP and WorkBuddy bridge. No new runtime package is necessary.

## Product decisions and boundaries

- Keep both libraries: C001 characters describe who appears; T001 templates describe the motion/workflow. Either can be saved independently. No automatic character creation when saving a template; no template creation when saving a character.
- A customer explicitly chooses existing owned reference images or uploads images. If the preferred person is in a generated video, Expert may download that existing video, extract a frame locally without generation, show it, obtain the user's choice, then upload through the existing image tool. This release does not add server frame extraction or browser canvas capture.
- Account isolation applies to character records, search, mutations and image selection. Existing uploaded image storage/URLs retain their current public-media behavior. This release does not claim to revoke historical public URLs or perform a global privacy migration.
- Deduplication is exact-file SHA256 within one account, not facial recognition. Cropped/re-encoded files are different content. Do not merge people by name, similar faces or AI guesses.
- Keep distinct mutable product UploadedAsset records when normal product uploads need distinct product metadata. Deduplicate their underlying storage object instead. Character-upload UI may reuse an existing owned asset without changing its product fields.
- Existing duplicated historical objects are not deleted. Register their contents and select a canonical existing object for future writes; preserve old IDs and URLs. New writes of an already indexed identical original must not create another object.
- Existing per-task/per-segment normalized PNG inputs are review snapshots, not new character-library originals. Retain their paths and consent digests. Do not change paid execution or reuse old candidates/tails/tokens/receipts.
- Character description is immutable version metadata for the customer and Expert. Expert includes relevant identity requirements in the new visible plan. The worker must not secretly append mutable/latest character text to paid prompts.

## Data model

Backend owns schema and one additive migration `20261016010000_character_library`.

1. `ImageContent`: id, user_id, sha256, storage_url, mime, size_bytes, width, height, created_at; unique(user_id, sha256). All are immutable after successful registration. Storage URL is internal; API exposes the existing image URL only after owner checks. Add nullable `UploadedAsset.image_content_id` with Restrict FK and index; retain every existing product field and image_url.
2. `CharacterProfile`: id, user_id, code, name, category, archived, latest_version_id nullable, version_count, created_at, updated_at; unique(user_id, code). Allocate C001/C002 under the existing User row lock using numeric suffix, including C999 -> C1000.
3. `CharacterVersion`: id, character_id, version, description, content_digest, created_at; unique(character_id, version), unique(character_id, content_digest). No update or hard-delete API.
4. `CharacterVersionImage`: version_id, position, asset_id, image_content_id, label; unique(version_id, position). Both image/asset FKs Restrict. Position is zero based. Asset must belong to the same owner and match the immutable content registry. No image copying.
5. `CharacterSaveReceipt`: user_id, idempotency_key, request_digest, character_id, version_id, created_at; unique(user_id, idempotency_key), Restrict references. Same key with different normalized request returns409. Same key with same request returns the original result.
6. `VideoJobCharacterBinding`: job_id, segment_index (-1 for top-level refs), reference_index, character_version_id, image_index; unique(job_id, segment_index, reference_index), Restrict references.
7. `VideoTemplateCharacterBinding`: template_version_id and the same slot/version/image fields; same uniqueness and Restrict references.

No new fields are added to `VideoJobData` or its persisted reference JSON. Association tables hold provenance so draft cancellation/expiry whitelist remains valid.

## Shared image registration

New module `apps/web/lib/assets/image-content.ts` owns bounded original-image validation, exact-byte SHA, registration and upload. Parse actual image format/dimensions (JPEG/PNG/WebP, existing 5MiB upload limit and bounded pixels), not only declared MIME. The same bytes must resolve to the same content key even if caller declares a MIME alias.

- New uploads: lock User; look up same-user SHA; if present reuse canonical storage_url. Otherwise write once to deterministic `uploads/<user>/<sha>.<actual-format>` via existing adapter, register content, and attach a new or explicitly reused asset. Bound network operations. Transaction failure/retry must not create random duplicate objects. Never delete a winner's object on a losing request.
- Normal `/api/uploads` keeps product/background metadata semantics and independent asset rows; `/api/v1/assets` retains its existing response fields/status and gains sha256/reused_content. Both use the shared content service.
- Existing-asset registration reads existing bytes within bounds, hashes before locking, registers/reuses canonical content and links only the selected asset. It does not rewrite the old asset URL or mutable product fields.
- Provide a controlled local/production backfill script with dry-run/report and explicit apply modes. It registers existing assets in stable created_at/id order, records counts/hashes safely, performs no object writes/deletions and never logs URLs/secrets. Deployment must complete/check legacy indexing before enabling new upload behavior, using a short idle maintenance boundary if needed. Do not claim full historical indexing if any object could not be read.
- Character preparation reads the selected asset's actual bytes, verifies against the pinned ImageContent.sha256, then invokes existing normalized snapshot logic. Hash mismatch is a preparation failure before any paid intent. Do not use mutable latest character state.

## HTTP contracts (frozen)

All session routes use existing owner/session and same-origin mutation checks, without video beta gating. Bearer routes use requireApiUser. JSON bounded to16KB, unknown fields rejected. Identifiers match `[A-Za-z0-9_-]{1,128}`. Text length limits reject rather than truncate. Names/labels/categories reject C0/DEL; description allows CR/LF/tab but rejects other controls. All private record responses are no-store.

Paired bases: `/api/v1/characters` and `/api/account/characters`.

### List/detail

`GET /characters?status=active|archived|all&q=<optional code/name max80>&limit=1..50&cursor=<opaque max512>` defaults active/20. Stable created_at desc,id desc pagination, owner first. Response `{ characters: CharacterSummary[], next_cursor: string|null }`.

`GET /characters/:id?version_id=<optional>` returns `{ character, versions, selected_version }`, including archived owned records so old references remain inspectable.

```ts
type CharacterSummary = {
  id: string; code: string; name: string; category: string; archived: boolean;
  latest_version_id: string; version_count: number; reference_count: number;
  cover_url: string|null; created_at: string; updated_at: string;
};
type CharacterVersionDetail = {
  id: string; version: number; description: string; content_digest: string; created_at: string;
  reference_assets: Array<{ index: number; asset_id: string; label: string;
    image_url: string; sha256: string; size_bytes: number; width: number; height: number }>;
};
// versions contains { id, version, created_at }, selected_version is CharacterVersionDetail.
```

### Explicit save/update

`POST /characters`:

```json
{ "idempotency_key":"client-generated-stable-key", "name":"妈妈", "category":"童装",
  "description":"客户确认的人物身份与外貌说明",
  "reference_assets":[{"asset_id":"owned-asset", "label":"正面"}] }
```

name1..80, category0..40 default empty, description0..2000 default empty, 1..6 distinct images, label1..80. Reject duplicate exact contents within one version even if different asset IDs. Version digest includes normalized description plus ordered image SHA/label, excludes mutable profile name/category. Under User lock, validate all ownership/content links. Exact existing owned version content may return its existing profile/version (including a clearly marked archived profile); do not create another profile on an identical double save. Store receipt for each successful create key. Response `{character, selected_version, reused:boolean}` with 201 new,200 reused. Same key different normalized request =>409 `character_idempotency_conflict`; safe errors never echo private URLs.

`POST /characters/:id/versions`:

```json
{ "expected_latest_version_id":"version-currently-edited", "description":"...",
  "reference_assets":[{"asset_id":"owned-asset", "label":"正面"}] }
```

Same limits. If that profile already has identical version digest, return the existing version/reused=true without incrementing. Otherwise require expected_latest_version_id still current, active owned profile, then increment under lock. Stale new content =>409 `character_version_changed`. Do not silently move identical content into an unrelated profile. Response same save shape.

`PATCH /characters/:id` accepts nonempty subset `{name?,category?,archived?}` only. No image/description mutation or deletion. Return `{character}`. Archive hides new selections but never breaks an existing template/job pin.

Paired asset bases `/api/v1/character-assets`, `/api/account/character-assets`:
- GET owner-scoped existing image list with limit/cursor, no hashing writes on GET: `{assets:[{asset_id,image_url,width,height,sha256:string|null,created_at}],next_cursor}`.
- POST multipart file uses shared image service, reuses suitable owned image asset without changing product metadata. Response `{asset_id,id,image_url,width,height,sha256,reused_content}`; no AI inference or task creation.

## Video reference bindings and template compatibility

Only current `six_references` supports character bindings in this release. Legacy/direct without bindings remain unchanged; a binding submitted in another mode returns a clear400, never silently drops provenance.

New public reference shape (both top-level and per-segment):

```ts
{ asset_id: string; role: ExistingRole; label: string;
  character_version_id?: string | null; image_index?: number }
```

- If version is string: require role=character and image_index integer0..5; resolve fixed owned version/image, verify provided asset_id exactly equals its pinned asset. Never trust double-written mismatches.
- If version is null: explicit one-off character reference, role must be character and image_index absent; no profile creation and no binding pin.
- If version omitted: image_index must be absent; normal legacy image reference.
- Unknown/invalid binding fields must fail before creation, not disappear through the old parser.
- Plain parser still produces existing three-field runtime refs. Pass separate extracted slot bindings into createVideoDraft. In its existing User-lock transaction, recheck ownership/archive rules and write job+bindings atomically.
- A newly selected archived character is rejected. An archived fixed version already pinned by the explicitly selected action-template version can still be used unchanged. Existing jobs remain runnable/readable. Never resolve `latest` during execution.
- For schema2 action-template slots that had a character binding, a reuse request must explicitly supply character_version_id string or null in that slot; missing field =>409 `character_binding_required`. This prevents old clients silently discarding bindings while allowing an explicit temporary replacement without saving a character.
- Template structural signature stays based on source hash, workflow, audio, action windows/dependencies and reference roles; character identity is replaceable.
- Save-template builds clean existing recipe then uses job association rows to canonicalize only bound slots: omit asset_id there, store character_version_id,image_index,role,label. Schema2 if any binding, otherwise preserve schema1. Copy slot bindings as FK rows. No character is created by saving a template.
- Get-template supports schema1 and2. Existing response `create_payload` always resolves to normal asset_id refs; for bound refs also return fixed version/image_index. selected_version.recipe_schema_version is1|2. Add `character_bindings` display list `{segment_index,reference_index,character_id,code,name,character_version_id,version,image_index}`; no raw storage keys.
- Create route/template-validation helpers and createVideoDraft transaction must both handle schema1/2 correctly; older schema1 recipes/jobs are not rewritten.
- Delivery adds `character_references` from owner-checked original refs with role=character, deduplicated by asset ID: `{asset_id,label,image_url,sha256:string|null,character_id?:string,character_version_id?:string,image_index?:number}`. This is explicitly the original reference, not a claim about the generated person's final appearance.

## MCP and Expert

Add six remote tools (20 ->26):

| Tool | HTTP |
|---|---|
| list_characters | GET /characters with matching list query |
| get_character | GET /characters/:id with optional version_id |
| save_character | POST /characters, exact save contract |
| save_character_version | POST /characters/:id/versions |
| update_character | PATCH /characters/:id |
| list_character_assets | GET /character-assets |

Extend create_video_job reference schema/runtime guards for the paired optional binding fields, including explicit null. Preserve action/text limits and existing safe error policy. Existing upload_asset/upload_local_asset now benefit from shared server byte dedup, no new upload tool needed. Add capability `characters.library` plus endpoints; do not advertise private image bytes or deterministic identity locking.

Expert release target0.7.0, source and ZIP verified, installed cache untouched. Explain character-only save vs satisfied-video/template save separately. Keep one idempotency key across ambiguous save retries; inspect list/detail before retry, do not invent IDs/versions. Reuse the chosen C-code's actual fixed version, choose image_index for each role slot, do not exceed six slots or replace approved predecessor tail. Use explicit null for a user-requested one-off replacement of a bound template character. Keep new-job prepare/current quote/budget/review, never inherit old paid state. If identity description is important, add it to the new visible plan and respect existing field limits.

## Account UI

UI owner: account/page.tsx, existing account components, new CharacterLibraryManager and reusable character save/edit dialog; tests/fixtures only in `.codex-tmp/character-library-ui/`. Keep latest static Logo and API-key behavior unchanged.

- Account characters section: active/archive filters, code/name search, cards with image cover/code/name/category/version, detail/version selection, metadata rename, archive/restore, explicit new version.
- Create dialog: name/category/description, choose existing owned image assets with pagination or upload; 1..6 previews/labels and explicit ordering, duplicate image error, stable request key during retries. Correctly show reused existing profile/version, including archived status, rather than claiming a new C number.
- Delivery can open the same save dialog prefilled with selected `character_references`; label it “保存人物参考”. Do not claim the reference is a screenshot of the generated output. If none, link to upload/selection. This save works independently of feedback and does not submit satisfied or save-template.
- Template detail can show linked C-code/version. Its action data remains unchanged and old templates remain viewable.
- Preserve auth-epoch handling, per-operation pending/error, no success toast on failed/unknown HTTP, no async state updates after logout. Refresh characters independently after saves; template count must not change on character save.

## Work ownership

- Main coordinator: requirements, architecture, contract, docs, integration review and acceptance, final release approval.
- Native backend owner: schema/migration, ImageContent shared upload/registration/backfill, characters service/contracts/routes, binding extraction/transaction pinning/template schema2/delivery fields, sixref original-byte verification, backend tests. May update relevant test fixtures for additive schema. No production operations or MCP/UI/Expert edits.
- Native MCP owner: only lib/mcp-tools.ts, capabilities route, dedicated MCP tests and old tool-count assertions. Consume contracts above; no backend ownership overlap.
- Existing 网页设计 chat: UI files above; no server code or deployment.
- Existing Expert chat: workbuddy-expert/** and root Expert bridge tests; no apps/web edits or installed-cache changes.
- Existing 腾讯云部署 chat: production baseline/inventory, precise deployment manifest/backups/build/migration/controlled content indexing after main approval; no local feature implementation.

## Verification and release gates

- [ ] Freeze owned-file baselines before edits; no resetting dirty existing work.
- [ ] Meaningful failing regressions first: concurrent identical bytes write one content object while distinct product records retain independent mutable metadata; legacy registered file re-upload writes no new object; MIME aliases cannot fork content storage.
- [ ] Real isolated PostgreSQL: same-key same-save idempotent, same-key changed payload409, simultaneous different keys identical version produce one profile/version; version repeat no counter growth; C999->C1000; owner isolation and pagination; referenced assets/version FK retained.
- [ ] Archive/new-binding rejection vs old template fixed-pin reuse; stale version edit409; role asset mismatch/invalid index/unknown binding rejected before draft creation.
- [ ] Template schema1 compatibility and schema2 canonical payload has no duplicated character asset/description; resolved roundtrip retains bindings; explicit null detaches; missing binding on schema2 fails; new character version does not alter old template/job.
- [ ] Bound original bytes mismatch stops preparation before paid calls; existing snapshots, review digests, lease and permit logic unchanged. Character save creates no job/permit/feedback/template and does not consume job quota; bound drafts remain cancel/expiry eligible.
- [ ] UI create/reuse/version/archive/auth/error/pagination/upload flows plus old API-key/lifecycle/template regressions; desktop/mobile screenshots reviewed.
- [ ] MCP/bridge six-tool route/schema/status checks; package source/ZIP byte parity and secret-pattern/private-path scan. No production mutation merely to test a key.
- [ ] Unified video/DB/media checks run with required flags and final sequential Next build; do not run Prisma generation concurrently with native tests on Windows.
- [ ] New production manifest must include current static Logo baseline and only approved feature files. Back up and restore-test DB, keep old images, confirm no in-flight jobs/leases/unknown permits, measure disk; retain alert thresholds80%/8GiB and critical90%/5GiB.
- [ ] Apply additive migration and bounded image-content registration preserving old URLs/IDs/metadata; count/check complete index before new uploads active. Keep new DDL on application rollback, do not delete media or old duplicate objects.
- [ ] Live authenticated read-only verification: new capability/tools/library/asset list, old templates/delivery/key auth and worker health. Do not save actual customer characters, feedback or launch paid generation without explicit user action.
