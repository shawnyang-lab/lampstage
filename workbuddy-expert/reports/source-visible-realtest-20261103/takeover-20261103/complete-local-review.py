"""本任务计划审核的可复核绑定；不上传、不报价、不提交。"""
from pathlib import Path
from datetime import datetime, timezone, timedelta
import hashlib
import json
import sys

ROOT = Path(__file__).resolve().parents[4]
SOURCE = ROOT / 'workbuddy-expert/lampstage-creative-expert/scripts/vrd-customer'
sys.path.insert(0, str(SOURCE))
import vrd_records as rec
import review_contract as rc
import source_bindings as sb
import validate_plan as vp

P = ROOT / 'workbuddy-expert/projects/kids-clothing-source-visible-test-20261103'
R = Path(__file__).resolve().parent
plan = rec.read_json_object(P / 'edit/production-plan.json')
before = rec.read_json_object(R / 'production-plan.before.json')
assert {k:v for k,v in before.items() if k != 'source_review'} == {
    k:v for k,v in plan.items() if k != 'source_review'}
assert hashlib.sha256((SOURCE / 'review_contract.py').read_bytes()).hexdigest()
human = rec.read_json_object(P / 'evidence/human-visual-audio-scope-20261103.json')
checks = []
for media in human['media']:
    sb.bound_file(P, media)
    checks.append({'check': 'human_media_binding', 'file': media['file'], 'sha256': media['sha256']})
segments = []
for index, s in enumerate(plan['segments'], 1):
    pending = rec.read_json_object(R.parent / ('seg-' + str(index) + '-prepare-arguments.pending.json'))
    a = pending['arguments']
    prompt = sb.prompt_text(P, s)
    assert a['prompt'] == prompt and a['segment_id'] == s['id']
    assert a['motion_file'] == s['guide_provenance']['file']
    assert a['max_platform_credits'] == 10 and a['motion_asset_id'] is None
    assert 'delivery_policy' not in a
    assert len(a['reference_assets']) == len(s['references']) == 6
    for supplied, ref in zip(a['reference_assets'], s['references']):
        assert supplied == {k:ref[k] for k in ('asset_id','file','role','label')}
        sb.bound_file(P, ref)
    segments.append({'segment_id':s['id'], 'request_duration_s':s['request_duration_s'],
        'plan_context_sha256': vp.plan_context_sha256(plan, s['id']),
        'prompt':s['prompt'], 'prompt_utf16_units':len(prompt.encode('utf-16-le'))//2,
        'guide':s['guide_provenance'], 'ordered_reference_assets':a['reference_assets'],
        'required_action_ids':s['required_action_ids'], 'max_platform_credits':10,
        'delivery_policy_present':False, 'motion_asset_id':None})
frozen = ROOT / 'workbuddy-expert/reports/source-visible-replica-20261103'
manifest = rec.read_json_object(frozen / 'manifest.json')
assert rec.sha256_file(frozen/'manifest.json') == '4c400563200a7365347884ab4bdda50b125f67a2cf8436df574f5dd1c41e3243'
for item in manifest['files']:
    path=frozen/item['path']
    assert path.stat().st_size == item['bytes'] and rec.sha256_file(path) == item['sha256']
assert rec.sha256_file(R.parent/'workbuddy-instruction.txt') == '92aa9c0377ef54358f79f4b4d9d5e0bb90c7a1e4eb7e92b184c8f06040eb9e43'
cut_map = rec.read_json_object(P/'edit/cut-map.json')
assert [c['cut_id'] for c in cut_map['cuts']] == ['C01','C02','C03','C04','C05','C06','C07']
now = datetime.now(timezone(timedelta(hours=8))).isoformat()
reviewer = {'kind':'agent','id':'codex:01a1a1c5-2de9-7df1-b98a-e522a262132c',
    'method':'本轮实际阅读最终计划、两prompt全文、E01–E10/7切镜/跨段表、有序参考用途和既有逐图证据；输入全长视觉来自已核真人回复，不冒称代理播放或听音'}
