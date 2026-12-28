import type { ModelGenerationSubmission } from './mp-005-contract.js'
import type { ModelCapabilityView } from './mp-005-views.js'

const ratios = new Set(['adaptive', '21:9', '16:9', '4:3', '1:1', '3:4', '9:16'])
const resolutions = new Set(['480p', '720p', '1080p'])
const commonParameters = new Set([
  'prompt',
  'durationSec',
  'generateAudio',
  'watermark',
  'omniReferenceTaskType',
])

type References = ModelGenerationSubmission['references']

function dimensionFailure(
  profile: ModelCapabilityView,
  submission: ModelGenerationSubmission,
  ratio: string | undefined,
) {
  const { generation } = profile
  const { resolution, aspectRatio } = submission
  if (!generation?.kinds.includes('video') || !resolution || !ratio) return 'combination'
  if (!generation.resolutions.includes(resolution)) return 'combination'
  if (aspectRatio !== undefined && !generation.aspectRatios.includes(aspectRatio)) return 'combination'
  if (!resolutions.has(resolution) || !ratios.has(ratio)) return 'provider'
  return undefined
}

function supportsDuration(duration: unknown, happyWan: boolean) {
  if (typeof duration !== 'number' || !Number.isSafeInteger(duration)) return false
  if (duration === -1) return true
  return happyWan ? duration >= 2 && duration <= 45 : duration >= 4 && duration <= 30
}

function supportsParameters(
  parameters: Record<string, unknown>,
  resolution: ModelGenerationSubmission['resolution'],
  happyWan: boolean,
) {
  if (!happyWan && (typeof parameters.prompt !== 'string' || !parameters.prompt.trim())) return false
  for (const name of Object.keys(parameters)) {
    if (!commonParameters.has(name) && (happyWan || name !== 'draft')) return false
  }
  if (parameters.draft === true && resolution !== '480p') return false
  return supportsDuration(parameters.durationSec, happyWan)
}

function referenceFailure(references: References, happyWan: boolean) {
  if (references.some((ref) => ref.realPerson && !ref.assetUri)) return 'authorization'
  for (const ref of references) {
    if (ref.role === 'mask') return 'provider'
    if (happyWan && ref.assetUri !== undefined) return 'provider'
  }
  return undefined
}

function supportsFrameTask(
  frames: References,
  referenceCount: number,
  task: unknown,
  adaptive: boolean,
  happyWan: boolean,
) {
  if (task !== undefined && !(happyWan && task === 'auto')) return false
  if (!frames.length) return true
  return (
    frames.length === referenceCount &&
    adaptive &&
    (happyWan || frames.some((ref) => ref.role === 'first_frame'))
  )
}

function supportsReferenceTask(
  parameters: Record<string, unknown>,
  mediaTypes: readonly string[],
  referenceCount: number,
  adaptive: boolean,
  happyWan: boolean,
) {
  const { durationSec, omniReferenceTaskType: task } = parameters
  if (task === undefined || task === 'auto' || task === 'reference') return true
  // A generic reference can also be a video, e.g. a JM person clip.
  const videos = mediaTypes.filter((type) => type.startsWith('video/')).length
  if (!videos || !adaptive) return false
  if (task === 'edit') return durationSec === -1
  return task === 'extend' && (!happyWan || videos === referenceCount)
}

function supportsTask(
  references: References,
  mediaTypes: readonly string[],
  parameters: Record<string, unknown>,
  adaptive: boolean,
  happyWan: boolean,
) {
  const frames = references.filter((ref) => ref.role === 'first_frame' || ref.role === 'last_frame')
  if (frames.length || !references.length) {
    return supportsFrameTask(frames, references.length, parameters.omniReferenceTaskType, adaptive, happyWan)
  }
  return supportsReferenceTask(parameters, mediaTypes, references.length, adaptive, happyWan)
}

// MP-005 advertises these adapters' roles and dimensions in generation.
// A profile can narrow the wire options, but cannot enable new provider modes.
export function videoSceneFailure(
  profile: ModelCapabilityView,
  submission: ModelGenerationSubmission,
  mediaTypes: readonly string[],
  parameters: Record<string, unknown>,
): 'combination' | 'authorization' | 'provider' | undefined {
  const { references, resolution, aspectRatio, count = 1 } = submission
  const happyWan = profile.provider === 'happywan'
  const ratio = aspectRatio ?? (happyWan ? 'adaptive' : undefined)
  if (submission.workflow !== undefined) return 'combination'
  const dimensions = dimensionFailure(profile, submission, ratio)
  if (dimensions) return dimensions
  const invalidReference = referenceFailure(references, happyWan)
  if (invalidReference) return invalidReference
  if (count !== 1) return 'provider'
  if (!supportsParameters(parameters, resolution, happyWan)) return 'provider'
  if (!supportsTask(references, mediaTypes, parameters, ratio === 'adaptive', happyWan)) return 'combination'
  return undefined
}
