"""本地整片初检和单镜动作导引草稿。无网络、无授权写入、无自动提交。"""
from __future__ import annotations

import argparse
import base64
import json
from pathlib import Path
import subprocess
import tempfile
from statistics import median

import cut_windows
import detect_shots as cuts
from shot_timing import exposure_schedule, valid_motion_counts
import source_bindings as bindings
import vrd_records as rec

MAX_FRAMES = 1800
FPS = 24


def steps(frames):
    """相邻帧的全图亮度差、变化最大的局部亮度差。首帧没有前驱。"""
    width, height = cuts._MAD_WIDTH, cuts._MAD_HEIGHT
    values = [(0., 0.)]
    for prev, curr in zip(frames, frames[1:]):
        delta = bytes(abs(x-y) for x, y in zip(prev, curr))
        # 同一套 64×112 采样上分成 4×7 个小块，捕捉主体局部变化。
        blocks = [sum(sum(delta[j:j+16]) for j in range(i, i+16*width, width))
                  for y in range(0, height, 16) for i in range(y*width, y*width+width, 16)]
        values.append((round(sum(delta)/len(delta), 2), round(max(blocks)/256, 2)))
    return values


def motion(sh, diffs):
    lo, hi = sh["start_frame"], sh["end_frame"]
    # 只看镜内帧对，剪接点单独处理。
    inside = list(range(lo+1, hi))
    ordered = sorted(inside, key=lambda i: sum(diffs[i]), reverse=True)
    peaks = []
    for frame in ordered:
        if not sum(diffs[frame]):
            break
        if all(abs(frame-keep) >= max(2, (hi-lo)//5) for keep in peaks):
            peaks.append(frame)
            if len(peaks) == 2:
                break
    points = {lo, sh["mid_frame"], hi-1}
    for frame in peaks:
        points.update([frame-1, frame])
    # 低变化镜头亦需覆盖后半段，不能只看起手。
    for i in (1, 3, 5, 2, 4):
        if len(points) < 7:
            points.add(lo + (hi-lo-1)*i//6)
    return {"peaks": peaks, "inspect": sorted(points),
            "median_step": median([diffs[i][0] for i in inside] or [0.]),
            "peak_change": list(diffs[peaks[0]]) if peaks else [0., 0.]}


def timeline(shots):
    pts = [t for sh in shots for t in sh["frame_pts_s"]]
    return [round(t-pts[0], 6) for t in [*pts, shots[-1]["end_s"]]]


def align(shots, comparison):
    """仅比较同剪辑时间线，不能用平均帧率强行对齐变帧率或原始生成素材。"""
    left, right = timeline(shots), timeline(comparison)
    if len(left) != len(right) or any(abs(a-b) > .001 for a, b in zip(left, right)):
        raise ValueError("timeline_mismatch: compare a conformed edit with matching frame timestamps")


def review(shots, changes, other=None, other_cuts=(), *, motion_checks=()):
    rows = []
    boundaries = [s["start_frame"] for s in shots[1:]]
    for sh in shots:
        lo, hi = sh["start_frame"], sh["end_frame"]
        ref = motion(sh, changes)
        row = {k: sh[k] for k in ("shot_id", "start_frame", "end_frame", "source_window_s",
                                  "recommended_short_shot_mode", "recommended_request_duration_s",
                                  "recommended_guide_retime")}
        row["reference"] = ref
        nearby = [i for i in motion_checks if lo < i < hi]
        if nearby:
            row["motion_checks"] = nearby
            ref["inspect"] = sorted(set(ref["inspect"]).union(nearby, (i-1 for i in nearby)))
        row["route"] = ("transition" if sh["recommended_short_shot_mode"] == "skip_flash"
                        else "still_check" if sh["is_static_shot"] else "motion")
        row["watch"] = []
        if other is not None:
            row["candidate"] = motion(sh, other)
            # 持续过快或过慢可能没有孤立突变。双阈值避免暗场和压缩噪声放大倍率。
            base, current = ref["median_step"], row["candidate"]["median_step"]
            if (hi-lo >= 8 and abs(current-base) >= 4
                    and max(base, current) >= 2*min(base, current)):
                row["activity"] = "higher" if current > base else "lower"
            # 亮度检测只定位待看帧。强动作、曝光变化和真实跳切都可能命中。
            row["watch"] = [f for f in other_cuts if lo < f < hi and
                            not any(abs(f-c) <= 1 for c in boundaries)]
            row["missing_cut"] = lo > 0 and not any(abs(f-lo) <= 1 for f in other_cuts)
            if row["missing_cut"]:
                row["watch"].insert(0, lo)
        rows.append(row)
    return rows


def adapt(rows, context, spec):
    """换款先核动作依赖。商品事实由看过实物的人提供，不能从画面变化幅度推断。"""
    def label(value):
        return isinstance(value, str) and value == value.strip() and 0 < len(value) <= 320

    if (not isinstance(spec, dict) or set(spec) != {"schema", "inputs", "features", "shots"}
            or spec["schema"] != "lampstage-adaptation@1" or spec["inputs"] != context
            or set(context) != {"source", "product"}):
        raise ValueError("adaptation_inputs")
    features, shots = spec["features"], spec["shots"]
    if (not isinstance(features, dict) or not features
            or any(not label(k) or v not in ("present", "absent", "unknown")
                   for k, v in features.items())):
        raise ValueError("adaptation_features")
    if not isinstance(shots, dict) or set(shots) != {r["shot_id"] for r in rows}:
        raise ValueError("adaptation_shots")
    results = []
    for row in rows:
        item = shots[row["shot_id"]]
        if (not isinstance(item, dict) or set(item) != {"frames", "requires", "intent", "target"}
                or item["frames"] != [row["start_frame"], row["end_frame"]]
                or not all(type(i) is int for i in item["frames"])
                or not label(item["intent"]) or not label(item["target"])
                or not isinstance(item["requires"], list) or not item["requires"]
                or not all(label(k) and k in features for k in item["requires"])
                or len(set(item["requires"])) != len(item["requires"])):
            raise ValueError("adaptation_shot")
        needs = {k: features[k] for k in item["requires"]}
        decision = ("redesign" if "absent" in needs.values() else
                    "verify" if "unknown" in needs.values() else "retain")
        results.append({"intent": item["intent"], "target": item["target"],
                        "requires": needs, "decision": decision})
    for row, result in zip(rows, results):
        row["adaptation"] = result


def pick(rows, choice):
    eligible = [s for s in rows if s["route"] == "motion" and
                ("adaptation" not in s or s["adaptation"]["decision"] == "retain")]
    if choice == "none":
        return None
    if choice == "auto":
        eligible = [s for s in eligible if not s.get("motion_checks")]
        return max(eligible, key=lambda s: sum(s["reference"]["peak_change"]), default=None)
    match = next((r for r in eligible if r["shot_id"] == choice), None)
    if match is None:
        raise ValueError("pilot_not_motion_shot")
    return match


def draft(row, avoid=None, recover=None, mask_top=None):
    start, end = row["start_frame"], row["end_frame"]
    spec = {"id": row["shot_id"], "source_window_s": row["source_window_s"], "fps": FPS,
            "request_duration_s": row["recommended_request_duration_s"],
            "short_shot_mode": row["recommended_short_shot_mode"],
            "guide_retime": row["recommended_guide_retime"]}
    if mask_top is not None:
        if type(mask_top) is not int or not 1 <= mask_top <= 35:
            raise ValueError("mask_top_out_of_range")
        spec["motion_mask_top_pct"] = mask_top
    if avoid is not None or recover is not None:
        if avoid is None or recover is None or mask_top is not None:
            raise ValueError("choose_one_intervention")
        if spec["short_shot_mode"] != "slow_motion" or spec["request_duration_s"] != 3:
            raise ValueError("retiming_requires_short_motion_shot")
        n = end-start
        counts = exposure_schedule(n, FPS*3, tuple(i-start for i in avoid), tuple(i-start for i in recover))
        if counts == exposure_schedule(n, FPS*3):
            raise ValueError("no_repeated_exposures_in_window")
        spec["motion_frame_counts"] = counts
        if not valid_motion_counts(spec, 3):
            raise ValueError("invalid_local_slow_motion")
    return spec


def render_pilot(source, row, folder, avoid, recover, mask_top):
    spec = draft(row, avoid, recover, mask_top)
    result = cut_windows.encode_window(source, spec, folder, FPS)
    file = result["file"]
    expected = spec["request_duration_s"]*FPS
    pts = cuts._probe_frame_times(file)
    if (result["source_frame_range"] != [row["start_frame"], row["end_frame"]]
            or len(pts) != expected or any(abs(t-i/FPS) > .001 for i, t in enumerate(pts))):
        raise ValueError("pilot_frame_mismatch")
    return {"draft": spec, "file": file.name, "sha256": rec.sha256_file(file), "frames": expected,
            "audio": "reference" if result["source_has_audio"] else "silence"}


def thumbnails(path, count, folder):
    """按解码顺序取每一张静帧。浏览器逐帧复核不依赖播放器的近似跳转。"""
    with tempfile.TemporaryDirectory(dir=folder) as scratch:
        subprocess.run(["ffmpeg", "-nostdin", "-v", "error", "-xerror", "-i", str(path),
                        "-map", "0:v:0", "-an", "-vf",
                        "scale=480:480:force_original_aspect_ratio=decrease:force_divisible_by=2",
                        "-fps_mode", "passthrough", "-start_number", "0", "-q:v", "5",
                        str(Path(scratch)/"%05d.jpg")], check=True)
        files = sorted(Path(scratch).glob("*.jpg"))
        if len(files) != count:
            raise ValueError("review_frame_count_mismatch")
        return [base64.b64encode(f.read_bytes()).decode("ascii") for f in files]


def analyze(path, motion_checks=None):
    shots, boundaries, _, frames = cuts.scan_video(path, frame_limit=MAX_FRAMES, motion_checks=motion_checks)
    return shots, boundaries, steps(frames)


def write_review(folder, plan, pictures, anchors=None):
    template = Path(__file__).with_name("director_review.html").read_text("utf-8")
    payload = json.dumps({"plan": plan, "images": pictures, "anchors": anchors}, separators=(",", ":")).replace("<", "\\u003c")
    (folder/"review.html").write_text(template.replace("/*__PASS__*/", payload), "utf-8")
    (folder/"director.json").write_text(json.dumps(plan, ensure_ascii=False, indent=2)+"\n", "utf-8")


def include_observations(rows, hashes, notes, adaptation_hashes=None):
    """只接收同一对输入上的逐镜观察，不把旧片的结论贴在新片上。"""
    if ("candidate" not in hashes or notes.get("schema") != "lampstage-shot-observations@1"
            or notes.get("source_hashes") != hashes or notes.get("adaptation_hashes") != adaptation_hashes
            or not isinstance(notes.get("shots"), dict)
            or set(notes["shots"]) != {row["shot_id"] for row in rows}):
        raise ValueError("observation_context_mismatch")
    for row in rows:
        item = notes["shots"][row["shot_id"]]
        if (not isinstance(item, dict) or set(item) != {"intent", "seen", "route", "frames"}
                or item["route"] not in ("keep", "recheck", "recut", "redo")
                or any(not isinstance(item[k], str) or not 1 <= len(item[k].strip()) <= 320
                       for k in ("intent", "seen"))
                or not isinstance(item["frames"], list) or not item["frames"]
                or not all(type(i) is int and row["start_frame"] <= i < row["end_frame"]
                           for i in item["frames"])):
            raise ValueError("invalid_shot_observation")
        row["observation"] = item


def direct(reference: Path, out: Path, *, candidate: Path | None = None,
           pilot="auto", avoid=None, recover=None, mask_top=None, observations=None,
           product=None, adaptation=None):
    source, dest = rec.safe_absolute_path(reference), rec.safe_absolute_path(out)
    edit = rec.safe_absolute_path(candidate) if candidate is not None else None
    if dest.exists():
        raise FileExistsError("director_output_exists")
    if (product is None) != (adaptation is None):
        raise ValueError("product_and_adaptation_required")
    extra = {} if product is None else {"product": rec.safe_absolute_path(product),
                                        "map": rec.safe_absolute_path(adaptation)}
    binding = {key: rec.sha256_file(p) for key, p in extra.items()}
    if pilot in ("auto", "none") and any(x is not None for x in (avoid, recover, mask_top)):
        raise ValueError("choose_shot_before_adjustment")
    if edit and edit.samefile(source):
        raise ValueError("same_clip")
    assets = {"source": source}
    if edit:
        assets["candidate"] = edit
    hashes = {key: rec.sha256_file(path) for key, path in assets.items()}
    if edit and hashes["source"] == hashes["candidate"]:
        raise ValueError("same_clip")
    checks = []
    shots, boundaries, changes = analyze(source, checks)
    other, other_cuts = None, []
    if edit:
        comparison, other_cuts, other = analyze(edit)
        align(shots, comparison)
    # 候选保留全部可疑变化，不用参考片的合并策略消除成片跳变警报。
    rows = review(shots, changes, other, other_cuts, motion_checks=checks)
    if extra:
        adapt(rows, {"source": hashes["source"], "product": binding["product"]},
              rec.read_json_object(extra["map"]))
    if observations is not None:
        include_observations(rows, hashes, rec.read_json_object(rec.safe_absolute_path(observations)),
                             binding or None)
    selected = pick(rows, pilot)
    pts = timeline(shots)
    plan = {"schema": "lampstage-director-pass@1", "source_hashes": hashes,
            "network": False, "paid_service": False, "acceptance": "unverified",
            "times": pts, "cuts": boundaries, "shots": rows, "pilot": None, "selection": pilot}
    if extra:
        plan["adaptation_hashes"] = binding
    dest.parent.mkdir(parents=True, exist_ok=True)
    with tempfile.TemporaryDirectory(dir=dest.parent, prefix=".director-") as tmp:
        folder = Path(tmp)/"pass"
        folder.mkdir()
        if selected:
            plan["pilot"] = render_pilot(source, selected, folder, avoid, recover, mask_top)
        pictures = {key: thumbnails(p, len(pts)-1, folder) for key, p in assets.items()}
        for key, path in {**assets, **extra}.items():
            if rec.sha256_file(path) != (binding if key in extra else hashes)[key]:
                raise ValueError("input_changed")
        write_review(folder, plan, pictures)
        if dest.exists():
            raise FileExistsError("director_output_exists")
        folder.rename(dest)
    return plan


def verify_project(project):
    """只读已有工程，按原输入重建已存的动作导引。缺失、变更、未完成均不可当成通过。"""
    root = rec.safe_absolute_path(project)
    path = bindings.local(root, "edit/production-plan.json")
    plan = rec.read_json_object(path)
    if plan.get("schema") != "vrd-production-plan@2" or not plan.get("segments"):
        raise ValueError("expected_reference_project")
    source = bindings.local(root, plan["source"]["file"])
    expected = plan["source"]["sha256"]
    if rec.sha256_file(source) != expected:
        raise ValueError("source_changed")
    results, entries = {}, {}
    with tempfile.TemporaryDirectory() as tmp:
        for segment in plan["segments"]:
            sid = segment["id"]
            if (not bindings.identifier(sid) or sid in results
                    or not bindings.guide_spec_valid(plan, segment)):
                raise ValueError("invalid_guide_segment")
            entry = entries[sid] = bindings.guide_entry(root, plan, segment)
            spec = {**segment["guide_spec"], "id": sid,
                    "request_duration_s": segment["request_duration_s"]}
            encoded = cut_windows.encode_window(source, spec, Path(tmp), spec["fps"])
            results[sid] = rec.sha256_file(encoded["file"]) == entry["sha256"]
    if rec.read_json_object(path) != plan or rec.sha256_file(source) != expected:
        raise ValueError("project_changed")
    for segment in plan["segments"]:
        if bindings.guide_entry(root, plan, segment) != entries[segment["id"]]:
            raise ValueError("project_changed")
    return {"byte_matches": results, "network": False, "paid_service": False,
            "acceptance": "unverified"}


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    mode = parser.add_mutually_exclusive_group(required=True)
    mode.add_argument("--reference", type=Path)
    mode.add_argument("--verify-project", type=Path, help="按已有工程计划复算原导引，不写回工程")
    parser.add_argument("--out", type=Path)
    parser.add_argument("--candidate", type=Path, help="与参考片逐帧对齐的整片预剪")
    parser.add_argument("--observations", type=Path, help="已核对本次两份输入的逐镜观察")
    parser.add_argument("--product", type=Path, help="换款时绑定目标实物图或商品资料")
    parser.add_argument("--adaptation", type=Path, help="与实物和原片对应的动作依赖及改拍表")
    parser.add_argument("--pilot", default="auto", help="auto、none 或明确的镜号")
    parser.add_argument("--avoid", type=int, nargs=2, help="遮挡区间，原片全局帧号，含首尾")
    parser.add_argument("--recover", type=int, nargs=2, help="恢复区间，原片全局帧号，含首尾")
    parser.add_argument("--mask-top", type=int, help="仅遮挡所选导引顶部 1 到 35 百分比")
    args = parser.parse_args()
    try:
        project = vars(args).pop("verify_project")
        if project is not None:
            if args.pilot != "auto" or any(x is not None for x in
                    (args.out, args.candidate, args.avoid, args.recover, args.mask_top, args.observations,
                     args.product, args.adaptation)):
                parser.error("--verify-project cannot override recorded inputs")
            result = verify_project(project)
            print(json.dumps(result))
            if not all(result["byte_matches"].values()):
                parser.exit(1, "guide_bytes_changed\n")
            return
        if args.out is None:
            parser.error("--out is required with --reference")
        plan = direct(**vars(args))
    except (OSError, ValueError, KeyError, TypeError, subprocess.CalledProcessError) as exc:
        parser.exit(1, f"{exc}\n")
    print(json.dumps({"shots": len(plan["shots"]), "frames": len(plan["times"])-1,
                      "review": str(args.out/"review.html"),
                      "pilot": (plan["pilot"] or {}).get("file"),
                      "adaptation": {s["shot_id"]: s["adaptation"]["decision"]
                                     for s in plan["shots"] if "adaptation" in s},
                      "watch": {s["shot_id"]: s["watch"] for s in plan["shots"] if s["watch"]},
                      "activity": {s["shot_id"]: s["activity"] for s in plan["shots"] if "activity" in s},
                      "network": False, "paid_service": False, "acceptance": "unverified"},
                     ensure_ascii=False))


if __name__ == "__main__":
    main()