report = {'schema':'local-plan-content-review@1','project_id':plan['project_id'],
    'revision_id':plan['revision_id'],'reviewed_at':now,'reviewer':reviewer,
    'scope':'仅当前本地计划内容和精确字节绑定，非远端prepared、生成许可或输出接受',
    'human_visual_evidence':plan['source_review']['evidence'], 'checks':checks,'segments':segments,
    'content_review':[
        'seg-1覆盖E01/E02/E03/E04/E05/E06-S1；两组扶臂/袖口均在计划中且顺序不交换；胸前近景为末态，不提前全身收尾。',
        'seg-1 C01–C06分别为1.966667/2.733333/3.333333/4.1/4.733333/5.533333秒，prompt四舍五入到毫秒；约1.2秒仅快速构图转移，不硬造额外切镜。',
        'seg-2使用自己的guide局部时轴，E06-S2 0–0.533、E07 0.533–1.733、E08 1.733–3.467、E09 3.467–4.733、E10 4.733–5；C07=3.466667直接切全身，非连续拉远。',
        'E06跨段只续向下指示；不补造未展示穿袖/穿腿或三次扣合；下腹内襟展回在末次切镜之前。',
        '身份参考与动作guide用途分开；商品三条横条是外观，不倒推动作；灰蓝床单、纯红袜等为文本目标，不能声称图片已证明这些改动或未来结果。',
        '两段六参考严格原序，首项为对应起态，后接儿童近景、儿童正面、商品全貌、商品细节、成人手部；引用原静态审阅证据，不假称本轮重新逐图观看。',
        'start_from_segment=null，没有运行尾帧绑定，独立两段连续性不保证；前段技术/源可见动作/近景末态合格并实际对照guide2无实质冲突后才可继续。',
        '动作实测continue/stop独立记录真实artifact/version/SHA、动作/切镜/末态证据；audio未知本次非必需；六层QA和最终接受不改、不自动accepted。'
    ],
    'limitations':['motion_asset_id两项仍null，需正确客户工具核复用或按既有单次上传范围接线',
        '本宿主没有客户prepare工具，无quote/request_sha256；远端资产归属尚未通过本次prepare核验',
        '素材权利保持unknown；真实输出尚无，六层未知；计划review不是动作结果审核'],
    'result':'pass_local_plan_content_only'}
e=P/'evidence/plan-content-review-20261103.json'
if e.exists() or (P/'records/plan_reviews.jsonl').exists():
    raise SystemExit('停止：审核记录已存在，不重复追加')
e.write_text(json.dumps(report,ensure_ascii=False,indent=2)+'\n',encoding='utf-8')
binding=rc.evidence_item(P,e.relative_to(P).as_posix(),'observation')
events=[]
for s in plan['segments']:
    events.append({'schema':'vrd-plan-review@1','event_id':'plan-review-20261103-'+s['id']+'-audio-scope-v1',
        'project_id':plan['project_id'],'revision_id':plan['revision_id'],'segment_id':s['id'],
        'result':'pass','reviewed_at':now,'reviewer':reviewer,'evidence':[binding],
        'plan_context_sha256':vp.plan_context_sha256(plan,s['id'])})
(P/'records/plan_reviews.jsonl').write_text(''.join(json.dumps(x,ensure_ascii=False)+'\n' for x in events),encoding='utf-8')
for s in plan['segments']:
    sb.latest_plan_review(P,plan,s['id'])
result={'exit_code':0,'plan_only_source_review_changed':True,'frozen_payloads_verified':len(manifest['files']),
    'original_host_instruction_unchanged':True,'segments':segments,'plan_review_events':events,
    'plan_review_evidence':binding,'upload':0,'prepare':0,'quote':0,'submit':0,'generation':0,
    'blocking_codes':['customer_single_call_tool_missing','motion_asset_id_unresolved'],
    'supplier_actual_cost':None}
(R/'final-local-bindings.json').write_text(json.dumps(result,ensure_ascii=False,indent=2)+'\n',encoding='utf-8')
print(json.dumps({'ok':True,'frozen_payloads':len(manifest['files']),'current_plan_reviews':len(events),
    'source_audio_result':'unknown','blocking_codes':result['blocking_codes']},ensure_ascii=False))
