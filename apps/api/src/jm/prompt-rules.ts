import { sentences, weightedCount } from './balanced-segments.ts'
import { JmError } from './errors.ts'
import { compactPrompt } from './prompt-budget.ts'
import { JM_SHOOTING_MODES, type JmSegment, type JmShootingMode, type JmTaskRecord } from './types.ts'
import { buildPrompt } from './tour/rules.ts'
import { buildWork, readTourData } from './tour/segment-model.ts'
import { DEFAULTS } from './tour/catalog-options.ts'

export const JM_DEFAULT_WARDROBE = '米白色西装外套，浅色内搭，简洁首饰'
const JM_DEFAULT_SCENE =
  '生活化米色会客室，人物坐在米色双人沙发的一端，背后自然放置靠垫，白天窗边柔和自然光，现场轻微底噪。'

const EMPHASIS_CUES = [
  '关键',
  '重要',
  '记住',
  '注意',
  '核心',
  '其实',
  '放心',
  '真正',
  '所以',
  '一定',
  '重点',
  '品质',
  '质量',
]
const OUTDOOR_CUES = ['户外', '露台', '甲板', '敞篷', '海边步道', '公园', '庭院外']
const INDOOR_CUES = ['封闭车顶', '室内', '会客舱', '客厅', '会客室']
const VEHICLE_CUES = ['车内', '驾驶位', '副驾驶位', '方向盘', '敞篷', '超跑']

const REALISM_TEXT =
  '【真实拍摄质感】整段是现实生活中用相机实拍的真人口播，人物与环境均为真实写实风格。人物保留与参考视频一致的自然皮肤纹理、毛孔、细微肤色差异、真实发丝与眼睛湿润反光，牙齿和嘴唇质感自然；不过度磨皮、美颜、锐化或柔光，不出现塑料皮肤、蜡像脸、假人、数字人渲染感、卡通或游戏CG质感。衣服有真实织物纹理、自然褶皱与重量，皮革、木材、金属、玻璃和水面按实际材质呈现细节与反射；不出现塑料布景、平面贴图、虚拟棚景或过度光滑的物体。人物与背景的光照方向、接触阴影、反射、透视和景深符合真实物理空间，色彩与曝光自然，人物融入现场，不抠图、不贴脸、不悬浮，不用夸张电影滤镜、虚假泛光或过度虚化掩盖背景。'

const FRIENDLY_TEXT =
  '【亲和自然表情】默认像与熟人平常聊天，面部放松、眉眼舒展、有交流感，嘴角允许自然放平，正常讲话时不刻意保持笑容。重要词语可以短暂认真、专注、加重一点，之后回到自然交流，不强行用笑收尾；不皱眉训人、不用命令腔。不全程傻笑、持续提嘴角、露齿或固定咧嘴，不虚假哈哈大笑，不新增笑声、不用笑代替台词，不影响嘴型和说话清晰度。'

const VOICE_TEXT =
  '【自然说话起伏】保持参考人物的音色、口音与身份，音色稳定不等于语调平直。音高、轻重、音量和节奏随语义小幅自然起伏：解释时平和，关键字稍加重、语气略坚定，转折处轻微变化，句尾自然收声；疑问句只按原句语义自然扬起，不机械播报、不突然换声线。按标点自然短停，不拖字、不长停、不抢读，不改总台词和分段时长，不新增笑声或感叹词。'

const CLEAN_OUTPUT_TEXT =
  '【画面限制】所有镜头和背景都无活体动物，包括宠物、鸟类和水中动物。' +
  '【人声与环境声层次】人物说话始终近、清楚、位于听觉前景，环境声保持低于人声但清楚可辨；任何瞬时环境声都不遮盖辅音、字句或句尾收声。环境底声自然连续、不突增或抽吸弹回，只保留当前地点真实存在的一两类声源。禁止BGM、配乐、歌曲、节奏音轨、提示音、夸张后期音效、独立旁白或额外可辨认人声；参考音频仅参考音色，不复制其背景杂音。' +
  '【画面与声音】人物同期口播，嘴型与台词同步；画面全程不出现任何字幕、小字、角标、标题、贴纸、标语或可读文字，不添加插画、画中画、展示屏幕或额外人物。'

const SEAM_TEXT =
  '【接缝优先】这是同一次连续拍摄的延续，不是重新开拍。把已引用的“第一段尾帧”作为本段第0帧的严格画面目标。开头对齐脸部大小与位置、头部角度、视线、嘴唇开合、肩线、双手高度与掌心朝向，以及前后景遮挡、服装褶皱、背景锚点、焦距、曝光与白平衡。开头约0.3秒内不启动新的明显手势或重置身体，同时自然发音、呼吸，不用淡入、叠化、黑帧、闪白或推拉变焦掩盖跳变。'

