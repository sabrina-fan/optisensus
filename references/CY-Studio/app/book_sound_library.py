"""Find licensed foley by the spoken action and the matching BookAuto gesture.

Only the fixed English terms below can leave the machine. The online index can
rank reviewed sources; unreviewed archive members never reach the audio bus.
"""
import collections
import functools
import hashlib
import json
import re
from pathlib import Path

LIBRARY=Path(__file__).resolve().parent/'book_sound_assets'/'library'
INDEX=LIBRARY/'index.json'
VERSION=5
# Query terms, target RMS over a 45ms window, high/low cut, preferred seconds.
CATEGORIES={
    'type':(('keyboard',),-33,120,4700,.57), 'key':(('keyboard',),-32,110,4800,.12),
    'send':(('keyboard','interface'),-30.5,110,4800,.15), 'tap':(('mouse','interface'),-31,92,5300,.09),
    'select':(('interface','mouse'),-33,120,4700,.11), 'focus':(('interface',),-35,150,4700,.06),
    'toggle':(('interface',),-32,106,5100,.12), 'publish':(('interface','mouse'),-30,105,5100,.11),
    'snap':(('camera',),-32,145,4700,.24), 'swipe':(('swish',),-33,100,4100,.23),
    'flip':(('book','paper'),-29.8,130,4000,.49), 'paper':(('paper','book'),-31.4,125,4200,.46),
    'land':(('book',),-29.8,74,4400,.36), 'close':(('book',),-30,92,4400,.22),
    'stroke':(('pencil',),-32,155,3700,.31), 'underline':(('pencil',),-31,150,3700,.42),
    'cross':(('pencil',),-33,140,3600,.18), 'circle':(('pencil',),-31.4,155,3700,.45),
    'water':(('water',),-32,115,4450,.12), 'pour':(('water',),-33,145,4200,1.25),
    'cloth':((),-32,100,4300,.46), 'drink':(('water',),-33,140,4350,.7), 'pourfood':((),-33,140,4100,.63),
}
PEN={'stroke','cross','circle','underline'}
# A product name is not an audible action. Require affirmative evidence in
# the words and in the selected footage, including object-first sentences.
DRINK=r'(?:舔水|喝水|饮水)(?!机|器|碗|壶|杯|瓶|盆|槽|量|问题|习惯|功能|装置|用具|时间|困难|需求)'
FOOD=r'(?:猫粮|狗粮|干粮|粮食)'
POUR_FOOD=rf'(?:倒.{{0,4}}{FOOD}|倒粮|{FOOD}.{{0,4}}倒(?:入|进|下|出|到|在|了|向|给)|粮入碗)'
NEGATIVE=r'(?:别再|并非|不要|不会|不能|不再|不用|不是|不爱|不肯|没在|没有|不喝|不吃|不拍|(?:不|没|别|拒绝|不愿意|不想|不让|没法|忘了|不喜欢|不愿|难以)[^，。！？,;；]{0,7}(?:倒|喝|饮水|舔|吃|翻|按|敲|拍|擦|打字|合上|滴水|注水))'


def _pet(text):
    cat=bool(re.search('猫|喵星人',text));dog=bool(re.search('狗|犬|金毛|柯基|汪星人',text))
    return ('猫' if cat else '狗') if cat!=dog else ''


def attach_footage(scenes,rows):
    """Keep only the label/category of the actual selected shot, never a file path."""
    for row in rows or ():
        i=row.get('scene') if isinstance(row,dict) else None
        if type(i) is int and 0<=i<len(scenes) and row.get('file') and row['file']==scenes[i].get('video'):
            scenes[i]['foleyVisual']={k:str(row.get(k) or '')[:96] for k in ('category','label')}


