#!/usr/bin/env python3
"""显式清单驱动的离线字节构建器；机械核验不代替来源审批。"""

from __future__ import annotations

import argparse
import ctypes
import hashlib
import io
import json
import os
import re
import stat
import sys
import unicodedata
import zipfile
from pathlib import Path
from urllib.parse import urlsplit

SCHEMA = "lampstage-customer-package@1"
PAYLOAD_MANIFEST = "CUSTOMER_PACKAGE.manifest.json"
MAX_FILE = 8 * 1024 * 1024
MAX_TOTAL = 64 * 1024 * 1024
MAX_MANIFEST = 1024 * 1024
MAX_FILES = 1000
HEX = re.compile(r"[0-9a-f]{64}\Z")
NAME = re.compile(r"[a-z][a-z0-9]*(?:-[a-z0-9]+)*\Z")
VERSION = re.compile(r"(?:0|[1-9][0-9]*)\.(?:0|[1-9][0-9]*)\.(?:0|[1-9][0-9]*)(?:-[0-9A-Za-z]+(?:[.-][0-9A-Za-z]+)*)?\Z")
DEVICE = re.compile(r"(?:con|prn|aux|nul|conin\$|conout\$|clock\$|com[1-9]|lpt[1-9])\Z", re.I)
DENIED_PARTS = frozenset({
    ".git", ".svn", ".hg", ".ssh", ".aws", ".azure", ".config", ".cache", ".kube", ".docker",
    "__pycache__", "node_modules", ".pytest_cache", ".mypy_cache", ".ruff_cache",
    "cache", "caches", "vendor", "@hypit", "hypit", "providers", "provider", "research",
    "releases", ".codex-tmp", "credentials", "secrets",
})
DENIED_NAMES = frozenset({
    ".npmrc", ".pypirc", ".netrc", "_netrc", ".git-credentials", ".envrc", "id_rsa", "id_ed25519", "credentials.json",
    "credentials.ini", "secrets.json", "tokens.json", "token.json", "auth.json",
    "lampstage_mcp.py", "cost_report.py",
})
SENSITIVE = re.compile(r"(?:authorization|proxy_authorization|password|passwd|api_?key|access_?token|refresh_?token|token|client_?secret|secret)\Z", re.I)
PLACEHOLDERS = frozenset({"${LAMPSTAGE_API_KEY}", "Bearer ${LAMPSTAGE_API_KEY}"})
REVIEW_REQUIRED = [
    "dependency_import_graph", "provenance_authority_and_license_review",
    "host_import_and_native_credential_dialog", "runtime_and_real_service_behavior",
]


class Rejected(Exception):
    """只携带固定错误码，不能附带配置正文或用户路径。"""


def require(ok: bool, code: str) -> None:
    if not ok:
        raise Rejected(code)


def sha(data: bytes) -> str:
    return hashlib.sha256(data).hexdigest()


def json_bytes(value: object) -> bytes:
    return (json.dumps(value, ensure_ascii=False, sort_keys=True, indent=2) + "\n").encode("utf-8")


def unique_object(pairs):
    result = {}
    for key, value in pairs:
        require(key not in result, "invalid_json")
        result[key] = value
    return result


def parse_json(data: bytes) -> object:
    try:
        return json.loads(data.decode("utf-8"), object_pairs_hook=unique_object,
                          parse_constant=lambda _: reject_constant())
    except (UnicodeError, ValueError, RecursionError):
        raise Rejected("invalid_json") from None


def reject_constant():
    raise Rejected("invalid_json")


