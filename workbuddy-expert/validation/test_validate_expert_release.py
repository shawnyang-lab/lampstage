import hashlib
import json
import subprocess
import sys
import tempfile
import unittest
import warnings
import zipfile
from pathlib import Path
from unittest.mock import patch

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))
import validate_expert_release as validator


class OfflineValidatorTests(unittest.TestCase):
    def setUp(self):
        self.temp = tempfile.TemporaryDirectory()
        self.assertTrue(Path(self.temp.name).resolve().is_relative_to(Path(tempfile.gettempdir()).resolve()))
        self.addCleanup(self.temp.cleanup)
        root = Path(self.temp.name)
        self.source = root / "lampstage-creative-expert"
        files = {
            ".mcp.json": b'{"mcpServers":{"lampstage":{}}}',
            ".codebuddy-plugin/plugin.json": json.dumps({"name": self.source.name, "version": "0.10.1", "agents": ["./agents/expert.md"], "skills": ["./skills/demo"], "dependencies": {"mcpServers": "./.mcp.json"}}).encode(),
            "agents/expert.md": b"agent",
            "skills/demo/SKILL.md": b"skill",
            "scripts/lampstage-http.mjs": b"// fixture",
        }
        for name, data in files.items():
            target = self.source / name
            target.parent.mkdir(parents=True, exist_ok=True)
            target.write_bytes(data)
        # 合成样例固定自己的连接器摘要；真实入口使用发布基线常量。
        self.release_old_pin = validator.EXPECTED_CONNECTOR_SHA256
        connector_pin = patch.object(validator, "EXPECTED_CONNECTOR_SHA256",
                                     hashlib.sha256(files[".mcp.json"]).hexdigest(), create=True)
        connector_pin.start()
        self.addCleanup(connector_pin.stop)
        self.archive = root / "release.zip"
        with zipfile.ZipFile(self.archive, "w") as bundle:
            for name, data in files.items():
                bundle.writestr(f"{self.source.name}/{name}", data)
        self.digest = hashlib.sha256(self.archive.read_bytes()).hexdigest()
        self.manifest = root / "manifest.json"
        self.data = {"version": "0.10.1", "archive": self.archive.name, "sha256": self.digest,
                     "entry_count": len(files), "entries": [{"path": f"{self.source.name}/{name}", "sha256": hashlib.sha256(data).hexdigest(), "bytes": len(data)} for name, data in files.items()]}
        self.save()
        self.node = root / "node.exe"
        self.node.write_bytes(b"mock")

    def save(self):
        self.manifest.write_text(json.dumps(self.data), encoding="utf-8")

    def use_new_version(self):
        connector = {"mcpServers": {
            "lampstage": {"type": "streamable-http"},
            "lampstage-local-upload": {"type": "stdio", "command": "node",
                                       "args": ["./scripts/lampstage-http.mjs", "--local-upload-only"]}}}
        (self.source / ".mcp.json").write_text(json.dumps(connector), encoding="utf-8")
        plugin = self.source / ".codebuddy-plugin/plugin.json"
        registration = json.loads(plugin.read_text(encoding="utf-8"))
        registration["version"] = "0.11.0"
        plugin.write_text(json.dumps(registration), encoding="utf-8")
        with zipfile.ZipFile(self.archive, "w") as bundle:
            for item in self.data["entries"]:
                data = (self.source / item["path"].split("/", 1)[1]).read_bytes()
                bundle.writestr(item["path"], data)
                item.update(sha256=hashlib.sha256(data).hexdigest(), bytes=len(data))
        self.digest = hashlib.sha256(self.archive.read_bytes()).hexdigest()
        self.data.update(version="0.11.0", sha256=self.digest)
        self.save()
        return hashlib.sha256((self.source / ".mcp.json").read_bytes()).hexdigest()

    def rpc_output(self, names, *, version="0.11.0", server_name=None):
        info = {"version": version}
        if server_name is not None:
            info["name"] = server_name
        lines = [
            {"jsonrpc": "2.0", "id": 1, "result": {"serverInfo": info}},
            {"jsonrpc": "2.0", "id": 2, "result": {"tools": [{"name": name} for name in names]}},
        ]
        return ("\n".join(json.dumps(line) for line in lines) + "\n").encode("utf-8")

    def run_new_version(self, second=None, *, connector_pin=None):
        pin = connector_pin or self.use_new_version()
        first = subprocess.CompletedProcess([], 0, self.rpc_output(validator.EXPECTED_TOOLS), b"")
        if second is None:
            second = subprocess.CompletedProcess([], 0,
                self.rpc_output(["upload_local_asset", "check_local_upload_connection"],
                                server_name="lampstage-local-upload"), b"")
        with patch.object(validator, "EXPECTED_CONNECTOR_SHA256_0110", pin, create=True), \
             patch.object(validator.subprocess, "run", side_effect=[first, second]) as run:
            result = validator.validate(self.archive, self.source, self.manifest,
                                        self.digest, "0.11.0", self.node)
        return result, run

    def run_check(self, **overrides):
        args = dict(archive=self.archive, source=self.source, manifest=self.manifest,
                    expected_sha256=self.digest, expected_version="0.10.1", node=self.node)
        args.update(overrides)
        with patch.object(validator.subprocess, "run", return_value=subprocess.CompletedProcess([], 0,
                json.dumps({"jsonrpc":"2.0","id":1,"result":{"serverInfo":{"version":"0.10.1"}}}) + "\n" +
                json.dumps({"jsonrpc":"2.0","id":2,"result":{"tools":[{"name": n} for n in validator.EXPECTED_TOOLS]}}) + "\n", "")) as run:
            run.return_value.stdout = run.return_value.stdout.encode("utf-8")
            run.return_value.stderr = b""
            result = validator.validate(**args)
        return result, run

    def test_valid_fixture(self):
        result, run = self.run_check()
        self.assertEqual(result["status"], "verified")
        self.assertFalse(result["installed"])
        self.assertEqual(run.call_count, 1)

    def test_hash_and_empty_entries_fail_before_node(self):
        for digest in ("", "0" * 64):
            result, run = self.run_check(expected_sha256=digest)
            self.assertEqual(result["status"], "failed")
            run.assert_not_called()
        self.data["entries"] = []
        self.data["entry_count"] = 0
        self.save()
        result, run = self.run_check()
        self.assertEqual(result["status"], "failed")
        run.assert_not_called()

    def test_duplicate_extra_and_changed_source_fail(self):
        original = list(self.data["entries"])
        for entries in (original + [original[0]], original[:-1]):
            self.data["entries"] = entries
            self.data["entry_count"] = len(entries)
            self.save()
            result, run = self.run_check()
            self.assertEqual(result["status"], "failed")
            run.assert_not_called()
        self.data["entries"] = original
        self.data["entry_count"] = len(original)
        self.save()
        (self.source / "agents/expert.md").write_bytes(b"other")
        result, run = self.run_check()
        self.assertEqual(result["status"], "failed")
        run.assert_not_called()

    def test_duplicate_zip_member_and_crc_fail(self):
        with warnings.catch_warnings():
            warnings.simplefilter("ignore", UserWarning)
            with zipfile.ZipFile(self.archive, "a") as bundle:
                bundle.writestr(f"{self.source.name}/agents/expert.md", b"agent")
        self.digest = hashlib.sha256(self.archive.read_bytes()).hexdigest()
        self.data["sha256"] = self.digest
        self.save()
        result, run = self.run_check()
        self.assertEqual(result["status"], "failed")
        run.assert_not_called()

        with zipfile.ZipFile(self.archive, "w", compression=zipfile.ZIP_STORED) as bundle:
            for entry in self.data["entries"]:
                bundle.writestr(entry["path"], (self.source / entry["path"].split("/", 1)[1]).read_bytes())
        with zipfile.ZipFile(self.archive) as bundle:
            header = bundle.getinfo(f"{self.source.name}/agents/expert.md").header_offset
        payload = bytearray(self.archive.read_bytes())
        # 修改成员内容而非文件名，保留中央目录 CRC 来真正触发校验失败。
        position = header + 30 + int.from_bytes(payload[header + 26:header + 28], "little") + int.from_bytes(payload[header + 28:header + 30], "little")
        payload[position] = ord("x")
        self.archive.write_bytes(payload)
        self.digest = hashlib.sha256(payload).hexdigest()
        self.data["sha256"] = self.digest
        self.save()
        result, run = self.run_check()
        self.assertEqual(result["status"], "failed")
        self.assertEqual(result["reason"], "evidence_error")
        run.assert_not_called()

    def test_node_fail_closed(self):
        for completed in (subprocess.CompletedProcess([], 0, "", ""),
                          subprocess.CompletedProcess([], None, "", ""),
                          subprocess.CompletedProcess([], False, "", ""),
                          subprocess.CompletedProcess([], True, "", "")):
            with patch.object(validator.subprocess, "run", return_value=completed):
                self.assertEqual(validator.validate(self.archive,self.source,self.manifest,self.digest,"0.10.1",self.node)["status"], "failed")
        for failure in (PermissionError("secret-path"), RuntimeError("secret-url")):
            with patch.object(validator.subprocess, "run", side_effect=failure):
                result = validator.validate(self.archive,self.source,self.manifest,self.digest,"0.10.1",self.node)
            self.assertEqual(result["status"], "failed")
            self.assertNotIn("secret", json.dumps(result))

    def test_same_count_wrong_tool_fails(self):
        names = list(validator.EXPECTED_TOOLS)
        names[-1] = "wrong_tool"
        output = "\n".join((json.dumps({"jsonrpc":"2.0","id":1,"result":{"serverInfo":{"version":"0.10.1"}}}),
                            json.dumps({"jsonrpc":"2.0","id":2,"result":{"tools":[{"name": n} for n in names]}})))
        with patch.object(validator.subprocess,"run",return_value=subprocess.CompletedProcess([],0,output.encode("utf-8"),b"")):
            result = validator.validate(self.archive,self.source,self.manifest,self.digest,"0.10.1",self.node)
        self.assertEqual(result["status"], "failed")

    def test_extra_source_cache_file_cannot_be_silently_skipped(self):
        extra = self.source / "__pycache__/extra.pyc"
        extra.parent.mkdir()
        extra.write_bytes(b"extra")
        result, run = self.run_check()
        self.assertEqual(result["status"], "failed")
        run.assert_not_called()

    def test_changed_native_registration_fails_even_with_updated_archive_hash(self):
        (self.source / ".mcp.json").write_text('{"mcpServers":{"lampstage":{"command":"other"}}}', encoding="utf-8")
        with zipfile.ZipFile(self.archive, "w") as bundle:
            for item in self.data["entries"]:
                data = (self.source / item["path"].split("/", 1)[1]).read_bytes()
                bundle.writestr(item["path"], data)
                item.update(sha256=hashlib.sha256(data).hexdigest(), bytes=len(data))
        self.digest = hashlib.sha256(self.archive.read_bytes()).hexdigest()
        self.data["sha256"] = self.digest
        self.save()
        result, run = self.run_check()
        self.assertEqual(result["status"], "failed")
        run.assert_not_called()

    def test_file_read_refusal_stops_without_retry_or_raw_diagnostic(self):
        real_open = Path.open
        denied = []
        target = self.source / "agents/expert.md"

        def guarded_open(path, *args, **kwargs):
            if path == target:
                denied.append(path)
                raise PermissionError("private blocked resource")
            return real_open(path, *args, **kwargs)

        with patch.object(Path, "open", guarded_open):
            result, run = self.run_check()
        self.assertEqual(result["status"], "failed")
        self.assertEqual(denied, [target])
        self.assertNotIn("private", json.dumps(result))
        run.assert_not_called()

    def test_directory_scan_refusal_is_not_suppressed(self):
        with patch.object(validator.os, "scandir", side_effect=PermissionError("private directory")) as scan:
            result, run = self.run_check()
        self.assertEqual(result["status"], "failed")
        self.assertEqual(scan.call_count, 1)
        self.assertNotIn("private", json.dumps(result))
        run.assert_not_called()

    def test_control_character_member_name_is_unsafe(self):
        self.assertFalse(validator.safe_path("lampstage-creative-expert/bad\nname"))

    def test_utf8_handshake_does_not_depend_on_windows_locale(self):
        output = "\n".join((json.dumps({"jsonrpc": "2.0", "id": 1, "result": {"serverInfo": {"version": "0.10.1"}}}),
                            json.dumps({"jsonrpc": "2.0", "id": 2, "result": {"tools": [{"name": n, "description": "明确保留停顿 – 不重复提交"} for n in validator.EXPECTED_TOOLS]}}, ensure_ascii=False)))
        with patch.object(validator.subprocess, "run", return_value=subprocess.CompletedProcess([], 0, output.encode("utf-8"), b"")) as run:
            result = validator.validate(self.archive, self.source, self.manifest, self.digest, "0.10.1", self.node)
        self.assertEqual(result["status"], "verified")
        self.assertIsInstance(run.call_args.kwargs["input"], bytes)
        self.assertNotIn("text", run.call_args.kwargs)
        self.assertEqual(set(run.call_args.kwargs["env"]), {"SystemRoot"})

    def test_invalid_utf8_output_fails_without_exposing_bytes(self):
        with patch.object(validator.subprocess, "run", return_value=subprocess.CompletedProcess([], 0, b"\xff private-output", b"")):
            result = validator.validate(self.archive, self.source, self.manifest, self.digest, "0.10.1", self.node)
        self.assertEqual(result["status"], "failed")
        self.assertNotIn("private", json.dumps(result))

    def test_release_connector_pins_are_frozen(self):
        self.assertEqual(self.release_old_pin,
                         "cc473cd538a3736104af3fef42ffa7c7ffb0cc38f4cceba915c8db202ba1c60f")
        self.assertEqual(validator.EXPECTED_CONNECTOR_SHA256_0110,
                         "06c94e293638fcbf6a1e31acda0cc21bb282a38bcd94fae4064b40ae59c38408")

    def test_new_version_checks_both_local_modes_and_reports_scope(self):
        result, run = self.run_new_version()
        self.assertEqual(result["status"], "verified")
        self.assertEqual(result["local_upload_tool_count"], 2)
        self.assertEqual(result["declared_connection_count"], 2)
        self.assertEqual(result["declared_combined_tool_count"], 29)
        self.assertEqual(result.get("declared_remote_tool_count"), 27)
        self.assertIs(result.get("remote_live_verified"), False)
        self.assertIn("local_upload_only", result["handshake"])
        self.assertIn("default", result["handshake"])
        self.assertIs(result["online_verified"], False)
        self.assertIs(result["installed"], False)
        self.assertEqual(run.call_count, 2)
        self.assertEqual(run.call_args_list[0].args[0], [str(self.node), str(self.source / "scripts/lampstage-http.mjs")])
        self.assertEqual(run.call_args_list[1].args[0], [str(self.node), str(self.source / "scripts/lampstage-http.mjs"), "--local-upload-only"])
        for call in run.call_args_list:
            self.assertEqual(set(call.kwargs["env"]), {"SystemRoot"})
            self.assertNotIn(b"tools/call", call.kwargs["input"])

    def test_unknown_version_is_rejected_before_io(self):
        # 0.12.0 已成为真实版本（S6 供应商隐藏），改用尚不存在的版本号。
        result, run = self.run_check(expected_version="0.13.0")
        self.assertEqual(result["reason"], "invalid_expected_version")
        run.assert_not_called()

    def test_version_pins_cannot_cross(self):
        self.use_new_version()
        with patch.object(validator, "EXPECTED_CONNECTOR_SHA256_0110", validator.EXPECTED_CONNECTOR_SHA256, create=True):
            result, run = self.run_check(expected_version="0.11.0")
        self.assertEqual(result["status"], "failed")
        run.assert_not_called()
        with self.assertRaises(validator.Rejected):
            validator.check_registration(self.source, {item["path"] for item in self.data["entries"]}, "0.10.1")

    def test_new_mode_failure_stops_after_second_process(self):
        self.use_new_version()
        bad_outputs = (
            subprocess.CompletedProcess([], 0, b"", b""),
            subprocess.CompletedProcess([], 1, b"", b""),
            subprocess.CompletedProcess([], 0, self.rpc_output(["upload_local_asset", "upload_local_asset"], server_name="lampstage-local-upload"), b""),
            subprocess.CompletedProcess([], 0, self.rpc_output(["upload_local_asset", "wrong_tool"], server_name="lampstage-local-upload"), b""),
            subprocess.CompletedProcess([], 0, self.rpc_output(["upload_local_asset", "check_local_upload_connection"], server_name="wrong-server"), b""),
            subprocess.CompletedProcess([], 0, self.rpc_output(["upload_local_asset", "check_local_upload_connection"], version="0.10.1", server_name="lampstage-local-upload"), b""),
        )
        pin = hashlib.sha256((self.source / ".mcp.json").read_bytes()).hexdigest()
        for second in bad_outputs:
            with self.subTest(second=second):
                result, run = self.run_new_version(second, connector_pin=pin)
                self.assertEqual(result["status"], "failed")
                self.assertEqual(run.call_count, 2)

    def use_patch_version(self):
        pin = self.use_new_version()
        plugin = self.source / ".codebuddy-plugin/plugin.json"
        registration = json.loads(plugin.read_text(encoding="utf-8"))
        registration["version"] = "0.11.1"
        plugin.write_text(json.dumps(registration), encoding="utf-8")
        with zipfile.ZipFile(self.archive, "w") as bundle:
            for item in self.data["entries"]:
                data = (self.source / item["path"].split("/", 1)[1]).read_bytes()
                bundle.writestr(item["path"], data)
                item.update(sha256=hashlib.sha256(data).hexdigest(), bytes=len(data))
        self.digest = hashlib.sha256(self.archive.read_bytes()).hexdigest()
        self.data.update(version="0.11.1", sha256=self.digest)
        self.save()
        return pin

    def run_patch_version(self, *, default_version="0.11.1", upload_version="0.11.1", connector_pin=None):
        pin = connector_pin or self.use_patch_version()
        first = subprocess.CompletedProcess([], 0,
            self.rpc_output(validator.EXPECTED_TOOLS, version=default_version), b"")
        second = subprocess.CompletedProcess([], 0,
            self.rpc_output(validator.LOCAL_UPLOAD_TOOLS, version=upload_version,
                            server_name="lampstage-local-upload"), b"")
        with patch.object(validator, "EXPECTED_CONNECTOR_SHA256_0110", pin), \
             patch.object(validator.subprocess, "run", side_effect=[first, second]) as run:
            result = validator.validate(self.archive, self.source, self.manifest,
                                        self.digest, "0.11.1", self.node)
        return result, run

    def test_patch_version_preserves_connector_and_verifies_both_local_modes(self):
        result, run = self.run_patch_version()
        self.assertEqual(result["status"], "verified")
        self.assertEqual(result["version"], "0.11.1")
        self.assertEqual(result["tool_count"], 28)
        self.assertEqual(result["local_upload_tool_count"], 2)
        self.assertEqual(result["declared_connection_count"], 2)
        self.assertEqual(result["declared_combined_tool_count"], 29)
        self.assertEqual(result["declared_remote_tool_count"], 27)
        for flag in ("installed", "online_verified", "workbuddy_import_verified", "remote_live_verified"):
            self.assertIs(result[flag], False)
        self.assertEqual(result["handshake"], "local_bundled_bridge_default_and_local_upload_only")
        self.assertEqual(run.call_count, 2)
        self.assertEqual(run.call_args_list[1].args[0][-1], "--local-upload-only")
        for call in run.call_args_list:
            self.assertNotIn(b"tools/call", call.kwargs["input"])

    def test_patch_version_rejects_older_server_version_in_each_mode(self):
        for mode in ("default", "upload"):
            with self.subTest(mode=mode):
                kwargs = {"default_version": "0.11.0"} if mode == "default" else {"upload_version": "0.11.0"}
                result, run = self.run_patch_version(**kwargs)
                self.assertEqual(result["status"], "failed")
                self.assertEqual(result["reason"], "node_failed")
                self.assertEqual(run.call_count, 1 if mode == "default" else 2)

    def test_patch_version_rejects_changed_connector_even_with_updated_archive(self):
        pin = self.use_patch_version()
        connector = self.source / ".mcp.json"
        connector.write_bytes(connector.read_bytes() + b" ")
        with zipfile.ZipFile(self.archive, "w") as bundle:
            for item in self.data["entries"]:
                data = (self.source / item["path"].split("/", 1)[1]).read_bytes()
                bundle.writestr(item["path"], data)
                item.update(sha256=hashlib.sha256(data).hexdigest(), bytes=len(data))
        self.digest = hashlib.sha256(self.archive.read_bytes()).hexdigest()
        self.data["sha256"] = self.digest
        self.save()
        result, run = self.run_patch_version(connector_pin=pin)
        self.assertEqual(result["reason"], "native_connector_changed")
        run.assert_not_called()

    def run_patch_0112(self, *, version="0.11.2", default_version=None, upload_version=None):
        pin = self.use_patch_version()
        plugin = self.source / ".codebuddy-plugin/plugin.json"
        registration = json.loads(plugin.read_text(encoding="utf-8"))
        registration["version"] = version
        plugin.write_text(json.dumps(registration), encoding="utf-8")
        with zipfile.ZipFile(self.archive, "w") as bundle:
            for item in self.data["entries"]:
                data = (self.source / item["path"].split("/", 1)[1]).read_bytes()
                bundle.writestr(item["path"], data)
                item.update(sha256=hashlib.sha256(data).hexdigest(), bytes=len(data))
        self.digest = hashlib.sha256(self.archive.read_bytes()).hexdigest()
        self.data.update(version=version, sha256=self.digest)
        self.save()
        first = subprocess.CompletedProcess([], 0,
            self.rpc_output(validator.EXPECTED_TOOLS, version=default_version or version), b"")
        second = subprocess.CompletedProcess([], 0,
            self.rpc_output(validator.LOCAL_UPLOAD_TOOLS, version=upload_version or version,
                            server_name="lampstage-local-upload"), b"")
        with patch.object(validator, "EXPECTED_CONNECTOR_SHA256_0110", pin), \
             patch.object(validator.subprocess, "run", side_effect=[first, second]) as run:
            result = validator.validate(self.archive, self.source, self.manifest,
                                        self.digest, version, self.node)
        return result, run

    def test_patch_0112_preserves_connector_and_reports_offline_scope(self):
        result, run = self.run_patch_0112()
        self.assertEqual(result["status"], "verified")
        self.assertEqual(result["version"], "0.11.2")
        self.assertEqual(result["tool_count"], 28)
        self.assertEqual(result["local_upload_tool_count"], 2)
        self.assertEqual(result["declared_connection_count"], 2)
        self.assertEqual(result["declared_combined_tool_count"], 29)
        self.assertEqual(result["declared_remote_tool_count"], 27)
        for flag in ("installed", "online_verified", "workbuddy_import_verified", "remote_live_verified"):
            self.assertIs(result[flag], False)
        self.assertEqual(run.call_count, 2)
        self.assertEqual(run.call_args_list[1].args[0][-1], "--local-upload-only")
        for call in run.call_args_list:
            self.assertNotIn(b"tools/call", call.kwargs["input"])

    def test_patch_0112_rejects_old_server_version_in_both_modes(self):
        for mode in ("default", "upload"):
            with self.subTest(mode=mode):
                kwargs = {"default_version": "0.11.1"} if mode == "default" else {"upload_version": "0.11.1"}
                result, run = self.run_patch_0112(**kwargs)
                self.assertEqual(result["reason"], "node_failed")
                self.assertEqual(run.call_count, 1 if mode == "default" else 2)

    def test_patch_0113_preserves_connector_and_reports_offline_scope(self):
        result, run = self.run_patch_0112(version="0.11.3")
        self.assertEqual(result["status"], "verified")
        self.assertEqual(result["version"], "0.11.3")
        self.assertEqual(result["tool_count"], 28)
        self.assertEqual(result["local_upload_tool_count"], 2)
        self.assertEqual(result["declared_connection_count"], 2)
        self.assertEqual(result["declared_combined_tool_count"], 29)
        self.assertEqual(result["declared_remote_tool_count"], 27)
        for flag in ("installed", "online_verified", "workbuddy_import_verified", "remote_live_verified"):
            self.assertIs(result[flag], False)
        self.assertEqual(result["handshake"], "local_bundled_bridge_default_and_local_upload_only")
        self.assertEqual(run.call_count, 2)
        self.assertEqual(run.call_args_list[1].args[0][-1], "--local-upload-only")
        for call in run.call_args_list:
            self.assertNotIn(b"tools/call", call.kwargs["input"])

    def test_patch_0113_rejects_old_server_version_in_both_modes(self):
        for mode in ("default", "upload"):
            with self.subTest(mode=mode):
                kwargs = {"default_version": "0.11.2"} if mode == "default" else {"upload_version": "0.11.2"}
                result, run = self.run_patch_0112(version="0.11.3", **kwargs)
                self.assertEqual(result["reason"], "node_failed")
                self.assertEqual(run.call_count, 1 if mode == "default" else 2)

    def test_patch_0114_preserves_connector_and_verifies_both_local_modes(self):
        result, run = self.run_patch_0112(version="0.11.4")
        self.assertEqual(result["status"], "verified")
        self.assertEqual(result["version"], "0.11.4")
        self.assertEqual(result["tool_count"], 28)
        self.assertEqual(result["local_upload_tool_count"], 2)
        self.assertEqual(result["declared_connection_count"], 2)
        self.assertEqual(result["declared_combined_tool_count"], 29)
        self.assertEqual(result["declared_remote_tool_count"], 27)
        self.assertEqual(result["handshake"], "local_bundled_bridge_default_and_local_upload_only")
        for flag in ("installed", "online_verified", "workbuddy_import_verified", "remote_live_verified"):
            self.assertIs(result[flag], False)
        self.assertEqual(run.call_count, 2)
        self.assertEqual(run.call_args_list[1].args[0][-1], "--local-upload-only")
        for call in run.call_args_list:
            self.assertNotIn(b"tools/call", call.kwargs["input"])

    def test_patch_0114_rejects_older_bridge_version_in_each_mode(self):
        for mode in ("default", "upload"):
            with self.subTest(mode=mode):
                kwargs = {"default_version": "0.11.3"} if mode == "default" else {"upload_version": "0.11.3"}
                result, run = self.run_patch_0112(version="0.11.4", **kwargs)
                self.assertEqual(result["reason"], "node_failed")
                self.assertEqual(run.call_count, 1 if mode == "default" else 2)

    def test_patch_0114_rejects_changed_connector(self):
        pin = self.use_patch_version()
        connector = self.source / ".mcp.json"
        connector.write_bytes(connector.read_bytes() + b" ")
        plugin = self.source / ".codebuddy-plugin/plugin.json"
        registration = json.loads(plugin.read_text(encoding="utf-8"))
        registration["version"] = "0.11.4"
        plugin.write_text(json.dumps(registration), encoding="utf-8")
        with zipfile.ZipFile(self.archive, "w") as bundle:
            for item in self.data["entries"]:
                data = (self.source / item["path"].split("/", 1)[1]).read_bytes()
                bundle.writestr(item["path"], data)
                item.update(sha256=hashlib.sha256(data).hexdigest(), bytes=len(data))
        self.digest = hashlib.sha256(self.archive.read_bytes()).hexdigest()
        self.data.update(version="0.11.4", sha256=self.digest)
        self.save()
        with patch.object(validator, "EXPECTED_CONNECTOR_SHA256_0110", pin), \
             patch.object(validator.subprocess, "run") as run:
            result = validator.validate(self.archive, self.source, self.manifest,
                                        self.digest, "0.11.4", self.node)
        self.assertEqual(result["reason"], "native_connector_changed")
        run.assert_not_called()


if __name__ == "__main__":
    unittest.main()
