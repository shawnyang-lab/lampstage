#!/usr/bin/env python3
"""Assemble a candidate from edit/edl.json (local FFmpeg only).

EDL format:
{
  "edl_id": "v1",
  "output": {"path": "final/candidate_v1.mp4", "width": 720, "height": 1280, "fps": 30,
             "fit": "cover"},                       # cover = scale up + center crop (no stretch)
  "audio": {"mode": "source_copy", "source": "inputs/reference.mp4"},   # or "silent" | "none"
  "segments": [
    {"id": "A", "file": "candidates/A/A_..._node214.mp4", "in_frame": 4, "out_frame": 96,
     "speed": 1.0, "action_items": ["A_put_on"], "note": "drop 4-frame reference prefix"}
  ]
}
Only clips with a current vrd-segment-review@2 record may be used. The shared contract
requires reviewer, local hashed evidence, a decoded-frame report, current plan context
and every required action. A complete EDL must cover production-plan.json in order.
--allow-unaccepted always builds a permanent 'preview'.
Frames are zero-based, [in_frame, out_frame) in the clip's own frame index. speed>1 plays faster
(setpts=PTS/speed). Joins are hard cuts (the default per segmentation-rules). Audio: generated-clip
audio is always dropped; source_copy attaches the original audio stream once with -c:a copy and
trims to the video length; if the video is longer, the tail is silent (stated in the manifest).

Writes the candidate plus <candidate>.manifest.json (per-segment source frames -> output frames,
hashes, ffmpeg version) and appends job + asset events. Refuses to overwrite.
"""

from __future__ import annotations

import argparse
import json
import math
import shutil
import subprocess
import sys
import tempfile
from fractions import Fraction
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent))
import vrd_records as rec  # noqa: E402
import review_contract as reviews


def accepted_files(project: Path, snapshots: dict[str, Path] | None = None) -> set[str]:
    """Use the same strict review contract as tail references and delivery status."""
    try:
        plan, rows = reviews.read_plan(project), rec.read(project, 'qa')
        from validate_plan import validate
        if not validate(plan, Path(project))['ok']:
            return set()
        files = snapshots if snapshots is not None else {
            q['file'] for q in rows if q.get('scope') == 'segment_acceptance' and isinstance(q.get('file'), str)}
        accepted = set()
        for file in files:
            review = reviews.latest_segment(project, rows, file)
            if review and not reviews.segment_errors(project, plan, review.get('segment_id'), file, review,
                                                     snapshots.get(file) if snapshots is not None else None):
                accepted.add(file)
        return accepted
    except (OSError, ValueError, TypeError, KeyError, AttributeError):
        return set()


def snapshot_file(source: Path, dest: Path) -> str:
    """Copy and bind the bytes before any encoder opens them; reject a changing source."""
    before = rec.sha256_file(source)
    shutil.copyfile(source, dest)
    if rec.sha256_file(dest) != before or rec.sha256_file(source) != before:
        raise SystemExit(f"input changed while snapshotting: {source}")
    return before


def fps_of(media: dict) -> Fraction:
    for s in media["streams"]:
        if s.get("codec_type") == "video":
            try:
                fps = Fraction(s["avg_frame_rate"])
            except (KeyError, ValueError, ZeroDivisionError):
                raise SystemExit("source video has no valid frame rate")
            if fps <= 0:
                raise SystemExit("source video frame rate must be positive")
            return fps
    raise SystemExit("no video stream")


def video_filter(seg: dict, src_fps: Fraction, out: dict) -> str:
    a, b = seg["in_frame"], seg["out_frame"]
    if type(a) is not int or type(b) is not int or a < 0 or b <= a:
        raise SystemExit(f"segment {seg['id']}: frame interval must be integers with 0 <= in_frame < out_frame")
    speed = seg.get("speed", 1.0)
    if isinstance(speed, bool) or not isinstance(speed, (int, float)) or not math.isfinite(speed) or speed <= 0:
        raise SystemExit(f"segment {seg['id']}: speed must be a finite positive number")
    w, h, fps = out["width"], out["height"], out["fps"]
    fit = out.get("fit", "cover")
    if fit == "cover":
        scale = f"scale={w}:{h}:force_original_aspect_ratio=increase,crop={w}:{h}"
    elif fit == "stretch":
        scale = f"scale={w}:{h}"
    else:
        raise SystemExit("fit must be cover or stretch")
    # Normalize the range tag before the parts are concatenated. Without this,
    # clips that carry different range metadata produce a candidate whose frames
    # switch between `unknown` and `tv` at a join. Besides possible color shifts,
    # ffmpeg 8's JPEG encoder rejects a grid whose first selected frame is tagged
    # limited-range. Keep the encoded pixel format and its metadata consistent.
    return (reviews.temporal_filter(seg, fps) +
            f",{scale},setsar=1,format=yuv420p,setparams=range=limited")


