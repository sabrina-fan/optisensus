"""Local portrait adaptations of CY Studio's catalog. No gallery code is executed."""
from collections import Counter
import hashlib
import json
from pathlib import Path
import re
import threading

import book_music

TEMPLATE = Path(__file__).resolve().parent/'template'
MODES = ('smart','random','pick','follow','free')

def number(*parts):
    return int.from_bytes(hashlib.blake2s('|'.join(map(str,parts)).encode(),digest_size=4).digest(),'big')

def load(path):
    return json.loads(path.read_text(encoding='utf-8-sig'))


def read_source(root,job):
    """Only carry the art direction and timing, never speech, images or captions."""
    jid=job.get('id','');final=job.get('final') or ''
    if (job.get('taskDeletedAt') or job.get('status')!='done' or not re.fullmatch('[0-9a-f]{12}',jid)
            or not re.fullmatch(r'final(?:-[0-9a-f]{16})?\.mp4',final) or final in (job.get('historyDeleted') or {})):
        return None
    folder=root/jid
    if not (folder/final).is_file():return None
    flow=job.get('autoCut') or {}
    project=(((flow.get('final') or {}).get('recipe') or {}).get('project') or {})
    directory=project.get('directory') or 'book-'+str(flow.get('version') or '')
    if not re.fullmatch('book-[0-9a-f]{16}',directory):return None
    file=folder/'codex-project'/directory/'plan.json'
    try:
        if file.resolve()!=file or file.stat().st_size>16*1024*1024:return None
        plan=load(file);fps=int(plan['fps']);frames=int(plan['frames']);scenes=plan['scenes']
        if not (1<=fps<=120 and 0<frames<=fps*1800 and 0<len(scenes)<=3600):return None
        if scenes[0]['from']!=0 or scenes[-1]['to']!=frames:return None
        if any(not 0<=s['from']<s['to']<=frames or (i and scenes[i-1]['to']!=s['from']) for i,s in enumerate(scenes)):return None
        layout=plan.get('design') or 'paper'
        if layout not in LAYOUTS:return None
        report=job.get('directReport') or {};art=plan.get('art') or {}
        return dict(id=jid,title=job.get('title') or '图书成片',final=final,created=job.get('completedAt') or job.get('created') or 0,
                    seconds=round(frames/fps,1),design=plan.get('designName') or LAYOUTS[layout][0],layout=layout,
                    music=(plan.get('musicSpec') or {}).get('title') or report.get('music',''),
                    styleId=art.get('styleId') or report.get('styleId') or 'BOOK-'+layout.upper(),
                    styleName=art.get('styleName') or plan.get('designName') or LAYOUTS[layout][0],
                    art=art, rhythm=[[round(s['from']/frames,5),round((s['to']-s['from'])/fps,3),s.get('kind','footage')] for s in scenes])
    except (OSError,ValueError,TypeError,KeyError,IndexError,AttributeError):return None


def follow_rhythm(cues,frames,fps,rhythm):
    """Sample the reference at the same fraction of each recording, snap to real lines."""
    starts=sorted({int(c['from']) for c in cues if 0<c['from']<frames});edges=[0];idx=0;cursor=0
    floor=round(.94*fps)
    while frames-edges[-1]>=2*floor:
        a=edges[-1]
        while idx+1<len(rhythm) and rhythm[idx+1][0]*frames<=a+.07*fps:idx+=1
        target=a+fps*max(1.03,min(3.7,rhythm[idx][1]))
        if target>frames-.6*fps:break
        while cursor<len(starts) and starts[cursor]<a+floor:cursor+=1
        candidates=[]
        for j in range(cursor,len(starts)):
            t=starts[j]
            if t>target+.54*fps or t>frames-floor:break
            if t>=target-.54*fps:candidates.append(t)
        cut=min(candidates,key=lambda t:abs(t-target)) if candidates else round(target)
        if cut>frames-floor:break
        edges.append(cut)
    return edges+[frames]


