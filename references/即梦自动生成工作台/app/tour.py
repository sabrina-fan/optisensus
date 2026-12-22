"""Scene-led presenter videos. Independent from continuous-tail talking clips."""
import copy,re,hashlib
from balanced_segments import sentences,weighted_count
import tour_styles
import tour_locations
import tour_itinerary
import tour_camera,tour_pacing,tour_route,tour_life,tour_sound,tour_continuity,tour_ending

VERSION=20
THEMES={
 'villa':{'title':'别墅生活','areas':[
  ('living','客厅','真实别墅客厅，沙发、茶几、书籍和少量生活物件，窗外环境有明确景深'),
  ('garden','庭院与泳池边','别墅自有庭院的干燥步道，园艺、躺椅和泳池按正常尺度分布，人物远离池沿'),
  ('kitchen','厨房与餐区','使用中的高品质厨房与餐区，台面少量水果、杯具，石材反射和接触阴影自然'),
  ('terrace','休闲露台','同一别墅的休闲露台，户外家具、绿植与建筑立面空间关系合理')]},
 'yacht':{'title':'豪华游艇','areas':[
  ('marina','码头与登艇区','私人豪华游艇停稳在码头泊位，缆绳、护舷、栈道和船体有合理接触，人物站稳在安全通道'),
  ('saloon','游艇会客舱','同一艘游艇的会客舱，真实皮革或织物沙发、木饰面与舷窗，舱内尺度合理'),
  ('deck','后甲板休闲区','同一游艇停泊时的宽阔后甲板，护栏、座椅与海平面透视一致，人物在护栏内'),
  ('upper','上层休闲区','同一游艇上层休闲区，遮阳结构、固定座椅和码头远景，人物不靠边、不跨越护栏')]},
 'cruise':{'title':'豪华游船','areas':[
  ('lobby','迎宾大厅','停泊中的大型豪华游船内部迎宾大厅，宽阔通道、客席与舷窗，和私人小游艇明显区分'),
  ('lounge','观景休闲厅','同一艘豪华游船的观景休闲厅，落地舷窗、桌椅与远处码头，空间尺度真实'),
  ('promenade','观景甲板','同一艘豪华游船安全观景甲板，护栏、救生设施、座椅和水面关系合理'),
  ('dining','餐饮休闲区','同一游船的餐饮休闲区，餐桌、织物和窗边自然光，保持宽敞通道')]},
 'factory':{'title':'产品工厂','areas':[
  ('production','相关产品生产区','与选定产品对应的真实生产工序；人员、设备、材料和产品尺度合理，人物在安全参观通道'),
  ('inspection','产品检验区','与本产品对应的成品检验、外观检查与整理桌，动作顺序合理'),
  ('display','产品展示区','本类产品在正常尺寸的展示桌或货架上分类摆放，相关产品作为场地背景'),
  ('packing','包装与仓库','与本类产品对应的打包桌、成品箱与货架，通道畅通，堆放有支撑，不用箱子堵路')]}}
tour_locations.extend(THEMES)
PRODUCTS={
 'pet_bed':('猫窝／宠物床',['猫窝','猫垫','宠物床','狗窝','宠物窝'],'布料裁片、缝制、填充、整理成型及外观检查；不使用食品加工设备'),
 'leash':('牵引绳／项圈',['牵引','项圈','胸背','织带'],'织带裁切、边缘整理、装扣缝合、成品外观与拉力检查；金属扣与织带连接合理'),
 'toy':('宠物玩具',['玩具','逗猫','绳球','毛球'],'选择同一种布艺或绳结玩具的材料整理、缝制或编结、成品检查；不混入食品生产线'),
 'food':('猫粮／狗粮',['猫粮','狗粮','宠物食品','零食'],'宠物食品相关的封闭加工、计量和包装区，人员与物料按食品用途布置；不混入缝纫机、染料或金属加工'),
 'bowl':('宠物碗／喂食器',['喂食','水碗','宠物碗','食盆'],'成品部件装配、外观检查和包装；不凭空展示未知的熔炼或注塑工序'),
 'litter':('猫砂／猫砂盆',['猫砂'],'猫砂或猫砂盆成品检验、装袋或装箱；类别不明确时只展示成品与打包，不混用原料工序'),
 'general':('宠物用品综合展示',[],'只展示文案提到的宠物用品样品、成品检查、分类货架和打包；没有明确产品时不臆造具体制造工序')}

