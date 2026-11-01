from __future__ import annotations

import unittest

from scripts.project.component_graph import ComponentGraph
from scripts.project.component_records import (
    REUSABLE_COMPONENT_KINDS,
    build_component_record,
    compute_variant_impact,
    validate_component_record,
)


class ComponentRecordTests(unittest.TestCase):
    def _record(self, graph: ComponentGraph, component_id: str, kind: str, *, parent_version=None):
        return build_component_record(
            graph,
            component_id=component_id,
            kind=kind,
            semantic_role=f"{kind} role",
            owner="studio-team",
            rights={"status": "licensed", "scope": "internal"},
            input_hashes=(f"sha256:{component_id}-input",),
            provider_suitability=("mock.offline",),
            known_limitations=("synthetic fixture",),
            parent_version=parent_version,
        )

    def test_builds_all_reusable_component_kinds_with_required_metadata(self):
        graph = ComponentGraph()
        for kind in sorted(REUSABLE_COMPONENT_KINDS):
            record = self._record(graph, f"{kind}-01", kind)
            payload = record.to_dict()
            validate_component_record(payload)
            self.assertEqual(payload["kind"], kind)
            self.assertEqual(payload["owner"], "studio-team")
            self.assertEqual(payload["inputHashes"], [f"sha256:{kind}-01-input"])
            self.assertEqual(payload["providerSuitability"], ["mock.offline"])

    def test_rejects_missing_owner_or_rights(self):
        graph = ComponentGraph()
        with self.assertRaises(ValueError):
            build_component_record(
                graph,
                component_id="missing-owner",
                kind="script",
                semantic_role="voiceover",
                owner="",
                rights={"status": "licensed"},
            )
        with self.assertRaises(ValueError):
            build_component_record(
                graph,
                component_id="missing-rights",
                kind="script",
                semantic_role="voiceover",
                owner="studio-team",
                rights={},
            )

    def test_child_record_keeps_parent_version_and_hash(self):
        graph = ComponentGraph()
        base = self._record(graph, "script-main", "script")
        child = self._record(graph, "script-main", "script", parent_version=1)
        self.assertEqual(child.version, 2)
        self.assertEqual(child.provenance["parentVersion"], "1")
        self.assertEqual(child.provenance["parentHash"], base.provenance["contentHash"])
        self.assertEqual(len(graph.history("script-main")), 2)

    def test_variant_impact_reports_locked_conflicts(self):
        graph = ComponentGraph()
        graph.add_component("base-shot", "shot", "hero")
        graph.add_component("caption-main", "caption", "headline", ["base-shot"])
        graph.add_component("broll-main", "broll", "support", ["caption-main"])
        impact = compute_variant_impact(graph, changed=("base-shot",), locked=("caption-main",))
        self.assertEqual(impact.changed, frozenset({"base-shot"}))
        self.assertEqual(impact.locked, frozenset({"caption-main"}))
        self.assertEqual(impact.impacted, frozenset({"base-shot", "caption-main", "broll-main"}))
        self.assertEqual(impact.blocked, frozenset({"caption-main"}))


if __name__ == "__main__":
    unittest.main(verbosity=2)
