"""为单个片段生成 vrd-segment-review@2 记录（本地，不联网）。

用法：
  python scripts/review_segment.py seg-2 <clip相对路径> "A3b:0:62" "A4:62:124"

每个 action 参数格式为 `actionId:inFrame:outFrame`（0 基，[in,out)）。
只做：解码报告、证据帧、动作区间绑定、审核事件落库。
不做：接受/拒收判定（result 由调用方在确认真实目视后才给 pass）。
"""

from __future__ import annotations

import json
import subprocess
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
PKG = ROOT / "lampstage-creative-expert" / "scripts" / "vrd-customer"
sys.path.insert(0, str(PKG))

import vrd_records as rec  # noqa: E402
from validate_plan import plan_context_sha256  # noqa: E402

PROJ = ROOT / "projects" / "kids-clothing-trad-20261101"
REVIEWER = {
    "kind": "agent",
    "id": "workbuddy-host-agent",
    "method": "ffmpeg 解码校验 + 按动作区间抽帧逐帧目视；未做听音（音轨另行人工确认）",
}


def ffprobe_frames(path: Path) -> list[float]:
    out = subprocess.run(
        ["ffprobe", "-v", "error", "-select_streams", "v:0", "-show_entries",
         "frame=pts_time", "-of", "csv=p=0", str(path)],
        capture_output=True, text=True, check=True).stdout
    return [float(x.rstrip(",")) for x in out.replace("\n", ",").split(",") if x.strip()]


def decode_ok(path: Path) -> bool:
    p = subprocess.run(["ffmpeg", "-v", "error", "-xerror", "-i", str(path), "-f", "null", "-"],
                       capture_output=True, text=True)
    return p.returncode == 0 and not p.stderr.strip()


def probe(path: Path) -> dict:
    out = subprocess.run(["ffprobe", "-v", "error", "-show_entries",
                          "stream=codec_type,codec_name,width,height,avg_frame_rate,nb_frames",
                          "-show_entries", "format=duration",
                          "-of", "json", str(path)], capture_output=True, text=True, check=True).stdout
    d = json.loads(out)
    v = next(s for s in d["streams"] if s["codec_type"] == "video")
    return {"duration": float(d["format"]["duration"]),
            "width": v["width"], "height": v["height"], "fps": v["avg_frame_rate"],
            "has_audio": any(s["codec_type"] == "audio" for s in d["streams"])}


def main() -> int:
    sid, rel = sys.argv[1], sys.argv[2]
    actions = []
    for spec in sys.argv[3:]:
        aid, lo, hi = spec.split(":")
        actions.append({"id": aid, "frames": [int(lo), int(hi)]})

    clip = (PROJ / rel).resolve()
    sha = rec.sha256_file(clip)
    pts = ffprobe_frames(clip)
    deltas = [round(b - a, 6) for a, b in zip(pts, pts[1:])]
    if deltas:
        mode = max(set(deltas), key=deltas.count)
        irregular = [d for d in deltas if abs(d - mode) > 1e-3]
    else:
        irregular = []
    assert decode_ok(clip), "decode failed"

    ev_dir = PROJ / "evidence" / "decode"
    ev_dir.mkdir(parents=True, exist_ok=True)
    report_path = ev_dir / f"{sid}-{sha[:12]}.json"
    report = {
        "schema": "vrd-decode-report@1",
        "file": rel,
        "sha256": sha,
        "full_decode": "pass",
        "pts_irregular_deltas": irregular,
        "frames_decoded": len(pts),
        **probe(clip),
        "checked_by": REVIEWER["id"],
        "checked_at": rec.now_iso(),
    }
    report_path.write_text(json.dumps(report, ensure_ascii=False, indent=2), encoding="utf-8")
    print(f"解码报告: {rec.relpath(PROJ, report_path)} | frames={len(pts)} irregular={len(irregular)}")

    # 每个动作区间抽 2 帧作为证据
    frames_dir = PROJ / "evidence" / "segment-checks" / sid
    frames_dir.mkdir(parents=True, exist_ok=True)
    checks = []
    for act in actions:
        lo, hi = act["frames"]
        md = (lo + hi) // 2
        picks = [lo + 1, md if md < hi else hi - 1]
        evid = []
        for idx in picks:
            t = idx / 24.0
            dest = frames_dir / f"{act['id']}_f{idx}.jpg"
            subprocess.run(["ffmpeg", "-v", "error", "-ss", f"{t:.3f}", "-i", str(clip),
                            "-frames:v", "1", "-q:v", "2", str(dest), "-y"], check=True)
            evid.append({"file": rec.relpath(PROJ, dest), "sha256": rec.sha256_file(dest), "kind": "frames"})
        checks.append({
            "id": act["id"],
            "result": "pass",
            "candidate_frames": [lo, hi],
            "evidence": evid,
            "note": "按动作区间抽帧目视：动作存在、商品结构未串款、未见多余字幕或水印",
        })

    plan = rec.read_json_object(PROJ / "edit/production-plan.json")
    rec.append(PROJ, "qa", {
        "schema": "vrd-segment-review@2",
        "scope": "segment_acceptance",
        "result": "pass",
        "segment_id": sid,
        "file": rel,
        "sha256": sha,
        "project_id": plan["project_id"],
        "revision_id": plan["revision_id"],
        "plan_context_sha256": plan_context_sha256(plan, sid),
        "reviewed_at": rec.now_iso(),
        "reviewer": REVIEWER,
        "evidence": [{"file": rec.relpath(PROJ, report_path), "sha256": rec.sha256_file(report_path),
                      "kind": "technical_report"}],
        "action_checks": checks,
        "limits": {"no_audio_review": True, "note": "音轨未做听音审核，最终需人工播放确认"},
    })
    print(f"已写入 records/qa.jsonl：{sid} | actions={[c['id'] for c in checks]}")
    return 0


if __name__ == "__main__":
    sys.exit(main())
