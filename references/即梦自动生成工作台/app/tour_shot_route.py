"""Meaningful scene progression between complete shots, within one generation."""

# Preferences are nearby, usable areas of the same real location, not arbitrary
# luxury backgrounds. Remaining ordinary areas fall back to the walking graph.
PAIRS={
 'villa':{'living':['kitchen','terrace','study'],'kitchen':['terrace','living'],'entry':['living','study'],'terrace':['garden','living'],'garden':['terrace'],'pool':['garden','terrace'],'study':['living','terrace'],'golf':['study'],'billiards':['living'],'pool_inside':['pool_edge','pool_seated'],'pool_seated':['pool_edge'],'pool_edge':['pool_seated']},
 'factory':{'entrance':['production','sample'],'production':['inspection','packing'],'inspection':['display','packing'],'display':['sample','packing'],'packing':['loading','display'],'materials':['sample','production'],'sample':['display','production'],'loading':['packing','display']},
 'yacht':{'saloon':['deck','dining'],'deck':['bow','upper'],'upper':['deck','bow'],'bow':['deck','marina'],'marina':['deck','saloon'],'dining':['saloon','deck']},
 'cruise':{'lobby':['lounge','promenade'],'lounge':['promenade','dining'],'promenade':['sunset','lounge'],'cabin':['lounge','promenade'],'sunset':['lounge','promenade'],'dining':['lounge','promenade']},
 'coast':{'car_inside':['boardwalk','car_exit'],'car_exit':['boardwalk','garden'],'boardwalk':['beach','garden','cafe'],'beach':['garden','boardwalk'],'cafe':['boardwalk','view'],'marina':['boardwalk','view'],'garden':['boardwalk','beach'],'view':['cafe','boardwalk']},
 'city':{'street':['park','cafe'],'park':['riverside','cafe'],'riverside':['park','cafe'],'cafe':['park','riverside'],'bookstore':['cafe','park'],'market':['park','cafe'],'restaurant':['park','cafe'],'parking':['park','riverside']},
}
WATER={'pool_inside','pool_seated','pool_edge'}


def options(theme,area,outfit=None):
 import tour,tour_locations,tour_route
 areas={a[0]:a for a in tour.THEMES[theme]['areas']}
 ids=PAIRS.get(theme,{}).get(area,[])
 fallback=tour_route.destinations(theme,area)
 candidates=list(dict.fromkeys([*ids,*fallback]))
 return [key for key in candidates if key in areas and key!=area
         and ((area in WATER)==(key in WATER))
         and key!='car_inside'
         and (outfit is None or outfit in tour_locations.allowed_outfits(theme,key))]


def destination(task,segment):
 data=segment.get('tour',{})
 return data.get('shot_end_area','') if data.get('cut_policy')=='reframe' else ''


def choose(task,segment):
 import tour,tour_ending
 data=segment['tour'];theme=data['theme']
 ids=options(theme,data['area'],data.get('outfit_mode','base'))
 if tour_ending.role(task,segment)=='closing':
  pose=tour_ending.plan(task,segment)['posture']
  ids=[key for key in ids if tour_ending.supports({'area':key},pose)]
 return ids[0] if ids else ''


def validate(task,segment):
 import tour,tour_ending
 data=segment['tour'];end=destination(task,segment)
 if not end:return
 if end not in options(data['theme'],data['area'],data.get('outfit_mode','base')):raise ValueError('第二镜区域不适合起点、服装或实际场地，请重新选择；不在镜头内变装、入水或离开安全区域')
 if data.get('movement')=='walk':raise ValueError('请在连续步行路线与两镜头换区域之间选择一种，避免同时出现冲突路线')
 ending=tour_ending.plan(task,segment)
 if ending and ending['role']=='closing' and not tour_ending.supports({'area':end},ending['posture']):raise ValueError('结尾第二镜区域须支持前一段同类站坐姿态')


def plan(task,segment):
 import tour,tour_ending
 data=segment['tour'];end=destination(task,segment)
 if not end:return None
 areas={a[0]:a for a in tour.THEMES[data['theme']]['areas']}
 target=areas[end]
 ending=tour_ending.plan(task,segment)
 pose=ending['posture'] if ending and ending['role']=='closing' else tour_ending.FIXED.get(end,'standing')
 return {'theme':data['theme'],'start':data['area'],'end':end,'title':target[1],'description':target[2],'posture':pose,'label':tour_ending.LABELS[pose]}