const ANCHOR_SHARED =
  '三份参考素材分工明确：“人物参考”视频负责人物身份、外貌、五官、发型、年龄、自然神态和动作习惯；' +
  '“第一段尾帧”图片负责画面衔接、服装、场景、光线、机位与初始姿势，不能把尾帧当作唯一的人脸与动作来源；' +
  '“音色参考”音频只负责音色、口音和说话习惯，不决定台词。' +
  '始终引用第一段尾帧，不使用第二段或其他段的尾帧。保持服装款式、颜色、配饰与左右位置，锁定所在地点、家具和已有物品数量与空间关系，不左右翻转、不添加人物。'

export type PromptTaskContext = {
  kind?: JmTaskRecord['kind']
  script?: string
  tourSettings?: JmTaskRecord['tourSettings']
  shootingMode?: JmShootingMode
  wardrobe?: string
  scene: string
  segments: readonly JmSegment[]
}

export function normalizeShootingMode(raw: unknown): JmShootingMode {
  if (raw === undefined || raw === null || raw === '') return 'tripod'
  if (typeof raw === 'string' && (JM_SHOOTING_MODES as readonly string[]).includes(raw)) {
    return raw as JmShootingMode
  }
  throw new JmError('INVALID_JM_INPUT', '请选择固定机位或手机手持自拍', 'invalid_jm_input')
}

function sceneOf(task: PromptTaskContext): string {
  const trimmed = task.scene.trim()
  return trimmed.length > 0 ? trimmed : JM_DEFAULT_SCENE
}

function wardrobeOf(task: PromptTaskContext): string {
  const trimmed = (task.wardrobe ?? '').trim()
  return trimmed.length > 0 ? trimmed : JM_DEFAULT_WARDROBE
}

function isOutdoorScene(scene: string): boolean {
  return (
    OUTDOOR_CUES.some((word) => scene.includes(word)) && !INDOOR_CUES.some((word) => scene.includes(word))
  )
}

function isVehicleScene(scene: string): boolean {
  return VEHICLE_CUES.some((word) => scene.includes(word))
}

function withoutTrailingPeriod(text: string): string {
  return text.replace(/[。]+$/u, '')
}

function visualBlock(task: PromptTaskContext, continuation: boolean): string {
  const scene = withoutTrailingPeriod(sceneOf(task))
  const wardrobe = withoutTrailingPeriod(wardrobeOf(task))
  if (continuation) {
    const mode = task.shootingMode ?? 'tripod'
    const framing =
      mode === 'selfie'
        ? '延续第一段尾帧已有的持机高度、持机手、拍摄距离与角度，不换手、不切换广角，接上后保留呼吸与手腕微动。'
        : '延续第一段尾帧已有固定机位与人物坐姿或站姿，机位与焦距不变，允许自然小幅活动，不切镜、不换景、不左右翻转。'
    return `${SEAM_TEXT}${ANCHOR_SHARED}${framing}`
  }
  return (
    `人物参考视频只用于人物身份、五官、发型、年龄、神态、动作与表情。不要沿用参考视频原有的服装、背景、家具或灯光；` +
    `目标服装：${wardrobe}。目标场景：${scene}。先完成目标换装与换景，再在新服装和新场景中口播。` +
    '参考画面与文字描述冲突时，服装和场景以目标描述为准。服装与场景呈现真实拍摄质感，不把参考图当平面背景贴图。'
  )
}

function cameraBlock(task: PromptTaskContext, continuation: boolean): string {
  const mode = task.shootingMode ?? 'tripod'
  if (continuation) return ''
  if (mode === 'selfie') {
    return (
      '【逐镜眼高平拍】真实手机前置手持自拍口播，同一只手持机保持眼高，另一只手自然放松；' +
      '【单手自拍的步伐感】随呼吸与重心产生轻微自然起伏，不用电影运镜、推拉变焦、转场、切镜、镜像翻转或换手。'
    )
  }
  if (isVehicleScene(sceneOf(task))) {
    return '【逐镜眼高平拍】固定机位车内侧拍，机位、距离与焦距固定，一镜到底，不切镜、不换景、不左右镜像翻转。'
  }
  return '【逐镜眼高平拍】固定机位中近景，一镜到底，不切镜、不换景，人物主要朝向镜头交流，可略微前倾或自然换重心，不镜像翻转。'
}

