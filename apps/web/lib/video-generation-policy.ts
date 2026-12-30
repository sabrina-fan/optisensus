import { asRecord } from './identity-client.ts'
import {
  VIDEO_REFERENCE_ROLES,
  type VideoReferenceRole,
  type VideoModelPolicy,
  type VideoFormDraft,
  type VideoGenerationReference,
  type VideoAsset,
} from './video-generation-types.ts'

const ratioPattern = /^(?:adaptive|[1-9][0-9]{0,2}:[1-9][0-9]{0,2})$/u
export const resolutionPattern = /^[1-9][0-9]{0,3}p$/u

function list(value: unknown, max: number, accept: (item: string) => boolean): value is string[] {
  return (
    Array.isArray(value) &&
    value.length <= max &&
    new Set(value).size === value.length &&
    value.every((item) => typeof item === 'string' && accept(item))
  )
}
function limit(value: unknown, min: number, max: number): value is number {
  return typeof value === 'number' && Number.isSafeInteger(value) && value >= min && value <= max
}
function videoRoles(value: unknown): value is VideoReferenceRole[] {
  return list(value, 6, (item) => VIDEO_REFERENCE_ROLES.some((role) => role === item))
}

function videoKinds(kinds: unknown) {
  return list(kinds, 3, (k) => ['video', 'image', 'workflow'].includes(k)) && kinds.includes('video')
}

export function publishedVideo(raw: unknown, provider?: string) {
  const config = asRecord(raw)
  const local = provider === 'jimeng'
  if (!config) return
  if (!validShape(config, local)) return
  const { referenceRoles, maxCount, maxReferences, aspectRatios, resolutions } = config

  if (!videoRoles(referenceRoles) || !limit(maxCount, 1, 10) || !limit(maxReferences, 0, local ? 12 : 8))
    return
  if (
    !list(aspectRatios, 16, (v) => ratioPattern.test(v)) ||
    !list(resolutions, 16, (v) => resolutionPattern.test(v))
  )
    return
  if (!supportedOutput(resolutions, referenceRoles, local)) return
  return { roles: referenceRoles, maxReferences, maxCount, aspectRatios, resolutions }
}

// Empty resolutions plus legacy tokens is the old parameter-driven API.
export function publishedPolicy(legacy: VideoModelPolicy, raw: unknown): VideoModelPolicy | undefined {
  const spec = publishedVideo(raw, legacy.profile.provider)
  if (!spec) return
  const { profile } = legacy
  const declares = (prefix: string) => profile.capabilities.some((token) => token.startsWith(prefix))
  if (!spec.resolutions.length && profile.capabilities.includes('generation.video')) {
    return {
      ...legacy,
      maxCount: declares('generation.max_count.') ? Math.min(spec.maxCount, legacy.maxCount) : spec.maxCount,
      maxReferences: Math.min(spec.maxReferences, legacy.maxReferences),
      roles: declares('generation.role.') ? legacy.roles.filter((r) => spec.roles.includes(r)) : spec.roles,
      // Legacy preflight accepts a ratio only when the parameter enum declares it.
      aspectRatios: legacy.aspectRatios.filter((ratio) => spec.aspectRatios.includes(ratio)),
    }
  }
  return { ...legacy, ...spec }
}

// HappyWan 的省略值由渠道解释为自适应，不把未发布的 adaptive 写入请求。
function implicitAdaptive(provider: string | undefined, ratios: readonly string[]) {
  return provider === 'happywan' && !ratios.includes('adaptive')
}

export function videoRatioChoices(policy: VideoModelPolicy) {
  const { aspectRatios, profile } = policy
  if (!policy.resolutions?.length || !aspectRatios.length || profile.parameters.aspectRatio?.required)
    return aspectRatios
  return implicitAdaptive(profile.provider, aspectRatios) ? [...aspectRatios, ''] : aspectRatios
}

export function videoFrames(
  provider: string | undefined,
  refs: readonly { role: string }[],
  ratio: string | undefined,
  ratios: readonly string[],
) {
  const frames = refs.map((r) => r.role).filter((r) => r === 'first_frame' || r === 'last_frame')
  if (!frames.length) return
  const issue = frameRoleIssue(provider, refs, frames)
  if (issue) return { error: issue }
  if (ratio && ratio !== 'adaptive') return { error: '首尾帧仅支持自适应比例' }
  if (!ratio && implicitAdaptive(provider, ratios)) return { aspectRatio: undefined }
  if (!ratios.includes('adaptive')) return { error: '模型不支持该比例' }
  return { aspectRatio: 'adaptive' }
}

function frameRoleIssue(provider: string | undefined, refs: readonly { role: string }[], frames: string[]) {
  if (frames.length !== refs.length) return '首尾帧和普通参考输入不能混用'
  if (new Set(frames).size !== frames.length) return '首帧和尾帧各限一张图片'
  if (provider !== 'happywan' && !frames.includes('first_frame')) return '当前模型需要首帧图片'
  return undefined
}

function referenceTaskError(
  task: unknown,
  parameters: Record<string, unknown>,
  ratio: string,
  video: boolean,
) {
  if (task === undefined || task === 'auto' || task === 'reference') return
  if (task !== 'edit' && task !== 'extend') return '不支持的参考任务类型'
  if (!video || ratio !== 'adaptive') return '编辑或延长需要参考视频和自适应比例'
  if (task === 'edit' && parameters.durationSec !== -1) return '编辑视频需要将时长设为 -1'
  return undefined
}

