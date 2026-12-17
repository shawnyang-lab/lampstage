#!/usr/bin/env python3
"""Detect hard shot cuts in a reference video and verify production plans do not cross cuts.

Usage (from expert root):
  python scripts/vrd-customer/detect_shots.py --project "C:/work/project-v1" --video "inputs/reference.mp4"
  python scripts/vrd-customer/detect_shots.py --project "C:/work/project-v1" --video "inputs/reference.mp4" --check-plan "edit/production-plan.json"
"""

from __future__ import annotations

import argparse
from bisect import bisect_left
from fractions import Fraction
import json
import math
import re
import subprocess
import sys
from pathlib import Path
from typing import Any

sys.path.insert(0, str(Path(__file__).resolve().parent))
import vrd_records as rec  # noqa: E402
from shot_timing import recommend_timing

_SCDET_RE = re.compile(r"lavfi\.scd\.score:\s*([0-9]+(?:\.[0-9]+)?),\s*lavfi\.scd\.time:\s*([0-9]+(?:\.[0-9]+)?)")
_MAD_WIDTH = 64
_MAD_HEIGHT = 112
_JPEG_FORMAT = ",format=yuvj420p"


def _parse_fps(probe_summary: dict[str, Any], frame_times: list[float]) -> float:
    visual = next((s for s in probe_summary.get("streams", []) if s.get("codec_type") == "video"), None)
    rate = str((visual or {}).get("avg_frame_rate") or "")
    if "/" in rate:
        num, den = rate.split("/", 1)
        try:
            frac = Fraction(int(num), int(den))
            if frac > 0:
                return float(frac)
        except (ValueError, ZeroDivisionError):
            pass
    if len(frame_times) >= 2 and frame_times[-1] > frame_times[0]:
        return (len(frame_times) - 1) / (frame_times[-1] - frame_times[0])
    return 30.0


class FrameTimes(list):
    """解码帧 PTS 与最后一帧的已知结束时间。"""
    end_time_s: float | None = None


def _probe_frame_times(video: Path) -> list[float]:
    proc = subprocess.run(
        ["ffprobe", "-v", "error", "-select_streams", "v:0", "-show_entries",
         "frame=best_effort_timestamp_time,duration_time,pkt_duration_time", "-of", "json", str(video)],
        capture_output=True, text=True, check=True, encoding="utf-8", errors="replace",
    )
    frames = json.loads(proc.stdout).get("frames", [])
    if any(f.get("best_effort_timestamp_time") in (None, "N/A") for f in frames):
        raise ValueError("missing_frame_timestamp")
    times = FrameTimes(float(f["best_effort_timestamp_time"]) for f in frames)
    if frames:
        duration = frames[-1].get("duration_time") or frames[-1].get("pkt_duration_time")
        if duration not in (None, "N/A") and float(duration) > 0:
            times.end_time_s = times[-1] + float(duration)
    return times


def _time_to_frame(t_sec: float, frame_times: list[float], fps: float) -> int:
    if not frame_times:
        return max(0, int(round(t_sec * fps)))
    idx = bisect_left(frame_times, t_sec)
    if idx == 0:
        return 0
    if idx >= len(frame_times):
        return len(frame_times) - 1
    return idx if abs(frame_times[idx] - t_sec) <= abs(t_sec - frame_times[idx - 1]) else idx - 1


def _detect_scdet_frames(video: Path, frame_times: list[float], fps: float, threshold: float) -> list[int]:
    proc = subprocess.run(
        ["ffmpeg", "-hide_banner", "-v", "info", "-copyts", "-i", str(video),
         "-vf", f"scdet=threshold={threshold}", "-an", "-f", "null", "-"],
        capture_output=True, text=True, encoding="utf-8", errors="replace",
    )
    if proc.returncode != 0:
        raise RuntimeError(f"ffmpeg scdet failed: {proc.stderr.strip()[:300]}")
    frames: list[int] = []
    for line in proc.stderr.splitlines():
        match = _SCDET_RE.search(line)
        if not match:
            continue
        t_sec = float(match.group(2))
        frame_idx = _time_to_frame(t_sec, frame_times, fps)
        if frame_idx > 0:
            frames.append(frame_idx)
    return frames