def scan_turns(scenes,public,ffmpeg,fps,cancel=None):
    """Find the paper motion in the actual, already-trimmed flip shot.
    Ignore still pages, sustained camera drift and cuts at the very end.
    Only inspect known local shot paths. No frames leave this machine.
    """
    import statistics, subprocess
    from concurrent.futures import ThreadPoolExecutor
    public=Path(public).resolve()
    def scan(scene):
        if cancel and cancel():return
        rel=scene.get('video','');label=scene['foleyVisual']
        if not re.fullmatch(r'shots/[0-9]{4,6}\.mp4',rel):return
        file=public/rel
        if not file.is_file() or file.resolve()!=file:return
        count=scene['to']-scene['from']
        if count<12 or count>fps*7:return
        try:
            data=subprocess.run([ffmpeg,'-nostdin','-v','error','-threads','1','-i',file,'-an',
                '-filter_threads','1','-vf','scale=48:72:flags=area,crop=40:44:4:14,format=gray',
                '-frames:v',str(count),'-f','rawvideo','-'],stdin=subprocess.DEVNULL,capture_output=True,
                check=True,timeout=10,creationflags=getattr(subprocess,'CREATE_NO_WINDOW',0)).stdout
        except (OSError,subprocess.SubprocessError):return
        stride=40*44
        if len(data)!=stride*count:return
        frames=[data[i:i+stride] for i in range(0,len(data),stride)]
        diff=[sum(abs(x-y) for x,y in zip(a,b))/stride for a,b in zip(frames,frames[1:])]
        peak=max(diff);k=diff.index(peak);label['turnFrame']=None
        if peak<13 or peak<1.88*(statistics.median(diff)+.5) or k<3:return
        if sum(d>=peak*.60 for d in diff[max(0,k-4):k+5])<3:return
        # A multi-frame lift near a cut can begin four frames before its peak.
        at=min(count-max(5,round(.17*fps)),k+1)
        if at<3 or diff[at-1]<peak*.36:return
        label['turnFrame']=at
    shots=[s for s in scenes if s.get('video') and s.get('kind') in ('book','footage','hook') and
           (s.get('foleyVisual') or {}).get('category')=='flip' and 'turnFrame' not in s['foleyVisual']]
    if shots:
        with ThreadPoolExecutor(max_workers=2) as pool:list(pool.map(scan,shots))
    if cancel and cancel():raise ValueError('已停止自动出片。')


