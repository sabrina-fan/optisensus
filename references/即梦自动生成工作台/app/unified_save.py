"""Validate an entire editor snapshot before replacing the saved task once."""
import copy,hashlib,json,math,time,uuid
from difflib import SequenceMatcher
import core,appearance,tour,tour_continuity,tour_ending,tour_pacing

PLAN_KEYS=('theme','area','notes','camera','outfit_mode','outfit_custom','movement','end_area',
 'cut_policy','cut_reason','shot_end_area','ending_pose')
PLAN_DEFAULTS={'notes':'','camera':'follow','outfit_mode':'base','outfit_custom':'','movement':'stay','end_area':'',
 'cut_policy':'continuous','cut_reason':'','shot_end_area':'','ending_pose':'auto'}


def revision(task):
 keys=('id','round_key','updated','script','name','assets','wardrobe','scene','shooting_mode','speed','budget',
       'duration_source','expected_seconds','production_mode','tour_settings','segments','spent','status')
 return hashlib.sha256(json.dumps({k:task.get(k) for k in keys},ensure_ascii=False,sort_keys=True).encode()).hexdigest()

def plan_row(row):return {k:row.get(k,PLAN_DEFAULTS.get(k,'')) for k in PLAN_KEYS}

def source_indices(old_segments,segments):
 if len(old_segments)==len(segments):return list(range(len(segments)))
 old_text=''.join(s['text'] for s in old_segments);text=''.join(s['text'] for s in segments)
 blocks=SequenceMatcher(None,old_text,text,autojunk=False).get_matching_blocks()
 sources=[];offset=0
 for segment in segments:
  end=offset+len(segment['text']);position=None
  for block in blocks:
   start=max(offset,block.b)
   if start<min(end,block.b+block.size):position=block.a+start-block.b;break
  if position is None:sources.append(None)
  else:
   old_offset=0
   for i,old in enumerate(old_segments):
    old_offset+=len(old['text'])
    if position<old_offset:sources.append(i);break
  offset=end
 return sources

def segments_from(rows):
 if not isinstance(rows,list) or not 1<=len(rows)<=200:raise ValueError('分段数量须为1—200段')
 result=[]
 for i,row in enumerate(rows):
  text=str(row.get('text',''));seconds=float(row.get('duration',0))
  if not text.strip() or not math.isfinite(seconds) or not seconds.is_integer() or not 5<=seconds<=30:
   raise ValueError(f'第{i+1}段须有台词，时长为5—30整秒')
  result.append({'index':i+1,'text':text,'duration':int(seconds),'status':'draft','file':None,'cost':0})
 return result

def apply_prompt_edits(task, edits, previous=None):
 from prompt_budget import validate
 from tour_shot_route import frozen

 segments=task['segments']
 if previous is None:previous=segments
 if not isinstance(edits,list) or len(edits)>len(previous):raise ValueError('提示词分段数据无效')
 targets={s['index']:s for s in segments}
 resized=len(previous)!=len(segments)
 by_text={}
 if resized:
  for segment in segments:by_text.setdefault(segment['text'],[]).append(segment)
 seen=set()
 changed=False
 for edit in edits:
  if not isinstance(edit,dict):raise ValueError('提示词分段数据无效')
  index=edit.get('index');text=edit.get('text')
  if type(index) is not int or not 1<=index<=len(previous) or index in seen or not isinstance(text,str):
   raise ValueError('提示词编号或内容无效')
  seen.add(index)
  if resized:
   old_text=previous[index-1]['text']
   matches=by_text.get(old_text,[])
   if len(matches)!=1 or sum(s['text']==old_text for s in previous)!=1:
    if not text.strip():continue
    raise ValueError(f'重新分段后无法定位第{index}段的提示词。请先保存提示词，或先恢复该段自动提示词再重新分段。')
   segment=matches[0]
  else:
   segment=targets[index]
  if segment['status'] in ('submitted','submitting','uncertain'):
   raise ValueError(f'第{index}段正在等待已提交结果，取回结果后可修改提示词重做')
  text=text.replace('\r\n','\n').replace('\r','\n').strip()
  if text==segment.get('prompt_override',''):continue
  if text:
   validate(text)
   segment['prompt_override']=text
  else:
   segment.pop('prompt_override',None)
  if not frozen(segment):segment['prompt']=core.prompt_for(task,segment)
  changed=True
 return changed