def relative_path(value: object) -> str:
    require(isinstance(value, str) and 0 < len(value) <= 240, "unsafe_path")
    require(unicodedata.normalize("NFKC", value) == value, "unsafe_path")
    require(not any(ord(c) < 32 or ord(c) == 127 or c in '\\:*?"<>|' for c in value), "unsafe_path")
    parts = value.split("/")
    require(all(p and p not in (".", "..") and not p.endswith((".", " ")) for p in parts), "unsafe_path")
    require(all(not DEVICE.fullmatch(p.split(".")[0].rstrip(" ")) and "~" not in p for p in parts), "unsafe_path")
    for part in parts:
        folded = part.casefold()
        require(folded not in DENIED_PARTS and folded not in DENIED_NAMES, "forbidden_path")
        require(not re.match(r"(?:credentials?|secrets?|tokens?|api[_-]?keys?)(?:\.|$)", folded), "forbidden_path")
        require(not (folded == ".env" or folded.startswith(".env.") or folded.startswith(".env-")
                     or folded.endswith((".pem", ".key", ".p12", ".pfx", ".pyc"))
                     or folded.startswith(("runninghub", "hypit-", "hypit_"))), "forbidden_path")
    return value


def no_link(info: os.stat_result) -> bool:
    return not stat.S_ISLNK(info.st_mode) and not (getattr(info, "st_file_attributes", 0) & 0x400)


def identity(info: os.stat_result) -> tuple:
    return info.st_dev, info.st_ino


def checked_directory(path: Path) -> Path:
    path = Path(os.path.abspath(path))
    for part in [*reversed(path.parents), path]:
        info = part.lstat()
        require(no_link(info) and stat.S_ISDIR(info.st_mode), "unsafe_directory")
    require(path.resolve(strict=True) == path, "unsafe_directory")
    return path


def checked_file(root: Path, relative: str) -> tuple[Path, os.stat_result]:
    relative_path(relative)
    checked_directory(root)
    current = root
    parts = relative.split("/")
    for index, part in enumerate(parts):
        current = current / part
        info = current.lstat()
        require(no_link(info), "unsafe_file")
        require(stat.S_ISREG(info.st_mode) if index == len(parts) - 1 else stat.S_ISDIR(info.st_mode), "unsafe_file")
    require(current.resolve(strict=True).is_relative_to(root), "unsafe_file")
    return current, info


def read_regular(root: Path, relative: str, limit: int) -> bytes:
    """每个源只取一次字节快照，后续校验与 ZIP 共用该对象。"""
    path, before = checked_file(root, relative)
    require(before.st_size <= limit, "size_limit")
    fd = os.open(path, os.O_RDONLY | getattr(os, "O_BINARY", 0) | getattr(os, "O_NOFOLLOW", 0))
    with os.fdopen(fd, "rb") as stream:
        opened = os.fstat(stream.fileno())
        require(no_link(opened) and stat.S_ISREG(opened.st_mode) and identity(before) == identity(opened), "source_changed")
        data = stream.read(limit + 1)
        after = os.fstat(stream.fileno())
    _, final = checked_file(root, relative)
    require(len(data) <= limit, "size_limit")
    # Windows 的路径 stat 与句柄 fstat 可能使用不同 ctime 语义；
    # 各自在同一种来源内比较，大小和 mtime 则跨句柄/路径一致。
    require(identity(opened) == identity(final) and
            (before.st_size, before.st_mtime_ns) == (opened.st_size, opened.st_mtime_ns) ==
            (after.st_size, after.st_mtime_ns) == (final.st_size, final.st_mtime_ns) and
            before.st_ctime_ns == final.st_ctime_ns and opened.st_ctime_ns == after.st_ctime_ns, "source_changed")
    return data


def credential_value(value: object) -> None:
    require(isinstance(value, str) and value in PLACEHOLDERS, "suspected_credentials")


def scan_json_credentials(value: object, parent: str = "") -> None:
    if isinstance(value, dict):
        for key, child in value.items():
            normalized = key.replace("-", "_")
            if SENSITIVE.fullmatch(normalized) or (parent == "env" and re.search(r"(?:KEY|TOKEN|SECRET|PASSWORD)$", key, re.I)):
                credential_value(child)
            else:
                scan_json_credentials(child, key)
    elif isinstance(value, list):
        for child in value:
            scan_json_credentials(child, parent)


