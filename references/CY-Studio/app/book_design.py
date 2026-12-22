"""Choose a repeatable visual treatment and score once per book project."""
import hashlib
import re
import book_music

LOOKS = ('ledger','prism','paper','stride')
NAMES = ('成本小票','摄影取景器','手写批注','问答气泡')
# Batch slots, rather than scheduling order, reserve a different layout in each group.
# Rotating whole groups prevents every new batch from opening with the same treatment.

# Only use text already cleared for the picture. An explicit storyboard wins.
# Never cover an on-camera book, a selected page, or an uploaded dashboard.
def diagram(scene, context):
    text=scene.get('text') or ''
    if (scene['kind']!='footage' or not text or not scene.get('video') or scene.get('page') or scene.get('proof')
        or (scene.get('foleyVisual') or {}).get('category') in ('cover','flip','book','scratch')
        or scene['to']-scene['from']<35):return None
    if re.search('胸背带|狗狗|小狗',context) or (re.search('鞋带|软尺|直尺',text) and re.search('狗|胸围|尺码图',context)):
        if '鞋带' in text and re.search('量|比|围|软尺|长度',context):return ['没有软尺怎么办？',['用鞋带做记号'],'lace',0]
        if '直尺' in text and re.search('长度|量|比',text):return ['怎么读出长度？',['把标记对齐刻度'],'ruler',0]
        if '胸围' in text and re.search('量|一圈|位置',text):return ['量哪里？',['先核对商品尺码图'],'dog',0]
    if '差价' in text and '利润' in context and re.search('进货价|售价|成本',context):return ['差价等于利润吗？',['售价 − 进货价','再核对其他成本'],'list',1]
    if re.search('运费|退货|平台费',text) and re.search('成本|差价|费用|扣除',context):
        rows=[s for s in ('运费','平台费','退货','包装费','手续费') if s in context][:3]
        if len(rows)>=2:return ['核对费用',rows,'list',next((i for i,s in enumerate(rows) if s in text),0)]
    if re.search('商品图|原图|商品照片',text) and re.search('拍|上传|生成|制作',context):
        words=[s for s in ['商品原图','拍摄场景','标题位置','商品外观','镜头移动'] if re.search({'商品原图':'原图|商品图|商品照片','拍摄场景':'场景|背景','标题位置':'标题|留白','商品外观':'外观|变形|形状','镜头移动':'推近|移动'}[s],context)]
        if len(words)>=2:return ['检查画面',words[:3],'list',0]
    if re.search('评论|留言',text) and re.search('整理|归类|问题|合并',context):
        return ['评论里看什么？',['找出反复出现的问题','对照商品资料核实'],'list',0]
    return None

def stage(plan):
    """Plan neutral graphics before choosing footage for their backgrounds."""
    rows=plan['scenes'];used=set();last=-5
    # A spoken page number may come one beat after “翻到”. Keep the physical
    # book on screen until the cited page, instead of flashing a guessed spread.
    for prior,following in zip(rows,rows[1:]):
        if (prior['kind']=='page' and not prior.get('pageNumber') and following.get('pageNumber')
                and prior.get('text','').endswith(('翻到','翻开'))):
            prior.update(kind='book',effect='flip')
    intro='，'.join(s.get('text','') for s in rows[:3])
    if rows and rows[0]['kind']=='hook' and '胸背带' in intro and re.search('鞋带|软尺|胸围|量尺寸',intro):
        rows[0]['subject']='dog'
    for i,s in enumerate(rows):
        if s.get('explain'):
            used.add(s['explain'][0]);last=i;continue
        if i-last<3 or s['kind']!='footage' or s.get('proof') or s.get('pageNumber') or s['to']-s['from']<35:continue
        # Hidden numbers can guide the choice of illustration, but none of the
        # spoken strings are ever interpolated into the on-screen graphics.
        t=s.get('speechText') or s['text']
        context='，'.join(r.get('speechText') or r['text'] for r in rows[max(i-2,0):i+3]);spec=None
        if '胸背带' in t and re.search('鞋带|量一圈|胸围|软尺',context):
            spec=['胸背带怎么量？',['先对照商品尺码图'],'dog',0]
        elif re.search('商品图|照片|场景图|豆包|图片有了',t) and re.search('拍|生成|传给|发了什么|猫窝|镜头',context):
            spec=['怎么从图片开始？',['先选商品原图','再写场景和动作'],'list',0]
        elif re.search('左上角|标题位置|留白',t) and '标题' in context:
            spec=['构图检查',['主体的位置','给标题留出空间'],'list',1]
        elif re.search('形状|喷头|跟原图一样',t) and '原图' in context and '颜色' in context:
            spec=['对照原图检查',['形状','颜色','喷头' if '喷头' in context else '细节'],'list',1]
        elif re.search('镜头.*推|慢慢抬头|尾巴动',t) and '镜头' in context and re.search('推近|跟前推|慢慢推',context):
            spec=['分开写动作',['主体怎么动','镜头怎么推近'],'list',1]
        elif re.search('厂家给你|进货价|差价',t) and re.search('一单|卖|售价',context):
            spec=['差价怎么算？',['先看售价','再扣进货价'],'list',1]
        elif re.search('开店|代发',t) and '厂家' in context and re.search('快递|发货',context):
            spec=['一件代发' if '一件代发' in context else '自己开店',['谁负责寄快递？','谁来对接顾客？'],'list',0]
        elif '结算' in t and re.search('佣金|分佣',context):
            spec=['对照结算规则',['先看分佣条件','以实际结算为准'],'list',1]
        elif '图文' in context and '短视频' in context and '口播' in context and re.search('同一份素材|三种稿|口播怎么',t):
            spec=['一份素材怎么用？',['图文','短视频','口播稿'],'list',2]
        elif re.search('量一圈|量胸围|胸围|胸脯',t) and re.search('狗狗|小狗|胸背带',context):
            spec=['胸围量哪里？',['对照商品尺码图'],'dog',0]
        if not spec:spec=diagram(dict(s,text=t,video=True),context)
        if spec and spec[0] not in used:
            s['explain']=spec;last=i;used.add(spec[0])