function sceneError(
  { policy, draft }: { policy: VideoModelPolicy; draft: VideoFormDraft },
  parameters: Record<string, unknown>,
  refs: VideoGenerationReference[],
  assets: readonly VideoAsset[],
) {
  const { provider } = policy.profile
  const frames = videoFrames(provider, refs, draft.aspectRatio, policy.aspectRatios)
  if (frames?.error) return frames.error
  const task = parameters.omniReferenceTaskType
  if (frames || !refs.length) {
    if (task !== undefined && !(task === 'auto' && provider === 'happywan'))
      return '首尾帧或纯文本不能指定参考任务'
    return
  }
  const video = refs.some((ref) =>
    assets.some((a) => a.id === ref.assetId && a.contentType.toLowerCase().startsWith('video/')),
  )
  const ratio = draft.aspectRatio || (provider === 'happywan' ? 'adaptive' : '')
  return referenceTaskError(task, parameters, ratio, video)
}

export function outputResolution(policy: VideoModelPolicy, draft: VideoFormDraft, errors: string[]) {
  if (!policy.resolutions?.length) return
  const value = draft.parameterValues.resolution
  if (typeof value === 'string' && policy.resolutions.includes(value)) return value
  errors.push('请选择当前档案支持的分辨率')
  return undefined
}

export function publishedModeError(raw: unknown, refs: readonly { role: string }[], prompt: unknown) {
  const modes = asRecord(raw)?.modes
  if (!Array.isArray(modes)) return '模型未发布视频模式'
  const mode = modeFor(refs)
  if (!mode) return '首尾帧组合无效'
  if (!modes.includes(mode)) return '模型未发布该参考模式'
  if (mode !== 'multimodal2video' && (typeof prompt !== 'string' || !prompt.trim())) return '此模式需要提示词'
  return undefined
}

export function validateScene(
  { policy, draft }: { policy: VideoModelPolicy; draft: VideoFormDraft },
  parameters: Record<string, unknown>,
  refs: VideoGenerationReference[],
  assets: readonly VideoAsset[],
  errors: string[],
) {
  if (parameters.draft === true && draft.parameterValues.resolution !== '480p')
    errors.push('草稿模式仅支持 480p')

  const profile = policy.profile
  if (profile.provider === 'jimeng') {
    const error = publishedModeError(
      'generation' in profile ? profile.generation : undefined,
      refs,
      parameters.prompt,
    )
    if (error) errors.push(error)
    checkMedia(refs, assets, errors)
    return
  }
  const issue = sceneError({ policy, draft }, parameters, refs, assets)
  if (issue) errors.push(issue)
}

function supportedModes(config: Record<string, unknown>) {
  const modes = config.modes
  if (
    !list(modes, 4, (m) => ['text2video', 'image2video', 'frames2video', 'multimodal2video'].includes(m)) ||
    !modes.length ||
    config.maxCount !== 1
  )
    return false
  return true
}

function supportedOutput(resolutions: string[], roles: string[], local: boolean) {
  if (!local) return true
  return (
    resolutions.length > 0 &&
    resolutions.every((r) => ['720p', '1080p'].includes(r)) &&
    !roles.includes('mask')
  )
}

function validControls(raw: unknown) {
  const controls = asRecord(raw)
  if (!controls || !Object.keys(controls).length) return false
  return Object.entries(controls).every(([key, v]) => {
    const c = asRecord(v)
    if (!c) return false
    if (key === 'draftPromotion')
      return (
        Object.keys(c).length === 1 &&
        Array.isArray(c.resolutions) &&
        c.resolutions.length === 1 &&
        c.resolutions[0] === '1080p'
      )
    return (
      ['shots', 'elements'].includes(key) &&
      limit(c.maxCount, 1, Number.MAX_SAFE_INTEGER) &&
      Array.isArray(c.modes) &&
      c.modes.length > 0
    )
  })
}
function validShape(config: Record<string, unknown>, local: boolean) {
  return (
    Object.keys(config).length === (local ? 8 : 7) + (config.videoControls === undefined ? 0 : 1) &&
    (config.videoControls === undefined || validControls(config.videoControls)) &&
    (!local || supportedModes(config)) &&
    videoKinds(config.kinds) &&
    Array.isArray(config.workflows)
  )
}

function modeFor(refs: readonly { role: string }[]) {
  const first = refs.filter((r) => r.role === 'first_frame').length
  const last = refs.filter((r) => r.role === 'last_frame').length
  if ((first || last) && (first !== 1 || last > 1 || first + last !== refs.length)) return undefined
  return last ? 'frames2video' : first ? 'image2video' : refs.length ? 'multimodal2video' : 'text2video'
}

function checkMedia(refs: VideoGenerationReference[], assets: readonly VideoAsset[], errors: string[]) {
  const media = refs.map((r) => assets.find((a) => a.id === r.assetId)?.contentType)
  const count = (prefix: string) => media.filter((m) => m?.startsWith(prefix)).length
  if (count('image/') > 9 || count('video/') > 3 || count('audio/') > 3)
    errors.push('混合参考最多 9 张图、3 段视频和 3 段音频')
  if (refs.length && count('audio/') === refs.length) errors.push('请至少提供一张图或一段视频')
}