def gestures(scenes,fps,frames,profile):
    if profile not in ('natural','soft','off'):raise ValueError('无效的动作音效设置。')
    if profile=='off':return []
    soft=profile=='soft';events=[];last={}
    for i,s in enumerate(scenes):
        prev=scenes[i-1] if i else {};a=s.get('from',0);b=min(frames,s.get('to',frames))
        text=s.get('text') or '';kind=s.get('kind');fx=s.get('effect');visual=s.get('foleyVisual') or {}
        label=visual.get('label','');tag=visual.get('category','');context=' '.join([text,s.get('keyword') or '',label,tag])
        def hit(offset,key,action,reason,duration=0,weak=False,force=False):
            # Offsets here are the local frame numbers in book-auto*.tsx, not
            # fractions of the entire shot. A disappearing element may not sound.
            at=a+round(offset)
            if key not in CATEGORIES or not a<=at<b or (weak and soft):return
            family='mark' if key in PEN else key
            gap={'swipe':4.2,'focus':5,'land':3,'paper':1.5,'snap':3,'mark':.58,'select':2.5,'drink':6,'pour':6,'pourfood':6}.get(family,.55)
            if not force and at-last.get(family,-30*fps)<gap*fps*(1.3 if soft else 1):return
            last[family]=at
            events.append(dict(frame=at,kind=key,label=action,reason=reason,duration=min(max(0,round(duration)),b-at),
                scene=i,shotStart=a,shotEnd=b,context=context,query=list(CATEGORIES[key][0])))
        if 'actions' in s or 'frame' in s:
            for action in s.get('actions',[s]):
                key=action.get('kind',action.get('effect'));t=action.get('frame',a)
                if type(t) is int:hit(t-a,key,action.get('label') or key,'工程已标明动作帧',action.get('duration',0),force=True)
            continue
        if b-a<.32*fps:continue
        # The same words can narrate a page, a live demonstration or an animated
        # interface. Respect the visible layer and its precedence before text.
        if s.get('proof') or kind=='proof':
            hit(4,'swipe','截图移入','截图从下方移入，只配轻扫',8,weak=True)
        elif kind=='ai':
            if fx!='type' and re.search('拍法|镜头|玩法',text):
                hit(4,'swipe','拍法卡片滑入','展示分镜卡片，没有输入或发送动作',7,weak=True)
            else:
                beat=8 if fx=='tap' else max(20,min(31,b-a-7)) if fx=='type' else 15
                if fx=='type':
                    subject='提示词' if re.search('指令|提示词',text) else '文案' if re.search('写|脚本|文案|第一句',text) else '商品资料' if re.search('商品|产品',text) else '提问'
                    hit(5,'type','输入'+subject,'输入框逐字出现，用一段完整的键盘实录',min(27,beat-3)-5)
                hit(beat,'send','发送给 AI','发送按钮压下，箭头变成对勾')
        elif kind=='phone':
            if re.search('左下角|直接拍|下单',text):hit(8,'tap','指向左下角','箭头末端出现点击波纹')
            elif re.search('发布|发视频',text):hit(8,'publish','发布视频','只配画面高亮的发布按钮')
            elif re.search('小黄车|挂车|上架',text):hit(8,'toggle','挂上商品','画面选中挂商品步骤')
            else:hit(8,'tap','商品橱窗','橱窗按钮出现点击波纹')
        elif kind=='review':
            hit(8,'select','选中复盘项','复盘面板的选中项放大',weak=True)
        elif s.get('page') and (kind in ('page','focus') or not s.get('video')):
            same=prev.get('page')==s['page'];box=s.get('box')
            table=s.get('bookTable') and box and abs(box[1]-.178)<.003
            method=s.get('bookMethod') and re.search('评论|截图|往前翻|前一页|整理出|发给|详细步骤',text)
            if not same and fx=='flip' and prev.get('page'):
                hit(6,'flip','向前翻页' if re.search('往前|前一|上一',text) else '翻到另一页','前一页书纸翻起，切换到不同内页',15)
            elif not same:hit(6,'paper','书页移入','书页展开到画面中央',14)
            if table and box[2]<.21 and (not same or prev.get('box')!=box):
                column='左栏' if box[0]<.45 else '中栏' if box[0]<.61 else '右栏'
                circle=fx=='circle';hit(8,'circle' if circle else 'underline',('圈出' if circle else '划出')+column,'放大表格对应栏，红色笔迹开始绘制',14)
            elif method and kind in ('page','focus'):
                hit(15 if same else 25,'stroke','标记操作步骤','配合书页上的提示词高亮，不触发发送',11)
            elif same and kind in ('page','focus') and box and not table and prev.get('box')!=box:
                hit(8,'underline' if box[3]<.115 else 'stroke','标出重点','同一页内指读，不重复翻页',13)
        elif re.search('不是猫粮|不是狗粮|不会拍|不会剪',text):
            hit(4,'cross','画叉 · 起笔','否定句出现手绘叉号，跟随第一笔',4)
            if events and events[-1]['frame']==a+4 and events[-1]['kind']=='cross':
                hit(8,'cross','画叉 · 收笔','第二笔交叉，保留短促笔触',7,force=True)
        elif kind=='end' and re.search('左下角|小黄车|带回去|直接拍|点开看看|直接下单',text):
            hit(3,'stroke','画出指向箭头','随手绘箭头起笔',10)
        elif s.get('video') and tag=='flip' and 'turnFrame' in visual:
            turn=visual['turnFrame']
            if type(turn) is int and not re.search('别翻|不要翻|没翻|不用翻',text):
                hit(turn,'flip','实拍翻书','根据所选翻书片段的画面变化，对准纸页翻动的瞬间',15)
        elif kind=='book' and tag!='flip' and (re.search('^是一本书|^这就是|^这才是',text) or (fx=='snap' and tag=='cover')):
            hit(5,'land','书封亮相','书封推近落定，并出现强调线')
        elif fx=='tap':hit(8,'tap','轻触屏幕','点击波纹出现')
        elif s.get('video') and text:
            # A noun alone is never sufficient evidence for a live-action sound.
            # Only trigger specific foley on corroborating footage labels.
            blocked=re.search(NEGATIVE,text) or re.search(NEGATIVE,label)
            acted=False
            if not blocked:
                for key,said,shown,title in [
                    ('close','合上.{0,3}书|把书合上','合书|合上书|书本合上','合上书'),
                    ('flip','翻开|翻过|翻到|翻一页|翻书','翻动|翻书|翻开|翻到|翻页','实拍翻书'),
                    ('snap','按下快门|拍张照|拍照定格','快门|拍照|相机定格','按下快门'),
                    ('type','打字|敲键盘|输入.{0,4}(文案|文字|指令)','键盘|打字|敲键|输入文字','实拍打字'),
                    ('pourfood',POUR_FOOD,POUR_FOOD,'倒入干粮'),
                    ('drink',DRINK,DRINK,'宠物喝水'),
                    ('pour','倒水|注水|倒.{0,3}水','倒水|注水|倒入水','倒水'),
                    ('water','水滴|滴水|滴下来','水滴|滴水|落水','水滴落下'),
                    ('cloth','擦拭|擦掉|擦干|抖开','布擦|擦拭|毛巾|抖开','布料摩擦')]:
                    match=re.search(said,text)
                    if key in ('drink','pourfood') and _pet(text) and _pet(label) and _pet(text)!=_pet(label):continue
                    if match and re.search(shown,label):
                        offset=s.get('foleyOffset',round((b-a)*max(.17,min(.66,match.start()/len(text)))))
                        hit(offset,key,title,'口播动作与所选实拍标签一致，按讲解位置估时');acted=True;break
            if not acted and not blocked and re.search('一条视频|拍摄|拍视频|定格',text):hit(7,'focus','取景框出现','画面出现取景边框，只提示对焦',weak=True)
            elif not acted and kind=='hook' and fx=='swipe' and not re.search('佣金|赚|到账|收益|提现|月入|万多|千多单',text):
                hit(4,'swipe','开场滑入','开场画面横向移入',6,weak=True)
    return sorted(events,key=lambda e:e['frame'])

