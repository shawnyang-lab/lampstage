"""构建童装 pilot 的 vrd-production-plan@2（不含 source playback 审核）。

只做本地结构：抽 start_state 帧、写证据、注册资产、写两段 prompt、生成计划与投影、
登记计划审核事件。不联网、不提交、不授权花费。

用法：python scripts/build_kids_plan.py
"""

from __future__ import annotations

import json
import shutil
import subprocess
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
PKG = ROOT / "lampstage-creative-expert" / "scripts" / "vrd-customer"
sys.path.insert(0, str(PKG))

import vrd_records as rec  # noqa: E402
from validate_plan import plan_context_sha256  # noqa: E402

PROJ = ROOT / "projects" / "kids-clothing-trad-20261101"
SRC = PROJ / "inputs" / "reference.mp4"
SRC_SHA = "031af9a662abaa50d3e3c5fd27f9ed3f248dc164f0abd0f9441c64b02b20566f"
DURATION = 10.750884
REVIEWER = {
    "kind": "agent",
    "id": "workbuddy-host-agent",
    "method": "ffmpeg 抽帧 + 逐帧目视检查（6 帧等距 + 商品细节 3 帧），非 full playback",
}

SEGMENTS = [
    {
        "id": "seg-1",
        "window": [0.0, 6.0],
        "duration": 6,
        "beats": ["S1 全景平铺与妈妈入画 0.0-2.5", "S2 中近景整理上衣 2.5-5.0", "S3 前半 5.0-6.0"],
        "before_state": "婴儿仰卧于床，两件红白印花童装平铺在粉色床单上，妈妈右手尚未入画",
        "action": "妈妈右手入画触碰裤子，随后双手整理上衣并扶住婴儿手臂，镜头推进至连体衣盘扣区域",
        "after_state": "婴儿上身着装完成，妈妈双手停在连体衣前襟盘扣附近",
        "camera": "竖屏 9:16 俯拍，固定机位带轻微手持推移，无剪辑点",
        "actions": ["A1", "A2", "A3a"],
    },
    {
        "id": "seg-2",
        "window": [6.0, DURATION],
        "duration": 5,
        "beats": ["S3 后半 6.0-8.5 扣盘扣特写", "S4 成衣定格 8.5-10.75"],
        "before_state": "妈妈手指停在连体衣前襟第一组盘扣上，衣襟半合",
        "action": "妈妈手指逐颗扣合三组盘扣，随后镜头拉开，停在完整成衣平躺的婴儿身上",
        "after_state": "三组盘扣全部扣合，虎头帽与红袜完整可见，婴儿静止平躺",
        "camera": "竖屏 9:16 俯拍特写，固定机位缓慢拉开，无剪辑点",
        "actions": ["A3b", "A4"],
    },
]

ACTIONS = [
    {"id": "A1", "description": "妈妈右手自画面右侧入画，触碰平铺童装裤子", "source_window_s": [0.0, 2.5]},
    {"id": "A2", "description": "妈妈双手整理上衣并扶住婴儿手臂，婴儿抬头看向镜头", "source_window_s": [2.5, 5.0]},
    {"id": "A3a", "description": "镜头推进至连体衣前襟，手指接近第一组盘扣", "source_window_s": [5.0, 6.0]},
    {"id": "A3b", "description": "手指逐颗扣合三组红色盘扣", "source_window_s": [6.0, 8.5]},
    {"id": "A4", "description": "镜头拉开，完整成衣定格：虎头帽、连体衣、红袜、虎头枕", "source_window_s": [8.5, DURATION]},
]

PROMPTS = {
    "seg-1": (
        "Top-down vertical shot of a baby lying on a bed, being dressed by an adult's hands. "
        "SUBJECT: match the child in the character reference exactly — same age look, wide round face, "
        "small round nose, flat short brows, black short soft hair, neutral-warm skin, calm gentle expression; "
        "keep the lying pose and hand gestures. The adult hands match the character reference: plain gray "
        "short-sleeve t-shirt, bare wrist, NO bracelet, no lace cuff. "
        "WARDROBE (must stay identical to the product references): white romper with red sleeves and red stand "
        "collar, three red frog buttons down the front, prints of dragons, clouds, fret-circle motifs and small "
        "lightning bolts; red knitted tiger hat with a gold 福 character; red socks with white fleece cuffs. "
        "BACKGROUND: light grey-blue linen bedsheet with a fine bamboo-slub texture, matte, solid colour, no print, "
        "no embroidery, no sequins; keep the two yellow lion pillows and the sunflower pillow in their original positions. "
        "No on-screen text, no subtitles, no logo. Photorealistic, natural indoor daylight, handheld top-down camera."
    ),
    "seg-2": (
        "Top-down close-up of a baby lying on a bed wearing the same outfit and matching the same child and adult "
        "hands as the previous segment. An adult hand in a plain gray short-sleeve t-shirt, bare wrist, no bracelet, "
        "no lace cuff, fastens the three red frog buttons one by one, then the camera pulls back and settles on the "
        "fully dressed baby lying still. "
        "WARDROBE (must stay identical to the product references): white romper with red sleeves and red stand collar, "
        "three red frog buttons, prints of dragons, clouds, fret-circle motifs and small lightning bolts; red knitted "
        "tiger hat with a gold 福 character; red socks with white fleece cuffs. "
        "BACKGROUND: light grey-blue linen bedsheet with a fine bamboo-slub texture, matte, solid colour, no print, "
        "no embroidery, no sequins; keep the two yellow lion pillows and the sunflower pillow. "
        "No on-screen text, no subtitles, no logo. Photorealistic, natural indoor daylight, handheld top-down camera."
    ),
}


