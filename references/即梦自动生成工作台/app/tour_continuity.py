"""Continuous takes with visible development, and explicitly justified cuts."""
import math
from balanced_segments import weighted_count


def route_areas(segment):
 import tour_route
 data=segment.get('tour',{})
 if data.get('movement')!='walk':return [data.get('area')]
 info=tour_route.profile(data['theme'],data['area'],data.get('end_area'))
 return [p for p in info['path'] if p!='@passage'] if info else [data['area']]


def validate(segment):
 data=segment['tour'];policy=data.get('cut_policy','continuous')
 if policy not in ('continuous','multi_area','long_action','reframe'):raise ValueError('片段连贯方式无效')
 reason=data.get('cut_reason','')
 if not isinstance(reason,str) or len(reason)>300:raise ValueError('省略过程说明最多300字')
 if policy=='multi_area' and len(route_areas(segment))<3:
  raise ValueError('只有本段路线包含三个及以上实际区域时才允许多区域硬切；两个区域请连续拍摄')
 if policy=='long_action' and not reason.strip():raise ValueError('请说明需要省略的较长路程，不为改变构图随意硬切')
 if policy!='continuous' and segment['duration']<12:raise ValueError('本段太短，请连续拍摄；例外硬切两侧需留足完整句子和镜头时间')
 if policy=='reframe':
  from tour_pacing import partition
  if len(partition(segment['text'],2,segment['duration']))!=2:raise ValueError('本段需要至少两个完整句子，且每个镜头至少6秒，才能安排一次硬切')
 return policy


def shot_count(segment):
 return 2 if segment.get('tour',{}).get('cut_policy','continuous')!='continuous' else 1


def cut_views(task,segment):
 import tour,tour_shot_route
 data=segment['tour']
 progressing=tour_shot_route.views(task,segment)
 if progressing:return progressing
 destination=route_areas(segment)[-1]
 area=next(a for a in tour.THEMES[tour.segment_theme(task,segment)]['areas'] if a[0]==destination)
 return {'before':'从'+data['title']+'直接取人物眼高构图。',
         'after':'从'+area[1]+'的实际可达位置重新开始，背景随人物实际位置自然改变。'}


def shots(task,segment):
 import tour_pacing,tour_ending,tour_camera,tour_shot_route,tour_itinerary
 data=segment['tour'];policy=validate(segment)
 groups=tour_pacing.partition(segment['text'],shot_count(segment),segment['duration'])
 result=[];elapsed=0;total=weighted_count(segment['text'])
 views=cut_views(task,segment)
 for i,text in enumerate(groups):
  end=segment['duration'] if i==len(groups)-1 else round(elapsed+segment['duration']*weighted_count(text)/max(1,total),2)
  description='本镜内手持平拍，人物连续口播，不插入特写或反打'
  if data.get('movement')=='walk':description+='；沿已确认路线连续走动，保持真实位置与物件状态，不回到起点'
  if len(groups)>1:
   if policy=='reframe':
    description=('按确认的第一构图连续自然交流，完整说完当前最后一句并收稳动作' if i==0 else '前一句最后一个字完整说完后硬切，第一帧已是确认的第二构图；从下一整句继续，人物身份、服装、光线与物件状态一致，声音自然衔接，不重演上一镜头动作')
   elif policy=='multi_area':
    nodes=route_areas(segment);description=('在起点及中途区域沿真实路线自然交流' if i==0 else '整句结束后硬切至后续区域，跳过中间路程，不重演到达动作')+'；路线依次为：'+' → '.join(nodes)
   else:description=('完成省略过程前的完整一句与当前动作，自然收稳' if i==0 else '整句结束后硬切到后续位置，再自然讲话')
   description+='；当前镜头内部保持连续，不再加切镜，不省略任何台词'
   description+='；构图：'+views['before' if i==0 else 'after']
  area=(tour_shot_route.destination(task,segment) or route_areas(segment)[-1]) if i else data['area']
  description+='；'+tour_ending.action(task,segment,area,closing_only=i<len(groups)-1)
  description+='；'+tour_camera.gaze()
  camera=tour_itinerary.camera(task,data|{'area':area})
  if camera=='follow':description+=tour_camera.tracking(area,i)
  description+='；'+tour_camera.ownership(camera)+'；本镜头机位：'+tour_camera.framing(camera)+tour_camera.motion(camera,area)
  result.append({'start':elapsed,'end':end,'kind':'presenter','text':text,'description':description});elapsed=end
 return result


def beats(task,segment):
 import tour_ending,tour_shot_route
 data=segment['tour'];result=[];planned=shots(task,segment)
 for index,shot in enumerate(planned):
  area=(tour_shot_route.destination(task,segment) or route_areas(segment)[-1]) if index else data['area']
  length=shot['end']-shot['start'];count=max(1,math.ceil(length/7.5))
  action=tour_ending.action(task,segment,area,closing_only=index<len(planned)-1)
  import tour_itinerary
  follow=tour_itinerary.camera(task,data|{'area':area})=='follow'
  for i in range(count):
   start=round(shot['start']+length*i/count,2)
   end=shot['end'] if i==count-1 else round(shot['start']+length*(i+1)/count,2)
   description=action if i==0 else '延续当前自然口播与步伐或原有固定支撑，手持起伏随实际步伐变化，原地只留呼吸和手腕微动；完整句末自然收稳。'
   if follow and i:description='继续沿安全路线随行，步伐有轻微起伏。人物短停或保持坐姿时摄影者自然侧移，保留视差。句末自然收稳。'
   result.append({'start':start,'end':end,'description':description})
 return result


def prompt(task,segment):
 from tour_ending import prompt as ending_prompt
 policy=validate(segment)
 cuts=('本段按时间表在完整句子结束后硬切一次，第二镜直接在已选区域从人物镜头开始。' if policy!='continuous' else
       '本段采用连续镜头，按当前拍法手持跟随，走动时保留可见的脚步起伏，禁止反打、插入空镜或重置人物位置。')
 timeline=''.join(f'{b["start"]:g}—{b["end"]:g}秒：{b["description"]}' for b in beats(task,segment))
 return ('【连续走路口播】'+cuts+
         '镜头始终面向主人物；背景随真实步伐自然变化。禁止为展示场地转镜、扫景、拍空镜或拍特写。'
         '在适合步行处自然走路口播，空闲手放松，不拿放、指向或触摸道具，不倚靠栏杆，不进食或操作设备，不因动作停止口播。'
         '车内、浅水及明确坐拍保留固定支撑。整句完整、嘴型同步，切前自然收稳，切后从下一整句开始。'
         +ending_prompt(task,segment)+'【人物步行时间轴】'+timeline)