def _detect_mad_frames(video: Path, threshold: float) -> tuple[list[int], int, list[memoryview]]:
    proc = subprocess.run(
        ["ffmpeg", "-v", "error", "-i", str(video),
         "-vf", f"scale={_MAD_WIDTH}:{_MAD_HEIGHT}",
         "-pix_fmt", "gray", "-fps_mode", "passthrough", "-f", "rawvideo", "-"],
        capture_output=True,
    )
    if proc.returncode != 0:
        err = proc.stderr.decode("utf-8", errors="replace").strip()[:300]
        raise RuntimeError(f"ffmpeg rawvideo failed: {err}")
    frame_bytes = _MAD_WIDTH * _MAD_HEIGHT
    raw = proc.stdout
    total_frames = len(raw) // frame_bytes
    cuts: list[int] = []
    frame_buffer = [
        memoryview(raw)[idx * frame_bytes:(idx + 1) * frame_bytes]
        for idx in range(total_frames)
    ]
    if total_frames <= 1:
        return cuts, total_frames, frame_buffer
    prev = frame_buffer[0]
    for idx in range(1, total_frames):
        curr = frame_buffer[idx]
        mad = sum(abs(a - b) for a, b in zip(prev, curr)) / frame_bytes
        if mad >= threshold:
            cuts.append(idx)
        prev = curr
    return cuts, total_frames, frame_buffer


def merge_cut_candidates(scdet_frames: list[int], mad_frames: list[int], min_gap: int = 2) -> list[int]:
    """Merge nearby scene-cut frame candidates keeping the earliest frame in each cluster."""
    combined = sorted({int(f) for f in (*scdet_frames, *mad_frames) if int(f) > 0})
    merged: list[int] = []
    for frame in combined:
        if not merged or frame - merged[-1] > min_gap:
            merged.append(frame)
    return merged


def _frame_mad(first: bytes | memoryview, second: bytes | memoryview) -> float:
    if len(first) != len(second) or not first:
        return 0.0
    return sum(abs(a - b) for a, b in zip(first, second)) / len(first)


def _shot_intra_mad(
    frame_buffer: list[bytes | memoryview] | None,
    frame_indices: tuple[int, int, int],
) -> float:
    if not frame_buffer or any(index < 0 or index >= len(frame_buffer) for index in frame_indices):
        return 0.0
    start, mid, last = (frame_buffer[index] for index in frame_indices)
    return round(max(
        _frame_mad(start, mid),
        _frame_mad(start, last),
        _frame_mad(mid, last),
    ), 2)


def _shot_mean_step_mad(
    frame_buffer: list[bytes | memoryview] | None,
    start_f: int,
    last_f: int,
) -> float:
    if not frame_buffer or last_f <= start_f or start_f < 0 or last_f >= len(frame_buffer):
        return 0.0
    diffs = [_frame_mad(frame_buffer[idx], frame_buffer[idx + 1]) for idx in range(start_f, last_f)]
    return round(sum(diffs) / len(diffs), 2)


