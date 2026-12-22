"""Select a visual vocabulary for a film, then direct individual parts, not a fixed template."""
from collections import Counter
from pathlib import Path
import json, re, shutil
import book_styles as styles

# Anchors are the catalog swatches already used in Studio's portrait proof sheet.
# Repeated subjects move between related families and catalog variants first.
ANCHORS={'paper':'STUDIO-K05','prism':'STUDIO-08','comic':'OPUS-041','blueprint':'SHOWREEL-blueprint'}
AFFINITY={
 'ledger':'compare archive swiss route', 'prism':'paper film magazine minimal',
 'paper':'prism archive sketch sticky', 'stride':'comic sticky compare paper',
 'swiss':'compare news route minimal', 'comic':'sticky stride compare kinetic',
 'film':'prism archive magazine paper', 'blueprint':'prism route terminal sketch',
 'terminal':'blueprint swiss neon route', 'collage':'paper comic sticky magazine',
 'archive':'paper film minimal ledger', 'kinetic':'comic news swiss compare',
 'news':'swiss kinetic ledger terminal', 'magazine':'paper minimal film collage',
 'sticky':'comic paper stride collage', 'route':'blueprint compare swiss paper',
 'minimal':'magazine paper swiss prism', 'compare':'swiss ledger route stride',
 'neon':'terminal kinetic news prism', 'sketch':'paper sticky blueprint route'}
LABELS={key:row[0] for key,row in styles.LAYOUTS.items()}
ROLES=('hero','clean','explain','action','page','focus','cross','link','label','proof','insert')
DIRECTIONS={'hero':'开场花字','clean':'实拍留白','explain':'图解','action':'操作演示','page':'书页','focus':'取景合焦','cross':'否定标记','link':'链接引导','label':'书签','proof':'截图','insert':'原创图形'}


def reserve(job,data,current,history,catalog,seed):
    # A reservation survives the gap between model planning and the finished job report.
    # No source, caption or private library path is sent as catalog data.
    profile=styles.analyze(data);scores=profile['scores'].copy();text=profile['text']
    if re.search('不是.{0,9}也不是|可我卖的是|其实卖的是|卖的却是',text):scores['paper']+=15
    if re.search('我拿什么拍|拍什么|没.{0,4}怎么拍|看这张图',text):scores['prism']+=12
    if re.search('怎么量|量胸围|围度|尺寸怎么',text):scores['blueprint']+=10
    brief=(job.get('bookStyle') or {}).get('brief','')
    chosen=sorted((k for k,v in LABELS.items() if v in brief and not re.search('(?:不要|不用|避免|禁用)'+v,brief)),key=lambda k:brief.index(LABELS[k]))
    def home_of(q):return (q.get('artMix') or {}).get('home') or q.get('layout')
    running=Counter(map(home_of,current));recent=Counter(map(home_of,history[:10]))
    lead=max(scores,key=scores.get)
    # Share some of a strong cue with close relatives, rather than always jumping to an unrelated style.
    def rank(k):
        near=min(scores[lead]*.44,14) if k in AFFINITY[lead].split() else 0
        return min(32,scores[k])+near-24*running[k]-10*recent[k]+styles.number(seed,k)%33/10
    home=chosen[0] if chosen else max(LABELS,key=rank)
    pair_count=Counter((q.get('artMix') or {}).get('partner') for q in [*current,*history[:12]] if home_of(q)==home)
    partners=AFFINITY[home].split()
    if len(chosen)>1:partners=[chosen[1]]
    elif any(pair_count[k]==0 for k in partners):partners=[k for k in partners if pair_count[k]==0]
    partners.sort(key=lambda k:(pair_count[k],-scores[k],styles.number(seed,k)))
    used=Counter((q.get('artMix') or {}).get('swatch') or q.get('styleId') for q in [*current,*history[:14]])
    options=[row for row in catalog.values() if row['layout']==home]
    swatch=min(options,key=lambda r:(used[r['id']],r['id']!=ANCHORS.get(home),styles.number(seed,r['id']))) if options else None
    cfg=swatch['_cfg'] if swatch else {};sid=swatch['id'] if swatch else 'BOOK-'+home.upper()
    # The four original designs have their own tuned color sets if no gallery is mounted.
    if not cfg and home in ANCHORS:
        for file in ('LibraryStyles.json','StyleDirections.json'):
            cfg=next((v for v in styles.load(styles.TEMPLATE/file).values() if v.get('id')==ANCHORS[home]),{})
            if cfg:sid=cfg['id'];break
    pal=styles.palette(cfg) if cfg and not sid.startswith('BOOK-') else {}
    variant=styles.number(seed,'variant')%3
    gesture=cfg.get('motion') or ('snap','trace','step','slide')[styles.number(sid)%4]
    texture=cfg.get('texture') or ('dots','grid','rules','fiber')[styles.number(sid)%4]
    return dict(home=home,partner=partners[0],partners=partners,swatch=sid,palette=pal,variant=variant,
                art=dict(styleId=sid,styleName=LABELS[home],texture=texture,gesture=gesture,typography=styles.LAYOUTS[home][2],
                         variant=variant,opening=styles.number(seed,'intro')%8),
                recent=[[home_of(q),(q.get('artMix') or {}).get('partner'),(q.get('artMix') or {}).get('sequence','')[:72]]
                        for q in [*current,*history[:8]] if q.get('artMix')][:12])


