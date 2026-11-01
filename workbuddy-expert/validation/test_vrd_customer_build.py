"""纯标准库合成包回归；不读真实配置，不运行负载，不访问网络。"""

from __future__ import annotations

import contextlib
import copy
import importlib.util
import io
import json
import os
import subprocess
import sys
import tempfile
import unittest
import zipfile
from pathlib import Path
from unittest.mock import patch

HERE = Path(__file__).resolve().parent
ROOT = HERE.parent.parent
BUILDER = HERE.parent / "build_vrd_customer.py"
TEST_EVIDENCE = ROOT / ".codex-tmp/c07-token-value-fix"
module_spec = importlib.util.spec_from_file_location("vrd_customer_builder", BUILDER)
builder = importlib.util.module_from_spec(module_spec)
module_spec.loader.exec_module(builder)


class CustomerBuildTests(unittest.TestCase):
    def setUp(self):
        temporary_base = TEST_EVIDENCE / "test-runs"
        temporary_base.mkdir(parents=True, exist_ok=True)
        self.temporary = tempfile.TemporaryDirectory(prefix="synthetic-", dir=temporary_base)
        self.base = Path(self.temporary.name).resolve()
        self.assertTrue(self.base.is_relative_to(temporary_base.resolve()))
        self.addCleanup(self.cleanup_fixture)
        self.source, self.output = self.base / "source", self.base / "output"
        self.source.mkdir()
        self.output.mkdir()
        (self.base / "proofs").mkdir()
        self.proof = b"Synthetic test record; no real copyright approval.\n"
        (self.base / "proofs/record.md").write_bytes(self.proof)
        self.plugin = {
            "name": "lampstage-synthetic-expert", "version": "1.2.3-test",
            "agents": ["./agents/main.md"], "skills": ["./skills/test"],
            "avatar": "avatars/test.svg", "dependencies": {"mcpServers": "./.mcp.json"},
        }
        self.mcp = {"mcpServers": {
            "remote": {"type": "streamable-http", "url": "https://example.invalid/mcp",
                       "headers": {"Authorization": "Bearer ${LAMPSTAGE_API_KEY}"}},
            "local": {"type": "stdio", "command": "node", "args": ["./scripts/connector.mjs", "--test"],
                      "env": {"LAMPSTAGE_API_KEY": "${LAMPSTAGE_API_KEY}"}},
        }}
        self.contents = {
            ".codebuddy-plugin/plugin.json": builder.json_bytes(self.plugin),
            ".mcp.json": builder.json_bytes(self.mcp),
            "agents/main.md": b"Synthetic agent.\n",
            "skills/test/SKILL.md": b"Synthetic skill.\n",
            "scripts/connector.mjs": b"throw new Error('SYNTHETIC_PAYLOAD_MUST_NOT_RUN');\n",
            "avatars/test.svg": b'<svg xmlns="http://www.w3.org/2000/svg"/>\n',
            "THIRD_PARTY_NOTICES.md": b"Synthetic notice naming Hypit and RunningHub; preserve these bytes.\n",
        }
        self.spec = {"schema": builder.SCHEMA, "name": self.plugin["name"], "version": self.plugin["version"],
                     "purpose": "private_review", "files": []}
        for target, data in self.contents.items():
            self.add_file(target, data)
        self.manifest = self.base / "manifest.json"

    def cleanup_fixture(self):
        expected = (TEST_EVIDENCE / "test-runs").resolve()
        if not self.base.is_relative_to(expected) or self.base == expected:
            raise RuntimeError("unsafe_test_cleanup")
        self.temporary.cleanup()

    def add_file(self, target, data, source=None):
        source = source or target
        path = self.source / source
        path.parent.mkdir(parents=True, exist_ok=True)
        path.write_bytes(data)
        self.spec["files"].append({
            "source": source, "target": target, "source_sha256": builder.sha(data), "target_sha256": builder.sha(data),
            "origin_type": "first_party", "provenance_references": [], "clearance": "pending",
        })

    def replace_file(self, target, data):
        item = next(item for item in self.spec["files"] if item["target"] == target)
        (self.source / item["source"]).write_bytes(data)
        item["source_sha256"] = item["target_sha256"] = builder.sha(data)

    def approved(self):
        self.spec["purpose"] = "customer_distribution"
        for item in self.spec["files"]:
            item["clearance"] = "approved"
            item["provenance_references"] = [{"path": "proofs/record.md", "sha256": builder.sha(self.proof)}]

    def run_build(self):
        self.manifest.write_bytes(builder.json_bytes(self.spec))
        return builder.build(self.manifest, self.source, self.output)

    def assert_rejected(self, reason=None):
        before = {p.name: p.read_bytes() for p in self.output.iterdir() if p.is_file()}
        result = self.run_build()
        self.assertEqual("failed", result["status"], result)
        if reason:
            self.assertEqual(reason, result["reason"])
        self.assertEqual(before, {p.name: p.read_bytes() for p in self.output.iterdir() if p.is_file()})
        self.assertEqual(list(before), [p.name for p in self.output.iterdir()])
        return result

    def result_files(self, result):
        self.assertEqual("built", result["status"], result)
        directory = self.output / result["directory"]
        report = json.loads((directory / "build-report.json").read_bytes())
        index = json.loads((directory / "FILES.sha256.json").read_bytes())
        archive = directory / report["archive"]
        return directory, report, index, archive

    def test_minimal_private_review_exact_zip_and_hashes(self):
        (self.source / "unlisted.txt").write_bytes(b"Must not be automatically included")
        directory, report, index, archive = self.result_files(self.run_build())
        self.assertTrue(report["non_distributable"])
        self.assertFalse(report["distribution_authorized"])
        self.assertEqual(len(self.spec["files"]), len(report["pending"]))
        self.assertTrue(all(row["reasons"] == ["clearance_pending", "provenance_not_provided"] for row in report["pending"]))
        self.assertEqual(builder.sha(self.manifest.read_bytes()), report["input_manifest_sha256"])
        self.assertIn("dependency_import_graph", report["additional_review_required"])
        self.assertEqual(4, len(list(directory.iterdir())))
        with zipfile.ZipFile(archive) as bundle:
            expected = {f'{self.spec["name"]}/{item["target"]}' for item in self.spec["files"]}
            expected.add(f'{self.spec["name"]}/{builder.PAYLOAD_MANIFEST}')
            self.assertEqual(expected, set(bundle.namelist()))
            for entry in index["files"]:
                data = bundle.read(entry["path"])
                self.assertEqual(entry["sha256"], builder.sha(data))
                self.assertEqual(entry["bytes"], len(data))
            for path, data in self.contents.items():
                self.assertEqual(data, bundle.read(f'{self.spec["name"]}/{path}'))
            payload_manifest = json.loads(bundle.read(f'{self.spec["name"]}/{builder.PAYLOAD_MANIFEST}'))
            self.assertTrue(payload_manifest["non_distributable"])
            self.assertNotIn("provenance_records", payload_manifest)
        self.assertEqual(builder.sha(archive.read_bytes()), report["zip_sha256"])
        self.assertEqual(f'{report["zip_sha256"]}  {archive.name}\n', (directory / "zip.sha256").read_text())
        self.assertNotIn(str(self.base), (directory / "build-report.json").read_text())

    def test_approved_distribution_and_evidence_sidecar(self):
        self.approved()
        _, report, _, archive = self.result_files(self.run_build())
        self.assertFalse(report["non_distributable"])
        self.assertFalse(report["distribution_authorized"])
        self.assertEqual([], report["pending"])
        self.assertEqual(1, len(report["provenance_records"]))
        with zipfile.ZipFile(archive) as bundle:
            self.assertFalse(any("proofs/" in path for path in bundle.namelist()))

    def test_pending_distribution_rejected(self):
        self.spec["purpose"] = "customer_distribution"
        self.assert_rejected("pending_distribution")

    def test_excluded_rejected_in_both_purposes(self):
        self.spec["files"][0]["clearance"] = "excluded"
        for purpose in ("private_review", "customer_distribution"):
            with self.subTest(purpose=purpose):
                self.spec["purpose"] = purpose
                self.assert_rejected("excluded_file")

    def test_approved_without_provenance_rejected(self):
        self.spec["files"][0]["clearance"] = "approved"
        self.assert_rejected("missing_provenance")

    def test_provenance_missing_hash_wrong_or_unsafe(self):
        self.approved()
        for ref, reason in [
            ({"path": "proofs/missing.md", "sha256": builder.sha(self.proof)}, "input_or_io_error"),
            ({"path": "proofs/record.md", "sha256": "0" * 64}, "provenance_hash_mismatch"),
            ({"path": "../record.md", "sha256": "0" * 64}, "unsafe_path"),
        ]:
            with self.subTest(reason=reason):
                for item in self.spec["files"]:
                    item["provenance_references"] = [ref.copy()]
                self.assert_rejected(reason)

    def test_source_hash_mismatch_and_missing(self):
        target = self.source / "agents/main.md"
        target.write_bytes(b"changed")
        self.assert_rejected("hash_mismatch")
        target.unlink()
        self.assert_rejected("input_or_io_error")

    def test_transform_or_invalid_hash_rejected(self):
        item = self.spec["files"][0]
        old = item["target_sha256"]
        item["target_sha256"] = "0" * 64
        self.assert_rejected("transformation_not_supported")
        item["target_sha256"] = old.upper()
        self.assert_rejected("invalid_hash")

    def test_duplicate_sources_targets_and_case_collisions(self):
        original = copy.deepcopy(self.spec)
        for key in ("source", "target"):
            for uppercase in (False, True):
                with self.subTest(key=key, uppercase=uppercase):
                    self.spec = copy.deepcopy(original)
                    self.spec["files"][1][key] = self.spec["files"][0][key].upper() if uppercase else self.spec["files"][0][key]
                    self.assert_rejected("duplicate_path")

    def test_unsafe_paths_rejected_before_read(self):
        original = copy.deepcopy(self.spec)
        for bad in ("/absolute", "C:/absolute", "../outside", "x/../a", "x//a", "./a", "x\\a", "x:stream",
                    "CON", "aux.txt", "CON .txt", "CONIN$", "x/LPT9.md", "x/COM¹.txt", "PROVID~1/a.py",
                    "x/trailing.", "x/trailing ", "x/\x00a"):
            for key in ("source", "target"):
                with self.subTest(path=bad, key=key):
                    self.spec = copy.deepcopy(original)
                    self.spec["files"][0][key] = bad
                    self.assert_rejected("unsafe_path")

    def test_forbidden_paths_and_notices_preserved(self):
        original = copy.deepcopy(self.spec)
        for bad in (".env", ".env.prod", "x/.env.local", ".ssh/config", "secrets.json", "tokens.json", "x/private.pem",
                    "__pycache__/a.pyc", "node_modules/a.js", "vendor/hypit/a.py", "providers/a.py",
                    "scripts/lampstage_mcp.py", "scripts/cost_report.py", "research/a.md", "runninghub/a.py",
                    "credentials.yaml", "secret.txt", "api-key.ini", ".envrc", ".docker/config.json"):
            with self.subTest(path=bad):
                self.spec = copy.deepcopy(original)
                self.spec["files"][0]["source"] = bad
                self.assert_rejected("forbidden_path")

    def test_file_directory_conflict_and_reserved_path(self):
        self.spec["files"][1]["target"] = ".codebuddy-plugin/plugin.json/child"
        self.assert_rejected("path_conflict")
        self.spec["files"][1]["target"] = builder.PAYLOAD_MANIFEST
        self.assert_rejected("reserved_path")
        self.spec["files"][1]["target"] = builder.PAYLOAD_MANIFEST + "/child.txt"
        self.assert_rejected("path_conflict")

    def test_directory_prefix_case_collision(self):
        self.add_file("Case/a.md", b"a")
        self.add_file("case/b.md", b"b")
        self.assert_rejected("case_collision")

    def test_missing_extensionless_entry_not_masked_by_config(self):
        self.add_file("config.json", b"{}")
        self.mcp["mcpServers"]["local"]["args"] = ["scripts/missing-entry", "--config", "config.json"]
        self.replace_file(".mcp.json", builder.json_bytes(self.mcp))
        self.assert_rejected("missing_declared_resource")

    def test_extensionless_static_entry_supported(self):
        self.add_file("scripts/entry", b"synthetic")
        self.mcp["mcpServers"]["local"]["args"] = ["scripts/entry"]
        self.replace_file(".mcp.json", builder.json_bytes(self.mcp))
        self.result_files(self.run_build())

    def test_stdio_entry_must_be_local(self):
        for command, args in [("node", ["https://example.invalid/entry.js"]),
                              ("https://example.invalid/entry", [])]:
            with self.subTest(command=command):
                self.mcp["mcpServers"]["local"]["command"] = command
                self.mcp["mcpServers"]["local"]["args"] = args
                self.replace_file(".mcp.json", builder.json_bytes(self.mcp))
                self.assert_rejected("local_entry_required")

    def test_explicit_source_relocation_preserves_bytes(self):
        item = next(row for row in self.spec["files"] if row["target"] == "agents/main.md")
        (self.source / "origin").mkdir()
        data = (self.source / item["source"]).read_bytes()
        (self.source / "origin/agent.md").write_bytes(data)
        item["source"] = "origin/agent.md"
        _, report, _, archive = self.result_files(self.run_build())
        row = next(row for row in report["files"] if row["target"] == "agents/main.md")
        self.assertEqual("origin/agent.md", row["source"])
        with zipfile.ZipFile(archive) as bundle:
            self.assertEqual(data, bundle.read(f'{self.spec["name"]}/agents/main.md'))
            self.assertFalse(any("origin/" in path for path in bundle.namelist()))

    def test_existing_output_unchanged_and_second_build_refused(self):
        result = self.run_build()
        directory, _, _, _ = self.result_files(result)
        before = {p.name: p.read_bytes() for p in directory.iterdir()}
        self.assertEqual({"status": "failed", "reason": "output_exists"}, self.run_build())
        self.assertEqual(before, {p.name: p.read_bytes() for p in directory.iterdir()})
        self.assertEqual([directory], list(self.output.iterdir()))

    def test_existing_staging_directory_untouched(self):
        self.manifest.write_bytes(builder.json_bytes(self.spec))
        stem = f'{self.spec["name"]}-{self.spec["version"]}-{builder.sha(self.manifest.read_bytes())[:16]}'
        stage = self.output / f".{stem}.building"
        stage.mkdir()
        (stage / "keep").write_bytes(b"previous evidence")
        self.assertEqual({"status": "failed", "reason": "output_exists"}, self.run_build())
        self.assertEqual(b"previous evidence", (stage / "keep").read_bytes())

    def test_output_must_be_disjoint_and_existing(self):
        self.manifest.write_bytes(builder.json_bytes(self.spec))
        for output in (self.source, self.source / "sub", self.base):
            if not output.exists():
                output.mkdir()
            with self.subTest(output=output.name):
                self.assertEqual("overlapping_roots", builder.build(self.manifest, self.source, output)["reason"])
        self.assertEqual("input_or_io_error", builder.build(self.manifest, self.source, self.base / "missing")["reason"])

    def test_missing_native_connector_agent_skill_avatar_resources(self):
        original = copy.deepcopy(self.spec)
        for target in (".mcp.json", ".codebuddy-plugin/plugin.json", "scripts/connector.mjs", "agents/main.md", "skills/test/SKILL.md", "avatars/test.svg"):
            with self.subTest(target=target):
                self.spec = copy.deepcopy(original)
                self.spec["files"] = [item for item in self.spec["files"] if item["target"] != target]
                self.assert_rejected("missing_native_files" if target.startswith(".") else "missing_declared_resource")

    def test_metadata_name_and_version_must_match(self):
        original = self.spec["name"]
        self.spec["name"] = "different-name"
        self.assert_rejected("metadata_mismatch")
        self.spec["name"] = original
        self.spec["version"] = "9.9.9"
        self.assert_rejected("metadata_mismatch")

    def test_external_avatar_not_local_resource(self):
        self.plugin["avatar"] = "https://example.invalid/avatar.png"
        self.replace_file(".codebuddy-plugin/plugin.json", builder.json_bytes(self.plugin))
        self.spec["files"] = [item for item in self.spec["files"] if item["target"] != "avatars/test.svg"]
        self.result_files(self.run_build())

    def test_dynamic_connector_eval_and_unknown_runtime_refused(self):
        for command, args in [("node", ["-e", "synthetic"]), ("python", ["-m", "module"]), ("sh", ["script"])]:
            with self.subTest(command=command):
                self.mcp["mcpServers"]["local"]["command"] = command
                self.mcp["mcpServers"]["local"]["args"] = args
                self.replace_file(".mcp.json", builder.json_bytes(self.mcp))
                self.assert_rejected("missing_declared_resource" if command == "sh" else "dynamic_declaration_unsupported")

    def test_suspected_credentials_never_echoed(self):
        synthetic_value = "SYNTHETIC_SECRET_MUST_NOT_BE_ECHOED"
        for mode in ("json_header", "json_env", "script_literal", "bearer", "url"):
            with self.subTest(mode=mode):
                self.replace_file(".mcp.json", self.contents[".mcp.json"])
                self.replace_file("agents/main.md", self.contents["agents/main.md"])
                if mode == "json_header":
                    value = copy.deepcopy(self.mcp)
                    value["mcpServers"]["remote"]["headers"]["Authorization"] = f"Bearer {synthetic_value}"
                    self.replace_file(".mcp.json", builder.json_bytes(value))
                elif mode == "json_env":
                    value = copy.deepcopy(self.mcp)
                    value["mcpServers"]["local"]["env"]["LAMPSTAGE_API_KEY"] = synthetic_value
                    self.replace_file(".mcp.json", builder.json_bytes(value))
                else:
                    value = {"script_literal": f'const token = "{synthetic_value}";',
                             "bearer": f"Bearer {synthetic_value}", "url": f"https://example.invalid/?token={synthetic_value}"}[mode]
                    self.replace_file("agents/main.md", value.encode())
                result = self.assert_rejected("suspected_credentials")
                self.assertNotIn(synthetic_value, json.dumps(result))

    def test_unrecognized_credential_placeholder_refused(self):
        self.mcp["mcpServers"]["remote"]["headers"]["Authorization"] = "Bearer ${UNKNOWN_TOKEN}"
        self.replace_file(".mcp.json", builder.json_bytes(self.mcp))
        self.assert_rejected("suspected_credentials")

    def test_native_token_schema_and_runtime_headers_end_to_end(self):
        self.mcp["mcpServers"]["remote"]["x-workbuddy"] = {"auth": {
            "type": "token",
            "tokenSchema": {
                "description": {"en": "The key is sent only as a Bearer credential."},
                "fields": [{"key": "LAMPSTAGE_API_KEY", "type": "password", "required": True,
                            "label": {"en": "API key"}, "placeholder": {"en": "Enter in the native form"}}],
            },
        }}
        self.replace_file("scripts/connector.mjs", (
            'const key = process.env.LAMPSTAGE_API_KEY;\n'
            'headers.set("Authorization", `Bearer ${key}`);\n'
            'headers.set("Authorization", "Bearer " + key);\n'
        ).encode())
        self.add_file("scripts/runtime.py", (
            'import os\n'
            'key = os.environ["LAMPSTAGE_API_KEY"]\n'
            'headers = {"Authorization": f"Bearer {key}"}\n'
            'headers = {"Authorization": "Bearer " + key}\n'
        ).encode())
        self.mcp["mcpServers"]["stdlib"] = {"type": "stdio", "command": "python", "args": ["scripts/runtime.py"]}
        self.replace_file(".mcp.json", builder.json_bytes(self.mcp))
        self.result_files(self.run_build())

    def test_runtime_credential_expressions(self):
        cases = [
            'headers.set("Authorization", `Bearer ${key}`);',
            'const headers = {Authorization: `Bearer ${credentials.key}`};',
            'headers.set("Authorization", "Bearer " + key);',
            'const headers = {Authorization: "Bearer " + credentials.key};',
            'headers = {"Authorization": f"Bearer {key}"}',
            'headers = {"Authorization": "Bearer " + key}',
            'const token = `${credentials.key}`;',
            'headers["Authorization"] = `Bearer ${key}`;',
            'headers["Authorization"] = "Bearer " + key',
            'const header = `Authorization: Bearer ${key}`;',
            'const header = "Authorization: Bearer " + key;',
            'header = f"Authorization: Bearer {key}"',
            'headers.set("Authorization", `Bearer ` + key);',
        ]
        for index, source in enumerate(cases):
            with self.subTest(case=index):
                builder.scan_secrets(source.encode())

    def test_sensitive_words_as_object_values_are_not_credential_names(self):
        # 全部是合成费用/显示标签；单行、LF、CRLF 与制表空白同义。
        for whitespace in (" ", "\n    ", "\r\n\t", "\t"):
            for word in ("Token", "password", "Authorization", "ordinary"):
                for field in ("private_library", "current"):
                    for source in (
                        '{"billing_unit": "' + word + '",' + whitespace + '"' + field + '": 0}',
                        "{'unit': '" + word + "'," + whitespace + "'" + field + "': 0}",
                        'const usage = {unit: "' + word + '",' + whitespace + field + ': 0};',
                    ):
                        with self.subTest(whitespace=repr(whitespace), word=word, field=field, source=source):
                            builder.scan_secrets(source.encode())

    def test_short_synthetic_credentials_in_assignments_and_calls_refused(self):
        # 短值仍必须触发拒绝，不能依赖不透明长 Token 的兜底检测。
        for whitespace in (" ", "\n    ", "\r\n\t", "\t"):
            for name in ("token", "password", "Authorization"):
                for source in (
                    name + ' =' + whitespace + '"syn"',
                    '{"' + name + '":' + whitespace + '"syn"}',
                    "{'" + name + "':" + whitespace + "'syn'}",
                    'headers["' + name + '"] =' + whitespace + '"syn"',
                    'headers.set(' + whitespace + '"' + name + '",' + whitespace + '"syn")',
                    'add_header(' + whitespace + "'" + name + "'," + whitespace + "'syn')",
                ):
                    with self.subTest(whitespace=repr(whitespace), name=name, source=source):
                        with self.assertRaisesRegex(builder.Rejected, "^suspected_credentials$"):
                            builder.scan_secrets(source.encode())

    def test_runtime_header_calls_with_whitespace_and_json_templates_unchanged(self):
        for whitespace in (" ", "\n    ", "\r\n\t", "\t"):
            for expression in ('`Bearer ${key}`', 'f"Bearer {key}"', '"Bearer " + key'):
                builder.scan_secrets(('headers.set(' + whitespace + '"Authorization",' + whitespace + expression + ')').encode())
        for name in ("token", "password", "Authorization"):
            for value in builder.PLACEHOLDERS:
                builder.scan_secrets(builder.json_bytes({name: value}), is_json=True)
            for value in ("syn", "Token", "${UNKNOWN_TOKEN}"):
                with self.assertRaisesRegex(builder.Rejected, "^suspected_credentials$"):
                    builder.scan_secrets(builder.json_bytes({name: value}), is_json=True)

    def test_token_unit_in_synthetic_package_preserves_exact_bytes(self):
        synthetic_source = b'const usage = {"unit": "Token",\n "current": 0};\n'
        self.replace_file("scripts/connector.mjs", synthetic_source)
        _, report, _, archive = self.result_files(self.run_build())
        self.assertFalse(report["distribution_authorized"])
        self.assertTrue(report["non_distributable"])
        with zipfile.ZipFile(archive) as bundle:
            self.assertEqual(synthetic_source, bundle.read(f'{self.spec["name"]}/scripts/connector.mjs'))

    def test_bearer_in_natural_explanation(self):
        for text in ("The key is sent only as a Bearer credential.", "Use Bearer authentication in the native form.",
                     "A Bearer token is supplied by the host.", "The Authorization header uses Bearer credentials."):
            builder.scan_secrets(text.encode())
            builder.scan_secrets(builder.json_bytes({"description": text}), is_json=True)

    def test_hardcoded_authorization_and_known_secret_forms_refused(self):
        cases = [
            'headers.set("Authorization", "Bearer short");',
            'headers = {"Authorization": "Bearer short"}',
            'headers = {"Authorization": f"Bearer short"}',
            'headers.set("Authorization", `Bearer short`);',
            'headers.set("Authorization", `Bearer ${"short"}`);',
            'headers.set("Authorization", `Bearer fixed${key}`);',
            'headers.set("Authorization", `Bearer ${key}fixed`);',
            'headers.set("Authorization", "Bearer short" + key);',
            'headers.set("Authorization", "Bearer " + "short");',
            'headers["Authorization"] = "Bearer short";',
            "headers['Authorization'] = 'Bearer short'",
            'const header = "Authorization: Bearer short";',
            'const header = `Authorization: Bearer short`;',
            'Authorization: Bearer short',
            "https://example.invalid/?token=SYNTHETIC_SECRET",
            "-----BEGIN PRIVATE KEY-----\nSYNTHETIC\n-----END PRIVATE KEY-----",
            "sk-SYNTHETIC_ONLY_NOT_A_REAL_KEY",
        ]
        for index, text in enumerate(cases):
            with self.subTest(case=index):
                with self.assertRaisesRegex(builder.Rejected, "^suspected_credentials$"):
                    builder.scan_secrets(text.encode())

    def test_json_runtime_or_prose_values_are_not_credentials(self):
        for value in ("${key}", "Bearer ${key}", "${UNKNOWN_TOKEN}", "Bearer credential", "Bearer short"):
            for config in ({"headers": {"Authorization": value}}, {"env": {"LAMPSTAGE_API_KEY": value}}):
                with self.assertRaisesRegex(builder.Rejected, "^suspected_credentials$"):
                    builder.scan_secrets(builder.json_bytes(config), is_json=True)

    def test_same_validated_bytes_used_after_source_changes(self):
        original_read = builder.read_regular
        reads = []
        expected = self.contents["agents/main.md"]

        def boundary(root, relative, limit):
            data = original_read(root, relative, limit)
            reads.append((root, relative))
            if root == self.source and relative == "agents/main.md":
                (root / relative).write_bytes(b"CHANGED_AFTER_VALIDATED_READ")
            return data

        with patch.object(builder, "read_regular", side_effect=boundary):
            _, _, _, archive = self.result_files(self.run_build())
        self.assertEqual(1, reads.count((self.source, "agents/main.md")))
        with zipfile.ZipFile(archive) as bundle:
            self.assertEqual(expected, bundle.read(f'{self.spec["name"]}/agents/main.md'))
        self.assertNotEqual(expected, (self.source / "agents/main.md").read_bytes())

    def test_failure_during_publish_cleans_only_owned_stage(self):
        unrelated = self.output / "keep.txt"
        unrelated.write_bytes(b"do not change")
        with patch.object(builder, "publish_no_replace", side_effect=OSError("synthetic failure")):
            self.assert_rejected("input_or_io_error")
        self.assertEqual(b"do not change", unrelated.read_bytes())

    def test_destination_created_at_publish_is_not_overwritten(self):
        original = builder.publish_no_replace

        def collision(stage, destination):
            destination.mkdir()
            (destination / "keep.txt").write_bytes(b"concurrent owner")
            original(stage, destination)

        with patch.object(builder, "publish_no_replace", side_effect=collision):
            result = self.run_build()
        self.assertEqual("failed", result["status"])
        dirs = list(self.output.iterdir())
        self.assertEqual(1, len(dirs))
        self.assertEqual(b"concurrent owner", (dirs[0] / "keep.txt").read_bytes())

    def test_symlink_file_directory_manifest_and_output_refused(self):
        target = self.base / "outside.md"
        target.write_bytes(self.contents["agents/main.md"])
        file_link = self.source / "agents/main.md"
        file_link.unlink()
        try:
            os.symlink(target, file_link)
        except OSError as failure:
            self.skipTest(f"real symlink unavailable: errno={failure.errno}, winerror={getattr(failure, 'winerror', None)}")
        self.assert_rejected("unsafe_file")
        file_link.unlink()
        (self.source / "agents").rmdir()
        outside_dir = self.base / "outside"
        outside_dir.mkdir()
        (outside_dir / "main.md").write_bytes(self.contents["agents/main.md"])
        os.symlink(outside_dir, self.source / "agents", target_is_directory=True)
        self.assert_rejected("unsafe_file")
        linked_output = self.base / "linked-output"
        os.symlink(self.output, linked_output, target_is_directory=True)
        self.assertEqual("unsafe_directory", builder.build(self.manifest, self.source, linked_output)["reason"])
        linked_manifest = self.base / "linked-manifest.json"
        os.symlink(self.manifest, linked_manifest)
        self.assertEqual("unsafe_file", builder.build(linked_manifest, self.source, self.output)["reason"])

    @unittest.skipUnless(os.name == "nt", "Windows junction only")
    def test_real_windows_junction_refused(self):
        # 只创建本测试临时树中的 junction；不枚举或递归移动任何外部路径。
        outside = self.base / "junction-target"
        outside.mkdir()
        target_file = outside / "main.md"
        target_file.write_bytes(self.contents["agents/main.md"])
        (self.source / "agents/main.md").unlink()
        (self.source / "agents").rmdir()
        junction = self.source / "agents"
        self.assertTrue(junction.parent.resolve().is_relative_to(self.base))
        self.assertTrue(outside.resolve().is_relative_to(self.base))
        completed = subprocess.run([os.environ.get("COMSPEC", "cmd.exe"), "/d", "/c", "mklink", "/J",
                                    str(junction), str(outside)], capture_output=True,
                                   env={"SystemRoot": os.environ.get("SystemRoot", "C:\\Windows")}, timeout=10)
        if completed.returncode != 0:
            self.skipTest("real junction creation unavailable")
        try:
            self.assertTrue(junction.lstat().st_file_attributes & 0x400)
            self.assertEqual(outside, junction.resolve())
            self.assert_rejected("unsafe_file")
        finally:
            # 非递归 rmdir 仅移除已确认的 junction，不将目标交给递归清理器。
            self.assertTrue(junction.parent.resolve().is_relative_to(self.base))
            self.assertTrue(junction.lstat().st_file_attributes & 0x400)
            os.rmdir(junction)
        self.assertFalse(os.path.lexists(junction))
        self.assertEqual(self.contents["agents/main.md"], target_file.read_bytes())
        witness = {
            "kind": "real_windows_directory_junction", "creation": "cmd_mklink_J",
            "source_parent": "source/agents", "target": "junction-target",
            "both_inside_owned_synthetic_root": True, "reparse_attribute_confirmed": True,
            "build_rejection": "unsafe_file", "junction_removed_nonrecursively": True,
            "target_bytes_unchanged_after_unlink": True,
            "target_sha256": builder.sha(target_file.read_bytes()),
        }
        record = TEST_EVIDENCE / f"junction-witness-{self.base.name}.json"
        with record.open("x", encoding="utf-8") as stream:
            json.dump(witness, stream, indent=2)
            stream.write("\n")

    def test_nonregular_file_refused(self):
        (self.source / "agents/main.md").unlink()
        (self.source / "agents/main.md").mkdir()
        self.assert_rejected("unsafe_file")

    def test_manifest_strict_fields_and_duplicate_json_keys(self):
        self.spec["unexpected"] = True
        self.assert_rejected("invalid_manifest")
        self.manifest.write_bytes(b'{"schema":1,"schema":2}')
        self.assertEqual("invalid_json", builder.build(self.manifest, self.source, self.output)["reason"])

    def test_size_limit(self):
        self.replace_file("agents/main.md", b"x" * 2048)
        with patch.object(builder, "MAX_FILE", 1024):
            self.assert_rejected("size_limit")

    def test_reproducible_zip_in_separate_empty_output_roots(self):
        first = self.run_build()
        first_directory, _, _, first_archive = self.result_files(first)
        second_output = self.base / "second-output"
        second_output.mkdir()
        self.output = second_output
        _, _, _, second_archive = self.result_files(self.run_build())
        self.assertEqual(first_archive.read_bytes(), second_archive.read_bytes())
        self.assertTrue(first_directory.exists())

    def test_cli_success_failure_safe_output_and_no_payload_execution(self):
        self.manifest.write_bytes(builder.json_bytes(self.spec))
        command = [sys.executable, "-B", str(BUILDER), "--manifest", str(self.manifest),
                   "--source-root", str(self.source), "--output-dir", str(self.output)]
        env = {"SystemRoot": os.environ.get("SystemRoot", ""), "PYTHONUTF8": "1"}
        completed = subprocess.run(command, capture_output=True, env=env, timeout=15)
        self.assertEqual(0, completed.returncode, completed.stderr)
        self.assertEqual(b"", completed.stderr)
        self.assertEqual("built", json.loads(completed.stdout)["status"])
        again = subprocess.run(command, capture_output=True, env=env, timeout=15)
        self.assertEqual(1, again.returncode)
        self.assertEqual("output_exists", json.loads(again.stdout)["reason"])
        self.assertNotIn(b"SYNTHETIC_PAYLOAD_MUST_NOT_RUN", completed.stdout + completed.stderr)
        self.assertEqual(b"", again.stderr)

    def test_cli_invalid_arguments_do_not_echo(self):
        output = io.StringIO()
        with contextlib.redirect_stdout(output):
            self.assertEqual(1, builder.main(["--SYNTHETIC_SECRET_ARGUMENT"]))
        self.assertEqual({"status": "failed", "reason": "invalid_arguments"}, json.loads(output.getvalue()))


if __name__ == "__main__":
    unittest.main(verbosity=2)