def scan_code_credential_literals(text: str) -> None:
    """仅认可明确的变量模板/拼接；不求值，也不推断变量的来源。"""
    identifier = r"[A-Za-z_][A-Za-z0-9_]*(?:\.[A-Za-z_][A-Za-z0-9_]*)*"
    opening = r'''(?P<prefix>f?)(?P<quote>["'`])'''
    content = r'''(?P<body>(?:\\.|(?!(?P=quote))[^\r\n\\])*)(?P=quote)'''
    sensitive_name = r'''(?:authorization|proxy.authorization|api[_-]?key|access[_-]?token|refresh[_-]?token|password|client[_-]?secret|token)'''
    assignment = re.compile(
        r'''(?i)\b''' + sensitive_name + r'''\b["']?\s*(?:\]\s*)?[:=]\s*'''
        + opening + content
    )
    # 逗号只在函数首参是凭据名时分隔值，不能把对象内的 "Token" 值当字段名。
    call_argument = re.compile(
        r'''(?i)\b''' + identifier + r'''\s*\(\s*["']?''' + sensitive_name + r'''\b["']?\s*,\s*'''
        + opening + content
    )
    header_literal = re.compile(opening + r"(?i:Authorization|Proxy-Authorization)\s*:\s*" + content)
    for pattern in (assignment, call_argument, header_literal):
        for match in pattern.finditer(text):
            body, quote, prefix = match.group("body", "quote", "prefix")
            if body in PLACEHOLDERS:
                continue
            if quote == "`" and not prefix and re.fullmatch(r"(?:Bearer )?\$\{" + identifier + r"\}", body):
                continue
            if prefix.lower() == "f" and quote in ("'", '"') and re.fullmatch(r"(?:Bearer )?\{" + identifier + r"\}", body):
                continue
            if body in ("", "Bearer "):
                tail = text[match.end():]
                if re.match(r"\s*\+\s*" + identifier + r"(?=\s*(?:[,;)}\]\r\n]|$))", tail):
                    continue
            raise Rejected("suspected_credentials")
    # 单独的纯文本 Header 无代码引号/拼接上下文，继续严格检查。
    for match in re.finditer(r'''(?im)^\s*(?:Authorization|Proxy-Authorization)\s*:\s*((?:Bearer|Basic)[ \t]+[^"'`\r\n]*)''', text):
        credential_value(match.group(1).strip())


def scan_secrets(data: bytes, *, is_json: bool = False) -> None:
    text = data.decode("utf-8", errors="ignore")
    require(not re.search(r"-----BEGIN (?:RSA |EC |OPENSSH )?PRIVATE KEY-----|\b(?:sk-[A-Za-z0-9_-]{16,}|gh[pousr]_[A-Za-z0-9]{20,})", text), "suspected_credentials")
    if is_json:
        # JSON 是声明，不能把其中的未知占位或硬编码值解释成运行时代码。
        scan_json_credentials(parse_json(data))
    else:
        scan_code_credential_literals(text)
    # 一般说明中的 Bearer credential/token/authentication 不是值；
    # 无字段上下文时只拦明确的长串/不透明 token 形态，避免把自然语言全拒绝。
    for match in re.finditer(r"(?i)\bBearer\s+([^\s\"'`<>,;]+)", text):
        value = match.group(1).rstrip(".:)]}")
        opaque = bool(re.fullmatch(r"[A-Za-z0-9_./+~-]+=*", value)) and (
            len(value) >= 24 or (len(value) >= 16 and bool(re.search(r"[0-9_+/=~-]", value))))
        require(not opaque, "suspected_credentials")
    for match in re.finditer(r"(?i)[?&](?:token|api_key|access_token|secret|password)=([^\s&#\"'<>]+)", text):
        credential_value(match.group(1))