class Director:
    def __init__(self,ws):
        self.ws=ws;self.reserved={};self.cache_lock=threading.RLock();self.signature=None
        self.styles={};self.effects={};self.groups={}

    def refresh(self):
        with self.cache_lock:
            with self.ws.gallery.lock:
                self.ws.gallery.load()
                stamp=self.ws.gallery.signature
                if self.signature is not None and stamp==self.signature:return
                metadata=self.ws.gallery.metadata()
            self.styles,self.effects,self.groups=adapt(metadata)
            self.signature=stamp

    def source(self,bid,jid):
        if not isinstance(jid,str) or not re.fullmatch('[0-9a-f]{12}',jid):raise ValueError('请选择本书的历史成片。')
        with self.ws.lock:job=dict(self.ws.jobs.get(jid) or {})
        row=read_source(self.ws.root,job) if job.get('bookId')==bid else None
        if not row:raise ValueError('这条成片没有可用分镜或已移除，请重新选择本书成片。')
        return row

    def catalog(self,bid):
        self.ws.books.folder(bid);self.refresh()
        with self.ws.lock:
            jobs=[j.copy() for j in self.ws.jobs.values() if j.get('bookId')==bid and j.get('final')]
        sources=[]
        for j in sorted(jobs,key=lambda x:x.get('completedAt') or x.get('created') or 0,reverse=True):
            row=read_source(self.ws.root,j)
            if row:sources.append({k:v for k,v in row.items() if k not in ('art','rhythm')})
        return dict(version=3,freeSupported=True,groups=self.groups,sources=sources,styles=[{k:v for k,v in x.items() if not k.startswith('_')} for x in self.styles.values()],
                    layoutCount=len({x['layout'] for x in self.styles.values()}),effectCount=len(self.effects))

    def validate(self,bid,pref):
        if pref is None:pref={}
        if not isinstance(pref,dict) or pref.get('mode','smart') not in MODES:raise ValueError('请选择图书剪辑风格模式。')
        mode=pref.get('mode','smart');result={'mode':mode,'ids':[],'sourceJob':''}
        if mode=='free':
            brief=pref.get('brief','')
            if not isinstance(brief,str) or len(brief)>500 or '\x00' in brief:raise ValueError('自由创作要求最多 500 字。')
            result['brief']=brief.strip()
        elif mode=='pick':
            ids=pref.get('ids');self.refresh()
            if (not isinstance(ids,list) or not 1<=len(ids)<=30 or not all(isinstance(x,str) and x in self.styles for x in ids)
                    or len(set(ids))!=len(ids)):raise ValueError('请从可用的图书风格中选择 1 至 30 个不同风格。')
            result['ids']=list(ids)
        elif mode=='follow':result['sourceJob']=self.source(bid,pref.get('sourceJob'))['id']
        return result

    def release(self,jid):
        with self.ws.lock:self.reserved.pop(jid,None)

    def reserve(self,job,data):
        bid=job['bookId'];jid=job['id'];batch=job.get('batchId') or jid
        pref=self.validate(bid,job.get('bookStyle'));mode=pref['mode'];source=None
        if mode=='follow':source=self.source(bid,pref['sourceJob'])
        if mode!='free' or hasattr(self.ws,'gallery'):self.refresh()
        if mode!='free':profile=analyze(data)
        with self.ws.lock:
            # Save, reservation, and cleanup share the workspace lock. A worker which has
            # just saved a film must be counted exactly once, not as a film and a lease.
            if jid in self.reserved:return self.reserved[jid]['direction']
            current=[];history=[]
            for prev in self.ws.jobs.values():
                rid=prev['id'];report=prev.get('directReport') or {}
                if rid==jid or rid in self.reserved or prev.get('taskDeletedAt') or not prev.get('final') or prev.get('final') in (prev.get('historyDeleted') or {}):continue
                if prev.get('bookId')!=bid:continue
                if not report:continue
                rec=dict(artMix=report.get('artMix'),freeCanvas=report.get('freeCanvas'),styleId=report.get('styleId'),layout=report.get('layout') or BY_NAME.get(report.get('design')),
                         music=report.get('music'),opening=report.get('opening'),styleName=report.get('styleName'),at=prev.get('completedAt') or prev.get('created') or 0)
                (current if prev.get('batchId')==batch else history).append(rec)
            for row in self.reserved.values():
                if row['bid']==bid:(current if row['batch']==batch else history).append(row['direction'])
            history=sorted(history,key=lambda x:x.get('at',float('inf')),reverse=True)[:40]
            if mode=='free':
                import book_free
                direction=book_free.reserve(job,data,current,history,self.styles)
            else:direction=choose(self.styles,job,profile,pref,source,current,history)
            self.reserved[jid]=dict(bid=bid,batch=batch,direction=direction)
            return direction

