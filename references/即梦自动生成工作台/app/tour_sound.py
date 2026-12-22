"""Location-specific low ambience and expressive, intelligible live speech."""

def voice():
 return ('【自然说话起伏】保持参考人物的音色、口音与身份，音色稳定不等于语调平直。'
         '音高、轻重、音量和节奏随语义小幅自然起伏：解释时平和，关键字稍加重、语气略坚定，转折处轻微变化，句尾自然收声；'
         '疑问句只按原句语义自然扬起，不给每句强加同一种上扬尾音，不逐字同音高朗读、不机械播报、不突然换声线。'
         '重点可以比平常略响一点或稍慢一点，随后回到轻松交流，不喊叫、不耳语、不忽大忽小、不夸张煽情；'
         '自然短停服从标点与意思，不拖字、不长停、不抢读，不改总台词和分段时长，不新增笑声或感叹词。'
         '走动或切到新区域时保留同一人物连续现场说话，音色与正常响度接近，始终清楚完整、嘴型同步。')

def _setting(theme,area):
 if area in ('golf','billiards'):return '安静练习室保留真实室内底声和轻缓脚步，无击球声、音乐或可辨人声。'
 if theme in ('yacht','cruise'):
  if area in ('deck','upper','bow','promenade','sunset','marina'):
   return '开放甲板或码头，远近尺度真实的轻缓海浪、船边细水声与自然可闻的空气流动，风不过麦，不加发动机轰鸣、汽笛或夸张拍浪'
  return '游艇或邮轮舱内柔和室内底声，外侧海水声经过实际舱壁或窗门隔挡后低而闷，不在密闭舱内播放近距离海浪或大风'
 pool=area in ('pool_inside', 'pool_seated', 'pool_edge') or (theme=='villa' and area=='garden')
 if pool:
  return '泳池附近轻微水面细响；有实际水循环时才有正常可辨的循环水声；不加游泳扑水、人群嬉闹或人为喷泉'
 if area in ('car_inside','car_exit','parking'):
  return ('车辆停稳熄火，只有实际地点远处环境底声；车窗关闭时外声低而闷，敞篷或开窗时正常音量即可辨认附近空气和远处环境，不加本车发动机、行驶、鸣笛或开关车门声，除非确实发生对应动作')
 if theme=='factory':
  if area in ('production','inspection','materials'):
   return '与当前实际产品工序相符的正常可辨的设备运转或工作环境声，只来自真实正在运行的设备，不加不相关重工业轰鸣、冲击报警或可辨认的其他人说话'
  return '当前厂房较安静的工作底声，纸箱、包装材料或脚步只在实际接触动作发生时轻微出现，远处生产设备声更低，不凭空播放搬运撞击'
 if theme=='city':
  if area in ('street','market','riverside'):
   return '实际道路方向远处柔和车流底声，随车辆距离自然缓慢变化，若有近旁行走则有正常轻缓脚步；不加近距离鸣笛、急刹、警笛或可辨认的路人台词'
  if area=='park':
   return '公园轻微树叶空气声；只有附近确有道路时才有更远更低的车流声，不把公园变成闹市'
  return '城市室内柔和室内底声，门窗外实际车流隔挡后低而闷；杯碟或书页声只随实际接触动作轻微发生，不加店内音乐或其他人台词'
 if theme=='coast':
  if area=='cafe':return '海景咖啡座的轻微杯具与空气底声，实际临海才有远处轻浪；杯具只在接触动作时细响，不加店内配乐'
  return '实际海边的轻柔海浪与自然可闻的空气声，按距海远近自然变化，步道脚步只随真实走路轻微发生，不加暴风扑麦、巨浪'
 if area in ('garden', 'terrace'):
  return '与当前地点相符的轻微空气和已有树叶声；实际湖边才有细水声，不加入不存在的海浪、车流'
 if area in ('kitchen', 'dining', 'restaurant', 'cafe'):
  return '真实室内柔和底声，杯碟、餐具或纸巾仅在实际碰触时有很轻细响，不加做饭声、沸水、喧闹谈话或餐厅配乐'
 return '当前房间安静时可以无明显环境声，不强加房间底噪或空调声；仅实际接触物件时有轻微自然声音，不加空旷大厅长回响'