def exact_keys(value: object, keys: set[str]) -> None:
    require(isinstance(value, dict) and set(value) == keys, "invalid_manifest")


def validate_manifest(spec: object) -> None:
    exact_keys(spec, {"schema", "name", "version", "purpose", "files"})
    require(spec["schema"] == SCHEMA, "invalid_manifest")
    require(isinstance(spec["name"], str) and len(spec["name"]) <= 80 and bool(NAME.fullmatch(spec["name"])), "invalid_name")
    relative_path(spec["name"])
    require(isinstance(spec["version"], str) and len(spec["version"]) <= 64 and bool(VERSION.fullmatch(spec["version"])), "invalid_version")
    require(spec["purpose"] in ("private_review", "customer_distribution"), "invalid_purpose")
    require(isinstance(spec["files"], list) and 0 < len(spec["files"]) <= MAX_FILES, "invalid_files")
    sources, targets, refs = set(), set(), {}
    prefixes = {"source": {}, "target": {}}
    for item in spec["files"]:
        exact_keys(item, {"source", "target", "source_sha256", "target_sha256", "origin_type", "provenance_references", "clearance"})
        source, target = relative_path(item["source"]), relative_path(item["target"])
        require(source.casefold() not in sources and target.casefold() not in targets, "duplicate_path")
        sources.add(source.casefold())
        targets.add(target.casefold())
        for key, path in (("source", source), ("target", target)):
            parts = path.split("/")
            for count in range(1, len(parts) + 1):
                prefix = "/".join(parts[:count])
                folded = prefix.casefold()
                require(folded not in prefixes[key] or prefixes[key][folded] == prefix, "case_collision")
                prefixes[key][folded] = prefix
        require(target.casefold() != PAYLOAD_MANIFEST.casefold(), "reserved_path")
        require(all(isinstance(item[k], str) and bool(HEX.fullmatch(item[k])) for k in ("source_sha256", "target_sha256")), "invalid_hash")
        require(item["source_sha256"] == item["target_sha256"], "transformation_not_supported")
        require(item["origin_type"] in ("first_party", "third_party", "generated"), "invalid_origin")
        require(item["clearance"] in ("approved", "pending", "excluded"), "invalid_clearance")
        require(item["clearance"] != "excluded", "excluded_file")
        require(spec["purpose"] != "customer_distribution" or item["clearance"] == "approved", "pending_distribution")
        provenance = item["provenance_references"]
        require(isinstance(provenance, list) and len(provenance) <= 32, "invalid_provenance")
        require(item["clearance"] != "approved" or bool(provenance), "missing_provenance")
        seen = set()
        for reference in provenance:
            exact_keys(reference, {"path", "sha256"})
            path = relative_path(reference["path"])
            require(isinstance(reference["sha256"], str) and bool(HEX.fullmatch(reference["sha256"])), "invalid_hash")
            folded = path.casefold()
            require(folded not in seen, "duplicate_provenance")
            seen.add(folded)
            require(folded not in refs or refs[folded] == (path, reference["sha256"]), "conflicting_provenance")
            refs[folded] = (path, reference["sha256"])
    all_targets = targets | {PAYLOAD_MANIFEST.casefold()}
    for target in all_targets:
        parts = target.split("/")
        require(not any("/".join(parts[:i]) in all_targets for i in range(1, len(parts))), "path_conflict")


def external_url(value: str) -> bool:
    if not value.startswith(("https://", "http://")):
        return False
    parsed = urlsplit(value)
    require(bool(parsed.hostname) and parsed.username is None and parsed.password is None, "invalid_external_url")
    return True


