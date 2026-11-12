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

# 该项目的 seg-2 离线修订重新登记了同一组真人输入；它必须拥有自己的
# revision/evidence/path 绑定，不能靠把旧 revision 写回计划来通过校验。
SEG2_REVISION_ID = 'revision-f4390a5cc3be0233c1f00c2429ef3cc8'
SEG2_EVIDENCE_FILE = 'evidence/human-visual-audio-scope-20261109-seg2.json'
SEG2_EVIDENCE_SHA256 = '137e8bf6a9301bd1ff3163e30d15e6ed3df6d73f7d04b81ee367a1ff8eba82e4'
SEG2_MEDIA = (
    ('inputs/reference.mp4', '031af9a662abaa50d3e3c5fd27f9ed3f248dc164f0abd0f9441c64b02b20566f', 10.750884),
    ('inputs/guides/' + SEG2_REVISION_ID + '/guide_seg-1.mp4', '5f79563a4761bcd7b20e5a53a3c5eac826f563ae120ea6e1347dc51efcf3200c', 6),
    ('inputs/guides/' + SEG2_REVISION_ID + '/guide_seg-2.mp4', 'e13c33d1e56763015c2029a5f4e9f8e3bf47ce173b7804dbcc6755e23d21aea4', 5),
)


def _scope_for(plan):
    """返回该计划修订对应的精确白名单输入绑定。"""
    key = (plan.get('project_id'), plan.get('revision_id'))
    # 保留旧常量可被独立测试替换，同时维持原项目/修订行为。
    if key == (PROJECT_ID, REVISION_ID):
        return EVIDENCE_FILE, EVIDENCE_SHA256, MEDIA
    if key == (PROJECT_ID, SEG2_REVISION_ID):
        return SEG2_EVIDENCE_FILE, SEG2_EVIDENCE_SHA256, SEG2_MEDIA
    return None


def valid(project, plan):
    """仅接受本次身份、原媒体、完整视觉及不可改写的真人来源。"""
    import source_bindings as sb
    try:
        scope = _scope_for(plan)
        if scope is None:
            return False
        evidence_file, evidence_sha256, media = scope
        project_id, revision_id = plan.get('project_id'), plan.get('revision_id')
        config = rec.read_json_object(sb.local(project, 'project.json'))
        if any(plan.get(k) != v or config.get(k) != v for k, v in (
                ('project_id', project_id), ('revision_id', revision_id))):
            return False
        if config.get('execution_profile') != 'lampstage_expert':
            return False
        review = plan['source_review']
        binding = {'file': evidence_file, 'sha256': evidence_sha256, 'kind': 'observation'}
        if (review.get('audio_requirement') != 'audio_not_required'
                or review.get('audio_result') != 'unknown'
                or review.get('audio_scope') != binding or binding not in review.get('evidence', [])):
            return False
        report = rec.strict_json_loads(sb.bound_bytes(project, binding))
        if (report.get('schema') != 'vrd-pilot-human-input@1'
                or report.get('project_id') != project_id or report.get('revision_id') != revision_id
                or review.get('reviewer') != report.get('reviewer')
                or review['reviewer'].get('kind') != 'human'
                or review.get('reviewed_at') != report.get('recorded_at')
                or review.get('observed_ranges_s') != [[0, media[0][2]]]):
            return False
        source = plan['source']
        if (source.get('file'), source.get('sha256'), plan.get('source_duration_s')) != media[0]:
            return False
        segments = plan['segments']
        if [s.get('id') for s in segments] != ['seg-1', 'seg-2']:
            return False
        for segment, (file, sha, _) in zip(segments, media[1:]):
            guide = segment['guide_provenance']
            if (guide.get('file'), guide.get('sha256')) != (file, sha):
                return False
        if len(report.get('media', [])) != len(media):
            return False
        for item, (file, sha, duration) in zip(report['media'], media):
            if (item.get('file') != file or item.get('sha256') != sha
                    or item.get('visual_method') != 'normal_playback'
                    or item.get('observed_ranges_s') != [[0, duration]]
                    or item.get('audio_result') != 'unknown'):
                return False
            sb.bound_file(project, item)
        return True
    except (OSError, ValueError, KeyError, TypeError, AttributeError):
        return False
