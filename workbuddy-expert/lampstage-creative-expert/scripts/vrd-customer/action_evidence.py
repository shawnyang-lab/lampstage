"""用工程绑定的状态图筛查固定机位动作。相似度只能定位证据，不能自动验收。"""
from __future__ import annotations

import argparse
import json
import math
from pathlib import Path
import re
import subprocess
import tempfile

import detect_shots as cuts
import sleeve_bridge
import source_bindings as bindings
import vrd_records as rec

W, H = cuts._MAD_WIDTH, cuts._MAD_HEIGHT
STATES = ("start", "process", "end")


def score_frames(frames, anchors, area):
    """仅比较状态图间实际变化的像素，避免背景相同掩盖局部缺失。"""
    if (len(anchors) != 3 or len(frames) < 3
            or any(len(f) != W*H for f in [*anchors, *frames])):
        raise ValueError("bad_evidence_frames")
    if len(area) != 4 or any(type(x) is not int for x in area):
        raise ValueError("invalid_action_area")
    x, y, width, height = area
    if min(x, y) < 0 or min(width, height) <= 0 or x+width > 100 or y+height > 100:
        raise ValueError("invalid_action_area")
    indexes = [r*W+c for r in range(y*H//100, (y+height)*H//100)
               for c in range(x*W//100, (x+width)*W//100)]
    active = [i for i in indexes if max(a[i] for a in anchors)-min(a[i] for a in anchors) > 22]
    if len(active) < 32:
        raise ValueError("indistinct_anchors")

    def distances(frame):
        return [sum(abs(frame[i]-ref[i]) for i in active)/len(active) for ref in anchors]

    spacing = [min(v for j, v in enumerate(distances(a)) if j != i)
               for i, a in enumerate(anchors)]
    if min(spacing) < 12:
        raise ValueError("indistinct_anchors")
    labels, errors = [], []
    for frame in frames:
        diff = distances(frame)
        errors.append(diff)
        first, second, _ = sorted(range(3), key=lambda j: diff[j])
        # 遇到位置漂移、遮挡或两个状态都像时不强行归类。
        confident = (diff[first] <= min(30, .65*spacing[first])
                     and diff[second]-diff[first] >= .10*spacing[first])
        labels.append(STATES[first] if confident else "unknown")
    nearest = {state: min(range(len(frames)), key=lambda i: errors[i][j])
               for j, state in enumerate(STATES)}
    return labels, nearest, len(active)


def assess(labels, pts):
    """按实际时间判断状态顺序。未知区间既不补齐也不推断动作完成。"""
    if (not labels or len(pts) != len(labels)+1 or any(s not in (*STATES, "unknown") for s in labels)
            or not all(math.isfinite(t) for t in pts) or any(a >= b for a, b in zip(pts, pts[1:]))):
        raise ValueError("invalid_action_timeline")
    spans = []
    for i, name in enumerate(labels):
        if not spans or spans[-1]["state"] != name:
            spans.append({"state": name, "first": i})
        span = spans[-1]
        span["last"] = i
        span["stable"] = (i > span["first"] and pts[i+1]-pts[span["first"]] >= .080-1e-6)
    stable = [r["state"] for r in spans if r["stable"] and r["state"] != "unknown"]
    issues = []
    if labels[0] != "start" or not spans[0]["stable"]:
        issues.append("start_unconfirmed")
    if "process" not in stable:
        issues.append("process_unconfirmed")
    if labels[-1] != "end" or not spans[-1]["stable"]:
        issues.append("end_not_held")
    if any(STATES.index(b) < STATES.index(a) for a, b in zip(stable, stable[1:])):
        issues.append("state_reversal")
    if any(r["state"] == "unknown" and pts[r["last"]+1]-pts[r["first"]] >= .25 for r in spans):
        issues.append("visibility_gap")
    return {"spans": spans, "issues": issues,
            "route": "inspect_mismatch" if issues else "inspect_contact",
            "acceptance": "unverified", "generation_authorized": False}


def continuity(changes):
    """仅在本应连续的单镜中检查停顿及跳步。变化占比不是语义正确率。"""
    values = [v[0] for v in changes[1:]]
    if len(values) < 8:
        return {"available": False, "events": [], "issue": "insufficient_samples"}
    ordered = sorted(range(len(values)), key=lambda i: -values[i])[:2]
    mass = sum(values)
    ratio = sum(values[i] for i in ordered)/mass if mass else 0.
    still = sum(v < 1.5 for v in values)/len(values)
    issue, events = None, []
    if max(values) < 1.5:
        issue = "no_visible_change"
    elif still >= .80 and ratio >= .40 and max(values) >= 8:
        issue = "step_transition"
        events = sorted(i+1 for i in ordered if values[i] >= 4)
    return {"available": True, "events": events, "issue": issue,
            "low_motion_ratio": round(still, 4), "top_two_share": round(ratio, 4)}


def next_check(issues):
    """优先处理能推翻整个动作的证据，不自动替用户决定重拍或扣费。"""
    if "state_reversal" in issues:
        return "核对图片角色与动作方向。若确认顺序相反，重排起点、过程与落点，再检查接触点。"
    if "step_transition" in issues or "no_visible_change" in issues:
        return "先看变化点前后。若只有姿势切换，换用能看清连续操作的动作素材，保留通过的商品与场景参考。"
    if "possible_internal_cut" in issues:
        return "确认镜内是否切换机位。若动作被截断，先找同一机位的连续片段。"
    if "visibility_gap" in issues or "process_unconfirmed" in issues:
        return "核实遮挡、构图和动作区。看不清过程时补一段可见的操作证据，不从终态推断动作。"
    if issues:
        return "先核对首尾保持时间、相邻镜头和素材帧率，再决定是否能靠剪辑修复。"
    return "状态顺序初筛未见异常。仍要检查动作路径、接触关系、商品细节和前后镜头衔接。"


def project_inputs(root, request_id, middle):
    if not bindings.identifier(request_id):
        raise ValueError("bad_request_id")
    request = rec.read_json_object(bindings.local(root, f"requests/lampstage/{request_id}.json"))
    plan = rec.read_json_object(bindings.local(root, "edit/production-plan.json"))
    digest = request.get("output_sha256")
    sid = request.get("segment_id")
    if (not bindings.identifier(sid) or request.get("request_id") != request_id
            or request.get("remote_status") != "completed"
            or not isinstance(digest, str) or not re.fullmatch("[a-f0-9]{64}", digest)
            or (request.get("output") or {}).get("sha256") != digest
            or request.get("plan_sha256") != rec.canonical_hash(plan)
            or request.get("project_id") != plan.get("project_id")
            or request.get("revision_id") != plan.get("revision_id")):
        raise ValueError("completed_matching_request_required")
    segments = [s for s in plan["segments"] if s["id"] == sid]
    if len(segments) != 1:
        raise ValueError("ambiguous_segment")
    seg = segments[0]
    clip = bindings.bound_file(root, {"file": f"candidates/{sid}/{request_id}_{digest[:12]}.mp4",
                                      "sha256": digest})
    refs = sleeve_bridge.review_refs(seg)
    bridge = sleeve_bridge.bridge(seg) or {}
    if middle and bridge:
        raise ValueError("cannot_override_reviewed_bridge")
    # 商品细节、人物图不会自动变成中间状态。只有绑定的过程图或明确指定的本镜参考才可使用。
    matches = [[r for r in refs if r["role"] == "start_state"],
               [r for r in refs if (r["file"] == middle if middle else r["sha256"] == bridge.get("sha256"))],
               [r for r in refs if r["role"] == "end_state"]]
    if any(len(group) != 1 for group in matches):
        raise ValueError("three_bound_states_required")
    selected = [group[0] for group in matches]
    if len({r["sha256"] for r in selected}) != 3:
        raise ValueError("distinct_states_required")
    screenshots = [bindings.bound_file(root, ref) for ref in selected]
    area = seg.get("wear_guard", {}).get("contact_xywh", [0, 0, 100, 100])
    return clip, screenshots, area, sid, digest, [r["sha256"] for r in selected]


def still(path):
    data = subprocess.check_output(["ffmpeg", "-nostdin", "-v", "error", "-i", str(path),
                                   "-frames:v", "1", "-vf", f"scale={W}:{H}",
                                   "-pix_fmt", "gray", "-f", "rawvideo", "-"])
    if len(data) != W*H:
        raise ValueError("undecodable_anchor")
    return data


def inspect(project, request_id, out, *, middle=None, area=None):
    from director_pass import MAX_FRAMES, thumbnails, timeline, motion, steps, write_review
    root, dest = rec.safe_absolute_path(project), rec.safe_absolute_path(out)
    if dest.exists() or dest.is_relative_to(root):
        raise ValueError("use_new_output_outside_project")
    bound = project_inputs(root, request_id, middle)
    clip, images, region, sid, digest, hashes = bound
    if area is not None:
        region = area
    shots, boundaries, _, frames = cuts.scan_video(clip, frame_limit=MAX_FRAMES)
    pts = timeline(shots)
    labels, nearest, count = score_frames(frames, [still(p) for p in images], region)
    check = assess(labels, pts)
    changes = steps(frames)
    rhythm = continuity(changes)
    check["continuity"] = rhythm
    if rhythm["issue"]:
        check["issues"].append(rhythm["issue"])
    if boundaries:
        check["issues"].append("possible_internal_cut")
    if check["issues"]:
        check["route"] = "inspect_mismatch"
    check["next_check"] = next_check(check["issues"])
    check.update({"nearest": nearest, "area": region, "active_pixels": count,
                  "anchor_hashes": hashes, "middle_source": "specified" if middle else "bound"})
    # 保留镜内跳变。独立重切会把失败动作伪装成多个成功镜头。
    row = {"shot_id": sid, "start_frame": 0, "end_frame": len(frames),
           "mid_frame": len(frames)//2, "route": "motion", "watch": [],
           "recommended_short_shot_mode": "review", "action_evidence": check}
    row["reference"] = motion(row, changes)
    row["watch"] = sorted({span["first"] for span in check["spans"] if span["first"]}
                          | set(rhythm["events"]) | set(boundaries))
    report = {"schema": "lampstage-action-evidence@1", "source_hashes": {"source": digest},
              "network": False, "paid_service": False, "acceptance": "unverified",
              "times": pts, "shots": [row], "pilot": None, "cuts": []}
    dest.parent.mkdir(parents=True, exist_ok=True)
    with tempfile.TemporaryDirectory(dir=dest.parent, prefix=".evidence-") as tmp:
        folder = Path(tmp)/"review"
        folder.mkdir()
        pictures = {"source": thumbnails(clip, len(frames), folder)}
        anchors = [thumbnails(i, 1, folder)[0] for i in images]
        if project_inputs(root, request_id, middle) != bound:
            raise ValueError("inputs_changed")
        write_review(folder, report, pictures, anchors)
        if dest.exists():
            raise FileExistsError("output_exists")
        folder.rename(dest)
    return check


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--project", type=Path, required=True)
    parser.add_argument("--request-id", required=True)
    parser.add_argument("--out", type=Path, required=True)
    parser.add_argument("--middle", help="本镜计划中已核实的过程图相对路径")
    parser.add_argument("--area", type=int, nargs=4, help="动作区 x y 宽 高，百分比")
    try:
        result = inspect(**vars(parser.parse_args()))
    except (OSError, ValueError, KeyError, TypeError, subprocess.CalledProcessError) as error:
        parser.exit(1, f"{error}\n")
    print(json.dumps({k: result[k] for k in ("route", "issues", "nearest", "acceptance",
                                             "generation_authorized")}))


if __name__ == "__main__":
    main()
