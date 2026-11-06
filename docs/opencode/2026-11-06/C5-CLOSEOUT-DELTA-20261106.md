# C5 当前处置增量对账（2026-11-06）

- 当前分支/HEAD：`codex/opencode-longrun-20261104` / `52e5f0a05dd163d282cf71f472b85e84aa1464eb`
- 历史 C5 JSON HEAD：`d701230`
- 历史摘要数量：176；实际 entries：183（摘要与实际不一致，按实际 entries 对账）

## 当前六类结果

- `selected_closure`：9
- `local_candidate_preserved`：71
- `local_evidence_preserved`：91
- `sensitive_path_only`：10
- `restricted_local_only`：2
- `unresolved`：0

## 已选择性闭包（历史已提交且当前复核通过）

- `workbuddy-expert/lampstage-creative-expert/scripts/vrd-customer/source_bindings.py`
- `workbuddy-expert/lampstage-creative-expert/scripts/vrd-customer/source_audio_scope.py`
- `apps/web/scripts/tests/helpers/retry-processor-worker-child.ts`
- `apps/web/scripts/tests/retry-v2-postgres.test.ts`
- `docs/superpowers/plans/2026-11-05-processor-retry-and-workspace-closeout.md`
- `workbuddy-expert/validation/test_source_audio_scope.py`
- `docs/opencode/2026-11-05/B-D3-C0-C5-EXECUTION-20261105.md`
- `docs/opencode/2026-11-05/C5-DISPOSITION-20261105.json`
- `docs/opencode/2026-11-05/C5-DISPOSITION-20261105.md`

## 待决/异常

- 当前 183 条记录没有缺失路径型 unresolved；候选与证据仍按六类结果保留。

## 边界与恢复

- 原始 `C5-DISPOSITION-20261105.json/.md` 保留为历史记录，未覆盖其摘要或旧 HEAD。
- 敏感/受限 12 条仅记录路径和存在性，`contentRead=false`，未计算内容 SHA。
- 未删除未知成果，未使用 `git add .`；每项恢复位置、来源和当前状态见机器可读 JSON。
- 新本地候选/报告不自动进入历史 183 项；待最终 closeout allowlist 独立复核后再决定是否提交。