def build_shots(
    total_frames: int,
    fps: float,
    cut_frames: list[int],
    *,
    min_flash_frames: int = 4,
    mad_frames: list[bytes | memoryview] | None = None,
    frame_times: list[float] | None = None,
    end_time_s: float | None = None,
) -> list[dict[str, Any]]:
    """Build contiguous shot intervals [start_frame, end_frame) from interior cut frames."""
    if total_frames <= 0 or fps <= 0:
        raise ValueError("total_frames and fps must be positive")
    times = list(frame_times) if frame_times is not None else [i / fps for i in range(total_frames)]
    if (len(times) != total_frames or any(not math.isfinite(t) for t in times)
            or any(a >= b for a, b in zip(times, times[1:]))):
        raise ValueError("invalid_frame_timestamps")
    final_end = end_time_s if end_time_s is not None else times[-1] + (times[-1] - times[-2] if len(times) > 1 else 1 / fps)
    if not math.isfinite(final_end) or final_end <= times[-1]:
        raise ValueError("invalid_video_end_timestamp")
    cuts = sorted({int(c) for c in cut_frames if 0 < int(c) < total_frames})
    boundaries = [0, *cuts, total_frames]
    shots: list[dict[str, Any]] = []
    for idx, (start_f, end_f) in enumerate(zip(boundaries, boundaries[1:]), 1):
        frame_count = end_f - start_f
        start_s = round(times[start_f], 6)
        end_s = round(times[end_f] if end_f < total_frames else final_end, 6)
        source_duration_s = end_s - start_s
        duration_s = round(source_duration_s, 3)
        last_frame = max(start_f, end_f - 1)
        mid_frame = start_f + (last_frame - start_f) // 2
        intra_shot_mad = _shot_intra_mad(mad_frames, (start_f, mid_frame, last_frame))
        mean_step_mad = _shot_mean_step_mad(mad_frames, start_f, last_frame)
        is_flash = frame_count <= min_flash_frames
        is_static_shot = bool(not is_flash and mad_frames is not None and intra_shot_mad < 4.0 and mean_step_mad < 1.5)
        timing = recommend_timing(source_duration_s, is_flash=is_flash)
        shots.append({
            "shot_id": f"S{idx:02d}",
            "start_frame": start_f,
            "mid_frame": mid_frame,
            "last_frame": last_frame,
            "end_frame": end_f,
            "frame_count": frame_count,
            "start_s": start_s,
            "end_s": end_s,
            "source_window_s": [start_s, end_s],
            "frame_pts_s": times[start_f:end_f],
            "process_frames": list(range(start_f, min(start_f + 4, end_f))),
            "duration_s": duration_s,
            "is_flash": is_flash,
            "needs_retime_for_3s": duration_s < 3.0,
            "intra_shot_mad": intra_shot_mad,
            "mean_step_mad": mean_step_mad,
            "is_static_shot": is_static_shot,
            **timing,
            "static_shot_strategy": "local_still_or_locked_camera_tail_hold" if is_static_shot else None,
            "high_transition_or_entry": not is_flash and intra_shot_mad >= 14.0,
        })
    return shots


