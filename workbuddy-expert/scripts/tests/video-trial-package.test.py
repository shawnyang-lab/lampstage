import importlib.util
import hashlib
import json
import shutil
import tempfile
import unittest
import zipfile
from pathlib import Path


ROOT = Path(__file__).resolve().parents[2]
SOURCE = ROOT / "lampstage-local-video-trial"


def module(name):
    spec = importlib.util.spec_from_file_location(name, ROOT / f"{name}.py")
    value = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(value)
    return value


class TrialPackageTest(unittest.TestCase):
    def setUp(self):
        self.temp = tempfile.TemporaryDirectory()
        self.addCleanup(self.temp.cleanup)
        self.root = Path(self.temp.name)
        self.source = self.root / SOURCE.name
        shutil.copytree(SOURCE, self.source)
        self.output = self.root / "packages"
        self.package = module("package_trial")
        self.validate = module("validate_trial")

    def build(self):
        return self.package.build(self.source, self.output)

    def check(self, archive, manifest):
        return self.validate.validate(archive, manifest, self.source)

    def test_deterministic_and_excludes_unlisted_files(self):
        (self.source / "scripts" / "leak.env").write_text("SECRET=do-not-package")
        first, first_manifest = self.build()
        self.assertTrue(self.check(first, first_manifest))
        with zipfile.ZipFile(first) as bundle:
            names = bundle.namelist()
            self.assertNotIn(f"{SOURCE.name}/scripts/leak.env", names)
            self.assertFalse(any("/tests/" in name for name in names))
            self.assertEqual(len(names), 14)
        with self.assertRaises(FileExistsError):
            self.build()
        other, other_manifest = self.package.build(self.source, self.root / "other")
        self.assertEqual(first.read_bytes(), other.read_bytes())
        self.assertEqual(first_manifest.read_bytes(), other_manifest.read_bytes())

    def test_rejects_changed_source_and_archive(self):
        archive, manifest = self.build()
        (self.source / "README.md").write_bytes(b"changed")
        with self.assertRaises(self.validate.Rejected):
            self.check(archive, manifest)
        shutil.copyfile(SOURCE / "README.md", self.source / "README.md")
        archive.write_bytes(archive.read_bytes() + b"tamper")
        with self.assertRaises(self.validate.Rejected):
            self.check(archive, manifest)

    def test_rejects_invalid_connector_and_embedded_secret(self):
        mcp = self.source / ".mcp.json"
        value = json.loads(mcp.read_text(encoding="utf-8"))
        value["mcpServers"]["lampstage-trial"]["args"] = ["C:/Users/alice/local-mcp.mjs"]
        mcp.write_text(json.dumps(value), encoding="utf-8")
        with self.assertRaises(self.package.Rejected):
            self.build()
        value["mcpServers"]["lampstage-trial"]["args"] = ["./scripts/local-mcp.mjs"]
        value["mcpServers"]["lampstage-trial"]["env"]["LAMPSTAGE_API_KEY"] = "real-secret"
        mcp.write_text(json.dumps(value), encoding="utf-8")
        with self.assertRaises(self.package.Rejected):
            self.build()

    def test_rejects_literal_tokens_without_echoing_them(self):
        readme = self.source / "README.md"
        secret = "lmp_live_0123456789abcdef"
        readme.write_text(readme.read_text(encoding="utf-8") + "\n" + secret, encoding="utf-8")
        with self.assertRaises(self.package.Rejected) as caught:
            self.build()
        self.assertNotIn(secret, str(caught.exception))
        self.assertIn("README.md", str(caught.exception))

    def test_rejects_assigned_literal_without_echoing_it(self):
        readme = self.source / "README.md"
        secret = "arbitrary-private-value"
        readme.write_text(readme.read_text(encoding="utf-8") + f'\npassword = "{secret}"', encoding="utf-8")
        with self.assertRaises(self.package.Rejected) as caught:
            self.build()
        self.assertNotIn(secret, str(caught.exception))
        self.assertIn("README.md", str(caught.exception))

    def test_rejects_unexpected_mcp_env(self):
        mcp = self.source / ".mcp.json"
        value = json.loads(mcp.read_text(encoding="utf-8"))
        value["mcpServers"]["lampstage-trial"]["env"]["OTHER_TOKEN"] = "opaque"
        mcp.write_text(json.dumps(value), encoding="utf-8")
        with self.assertRaises(self.package.Rejected):
            self.build()

    def test_rejects_compression_bomb_and_duplicate_manifest_entry(self):
        readme = self.source / "README.md"
        readme.write_bytes(b"A" * (2 * 1024 * 1024))
        archive, manifest = self.build()
        with self.assertRaises(self.validate.Rejected):
            self.check(archive, manifest)
        readme.write_bytes((SOURCE / "README.md").read_bytes())
        archive, manifest = self.package.build(self.source, self.root / "manifest-duplicate")
        spec = json.loads(manifest.read_text(encoding="utf-8"))
        spec["entries"][1] = spec["entries"][0]
        manifest.write_text(json.dumps(spec), encoding="utf-8")
        with self.assertRaises(self.validate.Rejected):
            self.check(archive, manifest)

    def test_rejects_unsafe_archive_members(self):
        archive, manifest = self.build()
        with zipfile.ZipFile(archive, "a") as bundle:
            bundle.writestr("../escape", "x")
        spec = json.loads(manifest.read_text(encoding="utf-8"))
        spec["sha256"] = hashlib.sha256(archive.read_bytes()).hexdigest()
        manifest.write_text(json.dumps(spec), encoding="utf-8")
        with self.assertRaises(self.validate.Rejected):
            self.check(archive, manifest)

    def test_rejects_zip_symlink_and_duplicate_even_with_matching_hash(self):
        for kind in ("symlink", "duplicate"):
            with self.subTest(kind=kind):
                output = self.root / kind
                archive, manifest = self.package.build(self.source, output)
                with zipfile.ZipFile(archive, "a") as bundle:
                    name = f"{SOURCE.name}/README.md"
                    if kind == "duplicate":
                        bundle.writestr(name, b"duplicate")
                    else:
                        info = zipfile.ZipInfo(f"{SOURCE.name}/link")
                        info.create_system = 3
                        info.external_attr = 0o120777 << 16
                        bundle.writestr(info, "README.md")
                spec = json.loads(manifest.read_text(encoding="utf-8"))
                spec["sha256"] = hashlib.sha256(archive.read_bytes()).hexdigest()
                manifest.write_text(json.dumps(spec), encoding="utf-8")
                with self.assertRaises(self.validate.Rejected):
                    self.check(archive, manifest)


if __name__ == "__main__":
    unittest.main()
