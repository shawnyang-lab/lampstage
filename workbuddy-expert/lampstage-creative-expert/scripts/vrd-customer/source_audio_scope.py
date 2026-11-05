"""本次动作实测的固定输入例外；不参与输出QA或交付晋升。"""
from __future__ import annotations

import review_contract as rc
import vrd_records as rec

PROJECT_ID = 'project-6e5ad373465f46a9bd987c71d8f9d060'
REVISION_ID = 'revision-02b33c16f36e47b8923f04b41d465315'
EVIDENCE_FILE = 'evidence/human-visual-audio-scope-20261103.json'
# 固定真实反馈字节，不能通过重算计划内SHA来改变授权对象或人类原话。
EVIDENCE_SHA256 = '9c02d1d0fc1195f5f95d2bfb5a226dece9b7b671da6191e64644809206f6fdf8'
MEDIA = (
    ('inputs/reference.mp4', '031af9a662abaa50d3e3c5fd27f9ed3f248dc164f0abd0f9441c64b02b20566f', 10.750884),
    ('inputs/guides/' + REVISION_ID + '/guide_seg-1.mp4', '5f79563a4761bcd7b20e5a53a3c5eac826f563ae120ea6e1347dc51efcf3200c', 6),
    ('inputs/guides/' + REVISION_ID + '/guide_seg-2.mp4', 'e13c33d1e56763015c2029a5f4e9f8e3bf47ce173b7804dbcc6755e23d21aea4', 5),
)


def valid(project, plan):
    """仅接受本次身份、原媒体、完整视觉及不可改写的真人来源。"""
    import source_bindings as sb
    try:
        config = rec.read_json_object(sb.local(project, 'project.json'))
        if any(plan.get(k) != v or config.get(k) != v for k, v in (
                ('project_id', PROJECT_ID), ('revision_id', REVISION_ID))):
            return False
        if config.get('execution_profile') != 'lampstage_expert':
            return False
        review = plan['source_review']
        binding = {'file': EVIDENCE_FILE, 'sha256': EVIDENCE_SHA256, 'kind': 'observation'}
        if (review.get('audio_requirement') != 'audio_not_required'
                or review.get('audio_result') != 'unknown'
                or review.get('audio_scope') != binding or binding not in review.get('evidence', [])):
            return False
        report = rec.strict_json_loads(sb.bound_bytes(project, binding))
        if (report.get('schema') != 'vrd-pilot-human-input@1'
                or report.get('project_id') != PROJECT_ID or report.get('revision_id') != REVISION_ID
                or review.get('reviewer') != report.get('reviewer')
                or review['reviewer'].get('kind') != 'human'
                or review.get('reviewed_at') != report.get('recorded_at')
                or review.get('observed_ranges_s') != [[0, MEDIA[0][2]]]):
            return False
        source = plan['source']
        if (source.get('file'), source.get('sha256'), plan.get('source_duration_s')) != MEDIA[0]:
            return False
        segments = plan['segments']
        if [s.get('id') for s in segments] != ['seg-1', 'seg-2']:
            return False
        for segment, (file, sha, _) in zip(segments, MEDIA[1:]):
            guide = segment['guide_provenance']
            if (guide.get('file'), guide.get('sha256')) != (file, sha):
                return False
        if len(report.get('media', [])) != len(MEDIA):
            return False
        for item, (file, sha, duration) in zip(report['media'], MEDIA):
            if (item.get('file') != file or item.get('sha256') != sha
                    or item.get('visual_method') != 'normal_playback'
                    or item.get('observed_ranges_s') != [[0, duration]]
                    or item.get('audio_result') != 'unknown'):
                return False
            sb.bound_file(project, item)
        return True
    except (OSError, ValueError, KeyError, TypeError, AttributeError):
        return False