DEFAULTS={'theme':'factory','style':'natural','route':'theme','outfit_policy':'base','product':'auto','product_details':'','camera':'follow','rhythm':'auto','shot_pacing':'adaptive','extras':True,'notes':''}

def enabled(task):return task.get('production_mode','continuous')=='tour'

def values(task,body):
 mode=body.get('production_mode',task.get('production_mode','continuous'))
 if mode not in ('continuous','tour'):raise ValueError('生成方式无效')
 raw=body.get('tour_settings',task.get('tour_settings',{}))
 if not isinstance(raw,dict):raise ValueError('场景带看设置无效')
 cfg=DEFAULTS|{k:raw[k] for k in DEFAULTS if k in raw}
 for key,allowed in (('theme',THEMES),('style',{row[0] for row in tour_styles.STYLES.get(cfg['theme'],[])}),('route',{'auto','theme'}),('outfit_policy',{'base','occasional'}),('product',{'auto',*PRODUCTS}),('camera',{'selfie','follow'}),('rhythm',{'auto','long','short'})):
  if cfg[key] not in allowed:raise ValueError('场景带看选项无效：'+key)
 if cfg['shot_pacing'] not in ('continuous','adaptive'):raise ValueError('镜头密度无效')
 for key in ('product_details','notes'):
  if not isinstance(cfg[key],str) or len(cfg[key])>1000:raise ValueError('产品说明与拍摄要求各最多1000字')
 if not isinstance(cfg['extras'],bool):raise ValueError('背景人物设置无效')
 return {'production_mode':mode,'tour_settings':cfg}

def config(task):return values(task,{})['tour_settings']

def product(task):
 cfg=config(task);key=cfg['product'];text=task.get('script','')+' '+cfg['product_details']
 if key=='auto':
  scores={k:sum(text.count(word) for word in data[1]) for k,data in PRODUCTS.items() if k!='general'}
  found=[k for k,v in scores.items() if v]
  key=found[0] if len(found)==1 else 'general'
 title,_,process=PRODUCTS[key]
 # Avoid silently turning an unrelated manufacturing script into pet goods.
 if key=='general' and not any(w in text for w in ('宠物','猫','狗','牵引','项圈')):
  title=cfg['product_details'].strip() or '文案所述产品';process='仅展示文案或产品参考素材中明确存在的成品、检查和包装；未提供制造资料时不臆造具体工序'
 return {'id':key,'title':title,'process':process,'details':cfg['product_details']}

def rhythm(task):
 cfg=config(task)
 if cfg['rhythm']!='auto':return cfg['rhythm']
 return 'short'

def detail_for(task,area,theme=None):
 cfg=config(task);p=product(task)
 theme=theme or cfg['theme']
 if theme=='factory':return f'背景仅保留{p["title"]}的相关陈设：{p["details"]}。符合实际用途的背景工序：{p["process"]}。'
 return area[2]+'。'

def segment_theme(task,segment):return segment.get('tour',{}).get('theme',config(task)['theme'])

