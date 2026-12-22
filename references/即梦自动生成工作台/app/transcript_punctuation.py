"""Offline semantic punctuation for ASR, with raw text and replay evidence retained."""
import re
from balanced_segments import sentences,weighted_count

DEPENDENT=re.compile(r'^(?:如果|假如|假设|只要|虽然|即使|即便|当|比如|例如|包括|无论|不管|你不要说)|一旦|(?:的时候|的话|等等这些问题|对吧|是吧|是不是)$')
NEW_IDEA=re.compile(r'^(?:很多人|现在(?:你|我|我们|都|就|点击)|你每天|你想(?:知道|了解)|所以|总之|另外|接下来|那这是|这就是|其实|最后|点头像)')
COMPLETE=re.compile(r'(?:就可以了|就行了|就行|就够了|就对了|没问题|不用担心|不需要担心|很难|到手真不少|没有门槛|没有什么门槛|没有问题|打底|了|吧|的时代啊)$')
CONTINUATION=re.compile(r'^(?:因为|但是|而且|并且|以及|又不|更不|也不|也要|也别|不仅|才|否则|就会|那就|才能|的时候|的话)')

def _missing_marks(original,rows=()):
 """Use a language model for missing punctuation, never a task-specific word list."""
 from punctuation_model import insertions
 edits={};start=0
 for match in list(re.finditer(r'[。！？!?]|\n',original))+[None]:
  end=match.end() if match else len(original)
  block=original[start:end]
  if weighted_count(block) and not re.search(r'[,，;；:：。！？!?﹔﹕]',block):
   predicted=insertions(block)
   if predicted:edits.update({start+p:mark for p,mark in predicted.items()})
  start=end
 return edits

def _insert_missing(report):
 original=report['text'];inserts=_missing_marks(original,report.get('segments',[]))
 if not inserts:
  if weighted_count(original)>=15 and not re.search(r'[,，。！？!?]',original):
   report['punctuation_warning']='识别原稿没有标点，未找到可靠断句位置；请回听后补充句号再分段。'
   for row in report.get('segments',[]):
    row['needs_review']=True
    reason='原稿缺少标点，需回听确认完整句子'
    if reason not in row.setdefault('reasons',[]):row['reasons'].append(reason)
   report['review_count']=sum(bool(r.get('needs_review')) for r in report.get('segments',[]))
  return report
 result='';offset=0;changes=[]
 for row in report['segments']:
  text=row['text'];end=offset+len(text)
  # Inserts at a row boundary belong to the preceding row for replay.
  row_positions=[p for p in inserts if offset<p<=end or p==offset==0]
  if row_positions:
   row.setdefault('before_punctuation',text);pieces=[]
   for local,ch in enumerate(text):
    if offset+local in row_positions:pieces.append(inserts[offset+local])
    pieces.append(ch)
   if end in row_positions:pieces.append(inserts[end])
   row['text']=''.join(pieces);row['needs_review']=True
   reason='已辅助补逗号和句号，请回听确认断句'
   if reason not in row.setdefault('reasons',[]):row['reasons'].append(reason)
   changes.extend({'position':p,'from':'','to':inserts[p],'start':row.get('start',0),'end':row.get('end',0),'reason':'本地中文断句模型候选，需回听确认'} for p in row_positions)
  result+=row['text'];offset=end
 report.setdefault('before_punctuation',original)
 report['text']=result;report['punctuation_changes']=report.get('punctuation_changes',[])+changes
 report['review_count']=sum(bool(r.get('needs_review')) for r in report['segments'])
 report['note']=report.get('note','')+'原稿缺少标点，已用本地中文断句模型辅助补标点；仅改变标点，不纠改字词，标记处请回听确认。'
 return report

def restore(report,speed=5,limit=30,resegment=False):
 rows=report.get('segments',[])
 original=report['text']
 if ''.join(row['text'] for row in rows)!=original:return report
 if re.search('[\ufffd﹔﹕]',original):
  report['punctuation_warning']='原稿含乱码或异常标点，未继续叠加符号；请重新识别或回听后校正原稿。'
  return report
 if resegment:
  from punctuation_model import model_path
  path=model_path()
  if path is not None and path.is_file():
   # ASR punctuation can follow decoder windows rather than complete ideas.
   # This mode is used only for fresh recognition, never manual script edits.
   removed=[];offset=0
   report.setdefault('before_punctuation',original)
   for row in rows:
    text=row['text'];row.setdefault('before_punctuation',text)
    for m in re.finditer('[,，。！？!?；;：:、]',text):
     removed.append({'position':offset+m.start(),'from':m.group(),'to':'','start':row.get('start',0),'end':row.get('end',0),'reason':'重新按完整语义整理识别标点'})
    row['text']=re.sub('[,，。！？!?；;：:、]','',text);offset+=len(text)
   report['punctuation_changes']=report.get('punctuation_changes',[])+removed
   report['text']=''.join(row['text'] for row in rows)
 report=_insert_missing(report);original=report['text']
 if resegment:return report
 capacity=float(speed)*limit
 positions=[];offset=0
 for sentence in sentences(original):
  if weighted_count(sentence)<=capacity:
   offset+=len(sentence);continue
  # A model's short decoding chunks are not complete sentences. Consider
  # only commas and require linguistic evidence on both sides.
  clause_start=0;pending_start=0
  for match in re.finditer('[,，]',sentence):
   clause=sentence[clause_start:match.start()].strip();clause_start=match.end()
   following=sentence[match.end():].lstrip()
   pending=sentence[pending_start:match.start()]
   if not clause or not following or DEPENDENT.search(clause) or CONTINUATION.match(following):continue
   if re.match(r'^(?:你|您)(?:想|要想)(?:知道|了解)',pending.strip()):continue
   next_clause=re.split('[,，。！？!?]',following,maxsplit=1)[0]
   # A complete-sounding ending alone is insufficient inside a list or
   # condition. Require a new independent idea as well.
   completed=bool(COMPLETE.search(clause))
   new_idea=bool(NEW_IDEA.match(next_clause))
   if weighted_count(pending)>=12 and ((completed and weighted_count(next_clause)>=5) or (new_idea and weighted_count(clause)>=8)):
    positions.append(offset+match.start());pending_start=match.end()
  offset+=len(sentence)
 if not positions:return report
 changed=list(original)
 for position in positions:changed[position]='。'
 result=''.join(changed)
 edits=[];start=0
 for row in rows:
  end=start+len(row['text']);row_changes=[p for p in positions if start<=p<end]
  if row_changes:
   row.setdefault('before_punctuation',row['text'])
   row['text']=result[start:end];row['needs_review']=True
   reason='已辅助补句号，请回听确认断句'
   if reason not in row['reasons']:row['reasons'].append(reason)
   for position in row_changes:edits.append({'position':position,'from':original[position],'to':'。','start':row['start'],'end':row['end']})
  start=end
 report.setdefault('before_punctuation',original)
 report['text']=result;report['punctuation_changes']=report.get('punctuation_changes',[])+edits
 report['review_count']=sum(bool(row.get('needs_review')) for row in rows)
 report['note']=report.get('note','')+'已对过长的连续逗号文案辅助补句号，标记处请回听确认；原始文字和时间点保留。'
 return report
