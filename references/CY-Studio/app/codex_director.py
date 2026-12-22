"""Structured editing decisions; the renderer owns the timeline and media."""
import json

import deep_codex as cli
import planner
import playbook
import revision


INT = {'type':'integer'}
def array(item):
    return {'type':'array','items':item}


def nullable(item):
    return {'anyOf':[item,{'type':'null'}]}


def choice(*values):
    return {'type':'string','enum':list(values)}


def ask(provider, rules, facts, schema, images=()):
    prompt = ('你是朝阳剪辑 Hub 的剪辑导演。回复、理由用简体中文，不执行工具或编写程序。'+playbook.TRUST
              +'\n'+playbook.RULES+'\n本轮任务规则：'+rules+'\n输入资料：'+json.dumps(facts,ensure_ascii=False,allow_nan=False))
    return cli.invoke(provider,prompt,output_schema=schema,images=images)


def analyze(provider, cues, script, reference):
    row = lambda text: cli.obj(i=INT, **{text:cli.STR})
    schema = cli.obj(reply=cli.STR,corrections=array(row('text')),beats=array(row('title')))
    rows = [[i,round(c['start'],2),planner.clean(c['text'],120)] for i,c in enumerate(cues[:750])]
    result = ask(provider,'索引 i 使用 cues 原编号。最多 30 条纠错和 14 个镜头重点。只改明显同音错字和标点，'
                 '不新增未读内容。重点标题从对应台词逐字摘录，最多 12 字；避免把寒暄、动作指令或虚词当作重点。',
                 {'script':script[:16000],'cues':rows,'reference':reference.get('summary','')},schema)
    payload = {**result,'style':'route'}
    return planner.parse_api_plan(json.dumps(payload,ensure_ascii=False),len(rows))