def check_plan_against_shots(plan: dict[str, Any], shots: list[dict[str, Any]], *, tolerance_s: float = 0.0005) -> list[str]:
    """Verify no planned segment spans across an interior hard cut or leaks a leading flash shot."""
    violations: list[str] = []
    segments = plan.get("segments") or []
    deep_check = plan.get("schema") == "vrd-production-plan@2"
    # v2 使用 PTS 精度；旧版三位小数窗口仅兼容其四舍五入误差。
    epsilon = 0.00000051 if deep_check else min(tolerance_s, 0.0005)
    for seg in segments:
        if not isinstance(seg, dict):
            violations.append("segment must be an object")
            continue
        seg_id = seg.get("id", "<unknown>")
        window = seg.get("source_window_s")
        if not isinstance(window, (list, tuple)) or len(window) != 2:
            violations.append(f"segment {seg_id} missing valid source_window_s")
            continue
        if (any(type(value) not in (int, float) or not math.isfinite(value) for value in window)
                or not 0 <= window[0] < window[1]):
            violations.append(f"segment {seg_id} missing valid source_window_s")
            continue
        w0, w1 = window
        for prev_shot, next_shot in zip(shots, shots[1:]):
            cut_s = float(prev_shot["end_s"])
            if not (w0 + epsilon < cut_s < w1 - epsilon):
                continue
            if prev_shot.get("is_flash"):
                violations.append(
                    f"segment {seg_id} window [{w0:.3f}, {w1:.3f}] leaks leading flash shot "
                    f"{prev_shot['shot_id']} across {cut_s:.3f}s"
                )
            else:
                violations.append(
                    f"segment {seg_id} window [{w0:.3f}, {w1:.3f}] crosses shot boundary "
                    f"{cut_s:.3f}s ({prev_shot['shot_id']}->{next_shot['shot_id']})"
                )
        if deep_check:
            shot = next(
                (
                    candidate for candidate in shots
                    if float(candidate["start_s"]) - epsilon <= w0
                    and w1 <= float(candidate["end_s"]) + epsilon
                ),
                None,
            )
            if shot is None:
                violations.append(f"segment {seg_id} has no matching shot for observation evidence")
                continue
            if not isinstance(seg.get("source_fact"), str) or not seg["source_fact"].strip():
                violations.append(f"segment {seg_id} missing source_fact")
            if seg.get("uncertainties") != []:
                violations.append(f"segment {seg_id} uncertainties must be []")
            observed = seg.get("observed_frames")
            pts = shot.get("frame_pts_s")
            eligible = [shot["start_frame"] + i for i, ts in enumerate(pts)
                        if w0 - epsilon <= ts < w1 - epsilon] if isinstance(pts, list) else list(range(shot["start_frame"], shot["end_frame"]))
            min_frames = min(4, len(eligible))
            valid_observed = (
                isinstance(observed, list)
                and min_frames > 0
                and len(observed) >= min_frames
                and all(type(frame) is int and frame >= 0 for frame in observed)
                and all(left < right for left, right in zip(observed, observed[1:]))
                and all(frame in eligible for frame in observed)
                and any(observed[i:i + min_frames] == list(range(observed[i], observed[i] + min_frames))
                        for i in range(len(observed) - min_frames + 1))
            )
            if not valid_observed:
                violations.append(
                    f"segment {seg_id} observed_frames must include {min_frames} consecutive frames and be increasing integers within "
                    f"{shot['shot_id']} [{shot['start_frame']}, {shot['last_frame']}]"
                )
    return violations


def _drawtext_label(text: str) -> str:
    font = ""
    if sys.platform == "win32":
        for cand in (r"C:\Windows\Fonts\arial.ttf", r"C:\Windows\Fonts\msyh.ttc", r"C:\Windows\Fonts\segoeui.ttf"):
            if Path(cand).is_file():
                font = "fontfile='" + cand.replace("\\", "/").replace(":", "\\:") + "':"
                break
    safe_text = text.replace("\\", "\\\\").replace(":", "\\:").replace("'", "\\'")
    return (
        f"drawtext={font}text='{safe_text}':x=4:y=4:fontsize=16:"
        "fontcolor=yellow:box=1:boxcolor=black@0.6"
    )


def _contact_frame_indices(shots: list[dict[str, Any]]) -> list[tuple[int, str]]:
    result = []
    for shot in shots:
        result.extend((int(shot.get(key, shot["start_frame"])), label)
                      for key, label in (("start_frame", "Start"), ("mid_frame", "Mid"), ("last_frame", "End")))
        process = shot.get("process_frames") or [shot["start_frame"]]
        result.extend((process[min(i, len(process) - 1)], "Process") for i in range(4))
    return result


def _render_contact_sheet(video: Path, shots: list[dict[str, Any]], out_jpg: Path) -> None:
    if not shots:
        return
    frame_labels = _contact_frame_indices(shots)
    split_outputs = "".join(f"[v{idx}]" for idx in range(len(frame_labels)))
    branches = [f"[0:v]split={len(frame_labels)}{split_outputs}"]
    rendered = []
    for idx, (frame_index, label) in enumerate(frame_labels):
        rendered.append(
            f"[v{idx}]select='eq(n\\,{frame_index})',{_drawtext_label(f'{label} f{frame_index}')},"
            f"scale=180:-1[s{idx}]"
        )
    rows = len(shots)
    concat_inputs = "".join(f"[s{idx}]" for idx in range(len(frame_labels)))
    filter_complex = ";".join([branches[0], *rendered]) + (
        f";{concat_inputs}concat=n={len(frame_labels)}:v=1:a=0,"
        f"tile=7x{rows}:padding=2{_JPEG_FORMAT}[out]"
    )
    cmd = [
        "ffmpeg", "-v", "error", "-y", "-i", str(video),
        "-filter_complex", filter_complex, "-map", "[out]", "-frames:v", "1", str(out_jpg),
    ]
    proc = subprocess.run(cmd, capture_output=True, text=True, encoding="utf-8", errors="replace")
    if proc.returncode != 0:
        # 单路 select 会吞掉重复帧并改变列序，不能用它冒充带编号的过程证据。
        raise RuntimeError("shot_contact_sheet_failed")


