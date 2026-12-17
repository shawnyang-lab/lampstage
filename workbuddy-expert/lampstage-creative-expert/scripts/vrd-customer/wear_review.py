"""穿脱镜头的局部接触和全画幅连续性。检测只标出可疑区间，不替代独立视觉观察。"""
from __future__ import annotations

import re
import subprocess

import vrd_records as rec
import sleeve_motion
import sleeve_bridge

GARMENT = re.compile(r'袖|裤腿|裤管|裤脚|衣身|衣襟|连体衣|衣服|棉服|手套|袜子|靴子|'
                     r'\b(?:sleeves?|cuffs?|trouser legs?|pants?|onesie|jacket|gloves?|socks?|boots?)\b', re.I)
MOTION = re.compile(r'穿入|穿上|穿出|穿过|套上|套进|套入|穿进|脱下|脱掉|脱出|褪下|塞进|伸入|送入|引出|伸出|滑退|袖口.{0,8}后退|'
                    r'拉出|牵出|退向|往.{0,8}套|提袖|套袖|穿袖|袖.{0,8}提起|套住|穿衣|'
                    r'\b(?:putting on|put on|taking off|pull\w*|slid\w*|slip\w*|insert\w*|through|dress\w*)\b', re.I)


def required(seg, prompt=''):
    if 'wear_guard' in seg or sleeve_motion.infer(seg,prompt):
        return True
    text = ' '.join(str(seg.get(k, '')) for k in ('action', 'before_state', 'after_state', 'source_fact'))
    text += ' ' + (prompt or '')
    return bool(GARMENT.search(text) and MOTION.search(text))


def plan_error(seg, prompt):
    if not required(seg, prompt):
        return None
    import review_contract as rc
    guard = seg.get('wear_guard')
    if not isinstance(guard, dict):
        return 'wear_guard_required'
    if (guard.get('framing') not in ('close', 'wide')
            or not rc.valid_structure_regions({'contact': guard.get('contact_xywh')})):
        return 'wear_framing_required'
    if guard['contact_xywh'][2] < 10 or guard['contact_xywh'][3] < 10:
        return 'wear_contact_too_small'
    rules = [guard.get(k) for k in ('contact_rule', 'periphery_rule')]
    if (not all(isinstance(r, str) and len(r.strip()) >= 8 and r.strip() in (prompt or '') for r in rules)
            or rules[0].strip() == rules[1].strip()):
        return 'wear_prompt_rules_required'
    return sleeve_motion.plan_error(seg,prompt)


def review_specs(plan, project, mapping):
    """从当前计划重建风险镜头及其实际输出区间，不能自行挑选更短的审核区间。"""
    import source_bindings as sb
    if plan.get('plan_origin') != {'kind': 'reference_analysis'}:
        return []
    segments = {s['id']: s for s in plan['segments']}
    specs = []
    for item in mapping:
        seg = segments[item['segment']]
        prompt = sb.prompt_text(project, seg)
        if required(seg, prompt):
            if plan_error(seg, prompt):
                raise ValueError('invalid_wear_plan')
            specs.append((seg['id'], item['output_frames'], seg['wear_guard']['contact_xywh']))
    return specs


def route(finding):
    """仅建议下一步，任何路径都不创建订单。"""
    return {'edge': 'test_reframe_then_review', 'contact': 'select_clean_take_or_replan_contact',
            'uncertain': 'inspect_contact_and_full_frame', 'clear': 'independent_review'}[finding]


# 在小尺寸逐帧解码上筛查下四分之一画面。浅色新区域需要有两侧较深的边界，并相对镜头起点新增。
# 用于提示暗色服装之间突现浅色物体，无法识别手脚，也不对姿势作结论。
W, H = 96, 144