def layouts(provider, timeline, bounds, reference, seen=(), manual=None, direction=''):
    lo, hi = bounds
    fps = timeline.get('fps',30)
    has_reference = bool(reference.get('summary'))
    last = timeline.get('frames',hi)
    cues = timeline.get('captions',[]) if has_reference else [c for c in timeline.get('captions',[]) if c['from'] < hi and c['to'] > lo]
    marks = []
    for c in cues:
        a,b = max(0 if has_reference else lo,c['from']),min(last if has_reference else hi,c['to'])
        if a >= b:
            continue
        # Show the landing after reveal, rather than the instant a new title enters.
        f = min(b-1,max(a+(b-a)//2,a+round(.35*fps)))
        if not marks or f > marks[-1]['frame']:
            marks.append({'frame':f,'seconds':round(f/fps,2),'text':planner.clean(c['text'],85)})
    if not marks:
        marks = [{'frame':(lo+hi-1)//2,'seconds':round((lo+hi-1)/(2*fps),2),'text':''}]
    marks = planner.spread(marks,32)
    available = planner.style_candidates(timeline,reference,seen,manual)
    options = {key:info for key,info in available}
    schema = cli.obj(reply=cli.STR,frame=INT,referenceFrames=array(INT),options=array(cli.obj(style=cli.STR,why=cli.STR)))
    result = ask(provider,'从 styles 挑恰好三款，选视觉构图、动效语法明显不同的方向，不要只换色。'
                 '对标存在时比较构图、色彩与运动，不声称复刻。why 分别说明此片哪句或哪种信息适合对应的画面，'
                 '不要套话。frame 从 marks 精确选一帧，供三款同句对比，优先选样片时间内（previewFrames）重点已落稳的画面。'
                 '有参考片时，referenceFrames 再从 marks 选最多 3 个不同源画面（含较早、人物讲述和重点），在第一推荐的风格中展示；没有参考片时填空数组。'
                 '用户锁定的风格不会被替换，seen 中的风格已经排除。direction 是用户明确输入的换风格意见。',
                 {'title':timeline.get('title',''),'size':[timeline.get('width'),timeline.get('height')],
                  'context':[[round(c['from']/fps,2),planner.clean(c['text'],75)] for c in planner.spread(timeline.get('captions',[]),80)],
                  'marks':marks,'previewFrames':[lo,hi],'reference':reference.get('summary',''),'manual':manual,'direction':direction,
                  'styles':[[key,v['name'],v['desc'],v['family'],v['motion']] for key,v in available]},schema,
                 images=tuple(p.read_bytes() for p in reference.get('frames',[])[:4]) if provider.get('vision') else ())
    rows = result.get('options')
    frame = result.get('frame')
    permitted_frames = {m['frame'] for m in marks}
    extra = result.get('referenceFrames',[])
    if (type(frame) is not int or frame not in permitted_frames or not isinstance(rows,list) or len(rows)!=3 or
            any(not isinstance(r,dict) or not isinstance(r.get('style'),str) or r['style'] not in options or
                not isinstance(r.get('why'),str) or not r['why'].strip() for r in rows) or
            len({r['style'] for r in rows}) != 3 or not isinstance(extra,list) or len(extra)>3 or
            any(type(f) is not int or f not in permitted_frames for f in extra) or (extra and not has_reference)):
        raise ValueError('Codex 没有返回三套有效的新风格和可用截图落点，请重试。')
    keys = [r['style'] for r in rows]
    families = {options[key]['family'] for key in keys}
    if len(families) < min(3,len({v['family'] for v in options.values()})):
        raise ValueError('这轮 Codex 给出了构图相同的方案，未替换现有排版。请调整方向再试。')
    return keys, frame, {r['style']:planner.clean(planner.simplified(r['why']),120) for r in rows}, sorted(set(extra))


def feedback(provider, text, at, duration, motion_available, *, final=False, images=(), frames=(), slots=(), camera_context=None, montage_context=None):
    def complete(config, messages):
        data = messages[1]['content']
        facts = json.loads(data[0]['text'] if isinstance(data,list) else data)
        schema = cli.obj(reply=cli.STR,status=choice('edit','unsupported','clarify','camera'),
                         tone=nullable(choice('warm','cool')), palette=nullable(choice(*revision.PALETTES)),
                         captions=nullable(choice(*revision.CAPTIONS)),
                         motion=nullable(cli.obj(speed=choice(*revision.MOTION),at=nullable(cli.NUM))),
                         hideIllustration=nullable(cli.obj(id=cli.STR,image=INT)),camera=nullable(cli.CAMERA))
        if montage_context:
            schema['properties']['status'] = choice('edit','unsupported','clarify','camera','montage')
            schema['properties']['segments'] = array(cli.obj(id=cli.STR,first=INT,last=INT,why=cli.STR))
            schema['required'].append('segments')
        rules = (messages[0]['content']+'\n使用结构化字段，不使用示例中的嵌套 changes。没用的字段填 null。'
                 'reply 写出将执行的具体改动，或一句明确的问题和可行替代办法，不能声称已处理。'
                 '仅样片、全局轻微偏暖或偏冷可用 tone=warm 或 cool；不要和其他修改合用。'
                 '仅当提供 cameraContext 且用户要求新增或修改连续大画布运镜才用 status=camera。'
                 '只做该项时才可返回 camera；start/end 相对样片，区间 4–30 秒，必须在 sampleSeconds 内；'
                 'returnSeconds .45–2 秒，2–5 节点，在起点、台词重点落点对齐，节点相隔至少 .55 秒，最后节点早于回镜起点。'
                 'x、y 为 -1 到 1，节点之间横向差至少 .72 或纵向差至少 .46，zoom .85–1.35。'
                 '标题用用户给的关键词；不擅自发明素材、字幕或配乐。')
        if camera_context:
            facts['cameraContext'] = camera_context
        if montage_context:
            facts['montageContext'] = montage_context
            rules += ('补充能力，以此为准：'+playbook.MONTAGE+
                      '分段方案用 status=montage、segments，其余修改字段填 null。其他修改 segments 填空数组。'
                      '不能执行的额外要求不要偷偷丢掉。')
        result = ask(config,rules,facts,schema,images=frames)
        status = result.get('status')
        values = {key:result[key] for key in ('palette','captions','motion','hideIllustration') if result.get(key) is not None}
        reply = planner.clean(planner.simplified(result['reply']),200)
        if status == 'montage' and montage_context and not values and result.get('tone') is None and result.get('camera') is None:
            return json.dumps({'status':'unsupported','_segments':result.get('segments'),'_reply':reply})
        if result.get('segments'):
            return json.dumps({'status':'clarify','_reply':'分段动效与其他改动未能明确区分，旧版未改动。'})
        if status == 'camera' and camera_context and not values and result.get('tone') is None:
            return json.dumps({'status':'unsupported','_camera':result.get('camera'),'_reply':reply})
        if status == 'edit' and result.get('tone') in ('warm','cool') and not final and at is None and not values and not result.get('camera'):
            return json.dumps({'status':'unsupported','_tone':result['tone'],'_reply':reply})
        if status == 'edit' and not result.get('tone') and result.get('camera') is None:
            return json.dumps({'status':'edit','changes':values})
        return json.dumps({'status':status if status in ('unsupported','clarify') else 'clarify','_reply':reply})

    # Reuse the existing feedback payload and whitelist while keeping Codex explanations.
    captured = {}
    def adapt(config, messages):
        raw = json.loads(complete(config,messages))
        captured.update({key:value for key,value in raw.items() if key.startswith('_')})
        return json.dumps({key:value for key,value in raw.items() if not key.startswith('_')})

    result = revision.interpret(provider,text,at,duration,motion_available,final=final,images=images,slots=slots,complete=adapt)
    if '_segments' in captured:
        return {'status':'montage','segments':captured['_segments'],'message':captured['_reply']}
    if '_camera' in captured:
        return {'status':'camera','camera':captured['_camera'],'message':captured['_reply']}
    if '_tone' in captured:
        return {'status':'tone','tone':captured['_tone']}
    if result['status'] != 'edit' and captured.get('_reply'):
        result['message'] = captured['_reply']
    return result
