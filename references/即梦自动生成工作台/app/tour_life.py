"""Everyday use and conversational emphasis, without compulsory prop acting."""
import re
from balanced_segments import sentences

THEMES={
 'factory':'设备维护正常但有轻微操作磨痕；相关产品、原料、周转箱按当前工序少量摆放，有正在加工与已完成的合理区别，不摆一排完全复制的假设备；不能用不相关产品、故障、锈蚀或杂乱来制造生活感',
 'villa':'有人日常居住的别墅，靠垫有轻微压痕、织物有自然褶皱，已有边桌可有一本合上的书或带杯垫的日常杯具；不把每间房摆成同样的酒店样板间，也不凭空堆奢侈品',
 'yacht':'经常维护且有人使用的游艇，坐垫有轻微受压与布纹，甲板有日晒色差和细微鞋底磨痕，系缆和救生设施按船舶真实用途摆放；不是刚拆封的渲染模型，不做锈烂破船',
 'cruise':'正在正常使用且维护良好的游船，扶手有轻微触摸抛光差异，地板通行处有轻细使用纹理，座椅或餐具布置有自然差异；不全船空置复制，不人为做旧做脏',
 'coast':'真实有人经过和维护的海滨，步道有细微磨耗与自然色差，干沙仅保留合理方向和尺度的零星脚印；当地已有座椅、停车位和绿化按真实用途存在，不凭空布置拍照道具',
 'city':'有人生活的城市街区，路面有轻微通行磨痕、座椅有细小使用纹理，窗玻璃反射、门口设施和实际通道合理，允许零星真实背景活动；不把街道做成空无一人的影视样板街，也不堆垃圾和污渍',
}

def environment(theme,area):
 shared=('【正常使用中的场景】环境保持日常维护的舒适程度，同时有少量符合用途的生活或工作痕迹，'
         '这些细节来自真实使用，不是满屋杂物，不是全新无人住的样板房。以下只取当前画面实际相关的一两处，不把所有细节堆进每个镜头。')
 local=''
 if area in ('kitchen',):
  local='当前只在真实台面保留一两件常用杯具、已折好的擦手巾或正在用的收纳，水槽和台面正常维护；与画面实际活动相符，不强制生火做饭。'
 elif area in ('dining', 'restaurant', 'cafe'):
  local='桌面或餐台像正在正常使用，餐巾折痕、杯垫位置和正常分量食物自然；不同餐盘不完全复制，餐具与桌面有真实接触，不为了生活感加残羹污渍。'
 elif area in ('pool_inside', 'pool_seated', 'pool_edge') or (area=='garden' and theme=='villa'):
  local='同一泳池有真实干湿边界和轻微水线，已有躺椅上的坐垫略有压痕、岸上已有浴巾自然折叠或搭放；只在合理干燥位置放物，水中不加书杯或浴巾，不把池水做脏。'
 elif area in ('car_inside','car_exit','parking'):
  local='同一辆正常使用并维护良好的车，座椅接触处轻微受压，皮革纹理与脚垫有极轻使用差异；不凭空加垃圾、杯子、乘客或变动车内饰，不做全新塑料车模。'
 elif area in ('deck','upper','bow','promenade','sunset','marina'):
  local='开放区域只出现适用的地板通行纹理、维护痕迹和真实设施；没有沙发就不加靠垫，没有茶桌就不加杯书。'
 from tour_daily_realism import props
 return shared+THEMES.get(theme,'当前区域有细微正常使用痕迹，尺度与物件用途真实。')+'。'+local+props(theme,area)+'同一地点再次出现，保留同一处痕迹与物件位置；人物未接触的物品不自行移动，细节不逐镜新增。'

def emphasis(task,segment):
 parts=sentences(segment['text'])
 cues=('关键','重要','记住','注意','核心','其实','放心','真正','所以','一定','重点','品质','质量')
 focus=next((p for p in parts if any(word in p for word in cues)),None)
 anchor=('可稍加重的原句片段：“'+re.sub(r'\s+','',focus)[:45]+'”。此处仅指语气，不增删或重复台词。') if focus else '无明显重点时保持自然交流。'
 return ('【自然口播】人物面部放松，眼神回应镜头，语气随台词有轻微起伏。'
         +anchor+'人声清晰，保持同一音色，轻重变化不影响完整台词和嘴型同步。')


def continuous_environment(task,continuation=False):
 if continuation:
  return '【日常使用痕迹连续】沿用第一段尾帧中已有的生活物件、自然褶皱和轻微使用痕迹，不为了增加生活感添杯书、污渍、道具或改变摆设；正常维护，不把场地改成无人使用的样板间。'
 from shooting import scene_context
 from tour_itinerary import detect_theme
 context=scene_context(task);text=task.get('scene','');key=context.get('id','')
 theme=detect_theme(text,None)
 area='car_inside' if context.get('context')=='vehicle' else 'deck' if any(w in key for w in ('deck','flybridge')) else 'pool' if 'pool' in key else 'terrace' if 'terrace' in key else 'living'
 return environment(theme,area)+'连续口播只在首段确定与当前场景相符的少量痕迹，后续严格沿用，不增加物件数量、不变换位置。'