def refine_segments(task,segments):
 """Split only clear changes of location with enough speech for natural clips."""
 if not enabled(task) or config(task)['route']!='auto':return segments
 cfg=config(task);result=[];previous=cfg['theme']
 for segment in segments:
  groups=[];pending='';last=None
  rate=weighted_count(segment['text'])/segment['duration']
  for sentence in sentences(segment['text']):
   theme=tour_itinerary.detect_theme(sentence,cfg['theme'],previous)
   area=tour_itinerary.select_area(THEMES[theme]['areas'],sentence,0)
   explicit=any(w in sentence for words in tour_itinerary.AREA_WORDS.values() for w in words)
   location=(theme,area[0]) if explicit else (theme,last[1] if last and last[0]==theme else area[0])
   connected=last and last[0]==location[0] and location[1] in tour_route.destinations(location[0],last[1]) and tour_route.recommend(THEMES[theme]['areas'],pending+sentence,segment['duration'],theme)
   if pending and last!=location and not connected and weighted_count(pending)/rate>=9:
    groups.append(pending);pending=''
   pending+=sentence;last=location;previous=theme
  if pending:
   if groups and weighted_count(pending)/rate<8:groups[-1]+=pending
   else:groups.append(pending)
  if len(groups)==1:result.append(dict(segment));continue
  for text in groups:
   # All groups contain whole sentences from an already validated <=30s clip.
   duration=max(5,min(30,int(weighted_count(text)/rate+.5)))
   result.append({'text':text,'duration':duration,'speech_rate':round(weighted_count(text)/duration,2),'status':'draft','cost':0,'file':None})
 for i,s in enumerate(result):s['index']=i+1
 # Optional topic subdivisions share the same budget as in-segment cuts.
 budget=max(len(segments),tour_pacing.target_for_duration(sum(s['duration'] for s in segments)))
 while len(result)>budget:
  candidates=[i for i in range(len(result)-1) if result[i]['duration']+result[i+1]['duration']<=30]
  if not candidates:break
  i=min(candidates,key=lambda j:result[j]['duration']+result[j+1]['duration'])
  a,b=result[i:i+2];text=a['text']+b['text'];duration=a['duration']+b['duration']
  result[i:i+2]=[{'text':text,'duration':duration,'speech_rate':round(weighted_count(text)/duration,2),'status':'draft','cost':0,'file':None}]
 if len(result)>budget:return segments
 for i,s in enumerate(result):s['index']=i+1
 return result

def shot_rows(task,segment,area):
 return tour_continuity.shots(task,segment)

def decorate(task):
 if not enabled(task):return
 cfg=config(task);seen={};previous=None;changed=False
 for i,s in enumerate(task['segments']):
  theme=tour_itinerary.detect_theme(s['text'],cfg['theme'],previous) if cfg['route']=='auto' else cfg['theme']
  areas=THEMES[theme]['areas'];area=tour_itinerary.select_area(areas,s['text'],i,seen.get(theme,set()),seed_key=tour_itinerary.seed(task))
  route=tour_route.recommend(areas,s['text'],s['duration'],theme)
  if route:area=route[0]
  seen.setdefault(theme,set()).add(area[0]);previous=theme
  costume=tour_itinerary.outfit_mode(task,theme,area[0],i,changed)
  if route and costume not in tour_locations.allowed_outfits(theme,route[1]):costume='base'
  changed=changed or costume not in ('base','pool_water')
  camera='selfie' if area[0]=='pool_inside' else 'follow' if area[0]=='pool_edge' else cfg['camera']
  s['tour']={'theme':theme,'area':area[0],'title':area[1],'description':area[2],
   'camera':camera,'outfit_mode':costume,'outfit_custom':'','notes':'','movement':'walk' if route else 'stay','end_area':route[1] if route else '', 'cut_policy':'continuous','cut_reason':''}
 tour_ending.prepare_auto(task)
 tour_pacing.apply_default(task)
 import tour_shot_route
 if task['segments'] and task['segments'][-1]['tour'].get('cut_policy')=='reframe':
  task['segments'][-1]['tour']['shot_end_area']=tour_shot_route.choose(task,task['segments'][-1])
 tour_ending.validate(task)
 for s in task['segments']:
  s['tour']['action']=tour_ending.action(task,s)
  s['tour']['shots']=shot_rows(task,s,None)
 task['tour_plan_version']=VERSION

