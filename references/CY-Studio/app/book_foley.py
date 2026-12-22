"""Gesture track for the final BookAuto picture, shared by production and remix.

Only the catalog matcher chooses recordings. Event context stays on this machine;
all online lookup terms come from the approved catalog, never the transcript.
"""
from collections import defaultdict
import re

import book_sound_library as library

# The rendered layers use a frame clock. Timings are local to each Sequence,
# independent of how the narration has been split into scenes.
_POINT = re.compile(r'左下角|点击下方|点下方|下方链接|小黄车')
_OLD_POINT = re.compile('带回去|直接拍|点开看看|直接下单')
_CAMERA = re.compile(r'一条视频|拍摄|拍视频|猫猫狗狗|定格')
_METHOD = re.compile('评论|截图|往前翻|前一页|整理出|发给|详细步骤')
_KEYBOARD = re.compile('键盘|打字|敲键|写稿|写文案|输入文字')
_FAMILY = {**dict.fromkeys(library.PEN, 'mark'), 'paper':'page', 'flip':'page',
           'select':'button', 'tap':'button', 'toggle':'button', 'publish':'button'}
_GAP = {'swipe':2.75, 'land':3.35, 'snap':5.5, 'focus':3.4, 'mark':.7,
        'page':.87, 'button':.66, 'type':1.15, 'key':1.1, 'cloth':1.15}