def prepare(original,body):
 if appearance.locked(original) or any(s.get('cost') or s.get('submitted_at') or s.get('record_key') for s in original['segments']):
  raise ValueError('本轮已有生成或提交记录，请先在当前任务重新制作；原视频和记录会保留')
 t=copy.deepcopy(original);old_segments=copy.deepcopy(t['segments']);old_cfg=tour.config(t)
 t.update(appearance.values(t,body))
 for key in ('name','script'):t[key]=str(body.get(key,t[key]))
 if len(t['script'])>50000:raise ValueError('文案最多50000字')
 if not t['name'].strip() or len(t['name'])>80:raise ValueError('任务名称须为1—80字')
 t['budget']=int(body.get('budget',t['budget']));t['speed']=float(body.get('speed',t['speed']))
 if t['budget']<1 or not math.isfinite(t['speed']) or not 2<=t['speed']<=9:raise ValueError('积分预算须大于0，语速须为2—9字/秒')
 from transcription import options
 t['transcribe_model'],t['transcribe_keywords']=options(body.get('transcribe_model',t.get('transcribe_model','medium')),body.get('transcribe_keywords',t.get('transcribe_keywords','')))
 t['duration_source']=body.get('duration_source',t.get('duration_source','auto'))
 t['expected_seconds']=body.get('expected_seconds',t.get('expected_seconds'))
 if t['duration_source'] not in ('auto','text','benchmark'):raise ValueError('时长来源无效')
 if t['expected_seconds'] not in (None,'',0):
  seconds=float(t['expected_seconds'])
  if not math.isfinite(seconds) or not 0<seconds<=6000:raise ValueError('预计总时长须大于0且不超过6000秒')
 provided=segments_from(body['segments']) if body.get('segments') else None
 changed_segments=provided is not None and [(s['text'],s['duration']) for s in provided]!=[(s['text'],s['duration']) for s in old_segments]
 changed_script=t['script']!=original['script']
 if changed_segments:
  joined=''.join(s['text'] for s in provided)
  if changed_script and t['script']!=joined:raise ValueError('整篇文案和分段台词同时修改且内容不同，请先将两处文案核对一致；本次未保存，所有编辑仍保留')
  t['script']=joined;t['segments']=provided
 timing_changed=any(t.get(k)!=original.get(k) for k in ('speed','duration_source','expected_seconds'))
 if t['duration_source'] in ('auto','benchmark') and t.get('assets',{}).get('benchmark') and not t.get('benchmark_duration'):
  timing_changed=True
 replanned=not changed_segments and (changed_script or timing_changed or not old_segments)
 if replanned:
  if t['script'].strip():core.plan_task(t)
  else:
   if old_segments:raise ValueError('当前已有分段，不能通过清空整篇文案覆盖；原内容已保留')
   t['segments']=[];t.pop('timing',None)
 elif not changed_segments:t['segments']=copy.deepcopy(old_segments)
 new_cfg=tour.config(t)
 fresh_theme=(t.get('production_mode')!=original.get('production_mode') or new_cfg['theme']!=old_cfg['theme'])
 incoming=body.get('tour_plan')
 if incoming is not None and (not isinstance(incoming,list) or len(incoming)!=len(old_segments)):
  raise ValueError('分镜与当前分段不一致，请刷新并恢复编辑草稿后重试')
 if tour.enabled(t) and t['segments']:
  # New themes receive fresh defaults. Otherwise map the existing scene plan
  # to new speech segments, without randomizing unchanged scene choices.
  planned=[];sources=source_indices(old_segments,t['segments']);defaults=None;manual_continuous=set()
  rebalance=(original.get('tour_plan_version',0)<tour.VERSION or new_cfg['shot_pacing']!=old_cfg['shot_pacing']
             or replanned or changed_segments)
  for i,s in enumerate(t['segments']):
   source=sources[i]
   row=None
   if source is not None and old_segments[source].get('tour'):
    old=old_segments[source]['tour'];submitted=incoming[source] if incoming is not None else old
    # Global theme changes replace the previous theme's hidden form rows.
    # Browser defaults in dependent selects do not make those rows an
    # intentional manual request to keep a factory inside a cruise plan.
    allowed=new_cfg['route']=='auto' or submitted.get('theme',old.get('theme'))==new_cfg['theme']
    if not fresh_theme and allowed:
     row=copy.deepcopy(submitted)
     if incoming is not None:
      old_cut=(old.get('cut_policy','continuous'),old.get('shot_end_area',''))
      new_cut=(row.get('cut_policy','continuous'),row.get('shot_end_area',''))
      if new_cut!=old_cut:
       if row.get('cut_reason')==tour_pacing.AUTO_CUT_REASON:row['cut_reason']=''
       if new_cut[0]=='continuous':manual_continuous.add(s['index'])
     if rebalance and row.get('cut_reason')==tour_pacing.AUTO_CUT_REASON and len(tour_pacing.partition(s['text'],2,s['duration']))!=2:
      row.update(cut_policy='continuous',shot_end_area='',cut_reason='')
     if new_cfg['camera']!=old_cfg['camera'] and row.get('camera')==old.get('camera'):
      row['camera']=new_cfg['camera']
   if row is None:
    if defaults is None:
     defaults=copy.deepcopy(t);tour.decorate(defaults)
    row=copy.deepcopy(defaults['segments'][i]['tour'])
   planned.append(row)
  if not fresh_theme and not replanned and not changed_segments and incoming is None and new_cfg==old_cfg:
   # Legacy saves can omit the plan; keep the selected locations and routes.
   for s,old in zip(t['segments'],old_segments):s['tour']=copy.deepcopy(old['tour'])
  else:
   tour.update_plan(t,planned)
  if rebalance:tour_pacing.apply_default(t,manual_continuous)
  tour_ending.validate(t)
  for s in t['segments']:
   s['tour']['action']=tour_ending.action(t,s)
   tour_continuity.validate(s);s['tour']['shots']=tour.shot_rows(t,s,None)
  t['tour_plan_version']=tour.VERSION
 elif not tour.enabled(t):
  for s in t['segments']:s.pop('tour',None)
 if changed_segments:core.carry_prompt_edits(old_segments,t['segments'])
 edits=body.get('prompt_edits',[])
 apply_prompt_edits(t,edits,old_segments)
 if replanned or changed_segments:
  before=[s['text'] for s in old_segments]
  after=[s['text'] for s in t['segments']]
  edited={row['index'] for row in edits}
  for i,old in enumerate(old_segments):
   if not old.get('prompt_override') or old['index'] in edited:continue
   same_part=(before[i]==after[i] if len(before)==len(after)
              else before.count(before[i])==after.count(before[i])==1)
   if not same_part:
    raise ValueError(f'第{old["index"]}段的台词分配已变化。请同时更新该段自定义提示词，或点“恢复自动提示词”后再保存。')
 for s in t['segments']:
  s['speech_rate']=round(core.weighted_count(s['text'])/s['duration'],2);s['prompt']=core.prompt_for(t,s)
 if changed_segments:
  total=sum(s['duration'] for s in t['segments'])
  t['timing']={'source':'手动分段，分镜保持','total_seconds':total,'segments':len(t['segments']),'speech_rate':round(core.weighted_count(t['script'])/total,2)}
 t.pop('preflight',None);t['status']='draft'
 return t

def save(original,body):
 if body.get('base_revision') and body['base_revision']!=revision(original):
  raise ValueError('此任务已在其他窗口更新，请先刷新并核对编辑草稿；本次未覆盖已保存内容')
 if body.get('prompt_only') is True:
  updated=copy.deepcopy(original)
  if not apply_prompt_edits(updated,body.get('prompt_edits',[])):return original
  updated.pop('preflight',None)
 else:
  updated=prepare(original,body)
 backup=core.task_dir(original['id'])/('统一保存前备份-'+time.strftime('%Y%m%d-%H%M%S')+'-'+uuid.uuid4().hex[:6]+'.json')
 backup.write_text(json.dumps(original,ensure_ascii=False,indent=2),encoding='utf8')
 core.save_task(updated)
 return updated