def assign(job,plan,data,*,index=None):
    direction=job.get('bookDirection') if index is None else None
    if direction:
        import book_styles
        look=direction['layout'];spec=book_music.select(job,index=direction['musicIndex'])
        plan.update(design=look,designName=book_styles.LAYOUTS[look][0],designVersion=3,musicSpec=spec,
                    stylePalette=direction['palette'],styleId=direction['styleId'],styleVariant=direction['styleVariant'],
                    art=direction['art'],styleMode=direction['mode'],sourceJob=direction['sourceJob'])
    else:
        seed = int.from_bytes(hashlib.sha256(str(job.get('batchId') or job.get('id') or plan['seed']).encode()).digest()[:4], 'little')
        if index is None:
            if job.get('batchId') and job.get('batchIndex'):
                slot=max(0,int(job['batchIndex'])-1)
                index=4*(slot//4)+(slot+seed)%4
            else:
                text=' '.join(s.get('text','') for s in plan['scenes'])
                rules=('进货价|运费|差价|算成本|利润|代发','商品图|喷雾|镜头|取景|图片生成','选品表|第100页|这张表|这张表格|批注','胸围|量一圈|尺码|胸背带|鞋带')
                scores=[len(re.findall(r,text)) for r in rules]
                index=scores.index(max(scores)) if max(scores) else seed%4
        look=LOOKS[index%4]
        spec=book_music.select(job,index=index)
        plan.update(design=look,designName=NAMES[index%4],designVersion=2,musicSpec=spec)
    data['musicSpec']=spec
    rendered=set();last_diagram=-5
    for i,s in enumerate(plan['scenes']):
        s['design']=look
        s['ordinal']=i
        if i==0 and direction:
            cap=(plan.get('captions') or [{}])[0]
            s['headline']=bool(s['kind']=='hook' and cap and cap['from']<14 and cap['to']-cap['from']>19 and 1<len(cap.get('text',''))<=15)
        if s.get('kind')=='end':
            when=next((cap['from'] for cap in plan.get('captions',[]) if cap['to']>s['from'] and cap['from']<s['to'] and re.search(r'左下角|点(?:击|开|一下)?下方|下方的?(?:商品|购物)?链接|小黄车',cap.get('text',''))),s['from'])
            s['linkOffset']=max(0,min(when-s['from'],s['to']-s['from']-19))
        # Keep the camera locked through repeated focuses on one printed page.
        prev=plan['scenes'][i-1] if i else {}
        if s.get('page') and s.get('page')==prev.get('page'):
            s['pageClock']=prev.get('pageClock',0)+prev['to']-prev['from']
        else:s['pageClock']=0
        if not s.get('explain') and i-last_diagram>=3 and not any(row.get('explain') for row in plan['scenes'][i+1:i+3]):
            context='，'.join(row.get('text','') for row in plan['scenes'][max(i-2,0):i+3])
            spec=diagram(s,context)
            if spec and spec[0] not in rendered:s['explain']=spec
        if s.get('explain'):
            last_diagram=i;rendered.add(s['explain'][0])
        if s.get('video') and not s.get('explain') and s['kind'] in ('footage','book'):
            # Only add artwork if the words actually refer to a visible action.
            text=s.get('text','')
            if s.get('cta')=='store':s['mark']='store'
            elif re.search('不是猫粮|不是狗粮|不会拍|不会剪',text):s['mark']='cross'
            elif re.search('拍摄|镜头|猫猫狗狗|拍给|第一句|拍成视频|怎么拍|定格',text):s['mark']='viewfinder'
            elif re.search('这本书|这本AI|书名|拿到书',text) and s['kind']=='book':s['mark']='book'
            elif re.search('主页橱窗|进我的主页',text):s['mark']='store'
            elif s['effect'] in ('push','swipe','snap','focus') and (i%4==1 or s['effect']=='snap') and s.get('keyword') and len(s['keyword'])<=8:
                s['mark']='note'
    return look
