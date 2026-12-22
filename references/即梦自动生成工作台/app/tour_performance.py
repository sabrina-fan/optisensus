"""Sentence-level delivery derived from the exact script, without new dialogue."""
from balanced_segments import sentences,weighted_count

STYLES={
 'question':('好奇、亲切地抛出问题','眉眼舒展有回应，尾音按问句自然上扬，像亲切聊天，不严肃逼问，不为问句刻意笑'),
 'caution':('带亲和力地提醒，重点词短暂认真','面部保持放松，只在问题或误区的重点词上短暂加重，随即回到自然交流；不整句压低语气、不皱眉、不板脸训斥、不用命令口吻，不强行笑着提醒'),
 'reassure':('体谅并缓解顾虑','语气放软，有耐心地解释，眉眼放松，用目光和语气传达关心，不靠持续笑容'),
 'benefit':('带着分享感说清好处','重点词亮一点、语气有小幅上扬，表情随语义自然回应，不夸张兴奋、不每个好处都露齿笑'),
 'warm':('轻松分享喜欢的事','眼神温暖，像聊到自己喜欢的事，表情自然放松，不持续提起嘴角'),
 'invite':('诚恳温和地邀请','声调略明亮，用目光回应对方；“赶紧”“点击”等原词也不能喊成催促或命令，不规定每次邀请都笑'),
 'explain':('自然、松弛地解释具体信息','像平常分享经验，音高与长短句有起伏，重点名词轻加重，嘴角允许自然放平，句尾放松，不平调背稿、不用笑容贯穿整句'),
}

def category(text):
 if any(w in text for w in ('点击头像','点头像','直播间','来学习','进来学习','手把手','想干','感兴趣','欢迎')):return 'invite'
 if '不要看' in text and any(w in text for w in ('但是','只要','就可以')):return 'benefit'
 if any(w in text for w in ('不需要','不用你','不用自己','不担心','不用担心','放心','没有学历','没有门槛','也能干','新手','小白','没粉丝','没什么粉丝')):return 'reassure'
 if any(w in text for w in ('不要','别再','误区','浪费','注意','风险','不能','不是')):return 'caution'
 if any(w in text for w in ('可爱','喜欢','开心','毛孩子','休闲','享受','轻松')):return 'warm'
 if any(w in text for w in ('?','？','吗','为什么','有没有')):return 'question'
 if any(w in text for w in ('只要','只需','就可以','分钟','出单','到手','省','扶持','帮助','品质','质量','优势','关键','核心','重点','重要','结果','效率')):return 'benefit'
 return 'explain'

def focus(text,kind):
 words={'invite':('一步一步','手把手','学习','讲清楚'),
        'reassure':('不需要','不用','放心','也能','新手'),
        'caution':('浪费时间','没有结果','误区','注意'),
        'benefit':('20分钟','分钟','品质','质量','出单','扶持','关键','重要','帮助'),
        'warm':('可爱','毛孩子','喜欢','享受'),
        'question':('为什么','能吃苦','有没有')}.get(kind,())
 return next((w for w in words if w in text),'')

def plan(segment):
 parts=sentences(segment['text']);total=max(1,weighted_count(segment['text']));elapsed=0;rows=[]
 for i,text in enumerate(parts):
  kind=category(text);label,advice=STYLES[kind]
  end=segment['duration'] if i==len(parts)-1 else round(elapsed+segment['duration']*weighted_count(text)/total,2)
  turn=''
  for word in ('但是','不过','其实','所以'):
   at=text.find(word)
   if at>0:
    tail=text[at:];tail_kind=category(tail)
    if tail_kind!=kind:
     turn='在原句“'+word+'”的转折处，自然由'+label+'转为'+STYLES[tail_kind][0]+'，转折只换表达、不增加停顿或台词'
    break
  rows.append({'start':elapsed,'end':end,'text':text,'kind':kind,'label':label,'delivery':advice+('；'+turn if turn else ''),'focus':focus(text,kind)})
  elapsed=end
 # A smile is an occasional semantic response, not a baseline on every row.
 # Prefer one genuine warm moment; neutral or caution-only speech needs none.
 candidates=[i for i,r in enumerate(rows) if r['kind'] in ('warm','invite','benefit')]
 chosen=min(candidates,key=lambda i:({'warm':0,'invite':1,'benefit':2}[rows[i]['kind']],i)) if candidates else None
 for i,row in enumerate(rows):
  row['expression']='brief_smile' if i==chosen else 'relaxed'
  row['delivery']+=('；此处可顺着句意短暂露出一点微笑，随后收回到放松表情，不整句保持笑容、不新增笑声' if i==chosen else
                    '；自然表情随句意变化，嘴角可放平，不安排刻意微笑')
 return rows

def prompt(segment):
 rows=plan(segment)
 instructions=''.join(f'{i+1}. 原句“{r["text"]}”：{r["label"]}，{r["delivery"]}'+(f'，只轻重读原词“{r["focus"]}”' if r['focus'] else '')+'。' for i,r in enumerate(rows))
 return ('【逐句情绪与重音】以下只给原台词标注表达方式，不是追加台词，不重复朗读标注。'
         '默认放松、亲和地正常交流，嘴角可以自然放平，不全程微笑或傻笑。按内容先理解再说：提醒只在重点词短暂认真，解释自然有耐心，好处有分享感，邀请温暖亲切；一句内重点轻重变化自然发生，不每句都提高音量。'
         '情绪在相邻句间平滑过渡，不能整段用严肃命令腔，也不能从头到尾同一个笑容或同一个音高。'
         '说到具体名词和重点时眼神与轻微表情同步，只有标为可短暂微笑的合适语义处才可偶尔微扬嘴角，其后自然收回，不把逐句语气提示都演成笑容；这是可选反应，不是每段必须完成的动作。不强加笑声，不哈哈大笑，不用激动打断发音。'
         +instructions+'语速仍按本段可用时长完整说完，不为情绪长停、拖字、加词或漏词。')
