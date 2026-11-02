"""生成前检查：素材完整性 / 可读性 / 哈希一致性。只读，不联网。"""

from __future__ import annotations

import json
import subprocess
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
PKG = ROOT / "lampstage-creative-expert" / "scripts" / "vrd-customer"
sys.path.insert(0, str(PKG))
import vrd_records as rec  # noqa: E402

PROJ = ROOT / "projects" / "kids-clothing-trad-20261101"


def probe(path: Path) -> dict | None:
    p = subprocess.run(["ffprobe", "-v", "error", "-show_entries",
                        "stream=codec_type,codec_name,width,height,avg_frame_rate,nb_frames",
                        "-show_entries", "format=duration", "-of", "json", str(path)],
                       capture_output=True, text=True)
    if p.returncode != 0:
        return None
    d = json.loads(p.stdout)
    v = next((s for s in d["streams"] if s["codec_type"] == "video"), {})
    dur = d.get("format", {}).get("duration")
    return {"dur": round(float(dur), 6) if dur else None,
            "v": v.get("codec_name"), "w": v.get("width"), "h": v.get("height"),
            "fps": v.get("avg_frame_rate"), "frames": v.get("nb_frames"),
            "audio": any(s["codec_type"] == "audio" for s in d["streams"])}


def decodes(path: Path) -> bool:
    p = subprocess.run(["ffmpeg", "-v", "error", "-xerror", "-i", str(path), "-f", "null", "-"],
                       capture_output=True, text=True)
    return p.returncode == 0 and not p.stderr.strip()


def check(rel: str, expect_sha: str | None = None, media: str | None = None) -> dict:
    path = PROJ / rel
    row = {"file": rel, "exists": path.is_file()}
    if not row["exists"]:
        row["status"] = "MISSING"
        return row
    row["bytes"] = path.stat().st_size
    sha = rec.sha256_file(path)
    row["sha256"] = sha
    row["sha_match"] = None if expect_sha is None else (sha == expect_sha)
    if media == "video":
        row["probe"] = probe(path)
        row["decode_ok"] = decodes(path)
    elif media == "image":
        row["probe"] = probe(path)
    return row


def main() -> int:
    plan = rec.read_json_object(PROJ / "edit" / "production-plan.json")
    manifest = rec.read_json_object(PROJ / "edit" / "guide-manifest.json")
    rows, missing = [], []

    # 源片
    rows.append(check("inputs/reference.mp4", plan["source"]["sha256"], "video"))

    # guides
    for entry in manifest["entries"]:
        sid = entry["segment_id"]
        g = rec.strict_json_loads((PROJ / entry["record"]["file"]).read_bytes())
        rows.append(check(g["file"], g["sha256"], "video"))

    # 参考图（按计划里每段引用去重）
    seen = set()
    for seg in plan["segments"]:
        for ref in seg["references"]:
            if ref["file"] in seen:
                continue
            seen.add(ref["file"])
            rows.append(check(ref["file"], ref["sha256"], "image"))

    # 计划内但未在引用里的素材
    for extra in ("references/identity_01b_closeup.png", "references/product_03.png"):
        if extra not in seen and (PROJ / extra).is_file():
            rows.append(check(extra, None, "image"))

    # 候选
    for rel in ("candidates/seg-2/kids-cloth-20261101-seg2-r1_beb302ac43cb.mp4",
                "candidates/seg-2/kids-cloth-20261101-seg2-r2_3c143242c640.mp4"):
        rows.append(check(rel, None, "video"))

    # 请求记录
    reqs = []
    for p in sorted((PROJ / "requests" / "lampstage").glob("*.json")):
        d = rec.read_json_object(p)
        reqs.append({"request_id": d["request_id"], "segment_id": d["segment_id"],
                     "remote_status": d.get("remote_status"),
                     "output_sha256": d.get("output_sha256"),
                     "video_call_id": d.get("video_call_id")})

    out = {
        "project": str(PROJ),
        "plan_schema": plan.get("schema"),
        "plan_segments": [{"id": s["id"], "window": s["source_window_s"],
                           "duration": s["request_duration_s"],
                           "rate": s["guide_spec"]["guide_retime"],
                           "refs": len(s["references"])} for s in plan["segments"]],
        "files": rows,
        "requests": reqs,
        "candidates_dir": sorted(p.name for p in (PROJ / "candidates").rglob("*.mp4")),
        "final_dir": sorted(p.name for p in (PROJ / "final").glob("*")) if (PROJ / "final").exists() else [],
    }
    missing = [r["file"] for r in rows if r.get("status") == "MISSING"]
    out["missing"] = missing
    out["all_sha_match"] = all(r.get("sha_match") in (True, None) for r in rows)
    out["all_decode_ok"] = all(r.get("decode_ok", True) for r in rows)

    print(json.dumps(out, ensure_ascii=False, indent=2))
    return 0


if __name__ == "__main__":
    sys.exit(main())
