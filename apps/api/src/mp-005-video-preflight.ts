import { isJimengModel } from './jimeng-catalog.ts'
import type { ModelGenerationSubmission } from './mp-005-contract.js'
import type { ModelCapabilityView } from './mp-005-views.js'

const ratios = new Set(['adaptive', '21:9', '16:9', '4:3', '1:1', '3:4', '9:16'])
const common = ['prompt', 'durationSec', 'generateAudio', 'watermark', 'omniReferenceTaskType']
const rules = {
  seedance: {
    duration: [4, 30],
    prompt: 'required',
    parameters: [...common, 'draft'],
    workflow: false,
    mask: false,
    assetUri: true,
    ratio: 'required',
    frames: 'first',
    tasks: ['auto', 'reference', 'edit', 'extend'],
    extendVideosOnly: false,
  },
  happywan: {
    duration: [2, 45],
    prompt: 'optional',
    parameters: common,
    workflow: false,
    mask: false,
    assetUri: false,
    ratio: 'adaptive',
    frames: 'either',
    tasks: ['auto', 'reference', 'edit', 'extend'],
    extendVideosOnly: true,
  },
  jimeng: {
    duration: null,
    prompt: 'except-mixed',
    parameters: ['prompt', 'durationSec'],
    workflow: false,
    mask: false,
    assetUri: false,
    ratio: 'published',
    frames: 'published',
    tasks: new Array<string>(),
    extendVideosOnly: false,
  },
}
type Rule = (typeof rules)[keyof typeof rules]
type References = ModelGenerationSubmission['references']
export function isVideoAdapter(provider: string): provider is keyof typeof rules {
  return Object.hasOwn(rules, provider)
}

function validDuration(value: unknown, rule: Rule, profile: ModelCapabilityView) {
  if (typeof value !== 'number' || !Number.isSafeInteger(value)) return false
  if (rule.duration) return value === -1 || (value >= rule.duration[0]! && value <= rule.duration[1]!)
  return publishedDuration(value, profile)
}
function publishedDuration(value: number, profile: ModelCapabilityView) {
  const field = profile.parameters.durationSec
  return (
    field?.type === 'integer' &&
    field.min !== undefined &&
    field.max !== undefined &&
    value >= field.min &&
    value <= field.max
  )
}

function modeOf(refs: References) {
  if (!refs.length) return 'text2video'
  if (!refs.some((r) => r.role === 'first_frame' || r.role === 'last_frame')) return 'multimodal2video'
  if (!refs.some((r) => r.role === 'first_frame')) return
  if (refs.length === 1) return 'image2video'
  if (refs.length === 2 && refs.some((r) => r.role === 'last_frame')) return 'frames2video'
  return undefined
}

const formats = new Set([
  'image/png',
  'image/jpeg',
  'image/webp',
  'image/gif',
  'image/bmp',
  'image/avif',
  'video/mp4',
  'video/quicktime',
  'video/webm',
  'audio/mpeg',
  'audio/wav',
  'audio/x-wav',
  'audio/mp4',
  'audio/aac',
  'audio/ogg',
  'audio/flac',
])
function publishedScene(
  profile: ModelCapabilityView,
  refs: References,
  media: readonly string[],
  prompt: unknown,
) {
  if (!isJimengModel(profile.modelId)) return false
  const mode = modeOf(refs)
  if (!mode || !profile.generation?.modes?.includes(mode) || media.some((m) => !formats.has(m))) return false
  if (!validPrompt(prompt)) return false
  if (mode !== 'multimodal2video') return typeof prompt === 'string' && !!prompt.trim()
  return mixedMedia(media)
}
function mixedMedia(media: readonly string[]) {
  const count = (prefix: string) => media.filter((m) => m.startsWith(prefix)).length
  return (
    media.length <= 12 &&
    count('image/') <= 9 &&
    count('video/') <= 3 &&
    count('audio/') <= 3 &&
    count('audio/') < media.length
  )
}

