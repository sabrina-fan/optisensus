import type { TourPlanData, TourThemeId } from './types.ts'
import { poolAreas } from './camera.ts'
import { setting } from './sound.ts'

const deck = ['deck', 'upper', 'bow', 'promenade', 'sunset', 'marina']
const wear: Record<TourThemeId, string> = {
  villa:
    '有人日常居住的别墅，靠垫有轻微压痕、织物有自然褶皱，已有边桌可有一本合上的书或带杯垫的日常杯具；不把每间房摆成同样的酒店样板间，也不凭空堆奢侈品',
  factory:
    '设备维护正常但有轻微操作磨痕；相关产品、原料、周转箱按当前工序少量摆放，有正在加工与已完成的合理区别，不摆一排完全复制的假设备；不能用不相关产品、故障、锈蚀或杂乱来制造生活感',
  city: '有人生活的城市街区，路面有轻微通行磨痕、座椅有细小使用纹理，窗玻璃反射、门口设施和实际通道合理，允许零星真实背景活动；不把街道做成空无一人的影视样板街，也不堆垃圾和污渍',
  yacht:
    '经常维护且有人使用的游艇，坐垫有轻微受压与布纹，甲板有日晒色差和细微鞋底磨痕，系缆和救生设施按船舶真实用途摆放；不是刚拆封的渲染模型，不做锈烂破船',
  cruise:
    '正在正常使用且维护良好的游船，扶手有轻微触摸抛光差异，地板通行处有轻细使用纹理，座椅或餐具布置有自然差异；不全船空置复制，不人为做旧做脏',
  coast:
    '真实有人经过和维护的海滨，步道有细微磨耗与自然色差，干沙仅保留合理方向和尺度的零星脚印；当地已有座椅、停车位和绿化按真实用途存在，不凭空布置拍照道具',
}

function weather(theme: TourThemeId, area: string) {
  if (['yacht', 'cruise'].includes(theme))
    return deck.includes(area)
      ? '开放甲板有轻柔而不恒定的海风，发梢、轻薄衣料随材质偶尔响应；可见海面有与风力、远近尺度一致的连续小浪和细碎反光，不是冻结贴图。停泊船体仅有极轻微浮动，缆绳、护舷与岸边关系稳定。多年维护后的柚木可有轻微日晒褪色、栏杆底座或漆面边缘有细小自然色差与磨耗，仍干净完好；不做锈烂、破损或暴风大浪。自然海浪和轻风声正常播放时清楚可辨，但低于清晰人声，不压过字句。'
      : '船舱无凭空吹入的海风，舷窗外已有海面有细小波纹；木饰、织物和扶手有细微使用纹理，保持清洁，海声隔窗低而闷。'
  if (poolAreas.includes(area))
    return '浅水区水线、身体入水折射与细波正确，站姿双脚着底，坐姿臀部与双脚有台阶或固定座位支撑，不游泳、不潜水、不悬浮；上胸和面部离水。自拍时手机高于水面，他拍时摄影者在池外平视，镜头围绕眼高自然微动，站在干燥安全位置，不为运镜贴近池沿。水面随身体微动作自然起波，不贴静止水纹。浴巾留在岸上。池边干燥台面有明确厚度与支撑，物品不漂浮；水下身体不可穿过池壁或台阶。'
  if (area === 'garden' && theme === 'villa')
    return '泳池水面有轻微真实波纹、池壁折射与反光，池边干湿分界和排水接缝合理；人物站坐在干燥防滑区域，不靠池沿口播。已有绿植、发梢只有间歇微风微动，环境声以轻微水声和当地背景为准。'
  if (theme === 'coast')
    return area === 'car_inside'
      ? '敞篷或开窗时只有温和海风进入，封闭车窗内不让头发飘动；车停稳熄火，窗外已有海面有细浪，不加行驶声。'
      : '沿海有温和间歇海风，发梢与轻薄衣料微动，海面细浪、近岸轻浪泡沫随距离自然变化，步道石材或座椅可有轻微日晒色差；不凭空添加飘叶、暴风或巨浪。'
  if (theme === 'factory')
    return '生产、检验、仓储各区按实际产品布置；设备有合理接缝、按钮和正常维护痕迹，桌边略有磨耗，不用不相关机械填满画面。人走访客通道，环境机器声低于口播。'
  return ['terrace', 'street', 'park', 'market', 'riverside', 'parking'].includes(area)
    ? '根据实际地点已有树叶、草尖或水面呈现微小自然变化，只有间歇微风；湖河只起细波，不生成海浪。没有的元素不添加，不用飞鸟、落叶、扬尘烘托动态。'
    : '室内不凭空加风，发丝、家具不自行摆动；窗光与普通灯光合理叠加，木材、布料、石材有真实细纹和自然反射，不像塑料布景。'
}
function furniture(theme: TourThemeId, area: string) {
  if (
    (theme === 'city' && ['park', 'street', 'riverside'].includes(area)) ||
    ['boardwalk', 'beach'].includes(area)
  )
    return '【本区域物件边界】只保留现场原有公共设施：适用的公共长椅、步道、绿化和原有护栏；公共长椅是裸露木条、石材或金属座面，不放室内抱枕、靠垫、沙发、毛毯、装饰书、摆拍杯碟或产品货箱。生活痕迹只来自路面、椅面正常磨耗与自然植被，不靠新增家居物品制造。'
  if (area === 'cafe')
    return '【咖啡客席物件边界】只在真实桌面放正常杯具、杯垫与少量日常餐具；周围绿荫、桌椅与客人自然分布，不用成排商铺门头当休闲背景。'
  if (['yacht', 'cruise'].includes(theme))
    return deck.includes(area)
      ? '【船上物件边界】只有该处实际固定的船座、护栏、甲板与船用设施；无座垫的栏杆或通道不新增抱枕、杯书、茶桌与货箱，休闲软垫只可在本来配套的船座上出现。'
      : '【船舱物件边界】只用与舱室用途相符的少量日常陈设，不堆仓库货箱、产品墙或工业设备；相关便携小物仅按本镜确认计划出现。'
  return theme === 'villa'
    ? '【区域物件边界】家居靠垫只出现在实际沙发或配套休息椅，餐具只在餐饮区域、浴巾只在池边或更衣位置；不把同一套软装、餐盘和摆件复制到庭院通道、车位、池水与其他区域。'
    : '【区域物件边界】陈设遵循本区域的实际用途与已给场地参考；没有适合支撑和用途的道具不新增，工作痕迹来自本工序真实物料与正常使用设施。'
}
function activity(theme: TourThemeId, area: string) {
  if (area === 'kitchen')
    return '当前只在真实台面保留一两件常用杯具、已折好的擦手巾或正在用的收纳，水槽和台面正常维护；与画面实际活动相符，不强制生火做饭。'
  if (['dining', 'restaurant', 'cafe'].includes(area))
    return '桌面或餐台像正在正常使用，餐巾折痕、杯垫位置和正常分量食物自然；不同餐盘不完全复制，餐具与桌面有真实接触，不为了生活感加残羹污渍。'
  if (poolAreas.includes(area) || (area === 'garden' && theme === 'villa'))
    return '同一泳池有真实干湿边界和轻微水线，已有躺椅上的坐垫略有压痕、岸上已有浴巾自然折叠或搭放；只在合理干燥位置放物，水中不加书杯或浴巾，不把池水做脏。'
  if (['car_inside', 'car_exit', 'parking'].includes(area))
    return '同一辆正常使用并维护良好的车，座椅接触处轻微受压，皮革纹理与脚垫有极轻使用差异；不凭空加垃圾、杯子、乘客或变动车内饰，不做全新塑料车模。'
  return deck.includes(area)
    ? '开放区域只出现适用的地板通行纹理、维护痕迹和真实设施；没有沙发就不加靠垫，没有茶桌就不加杯书。'
    : ''
}

