"""把两个已审核的候选片段拼成完整成片（本地 FFmpeg）。

用法：python scripts/assemble_final.py <seg-1 clip 相对路径> <seg-2 clip 相对路径> [--allow-unaccepted]

- 输出：final/candidate_v1.mp4，720x1280 / 30fps / cover
- 音频：source_copy 取 inputs/reference.mp4 原始音轨（保证 BGM 连续，不用片段自带音轨）
- 帧区间按每段实际帧数自动取满
"""

from __future__ import annotations

import json
import subprocess
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
PROJ = ROOT / "projects" / "kids-clothing-trad-20261101"


def frames(path: Path) -> int:
    out = subprocess.run(
        ["ffprobe", "-v", "error", "-select_streams", "v:0", "-count_frames",
         "-show_entries", "stream=nb_read_frames", "-of", "csv=p=0", str(path)],
        capture_output=True, text=True, check=True).stdout.strip()
    return int(out)


def main() -> int:
    seg1_rel, seg2_rel = sys.argv[1], sys.argv[2]
    allow = "--allow-unaccepted" in sys.argv

    seg1 = (PROJ / seg1_rel).resolve()
    seg2 = (PROJ / seg2_rel).resolve()
    n1, n2 = frames(seg1), frames(seg2)
    print(f"seg-1 帧数 {n1} | seg-2 帧数 {n2}")

    edl = {
        "edl_id": "kids-clothing-full-v1",
        "output": {"path": "final/candidate_v1.mp4", "width": 720, "height": 1280,
                   "fps": 30, "fit": "cover"},
        "audio": {"mode": "source_copy", "source": "inputs/reference.mp4"},
        "segments": [
            {"id": "seg-1", "file": seg1_rel, "in_frame": 0, "out_frame": n1, "speed": 1.0,
             "action_items": ["A1", "A2", "A3a"], "note": "0.0-6.0s 全景与穿衣前半"},
            {"id": "seg-2", "file": seg2_rel, "in_frame": 0, "out_frame": n2, "speed": 1.0,
             "action_items": ["A3b", "A4"], "note": "6.0-10.75s 扣盘扣与成衣定格"},
        ],
    }
    (PROJ / "edit" / "edl.json").write_text(json.dumps(edl, ensure_ascii=False, indent=2), encoding="utf-8")
    print("EDL 已写入 edit/edl.json")

    cmd = [sys.executable, str(ROOT / "lampstage-creative-expert" / "scripts" / "vrd-customer" / "assemble.py"),
           "--project", str(PROJ)]
    if allow:
        cmd.append("--allow-unaccepted")
    p = subprocess.run(cmd, capture_output=True, text=True)
    print(p.stdout[-4000:])
    if p.returncode != 0:
        print("STDERR:", p.stderr[-2000:])
    return p.returncode


if __name__ == "__main__":
    sys.exit(main())
