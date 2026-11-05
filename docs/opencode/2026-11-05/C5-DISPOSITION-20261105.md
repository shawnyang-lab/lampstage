# C5 当前逐项处置（2026-11-05）

- 分支/HEAD：`codex/opencode-longrun-20261104` / `1585930683db5590830a26b23d785e3ee360d4b1`
- 历史清单：176项；候选建议73、普通本地证据91、敏感本地10、受限本地2。
- 本轮明确选择性提交：6项；其余候选具体保留为 `local_candidate_preserved_not_staged`，不再使用全量 `retain_for_review`。
- 私密预算/授权/账本/memory/env 仅记录路径与状态，不读取正文。
- 原 C0 1600项副本保留；排除版1599项见 `.codex-tmp/opencode-rework-20261104/c0-ordinary-recovery-20261105/verification.json`。

## 本轮选择性提交路径

- `apps/web/scripts/tests/helpers/retry-processor-worker-child.ts`
- `apps/web/scripts/tests/retry-v2-postgres.test.ts`
- `docs/opencode/2026-11-05/B-D3-C0-C5-EXECUTION-20261105.md`
- `docs/opencode/2026-11-05/C5-DISPOSITION-20261105.json`
- `docs/opencode/2026-11-05/C5-DISPOSITION-20261105.md`
- `docs/superpowers/plans/2026-11-05-processor-retry-and-workspace-closeout.md`
- `workbuddy-expert/lampstage-creative-expert/scripts/vrd-customer/source_audio_scope.py`
- `workbuddy-expert/lampstage-creative-expert/scripts/vrd-customer/source_bindings.py`
- `workbuddy-expert/validation/test_source_audio_scope.py`

## 逐项明细

机器可读逐项记录见同目录 `C5-DISPOSITION-20261105.json`。
未暂存候选均保留原路径和恢复位置，并写明具体原因；不删除、不覆盖、不上传。
