import { isVideoPurpose } from '../../../lib/video-generation-types.ts'
import { publishedVideo, publishedModeError, videoFrames } from '../../../lib/video-generation-policy.ts'
import { asRecord } from '../../../lib/identity-client.ts'
import { prefixedPrompt } from '../../../lib/ic-generation-prompt.ts'
import { applyCameraPrompt, parseCameraControl } from '../../../lib/camera/camera-control.ts'
import type { ModelCapability } from '../../../lib/model-settings-types.ts'
import { field, type planNode } from './canvas-node-plan.ts'

type Meta = Record<string, unknown>
type Plan = ReturnType<typeof planNode>
type Profile = { generation?: unknown } & Pick<ModelCapability, 'modelId' | 'profileKey' | 'configVersion'> &
  Partial<Pick<ModelCapability, 'parameters' | 'provider' | 'purpose' | 'capabilities'>>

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

function visual(plan: Plan, meta: Meta, profile: Profile, system: string) {
  const { kind, prompt, references } = plan
  if (!['image', 'video'].includes(kind)) throw new Error('不支持的生成模式')
  if (kind === 'image' && references.some((r) => r.role !== 'reference'))
    throw new Error('图片生成只支持图片参考')
  const parameters: Meta = { prompt: prefixedPrompt(cameraDirection(prompt, meta.cameraControl), system) }
  if (kind === 'video') videoParameters(parameters, meta, profile)
  else if (meta.quality) parameters.quality = field(meta.quality)
  const count = Number(meta.count ?? 1)
  if (!Number.isSafeInteger(count) || count < 1 || count > 10) throw new Error('生成数量无效')
  const size = visualSize(plan, profile, meta, parameters, count)
  return { kind, count, parameters, references, ...size }
}

function visualSize(plan: Plan, profile: Profile, meta: Meta, parameters: Meta, count: number) {
  if (plan.kind === 'video' && profile.generation !== undefined) {
    const spec = publishedVideo(profile.generation, profile.provider)
    if (!spec) throw new Error('模型视频档案无效')
    if (spec.resolutions.length) return publishedSize(spec, plan, profile, meta, parameters)
  }
  if (plan.kind === 'video' && profile.provider === 'seedance')
    return seedanceSize(meta, parameters, plan.references, count)
  return legacySize(meta, profile, parameters)
}
export type VideoOptions = Partial<Record<'seconds' | 'watermark' | 'generateAudio' | 'mode', string>>

function videoPurpose(profile: Profile) {
  if (profile.purpose === undefined) return 'media.generate'
  if (!isVideoPurpose(profile.purpose)) throw new Error('视频模型用途无效')
  return profile.purpose
}

export function nodeRequest(
  plan: Plan,
  meta: Meta,
  profile: Profile,
  systemPrompt = '',
  options?: VideoOptions,
): Meta {
  const { kind, prompt, references } = plan
  if (field(meta.model) && meta.model !== profile.modelId)
    throw new Error('请使用节点指定模型 ' + field(meta.model))
  const purpose = kind === 'video' ? videoPurpose(profile) : nodePurpose(kind)
  const model = { purpose, profileKey: profile.profileKey }
  validateOptions(meta)
  if (kind === 'text') return { ...model, ...textRequest(plan, profile, systemPrompt.trim()) }
  if (kind === 'audio') {
    if (references.length) throw new Error('当前网关不支持此节点的媒体引用，已阻止提交')
    const { synthesis, parameters } = speech(prompt, meta, profile)
    return { model: { ...model, parameters }, synthesis }
  }
  const settings = kind === 'video' ? videoSettings(meta, options, profile) : meta
  return { ...model, ...visual(plan, settings, profile, systemPrompt) }
}

function publishedSize(
  spec: NonNullable<ReturnType<typeof publishedVideo>>,
  plan: Plan,
  profile: Profile,
  meta: Meta,
  parameters: Meta,
) {
  const count = Number(meta.count ?? 1)
  const refs = plan.references
  if (
    count > spec.maxCount ||
    refs.length > spec.maxReferences ||
    refs.some((r) => !spec.roles.some((role) => role === r.role))
  )
    throw new Error('数量或参考素材超出档案范围')
  const { resolution, size } = publishedResolution(spec.resolutions, meta, parameters)
  const aspectRatio = publishedRatio(profile, refs, parameters, size.aspectRatio, spec.aspectRatios)
  if (Object.keys(parameters).some((k) => !Object.hasOwn(profile.parameters ?? {}, k)))
    throw new Error('模型未发布该视频参数')
  return { resolution, ...(aspectRatio ? { aspectRatio } : {}) }
}