def _bright_runs(frame):
    rows = {}
    for y in range(3 * H // 4, H):
        base = y * W * 3
        row = frame[base:base + W * 3]
        light = [min(r, g, b) >= 157 and max(r, g, b) - min(r, g, b) <= 38
                 for r, g, b in zip(row[::3], row[1::3], row[2::3])]
        start = None
        for x, yes in enumerate(light + [False]):
            if yes and start is None:
                start = x
            if yes or start is None:
                continue
            if 3 <= x - start <= W // 5 and 2 <= start and x <= W-2:
                # 保留边缘与绗缝垫的明暗差，淡色背景上的纹理不单独算新前景。
                center = sum(row[((start+x)//2)*3:((start+x)//2)*3+3])
                if all(center - sum(row[t*3:t*3+3]) >= 85 for t in (start-2, x+1)):
                    rows.setdefault(y, []).append((start,x))
            start = None
    return rows


def _changed(rows, baseline):
    # 横向交叠且上下相邻的像素才计成一块，抑制压缩噪声和孤立反光。
    previous = []
    peak = 0
    for y in range(3 * H // 4, H):
        current = []
        for a,b in rows.get(y, ()):
            if any(l-2 <= a and b <= r+2 for l,r in baseline.get(y, ())):
                continue
            length = b-a + max((n for l,r,n in previous if l < b and a < r), default=0)
            peak = max(peak, length)
            current.append((a,b,length))
        previous = current
    return peak


def scan(video, window):
    start, end = window
    if not (type(start) is int and type(end) is int and 0 <= start < end and end-start <= 3600):
        raise ValueError('invalid_wear_window')
    cmd = ['ffmpeg','-v','error','-nostdin','-xerror','-noautorotate','-i',str(video),'-map','0:v:0',
           '-an','-vf',f'trim=start_frame={start}:end_frame={end},scale={W}:{H}:flags=area',
           '-vsync','0','-pix_fmt','rgb24','-f','rawvideo','-']
    stride = W*H*3
    with subprocess.Popen(cmd, stdout=subprocess.PIPE, stderr=subprocess.DEVNULL) as proc:
        alerts = []
        try:
            baseline = {}
            for i in range(start,end):
                frame = proc.stdout.read(stride)
                if len(frame) != stride:
                    raise ValueError('wear_decode_short')
                rows = _bright_runs(frame)
                if i == start:
                    baseline = rows
                score = _changed(rows,baseline)
                if score >= 36:
                    if alerts and alerts[-1][1] == i:
                        alerts[-1][1] += 1
                    else:
                        alerts.append([i,i+1])
            if proc.stdout.read(1) or proc.wait(timeout=45):
                raise ValueError('wear_decode_mismatch')
        finally:
            if proc.poll() is None:
                proc.kill()
    return [a for a in alerts if a[1]-a[0] >= 2]


def boxes(focus, width, height):
    import review_contract as rc
    return [[0,0,width,height], rc.structure_pixel_region(focus, width, height),
            rc.structure_pixel_region([0,70,100,30], width, height)]


def inspect(project, video, out, report, specs, page_writer, plan=None):
    """每个风险镜头都取全幅、接触区和下缘，含未触发算法提示的帧。"""
    stream = next(s for s in report['media']['streams'] if s['codec_type']=='video')
    summary = []
    planned = {s["id"]:s for s in (plan or {}).get("segments",[])}
    for index,(sid,window,focus) in enumerate(specs):
        areas = boxes(focus, stream['width'],stream['height'])
        alerts = scan(video,window)
        pages = page_writer(project,video,out,[[*area,*window] for area in areas],
                            report['media'],report['frames_decoded'],prefix=f'wear{index}')
        summary.append({'segment':sid,'frames':window,'alert_windows':alerts,'pages':pages,
                        'status':'review_required','next':route('edge' if alerts else 'uncertain')})
        if sid in planned and sleeve_bridge.bridge(planned[sid]) is not None:
            camera=sleeve_bridge.audit(project,planned[sid],video,window)
            summary[-1]['camera']=camera
            if camera['breaks']:
                summary[-1].update(status='camera_break',next='reject_discontinuous_shot')
            elif camera['status']=='review_required':
                summary[-1].update(status='review_required',next='review_camera_and_contact')
    return summary


def _text(value):
    return isinstance(value,str) and len(value.strip()) >= 6


def _valid_pages(project, pages, areas, window, evidence):
    import review_contract as rc
    pos = [window[0]] * len(areas)
    seen = set()
    for page in pages:
        num = page['region']
        if type(num) is not int or not 1 <= num <= len(areas):
            return False
        k = num-1
        grid = page['grid']
        span = page['frame_range']
        if (not rc.frame_window(span) or span[0]!=pos[k] or span[1]>window[1] or span[1]-span[0]>36
                or page['crop_xywh']!=areas[k] or grid.get('kind')!='frames' or grid not in evidence
                or grid['file'] in seen or rc.evidence_snapshot(project,grid) is None):
            return False
        seen.add(grid['file'])
        pos[k] = span[1]
    return all(v==window[1] for v in pos)


def reviewed(project, video, sha, specs, event, *, report_event=None, output_actions=None, plan=None):
    """独立审核逐项绑定实际片段、提示区间与各页字节。命中动作区或无法解释时保留待修。"""
    import review_contract as rc
    try:
        evidence = event['evidence']
        reports = [rc.snapshot_report(rc.evidence_snapshot(project,item))
                   for item in (report_event or event)['evidence'] if item.get('kind')=='technical_report']
        reports = [r for r in reports if r and r.get('sha256')==sha and 'wear_scan' in r]
        if len(reports)!=1 or reports[0].get('full_decode')!='pass' or rec.sha256_file(video)!=sha:
            return False
        report = reports[0]
        stream = next(s for s in report['media']['streams'] if s['codec_type']=='video')
        if (not specs or report.get('pts_irregular_deltas') != []
                or report['frames_decoded'] < max(w[1] for _,w,_ in specs)):
            return False
        obs = event['observation']
        if obs not in evidence or obs['kind']!='observation':
            return False
        observation = rec.strict_json_loads(rc.evidence_snapshot(project,obs).data)
        if (observation['candidate_sha256'] != sha
                or observation['observer'] != event['reviewer']['id'].strip()):
            return False
        notes = observation['wear_reviews']
        if (not isinstance(notes,list) or not isinstance(report['wear_scan'],list)
                or len(notes)!=len(specs) or len(specs)!=len(report['wear_scan'])):
            return False
        if plan is None:
            plan = rc.read_plan(project)
        planned = {s['id']:s for s in plan['segments']}
        for (sid,window,focus), entry,note in zip(specs,report['wear_scan'],notes):
            if any(row['segment']!=sid or row['frames']!=window for row in (entry,note)):
                return False
            if (note['result']!='pass' or not _text(note['contact']) or not _text(note['periphery'])
                    or note['periphery'].strip()==note['contact'].strip()):
                return False
            if output_actions is None:
                expected = [(c['id'],c['steps'][-1]) for c in event['action_checks']]
            else:
                expected = [(c['id'],c['output_steps'][-1]) for c in output_actions if c['segment_id']==sid]
            results = note['visible_results']
            if (not expected or not isinstance(results,list) or len(results)!=len(expected)
                    or any(r['action_id']!=aid or type(r['frame']) is not int or r['frame']!=frame
                           or not window[0]<=frame<window[1] or r['visible'] is not True
                           or not _text(r['what']) for r,(aid,frame) in zip(results,expected))):
                return False
            rule = sleeve_motion.path(planned[sid])
            if rule and 'bridge' in rule and not sleeve_bridge.verify_camera(project,planned[sid],video,window,entry,note):
                return False
            if rule:
                aid = rule['action_id']
                if output_actions is None:
                    steps, = [c['steps'] for c in event['action_checks'] if c['id']==aid]
                else:
                    steps, = [c['output_steps'] for c in output_actions if c['segment_id']==sid and c['id']==aid]
                if sleeve_motion.timeline_error(rule,note.get('sleeve_timeline'),window,steps):
                    return False
            areas = boxes(focus,stream['width'],stream['height'])
            if not _valid_pages(project,entry['pages'],areas,window,evidence):
                return False
            alerts = scan(video,window)
            replies = note['alerts']
            if (alerts!=entry['alert_windows'] or not isinstance(replies,list) or len(replies)!=len(alerts)
                    or any(r['frames']!=span or r['result']!='explained' or not _text(r['reason'])
                           for r,span in zip(replies,alerts))):
                return False
        return True
    except (KeyError, TypeError, IndexError, AttributeError, ValueError, OSError, StopIteration, subprocess.SubprocessError):
        return False


def candidate_errors(project, plan, seg, video, review, count):
    import review_contract as rc
    import source_bindings as sb
    try:
        prompt = sb.prompt_text(project,seg) if 'prompt' in seg else ''
        if not required(seg,prompt):
            return []
        error = plan_error(seg,prompt)
        if error:
            return [error]
        specs = [(seg['id'],[0,count],seg['wear_guard']['contact_xywh'])]
        rule = sleeve_motion.path(seg)
        if rule and count:
            if 'bridge' in rule and sleeve_bridge.audit(project,seg,video,[0,count])['breaks']:
                return ['bridge_camera_break']
            snapshot = rc.evidence_snapshot(project,review['observation'])
            notes = rec.strict_json_loads(snapshot.data)['wear_reviews']
            if not isinstance(notes,list) or len(notes)!=1:
                return ['sleeve_timeline_required']
            steps, = [c['steps'] for c in review['action_checks'] if c['id']==rule['action_id']]
            error = sleeve_motion.timeline_error(rule,notes[0].get('sleeve_timeline'),[0,count],steps)
            if error:
                return [error]
        if count and reviewed(project,video,review['sha256'],specs,review,plan=plan):
            return []
    except (KeyError, TypeError, IndexError, AttributeError, OSError, ValueError, subprocess.SubprocessError):
        pass
    return ['wear_review_required']
