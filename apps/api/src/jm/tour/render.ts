import { weightedCount } from '../balanced-segments.ts'
import { compactTour, texture, expression, realism, voice, balance } from './wording.ts'
import { JmError } from '../errors.ts'
import { cameraAt, daylight, gaze } from './camera.ts'
import { baseWardrobe, outfitText, usesFirstWardrobe } from './outfit.ts'
import { THEMES, areaOf } from './catalog.ts'
import { delivery } from './delivery.ts'
import { actionFor, endingPrompt } from './ending.ts'
import { environment, soundscape } from './environment.ts'
import { isJsonRecord } from './json.ts'
import { journey } from './scene-route.ts'
import { productOf } from './settings.ts'
import { shotSeconds, styleLine } from './shots.ts'
import type { WorkSegment } from './segment-model.ts'
import type { TourPlanData, TourSettings, TourShot } from './types.ts'

const restrictions: Record<string, string> = {
  pool_inside: '本段是泳池浅水区站立自拍，始终双脚着底，不游泳；手机高于水面，同一持机手，浴巾留在岸上。',
  pool_seated:
    '本段在浅水台阶或固定水中座位坐稳拍摄，有臀部和足部支撑，上胸与脸离水，不游泳、不蹬水；使用本段选定自拍或他拍方式，浴巾留在岸上。',
  pool_edge:
    '本段采用人物在泳池内、摄影者从池外平视的他拍中景，胸肩和前臂可见，前方是干燥池边台面，后方是实际泳池与植物；不照搬样图人物、墨镜、纹身、蛋糕或蜡烛，不强制夜景蓝灯，具体时段以本条场景设置为准。',
}
function clothes(data: TourPlanData, shared: boolean) {
  const selected = outfitText(data)
  return (
    '本段唯一服装：' +
    selected +
    '。同一人物身份、脸型、发型、年龄与音色不变。' +
    (data.outfit_mode === 'base'
      ? '沿用原服装时，切到新场景也保持这套服装的颜色、领型、袖长、面料纹理和版型。'
      : '本段按已确认的服装拍摄，换装只在硬切离场期间发生。') +
    (data.cut_policy === 'reframe' && data.shot_end_area
      ? '【以下起点活动限制仅用于第一镜，第二镜按其已选区域与真实支撑拍摄，不锁在起点】'
      : '') +
    (data.theme === 'villa' && data.area === 'garden'
      ? '本段是泳池边干燥步道自然走路，不下水、不游泳，衣服与本段确认造型一致。'
      : (restrictions[data.area] ?? '')) +
    (shared
      ? '【跨段服装】本段沿用第一段同一套实体衣服。从首帧起保持相同颜色、领型、门襟、纽扣、袖长、面料纹理和版型。如附有“首段服装参考”，只取其中可见的衣服细节，未入镜的部分按已选服装描述。当前场景、机位、人物外貌和动作各按对应设置与素材。切景时衣服不变。'
      : '')
  )
}
function scene(data: TourPlanData, settings: TourSettings, script: string) {
  const area = areaOf(data.theme, data.area)
  if (!area) throw new JmError('JM_TOUR_PLAN_INVALID', '分镜区域不属于当前主题，请重新规划')
  const product = productOf(settings, script)
  const detail =
    data.theme === 'factory'
      ? '背景仅保留' +
        product.title +
        '的相关陈设：' +
        product.details +
        '。符合实际用途的背景工序：' +
        product.process +
        '。'
      : area.description + '。'
  return (
    '场景：' +
    THEMES[data.theme].title +
    ' · ' +
    area.title +
    '。' +
    area.description +
    '。' +
    detail +
    (settings.extras ? '背景可有符合区域用途的工作人员、顾客或路人，各自自然活动。' : '画面只有主人物出镜。')
  )
}
function beats(work: readonly WorkSegment[], item: WorkSegment, shots: TourShot[]) {
  const data = item.tour
  return shots
    .map((shot, index) => {
      const area = index ? data.shot_end_area || data.area : data.area
      const action = actionFor(work, item.position, area, index < shots.length - 1)
      const repeat = cameraAt(data, area).hand
        ? '延续当前自然口播与步伐或原有固定支撑，手持起伏随实际步伐变化，原地只留呼吸和手腕微动；完整句末自然收稳。'
        : '继续沿安全路线随行，步伐有轻微起伏。人物短停或保持坐姿时摄影者自然侧移，保留视差。句末自然收稳。'
      const length = shot.end - shot.start
      const count = Math.max(1, Math.ceil(length / 7.5))
      const time = (n: number) => shotSeconds(shot.start + (length * n) / count)
      return Array.from(
        { length: count },
        (_, n) => time(n) + '—' + time(n + 1) + '秒：' + (n ? repeat : action),
      ).join('')
    })
    .join('')
}
function continuity(work: readonly WorkSegment[], item: WorkSegment, shots: TourShot[]) {
  return (
    '【连续走路口播】' +
    (item.tour.cut_policy === 'continuous'
      ? '本段采用连续镜头，按当前拍法手持跟随，走动时保留可见的脚步起伏，禁止反打、插入空镜或重置人物位置。'
      : '本段按时间表在完整句子结束后硬切一次，第二镜直接在已选区域从人物镜头开始。') +
    '镜头始终面向主人物；背景随真实步伐自然变化。禁止为展示场地转镜、扫景、拍空镜或拍特写。在适合步行处自然走路口播，空闲手放松，不拿放、指向或触摸道具，不倚靠栏杆，不进食或操作设备，不因动作停止口播。车内、浅水及明确坐拍保留固定支撑。整句完整、嘴型同步，切前自然收稳，切后从下一整句开始。' +
    endingPrompt(work, item.position) +
    '【人物步行时间轴】' +
    beats(work, item, shots)
  )
}
const secondsDecimal = new Intl.NumberFormat('en-US', {
  minimumFractionDigits: 2,
  maximumFractionDigits: 2,
  roundingMode: 'halfEven',
  useGrouping: false,
})
function schedule(item: WorkSegment, shots: TourShot[]) {
  const timeline = shots
    .map(
      (shot) => shot.start + '—' + shot.end + '秒：' + shot.description + '，对应台词“' + shot.text + '”。',
    )
    .join('')
  const rate = secondsDecimal.format(weightedCount(item.text) / item.duration)
  return (
    '本段只有' +
    shots.length +
    '个确认镜头，按以下时间安排：' +
    timeline +
    '按约' +
    rate +
    '字/秒自然说完本段，嘴型同步，不抢读、拖字或加旁白。背景声正常可辨但低于人声，无BGM、配乐、后期音效或可辨路人台词。画面无字幕、角标、可读文字、插画或画中画。完整台词：“' +
    item.text +
    '”。末字说完再结束，不增删、不跳句、不抢读下一段。'
  )
}
function savedProduct(item: WorkSegment) {
  const deps = item.raw.reference_dependencies
  if (!isJsonRecord(deps) || !isJsonRecord(deps.product)) return false
  const product = deps.product
  return !product.stale && Boolean(product.platform_version_id)
}
export type TourAttachments = { hasLocationReference: boolean; hasProductReference: boolean }
export function renderTour(
  work: readonly WorkSegment[],
  item: WorkSegment,
  settings: TourSettings,
  script: string,
  { shots, attachments }: { shots: TourShot[]; attachments?: TourAttachments },
) {
  const { tour: data, position, duration, text } = item
  const camera = cameraAt(data)
  const prompt = [
    '生成' + duration + '秒9:16竖屏480P Seedance 2.5样片，这是“场景带看”第' + (position + 1) + '段。',
    camera.owner,
    camera.instruction,
    '【画面限制】所有镜头和背景都无活体动物，包括宠物、鸟类和水中动物。文案和产品参考里的动物仅用于理解台词或商品类别，不作为出镜对象。',
    position ? '上一段完整收声后直接硬切到本段选定区域。' : '首帧直接在所选区域开始，不先拍环境。',
    gaze,
    scene(data, settings, script),
    clothes(data, usesFirstWardrobe(work[0]!, item)),
    styleLine(data.theme, settings.style),
    '已提供场地参考时以参考的真实建筑、材质和布局为准，风格配置仅作相容补充，不改造成另一场地。',
    data.theme === 'factory'
      ? '真实工作参观氛围，产品、工序和场地规模是背景重点，交流仍放松亲和；只在实际工作区出现工业设施、周转箱和作业人员。'
      : '本主题是轻松愉快、舒适宜人的休闲时光，人物像和朋友分享日常，环境有绿意、自然光与可使用的休闲空间。城市以公园、树荫、滨水和咖啡外摆的生活体验为主；游艇以看海、甲板休息与舱内放松为主；别墅以居住、庭院和泳池生活为主，仅取当前主题相关内容。即使台词讲生意，也不把休闲地点改造成批发商铺、物流园、生产车间或产品展销场。',
    texture,
    daylight(settings.style === 'warm' || (data.seed ?? 0) % 2 === 1),
    '人物参考视频只取同一人物身份、五官、发型、年龄与自然表情；不沿用原服装、动作、场景或台词。音色参考是唯一声音样本，保持同一人的音色、口音、音区与咬字；不复述参考音频。',
    attachments?.hasLocationReference ? '场地参考只用于实际布局、材质和光线；镜头不脱离人物。' : '',
    (attachments?.hasProductReference ?? savedProduct(item))
      ? '产品参考只用于确认背景中原有相关产品的形状、颜色和材质；不单独拍摄或让人物拿取。'
      : '',
    journey(work, item),
    continuity(work, item, shots),
    delivery(text),
    environment(data),
    expression,
    realism,
    voice,
    soundscape(data),
    balance,
    '补充要求仅用于服装、场景与口播语气，始终遵守当前拍法的自然手持感与眼高平拍：' +
      settings.notes +
      '；' +
      data.notes +
      '。',
    schedule(item, shots),
  ].join('')
  return compactTour(prompt, [
    text,
    baseWardrobe(data),
    data.outfit_custom,
    settings.notes,
    data.notes,
    settings.product_details,
  ])
}