function seedanceResolution(meta: Meta, parameters: Meta) {
  const size = dimensions(meta)
  const quality = field(meta.vquality).replace(/p$/u, '')
  const resolution = quality ? quality + 'p' : size.resolution
  if (parameters.draft && resolution !== '480p') throw new Error('草稿仅支持 480p')
  if (!resolution || !['480p', '720p', '1080p'].includes(resolution))
    throw new Error('请选择有效的视频分辨率')
  if (quality && size.resolution && resolution !== size.resolution) throw new Error('节点分辨率冲突')
  return { resolution, size }
}

function seedanceSize(meta: Meta, parameters: Meta, refs: Plan['references'], count: number) {
  if (count !== 1) throw new Error('直连视频仅支持单份')
  const { resolution, size } = seedanceResolution(meta, parameters)
  const frames = videoFrames('seedance', refs, size.aspectRatio, ['adaptive'])
  if (frames?.error) throw new Error(frames.error)
  return { resolution, aspectRatio: frames ? frames.aspectRatio : size.aspectRatio }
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
  const ratio = size.includes(':') || size === 'adaptive'
  const aspectRatio = field(meta.aspectRatio) || (ratio ? size : '')
  const resolution = field(meta.resolution) || (ratio ? '' : size)
  return { ...(aspectRatio ? { aspectRatio } : {}), ...(resolution ? { resolution } : {}) }
}
function videoDuration(secondsValue: unknown, profile: Profile) {
  const seconds = Number(secondsValue)
  if (!Number.isFinite(seconds) || (seconds <= 0 && seconds !== -1)) throw new Error('视频时长无效')
  checkLegacyDuration(seconds, profile)
  checkBounds(seconds, profile.parameters ?? {})
  return durationParameter(seconds, profile.parameters ?? {})
}

function durationParameter(seconds: number, fields: ModelCapability['parameters']) {
  const key = fields.durationSec ? 'durationSec' : 'duration'
  const schema = fields[key]
  if (schema?.type === 'enum' && !schema.enum?.includes(String(seconds))) throw new Error('未发布的视频时长')
  return { [key]: schema?.type === 'enum' || schema?.type === 'string' ? String(seconds) : seconds }
}

function videoParameters(parameters: Meta, meta: Meta, profile: Profile) {
  applyDuration(meta, profile, parameters)
  videoFlags(parameters, meta, profile)
  if (meta.negativePrompt) parameters.negativePrompt = field(meta.negativePrompt)
  if (meta.vquality && !profile.generation && profile.provider !== 'seedance')
    parameters.quality = field(meta.vquality)
  if (profile.parameters?.draft?.type === 'boolean' && ['draft', 'std'].includes(field(meta.mode)))
    parameters.draft = meta.mode === 'draft'
  else if (meta.mode) parameters.mode = field(meta.mode)
}

function videoFlags(parameters: Meta, meta: Meta, profile: Profile) {
  for (const key of ['generateAudio', 'watermark']) {
    if (meta[key] === undefined) continue
    if (profile.parameters && profile.parameters[key]?.type !== 'boolean')
      throw new Error('模型未发布参数 ' + key)
    if (!new Set<unknown>([true, false, 'true', 'false']).has(meta[key]))
      throw new Error('无效布尔参数 ' + key)
    parameters[key] = meta[key] === true || meta[key] === 'true'
  }
}
function gcd(a: number, b: number): number {
  return b === 0 ? a : gcd(b, a % b)
}

function validateOptions(meta: Meta) {
  if (
    [
      'workflowRef',
      'klingImageNodeIds',
      'klingMultiPrompt',
      'klingElementList',
      'videoElementList',
      'videoMultiPrompt',
    ].some((key) => (Array.isArray(meta[key]) ? meta[key].length : meta[key])) ||
    meta.multiShot === true ||
    meta.multiShot === 'true'
  )
    throw new Error('该节点含尚未映射的高级参数，已阻止提交')
}

function durationValues(fields: ModelCapability['parameters']) {
  const duration = fields.durationSec ?? fields.duration
  if (
    duration?.type === 'integer' &&
    duration.min !== undefined &&
    duration.max !== undefined &&
    duration.max >= duration.min &&
    duration.max - duration.min <= 60
  ) {
    const min = duration.min
    return Array.from({ length: duration.max - min + 1 }, (_, i) => String(min + i))
  }
  return duration?.enum ?? []
}

type Choice = { key: keyof VideoOptions; label: string; values: string[] }

export function videoChoices(fields: ModelCapability['parameters']) {
  const result: Choice[] = []
  const values = durationValues(fields)
  if (values.length) result.push({ key: 'seconds', label: '时长（秒）', values })
  if (fields.generateAudio?.type === 'boolean')
    result.push({ key: 'generateAudio', label: '生成声音', values: ['true', 'false'] })
  if (fields.watermark?.type === 'boolean')
    result.push({ key: 'watermark', label: '视频水印', values: ['true', 'false'] })
  if (fields.draft?.type === 'boolean')
    result.push({ key: 'mode', label: '草稿模式', values: ['draft', 'std'] })
  return result
}

