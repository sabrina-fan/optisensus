"""Candidate walking routes inferred from a site's areas and connecting passages."""
from collections import deque
import re

LINKS={
 'villa': [('living','kitchen'),('living','entry'),('living','terrace'),('terrace','garden'),('living','study')],
 'factory':[('production','inspection'),('production','packing'),('inspection','display'),('display','sample'),('packing','loading'),('materials','sample')],
 'yacht':[('saloon','deck'),('saloon','dining'),('deck','upper'),('deck','bow'),('deck','marina')],
 'cruise':[('lobby','lounge'),('lounge','promenade'),('lounge','dining'),('cabin','lounge'),('promenade','sunset')],
 'coast':[('boardwalk','view'),('boardwalk','garden'),('boardwalk','cafe')],
 'city':[('street','cafe'),('street','bookstore'),('park','riverside')],
}
PASSAGES={'villa':'别墅内实际通道','factory':'厂房安全参观通道',
          'yacht':'同一游艇安全步行通道','cruise':'同一游船客用通道','coast':'同一海滨安全步道',
          'city':'同一街区人行通道',}
EXCLUDED={'pool_inside','pool_seated','pool_edge','car_inside','car_exit'}

def graph(theme):
 # Areas are discovered from the catalog. A newly added ordinary area joins
 # the site's candidate passage network without adding bespoke pair rules.
 from tour import THEMES
 nodes={a[0] for a in THEMES.get(theme,{}).get('areas',[]) if a[0] not in EXCLUDED}
 result={node:[] for node in nodes}
 for a,b in LINKS.get(theme,[]):
  if a in nodes and b in nodes:result[a].append(b);result[b].append(a)
 if nodes:
  result['@passage']=sorted(nodes)
  for node in nodes:
   # Upper yacht areas are reached through the real deck connection.
   if theme=='yacht' and node=='upper':continue
   result[node].append('@passage')
  if theme=='yacht' and 'upper' in result['@passage']:result['@passage'].remove('upper')
 return result

def path(theme,start,end):
 network=graph(theme)
 if start not in network or end not in network or start==end:return []
 pending=deque([[start]]);seen={start}
 while pending:
  route=pending.popleft()
  for node in network[route[-1]]:
   if node in seen:continue
   candidate=route+[node]
   if node==end:return candidate
   if len(candidate)<=3:pending.append(candidate);seen.add(node)
 return []

def profile(theme,start,end):
 route=path(theme,start,end)
 if not route:return None
 from tour import THEMES
 titles={a[0]:a[1] for a in THEMES[theme]['areas']}|{'@passage':PASSAGES[theme]}
 stairs=theme=='yacht' and 'upper' in route
 minimum=max(24 if stairs else 16,16+4*(len(route)-2))
 return {'id':end,'path':route,'titles':[titles[node] for node in route],'min_seconds':minimum,
         'stairs':stairs,'passage':PASSAGES[theme],'candidate':'@passage' in route}

def destinations(theme,area):
 from tour import THEMES
 return [a[0] for a in THEMES.get(theme,{}).get('areas',[]) if profile(theme,area,a[0])]

def options(theme,area):
 return [profile(theme,area,end) for end in destinations(theme,area)]

def mentioned(areas,text):
 from tour_itinerary import AREA_WORDS
 aliases={'production':('生产线','生产车间','生产区'),'packing':('包装区','打包区','包装车间','成品仓库'),
          'inspection':('质检区','检验区'),'display':('产品展示区','展厅','展示区'),'materials':('原料区','配件区'),
          'sample':('样品区','研发区'),'saloon':('游艇休闲区','游艇休息区','休闲区','休息区','会客舱','休闲舱'),
          'upper':('上层甲板','上层休闲区','飞桥'),'deck':('甲板层','后甲板','甲板看海'),
          'promenade':('观景甲板',),'lounge':('休息厅','休闲区','休息区'),
          
          'entry':('门厅','玄关'),'entrance':('入口区','前台'),'garden':('泳池边','庭院','花园')}
 matches=[]
 ambiguous={'生产','制造','工序','缝制','质检','检验','检查','包装','打包','发货','展示','产品','用品','原料','配件','材料','研发','样品','办公','工作','海风','观景','吃饭','吃东西'}
 for area in areas:
  words=(*(w for w in AREA_WORDS.get(area[0],()) if w not in ambiguous),*aliases.get(area[0],()),area[1])
  spans=[(text.find(word),len(word)) for word in words if word in text]
  if spans:
   offset,length=min(spans,key=lambda item:(item[0],-item[1]));matches.append((offset,length,area))
 ordered=sorted(matches,key=lambda item:(item[0],-item[1]));result=[];covered=-1
 for offset,length,area in ordered:
  if offset<covered:continue
  result.append(area);covered=offset+length
 return result

def recommend(areas,text,seconds,theme):
 matches=mentioned(areas,text)
 if len(matches)<2 or any(word in text for word in ('全程留在','一直留在','只在一个场景','不换区域')):return None
 moving=any(w in text for w in ('走到','走向','走进','来到','走去','再到','然后到','带你','带大家','到旁边','接着去','再去','逛','参观','接下来','继续到','转到','换到','跟我')) or bool(re.search(r'从.+(?:到|去|往|转向)',text))
 if not moving:return None
 start=matches[0]
 # Do not squeeze a long multi-stop itinerary into one short generation.
 # Prefer the last nearby named area, retaining a real connecting passage.
 for end in reversed(matches[1:]):
  info=profile(theme,start[0],end[0])
  if info and seconds>=info['min_seconds']:return start,end[0]
 return None