def check_declarations(payload: dict[str, bytes], name: str, version: str) -> list[str]:
    require({".codebuddy-plugin/plugin.json", ".mcp.json"}.issubset(payload), "missing_native_files")
    plugin, mcp = parse_json(payload[".codebuddy-plugin/plugin.json"]), parse_json(payload[".mcp.json"])
    require(isinstance(plugin, dict) and plugin.get("name") == name and plugin.get("version") == version,
            "metadata_mismatch")
    require("plugin" not in plugin or plugin["plugin"] == name, "metadata_mismatch")
    require(isinstance(plugin.get("dependencies"), dict) and plugin["dependencies"].get("mcpServers") == "./.mcp.json", "invalid_registration")
    references = {".codebuddy-plugin/plugin.json", ".mcp.json"}

    def resource(value: object, suffix: str = "", *, allow_external: bool = True) -> None:
        require(isinstance(value, str) and bool(value), "invalid_declaration")
        if external_url(value):
            require(allow_external, "local_entry_required")
            return
        require("${" not in value, "dynamic_declaration_unsupported")
        local = value[2:] if value.startswith("./") else value
        local = relative_path(local + suffix)
        require(local in payload, "missing_declared_resource")
        references.add(local)

    for field, suffix in (("agents", ""), ("skills", "/SKILL.md")):
        values = plugin.get(field)
        require(isinstance(values, list) and bool(values), "invalid_registration")
        for value in values:
            resource(value, suffix)
    for field in ("avatar", "icon", "logo"):
        if field in plugin:
            resource(plugin[field])

    def other_paths(value: object, key: str = "") -> None:
        if isinstance(value, dict):
            for child_key, child in value.items():
                other_paths(child, child_key)
        elif isinstance(value, list):
            for child in value:
                other_paths(child, key)
        elif isinstance(value, str) and (value.startswith(("./", "../", "/", "\\")) or key in {"path", "file", "script", "scripts", "entry", "entrypoint", "avatar", "icon", "logo"}):
            resource(value)

    other_paths({k: v for k, v in plugin.items() if k not in {"agents", "skills", "avatar", "icon", "logo"}})
    require(isinstance(mcp, dict) and isinstance(mcp.get("mcpServers"), dict) and bool(mcp["mcpServers"]), "invalid_registration")
    for server in mcp["mcpServers"].values():
        require(isinstance(server, dict), "invalid_registration")
        kind = server.get("type")
        if kind in ("streamable-http", "sse", "http"):
            require(isinstance(server.get("url"), str) and external_url(server["url"]), "invalid_registration")
            require("command" not in server and "args" not in server, "invalid_registration")
        else:
            require(kind == "stdio", "unsupported_connector")
            command, args = server.get("command"), server.get("args")
            require(isinstance(command, str) and isinstance(args, list) and all(isinstance(arg, str) for arg in args), "invalid_registration")
            require(not any(arg in {"-c", "-e", "--eval", "-m", "/c", "-Command"} for arg in args), "dynamic_declaration_unsupported")
            interpreter = command in {"node", "node.exe", "python", "python.exe", "python3", "py"}
            if interpreter:
                # 本版仅接受解释器后的首参即本地入口，配置文件不能代替入口。
                require(bool(args) and not args[0].startswith("-"), "dynamic_declaration_unsupported")
                resource(args[0], allow_external=False)
            else:
                resource(command, allow_external=False)
            for arg in args:
                if arg.startswith(("./", "../", "/", "\\")) or re.search(r"\.(?:mjs|cjs|js|py|ps1|sh|json)\Z", arg, re.I) or re.match(r"^[A-Za-z]:", arg):
                    resource(arg)
        other_paths({k: v for k, v in server.items() if k not in {"command", "args", "headers", "env", "x-workbuddy"}})
    return sorted(references)


def make_zip(name: str, payload: dict[str, bytes]) -> bytes:
    out = io.BytesIO()
    with zipfile.ZipFile(out, "w", compression=zipfile.ZIP_DEFLATED) as bundle:
        for path, data in sorted(payload.items()):
            entry = zipfile.ZipInfo(f"{name}/{path}", (1980, 1, 1, 0, 0, 0))
            entry.compress_type = zipfile.ZIP_DEFLATED
            entry.create_system = 3
            entry.external_attr = (stat.S_IFREG | 0o644) << 16
            bundle.writestr(entry, data)
    return out.getvalue()


