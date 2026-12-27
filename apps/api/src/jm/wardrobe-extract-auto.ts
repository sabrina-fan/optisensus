import { JmError } from './errors.js'
import { callerOf, type JmOperationDeps, type JmProjectContext } from './ops-shared.js'
import { probeOrFail, withSandbox } from './reference-media-core.js'
import { sampleFaces } from './reference-media-faces.js'
import { shirtRegion } from './reference-policy-crop-face.js'
import {
  cropVersionOf,
  validateWardrobeRegion,
  wardrobeUsages,
  WARDROBE_LOW_QUALITY_MESSAGE,
} from './reference-policy.js'
import { downloadVersionBytes } from './review-media.js'
import { isFrozenSegment } from './tour/segment-model.js'
import type { JmFirstSegmentSource, JmTaskRecord } from './types.js'
import { cacheRecordUsable, type WardrobeRegionOk } from './wardrobe-extract-support.js'

export async function automaticShirt(
  deps: JmOperationDeps,
  context: JmProjectContext,
  task: JmTaskRecord,
  source: JmFirstSegmentSource,
): Promise<WardrobeRegionOk | null> {
  if (!wardrobeUsages(task.segments).some((u) => u.same_outfit && !isFrozenSegment(task.segments[u.index]!)))
    return null
  const size = { frameWidth: source.width, frameHeight: source.height }
  const prior = await deps.store.latestWardrobeExtractionForSource(task.id, context.scope, source.sha256)
  if (
    prior &&
    prior.quality.method === 'face-shirt-v1' &&
    cacheRecordUsable(prior, context, source, cropVersionOf(prior.cropRegion), prior.cropRegion)
  ) {
    const sampleMs = prior.quality.sample_ms
    const cached = validateWardrobeRegion({ ...size, region: prior.cropRegion })
    if (cached.ok && typeof sampleMs === 'number' && Number.isSafeInteger(sampleMs) && sampleMs >= 0)
      return { ...cached, sampleMs }
  }
  const bytes = await downloadVersionBytes(deps.platform, callerOf(context), source.platformVersionId, source)
  return withSandbox(bytes, '.mp4', async (context) => {
    const probe = await probeOrFail(context.inputPath, context, '首段视频')
    if (
      !probe.video ||
      probe.video.width !== source.width ||
      probe.video.height !== source.height ||
      !(probe.durationSeconds > 0)
    ) {
      throw new JmError('JM_WARDROBE_FAILED', '首段视频尺寸或时长无效')
    }
    const samples = await sampleFaces(
      context,
      source,
      { start: 0, duration: probe.durationSeconds },
      'wardrobe',
    )
    for (const sample of samples) {
      const region = shirtRegion(sample, source)
      if (!region) continue
      const checked = validateWardrobeRegion({ ...size, region })
      if (checked.ok) return { ...checked, sampleMs: sample.timeMs }
    }
    throw new JmError('JM_WARDROBE_LOW_QUALITY', WARDROBE_LOW_QUALITY_MESSAGE)
  })
}