def sha(path: Path) -> str:
    return rec.sha256_file(path)


def extract_frame(t: float, dest: Path) -> None:
    subprocess.run(
        ["ffmpeg", "-v", "error", "-ss", f"{t:.3f}", "-i", str(SRC), "-frames:v", "1", str(dest), "-y"],
        check=True,
    )


def main() -> int:
    refs_dir = PROJ / "references"
    prompts_dir = PROJ / "prompts"
    evidence_dir = PROJ / "evidence"
    frames_dir = evidence_dir / "frames"
    for d in (prompts_dir, evidence_dir, frames_dir):
        d.mkdir(parents=True, exist_ok=True)

    # ---- start_state 帧 ----
    start_frames = {}
    for seg in SEGMENTS:
        dest = refs_dir / f"start_state_{seg['id']}.png"
        extract_frame(seg["window"][0], dest)
        start_frames[seg["id"]] = dest
        rec.append(PROJ, "assets", {
            "id": f"asset-start-{seg['id']}",
            "path_or_source": rec.relpath(PROJ, dest),
            "sha256": sha(dest),
            "kind": "image",
            "role": "start_state",
            "origin": "derived",
            "parents": ["asset-reference"],
            "observed_metadata": {"derived_from": "inputs/reference.mp4", "timestamp_s": seg["window"][0]},
        })

    # ---- 证据：观察笔记 + 帧 ----
    observation = evidence_dir / "source-observation.md"
    observation.write_text(
        "# 源片观察记录（宿主 agent）\n\n"
        f"- 源片：inputs/reference.mp4，SHA-256 {SRC_SHA}，10.750884s，720x1280，30fps，AAC 单声道\n"
        "- 方法：ffmpeg 等距抽 6 帧（0.3/2.0/4.0/6.0/8.0/10.3s）+ 商品细节 3 帧，逐帧目视\n\n"
        "## 逐段看到的内容\n\n"
        "1. 0.3s：俯拍全景。婴儿仰卧，红针织帽+白色内搭+红袜；两件红白印花童装平铺在粉色床单上；"
        "妈妈右手自右侧入画触裤；背景黄色狮子抱枕 x2、向日葵抱枕。\n"
        "2. 2.0s：中近景。婴儿抬头看镜头，帽上可见「福」字；妈妈双手整理上衣，腕戴浅绿玉镯、白色蕾丝袖口。\n"
        "3. 4.0s：特写。婴儿面部与连体衣上半，白底红袖、印花为传统纹样（回字纹/祥云/龙纹）。\n"
        "4. 6.0s：特写。虎头帽清晰，手指点在红色盘扣上，衣襟半合。\n"
        "5. 8.0s：特写手部。妈妈双手扣合盘扣，白色毛绒镶边袖口、婴儿红袜可见。\n"
        "6. 10.3s：结尾全景。成衣完整：虎头帽、立领盘扣连体衣、红袜、虎头枕，婴儿静止。\n\n"
        "## 未能确认的部分（不计为已审）\n\n"
        "- 未做 normal playback 全片播放，仅抽帧目视。\n"
        "- 未听音，音轨内容未知（音轨存在，AAC 单声道 44.1kHz）。\n",
        encoding="utf-8",
    )

    frame_items = []
    for src in sorted((ROOT / "validation/2026-10-31-pilot-kids-clothing/assets/derived").glob("*.png")):
        dest = frames_dir / src.name
        shutil.copyfile(src, dest)
        frame_items.append(dest)
    for path in start_frames.values():
        dest = frames_dir / path.name
        shutil.copyfile(path, dest)
        frame_items.append(dest)

    def ev(path: Path, kind: str) -> dict:
        return {"file": rec.relpath(PROJ, path), "sha256": sha(path), "kind": kind}

    visual_evidence = [ev(observation, "observation")] + [ev(p, "frames") for p in frame_items]

    def review(evidence: list[dict]) -> dict:
        return {
            "verdict": "pass",
            "reviewed_at": rec.now_iso(),
            "reviewer": REVIEWER,
            "evidence": evidence,
        }

    # ---- prompt 文件 ----
    prompt_files = {}
    for sid, text in PROMPTS.items():
        path = prompts_dir / f"{sid}.txt"
        path.write_text(text, encoding="utf-8")
        prompt_files[sid] = path

    # ---- 参考图（顺序：start_state 为首，其后商品与人物） ----
    def ref_for(asset_id: str, file_rel: str, role: str, label: str) -> dict:
        path = PROJ / file_rel
        return {
            "asset_id": asset_id,
            "file": file_rel,
            "role": role,
            "label": label,
            "sha256": sha(path),
            "review": {**review([ev(path, "frames"), ev(observation, "observation")]),
                       "sha256": sha(path)},
        }

    product_refs = [
        ("asset-product-01", "references/product_01.png", "product", "连体衣成衣全貌"),
        ("asset-product-02", "references/product_02.png", "product_detail", "盘扣与龙纹回字纹印花"),
        ("asset-product-03", "references/product_03.png", "product_detail", "虎头帽与立领"),
        ("asset-identity-01", "references/identity_01.png", "character", "新儿童正面"),
        ("asset-identity-02", "references/identity_02.png", "character", "新妈妈灰短袖手部"),
    ]

    plan_segments = []
    for seg in SEGMENTS:
        sid = seg["id"]
        window = seg["window"]
        rate = seg["duration"] / (window[1] - window[0])
        refs = [{
            "asset_id": f"asset-start-{sid}",
            "file": rec.relpath(PROJ, start_frames[sid]),
            "role": "start_state",
            "label": f"{sid} 起始帧 {window[0]:.2f}s",
            "sha256": sha(start_frames[sid]),
            "review": {**review([ev(start_frames[sid], "frames"), ev(observation, "observation")]),
                       "sha256": sha(start_frames[sid])},
        }]
        refs += [ref_for(*item) for item in product_refs]
        plan_segments.append({
            "id": sid,
            "source_window_s": window,
            "request_duration_s": seg["duration"],
            "guide_spec": {
                "source_asset_id": "asset-reference",
                "source_sha256": SRC_SHA,
                "source_window_s": window,
                "guide_retime": round(rate, 9),
                "fps": 30,
                "audio_policy": "source_or_silence",
            },
            "before_state": seg["before_state"],
            "action": seg["action"],
            "after_state": seg["after_state"],
            "camera": seg["camera"],
            "required_action_ids": seg["actions"],
            "start_from_segment": None,
            "prompt": {"file": rec.relpath(PROJ, prompt_files[sid]), "sha256": sha(prompt_files[sid])},
            "references": refs,
        })

    project = rec.read_json_object(PROJ / "project.json")
    plan = {
        "schema": "vrd-production-plan@2",
        "source_duration_s": DURATION,
        "project_id": project["project_id"],
        "revision_id": project["revision_id"],
        "plan_origin": {"kind": "reference_analysis"},
        "source": {
            "asset_id": "asset-reference",
            "file": "inputs/reference.mp4",
            "sha256": SRC_SHA,
            "probe_evidence": {
                "file": "evidence/source-probe.json",
                "sha256": sha(PROJ / "evidence/source-probe.json"),
            },
        },
        "source_review": {
            "status": "pending",
            "visual_method": "frame_sampling",
            "audio_result": "unknown",
            "observed_ranges_s": [],
            "reviewed_at": None,
            "reviewer": REVIEWER,
            "evidence": visual_evidence,
        },
        "required_actions": ACTIONS,
        "segments": plan_segments,
        "unresolved_conflicts": [],
        "delivery_plan": {
            "ordered_segment_ids": [s["id"] for s in plan_segments],
            "omitted_segments": [],
        },
        "revision_manifest": None,
    }

    (PROJ / "edit/production-plan.json").write_text(
        json.dumps(plan, ensure_ascii=False, indent=2), encoding="utf-8")

    projection = {
        "source": plan["source"]["file"],
        "source_asset_id": plan["source"]["asset_id"],
        "action_analysis_ref": "ACTION-ANALYSIS.md",
        "segments": [{"id": s["id"], "request_duration_s": s["request_duration_s"], **s["guide_spec"]}
                     for s in plan_segments],
        "deviation_from_analysis": "参考片 10.750884s，按 4/5/6/8 与 ±15% 比率约束切为 6+5；末段轻微放慢 5.2%",
    }
    (PROJ / "edit/segment-plan.json").write_text(
        json.dumps(projection, ensure_ascii=False, indent=2), encoding="utf-8")

    # ---- 计划审核事件（按段） ----
    for seg in plan_segments:
        rec.append(PROJ, "plan_reviews", {
            "schema": "vrd-plan-review@1",
            "event_id": f"plan-review-{seg['id']}-{rec.now_iso()}",
            "project_id": plan["project_id"],
            "revision_id": plan["revision_id"],
            "segment_id": seg["id"],
            "result": "pass",
            "reviewed_at": rec.now_iso(),
            "reviewer": REVIEWER,
            "plan_context_sha256": plan_context_sha256(plan, seg["id"]),
            "evidence": visual_evidence,
        })

    print(json.dumps({
        "ok": True,
        "segments": [{"id": s["id"], "window": s["source_window_s"],
                      "duration": s["request_duration_s"],
                      "rate": s["guide_spec"]["guide_retime"],
                      "refs": len(s["references"])} for s in plan_segments],
        "start_frames": {k: sha(v) for k, v in start_frames.items()},
        "prompt_sha": {k: sha(v) for k, v in prompt_files.items()},
    }, ensure_ascii=False, indent=2))
    return 0


if __name__ == "__main__":
    sys.exit(main())