# Label, duration factor, typography, preferred score indices, narration cues, catalog cues.
LAYOUTS={
 'ledger':('成本小票',.98,0,[0,23,19],r'差价|运费|利润|费用|成本|退货|进货价|结算',r'小票|账单|财务|财报|发票|收据|清单|财经刊|报刊数据图表'),
 'prism':('摄影取景器',.96,0,[1,11,20],r'拍摄|拍照|特写|喷雾|喷头|商品图|镜头|画面',r'摄影|相机|取景|镜头|快照|拍立得|拍摄|实拍|真实照片|移轴'),
 'paper':('手写批注',1.09,1,[2,7,13],r'页码|书页|表格|选品表|这张表|第.{1,4}页|批注|划线|这一栏',r'手写|笔记|暖纸|手账|纸面|手稿|宣纸|书法|水墨'),
 'stride':('问答气泡',.96,2,[3,15,4],r'为什么|怎么选|请问|评论区|有人问|怎么办|能不能|问我|有人说',r'对话|气泡|问答|聊天|社交|表情|口语'),
 'swiss':('瑞士网格',1.04,0,[26,14,4],r'分类|清单|选品|关键词|第一个|第二个|三列|分开',r'瑞士|网格|包豪斯|构成|几何|极简主义|秩序'),
 'comic':('漫画分镜',.88,2,[18,4,9],r'沙发|猫抓板|拆家|抓坏|闹|乱抓|下巴|好笑|猫爪|咬',r'漫画|赛璐璐|波普|动漫|卡通|像素游戏|美漫|二次元'),
 'film':('电影胶片',1.14,1,[16,5,12],r'我以前|回家|出门|那天|第一次|有一天|晚上|后来|记得|当时',r'电影|胶片|镜头感|电影院|黑色|胶卷|录像带|纪录片|影院'),
 'blueprint':('蓝图制图',1.06,0,[24,12,29],r'量一圈|尺码|胸围|胸背带|鞋带|直尺|尺寸|测量|围度|结构',r'蓝图|工程|机械|制图|线框|三维|建筑|工业|等距|透视|剖面|专利图纸|数学动画'),
 'terminal':('终端指令',.92,3,[6,9,24],r'提示词|复制|粘贴|发给AI|输入|生成|指令|脚本|改写|AI工具',r'命令|终端|代码|工具台|控制台|操作台|程序|像素|[Aa][Ss][Cc][Ii][Ii]|电脑|计算机'),
 'collage':('拼贴剪报',.94,1,[11,21,15],r'图片|拼起来|照片|素材|图文|几张|组合|几段',r'拼贴|拼图|剪报|剪纸|撕纸|剪贴|混搭|相册|拼接|折纸'),
 'archive':('档案索引',1.12,1,[19,26,5],r'案例|目录|印刷|资料|翻到|查一下|索引|章节|第.{1,3}章',r'档案|索引|文件|打字机|博物馆|文献|羊皮|资料|古籍|邮票'),
 'kinetic':('动感大字',.84,2,[9,27,20],r'开头|第一句|第一秒|停下来|先别|注意|千万|开场|三秒',r'大字|巨字|动态字体|动态文字|动感|粗野|动能|粗体|巨型|字体|字效'),
 'news':('快讯播报',.91,0,[23,0,12],r'复盘|后台|数据|播放量|发布|发现|趋势|反馈|没流量',r'快讯|新闻|播报|日报|报纸|仪表|数据|编辑部|经济|汇报|资讯|信号'),
 'magazine':('杂志封面',1.04,1,[22,8,19],r'这本书|书名|推荐|封面|产品|拿到手|外观|开箱',r'杂志|封面|海报|时尚|风尚|品牌|广告|奢华|丝绒|摄影棚'),
 'sticky':('缤纷便签',.94,2,[10,17,21],r'记下来|记住|痛点|提醒|收藏|重点|误区|笔记|别忘|注意事项',r'便签|便利贴|彩纸|黏土|粘土|软糖|玩具|糖果|粉彩|软萌|可爱|活泼|插画'),
 'route':('路线导览',1.01,0,[12,25,17],r'流程|先把|然后|接下来|最后|步骤|第一步|第二步|操作|从头',r'路线|时间轴|导览|地图|里程|节点|画布|连续运镜|滑轨|路径|流程|关系图'),
 'minimal':('极简留白',1.13,0,[13,28,22],r'简单|不用|日常|家里|清洁|除味|干净|新手|养猫|养狗',r'极简|留白|有机|简洁|柔光|自然|柔和|素雅|浅色|白色|素净|棉麻'),
 'compare':('双栏对照',1.06,0,[14,1,23],r'对比|区别|前后|左边|右边|对照|还是选|比一比|两种|不是.{0,8}而是',r'对比|双栏|对照|双屏|分屏|双色|对立|双面|判断'),
 'neon':('霓虹灯牌',.88,3,[27,29,6],r'账号|手机|小黄车|短视频|链接|点击|平台|挂车|上架',r'霓虹|赛博|发光|荧光|灯牌|激光|全息|夜色|酸性|未来|电光|渐变'),
 'sketch':('黑板粉笔',1.08,1,[25,3,26],r'讲解|教你|示范|这道题|给你讲|举个例子|画一下|标记|原理|演示',r'黑板|白板|手绘|画板|线稿|涂鸦|画报|铅笔|素描|蜡笔|粉笔|速写'),
}
BY_NAME={v[0]:k for k,v in LAYOUTS.items()}
FAMILY={'paper':'paper sticky archive collage sketch','comic':'comic stride sticky kinetic','canvas':'route compare blueprint sketch',
        'editorial':'news magazine swiss kinetic compare','interface':'terminal blueprint minimal neon','cinema':'film prism magazine',
        'technical':'blueprint','type':'kinetic','product':'minimal','craft':'collage','diagram':'sketch','stage':'magazine',
        'timeline':'route','collage':'collage','cover':'magazine','terminal':'terminal'}