def views(task,segment):
 p=plan(task,segment)
 if not p:return None
 data=segment['tour']
 return {'before':'从'+data['title']+'直接以人物为主体、眼高平拍。',
         'after':'硬切后直接从'+p['title']+'开始，以人物为主体平拍，原区域已经离开画面。'}


def prompt(task,segment):
 import tour_camera,tour_itinerary
 p=plan(task,segment)
 if not p:return ''
 second_camera=tour_itinerary.camera(task,segment['tour']|{'area':p['end']})
 return (f'【本段两镜头场景推进】第一镜在{segment["tour"]["title"]}，第二镜必须已经来到{p["title"]}，后景主体、空间功能与人物实际位置明显变化。'
         '两镜头之间在完整句子后硬切，只省略两处之间的路程；每一个镜头内部动作连贯，跨切点不要求姿态像素对齐，不生成瞬移过程。'
         '起点的车内限制、固定支撑和环境声只适用于第一镜，不能把它们锁死到第二镜；第二镜遵守该处真实支撑与设施。'
         '第二镜机位：'+tour_camera.prompt(second_camera,p['end'])+'。'
         '两个镜头沿用同一人物、服装、音色、天气和同一场地的合理布局，不改变脸型、发型或车型，不添加文案和素材均未提及的产品。'
         '在可步行区域自然走路口播，镜头始终对准人物；两镜都不加环境空镜或道具演示。')


def environment(task,segment):
 import tour_locations,tour_sound
 p=plan(task,segment)
 if not p:return ''
 data=segment['tour']
 return ('【逐镜现场环境】第一镜仅适用：'+tour_locations.environment(p['theme'],data['area'])+
         '。第二镜仅适用：'+tour_locations.environment(p['theme'],p['end'])+
         '。硬切后环境声按第二镜位置自然变化，底声清楚可辨但低于人声，人物同一音色连续讲述。第二镜现场声：'+tour_sound.setting(p['theme'],p['end'])+'。')


def frozen(segment):
 return bool(segment.get('file') or segment.get('cost') or segment.get('submitted_at') or segment.get('record_key') or segment.get('status') in ('submitted','submitting','uncertain'))


def optimize_pending(task):
 """Return a validated copy; submitted prompts, credits and files stay exact."""
 import copy,tour,tour_ending,tour_continuity,tour_pacing,core
 if not tour.enabled(task):raise ValueError('此功能用于场景带看模式')
 updated=copy.deepcopy(task);pending=[s for s in updated['segments'] if not frozen(s)]
 if not pending:raise ValueError('没有未生成的片段；已付费片段请预览后再决定是否重新制作')
 for segment in pending:
  data=segment['tour']
  current=next(a for a in tour.THEMES[data['theme']]['areas'] if a[0]==data['area'])
  data.update(title=current[1],description=current[2])
  if data.get('cut_policy')=='reframe' and not data.get('shot_end_area'):
   data['shot_end_area']=choose(updated,segment)
   if not data['shot_end_area']:data.update(cut_policy='continuous')
 # Only the unpaid closing may be adjusted to the previous shot's final pose.
 if updated['segments'][-1] in pending:tour_ending.prepare_auto(updated,preserve_cuts=True)
 tour_pacing.apply_default(updated)
 if updated['segments'][-1] in pending:
  tour_ending.prepare_auto(updated,preserve_cuts=True)
  last=updated['segments'][-1]
  if last['tour'].get('cut_policy')=='reframe' and not last['tour'].get('shot_end_area'):
   last['tour']['shot_end_area']=choose(updated,last)
   if not last['tour']['shot_end_area']:last['tour'].update(cut_policy='continuous')
 tour_ending.validate(updated)
 for segment in pending:
  validate(updated,segment);tour_continuity.validate(segment)
  segment['tour']['action']=tour_ending.action(updated,segment)
  segment['tour']['shots']=tour_continuity.shots(updated,segment)
  segment['prompt']=core.prompt_for(updated,segment)
 updated.pop('preflight',None);updated['tour_plan_version']=tour.VERSION
 tour_ending.validate(updated)
 assert all(old==new for old,new in zip(task['segments'],updated['segments']) if frozen(old))
 assert updated['spent']==task['spent']
 return updated
