import { presetFor, type ScenePreset } from './prompt-scenes.ts'
import { environment } from './prompt-environment.ts'
import { createHash } from 'node:crypto'
import { copy } from './prompt-copy.ts'
import { roundHalfEven, weightedCount } from './balanced-segments.ts'
import { JmError } from './errors.ts'
import { compactPrompt } from './prompt-budget.ts'
import { JM_SHOOTING_MODES, type JmSegment, type JmShootingMode, type JmTaskRecord } from './types.ts'
import { buildPrompt } from './tour/rules.ts'
import { buildWork, readTourData } from './tour/segment-model.ts'
import { JM_DEFAULT_WARDROBE } from './tour/outfit.ts'
import { DEFAULTS } from './tour/catalog-options.ts'

// Match the initial round stored by JmTask and appearance copies.
export const JM_INITIAL_ROUND_KEY = 'r1'
export { JM_DEFAULT_WARDROBE }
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
export type PromptTaskContext = {
  generationState?: JmTaskRecord['generationState']
  spent?: number
  id?: string
  roundKey?: string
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

function daylight(task: PromptTaskContext) {
  if (task.tourSettings?.style === 'warm') return copy.afternoon
  const seed = (task.id ?? '') + (task.roundKey ?? '')
  return createHash('sha256').update(seed).digest().readUInt32BE(0) % 2 === 0 ? copy.morning : copy.afternoon
}

function firstScene(scene: string, wardrobe: string, selfie: boolean, preset?: ScenePreset): string {
  const visual = copy.visual.replace(/\{(wardrobe|scene)\}/gu, (_, key) =>
    key === 'wardrobe' ? wardrobe : scene,
  )
  const angle = preset?.angle
  const mode = selfie ? copy.selfie : angle ? copy.vehicle.replace('{angle}', angle) : copy.tripod
  return (
    visual +
    copy.frame +
    (selfie ? copy.selfieEye : copy.tripodEye) +
    mode.replace('{posture}', preset?.posture ?? '原地站立')
  )
}

function continuationScene(selfie: boolean, preset?: ScenePreset) {
  const posture = preset?.posture ? '人物继续' + preset.posture + '，不突然站立或更换座位。' : ''
  const car = preset?.angle ? copy.carAnchor + copy.outsideAnchor : ''
  const roof = preset?.convertible ? copy.openAnchor : ''
  const yacht = preset?.id.startsWith('luxury-yacht') ? copy.yachtAnchor : ''
  return copy.anchor + posture + car + roof + yacht + (selfie ? copy.selfieContinue : copy.tripodContinue)
}
function resolveScene(task: PromptTaskContext, scene: string) {
  const preset = presetFor(scene)
  if (!preset?.angle || !scene.includes('人物坐在副驾驶位')) return preset
  const begun =
    task.spent ||
    task.segments.some(
      (s) => s.file || s.status === 'submitted' || s.status === 'submitting' || s.status === 'uncertain',
    )
  return begun
    ? {
        ...preset,
        posture: '坐在停稳超跑的副驾驶位',
        angle:
          '沿用第一段尾帧实际机位、人物座位与内饰方向，不改变原有副驾驶位，不重新摆设方向盘、中控和座椅。',
      }
    : preset
}

// Numbered prefixes form their own sentence here. Attach punctuation-only
// fragments to the preceding spoken sentence before choosing the emphasis.
function emphasisSentence(text: string) {
  const parts: string[] = []
  const endings = /(?:[。！？!?]+|\.(?=\p{White_Space}|$)|\n+)[”’」』）》)\]"']*[ \t\r\n]*/gu
  let start = 0
  for (const match of text.matchAll(endings)) {
    const end = match.index + match[0].length
    const part = text.slice(start, end)
    if (weightedCount(part)) parts.push(part)
    else if (parts.length) parts[parts.length - 1] += part
    else continue
    start = end
  }
  const tail = text.slice(start)
  if (weightedCount(tail)) parts.push(tail)
  else if (parts.length) parts[parts.length - 1] += tail
  return parts.find((part) => EMPHASIS_CUES.some((cue) => part.includes(cue)))
}
function emphasisBlock(text: string) {
  const focus = emphasisSentence(text)
  const cleaned = focus
    ? Array.from(focus.replace(/\p{White_Space}/gu, ''))
        .slice(0, 45)
        .join('')
    : ''
  const anchor =
    cleaned.length > 0
      ? `可稍加重的原句片段：“${cleaned}”。此处仅指语气，不增删或重复台词。`
      : '无明显重点时保持自然交流。'
  return copy.speech + anchor + copy.clarity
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

  const source = task.scene.trim() || copy.scene
  const preset = resolveScene(task, source)
  const scene = preset?.description ?? source
  const selfie = task.shootingMode === 'selfie'
  const wardrobe = task.wardrobe?.trim() || JM_DEFAULT_WARDROBE
  const setting = environment(source, preset, continuation, daylight(task))
  const camera = continuation
    ? continuationScene(selfie, preset)
    : firstScene(scene, wardrobe, selfie, preset)
  const visual = camera + copy.friendly + copy.acting + setting.visual
  // Exact halfway values at two decimal places are odd multiples of 1/8.
  const speed = weightedCount(text) / duration
  const rate = (Number.isInteger(speed * 8) ? roundHalfEven(speed, 2) : speed).toFixed(2)
  const pacing = copy.pacing.replace('{rate}', rate).replace('{duration}', String(duration))
  const ending = index === task.segments.length ? copy.end : copy.next + (continuation ? copy.middle : '')
  const body =
    `生成${duration}秒9:16竖屏真人纯口播，这是长视频第${index}段。` +
    visual +
    emphasisBlock(text) +
    copy.voice +
    copy.realism +
    copy.reference +
    copy.animals +
    setting.sound +
    copy.balance +
    copy.clean +
    pacing +
    `台词：“${text}”` +
    ending
  return compactPrompt(body, [text, wardrobe, scene, task.scene])
}

// Resolve the route once for the entire edit, so the editor, saved task and next round agree.
export function prepareAutomaticPrompts(task: PromptTaskContext) {
  if (task.kind === 'tour') {
    if (task.segments.some((segment) => !readTourData(segment)?.area.trim())) return () => ''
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