NATIVE={'ledger':('#0c362e','#dcff62','#fffcef'),'prism':('#101724','#63f6ea','#effdff'),
        'paper':('#193c39','#ffe06a','#fff9e9'),'stride':('#332151','#ffc087','#fff9f1')}
EXTRA={
 'LOCAL-ROUTE':('route','#214939','#cc472a','#fcf8e8'), 'LOCAL-ARCHIVE':('archive','#41271e','#ce6428','#fff0cb'),
 'BATCH-CONSOLE':('terminal','#0f1c35','#6bdacd','#ecf3f8'), 'STUDIO-L06':('paper','#5e3620','#b05c27','#f9edd2'),
 'STUDIO-02':('sketch','#443125','#c73326','#fffadf')}
# Only catalog items with a concrete renderer equivalent are eligible. The variant
# stays associated with the effect, so a displayed motion name is not a random label.
MOTIONS={
 'wipe':['HAT9-FX-mask_up','SHOTCRAFT-LineCarryTransition','SHOTCRAFT-BlindsSlice'],
 'stamp':['HAT9-FX-stamp_press','HAT9-FX-stomp'],
 'scan':['HAT9-FX-scanline','SHOTCRAFT-ScanBracketSweep','SHOTCRAFT-ScanlineAnnotateFocus'],
 'line':['SHOTCRAFT-MarkerUnderlineTitle','HAT9-FX-scribble','SHOTCRAFT-StrokeSegmentBuild'],
 'track':['HAT9-FX-callout','SHOTCRAFT-DrawSvgTrace','HAT9-FX-write_on'],
 'pop':['SHOTCRAFT-AttentionBounce','HAT9-FX-burst','SHOTCRAFT-PopBurstConfirm'],
 'split':['SHOTCRAFT-BarnDoorSplit','SHOTCRAFT-ComicPanelSplit','HAT9-FX-pros_cons'],
 'type':['HAT9-FX-typewriter','SHOTCRAFT-DocumentTypewriterReveal','SHOTCRAFT-GlassPillDictationTyping'],
 'ring':['SHOTCRAFT-RadialWave','SHOTCRAFT-RadialRipplePhoneChips','SHOTCRAFT-ReticleLockOn'],
 'stack':['HAT9-FX-list_stack','SHOTCRAFT-CardStack','SHOTCRAFT-ListStackPress'],
 'frame':['SHOTCRAFT-BrandFrameSnap','HAT9-FX-hud_lock','SHOTCRAFT-NeonFrameForerun'],
 'bar':['HAT9-FX-chapter_bar','HAT9-FX-steps','SHOTCRAFT-BeatStepListThemeCycle']}


