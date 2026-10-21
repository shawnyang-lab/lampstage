# Ordered image references

Approved scope: repair the image API, generation pipeline, model adapters and Expert bridge so mother, baby, product and scene can be submitted together. Preserve the old single-asset/profile workflow.

The explicit `reference_assets` array has 1–6 entries in submission order: `asset_id`, `role`, `label`, with paired `character_version_id`/`image_index` for library characters. It replaces all legacy asset/composition inputs. Explicit references require a custom prompt and an explicit output `image_count` integer from 1–4. Counts describe different things. New requests use square aspect only, matching currently supported output selection.

Validate every asset's account ownership, original upload path, decodable bytes, content hash and any character version association before creating a job or charging credits. Recheck database associations while holding the account lock. Persist the ordered manifest and original SHA-256 values in existing job metadata; send the already-validated byte buffers, preventing mutable URLs from changing what was reviewed. No schema migration is needed. Invalid/duplicate/missing inputs must never fall through to the first image.

The prompt numbers and describes every reference and does not assume that the first is a product or inject lamp/room templates. Every requested output uses the same complete reference list. Existing output charging/refund behavior remains in place.

Application cap: six references for both models; this is not a statement of provider maxima. Gemini sends ordered inlineData parts. GPT uses its verified single `image` form for one reference and repeated standard-compatible `image[]` fields for multiple references. OpenLux's generic edit docs describe image arrays; its alias-specific multi-file behavior remains unverified. Do not retry with another encoding, discard references, or spend on live validation. Offline tests verify serialization, actual image bytes/order, authorization and charging boundaries. Document the gateway verification limit explicitly.

Work ownership: root owns contracts, validation, generation and HTTP routes; a native gpt-6-sol/medium child owns provider files/tests; Expert chat owns its plugin/bridge/package. Remote MCP/capabilities can be delegated independently. Run targeted tests, typecheck/build, then review the complete integration before the already-authorized release workflow.