def sustained_motion(boundaries, scene_changes, frames, min_gap):
    """双侧变化都接近当前变化，可能是连续移动。仅提示导演复看，保留独立切镜证据。"""
    if not frames:
        return []
    uncertain = []
    for i in boundaries:
        if i < 2 or i + 1 >= len(frames) or any(abs(i-j) <= min_gap for j in scene_changes):
            continue
        before, peak, after = (_frame_mad(frames[j-1], frames[j]) for j in (i-1, i, i+1))
        if peak > 0 and min(before, after) >= 0.75 * peak:
            uncertain.append(i)
    return uncertain


def scan_video(video_path: Path, *, scdet_threshold: float = 8.0, mad_threshold: float = 22.0,
               min_gap: int = 2, frame_limit: int | None = None, motion_checks=None):
    """共享解码与分镜，允许整片复核直接使用同一批灰度帧。"""
    probe_summary = rec.probe(video_path)
    times = _probe_frame_times(video_path)
    fps = _parse_fps(probe_summary, times)
    if frame_limit is not None and len(times) > frame_limit:
        raise ValueError("director_clip_too_long")
    scdet_frames = _detect_scdet_frames(video_path, times, fps, scdet_threshold)
    mad_result = _detect_mad_frames(video_path, mad_threshold)
    if len(mad_result) == 3:
        mad_frames, raw_total, frame_buffer = mad_result
    else:
        mad_frames, raw_total = mad_result
        frame_buffer = None
    if not times:
        raise ValueError("missing_frame_timestamp")
    total_frames = len(times)
    if raw_total != len(times):
        raise ValueError("frame_timestamp_count_mismatch")
    cut_frames = merge_cut_candidates(scdet_frames, mad_frames, min_gap=min_gap)
    # 仅初检请求合并。正式计划校验继续使用全部原始候选，避免自动跨镜生成。
    if motion_checks is not None:
        uncertain = sustained_motion(cut_frames, scdet_frames, frame_buffer, min_gap)
        motion_checks.extend(uncertain)
        cut_frames = [i for i in cut_frames if i not in uncertain]
    visual = next((s for s in probe_summary.get("streams", []) if s.get("codec_type") == "video"), {})
    duration = visual.get("duration") or probe_summary.get("format_duration")
    end_time = getattr(times, "end_time_s", None)
    if end_time is None:
        end_time = float(duration) + times[0] if duration and times else None
    shots = build_shots(total_frames, fps, cut_frames, mad_frames=frame_buffer,
                        frame_times=times or None, end_time_s=end_time)
    return shots, cut_frames, fps, frame_buffer