def gestures(scenes, fps, frames, profile='natural'):
    # Retain the validated planner for user-authored actions, pet/object cues,
    # measured turns, the paired hand-drawn X and existing interface gestures.
    base = defaultdict(list)
    for event in library.gestures(scenes, fps, frames, profile):
        base[event['scene']].append(event)
    if profile == 'off':
        return []
    soft = profile == 'soft'
    last, result = {}, []
    for index, scene in enumerate(scenes):
        if 'actions' in scene or 'frame' in scene:
            result.extend(base[index])
            continue
        start, stop = scene.get('from',0), min(scene.get('to',frames),frames)
        length = stop-start
        if length < max(7, .32*fps):
            continue
        prev = scenes[index-1] if index else {}
        kind, fx = scene.get('kind'), scene.get('effect')
        video = scene.get('video')
        mark = scene.get('mark')
        design = scene.get('design')
        text = scene.get('text') or ''
        visual = scene.get('foleyVisual') or {}
        tag, label = visual.get('category',''), visual.get('label','')
        context = ' '.join((text,scene.get('keyword') or '',label,tag))
        previous = prev.get('foleyVisual') or {}
        explain = scene.get('explain')
        paper = scene.get('page') and (kind in ('page','focus') or not video)
        candidates = []

        def add(offset, key, action, reason, duration=0, accent=1., secondary=False):
            if secondary and soft:
                return
            # Don't start a sound that will be sliced to a token at the cut.
            at = start + round(offset)
            if at < start or at >= stop or stop-at < (5 if key in library.PEN or key in ('type','flip','paper') else 2):
                return
            candidates.append(dict(frame=at, kind=key, label=action, reason=reason,
                duration=min(stop-at, max(0,round(duration))), scene=index, shotStart=start,
                shotEnd=stop, context=context, query=list(library.CATEGORIES[key][0]),
                accentDb=0. if soft else accent))

        if scene.get('proof') or kind=='proof':
            add(5,'swipe','截图滑入','只配合截图移动，不对金额或订单单独加音效',9,.5)
        elif design=='free':
            # Only the generated program knows its graphic action times. Keep separately
            # detected physical gestures, but never invent sounds for a preset overlay.
            if tag=='flip' and type(visual.get('turnFrame')) is int and not paper:
                add(visual['turnFrame'],'flip','实拍翻页','按实拍纸页运动定位',15,1.1)
            else:
                for e in base[index]:
                    if e['kind'] in ('drink','pour','water','pourfood','cloth') or e.get('reason','').startswith('口播动作与所选'):
                        candidates.append(dict(e,accentDb=1.))
            for b in scene.get('freeBeats',[]):
                key=b['kind']
                if key not in library.CATEGORIES:continue
                span=round(fps*library.CATEGORIES[key][-1])
                if any(abs(e['frame']-start-b['at'])<.25*fps for e in candidates):continue
                add(b['at'],key,b['label'],'跟随原创动效：'+b['label'],span,1.25)
        elif explain and isinstance(explain,(list,tuple)) and len(explain)>=4:
            title, rows, mode, active = explain[:4]
            context += ' '+str(title)
            if mode=='dog':
                add(7,'circle','圈出胸围','沿胸背带的标记位置画圈',19,1.6)
                add(19,'select','胸围标注落定','箭头和胸围标注出现',5,1.4,True)
            elif mode=='lace':
                add(6,'cloth','鞋带展开','鞋带弯曲展开，跟随材质摩擦声',16,1.5)
                add(18,'tap','标出两端','鞋带两个端点同时显现',4,1.,True)
            elif mode=='ruler':
                add(4,'underline','沿直尺比量','沿刻度从左到右划出长度',14,1.4)
                add(16,'toggle','尺上定位','红色指示标抵达终点',4,.2,True)
            else:
                # The graphic card and its selected row are separate visible
                # beats. Do not infer typing, camera or money from a list title.
                active = active if isinstance(active,int) and 0<=active<len(rows) else 0
                row = str(rows[active]) if rows else str(title)
                if not prev.get('explain') and length>=27:
                    if design=='ledger' and not re.search('DeepSeek|一份素材|AI',str(title),re.I):
                        add(3,'paper','小票移入','纸质账单从下方进入画面',11,.6,True)
                    else:
                        add(3,'swipe','讲解卡移入','跟随讲解卡片移入',8,-.4,True)
                selection = 'toggle' if re.search('关联|挂上|上传|切换|核对|检查|归类',str(title)+row) else 'select'
                row_at = 11+(6 if design else 4)*active
                if design=='ledger' and re.search('差价|漏算|费用|算成本',str(title)):
                    add(row_at,'stroke','小票勾选 · '+row[:14],'跟随小票对应项目右侧勾号落笔',8,1.3)
                else:
                    add(row_at,selection,'选中 · '+row[:14],'跟随讲解卡重点行落定',6,2.)
        elif kind in ('ai','phone','review'):
            # Follow the foremost interface. A phone graphic may be layered
            # over unrelated footage or a fallback still in the background.
            if kind=='ai' and fx!='type' and re.search('拍法|镜头|玩法',text):
                add(5,'swipe','拍法卡片滑入','首张分镜卡进入画面',8,1.)
                add(18,'select','分镜卡就位','最后一张拍法卡片进入',6,.4,True)
            elif kind=='phone':
                if re.search('左下角|点击下方|点下方|下方链接',text) or (not design and '直接拍' in text):
                    add(8,'tap','点击链接','指向链接的箭头末端产生波纹',5,2.1)
                elif re.search('发布|发视频',text):
                    add(8,'publish','发布视频','发布按钮放大并出现波纹',5,1.7)
                elif re.search('小黄车|挂车|挂商品|上架',text):
                    add(8,'toggle','挂上商品','挂商品步骤突出显示',5,1.7)
                else:
                    add(8,'tap','商品橱窗' if '橱窗' in text else '选择商品','手机商品按钮出现波纹',5,1.7)
            elif kind=='review':
                add(8,'select','定位复盘项','回看面板的高亮选项放大',6,1.9)
            else:
                if fx=='swipe':
                    add(4,'swipe','提问框滑入','配合 AI 面板横向滑入',8,-.5,True)
                for event in base[index]:
                    candidates.append(dict(event,accentDb=1.8 if event['kind']=='send' else 1.3))
        elif paper:
            same = scene['page']==prev.get('page') and not prev.get('explain') and not prev.get('video')
            box = scene.get('box')
            table = bool(scene.get('bookTable') and box and abs(box[1]-.178)<.003)
            column = table and box[2]<.21
            method = scene.get('bookMethod') and _METHOD.search(text)
            if not same and not column:
                turn = fx=='flip' and prev.get('page')
                add(6,'flip' if turn else 'paper','翻到另一页' if turn else '书页展开',
                    '上一页折起，露出下页' if turn else '书页进入画面，跟随纸张展开',15,1.1)
            if column and (not same or box!=prev.get('box')):
                name = '左栏' if box[0]<.45 else '中栏' if box[0]<.61 else '右栏'
                circle=fx=='circle'
                add(10,'circle' if circle else 'underline',('圈出' if circle else '划出')+name,'表格定位后跟随红色笔迹',14,1.8)
            elif method:
                add(6 if same else 16,'stroke','标记操作步骤','跟随提示词高亮',11,1.2,not same)
                if length>44 and not same:
                    add(38,'underline','操作步骤收笔','最后一行高亮展开',10,-.5,True)
            elif box and not table and (not same or box!=prev.get('box')):
                line = box[3]<.115
                # Give fast page montages space. Long shots can take a
                # second accent at the detail, not a repeated two-hit loop.
                if same or line or (length>1.7*fps and start-last.get('mark',-99*fps)>2.35*fps):
                    if design=='prism' and not line and start-last.get('focus',-99*fps)>4*fps:
                        add(11 if same else 17,'focus','局部合焦','锁定商品图中的讲解区域',4,2.,not same)
                    else:
                        add(10 if same else 17,'underline' if line else 'stroke','划出重点' if line else '标记讲解框',
                            '跟随书页上的划线' if line else '局部放大后勾出讲解区域',12,1.4 if same else .4,not same)
            elif same and box and not column:
                add(9,'focus','局部对焦','在同页放大局部内容，不重复翻页',4,.9,True)
        elif video:
            arrow = kind=='end' and (scene.get('cta')=='link' or _POINT.search(text) or (not design and _OLD_POINT.search(text)))
            if kind=='hook' and design and text and not index and scene.get('headline',True):
                if design=='ledger':
                    add(4,'paper','小票开场','开场小票向上展开',12,1.)
                    add(13,'underline','票面划线','跟随小票底部横线',10,1.1,True)
                elif design=='stride':
                    add(2,'swipe','问题滑入','第一条对话从左侧出现',7,.2)
                    add(12,'select','对话就位','第二条气泡在右侧落定',7,2.,True)
                elif design=='prism':
                    add(7,'snap','开场取景','取景框合拢，镜头锁定',7,1.5)
                elif design=='paper':
                    add(3,'swipe','标题进入','手写标题上移',6,0.,True)
                    add(13,'underline','标题划线','红笔跟随开场标题下划线',13,1.4)
            elif arrow:
                add(scene.get('linkOffset',0)+4,'stroke','划出链接箭头','箭头起笔，引导视线',10,1.2)
                add(scene.get('linkOffset',0)+13,'tap','链接落点','箭头尖端绘制完成',4,1.9,True)
            elif mark=='cross' or re.search('不是猫粮|不是狗粮|不会拍|不会剪',text):
                candidates.extend(base[index])
            elif base[index] and base[index][0]['kind'] not in ('focus','swipe','land'):
                candidates.extend(dict(e,accentDb=1.2) for e in base[index])
            elif tag in ('hook','life') and re.search('书从购物袋抽出|书归书架|拿出书本|抽出实物书',label):
                add(12,'paper','实物书移动','跟随实物书抽出或放回的纸边摩擦',14,1.25)
            elif mark=='store':
                add(10,'tap','主页橱窗','橱窗标签在书旁就位',5,2.2)
            elif mark=='viewfinder':
                if fx=='snap' or (tag=='camera' and re.search('拍照|照片|图片|拍给|定格',text)):
                    add(6,'snap','取景框锁定','取景标记落定，轻快门突出拍摄动作',7,.7)
                else:
                    add(8,'focus','取景框合焦','跟随画面四角对焦标记',5,2.,True)
            elif kind=='book' and tag=='cover':
                if re.search('手指|指到',label):
                    add(9,'paper','指读书名','手指触碰封面，保留纸张质感',13,1.)
                elif previous.get('category')!='cover' or fx=='snap':
                    add(7,'land','书封亮相','实物书进入画面，随推镜落稳',10,1.3)
                elif fx=='focus':
                    add(7,'focus','合焦书名','书封对焦框出现',4,1.5,True)
            elif tag in ('page','flip') and kind in ('book','footage'):
                # A label alone doesn't prove a page turn; never override
                # the motion scan's negative result with an inferred flip.
                if re.search('手指|指读|指向|步骤|定位',label):
                    add(9,'paper','指读书页','实拍手指指向内页，配轻擦纸声',12,.8)
                elif tag=='flip' and fx in ('push','flip') and re.search('跨页|全彩|翻开',label):
                    add(9,'paper','跨页推近','跨页实物进画，配短促纸张轻擦声',13,.35,True)
                elif fx=='flip' and not design:
                    add(6,'swipe','书页光带','跟随画面掠过的光带',9,.1,True)
                elif tag=='page' and re.search('笔尖|图解页|第.{1,4}页|笔指|翻到实操',label):
                    add(10,'paper','手边查阅','实拍书页的纸边轻擦',12,.25,True)
                elif fx=='focus':
                    add(7,'focus','合焦内页','内页取景框聚拢',4,1.6,True)
                elif fx=='snap' and re.search('拿出|取出|封面',label):
                    add(6,'land','实物书亮相','书本从书架进入画面',10,1.2)
            elif tag=='keys' and _KEYBOARD.search(label) and not re.search(library.NEGATIVE,text+label):
                add(7,'type','实拍敲键','已选镜头显示手在键盘上输入',min(21,length-8),1.3)
            elif fx=='tap' and not design:
                add(8,'tap','点击波纹','点击反馈从中心展开',4,1.65)
            elif fx=='snap' or (tag=='camera' and re.search('拍照|定格|照片|图片',text) and not re.search(library.NEGATIVE,text)):
                add(5,'snap','画面抓拍','快门对应取景或放射线强调',7,.6)
            elif fx=='focus' or (not design and _CAMERA.search(text)):
                add(7,'focus','镜头合焦','对焦角标出现',5,1.8,True)
            elif fx=='swipe' or fx=='push' and (kind=='hook' or tag!=previous.get('category') or prev.get('effect')=='snap'):
                add(4,'swipe','镜头滑入' if fx=='swipe' else '推近切入',
                    '跟随镜头位移，连续推镜只突出场景改变的一次',8,.45 if fx=='swipe' else -.8,True)

            if mark in ('book','note','store'):
                add(18, 'underline' if mark=='book' else 'stroke',
                    '强调书名' if mark=='book' else '关键词批注','配合实拍镜头上的批注标记',11,.3,True)
            if tag=='phone' and re.search('划手机|滑手机|推开手机|划动',label) and not candidates:
                add(min(14,length//3),'swipe','手机划动','所选实拍出现手机滑动动作',8,.5,True)
        # Existing physical and interface sounds take priority. Add a cue only
        # in a quiet slot, never on top of a measured page turn or recorded action.
        cue=(scene.get('motionCue') or {}).get('kind')
        if (cue and not candidates and not soft and not scene.get('proof')
                and not explain and kind not in ('ai','phone','review','end') and mark!='cross'):
            if kind=='hook' and scene.get('headline'):
                if design in ('collage','archive','sticky','magazine'):
                    add(5,'paper','纸张入画','开场纸张或拼贴移入',12,.7)
                elif design in ('route','blueprint','sketch'):
                    add(6,'stroke','标题描线','标题上的路径或标线开始绘制',10,1.2)
                elif design in ('comic','kinetic','news','compare'):
                    add(5,'swipe','开场展开','跟随分镜框或标题条入画',8,.8)
                elif design in ('neon','terminal'):
                    add(7,'toggle','标题亮起','标题面板开启',5,1.2)
            if not candidates:
                match={'wipe':(3,'swipe','色带扫过',7),'split':(3,'swipe','分栏展开',7),
                       'frame':(8,'focus','取景框合拢',4),'scan':(10,'focus','扫描定位',5),
                       'bar':(10,'select','标记步骤',4),'line':(5,'underline','笔迹划过',10),
                       'track':(6,'stroke','描绘路径',10),'stamp':(9,'land','印章落下',7),
                       'pop':(7,'select','重点弹出',5),'stack':(7,'paper','卡片叠放',9),
                       'ring':(7,'tap','波纹展开',4)}.get(cue)
                if match:
                    at,key,action,span=match
                    add(at,key,action,'跟随图鉴动效：'+action,span,.45,True)
        # Keep intentional paired gestures, but avoid adjacent, identical
        # ticks and avoid repeatedly accenting a run of identical transitions.
        for cue in sorted(candidates,key=lambda e:e['frame']):
            key, at = cue['kind'], cue['frame']
            family = _FAMILY.get(key,key)
            crossed = key=='cross' and result and result[-1]['kind']=='cross' and result[-1]['scene']==index
            if not crossed:
                if result and at-result[-1]['frame']<.235*fps:
                    continue
                gap = _GAP.get(family,.4)
                if key=='flip' and tag=='flip' and type(visual.get('turnFrame')) is int:
                    gap = .52
                if key=='swipe' and scene.get('proof'):
                    gap = 1.5
                if at-last.get(family,-50*fps)<gap*fps:
                    continue
            # A 40ms focus tick or a low swish is easier to mask than a
            # page turn, even when measured at the same full-track RMS.
            if not soft and key in ('focus','swipe','select'):
                cue['accentDb'] = min(3.,cue.get('accentDb',0.)+1.)
            result.append(cue)
            last[family]=at
    return sorted(result,key=lambda e:e['frame'])


def plan(scenes, fps, frames, profile='natural', *, search=None, cache=None, enabled=False, progress=None):
    events=gestures(scenes,fps,frames,profile)
    if profile=='off':
        return dict(version=library.VERSION,catalog=None,search={'mode':'off'},cues=[])
    if search is None:
        search=library.discover(events,cache,enabled,progress)
    cues=library.match(events,fps,search)
    return dict(version=library.VERSION,catalog=library.index()[0],search=search,cues=cues)