function legacyScene(
  rule: Rule,
  refs: References,
  media: readonly string[],
  parameters: Record<string, unknown>,
  adaptive: boolean,
) {
  const { omniReferenceTaskType: task } = parameters
  const frames = refs.filter((r) => r.role === 'first_frame' || r.role === 'last_frame')
  if (frames.length || !refs.length) {
    return frameTask(rule, refs, frames, task, adaptive)
  }
  return referenceTask(rule, media, parameters, adaptive)
}
function referenceTask(
  rule: Rule,
  media: readonly string[],
  parameters: Record<string, unknown>,
  adaptive: boolean,
) {
  const { omniReferenceTaskType: task, durationSec } = parameters
  if (task === undefined) return true
  if (typeof task !== 'string' || !rule.tasks.includes(task)) return false
  if (task === 'auto' || task === 'reference') return true
  const videos = media.filter((type) => type.startsWith('video/')).length
  if (!videos || !adaptive) return false
  return task === 'edit' ? durationSec === -1 : !rule.extendVideosOnly || videos === media.length
}

function dimensions(profile: ModelCapabilityView, submission: ModelGenerationSubmission, rule: Rule) {
  const { resolution, aspectRatio } = submission
  const g = profile.generation
  if (!g?.kinds.includes('video') || !resolution || !g.resolutions.includes(resolution)) return 'combination'
  if (aspectRatio !== undefined && !g.aspectRatios.includes(aspectRatio)) return 'combination'
  if (!aspectRatio && rule.ratio === 'required') return 'combination'
  return adapterDimensions(rule, resolution, aspectRatio)
}
function adapterDimensions(rule: Rule, resolution: string, aspectRatio: string | undefined) {
  if (aspectRatio && !ratios.has(aspectRatio)) return 'provider'
  if (rule.ratio === 'published')
    return aspectRatio === 'adaptive' || !['720p', '1080p'].includes(resolution) ? 'provider' : undefined
  return ['480p', '720p', '1080p'].includes(resolution) ? undefined : 'provider'
}

export function videoSceneFailure(
  profile: ModelCapabilityView,
  submission: ModelGenerationSubmission,
  mediaTypes: readonly string[],
  parameters: Record<string, unknown>,
): 'combination' | 'authorization' | 'provider' | undefined {
  if (!isVideoAdapter(profile.provider)) return 'provider'
  const rule: Rule = rules[profile.provider]
  const { references, resolution, aspectRatio, count = 1 } = submission

  const failure = optionFailure(profile, submission, rule)
  if (failure) return failure
  if (count !== 1 || !validVideoParameters(rule, parameters, profile, resolution)) return 'provider'
  const valid =
    rule.prompt === 'except-mixed'
      ? publishedScene(profile, references, mediaTypes, parameters.prompt)
      : legacyScene(rule, references, mediaTypes, parameters, (aspectRatio ?? rule.ratio) === 'adaptive')
  return valid ? undefined : 'combination'
}

function validPrompt(value: unknown) {
  return value === undefined || (typeof value === 'string' && !value.includes('\0'))
}

function frameTask(rule: Rule, refs: References, frames: References, task: unknown, adaptive: boolean) {
  if (task !== undefined && !(rule.frames === 'either' && task === 'auto')) return false
  return (
    !frames.length ||
    (frames.length === refs.length &&
      adaptive &&
      (rule.frames === 'either' || frames.some((r) => r.role === 'first_frame')))
  )
}

function validVideoParameters(
  rule: Rule,
  parameters: Record<string, unknown>,
  profile: ModelCapabilityView,
  resolution: string | undefined,
) {
  if (Object.keys(parameters).some((key) => !rule.parameters.includes(key))) return false
  if (parameters.draft === true && resolution !== '480p') return false
  if (!validDuration(parameters.durationSec, rule, profile)) return false
  if (rule.prompt === 'required' && (typeof parameters.prompt !== 'string' || !parameters.prompt.trim()))
    return false
  return true
}

function optionFailure(profile: ModelCapabilityView, submission: ModelGenerationSubmission, rule: Rule) {
  const { references } = submission
  if (!rule.workflow && submission.workflow !== undefined) return 'combination'
  const invalid = dimensions(profile, submission, rule)
  if (invalid) return invalid
  if (references.some((r) => r.realPerson && !r.assetUri)) return 'authorization'
  if (
    references.some((r) => (!rule.mask && r.role === 'mask') || (!rule.assetUri && r.assetUri !== undefined))
  )
    return 'provider'
  return undefined
}