def validate(theme,area,movement,end_area,seconds):
 if movement not in ('stay','walk'):raise ValueError('本段活动范围无效')
 if movement=='stay':return ''
 info=profile(theme,area,end_area)
 if not info:raise ValueError('请选择同一地点内可步行到达的区域；入水、上下车或跨地点移动请分段硬切')
 if seconds<info['min_seconds']:raise ValueError(f'这条路线建议至少{info["min_seconds"]}秒，请选择较近终点、延长本段或留在本区域')
 return end_area

def description(data,areas):
 title=next((a[1] for a in areas if a[0]==data.get('end_area')),'')
 if data.get('movement')=='walk' and title:
  info=profile(data.get('theme'),data['area'],data['end_area'])
  return ' → '.join(info['titles']) if info else data['title']+' → '+title
 return data['title']+' · 区域内自然活动'

def environment(task,segment):
 import tour_locations,tour_life
 data=segment['tour'];theme=data.get('theme',task['tour_settings']['theme'])
 if data.get('movement')!='walk':return tour_locations.environment(theme,data['area'])
 return ('起点环境只在起点空间适用：'+tour_locations._physical_environment(theme,data['area'])+
         '走到终点后，以下仅在终点适用，光线和环境声随真实门洞与遮挡平顺变化：'+tour_locations._physical_environment(theme,data['end_area'])+
         tour_life.environment(theme,data['area'])+'室内外连接时风只影响实际开放位置，不把室外风吹进封闭室内。')

def prompt(task,segment,areas):
 from tour_itinerary import camera
 from tour_ending import role
 data=segment['tour'];theme=data.get('theme',task['tour_settings']['theme'])
 previous=next((s.get('tour',{}) for s in task.get('segments',[]) if s.get('index')==segment.get('index',1)-1),{})
 continuity=''
 if previous.get('theme')==theme:
  last=previous.get('end_area') if previous.get('movement')=='walk' else previous.get('area')
  if last==data['area']:continuity=f'上一段在同一{data["title"]}结束，本段仍在该区域自然活动；从当前位置接着自然口播。'
  if previous.get('area') in ('garden','pool') and data['area'] in ('pool_inside','pool_seated','pool_edge'):
   continuity+='上一段为同一泳池旁，本段是稍后已换好池内服装并在浅水位置站稳或坐稳的新镜头；泳池轮廓、池沿、建筑、天气和光向沿用同一设定，不在画面中瞬间变衣或跳入水中。'
 if data.get('movement')!='walk':
  return (continuity+('结尾段留在所选区域，保持倒数第二段同类站坐姿态，平稳收尾。' if role(task,segment)=='closing' else '本段从所选区域开场，人物只在该区域自然走路口播。车内、浅水和坐拍保持原支撑。')+
          '若前后段仍是同一地点或相邻区域，沿用同一建筑布局、车辆、家具、天气、光向、服装及物件款式；'
          '分段间用完整镜头后的自然硬切，不要求像素级对齐姿态。泳池边转池内只在分段硬切后开始，保持同一泳池轮廓、池沿材质与天气，不在镜头内瞬间入水或变衣。')
 end=validate(theme,data['area'],'walk',data.get('end_area'),segment['duration'])
 info=profile(theme,data['area'],end)
 target=next(a for a in areas if a[0]==end)
 connection=('本路线包含游艇同一艘船上相邻甲板层的真实短台阶，台阶、扶手和落脚处清楚可见；逐阶慢走或留在安全平层；不安排特意扶靠栏杆，不把楼层压成一个平面。持机者顺向迈步，镜头随脚步自然起伏，不倒退上楼下楼。' if info['stairs'] else
             '两区域由实际门洞或开放通道在短距离内相连，按真实通道依次经过，不因为两个区域同属一个地点就把它们贴在一起或穿墙到达。')
 intermediates='路线依次为：'+' → '.join(info['titles'])+'。'
 camera_text=('自拍持机手不换手，手机随人物走动，空闲手放松；只通过已经敞开的门洞，不虚构开关门动作。' if camera(task,data)=='selfie' else
              '摄影者沿安全净空短距离侧移或退让，保留自己落脚时的轻微起伏；保持人物与门口、家具的真实前后景视差，不越墙穿家具，不连续匀速倒退。')
 continuous=data.get('cut_policy','continuous')=='continuous'
 return (continuity+f'本段是同一地点内的短距离步行路线：从{data["title"]}自然走到{target[1]}。终点空间：{target[2]}。'
         +intermediates+connection+
         '这是一条按真实场地确认的步行路线。有场地参考时按真实布局和可达性；不能在本段自然时长内到达时，不伪造门洞或把长距离压缩为几步。只有一个镜头时留在起点附近继续口播，不硬赶路或新增切镜。'
         '开头在起点自然交流并开始慢走，短句收声可稍停，长句可边走边讲，不为等整句说完在原构图停住超过8秒；不加速赶路、不倒退走、不瞬移，不穿过家具、墙体或门板。'
         '全程以正常步行口播为主，到终点自然收稳。'
         +('走动必须在同一个完整长镜头内连续完成，一到两个区域不切镜；路线不新增镜头，不增加生成段数。' if continuous else
           '仅在已批准的例外边界整句后切镜，省略路程或较长动作；下一镜头沿用已确认的后续位置与物件，不回到起点；路线不额外新增镜头，不增加生成段数。')+
         '同段服装、持机手、已有物件始终一致，不临时换装、不进入泳池、不上下车；只有本路线已明确的短台阶才允许换层，不临时造楼梯。跨主题或远地点用另一完整片段硬切，不挤进本路线。'
         +camera_text)