@functools.lru_cache(maxsize=6)
def _index(stamp):
    raw=INDEX.read_bytes();catalog=json.loads(raw)
    if catalog.get('rate')!=48000 or catalog.get('version')!=1:raise ValueError('音效库版本不兼容。')
    valid={}
    for c in catalog['clips']:
        if c.get('license')!='CC0-1.0' or c.get('kind') not in CATEGORIES:continue
        if not re.fullmatch(r'[a-z]+-[a-f0-9]{15}',c['id']) or c['file']!=c['id']+'.wav':continue
        if not (0<=c['anchor']<c['seconds']<=2.5) or c['metrics']['brightness']>.55:continue
        valid[c['id']]=c
    return hashlib.sha256(raw).hexdigest()[:20],valid


def index():return _index(INDEX.stat().st_mtime_ns)


@functools.lru_cache(maxsize=512)
def _verified(file,sha,stamp):return hashlib.sha256(file.read_bytes()).hexdigest()==sha


def available(c):
    try:
        file=(LIBRARY/c['file']).resolve()
        return file.parent==LIBRARY.resolve() and _verified(file,c['sha256'],file.stat().st_mtime_ns)
    except OSError:return False


def discover(events,cache,enabled=True,progress=None):
    terms=sorted({word for e in events for word in e['query']})
    result={};mode='local'
    if enabled and terms:
        import book_sound_online
        if progress:progress('检索开放音效库 · 翻页、纸笔、键盘等动作词')
        try:result=book_sound_online.search(terms,cache)
        except (OSError,RuntimeError,ValueError):result={}
        mode='online' if any(result.values()) else 'offline'
    _,catalog=index();verified={c['source'] for c in catalog.values() if available(c)}
    return {'mode':mode,'terms':terms,'counts':{k:len(v) for k,v in result.items()},
            'hits':{k:[url for url in urls if url in verified] for k,urls in result.items()}}