def is_outdoor(theme,area):
 if area in ('car_inside','pool_inside','pool_seated','pool_edge'):return area!='car_inside'
 if theme in ('yacht','cruise'):return area in ('deck','upper','bow','promenade','sunset','marina')
 if theme=='coast':return True
 if theme=='city':return area in ('street','park','market','parking','riverside')
 if theme=='factory':return area in ('entrance','loading')
 return area in ('garden', 'terrace')

def setting(theme,area):
 rule=('室外保留与地点相符、清楚可辨的自然背景声，讲话时也能正常听见，不让画面像完全消音；不需要调大播放音量才能听见。' if is_outdoor(theme,area) else
       '室内或封闭空间安静时可以没有明显背景声；以下声源仅实际存在且轻微可闻时保留，不强加底噪。')
 return rule+_setting(theme,area)

def balance():
 return ('【人声与环境声层次】人物说话始终近、清楚、位于听觉前景，环境声保持低于人声但清楚可辨，正常播放时能听出海浪、车流或当前地点声源，不能压成几乎听不到的底噪；'
         '可将有声室外环境比正常人声低约10—14分贝作为听感目标，非精确混音保证；以讲话时仍能辨认场景声为准，任何瞬时环境声都不遮盖辅音、字句或句尾收声。'
         '不在人声停顿时突然把底噪放大，不用明显抽吸式压低又弹回；环境底声自然连续、疏密随机，不固定几秒重复同一环境声。'
         '只选当前地点真实存在的一两类声源，不为补声音添加额外声源。'
         '所有室外地点按当地环境保留清楚可辨、不过响的背景声，实际临海有可听清的自然海浪；安静室内允许没有明显背景声，不强制添加噪声。脚步声随真实步伐轻微出现，幅度克制。'
         '禁止BGM、配乐、歌曲、节奏音轨、提示音、夸张后期音效、独立旁白或额外可辨认人声；参考音频仅参考音色，不复制其背景杂音。')

def tour_ambience(task,segment):
 data=segment['tour'];theme=data.get('theme',task['tour_settings']['theme'])
 if data.get('cut_policy')=='reframe' and data.get('shot_end_area'):
  return ('【逐镜环境声】第一镜：'+setting(theme,data['area'])+'。第二镜：'+setting(theme,data['shot_end_area'])+'。硬切到新区域后按新位置和遮挡自然改变现场声，原区域声不能继续覆盖全段，同一人物声线和响度自然连贯。'+balance())
 source=setting(theme,data['area'])
 result='【本段环境声】起点或本区域：'+source+'。'
 if data.get('movement')=='walk' and data.get('end_area'):
  result+='终点区域：'+setting(theme,data['end_area'])+'。声场只随真实走近、门洞、舱门、墙体遮挡逐渐变化；进入室内海风和车流自然变远变闷，走到开放甲板海浪应清楚可辨，不在起点提前全量叠放终点声音。'
 else:result+='同一区域内保持相同声源方向、远近和自然可辨的音量，跨段不突然变成另一个声场。'
 return result+balance()

def continuous_ambience(task):
 from shooting import scene_context
 from tour_itinerary import detect_theme
 context=scene_context(task);text=task.get('scene','');key=context.get('id','')
 theme=detect_theme(text,None)
 if context.get('context')=='vehicle':area='car_inside'
 elif any(w in key for w in ('deck','flybridge')):area='deck'
 elif 'pool' in key or '泳池' in text:area='pool'
 elif 'terrace' in key or '露台' in text:area='terrace'
 elif any(w in text for w in ('城市街','街区','车流')):theme='city';area='street'
 elif any(w in text for w in ('甲板','船首')):area='deck'
 elif theme=='city':area='cafe' if '咖啡' in text else 'park' if '公园' in text else 'street'
 elif theme=='coast':area='boardwalk' if any(w in text for w in ('海边','海滨','沙滩')) else 'living'
 elif theme=='factory':area='production'
 else:area='living'
 return '【本场景环境声】'+setting(theme,area)+'。所有连续段延续首段实际声场、远近与音量，不在接缝突然重启环境声。'+balance()