def detect_shots(
    video: Path,
    out_dir: Path,
    *,
    project: Path | None = None,
    scdet_threshold: float = 8.0,
    mad_threshold: float = 22.0,
    min_gap: int = 2,
) -> dict[str, Any]:
    """Run hard-cut detection on `video` and write `shots.json` + `shots_contact.jpg` into `out_dir`."""
    video_path = rec.safe_absolute_path(video)
    out_path = Path(out_dir).resolve()
    out_path.mkdir(parents=True, exist_ok=True)
    shots, cut_frames, fps, _ = scan_video(video_path, scdet_threshold=scdet_threshold,
                                            mad_threshold=mad_threshold, min_gap=min_gap)
    total_frames = shots[-1]["end_frame"]
    contact_jpg = out_path / "shots_contact.jpg"
    _render_contact_sheet(video_path, shots, contact_jpg)
    shots_json = out_path / "shots.json"
    report = {
        "schema": "vrd-shot-cuts@1",
        "detected_at": rec.now_iso(),
        "video": rec.relpath(project, video_path) if project is not None else str(video_path),
        "video_sha256": rec.sha256_file(video_path),
        "fps": round(fps, 6),
        "total_frames": total_frames,
        "duration_s": shots[-1]["end_s"],
        "time_basis": "decoded_frame_pts",
        "interval_convention": "[start,end)",
        "scdet_threshold": scdet_threshold,
        "mad_threshold": mad_threshold,
        "min_gap_frames": min_gap,
        "cut_frames": cut_frames,
        "shots_count": len(shots),
        "shots": shots,
        "contact_sheet": rec.relpath(project, contact_jpg) if project is not None else str(contact_jpg),
    }
    shots_json.write_text(json.dumps(report, ensure_ascii=False, indent=2) + "\n", encoding="utf-8")
    return report


def _resolve_input(project: Path | None, value: str) -> Path:
    path = Path(value)
    if not path.is_absolute() and project is not None:
        return (project / path).resolve()
    return path.resolve()


def main() -> int:
    parser = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    parser.add_argument("--project", help="Project root directory")
    parser.add_argument("--video", required=True, help="Video file path (absolute or relative to --project)")
    parser.add_argument("--out-dir", help="Output directory (defaults to <project>/evidence/shots_<video_stem>)")
    parser.add_argument("--scdet-threshold", type=float, default=8.0)
    parser.add_argument("--mad-threshold", type=float, default=22.0)
    parser.add_argument("--min-gap", type=int, default=2)
    parser.add_argument("--check-plan", help="Optional production-plan.json path to verify no cross-cut windows")
    args = parser.parse_args()

    project = rec.safe_absolute_path(Path(args.project)) if args.project else None
    video = _resolve_input(project, args.video)
    if not video.is_file():
        print(json.dumps({"ok": False, "error": "video_not_found", "video": str(video)}, ensure_ascii=False))
        return 1
    if project and args.check_plan:
        plan = rec.read_json_object(_resolve_input(project, args.check_plan))
        if plan.get('schema') == 'vrd-production-plan@2' and plan.get('plan_origin') == {'kind': 'reference_analysis'}:
            import reference_review
            # 已绑定的分镜报告不能因复查而被新时间戳覆盖。
            violations = reference_review.observation_errors(project, plan)
            if rec.sha256_file(video) != plan.get('source', {}).get('sha256'):
                violations.append({'code': 'source_binding_mismatch', 'location': 'source'})
            print(json.dumps({'ok': not violations, 'violations': violations}, ensure_ascii=False))
            return 2 if violations else 0
    if args.out_dir:
        out_dir = _resolve_input(project, args.out_dir)
    elif project is not None:
        out_dir = project / "evidence" / f"shots_{video.stem}"
    else:
        out_dir = video.parent / f"shots_{video.stem}"

    report = detect_shots(
        video,
        out_dir,
        project=project,
        scdet_threshold=args.scdet_threshold,
        mad_threshold=args.mad_threshold,
        min_gap=args.min_gap,
    )
    shots_json = out_dir / "shots.json"
    summary: dict[str, Any] = {
        "ok": True,
        "shots_count": report["shots_count"],
        "cut_frames": report["cut_frames"],
        "shots_json": rec.relpath(project, shots_json) if project is not None else str(shots_json),
        "contact_sheet": report["contact_sheet"],
    }
    if args.check_plan:
        plan_path = _resolve_input(project, args.check_plan)
        plan = rec.read_json_object(plan_path)
        violations = check_plan_against_shots(plan, report["shots"])
        summary["plan_checked"] = rec.relpath(project, plan_path) if project is not None else str(plan_path)
        summary["violations"] = violations
        if violations:
            summary["ok"] = False
            print(json.dumps(summary, ensure_ascii=False, indent=2))
            return 2
    print(json.dumps(summary, ensure_ascii=False, indent=2))
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