export function environment(data: TourPlanData) {
  const { theme, area, shot_end_area: end } = data
  const physical = (id: string) =>
    '光线符合现场天气与时段，阴影、反射、透视和接触关系一致；高级整洁不等于全新无纹理，物品只保留低调合理的使用痕迹，不刻意做脏做旧。' +
    weather(theme, id)
  const detail = (id: string) =>
    '【正常使用中的场景】环境保持日常维护的舒适程度，同时有少量符合用途的生活或工作痕迹，这些细节来自真实使用，不是满屋杂物，不是全新无人住的样板房。以下只取当前画面实际相关的一两处，不把所有细节堆进每个镜头。' +
    wear[theme] +
    '。' +
    activity(theme, id) +
    furniture(theme, id) +
    '同一地点再次出现，保留同一处痕迹与物件位置；人物未接触的物品不自行移动，细节不逐镜新增。'
  if (data.cut_policy === 'reframe' && end)
    return (
      '【逐镜现场环境】第一镜仅适用：' +
      physical(area) +
      detail(area) +
      '。第二镜仅适用：' +
      physical(end) +
      detail(end) +
      '。硬切后环境声按第二镜位置自然变化，底声清楚可辨但低于人声，人物同一音色连续讲述。第二镜现场声：' +
      setting(theme, end) +
      '。'
    )
  if (data.movement === 'walk')
    return (
      '起点环境只在起点空间适用：' +
      physical(area) +
      '走到终点后，以下仅在终点适用，光线和环境声随真实门洞与遮挡平顺变化：' +
      physical(data.end_area) +
      detail(area) +
      '室内外连接时风只影响实际开放位置，不把室外风吹进封闭室内。'
    )
  return physical(area) + detail(area)
}

export function soundscape(data: TourPlanData) {
  const { theme, area, shot_end_area: end } = data
  const start = setting(theme, area)
  if (data.cut_policy === 'reframe' && end)
    return (
      '【逐镜环境声】第一镜：' +
      start +
      '。第二镜：' +
      setting(theme, end) +
      '。硬切到新区域后按新位置和遮挡自然改变现场声，原区域声不能继续覆盖全段，同一人物声线和响度自然连贯。'
    )
  const change =
    data.movement === 'walk' && data.end_area
      ? '终点区域：' +
        setting(theme, data.end_area) +
        '。声场只随真实走近、门洞、舱门、墙体遮挡逐渐变化；进入室内海风和车流自然变远变闷，走到开放甲板海浪应清楚可辨，不在起点提前全量叠放终点声音。'
      : '同一区域内保持相同声源方向、远近和自然可辨的音量，跨段不突然变成另一个声场。'
  return '【本段环境声】起点或本区域：' + start + '。' + change
}