def match(events,fps,discovery=None):
    """A deterministic ranked search. Sort by action, duration, material,
    recorded brightness and novelty; prefer online matches within that set."""
    _,catalog=index();used=collections.Counter();previous={};selected=[]
    hits=(discovery or {}).get('hits',{})
    for e in events:
        kind=e['kind'];frame=e['frame'];terms,db,hp,lp,ideal=CATEGORIES[kind]
        want=e['duration']/fps if e['duration'] else ideal
        if kind in ('flip','paper'):want=ideal
        pet=_pet(e['context']) if kind in ('drink','pourfood') else ''
        pool=[];online={u for word in terms for u in hits.get(word,[])}
        for c in catalog.values():
            if kind!=c['kind'] and kind not in c['otherKinds']:continue
            if pet and pet!=_pet(' '.join(c['tags'])):continue
            if not available(c):continue
            cid=c['id'];length=c['seconds'];anchor=c['anchor'];m=c['metrics']
            if kind=='type' and length-anchor>min((e['shotEnd']-frame)/fps,want+.08):continue
            if length-anchor>1.1 and (e['shotEnd']-frame)/fps<.52:continue
            score=55 if c['kind']==kind else 46
            if c['source'] in online:score+=5
            score+=min(7,2.4*sum(1 for tag in c['tags'] if len(tag)>1 and tag.lower() in e['context'].lower()))
            score-=min(19,abs(length-want)*22)-min(2,3*length)
            score-=max(0,m['centroid']-3100)*.002+max(0,m['brightness']-.19)*12
            if kind=='cross' and c['kind']=='stroke':score+=5
            if kind=='publish' and c['kind']=='toggle':continue
            if kind=='publish' and c['kind']=='tap':score+=4
            if kind=='circle' and length>=.38:score+=3
            if kind=='type' and re.search('商品|资料|连续|发给',e['context']) and 'fast' in c['tags']:score+=3
            since=(frame-previous.get(cid,-100*fps))/fps
            score-=min(9,used[cid]*3)+(24 if since<12 else 10 if since<32 else 0)
            # Stable tie break: no random sound changes on reopen or export.
            tie=hashlib.blake2s((e['label']+str(frame)+cid).encode(),digest_size=4).hexdigest()
            pool.append((score,tie,c))
        if not pool:continue
        pool.sort(key=lambda x:(x[0],x[1]),reverse=True)
        c=pool[0][2];cid=c['id'];used[cid]+=1;previous[cid]=frame
        cue={k:v for k,v in e.items() if k!='context'}
        cue.update(clip=cid,name=c['name'],candidates=len(pool),source=c['source'],author=c['author'],
                   license=c['license'],online=c['source'] in online,sha256=c['sha256'])
        selected.append(cue)
    return selected


def plan(scenes,fps,frames,profile='natural',*,search=None,cache=None,enabled=False,progress=None):
    import book_foley
    return book_foley.plan(scenes,fps,frames,profile,search=search,cache=cache,enabled=enabled,progress=progress)


def summary(cues):
    return [{k:c[k] for k in ('frame','kind','label','name','reason','candidates','source','online') if k in c}
        for c in cues if c.get('name') and type(c.get('frame')) is int]


def sample(cue):
    # Resolve by verified library ID only. No user-provided paths, URLs or
    # decoded web data are ever passed to ffmpeg by the action track.
    c=index()[1].get(cue['clip'])
    if not c or c['sha256']!=cue['sha256'] or not available(c):raise ValueError('选中的音效文件缺失或已变化。')
    key=cue['kind'];_,db,hp,lp,_=CATEGORIES[key]
    if key=='cross' and cue['duration']<6:db-=1.5
    return c['file'],0,c['seconds'],c['anchor'],db,.025,hp,lp
