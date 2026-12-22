"""A calm closing clip carries the penultimate clip's planned support posture."""
import re

LABELS={'standing':'站拍','seated':'坐拍'}
SEATS={'saloon', 'living', 'lounge', 'cabin', 'terrace', 'study', 'deck', 'pool_seated', 'pool_edge', 'car_inside', 'bookstore', 'restaurant', 'view', 'upper', 'dining', 'cafe'}
FIXED={'car_inside':'seated','pool_seated':'seated','pool_inside':'standing','car_exit':'standing'}


def pair(task):
 rows=task.get('segments',[])
 return rows[-2:] if len(rows)>=2 and all(s.get('tour') for s in rows[-2:]) else []


def role(task,segment):
 rows=pair(task)
 if not rows:return ''
 return 'closing' if segment.get('index')==rows[1].get('index') else 'penultimate' if segment.get('index')==rows[0].get('index') else ''


def _pose_from_text(text,default='standing'):
 # Ignore negative instructions rather than treating "不离座" as standing up.
 cleaned=re.sub(r'(?:不要|不能|不|勿)[^，。；;]*','',text)
 cues=[(m.start(),'seated') for m in re.finditer(r'坐稳|坐着|坐拍|坐姿|坐下|坐在|坐正|原座位',cleaned)]
 cues += [(m.start(),'standing') for m in re.finditer(r'起身|站稳|站着|站拍|站姿|站直|慢走|走到|走两|走几|五六步',cleaned)]
 return max(cues)[1] if cues else default


def finish_pose(segment):
 data=segment['tour'];area=data['area'];chosen=data.get('ending_pose','auto')
 if chosen not in ('auto','standing','seated'):raise ValueError('收尾姿态无效')
 if chosen!='auto':return chosen
 if data.get('cut_policy')=='reframe' and data.get('shot_end_area'):
  end=data['shot_end_area']
  from tour_shot_route import frozen
  return FIXED.get(end,'seated' if frozen(segment) and end in ('pool_edge','dining','restaurant','cafe','view') else 'standing')
 if area in FIXED:return FIXED[area]
 if data.get('movement')=='walk':return 'standing'
 from tour_shot_route import frozen
 if frozen(segment):
  if area in ('dining','restaurant'):return 'seated'
  if data.get('movement')!='walk':return _pose_from_text(data.get('action',''))
 return 'standing'


def supports(data,pose):
 area=data['area']
 if area in FIXED:return FIXED[area]==pose
 return pose=='standing' or area in SEATS


def plan(task,segment):
 kind=role(task,segment)
 if not kind:return None
 previous,last=pair(task);pose=finish_pose(previous)
 return {'role':kind,'posture':pose,'label':LABELS[pose],
         'previous_index':previous['index'],'closing_index':last['index'],
         'compatible':supports(last['tour'],pose),
         'note':f'倒数第二段以{LABELS[pose]}自然收稳，结尾段从同类姿态开始并保持；可换场景，以自然表情和步伐收稳，不突然起坐或变换机位。'}


def validate(task):
 for segment in task.get('segments',[]):
  if segment.get('tour',{}).get('ending_pose','auto') not in ('auto','standing','seated'):raise ValueError('收尾姿态无效')
 rows=pair(task)
 if not rows or not role(task,rows[-1]):return
 previous,last=rows;pose=finish_pose(previous)
 end_data=previous['tour']|({'area':previous['tour']['shot_end_area']} if previous['tour'].get('cut_policy')=='reframe' and previous['tour'].get('shot_end_area') else {})
 if not supports(end_data,pose):raise ValueError('倒数第二段收尾姿态与当前场景支撑不符，请改选自动姿态或合适区域')
 if previous['tour'].get('movement')=='walk' and pose=='seated':raise ValueError('当前跨区走动路线以站稳结束；如需坐拍收尾，请改为有座位的区域内活动')
 if not supports(last['tour'],pose):raise ValueError(f'结尾需承接上一段的{LABELS[pose]}，当前结尾区域不适合；请换合适区域，或调整倒数第二段收尾姿态，不会强行加椅子或改变池内支撑')
 if last['tour'].get('movement')=='walk':raise ValueError('结尾保持上一段同类站坐姿态，暂不安排跨区长走动；请将最后一段改为留在本区域自然收尾')
 policy=last['tour'].get('cut_policy','continuous')
 if policy not in ('continuous','reframe'):raise ValueError('结尾需平缓承接并连续收束，请关闭最后一段的段内例外硬切')


def prepare_auto(task,preserve_cuts=False):
 """Only fresh automatic plans may select a compatible closing area."""
 import tour,tour_itinerary
 rows=pair(task)
 if not rows or not role(task,rows[-1]):return
 previous,last=rows;data=last['tour'];pose=finish_pose(previous)
 if not supports(data,pose):
  theme=data['theme'];areas=tour.THEMES[theme]['areas']
  candidate=next((a for a in areas if supports({'area':a[0]},pose)),None)
  if not candidate:
   # With no compatible support in the proposed theme, finish where the
   # presenter already is, rather than inventing seats in a work aisle.
   theme=previous['tour']['theme'];areas=tour.THEMES[theme]['areas']
   candidate=next(a for a in areas if a[0]==previous['tour']['area'])
  data.update(theme=theme,area=candidate[0],title=candidate[1],description=candidate[2],outfit_mode='base',outfit_custom='')
  import tour_locations
  if data['area'] in ('pool_inside','pool_seated','pool_edge'):data['outfit_mode']='pool_water'
  data['camera']='selfie' if data['area']=='pool_inside' else 'follow' if data['area']=='pool_edge' else tour_itinerary.camera(task,data)
 if not preserve_cuts:data.update(movement='stay',end_area='',cut_policy='continuous',cut_reason='')


def action(task,segment,area=None,closing_only=False):
 from tour_locations import action as walk_action
 data=segment['tour'];ending=plan(task,segment)
 posture=ending['posture'] if ending and (ending['role']=='closing' or not closing_only) else None
 return walk_action(area or data['area'],posture)


def prompt(task,segment):
 p=plan(task,segment)
 if not p:return ''
 common=('【最后两段动作衔接】'+p['note']+'场景可换，人物身体状态与动作幅度平缓承接；机位保持相近眼高、人物大小和视线方向，不能靠俯拍突变或突然放大脸来换景。'
         '地点改变后光线允许按现场暖光或白光自然变化，不要求跨不同房间锁死同一色温，但脸部与背景始终受同一现场光照影响，避免橙脸蓝背景和曝光跳闪。')
 if p['role']=='closing':
  editing=('结尾按已确认的两个构图，在整句结束后只硬切一次，两个镜头都保持同类站坐姿态并平缓收束' if segment['tour'].get('cut_policy')=='reframe' else '结尾优先采用一个连续镜头')
  return common+'【结尾段动作优先】'+action(task,segment)+'。'+editing+'，沿当前区域自然收尾，保持眼高平拍与同类姿态。'
 return common+'【倒数第二段末尾】按本段确认的活动自然发展，临近末句平缓收稳为'+p['label']+'；不要为了收尾在最后一秒突然起坐、跑动或大幅甩手。'