def select_partner(ws,job,requested):
    """Resolve the model's choice atomically, before composing artwork and foley."""
    jid=job['id'];batch=job.get('batchId') or jid;bid=job['bookId']
    with ws.lock:
        mix=job['bookDirection']['artMix'];pool=mix['partners'];occupied=Counter()
        reserved=ws.book_styles.reserved
        for other,row in reserved.items():
            if other==jid or row['bid']!=bid or row['batch']!=batch:continue
            taken=row['direction'].get('artMix') or {}
            if taken.get('home')==mix['home']:occupied[taken.get('partner')]+=1
        for other,done in ws.jobs.items():
            if other==jid or other in reserved or done.get('bookId')!=bid or done.get('batchId')!=batch:continue
            if not done.get('final') or done.get('taskDeletedAt') or done['final'] in (done.get('historyDeleted') or {}):continue
            taken=(done.get('directReport') or {}).get('artMix') or {}
            if taken.get('home')==mix['home']:occupied[taken.get('partner')]+=1
        # A specifically requested pair has a single candidate and always wins.
        best=min(pool,key=lambda k:(occupied[k],k!=requested,k!=mix['partner']))
        mix['partner']=best
        return best


def build(plan,direction):
    mix=direction['artMix'];scenes=plan['scenes'];cues=plan.get('captions',[]);last_panel=-4
    plan.update(designVersion=6,mix={k:mix[k] for k in ('home','partner','swatch','variant','art','palette')})
    first=next((c for c in cues if c.get('text') and c['to']-c['from']>=18 and 2<=len(c['text'])<=16 and c['from']<65),None)
    for i,s in enumerate(scenes):
        k=s['kind'];n=s['to']-s['from'];text=s.get('text','');at=0
        eligible=first and s['from']<=first['from']<s['to'] and first['to']<=s['to']+1
        if s.get('proof'):role='proof'
        elif s['mediaType']=='page':role='page'
        elif s.get('cta')=='link':role='link';at=s.get('linkOffset',0)
        elif eligible and i<=1 and text:
            role='hero';at=first['from']-s['from'];s['headline']=True
        elif not text or n<17:role='clean'
        elif s.get('explain') and n>=32:role='explain';last_panel=i
        elif k in ('ai','phone','review') and n>=30 and i-last_panel>=2:role='action';last_panel=i
        elif re.search('不是猫粮|不是狗粮|不卖猫粮|不会拍|不会剪|别这么',text):role='cross'
        elif re.search('猫猫狗狗|拍摄|镜头|看这张图|取景|拍什么|你看我视频|商品特写|定格',text):role='focus'
        elif k=='book' and re.search('书名|这本书叫|书叫|推荐给',text):role='label'
        else:role='clean'
        if role=='hero':hold=min(n-at,first['to']-first['from'])
        elif role in ('focus','cross','label'):hold=min(n,44)
        else:hold=n-at
        s['mix']=dict(role=role,at=at,hold=hold,layout=mix['home'],caption='home',choices=[role])
        if role in ('focus','label','clean','cross') and text and n>=22 and not s.get('cta'):
            options=s['mix']['choices'];options.extend(['clean','insert'])
            if re.search('特写|拍摄|镜头|拍|看|照片|图|视频|合焦|展示',text):options.append('focus')
            if k=='book' and not s.get('page') and s.get('keyword'):options.append('label')
            s['mix']['choices']=list(dict.fromkeys(options))
        if role=='action':s['mix']['choices'].append('clean')
    # Keep captions as time-bound siblings of Shot so replacing a video never destroys the spoken words.
    for c in cues:
        i=next((j for j,s in enumerate(scenes) if s['from']<=c['from']<s['to']),0)
        c['shot']=i;c['hero']=bool(c is first and scenes[i]['mix']['role']=='hero')
    if first and first.get('hero'):plan['mix']['headline']=first['text']


def brief(plan,direction):
    m=direction['artMix'];home=m['home']
    return {'主排版':[home,LABELS[home]],'辅助版式候选':{k:LABELS[k] for k in m['partners']},
            '本片统一配色':m['palette'],'本批和近期已用组合':m['recent'],'开场可断句原文':plan['mix'].get('headline','')}