function environmentBlock(scene: string, continuation: boolean): string {
  if (continuation) {
    return '【日常使用痕迹连续】沿用第一段尾帧中已有的生活物件、光线方向、天气与自然褶皱，不新增物品或改变摆设。'
  }
  const weather = isOutdoorScene(scene)
    ? '开放外景仅保留轻微自然空气与微风响应，光线与已有阴影一致，不新增飘落花叶或飞鸟。'
    : '室内或封闭空间不凭空加风，真实感来自人物自然动作、呼吸和真实材质接触阴影。'
  const vehicle = isVehicleScene(scene) ? '车辆停稳在独立停车区域并熄火，不模拟行驶或鸣笛。' : ''
  return `【现场自然变化】同一地点、同一布局与机位。${vehicle}${weather}`
}

function emphasisBlock(text: string): string {
  const parts = sentences(text)
  const focus = parts.find((part) => EMPHASIS_CUES.some((cue) => part.includes(cue)))
  const cleaned = focus ? focus.replace(/\s+/gu, '').slice(0, 45) : ''
  const anchor =
    cleaned.length > 0
      ? `可稍加重的原句片段：“${cleaned}”。此处仅指语气，不增删或重复台词。`
      : '无明显重点时保持自然交流。'
  return `【自然口播】人物面部放松，眼神回应镜头，语气随台词有轻微起伏。${anchor}`
}

function endingBlock(index: number, total: number): string {
  if (index === total) return '结尾自然收声，闭嘴短暂停留。'
  const tailNote =
    '本段最后一句必须完整念完并自然收声，再结束画面；末句过程中逐渐收小手势，最后约0.3秒不启动新手势、不快速转头，手部稳定在自然位置。'
  if (index > 1) {
    return `${tailNote}在不突变的前提下自然回到第一段尾帧的头部、肩线与双手附近位置，为后续段留出衔接。`
  }
  return tailNote
}

function segmentMeta(segment: JmSegment): { index: number; text: string; duration: number } {
  const index = typeof segment.index === 'number' && Number.isInteger(segment.index) ? segment.index : 1
  const text = typeof segment.text === 'string' ? segment.text : ''
  const duration = typeof segment.duration === 'number' && segment.duration > 0 ? segment.duration : 5
  return { index, text, duration }
}

export function automaticPrompt(task: PromptTaskContext, segment: JmSegment): string {
  const { index, text, duration } = segmentMeta(segment)
  const continuation = index > 1
  const scene = sceneOf(task)
  const wardrobe = wardrobeOf(task)
  const rate = weightedCount(text) / duration
  const pacing =
    `本段口播节奏约${rate.toFixed(2)}字/秒，均匀自然地在${duration}秒内说完本段台词；不抢读、不拖慢、不增删台词。` +
    '开头及时开口，末句必须完整说完，末字收音后才结束画面，音色参考不决定台词或语速。'
  const body =
    `生成${duration}秒9:16竖屏真人纯口播，这是长视频第${index}段。` +
    `${visualBlock(task, continuation)}${cameraBlock(task, continuation)}${FRIENDLY_TEXT}` +
    `${environmentBlock(scene, continuation)}${emphasisBlock(text)}${VOICE_TEXT}${REALISM_TEXT}` +
    `音色参考只参考音色、口音和说话习惯，不复述音频内容，不使用对标视频的音色。下列台词逐字完整说出，不增删、不跳句，人物嘴型与发音同步。` +
    `${CLEAN_OUTPUT_TEXT}${pacing}台词：“${text}”${endingBlock(index, task.segments.length)}`
  return compactPrompt(body, [text, wardrobe, scene, task.scene])
}

// Resolve the route once for the entire edit, so the editor, saved task and next round agree.
export function prepareAutomaticPrompts(task: PromptTaskContext) {
  if (task.kind === 'tour' && task.segments.every((segment) => readTourData(segment)?.area.trim())) {
    const work = buildWork(task.segments)
    const settings = task.tourSettings ?? DEFAULTS
    return (_segment: JmSegment, position: number) =>
      buildPrompt(work, work[position]!, settings, task.script ?? '')
  }
  return (segment: JmSegment) => automaticPrompt(task, segment)
}

export function promptOverride(segment: JmSegment): string | null {
  const override = segment.prompt_override
  return typeof override === 'string' && override.trim().length > 0 ? override : null
}

export function promptFor(task: PromptTaskContext, segment: JmSegment): string {
  return promptOverride(segment) ?? prepareAutomaticPrompts(task)(segment, segmentMeta(segment).index - 1)
}