def update_plan(task,rows):
 if not enabled(task):raise ValueError('请先选择场景带看模式并保存')
 if not isinstance(rows,list) or len(rows)!=len(task['segments']):raise ValueError('分镜数量与分段不一致')
 cfg=config(task)
 for segment,row in zip(task['segments'],rows):
  if not isinstance(row,dict):raise ValueError('分镜设置无效')
  theme=row.get('theme',segment_theme(task,segment))
  if theme not in THEMES or (cfg['route']=='theme' and theme!=cfg['theme']):raise ValueError('主题无效；跨主题行程请先启用“按文案推荐行程”')
  areas=THEMES[theme]['areas']
  area=next((a for a in areas if a[0]==row.get('area')),None)
  if not area:raise ValueError('请在本段主题中选择区域')
  notes=str(row.get('notes','')).strip()
  if len(notes)>1000:raise ValueError('本段补充要求最多1000字')
  costume=row.get('outfit_mode',segment.get('tour',{}).get('outfit_mode','base'))
  allowed_outfits=tour_locations.allowed_outfits(theme,area[0])
  if costume not in allowed_outfits:
   if costume!='pool':raise ValueError('本段服装不适用于所选区域，请重新选择')
   costume=allowed_outfits[0]
  custom=str(row.get('outfit_custom','')).strip()
  if len(custom)>1000 or (costume=='custom' and not custom):raise ValueError('自定义服装须填写1至1000字')
  camera=row.get('camera',cfg['camera'])
  if camera not in ('selfie','follow'):raise ValueError('本段拍摄方式无效')
  if area[0]=='pool_inside':camera='selfie'
  if area[0]=='pool_edge':camera='follow'
  previous_plan=segment.get('tour',{})
  unchanged_area=previous_plan.get('area')==area[0] and previous_plan.get('theme',theme)==theme
  movement=row.get('movement',previous_plan.get('movement','stay') if unchanged_area else 'stay')
  end_area=tour_route.validate(theme,area[0],movement,row.get('end_area',segment.get('tour',{}).get('end_area','')),segment['duration'])
  if end_area and costume not in tour_locations.allowed_outfits(theme,end_area):raise ValueError('所选服装不适合路线终点，请换用两处均适用的服装；换装只能在分段切镜时发生')
  segment['tour']={'theme':theme,'area':area[0],'title':area[1],'description':area[2],'notes':notes,'camera':camera,'outfit_mode':costume,'outfit_custom':custom,'movement':movement,'end_area':end_area}
  segment['tour']['cut_policy']=row.get('cut_policy',previous_plan.get('cut_policy','continuous') if unchanged_area else 'continuous')
  segment['tour']['cut_reason']=row.get('cut_reason',previous_plan.get('cut_reason','') if unchanged_area else '')
  segment['tour']['shot_end_area']=row.get('shot_end_area',previous_plan.get('shot_end_area','') if unchanged_area else '')
  import tour_shot_route
  if segment['tour']['cut_policy']=='reframe' and not segment['tour']['shot_end_area']:segment['tour']['shot_end_area']=tour_shot_route.choose(task,segment)
  tour_shot_route.validate(task,segment)
  segment['tour']['ending_pose']=row.get('ending_pose',previous_plan.get('ending_pose','auto'))
  tour_continuity.validate(segment)
 tour_ending.validate(task)
 for segment in task['segments']:
  segment['tour']['action']=tour_ending.action(task,segment)
  segment['tour']['shots']=shot_rows(task,segment,None)

def catalog(task=None):
 return {'themes':{key:{'title':v['title'],'styles':tour_styles.catalog(key),'areas':[{'id':a[0],'title':a[1],'description':a[2],'ambience':tour_sound.setting(key,a[0]),'outfits':tour_locations.allowed_outfits(key,a[0]),'shot_destinations':__import__('tour_shot_route').options(key,a[0]),'destinations':tour_route.destinations(key,a[0]),'routes':tour_route.options(key,a[0])} for a in v['areas']]} for key,v in THEMES.items()},'outfits':{k:v[0] for k,v in tour_locations.WARDROBES.items()},'products':{'auto':'按文案判断',**{k:v[0] for k,v in PRODUCTS.items()}},'defaults':dict(DEFAULTS)}

def references(task):
 # User-owned product and theme references supplement identity and timbre;
 # a scene-change clip never uses the first talking clip's tail image.
 result=[('人物参考',task['assets']['person']),('音色参考',task['assets']['voice'])]
 for role,label in (('product_reference','产品参考'),('location_reference','场地参考')):
  if task.get('assets',{}).get(role):result.append((label,task['assets'][role]))
 return result

