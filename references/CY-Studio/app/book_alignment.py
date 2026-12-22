"""Local monotone alignment of a matching script to the recorded word timeline."""
import re,unicodedata
from difflib import SequenceMatcher
import planner


def clean_words(words):
    # Some recognizers emit one repeated, full-width punctuation substitute in an entire run.
    noisy=sum(str(w['text']).strip()=='４' for w in words)>=5
    if not noisy:return words
    result=[]
    for i,w in enumerate(words):
        if w['text'].strip()=='４' and i and i+1<len(words) and not re.search(r'[\d第]$',words[i-1]['text']) and not re.match(r'[\d页次个件张幅笔款年月秒分时天公斤块万千百]',words[i+1]['text']):
            if result:result[-1]={**result[-1],'boundary':True}
        else:result.append(w)
    return result


def key(text):
    return ''.join(c for c in unicodedata.normalize('NFKC',planner.simplified(text)).lower() if c.isalnum())


def align(words,script,frames,fps=30):
    if not script or not words:return None
    ref=planner.simplified(script).strip();text=key(ref)
    if len(text)>12000 or len(text)<4:return None
    heard=[];timing=[];closed=set()
    for w in clean_words(words):
        s=key(w['text']);begin=w['start']*fps;end=w['end']*fps
        for j,ch in enumerate(s):
            heard.append(ch);timing.append((begin+(end-begin)*j/len(s),begin+(end-begin)*(j+1)/len(s)))
        if w.get('boundary'):closed.add(len(heard))
    heard=''.join(heard)
    if not heard or not .66<=len(text)/len(heard)<=1.50:return None
    sm=SequenceMatcher(None,heard,text,autojunk=len(text)>3500)
    if sm.ratio()<.73:return None
    bounds=[None]*(len(text)+1);bounds[0]=0
    for mode,x,y,a,b in sm.get_opcodes():
        if mode!='equal':
            if max(b-a,y-x)>14 or ((not (y-x) or not (b-a)) and max(b-a,y-x)>5):return None
            if any(ch.isdigit() for ch in text[a:b]) and any(ch.isdigit() for ch in heard[x:y]) and text[a:b]!=heard[x:y]:return None
            # Never substitute different financial or page numbers supplied as Chinese digits.
            if re.fullmatch(r'[零一二三四五六七八九十百千万]+',text[a:b]) and re.fullmatch(r'[零一二三四五六七八九十百千万]+',heard[x:y]):return None
        if b>a:
            for i in range(a,b+1):bounds[i]=x+round((y-x)*(i-a)/(b-a))
    bounds[-1]=len(heard)
    if any(v is None for v in bounds):return None
    pos=[];breaks=set();hard=set();i=0
    for j,ch in enumerate(ref):
        piece=key(ch)
        if piece:pos.extend([j]*len(piece));i+=len(piece)
        elif ch in '，、,：:；;。！？!?\n':
            breaks.add(i)
            if ch in '；;。！？!?\n':hard.add(i)
    if len(pos)!=len(text):return None
    pos.append(len(ref));end=len(text);parts=[];start=0
    while start<end:
        choices=[]
        for j in range(start+1,min(start+17,end)+1):
            k=bounds[j];l=bounds[start]
            if k<=l:continue
            length=j-start;span=timing[k-1][1]-timing[l][0];gap=(timing[k][0]-timing[k-1][1])/fps if k<len(heard) else 0
            value= -abs(length-10)*1.28- max(0,length-14)*6
            if j in breaks:value+=16
            if j in hard or k in closed:value+=6
            if gap>.12:value+=4
            if span<.55*fps:value-=30
            if j==end:value+=35
            if 0<end-j<4:value-=25
            if j<end and j not in breaks:
                if any(text[j-k:j-k+len(term)]==term for term in ('ai宠物经济','宠物经济','一件代发','猫抓板','胸背带','尺码表','除味喷雾','deepseek','不敢选','左下角','商品链接') for k in range(1,len(term)) if j>=k):value-=65
                if text[j]=='第':value+=8
                if text[j:].startswith('又不敢'):value+=12
                if text[j] in '章节页万块元钱单儿吗呀的了呢' or text[j-1] in '第这把让和给在跟拿那':value-=27
                if re.match(r'[a-z0-9]',text[j-1]) and re.match(r'[a-z0-9]',text[j]):value-=65
                if re.search(r'第[一二三四五六七八九十百0-9]*$',text[start:j]):value-=50
                if text[j:].startswith(('你看','告诉','自己','手机','看看','这本','我给','怎么','假如','通过','一单','多少','开通','以后','还有','视频','我是','发给','你要','就点击','左下角','放到','卖出','让它','咱们','一个','一般','厂家','什么','开始','家里','买了','问题','商家','通常','亲看','看完','已经','能不能','下班','这条','当时','拿到','实际','怎么办','有没有','缺什么','对应','往前','后面','深度','一千')):value+=6
            choices.append((value,j))
            if j in hard and length>=5:break
            if j in breaks and length>=10:break
        if not choices:return None
        j=max(choices)[1];l=bounds[start];k=bounds[j];a=max(0,round(timing[l][0]));b=min(frames,max(a+1,round(timing[k-1][1])))
        label=ref[pos[start]:pos[j]].strip('，。？！：；、,.;:!? \n\t\r').replace(' ','').replace('\n','').replace('\r','').replace('《','').replace('》','')
        if a>=frames or not label:return None
        if parts and (a<=parts[-1]['from'] or b-a<6):
            parts[-1]['text']+=label;parts[-1]['to']=max(parts[-1]['to'],b)
        else:
            if parts:parts[-1]['to']=min(a,parts[-1]['to']+min(4,max(0,a-parts[-1]['to'])))
            parts.append({'from':a,'to':b,'text':label})
        start=j
    return parts if parts and key(''.join(c['text'] for c in parts))==text else None



