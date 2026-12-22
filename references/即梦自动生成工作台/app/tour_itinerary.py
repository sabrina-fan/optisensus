"""Stable, editable keyword recommendations. No claim of semantic scene inference."""
import hashlib,re
import tour_locations

WORDS={
 'factory':('我的工厂','工厂','厂区','生产线','生产','制造','质检','仓库','发货','供应链'),
 'villa':('别墅','泳池','台球','书房'),
 'yacht':('游艇','私人船'), 'cruise':('轮船','游船','邮轮'),
 'coast':('海边','沙滩','海滨','跑车','下车','滨海'),
 'city':('街角','街区','城市','公园','书店','市集','河边'),
 }
AREA_WORDS={
 'pool_seated':('浅水坐','浅水区坐','池里坐','泳池坐拍','水中坐拍'),
 'pool_edge':('池边吧台','池内靠池边','泳池他拍','池外拍','池边台面'),
 'pool_inside':('泳池里','泳池内','水中自拍','水里自拍','池内自拍','浅水'),
 'car_exit':('下车','开车门'), 'car_inside':('车内','主驾驶','坐在车里'),
 'golf':('高尔夫','挥杆'), 'billiards':('台球',), 'study':('书房','阅读'),
 'entry':('门厅','玄关'), 'entrance':('入口','厂门','前台'),
 'sample':('研发','样品'), 
 'production':('生产','制造','工序','缝制'), 'inspection':('质检','检验','检查'),
 'materials':('原料','配件','材料'), 'loading':('交接','装车','出货'),
 'packing':('包装','打包','发货','仓库'), 'display':('产品','展示','用品'),
 'garden':('泳池边','池边','庭院'), 
 'boardwalk':('海边散步','海滨步道','海边走'), 'beach':('沙滩','海滩'),
 'cafe':('咖啡',), 'park':('公园',), 'bookstore':('书店',), 'market':('市集',),
 'riverside':('河边','河岸'), 
 'dining':('吃饭','吃东西','用餐','餐桌'),
 'restaurant':('餐馆','吃饭'), 'kitchen':('厨房',), 'living':('客厅',),
 'terrace':('露台',), 'saloon':('会客舱','船舱'), 'deck':('甲板','海风'),
 'promenade':('甲板','观景'), }

def detect_theme(text,preferred,previous=None):
 weak_factory={'生产','制造','质检','发货','供应链'}
 def count(theme,word):
  if theme!='factory' or word not in weak_factory:return text.count(word)
  cue=r'(?:(?<!现)在|到|回到|走进|参观|看看|展示|这里是|这是|我的|从)'
  return len(re.findall(cue+r'[^，。；！？、]{0,6}'+re.escape(word),text))
 scores={key:sum((len(w)+2)*count(key,w) for w in words) for key,words in WORDS.items()}
 if preferred in ('yacht','cruise') and any(w in text for w in ('甲板','船舱','海风','舷窗')):scores[preferred]+=16
 if preferred=='villa' and '高尔夫' in text:scores[preferred]+=18
 if not max(scores.values()):return previous or preferred
 return max(scores,key=lambda k:(scores[k],k==preferred))

def select_area(areas,text,index,used=(),seed_key=None):
 candidates=[]
 for priority,(key,words) in enumerate(AREA_WORDS.items()):
  area=next((a for a in areas if a[0]==key),None)
  if area and any(w in text for w in words):candidates.append((sum(len(w)+2 for w in words if w in text),-priority,area))
 # Explicit activities take precedence over generic words like "泳池" or "餐桌".
 for key in ('pool_seated', 'pool_edge', 'pool_inside', 'car_exit', 'golf', 'billiards'):
  match=next((v[2] for v in candidates if v[2][0]==key),None)
  if match:return match
 if candidates:return max(candidates,key=lambda v:v[:2])[2]
 # City leisure defaults do not drift into shopping/parking just to avoid
 # revisiting a pleasant area. Explicit market/shop requests above still win.
 if {'park','riverside','bookstore','market'}.issubset({a[0] for a in areas}):
  relaxed=[next(a for a in areas if a[0]==key) for key in ('park','cafe','riverside','bookstore')]
  return next((a for a in relaxed if a[0] not in used),relaxed[index%len(relaxed)])
 remaining=[a for a in areas if a[0] not in used and a[0] not in ('pool_inside', 'pool_seated', 'pool_edge', 'car_exit')]
 if remaining and seed_key is not None:
  # Stable per production round, with coverage before repeats. Water entry
  # and special outfit/camera constraints still require an explicit choice.
  return min(remaining,key=lambda a:hashlib.sha256(f'{seed_key}|{index}|{a[0]}'.encode()).digest())
 return remaining[0] if remaining else areas[index%len(areas)]

def seed(task):return int(hashlib.sha256((task.get('id','')+task.get('round_key','')).encode()).hexdigest()[:8],16)

def outfit_mode(task,theme,area,index,already=False):
 if area in ('pool_inside','pool_seated','pool_edge'):return 'pool_water'
 # Occasional mode is explicitly opt-in; persist its choice in the plan.
 if task.get('tour_settings',{}).get('outfit_policy')!='occasional' or already or seed(task)%4:return 'base'
 allowed=tour_locations.allowed_outfits(theme,area)
 return next((k for k in ('sport', 'elegant') if k in allowed),'base')

def outfit(task,data):
 mode=data.get('outfit_mode','base')
 if mode=='custom':return data.get('outfit_custom','').strip()
 if mode=='base':return task['wardrobe']
 return tour_locations.WARDROBES.get(mode,tour_locations.WARDROBES['base'])[1] or task['wardrobe']

def camera(task,data):
 if data['area']=='pool_inside':return 'selfie'
 if data['area']=='pool_edge':return 'follow'
 return data.get('camera') or task['tour_settings'].get('camera','follow')

def scene_prompt(task,data):
 mode=data.get('outfit_mode','base');selected=outfit(task,data)
 result='本段唯一服装：'+selected+'。同一人物身份、脸型、发型、年龄与音色不变。'
 if mode=='base':result+='沿用原服装时，切到新场景也保持这套服装的颜色、领型、袖长、面料纹理和版型。'
 else:result+='本段按已确认的服装拍摄，换装只在硬切离场期间发生。'
 if data.get('cut_policy')=='reframe' and data.get('shot_end_area'):result+='【以下起点活动限制仅用于第一镜，第二镜按其已选区域与真实支撑拍摄，不锁在起点】'
 if data['area']=='pool_inside':result+='本段是泳池浅水区站立自拍，始终双脚着底，不游泳；手机高于水面，同一持机手，浴巾留在岸上。'
 if data['area']=='pool_seated':result+='本段在浅水台阶或固定水中座位坐稳拍摄，有臀部和足部支撑，上胸与脸离水，不游泳、不蹬水；使用本段选定自拍或他拍方式，浴巾留在岸上。'
 if data['area']=='pool_edge':result+='本段采用人物在泳池内、摄影者从池外平视的他拍中景，胸肩和前臂可见，前方是干燥池边台面，后方是实际泳池与植物；不照搬样图人物、墨镜、纹身、蛋糕或蜡烛，不强制夜景蓝灯，具体时段以本条场景设置为准。'
 if data['area']=='garden' and data.get('theme',task['tour_settings'].get('theme'))=='villa':result+='本段是泳池边干燥步道自然走路，不下水、不游泳，衣服与本段确认造型一致。'
 return result
