"""Compile spoken segment choices into an edit track without changing the source timeline."""
from planner import SEGMENT_EFFECTS, STYLES, ADAPTED, DIRECTIONS, clean, simplified, spread


SPATIAL = {'cursor-flyover', 'spatial-steps', 'canvas-route'}
EFFECTS = {**SEGMENT_EFFECTS, 'canvas-route': {'name':'大画布连续跟讲', 'minSeconds':7, 'maxSeconds':19}}
DETAIL = {
    'canvas-route':'跨象限跟随 2–4 个台词节点，最后柔和回人物', 'cursor-flyover':'鼠标依次点击四处重点',
    'spatial-steps':'透视卡片横向推进，适合有先后的步骤', 'crash-zoom':'一处明确重点快速推近，再缓慢退回',
    'scan-brackets':'用取景框扫出证据或对照', 'line-carry':'用连续线条把两段讲解接起来',
    'marker-underline':'强调一句话里的短关键词', 'outline-fill':'落重音时让一个短词由空心变实心',
    'document-reveal':'按顺序揭示几行台词', 'svg-trace':'描线圈出要点',
    'hat-typewriter':'短标题逐字出现', 'hat-scanline':'逐行高亮已说到的内容',
}


def overlaps(a, b, x, y):
    return a < y and x < b


def available(data, state, look, slots):
    fps = data['fps']
    occupied = []
    for track in (look.get('replacements', []), [look.get('camera')], [state.get('segmentEffect')]):
        occupied.extend((row['from'], row['to']) for row in track if row)
    occupied += [(round(s['from']*fps),round(s['to']*fps)) for s in state.get('finalOverlays', [])]
    occupied += [(round(s['start']*fps),round(s['end']*fps)) for s in slots if s.get('replacement')]
    anchors = {}
    for i, c in enumerate(data['captions']):
        text = clean(simplified(c['text']),100)
        a,b = c['from'],c['to']
        if text and 0 <= a < b <= data['frames']:
            anchors[i] = (a,b,text)
    if len(anchors) < 2:
        return None
    starts = spread(list(anchors),180)
    anchors = {i:anchors[i] for i in starts}
    facts = {'baseStyle':STYLES.get(state['style'],{}).get('name',state['style']),
             'cues':[[i,round(a/fps,2),round(b/fps,2),text] for i,(a,b,text) in anchors.items()],
             'occupied':[[round(a/fps,2),round(b/fps,2)] for a,b in occupied],
             'current':[[row['id'],round(row['from']/fps,2),round(row['to']/fps,2)] for row in look.get('montage',[])],
             'maxEffectSeconds':round(max(10,.68*data['frames']/fps),2),
             'effects':[[k,v['name'],v['minSeconds'],v['maxSeconds'],DETAIL[k]] for k,v in EFFECTS.items()]}
    shot_windows = []
    pairs = list(anchors.items())
    for index,(first,(a,_,_)) in enumerate(pairs):
        viable = [(last,b) for last,(_,b,_) in pairs[index+1:] if 7*fps <= b-a <= 19*fps
                  and not any(overlaps(a,b,x,y) for x,y in occupied)]
        if viable:
            last,b = min(viable,key=lambda pair:abs(pair[1]-a-10*fps))
            shot_windows.append([first,last,round((b-a)/fps,2)])
    facts['canvasWindows'] = spread(shot_windows,45)
    return facts, anchors, occupied