def audio_tempo(speed):
    """FFmpeg atempo stages each stay in their supported 0.5..2 range."""
    filters = []
    while speed > 2:
        filters.append('atempo=2')
        speed /= 2
    while speed < 0.5:
        filters.append('atempo=0.5')
        speed *= 2
    filters.append(f'atempo={speed:g}')
    return ','.join(filters)


def main() -> int:
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument("--project", required=True)
    ap.add_argument("--edl", default="edit/edl.json")
    ap.add_argument("--crf", type=int, default=17)
    ap.add_argument("--allow-unaccepted", action="store_true", help="build a preview from unreviewed segments")
    args = ap.parse_args()
    with tempfile.TemporaryDirectory() as snapshot_root:
        return assemble_snapshot(args, Path(snapshot_root))


def assemble_snapshot(args, snapshot_root: Path) -> int:
    project = Path(args.project)
    edl_path = snapshot_root / "edl.json"
    edl_hash = snapshot_file(project / args.edl, edl_path)
    edl = json.loads(edl_path.read_text(encoding="utf-8"))
    preview_requested = args.allow_unaccepted or edl.get('intent') == 'preview'
    plan = None
    plan_hash = None
    plan_file_hash = None
    review_bindings = []
    try:
        plan_file_hash = snapshot_file(project / 'edit/production-plan.json', snapshot_root / 'production-plan.json')
        plan = json.loads((snapshot_root / 'production-plan.json').read_text(encoding='utf-8'))
        plan_hash = rec.canonical_hash(plan)
        coverage = reviews.coverage_errors(project, plan, edl, rec.read(project, 'qa'))
        review_bindings = reviews.review_bindings(project, edl, rec.read(project, 'qa'))
    except (OSError, ValueError, TypeError, KeyError):
        coverage = ['missing_or_invalid_plan_review']
    out = edl["output"]
    if not isinstance(edl.get("segments"), list) or not edl["segments"]:
        raise SystemExit("EDL must contain at least one segment")
    if any(type(out.get(key)) is not int or out[key] <= 0 or out[key] % 2 for key in ("width", "height")):
        raise SystemExit("output width and height must be positive even integers")
    fps = out.get("fps")
    if isinstance(fps, bool) or not isinstance(fps, (int, float)) or not math.isfinite(fps) or fps <= 0:
        raise SystemExit("output fps must be a finite positive number")
    dest = project / out["path"]
    if dest.exists():
        raise SystemExit(f"{dest} exists; new EDL versions need a new output path")
    dest.parent.mkdir(parents=True, exist_ok=True)

    original = isinstance(plan, dict) and plan.get('plan_origin') == {'kind':'original_script'}
    if original and reviews.original_audio_errors(project, plan, edl):
        raise SystemExit('original audio requirements are incomplete')
    audio = edl.get("audio", {"mode": "source_copy", "source": "inputs/reference.mp4"})
    if audio["mode"] not in ("source_copy", "silent", "none", "candidate_concat") or audio['mode']=='candidate_concat' and not original:
        raise SystemExit("unsupported audio mode")
    files = [s["file"] for s in edl["segments"]]
    if audio["mode"] == "source_copy":
        files.append(audio["source"])
    snapshots, input_hashes = {}, {}
    for i, file in enumerate(dict.fromkeys(files)):
        copy = snapshot_root / f"input_{i:04d}{Path(file).suffix}"
        input_hashes[file] = snapshot_file(project / file, copy)
        snapshots[file] = copy
    if audio["mode"] == "source_copy":
        audio = {**audio, "source_sha256": input_hashes[audio["source"]]}

    accepted = accepted_files(project, snapshots)
    try:
        coverage = reviews.coverage_errors(project, plan, edl, rec.read(project, 'qa'), snapshots)
    except (OSError, ValueError, TypeError, KeyError):
        coverage = ['missing_or_invalid_plan_review']
    unaccepted = [s["file"] for s in edl["segments"] if s["file"] not in accepted]
    if unaccepted and not preview_requested:
        raise SystemExit("EDL uses segments without an accepted review in records/qa.jsonl "
                         f"(current vrd-segment-review@2 with reviewer, hashed evidence and actions): {unaccepted}. Review them first, or pass "
                         "--allow-unaccepted to build a preview (it will be labelled preview).")
    if coverage and not preview_requested:
        raise SystemExit(f"EDL coverage review failed: {coverage}; use --allow-unaccepted for preview")

    mapping, parts = [], []
    cursor = 0
    with tempfile.TemporaryDirectory() as tmp:
        for i, seg in enumerate(edl["segments"]):
            src = snapshots[seg["file"]]
            media = rec.probe(src)
            src_fps = fps_of(media)
            filters = video_filter(seg, src_fps, out)
            source_video = next(s for s in media["streams"] if s.get("codec_type") == "video")
            try:
                source_frames = int(source_video.get("nb_frames") or 0)
            except (TypeError, ValueError):
                source_frames = 0
            if source_frames <= 0 or seg["out_frame"] > source_frames:
                raise SystemExit(f"segment {seg['id']}: frame interval exceeds the verified source frame count ({source_frames})")
            part = Path(tmp) / f"part_{i:02d}.mp4"
            subprocess.run(["ffmpeg", "-v", "error", "-i", str(src), "-map", "0:v:0", '-an', "-vf", filters,
                            "-fps_mode", "passthrough",
                            "-c:v", "libx264", "-preset", "medium", "-crf", str(args.crf), str(part)], check=True)
            part_video = next((s for s in rec.probe(part)["streams"] if s.get("codec_type") == "video"), {})
            frames = int(part_video.get("nb_frames") or 0)
            if frames <= 0:
                raise SystemExit(f"segment {seg['id']}: encoding produced zero video frames")
            exact_index = reviews.visible_source_frames(src, seg, out['fps'])
            if len(exact_index) != frames:
                raise SystemExit(f"segment {seg['id']}: encoded frame count differs from frame trace")
            a, b, speed = int(seg["in_frame"]), int(seg["out_frame"]), float(seg.get("speed", 1.0))
            ratio = float(src_fps) * speed / out["fps"]       # source frames advanced per output frame
            src_index = [min(b - 1, a + int(j * ratio)) for j in range(frames)]
            if 'motion_frame_counts' in seg:
                src_index = exact_index
            repeats = sum(1 for x, y in zip(src_index, src_index[1:]) if x == y)
            skips = sum(max(0, y - x - 1) for x, y in zip(src_index, src_index[1:]))
            mapping.append({"segment": seg["id"], "file": seg["file"], "file_sha256": input_hashes[seg["file"]],
                            "source_frames": [int(seg["in_frame"]), int(seg["out_frame"])], "source_fps": str(src_fps),
                            "speed": float(seg.get("speed", 1.0)), "output_frames": [cursor, cursor + frames],
                            "action_items": seg.get("action_items", []), "note": seg.get("note"),
                            "approx_source_frame_per_output": src_index,
                            "exact_source_frame_per_output": exact_index,
                            "temporal_filter": reviews.temporal_filter(seg, out['fps']),
                            "repeated_source_frames": repeats, "skipped_source_frames": skips,
                            **({"retiming_warning": "extreme_speed_over_2x"} if speed > 2.05 else {}),
                            "accepted_review": seg["file"] in accepted})
            cursor += frames
            parts.append(part)
        concat = Path(tmp) / "concat.txt"
        concat.write_text("".join("file '" + p.as_posix().replace("'", "'\\''") + "'\n" for p in parts),
                          encoding="utf-8")
        video_only = Path(tmp) / "video_only.mp4"
        subprocess.run(["ffmpeg", "-v", "error", "-f", "concat", "-safe", "0", "-i", str(concat), "-c", "copy",
                        str(video_only)], check=True)
        video_seconds = cursor / out["fps"]
        audio_note = None
        if audio["mode"] == "source_copy":
            src_audio = snapshots[audio["source"]]
            offset = (audio['source_window_s'][0] if original else plan['segments'][0]['source_window_s'][0]
                      if plan and reviews.action_matrix.reference(plan) and not coverage else 0)
            seek = ['-ss', str(offset)] if original or offset else []
            codec = 'aac' if original or offset else 'copy'
            if not original:
                audio = {**audio, 'source_offset_s': offset}
            subprocess.run(["ffmpeg", "-v", "error", "-i", str(video_only), *seek, "-i", str(src_audio), "-map", "0:v:0",
                            "-map", "1:a:0", "-c:v", "copy", "-c:a", codec, "-t", f"{video_seconds:.6f}",
                            "-movflags", "+faststart", str(dest)], check=True)
            src_audio_s = float(next(s for s in rec.probe(src_audio)["streams"] if s["codec_type"] == "audio")["duration"])
            if video_seconds > src_audio_s + 0.05:
                audio_note = f"original audio ends at {src_audio_s:.3f}s; last {video_seconds - src_audio_s:.3f}s silent"
        elif audio["mode"] == "silent":
            subprocess.run(["ffmpeg", "-v", "error", "-i", str(video_only), "-f", "lavfi", "-i",
                            "anullsrc=channel_layout=mono:sample_rate=48000", "-map", "0:v:0", "-map", "1:a:0",
                            "-c:v", "copy", "-c:a", "aac", "-shortest", "-movflags", "+faststart", str(dest)], check=True)
        elif audio["mode"] == "none":
            subprocess.run(["ffmpeg", "-v", "error", "-i", str(video_only), "-c", "copy", "-movflags", "+faststart",
                            str(dest)], check=True)
        elif audio['mode'] == 'candidate_concat':
            # Encode audio once after joining. AAC in intermediate parts contributes
            # encoder priming timestamps to concat, which can shift picture and sound.
            command = ['ffmpeg','-v','error','-i',str(video_only)]
            audio_filters, labels = [], []
            for i, (seg, rendered) in enumerate(zip(edl['segments'],mapping),1):
                command += ['-i',str(snapshots[seg['file']])]
                src_fps = float(Fraction(rendered['source_fps']))
                a_s,b_s = seg['in_frame']/src_fps, seg['out_frame']/src_fps
                seconds = (rendered['output_frames'][1]-rendered['output_frames'][0])/out['fps']
                label = f'audio{i}'
                audio_filters.append(f'[{i}:a:0]atrim=start={a_s:.9f}:end={b_s:.9f},'
                    'asetpts=PTS-STARTPTS,'+audio_tempo(float(seg.get('speed',1.0)))+
                    ',aformat=sample_rates=48000:channel_layouts=stereo,'
                    f'apad=whole_dur={seconds:.9f},atrim=duration={seconds:.9f}[{label}]')
                labels.append(f'[{label}]')
            audio_filters.append(''.join(labels)+f'concat=n={len(labels)}:v=0:a=1[joined_audio]')
            command += ['-filter_complex',';'.join(audio_filters),'-map','0:v:0','-map','[joined_audio]',
                        '-c:v','copy','-c:a','aac','-t',f'{video_seconds:.6f}','-movflags','+faststart',str(dest)]
            subprocess.run(command,check=True)
        else:
            raise SystemExit("audio.mode must be source_copy | silent | none")

    ffver = subprocess.run(["ffmpeg", "-version"], capture_output=True, text=True).stdout.splitlines()[0]
    media = rec.probe(dest)
    # Preserve the encoded snapshot, but do not qualify a build whose live inputs changed.
    try:
        changed = (rec.sha256_file(project / args.edl) != edl_hash
                   or rec.sha256_file(project / 'edit/production-plan.json') != plan_file_hash
                   or rec.canonical_hash(reviews.read_plan(project)) != plan_hash
                   or any(rec.sha256_file(project / file) != sha for file, sha in input_hashes.items())
                   or reviews.review_bindings(project, edl, rec.read(project, 'qa')) != review_bindings
                   or bool(reviews.coverage_errors(project, plan, edl, rec.read(project, 'qa'), output_mapping=mapping)))
    except (OSError, ValueError, TypeError, KeyError):
        changed = True
    import action_matrix
    output_actions = (action_matrix.rendered(plan, rec.read(project, 'qa'), mapping)
                      if plan and action_matrix.reference(plan) and not (coverage or changed or unaccepted) else [])
    manifest = {"output_actions": output_actions, "review_contract": reviews.CONTRACT, "plan_sha256": plan_hash,
                "plan_file_sha256": plan_file_hash,
                "review_bindings": review_bindings,
                "coverage_errors": coverage, "inputs_changed_during_assembly": changed,
                "edl_file": args.edl,
                "edl_id": edl.get("edl_id"), "label": "preview" if preview_requested or unaccepted or coverage or changed else "candidate", "edl_sha256": edl_hash,
                "output": rec.relpath(project, dest), "sha256": rec.sha256_file(dest), "media": media,
                "frames": cursor, "audio": {**audio, "note": audio_note}, "joins": "hard_cut",
                "mapping": mapping, "ffmpeg": ffver, "created_at": rec.now_iso()}
    Path(str(dest) + ".manifest.json").write_text(json.dumps(manifest, ensure_ascii=False, indent=2), encoding="utf-8")
    rec.register_asset(project, dest, asset_id=f"candidate-{edl.get('edl_id')}", kind="video", role="assembled_candidate",
                       origin="derived", parents=[m["file"] for m in mapping], metadata=media)
    rec.append(project, "jobs", {"job_id": f"assemble-{edl.get('edl_id')}", "engine_step": "assemble",
                                 "state": "succeeded", "output_refs": [rec.relpath(project, dest)],
                                 "cost": {"amount": 0, "unit": "local_run", "kind": "internal"},
                                 "next_action": "run qa_media.py, then review the action matrix"})
    print(json.dumps({k: manifest[k] for k in ("output", "sha256", "frames", "audio")}, ensure_ascii=False, indent=2))
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