def adapt(metadata):
    configs={}
    for file in ('LibraryStyles.json','StyleDirections.json'):
        configs.update({x['id']:x for x in load(TEMPLATE/file).values()})
    styles={};groups={};effects={}
    by_id={sid:(k,i) for k,ids in MOTIONS.items() for i,sid in enumerate(ids)}
    for e in metadata['entries']:
        if not e.get('codexStyle'):continue
        sid=e['id'];name=e['name'];lib=e['library']
        if e['kind']=='effect' and sid in by_id:
            kind,variant=by_id[sid]
            effects[sid]=dict(id=sid,kind=kind,variant=variant,name=re.sub(r'^[A-Z]\d+\s*·?\s*','',name.split(' · ')[0]) or name[:12]);continue
        if e['kind']!='style':continue
        cfg=dict(configs.get(sid,{}))
        if sid in EXTRA:
            layout,ink,accent,bg=EXTRA[sid];cfg.update(ink=ink,color=accent,bg=bg,tone='light')
        else:
            fallback=FAMILY.get(cfg.get('family'),'minimal magazine').split()
            layout=next((k for k,v in LAYOUTS.items() if re.search(v[5],name)),None)
            if not layout:layout=fallback[number(sid,'layout')%len(fallback)]
        groups[lib]=metadata['groups'].get(lib,lib)
        row={k:e[k] for k in ('id','name','library','family','poster','preview','note') if k in e}
        row.update(layout=layout,layoutName=LAYOUTS[layout][0],_cfg=cfg)
        row['_tags']=' '.join([name,e.get('family',''),e.get('note','')[:70],*cfg.get('tags',[])])
        styles[sid]=row
    groups['book']='图书原生'
    for layout,(base,accent,paper) in NATIVE.items():
        sid='BOOK-'+layout.upper();name=LAYOUTS[layout][0]
        styles[sid]=dict(id=sid,library='book',family='图书原生',name=name,layout=layout,layoutName=name,note='图书竖屏原生版式',
                         _tags=name,_cfg=dict(bg=paper,color=accent,ink=base,texture='rules',tone='light'))
    return styles,effects,groups


def rgb(hexcode):
    if not isinstance(hexcode,str) or not re.fullmatch('#[0-9a-fA-F]{6}',hexcode):hexcode='#446688'
    return tuple(int(hexcode[i:i+2],16) for i in (1,3,5))

def lum(c):
    linear=[v/3294.6 if v<=10 else ((v/255+.055)/1.055)**2.4 for v in rgb(c)]
    return sum(v*w for v,w in zip(linear,(.2126,.7152,.0722)))

def shade(c,light,limit):
    values=rgb(c);goal=255 if light else 0
    for i in range(21):
        result='#%02x%02x%02x'%tuple(round(v+(goal-v)*i/20) for v in values)
        if (lum(result)>=limit if light else lum(result)<=limit):break
    return result

def palette(cfg):
    bg=cfg.get('bg');fg=cfg.get('ink');accent=cfg.get('color','#4eac7e')
    if lum(bg)>lum(fg):paper,ink=bg,fg
    else:paper,ink=fg,bg
    return dict(ink=shade(ink,False,.063),base=shade(ink,False,.086),paper=shade(paper,True,.86),
                pop=shade(accent,True,.60),line=shade(accent,False,.19),hot=shade(accent,True,.29))

