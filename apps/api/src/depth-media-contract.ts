import { isDeepStrictEqual } from 'node:util'
import { depthFail } from './depth/errors.ts'
import { DEPTH_LIMITS, type DepthSample } from './depth/types.ts'
import type { WorkTimeline } from './depth-timeline.ts'
import type { DepthJobRecord } from './depth-store-types.ts'

export type VideoWork = {
  sample: DepthSample
  expectedModel: { modelId: string; configVersion: number }
  timeline: WorkTimeline
}

export function videoWork(job: DepthJobRecord): VideoWork | undefined {
  if (!Object.hasOwn(job.parameters, 'videoDepth')) return undefined
  const data = job.request as { work?: VideoWork }
  if (!data.work || data.work.timeline.frameCount !== job.frameCount)
    return depthFail('DEPTH_OUTPUT_INVALID', '工作视频记录缺失')
  return data.work
}

export function videoInput(work: VideoWork) {
  const { width, height, frameCount, durationMs, fpsNumerator, fpsDenominator } = work.timeline
  return {
    kind: 'video-depth',
    sample: work.sample,
    width,
    height,
    frameCount,
    durationMs,
    fpsNumerator,
    fpsDenominator,
  }
}

type Artifact = { platformVersionId: string; digest: string; mediaType: string; byteSize: number }

function invalidArtifact(artifact: Artifact) {
  return (
    typeof artifact.platformVersionId !== 'string' ||
    !/^[a-zA-Z0-9_.:-]{1,128}$/u.test(artifact.platformVersionId) ||
    typeof artifact.digest !== 'string' ||
    !/^[0-9a-f]{64}$/u.test(artifact.digest) ||
    artifact.mediaType !== 'video/mp4' ||
    Object.keys(artifact).length !== 4 ||
    !Number.isSafeInteger(artifact.byteSize) ||
    artifact.byteSize < 1 ||
    artifact.byteSize > DEPTH_LIMITS.maxArtifactBytes
  )
}

export function videoArtifact(work: VideoWork, raw: unknown): Artifact {
  const artifact = (raw as { artifact?: Artifact } | null)?.artifact
  if (
    !artifact ||
    invalidArtifact(artifact) ||
    !isDeepStrictEqual(raw, {
      kind: 'video-depth',
      sample: work.sample,
      durationMs: work.timeline.durationMs,
      artifact,
      codec: 'hevc',
      representation: 'relative-grayscale',
    })
  )
    return depthFail('DEPTH_OUTPUT_INVALID', '深度回执与工作片不匹配或受控产物无效')
  return artifact
}