def compile_rows(rows, data, context, mark=None, previous=()):
    _, anchors, occupied = context
    fps, end = data['fps'], data['frames']
    if not isinstance(rows,list) or not 1 <= len(rows) <= 6:
        raise ValueError('需要 1 至 6 个分段动效。')
    result = []
    for row in rows:
        if (not isinstance(row,dict) or set(row) != {'id','first','last','why'} or
                not isinstance(row['id'],str) or row['id'] not in EFFECTS or
                any(type(row[k]) is not int or row[k] not in anchors for k in ('first','last')) or
                not isinstance(row['why'],str) or not row['why'].strip()):
            raise ValueError('动效必须来自已接入的图鉴，落点须对应实际台词。')
        k = row['id']
        a,b = anchors[row['first']][0], anchors[row['last']][1]
        spec = EFFECTS[k]
        if row['first'] > row['last']:
            raise ValueError('动效起始句不能晚于结束句。')
        if row['first'] == row['last'] and k == 'canvas-route':
            raise ValueError('大画布连续运镜需要至少两个台词节点。')
        if not 0 <= a < b <= end or not spec['minSeconds']*fps-1 <= b-a <= spec['maxSeconds']*fps+1:
            raise ValueError(f"{spec['name']}区间须为 {spec['minSeconds']}–{spec['maxSeconds']} 秒。")
        if any(overlaps(a,b,x,y) for x,y in occupied):
            raise ValueError('新增动效不得覆盖已有素材、插画替换或手选动效。')
        if mark is not None and not a <= mark*fps < b:
            raise ValueError('指定时间点未落在新增动效区间内。')
        detail = {'id':k,'from':a,'to':b,'label':spec['name'], 'why':clean(simplified(row['why']),100),
                  'quote':anchors[row['first']][2][:28]}
        if k == 'canvas-route':
            returning = round(1.16*fps)
            points = [(a,anchors[row['first']][2])]
            for cue in data['captions']:
                f = cue['from']
                if points[-1][0]+round(fps*.8) <= f < b-returning-round(fps*.35) and clean(cue['text'],12):
                    points.append((f,cue['text']))
            if len(points) < 2:
                raise ValueError('该段没有足够的口播落点，请换一个连续讲解区间。')
            poses = [(-.82,-.48,1.08),(.80,-.39,1.25),(.28,.69,1.10),(-.79,.46,1.16)]
            detail['camera'] = {'from':a,'to':b,'returnFrames':returning,'cards':[
                {'frame':f,'title':clean(simplified(text),15),'x':x,'y':y,'zoom':zoom}
                for (f,text),(x,y,zoom) in zip(spread(points,4),poses)]}
        result.append(detail)
    result.sort(key=lambda row:row['from'])
    if len(result)>1 and len({r['id'] for r in result}) < 2:
        raise ValueError('组合动效至少要有两种不同的画面动作。')
    if mark is not None:
        if len(result) != 1:
            raise ValueError('标记一处时只修改该处，其他动效应保留。')
        result += [r for r in previous if not r['from'] <= mark*fps < r['to']]
        if len(result)>6:
            raise ValueError('本片最多保留六个编排动效。')
        result.sort(key=lambda row:row['from'])
    if any(a['to']+round(.40*fps)>b['from'] for a,b in zip(result,result[1:])):
        raise ValueError('分段动效之间至少留 0.4 秒，避免贴在一起。')
    if sum(r['to']-r['from'] for r in result) > max(round(10*fps),round(.68*end)):
        raise ValueError('动效覆盖过多，请保留人物讲解段落。')
    return result


def sample_range(track, data, protected):
    fps, end = data['fps'], data['frames']
    focus = max(track,key=lambda row:(row['id'] in SPATIAL,min(10*fps,row['to']-row['from']),-row['from']))
    a,b = focus['from'],focus['to']
    if b-a >= 10*fps:
        return [a,b]
    lo,hi = max(0,min(a-fps,(a+b-10*fps)//2)),min(end,max(b+fps,(a+b+10*fps)//2))
    for x,y in protected:
        if y<=a:
            lo = max(lo,y)
        if b<=x:
            hi = min(hi,x)
    return [lo,hi]


def colors(style):
    other = DIRECTIONS.get(style) or ADAPTED.get(style)
    if other:
        return {**{k:other[k] for k in ('bg','card','ink')},'accent':other['color'],'line':other['color']+'78'}
    return {
        'route':dict(bg='#ece8d9',ink='#183b34',card='#f6f2e5',accent='#a04835',line='#adba9b'),
        'console':dict(bg='#222827',ink='#f8f0dc',card='#303a37',accent='#e7ac63',line='#586762'),
        'archive':dict(bg='#e7edeb',ink='#1c3f39',card='#f6f8f4',accent='#285e54',line='#9fb3aa'),
    }.get(style,dict(bg='#f0ebe1',ink='#17130f',card='#fffdf8',accent='#ac3929',line='#d7cfc0'))