def analyze(data):
    cues=data.get('captions') or [];text='，'.join(c.get('text','') for c in cues)
    cps=len(re.sub(r'[^\w]','',text))*data['fps']/max(1,data['frames'])
    scores={};hits={}
    for layout,spec in LAYOUTS.items():
        words=re.findall(spec[4],text,re.I);hits[layout]=list(dict.fromkeys(words))[:3]
        scores[layout]=min(len(set(words)),5)*4+min(len(words),9)*1.2+bool(re.search(spec[4],text[:45],re.I))*3
    # Topic-specific nouns beat common advertising phrases such as '链接' at the end.
    for key,rx in [('paper',r'第.{1,4}页.{0,8}表|选品表'),('blueprint','胸背带|尺码图'),('comic','猫抓板|抓沙发'),
                   ('prism','喷雾|特写|商品图'),('ledger','成本|进货价|差价'),('terminal','提示词|复制粘贴')]:
        if re.search(rx,text):scores[key]+=14
    scores['neon']*=.55
    return dict(scores=scores,hits=hits,cps=cps,text=text)

def choose(styles,job,p,pref,source,current,history):
    jid=job['id'];mode=pref['mode'];seed=number(jid,job.get('batchId',''));cps=p['cps']
    count=lambda key:Counter(r.get(key) for r in current)
    ids=count('styleId');layouts=count('layout');music=count('music');openings=count('opening')
    hstyle=Counter(r.get('styleId') for r in history);hlayout=Counter(r.get('layout') for r in history[:8]);hmusic=Counter(r.get('music') for r in history[:15])
    if mode=='follow':
        row=styles.get(source['styleId']) or next((s for s in styles.values() if s['layout']==source['layout']),None)
        if not row:raise ValueError('历史成片原版式不可用，请选择另一个工程。')
        layout=source['layout'];why='延续《'+source['title'][:48]+'》的版式与切镜节奏，按新配音重新配图。'
    elif mode=='pick':
        # First pass honors the user's selection order even if ASR finishes out of order.
        chosen=pref['ids'];slot=max(0,int(job.get('batchIndex') or 1)-1)
        if job.get('batchId'):row=styles[chosen[slot%len(chosen)]]
        else:row=styles[min(chosen,key=lambda sid:(hstyle[sid],-p['scores'][styles[sid]['layout']],number(seed,sid)))]
        layout=row['layout'];why='按指定列表轮换。' if len(chosen)>1 else '使用指定风格。'
    else:
        def rank(row):
            sid=row['id'];layout=row['layout'];random=number(seed,sid)/2**32
            fit=0
            if mode=='smart':
                fit=p['scores'][layout]+sum(1.5 for hits in p['hits'].values() for w in hits if w in row['_tags'])
                fit+=min(1.5,max(-1.5,(cps-4.5)*(1-LAYOUTS[layout][1])*9))
                if re.search(LAYOUTS[layout][5],row['name']):fit+=3.6
                if row['name'] in ('工程蓝图','漫画分镜页','真实照片＋标注','课堂笔记','AI 工具台','瑞士编辑'):fit+=2.4
                if row['library']=='book':fit-=2
            # Hard diversity within the batch; soft recency between batches.
            return (layouts[layout],ids[sid],hstyle[sid]>0,hlayout[layout]*2.3-fit-random*4.2,hstyle[sid])
        row=min(styles.values(),key=rank);layout=row['layout'];hits=p['hits'][layout]
        why=('全库随机，优先本批未用版式。' if mode=='random' else
             ('根据「'+'、'.join(hits)+'」' if hits else '结合本批已用版式')+'和每秒约 %.1f 字的语速编排。'%cps)
    sid=row['id'];cfg=row['_cfg'];spec=LAYOUTS[layout];base_seed=number(sid)
    # The layout and its visual language stay fixed for the film. The opening, score,
    # footage and micro-actions can change on subsequent passes of the same style.
    opening=min(range(8),key=lambda i:(openings[i],sum(x.get('opening')==i for x in history[:4]),number(seed,i,'open')))
    scores=[book_music.select(job,index=i) for i in range(book_music.THEME_COUNT)]
    def music_rank(i):
        score=scores[i];title=score['title']
        return (music[title],bool(source and source['music']==title),hmusic[title],i not in spec[3],
                abs(score['bpm']-min(130,max(84,106+(cps-4.5)*5+(1-spec[1])*75)))+number(seed,'bed',i)%17)
    idx=min(range(len(scores)),key=music_rank);score=scores[idx];pal=palette(cfg)
    if sid.startswith('BOOK-'):pal={}  # Native layouts keep their original hand-tuned palette.
    art=dict(styleId=sid,styleName=row['name'],seed=seed,opening=opening,typography=spec[2],motion=base_seed%8,
             gesture=cfg.get('motion') or ('trace','snap','print','slide')[base_seed%4],
             texture=cfg.get('texture') or ('dots','grid','rules','fiber')[base_seed%4],
             variant=(int(cfg.get('variant',0) or 0)+base_seed)%3,tone=cfg.get('tone','light'),
             accent=pal.get('pop','#fff176'),base=pal.get('base','#182738'),ink=pal.get('ink','#172235'),paper=pal.get('paper','#fffaf1'))
    if source:
        for k in ('texture','gesture','variant','typography','tone','motion','opening'):
            if k in source['art']:art[k]=source['art'][k]
    return dict(mode=mode,layout=layout,styleId=sid,styleName=row['name'],styleReason=why,opening=art['opening'],
                sourceJob=pref['sourceJob'],art=art,palette=pal,styleVariant=art['variant'],
                music=score['title'],musicIndex=idx,pace=round(max(.82,min(1.16,spec[1]+(4.5-cps)*.022)),3),
                rhythm=source['rhythm'] if source else [])


