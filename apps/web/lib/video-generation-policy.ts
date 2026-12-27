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

function published(raw: unknown) {
  const config = asRecord(raw)
  if (!config || Object.keys(config).length !== 7) return
  const { kinds, referenceRoles, maxCount, maxReferences, aspectRatios, resolutions, workflows } = config
  if (!videoKinds(kinds) || !Array.isArray(workflows)) return
  if (!videoRoles(referenceRoles) || !limit(maxCount, 1, 10) || !limit(maxReferences, 0, 8)) return
  if (
    !list(aspectRatios, 16, (v) => ratioPattern.test(v)) ||
    !list(resolutions, 16, (v) => resolutionPattern.test(v))
  )
    return
  return { roles: referenceRoles, maxReferences, maxCount, aspectRatios, resolutions }
}

// Empty resolutions plus legacy tokens is the old parameter-driven API.
export function publishedPolicy(legacy: VideoModelPolicy, raw: unknown): VideoModelPolicy | undefined {
  const spec = published(raw)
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
  draft: VideoFormDraft,
  parameters: Record<string, unknown>,
  refs: VideoGenerationReference[],
  assets: readonly VideoAsset[],
) {
  const frames = refs.filter((r) => r.role === 'first_frame' || r.role === 'last_frame')
  const task = parameters.omniReferenceTaskType
  if (frames.length && frames.length !== refs.length) return '首尾帧和普通参考输入不能混用'
  if (frames.length && draft.aspectRatio !== 'adaptive') return '首尾帧需要自适应比例（adaptive）'
  if (frames.length || !refs.length) {
    if (task !== undefined && task !== 'auto') return '首尾帧或纯文本不能指定参考任务'
    return
  }
  const video = refs.some((ref) =>
    assets.some((a) => a.id === ref.assetId && a.contentType.toLowerCase().startsWith('video/')),
  )
  return referenceTaskError(task, parameters, draft.aspectRatio, video)
}

export function outputResolution(policy: VideoModelPolicy, draft: VideoFormDraft, errors: string[]) {
  if (!policy.resolutions?.length) return
  const value = draft.parameterValues.resolution
  if (typeof value === 'string' && policy.resolutions.includes(value)) return value
  errors.push('请选择当前档案支持的分辨率')
  return undefined
}

export function validateScene(
  draft: VideoFormDraft,
  parameters: Record<string, unknown>,
  refs: VideoGenerationReference[],
  assets: readonly VideoAsset[],
  errors: string[],
) {
  if (parameters.draft === true && draft.parameterValues.resolution !== '480p')
    errors.push('草稿模式仅支持 480p')

  const issue = sceneError(draft, parameters, refs, assets)
  if (issue) errors.push(issue)
}
