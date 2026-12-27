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

// MP-005 advertises these adapters' roles and dimensions in generation.
// A profile can narrow the wire options, but cannot enable new provider modes.
export function supportsVideoScene(
  profile: ModelCapabilityView,
  submission: ModelGenerationSubmission,
  mediaTypes: readonly string[],
  parameters: Record<string, unknown>,
): boolean {
  const { generation } = profile
  const { references, resolution, aspectRatio } = submission
  const happyWan = profile.provider === 'happywan'
  const ratio = aspectRatio ?? (happyWan ? 'adaptive' : undefined)
  if (
    !generation?.kinds.includes('video') ||
    submission.workflow !== undefined ||
    (submission.count ?? 1) !== 1 ||
    !resolution ||
    !resolutions.has(resolution) ||
    !generation.resolutions.includes(resolution) ||
    !ratio ||
    !ratios.has(ratio) ||
    (aspectRatio !== undefined && !generation.aspectRatios.includes(aspectRatio))
  )
    return false

  for (const name of Object.keys(parameters)) {
    if (!commonParameters.has(name) && (happyWan || name !== 'draft')) return false
  }
  if (parameters.draft === true && resolution !== '480p') return false
  const { durationSec, omniReferenceTaskType: task } = parameters
  if (
    typeof durationSec !== 'number' ||
    !Number.isSafeInteger(durationSec) ||
    (durationSec !== -1 &&
      (happyWan ? durationSec < 2 || durationSec > 45 : durationSec < 4 || durationSec > 30))
  )
    return false
  for (const ref of references) {
    if (ref.role === 'mask' || (ref.realPerson && !ref.assetUri)) return false
    if (happyWan && ref.assetUri !== undefined) return false
  }

  const frames = references.filter((ref) => ref.role === 'first_frame' || ref.role === 'last_frame')
  if (frames.length || !references.length) {
    if (task !== undefined && !(happyWan && task === 'auto')) return false
    if (!frames.length) return true
    return (
      frames.length === references.length &&
      ratio === 'adaptive' &&
      (happyWan || frames.some((ref) => ref.role === 'first_frame'))
    )
  }
  if (task === undefined || task === 'auto' || task === 'reference') return true
  // A generic reference can also be a video, e.g. a JM person clip.
  const videos = mediaTypes.filter((type) => type.startsWith('video/')).length
  if (!videos || ratio !== 'adaptive') return false
  if (task === 'edit') return durationSec === -1
  return task === 'extend' && (!happyWan || videos === references.length)
}