CUES={'hook':'wipe frame split stamp','book':'frame track stamp line','page':'line scan bar frame','focus':'track line frame scan',
      'ai':'type stack scan bar','phone':'ring pop track frame','review':'scan bar stack line',
      'footage':'frame wipe pop track','end':'ring track pop'}
GESTURE={'print':'stamp','trace':'track','snap':'pop','orbit':'ring','step':'bar','drift':'frame','fold':'split','wash':'wipe','scan':'scan','slide':'wipe'}

def direct_motion(plan,effects):
    art=plan['art'];seed=art['seed'];used=Counter();last=[];names=[];ids=[];fps=plan['fps']
    for i,s in enumerate(plan['scenes']):
        kind=s['kind'];text=s.get('text','');s.pop('motionCue',None)
        if s.get('proof') or not text or kind=='proof' or s['to']-s['from']<fps*.62:continue
        # Existing link arrows already draw their own ripple at the actual tip.
        if kind=='end' or s.get('mark')=='cross':continue
        options=CUES.get(kind,CUES['footage']).split()
        if s.get('explain'):options=['line','bar','frame']
        elif re.search('对比|区别|对照|左边|右边|两种',text):options=['split','line','frame']
        elif re.search('输入|写文案|复制|生成|提示词',text):options=['type','stack','scan']
        elif re.search('第一步|第二步|第三步|接下来|一栏|一列|清单',text):options=['bar','stack','line']
        elif re.search('测量|量一圈|尺寸|胸围|尺码|划线|重点|标记',text):options=['track','line','scan']
        elif kind=='end' or re.search('点击|点开|链接|按钮',text):options=['ring','track','pop']
        elif kind=='footage' and not s.get('mark') and i%3==2:continue
        if kind=='hook':options.insert(0,['wipe','stamp','frame','pop','split','scan','bar','ring'][art['opening']%8])
        if kind!='ai':options=[k for k in options if k!='type']
        if re.search('不|没|别|错|吗|？|收益|保证|赚钱|到手|佣金|成交|销量|订单|月入',text):
            options=[k for k in options if k!='stamp']
        prefer=GESTURE.get(art['gesture']);pool=[e for e in effects.values() if e['kind'] in options]
        if not pool:continue
        def rank(e):
            k=e['kind'];sid=e['id']
            return (k in last[-1:],used[sid],k in last[-3:],options.index(k)*.8-(k==prefer)*.6+number(seed,i,sid)%100/94)
        item=min(pool,key=rank);s['motionCue']=dict(item);used[item['id']]+=1;last.append(item['kind'])
        if item['id'] not in ids:ids.append(item['id']);names.append(item['name'])
    return dict(motionCount=sum(used.values()),motionNames=names,motionIds=ids)
