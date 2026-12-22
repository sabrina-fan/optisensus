"""Remove exact repeated boilerplate without shortening dialogue or shot plans."""
import re
MAX_PROMPT_CHARS=15000
# Leave room for rich-editor reference tokens, including optional assets.
TEXT_BUDGET=14500

def units(text):
 start=0;quotes=[]
 pairs={'“':'”','「':'」','『':'』'}
 for i,char in enumerate(text):
  if char in pairs:quotes.append(pairs[char])
  elif quotes and char==quotes[-1]:quotes.pop()
  if char in '。；\n' and not quotes:
   yield text[start:i+1];start=i+1
 if start<len(text):yield text[start:]

def compact(text,protected=()):
 # Protect source dialogue, custom actions/notes and selected outfits verbatim,
 # even when a user intentionally reuses wording from a generated rule.
 saved=[]
 for value in sorted(set(v for v in protected if isinstance(v,str) and v),key=len,reverse=True):
  if value not in text:continue
  token='\ue000STUDIO_PROTECTED_'+str(len(saved))+'\ue001'
  if token in text:raise ValueError('提示词包含保留标记，请修改该标记文字')
  saved.append((token,value));text=text.replace(value,token)
 from prompt_wording import shorten
 text=shorten(text)
 text=_deduplicate(text)
 for token,value in reversed(saved):text=text.replace(token,value)
 return text

def _deduplicate(text):
 if len(text)<=10000:return text
 # The exact shot timetable and all its spoken lines stay byte-for-byte.
 marker=re.search(r'全片约\d+个完整镜头',text)
 prefix,suffix=(text[:marker.start()],text[marker.start():]) if marker else (text,'')
 seen=set();result=[]
 for unit in units(prefix):
  key=unit.strip()
  # Unique and custom sentences are never summarized or truncated.
  if len(key)<16 or key not in seen:result.append(unit)
  seen.add(key)
 return ''.join(result)+suffix

def validate(text):
 # Count UTF-16 code units as well, since the website is a JavaScript app.
 count=max(len(text),len(text.encode('utf-16-le'))//2)
 if count>TEXT_BUDGET:
  raise ValueError(f'提示词仍有{count}字符，超过安全提交长度{TEXT_BUDGET}（即梦上限15000）；请精简自定义内容，台词和镜头未截断，未上传或扣积分')
 return count