def publish_no_replace(stage: Path, destination: Path) -> None:
    """原子且禁止覆盖；无对应系统原语的平台直接拒绝。"""
    if os.name == "nt":
        os.rename(stage, destination)
        return
    libc = ctypes.CDLL(None, use_errno=True)
    if sys.platform.startswith("linux") and hasattr(libc, "renameat2"):
        call = libc.renameat2
        call.argtypes = [ctypes.c_int, ctypes.c_char_p, ctypes.c_int, ctypes.c_char_p, ctypes.c_uint]
        result = call(-100, os.fsencode(stage), -100, os.fsencode(destination), 1)
    elif sys.platform == "darwin" and hasattr(libc, "renamex_np"):
        call = libc.renamex_np
        call.argtypes = [ctypes.c_char_p, ctypes.c_char_p, ctypes.c_uint]
        result = call(os.fsencode(stage), os.fsencode(destination), 4)
    else:
        raise Rejected("atomic_publish_unavailable")
    if result != 0:
        raise Rejected("publish_failed")


def write_result(output: Path, stem: str, artifacts: dict[str, bytes]) -> Path:
    checked_directory(output)
    root_id = identity(output.lstat())
    destination, stage = output / stem, output / f".{stem}.building"
    require(not os.path.lexists(destination) and not os.path.lexists(stage), "output_exists")
    stage.mkdir()
    stage_id = identity(stage.lstat())
    written = []
    try:
        for name, data in artifacts.items():
            checked_directory(stage)
            require(identity(output.lstat()) == root_id and identity(stage.lstat()) == stage_id, "output_changed")
            with (stage / name).open("xb") as stream:
                written.append(name)
                stream.write(data)
                stream.flush()
                os.fsync(stream.fileno())
        checked_directory(stage)
        require(identity(output.lstat()) == root_id and identity(stage.lstat()) == stage_id, "output_changed")
        publish_no_replace(stage, destination)
        return destination
    finally:
        # 仅清理自己创建且身份未变的精确文件；不递归删除、不碰其他目录。
        if os.path.lexists(stage):
            try:
                checked_directory(stage)
                if identity(output.lstat()) == root_id and identity(stage.lstat()) == stage_id:
                    for name in written:
                        item = stage / name
                        if item.exists() and no_link(item.lstat()) and item.is_file():
                            item.unlink()
                    stage.rmdir()
            except (OSError, Rejected):
                pass


