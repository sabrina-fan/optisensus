import { applyCameraPrompt, parseCameraControl } from '../../../lib/camera/camera-control.ts'
import type { ModelCapability } from '../../../lib/model-settings-types.ts'
import { field, type planNode } from './canvas-node-plan.ts'

type Meta = Record<string, unknown>
type Plan = ReturnType<typeof planNode>
type Profile = Pick<ModelCapability, 'modelId' | 'profileKey' | 'configVersion'> &
  Partial<Pick<ModelCapability, 'parameters'>>

export function nodePurpose(kind: string) {
  if (kind === 'text') return 'text.generate'
  if (kind === 'audio') return 'speech.synthesize'
  return 'media.generate'
}

function speech(text: string, meta: Meta, profile: Profile) {
  const key = profile.modelId.toLowerCase()
  if (key === 'glm-tts' && text.length > 1024) throw new Error('GLM-TTS 文本不能超过 1024 个字符')
  if (/clone|design/u.test(key) || meta.mimoVoiceDesignPrompt)
    throw new Error('当前语音网关不支持节点克隆或音色设计')
  const preset = voicePreset(key)
  return voiceSettings(text, meta, preset, profile.parameters?.voice)
}
function voicePreset(key: string) {
  const presets = [
    { match: key === 'glm-tts', prefix: 'glmTts', voice: 'tongtong' },
    { match: key.includes('gemini'), prefix: 'geminiTts', voice: 'Kore' },
    { match: key.includes('mimo'), prefix: 'mimoTts', voice: '冰糖' },
    { match: key.includes('grok'), prefix: 'grokTts', voice: 'eve' },
    {
      match: /^(?:minimax-)?speech-(?:0[12]|2\.[68])-(?:hd|turbo)$/u.test(key),
      prefix: 'miniMaxTts',
      voice: 'female-yujie',
    },
  ]
  return presets.find((p) => p.match) ?? { prefix: 'audio', voice: 'alloy' }
}
function authorizedVoice(
  meta: Meta,
  preset: ReturnType<typeof voicePreset>,
  schema: ModelCapability['parameters'][string] | undefined,
) {
  const voice = field(meta[preset.prefix + 'Voice']) || field(schema?.default) || preset.voice
  if (schema?.type === 'enum' && !schema.enum?.includes(voice))
    throw new Error('该音色未授权，请核对节点或档案音色')
  if (!/^[A-Za-z0-9._:-]{1,128}$/u.test(voice)) throw new Error('该音色需要网关授权别名')
  return voice
}

function voiceSettings(
  text: string,
  meta: Meta,
  preset: ReturnType<typeof voicePreset>,
  schema: ModelCapability['parameters'][string] | undefined,
) {
  const voice = authorizedVoice(meta, preset, schema)
  const rate = Number(meta[preset.prefix + 'Speed'] ?? 1)
  if (!(rate >= 0.5 && rate <= 2)) throw new Error('语速超出网关范围')
  return { synthesis: { text, voice, rate }, parameters: speechOptions(meta, preset.prefix) }
}
function speechOptions(meta: Meta, prefix: string) {
  const parameters: Meta = {}
  const instructions = field(meta.audioInstructions).trim()
  if (instructions && ['audio', 'mimoTts'].includes(prefix)) parameters.instructions = instructions
  const format = field(meta[prefix + 'Format'])
  if (format) parameters.response_format = format
  if (prefix === 'grokTts' && meta.grokTtsLanguage) parameters.language = field(meta.grokTtsLanguage)
  return parameters
}

function cameraDirection(prompt: string, value: unknown) {
  if (value === undefined) return prompt
  const control = parseCameraControl(value)
  if (!control.ok) throw new Error(control.reason)
  return applyCameraPrompt(prompt, control.value)
}

function visual(plan: Plan, meta: Meta, profile: Profile) {
  const { kind, prompt, references } = plan
  if (!['image', 'video'].includes(kind)) throw new Error('不支持的生成模式')
  if (kind === 'image' && references.some((r) => r.role !== 'reference'))
    throw new Error('图片生成只支持图片参考')
  const parameters: Meta = { prompt: cameraDirection(prompt, meta.cameraControl) }
  if (kind === 'video') videoParameters(parameters, meta, profile)
  else if (meta.quality) parameters.quality = field(meta.quality)
  const count = Number(meta.count ?? 1)
  if (!Number.isSafeInteger(count) || count < 1 || count > 10) throw new Error('生成数量无效')
  return {
    kind,
    count,
    parameters,
    references,
    ...dimensions(meta),
  }
}

export function nodeRequest(plan: Plan, meta: Meta, profile: Profile): Meta {
  const { kind, prompt, references } = plan
  if (field(meta.model) && meta.model !== profile.modelId)
    throw new Error('请使用节点指定模型 ' + field(meta.model))
  const model = { purpose: nodePurpose(kind), profileKey: profile.profileKey }
  validateOptions(meta)
  if (kind === 'text' || kind === 'audio') {
    if (references.length) throw new Error('当前网关不支持此节点的媒体引用，已阻止提交')
    if (kind === 'text') {
      if (Number(meta.count ?? 1) !== 1) throw new Error('暂不支持批量生成文本')
      return { ...model, parameters: {}, input: { messages: [{ role: 'user', content: prompt }] } }
    }
    const { synthesis, parameters } = speech(prompt, meta, profile)
    return { model: { ...model, parameters }, synthesis }
  }
  return { ...model, ...visual(plan, meta, profile) }
}

function dimensions(meta: Meta) {
  const size = field(meta.size)
  const pixels = /^([1-9]\d{0,3})x([1-9]\d{0,3})$/u.exec(size)
  if (pixels) {
    const width = Number(pixels[1])
    const height = Number(pixels[2])
    const divisor = gcd(width, height)
    return {
      aspectRatio: width / divisor + ':' + height / divisor,
      resolution: Math.min(width, height) + 'p',
    }
  }
  const aspectRatio = field(meta.aspectRatio) || (size.includes(':') ? size : '')
  const resolution = field(meta.resolution) || (size.includes(':') ? '' : size)
  return { ...(aspectRatio ? { aspectRatio } : {}), ...(resolution ? { resolution } : {}) }
}
function videoDuration(secondsValue: unknown, profile: Profile) {
  const seconds = Number(secondsValue)
  if (!Number.isFinite(seconds) || (seconds <= 0 && seconds !== -1)) throw new Error('视频时长无效')
  return { [profile.parameters?.durationSec ? 'durationSec' : 'duration']: seconds }
}

function videoParameters(parameters: Meta, meta: Meta, profile: Profile) {
  if (meta.seconds !== undefined) Object.assign(parameters, videoDuration(meta.seconds, profile))
  if (meta.generateAudio !== undefined)
    parameters.generateAudio = meta.generateAudio === true || meta.generateAudio === 'true'
  if (meta.negativePrompt) parameters.negativePrompt = field(meta.negativePrompt)
  if (meta.vquality) parameters.quality = field(meta.vquality)
  if (meta.mode) parameters.mode = field(meta.mode)
}

function gcd(a: number, b: number): number {
  return b === 0 ? a : gcd(b, a % b)
}

function validateOptions(meta: Meta) {
  if (
    ['workflowRef', 'klingImageNodeIds', 'videoElementList', 'videoMultiPrompt'].some((key) =>
      Array.isArray(meta[key]) ? meta[key].length : meta[key],
    ) ||
    meta.multiShot === true ||
    meta.multiShot === 'true'
  )
    throw new Error('该节点含尚未映射的高级参数，已阻止提交')
}