function videoSettings(meta: Meta, options: VideoOptions | undefined, profile: Profile) {
  if (!options) return meta
  const settings = { ...meta }
  const choices = videoChoices(profile.parameters ?? {})
  for (const [key, value] of Object.entries(options)) {
    if (!value) continue
    if (!choices.find((c) => c.key === key)?.values.includes(value))
      throw new Error('未发布的视频参数 ' + key)
    settings[key] = value
  }
  return settings
}

export function supportsVision(profile: Profile) {
  return (
    profile.purpose === 'text.generate' &&
    profile.capabilities?.includes('text.generate') &&
    profile.capabilities.includes('vision.analyze')
  )
}

function visionReference({ role, assetId, versionId }: Plan['references'][number]) {
  if (role !== 'reference') throw new Error('看图仅支持图片，请移除音视频引用')
  const identifier = /^[A-Za-z0-9._:-]{1,128}$/u
  if (!identifier.test(assetId) || !identifier.test(versionId)) throw new Error('图片素材版本无效')
  return { assetId, versionId }
}

function textRequest({ prompt, references }: Plan, profile: Profile, system: string) {
  const messages = [{ role: 'user', content: prompt }]
  if (system) messages.unshift({ role: 'system', content: system })
  const request = { parameters: {}, input: { messages } }
  if (!references.length) return request
  if (!supportsVision(profile)) throw new Error('该档案不支持媒体引用，请选择支持看图的文本模型')
  if (references.length > 8) throw new Error('看图最多支持 8 张图片')
  if (messages.some((m) => /[\uD800-\uDFFF]/u.test(m.content))) throw new Error('看图文本包含无效字符')
  if (new TextEncoder().encode(system + prompt).length > 128 * 1024)
    throw new Error('看图文本总长不能超过 128 KiB')
  return { ...request, references: references.map(visionReference) }
}

export function describeRequest(body: Record<string, unknown>) {
  const speech = asRecord(body.synthesis)
  if (speech) return '音色 ' + field(speech.voice) + ' · 语速 ' + Number(speech.rate)
  if (!body.kind) return ''
  const parameters = asRecord(body.parameters)
  const duration = parameters?.durationSec ?? parameters?.duration
  return [
    field(body.aspectRatio),
    field(body.resolution),
    Number(body.count) + ' 份',
    duration ? Number(duration) + ' 秒' : '',
  ]
    .filter(Boolean)
    .join(' · ')
}

function publishedResolution(resolutions: string[], meta: Meta, parameters: Meta) {
  const size = dimensions(meta)
  const quality = field(meta.vquality).replace(/p$/u, '')
  const resolution = quality ? quality + 'p' : (size.resolution ?? resolutions[0])
  if (!resolution || !resolutions.includes(resolution) || (size.resolution && size.resolution !== resolution))
    throw new Error('模型不支持该分辨率')
  if (parameters.draft && resolution !== '480p') throw new Error('草稿仅支持 480p')
  return { resolution, size }
}

function publishedRatio(
  profile: Profile,
  refs: Plan['references'],
  parameters: Meta,
  ratio: string | undefined,
  ratios: string[],
) {
  const local = profile.provider === 'jimeng'
  if (local) {
    const issue = publishedModeError(profile.generation, refs, parameters.prompt)
    if (issue) throw new Error(issue)
  } else {
    const frames = videoFrames(profile.provider, refs, ratio, ratios)
    if (frames?.error) throw new Error(frames.error)
    if (frames) return frames.aspectRatio
  }
  const aspectRatio = ratio ?? ratios[0]
  if (aspectRatio && !ratios.includes(aspectRatio)) throw new Error('模型不支持该比例')
  return aspectRatio
}

function legacySize(meta: Meta, profile: Profile, parameters: Meta) {
  const size = dimensions(meta)
  if (size.aspectRatio && profile.parameters?.aspectRatio?.type === 'enum')
    parameters.aspectRatio = size.aspectRatio
  return size
}

function checkLegacyDuration(seconds: number, profile: Profile) {
  if (
    !profile.generation &&
    profile.provider === 'seedance' &&
    seconds !== -1 &&
    (!Number.isInteger(seconds) || seconds < 4 || seconds > 30)
  )
    throw new Error('直连视频时长无效')
}

function checkBounds(seconds: number, fields: ModelCapability['parameters']) {
  const field = fields.durationSec ?? fields.duration
  if (
    field &&
    ((field.type === 'integer' && !Number.isInteger(seconds)) ||
      seconds < (field.min ?? -Infinity) ||
      seconds > (field.max ?? Infinity))
  )
    throw new Error('视频时长超出档案范围')
}

function applyDuration(meta: Meta, profile: Profile, parameters: Meta) {
  const seconds = meta.seconds ?? (profile.generation ? profile.parameters?.durationSec?.default : undefined)
  if (seconds !== undefined) Object.assign(parameters, videoDuration(seconds, profile))
}
