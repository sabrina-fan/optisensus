import { assembleDepthSegments } from './depth/segments.js'
import { computeDepthTrajectory } from './depth/trajectory.js'
import { renderDepthVideo } from './depth/video.js'
import type { DepthFrame, DepthJobResult, DepthTrajectory, DepthVideoArtifact } from './depth/types.js'
import { depthFail } from './depth/errors.js'
import { plansOf, sampleOf } from './depth-gateway.js'
import type { DepthJobRecord } from './depth-store-types.js'

export type BuiltSettlement = {
  readonly result: DepthJobResult
  readonly video: DepthVideoArtifact
}

function depthFrameOf(frame: {
  readonly sourceFrameIndex: number
  readonly timeMs: number
  readonly width: number
  readonly height: number
  readonly depth: readonly number[]
}): DepthFrame {
  return {
    index: frame.sourceFrameIndex,
    timeMs: frame.timeMs,
    width: frame.width,
    height: frame.height,
    depth: frame.depth,
  }
}

function resultOf(
  job: DepthJobRecord,
  video: DepthVideoArtifact,
  assembled: ReturnType<typeof assembleDepthSegments>,
  trajectory: DepthTrajectory,
): DepthJobResult {
  return {
    source: sampleOf(job),
    frameCount: job.frameCount,
    frameIntervalMs: job.frameIntervalMs,
    dimensions: assembled.dimensions,
    segmentCount: assembled.seam.segmentCount,
    reorderedFrames: assembled.reorderedFrames,
    seam: assembled.seam,
    trajectory,
    depthVideo: {
      contentType: video.contentType,
      bytes: video.bytes,
      sha256: video.sha256,
      width: video.width,
      height: video.height,
      frameCount: video.frameCount,
      frameIntervalMs: video.frameIntervalMs,
      durationMs: video.durationMs,
    },
  }
}

export function buildSettlement(job: DepthJobRecord, outputs: readonly unknown[]): BuiltSettlement {
  const plans = plansOf(job)
  if (outputs.length !== plans.length) {
    return depthFail('DEPTH_OUTPUT_INVALID', '深度分段回执数量与计划不一致')
  }
  const assembled = assembleDepthSegments({
    sample: sampleOf(job),
    frameCount: job.frameCount,
    frameIntervalMs: job.frameIntervalMs,
    plans,
    outputs,
    segmentOverlapFrames: job.segmentOverlapFrames,
  })
  const frames = assembled.frames.map(depthFrameOf)
  const trajectory = computeDepthTrajectory({
    frames,
    frameIntervalMs: job.frameIntervalMs,
    cameraMotion: job.cameraMotion,
  })
  const video = renderDepthVideo(frames, job.frameIntervalMs)
  return {
    result: resultOf(job, video, assembled, trajectory),
    video,
  }
}