def build(manifest: Path, source_root: Path, output_dir: Path) -> dict:
    """返回安全摘要；CLI 和测试使用同一入口，不执行负载代码。"""
    try:
        source = checked_directory(Path(source_root))
        output = checked_directory(Path(output_dir))
        require(not output.is_relative_to(source) and not source.is_relative_to(output), "overlapping_roots")
        manifest = Path(os.path.abspath(manifest))
        evidence_root = checked_directory(manifest.parent)
        raw = read_regular(evidence_root, manifest.name, MAX_MANIFEST)
        spec = parse_json(raw)
        validate_manifest(spec)
        payload, rows, evidence = {}, [], {}
        total = 0
        for item in spec["files"]:
            for reference in item["provenance_references"]:
                key = reference["path"]
                if key not in evidence:
                    record = read_regular(evidence_root, key, MAX_FILE)
                    total += len(record)
                    require(total <= MAX_TOTAL, "size_limit")
                    require(sha(record) == reference["sha256"], "provenance_hash_mismatch")
                    evidence[key] = {"path": key, "sha256": sha(record), "bytes": len(record)}
            data = read_regular(source, item["source"], MAX_FILE)
            total += len(data)
            require(total <= MAX_TOTAL, "size_limit")
            require(sha(data) == item["source_sha256"] == item["target_sha256"], "hash_mismatch")
            scan_secrets(data, is_json=item["target"].lower().endswith(".json"))
            payload[item["target"]] = data
            rows.append({**item, "actual_source_sha256": sha(data), "actual_target_sha256": sha(data), "bytes": len(data)})
        refs = check_declarations(payload, spec["name"], spec["version"])
        non_distributable = spec["purpose"] == "private_review"
        pending = [{"path": item["target"], "reasons": ["clearance_pending"] +
                    ([] if item["provenance_references"] else ["provenance_not_provided"])}
                   for item in spec["files"] if item["clearance"] == "pending"]
        payload[PAYLOAD_MANIFEST] = json_bytes({
            "schema": "lampstage-customer-payload@1", "name": spec["name"], "version": spec["version"],
            "purpose": spec["purpose"], "non_distributable": non_distributable,
            "input_manifest_sha256": sha(raw), "distribution_authorized": False,
            "files": [{"path": path, "sha256": sha(data)} for path, data in sorted(payload.items())],
        })
        archive_name = f'{spec["name"]}-{spec["version"]}.zip'
        archive = make_zip(spec["name"], payload)
        files = [{"path": f'{spec["name"]}/{path}', "sha256": sha(data), "bytes": len(data)}
                 for path, data in sorted(payload.items())]
        report = {
            "schema": "lampstage-customer-build-report@1", "status": "mechanically_verified",
            "name": spec["name"], "version": spec["version"], "purpose": spec["purpose"],
            "non_distributable": non_distributable, "distribution_authorized": False,
            "input_manifest_sha256": sha(raw), "files": rows, "provenance_records": list(evidence.values()),
            "pending": pending, "static_local_resources": refs,
            "gates": {key: "passed" for key in ["manifest", "path_policy", "byte_hashes", "provenance_record_hashes",
                      "clearance_for_purpose", "static_declarations", "credential_literal_screen",
                      "output_root_safety", "atomic_no_replace_publication"]},
            "additional_review_required": REVIEW_REQUIRED,
            "unverified": ["copyright_and_approver_authority", "dynamic_dependencies", "absence_of_all_secrets",
                           "package_code_execution", "network", "host_installation", "real_credentials"],
            "archive": archive_name, "zip_sha256": sha(archive),
        }
        stem = f'{spec["name"]}-{spec["version"]}-{sha(raw)[:16]}'
        destination = write_result(output, stem, {
            archive_name: archive,
            "FILES.sha256.json": json_bytes({"schema": "lampstage-customer-files@1", "files": files}),
            "build-report.json": json_bytes(report),
            "zip.sha256": f"{sha(archive)}  {archive_name}\n".encode("ascii"),
        })
        return {"status": "built", "directory": destination.name, "zip_sha256": sha(archive),
                "non_distributable": non_distributable, "distribution_authorized": False}
    except Rejected as failure:
        return {"status": "failed", "reason": str(failure)}
    except (OSError, ValueError, TypeError, OverflowError, RecursionError):
        return {"status": "failed", "reason": "input_or_io_error"}


class SafeParser(argparse.ArgumentParser):
    def error(self, message):
        raise Rejected("invalid_arguments")


def main(argv=None) -> int:
    parser = SafeParser(description="显式清单离线构建；不执行脚本，不授予分发许可")
    parser.add_argument("--manifest", required=True, type=Path)
    parser.add_argument("--source-root", required=True, type=Path)
    parser.add_argument("--output-dir", required=True, type=Path)
    try:
        args = parser.parse_args(argv)
        result = build(args.manifest, args.source_root, args.output_dir)
    except Rejected:
        result = {"status": "failed", "reason": "invalid_arguments"}
    print(json.dumps(result, ensure_ascii=False, sort_keys=True))
    return 0 if result["status"] == "built" else 1


if __name__ == "__main__":
    sys.exit(main())
