from __future__ import annotations
import json, tempfile, unittest
from pathlib import Path
from scripts.project.init_project import init_project
from scripts.planning.semantic_timeline import SemanticTimeline
from scripts.project.component_graph import ComponentGraph
from scripts.project.recovery import discover_next_step

class ProjectRuntimeTests(unittest.TestCase):
    def test_init_project_layout_and_minimal_records(self):
        with tempfile.TemporaryDirectory() as tmp:
            root = init_project(Path(tmp) / "p", "p1", "Demo")
            for name in ("reference", "components", "runs", "candidates", "results", "qa", "provenance"):
                self.assertTrue((root / name).is_dir())
            self.assertEqual(json.loads((root / "project.json").read_text())["projectId"], "p1")
    def test_timeline_actions_require_observable_state(self):
        timeline = SemanticTimeline(duration=5)
        timeline.add_action("a1", 0, 1, "open sleeve", preconditions=["sleeve_empty"], postconditions=["hand_visible"], evidence=["frame-12"])
        timeline.add_caption("c1", 1, 1, "hello")
        timeline.add_audio("au1", 0, 2, "voice.wav")
        self.assertEqual(len(timeline.to_dict()["events"]), 3)
        with self.assertRaises(ValueError): timeline.add_action("bad", 0, 1, "move")
    def test_component_versions_and_impact_are_immutable(self):
        graph = ComponentGraph(); graph.add_component("base", "shot", "hero")
        graph.add_component("child", "caption", "label", ["base"])
        self.assertEqual(graph.impact_scope("base"), {"base", "child"})
        with self.assertRaises(ValueError): graph.add_component("base", "shot", "changed", parent_version=99)
        graph.add_component("base", "shot", "updated", parent_version=1)
        self.assertEqual(len(graph.history("base")), 2)
    def test_recovery_prefers_failed_local_record(self):
        with tempfile.TemporaryDirectory() as tmp:
            root = init_project(tmp)
            (root / "runs" / "job.json").write_text(json.dumps({"id": "job1", "status": "failed"}))
            result = discover_next_step(root)
            self.assertEqual(result["action"], "inspect_failure"); self.assertFalse(result["network"])

if __name__ == "__main__": unittest.main()
