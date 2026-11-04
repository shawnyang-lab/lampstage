"""门禁测试共用合成审阅记录；不对应真实媒体审阅。"""
from hashlib import sha256

NAMES = ("technical", "visual", "action", "audio", "playback", "userAcceptance")

def evidence_report(media, note, version="v1"):
    digest = sha256(media.read_bytes()).hexdigest()
    layers = {}
    for name in NAMES:
        layers[name] = {"status": "pass", "artifact": str(media), "sha256": digest,
                        "version": version, "reviewer": "synthetic-test-reviewer",
                        "reviewedAt": "2026-11-03T12:00:00+08:00", "evidenceRefs": [str(note)]}
    layers["action"]["events"] = [{"eventId": "A1", "start": 0, "end": 1}]
    layers["audio"]["checks"] = {"listened": "pass"}
    layers["playback"]["checks"] = {"normalSpeed": "pass", "completePlayback": "pass"}
    return {"artifact": str(media), "sha256": digest, "version": version, "layers": layers, "overall": "pass"}