def prepare_words(words,title):
    """Repair domain terms even if the recognizer split them across raw words."""
    words=clean_words(words)
    if '宠物' not in title:return words
    # Preserve original word times on disk. Collapsing a repaired term into a single
    # token here also prevents a caption boundary inside a book name or product.
    terms={'AI重物经济':'AI宠物经济','AI寵物經濟':'AI宠物经济','重物经济':'宠物经济','厨位喷雾':'除味喷雾',
           '厨味喷雾':'除味喷雾','极梦':'即梦','一间待发':'一件代发','带货全线':'带货权限',
           '商品受后':'商品售后','主业出窗':'主页橱窗','主页出窗':'主页橱窗','开出窗':'开橱窗','主业在出窗':'主页在橱窗',
           '全彩硬刷':'全彩印刷','图片家文字':'图片加文字','实操步走':'实操步骤','商品念接':'商品链接',
           '齿马表':'尺码表','齿码表':'尺码表','齿码图':'尺码图','齿马':'尺码','软齿':'软尺','植池':'直尺',
           '评论区捷途':'评论区截图','用金到手':'佣金到手','带货用金':'带货佣金','钱用金':'钱佣金','有用金':'有佣金',
           '多少用金':'多少佣金','十二金能穿':'十二斤能穿','实万播放':'十万播放','实万人看':'十万人看',
           'DEEPSICK':'DeepSeek','DipSeek':'DeepSeek','猫我旁边':'猫窝旁边','杀发扶手':'沙发扶手',
           '猫脑层':'猫挠成','摸爪子':'磨爪子','详情也哦':'详情页哦','拿到输就翻':'拿到书就翻','图温怎么发':'图文怎么发',
           '卖的东西让AI':'卖的东西让AI','接上食物喷头':'接上实物喷头','做代货':'做带货','点击左下角':'点击左下角',
           '一单能接':'一单能结','归到一块儿':'归到一块儿','直尺上一笔':'直尺上一比','狗狗两一圈':'狗狗量一圈',
           '往植池上一笔':'往直尺上一比','两出来多少':'量出来多少','找跟鞋带':'找根鞋带','能接十块':'能结十块',
           '实操指南':'实操指南','一件代发':'一件代发','AI宠物经济':'AI宠物经济','除味喷雾':'除味喷雾','猫抓板':'猫抓板',
           '胸背带':'胸背带','DeepSeek':'DeepSeek','尺码表':'尺码表','下班後':'下班后','全彩印刷':'全彩印刷'}
    terms={k.lower():v for k,v in terms.items()}
    pieces=[re.sub(r'\s+','',planner.simplified(w['text'])) for w in words]
    out=[];i=0
    while i<len(words):
        raw='';best=None
        for j in range(i,min(i+11,len(words))):
            if j>i and words[j]['start']-words[j-1]['end']>.4:break
            raw+=pieces[j].strip('，。、：,！？!?;；.').lower()
            if len(raw)>14:break
            if raw in terms:best=(j,terms[raw])
            if pieces[j].endswith(tuple('，。、：,！？!?;；.')):break
        if best:
            j,text=best
            out.append({**words[j],'text':text,'start':words[i]['start']});i=j+1
        else:
            out.append(words[i]);i+=1
    return out