def merge(plan,direction,item):
    m=plan['mix'];scenes=plan['scenes'];base=direction['artMix'];home=base['home']
    partner=item.get('partner');partner=partner if partner in base['partners'] else base['partners'][0]
    m['partner']=partner
    split=item.get('heroBreak');text=m.get('headline','');m['heroBreak']=0
    if type(split)==int and 1<split<len(text)-1 and not (text[split-1].isascii() and text[split].isascii()):
        m['heroBreak']=split
    for word in ('宠物短视频','猫抓板','胸背带','商品图','一件代发','好东西','AI宠物经济','左下角','第100页'):
        j=text.find(word)
        if j>=0 and j<m['heroBreak']<j+len(word):m['heroBreak']=j if j>=2 and len(text)-j>=2 else 0
    updates={o.get('scene'):o for o in item.get('shots',[]) if isinstance(o,dict) and type(o.get('scene'))==int}
    prior='';last_insert=-4;last_on=-4
    for i,s in enumerate(scenes):
        info=s['mix'];choice=updates.get(i,{});role=info['role'];desired=choice.get('role');n=s['to']-s['from']
        if desired in info['choices']:role=desired
        if role=='insert':
            # A small original drawing may follow a demonstration, provided the viewer gets
            # a clear view of the footage between them. Preserve the author's local clock.
            if i-last_insert<3 or 'insert' not in item['code']:role='clean'
            elif prior in ('explain','action'):
                previous=scenes[i-1]['mix'];stop=previous['hold']
                gap=round(.56*plan.get('fps',30));start=choice.get('at',0)
                start=min(round(.4*n),n-20,max(start,0)) if type(start)==int else 0
                room=s['from']-scenes[i-1]['from']-previous['at']+start-gap
                if room<32 or n<32:role='clean'
                else:previous['hold']=min(stop,room)
            if role=='insert':last_insert=i
        if role in ('label','focus','cross','action') and (prior==role or i-last_on<2):role='clean'
        if role in ('action','insert','explain'):last_on=i
        if role in ('clean','proof','page','hero','link'):
            at=info['at'] if role in ('link','hero') else 0;hold=info['hold'] if role=='hero' else n-at
        else:
            minimum=min(n,32 if role in ('explain','action') else 20)
            at=choice.get('at',0);at=max(0,min(at if type(at)==int else 0,n-minimum,round(n*.4)))
            requested=choice.get('hold',0)
            hold=max(minimum,min(n-at,requested if type(requested)==int and requested>0 else n-at))
            if role in ('focus','cross','label'):hold=min(hold,49)
        # A continuous PDF never switches palette or repeats its entrance midway through a sentence.
        layout=partner if choice.get('style')=='partner' and role not in ('hero','proof','link','clean') else home
        if role=='page' and i and scenes[i-1].get('page')==s.get('page'):layout=scenes[i-1]['mix']['layout']
        cap=choice.get('caption','home')
        if cap not in ('plain','home','partner'):cap='home'
        if role in ('clean','label') and cap!='partner' and (prior in ('hero','explain','action') or (s.get('kind')=='book' and not choice)):cap='plain'
        if role=='page' and i and s.get('pageClock'):cap=scenes[i-1]['mix']['caption']
        if role=='hero':cap='home'
        info.update(role=role,layout=layout,at=at,hold=hold,caption=cap)
        prior=role
    # Ensure a real, legible partner contribution even if the model omitted one. Use a local accent
    # only when it fits, rather than disturbing the primary reveal or the official illustration.
    body=[s for s in scenes if s['mix']['role'] not in ('hero','proof','link') and s.get('text')]
    if len(body)>=2 and not any((s['mix']['role'] not in ('insert','clean') and s['mix']['layout']==partner) or s['mix']['caption']=='partner' for s in body):
        s=next((s for s in body if s['mix']['role'] in ('focus','label','insert','page')),body[-1]);s['mix']['caption']='partner'
    for c in plan['captions']:
        q=scenes[c['shot']]['mix'];c['treatment']='home' if c.get('hero') else q['caption']
        # A headline can be followed by a second cue in the same continuous shot.
        if not c.get('hero') and q['role']=='hero':c['treatment']='plain'
    used=any(s['mix']['layout']==partner and s['mix']['role'] in ('action','explain','focus','label','page') for s in scenes) or any(c['treatment']=='partner' for c in plan['captions'])
    seq=' '.join(s['mix']['role']+('+' if s['mix']['layout']==partner or s['mix']['caption']=='partner' else '') for s in scenes)
    m['sequence']=seq
    return dict(home=home,partner=partner,swatch=m['swatch'],sequence=seq[:260],
                layouts=[LABELS[home]]+([LABELS[partner]] if used else []),roles=[DIRECTIONS[k] for k in dict.fromkeys(s['mix']['role'] for s in scenes)])


def install(plan,source):
    """Each instance imports its own small theme. No mutable global state during parallel rendering."""
    folder=styles.TEMPLATE; m=plan['mix']
    for slot in ('home','partner'):
        target=source/slot;target.mkdir(exist_ok=True)
        theme={'design':m[slot],'title':plan['title'],'styleVariant':m['variant'],'stylePalette':m['palette'],'art':m['art'],'heroBreak':m['heroBreak']}
        (target/'plan.json').write_text(json.dumps(theme,ensure_ascii=False),encoding='utf8')
        for part in ('family','hero','look','overlays','effects','explain','actions','paper'):
            path=folder/('book-auto-'+part+'.tsx');shutil.copyfile(path,target/path.name)
        shutil.copyfile(folder/'book-mix-parts.tsx',target/'index.tsx')