def prompt(task,segment):
 import tour_shot_route,tour_performance,tour_daily_realism,wardrobe_reference
 from shooting import ANIMAL_FREE,realism_prompt,friendly_prompt
 cfg=config(task);data=segment.get('tour')
 if not data:raise ValueError('本段缺少场景分镜，请保存文案重新规划')
 theme=segment_theme(task,segment)
 area=next((a for a in THEMES[theme]['areas'] if a[0]==data['area']),None)
 if not area:raise ValueError('分镜区域不属于当前主题，请重新规划')
 camera=tour_itinerary.camera(task,data)
 background=('背景可有符合区域用途的工作人员、顾客或路人，各自自然活动。' if cfg['extras'] else '画面只有主人物出镜。')
 reference=('人物参考视频只取同一人物身份、五官、发型、年龄与自然表情；不沿用原服装、动作、场景或台词。'
            '音色参考是唯一声音样本，保持同一人的音色、口音、音区与咬字；不复述参考音频。')
 clothing=''
 if wardrobe_reference.source_segment(task,segment):
  clothing=('【跨段服装】本段沿用第一段同一套实体衣服。从首帧起保持相同颜色、领型、门襟、纽扣、袖长、面料纹理和版型。'
            '如附有“首段服装参考”，只取其中可见的衣服细节，未入镜的部分按已选服装描述。'
            '当前场景、机位、人物外貌和动作各按对应设置与素材。切景时衣服不变。')
 if task.get('assets',{}).get('location_reference'):
  reference+='场地参考只用于实际布局、材质和光线；镜头不脱离人物。'
 if task.get('assets',{}).get('product_reference'):
  reference+='产品参考只用于确认背景中原有相关产品的形状、颜色和材质；不单独拍摄或让人物拿取。'
 shots=shot_rows(task,segment,area)
 timeline=''.join(f'{s["start"]:g}—{s["end"]:g}秒：{s["description"]}，对应台词“{s["text"]}”。' for s in shots)
 boundary=('上一段完整收声后直接硬切到本段选定区域。' if segment['index']>1 else '首帧直接在所选区域开始，不先拍环境。')
 result=(f'生成{segment["duration"]}秒9:16竖屏480P Seedance 2.5样片，这是“场景带看”第{segment["index"]}段。'
         f'{tour_camera.ownership(camera)}{tour_camera.prompt(camera,area[0])}{ANIMAL_FREE}{boundary}{tour_camera.gaze()}'
         f'场景：{THEMES[theme]["title"]} · {area[1]}。{area[2]}。{detail_for(task,area,theme)}{background}'
         f'{tour_itinerary.scene_prompt(task,data)}{clothing}{tour_styles.prompt(task,theme)}{tour_daily_realism.mood(theme)}'
         f'{tour_daily_realism.image_texture()}{tour_camera.sunny_prompt(task)}{reference}'
         f'{tour_shot_route.prompt(task,segment) or tour_route.prompt(task,segment,THEMES[theme]["areas"])}'
         f'{tour_continuity.prompt(task,segment)}{tour_performance.prompt(segment)}{tour_life.emphasis(task,segment)}'
         f'{tour_shot_route.environment(task,segment) or tour_route.environment(task,segment)}'
         f'{friendly_prompt()}{realism_prompt(task)}{tour_sound.voice()}{tour_sound.tour_ambience(task,segment)}'
         f'补充要求仅用于服装、场景与口播语气，始终遵守当前拍法的自然手持感与眼高平拍：{cfg["notes"]}；{data["notes"]}。'
         f'本段只有{len(shots)}个确认镜头，按以下时间安排：{timeline}'
         f'按约{weighted_count(segment["text"])/segment["duration"]:.2f}字/秒自然说完本段，嘴型同步，不抢读、拖字或加旁白。'
         '背景声正常可辨但低于人声，无BGM、配乐、后期音效或可辨路人台词。画面无字幕、角标、可读文字、插画或画中画。'
         f'完整台词：“{segment["text"]}”。末字说完再结束，不增删、不跳句、不抢读下一段。')
 from prompt_budget import compact
 return compact(result,protected=(segment['text'],task.get('wardrobe',''),data.get('outfit_custom',''),cfg.get('notes',''),data.get('notes',''),cfg.get('product_details','')))
