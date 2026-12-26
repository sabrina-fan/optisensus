import { runAdapter } from '../adapter.mts'

import type { DepthSample, DepthCameraKey } from '../../../apps/api/src/depth/index.ts'
const { planDepthSegments, assembleDepthSegments, computeDepthTrajectory, DepthDomainError } =
  await import('../../../apps/api/src/depth/index.ts')
type Input =
  | { motion: Parameters<typeof computeDepthTrajectory>[0] }
  | {
      sample: DepthSample
      frameCount: number
      frameIntervalMs: number
      segmentFrameLimit: number
      segmentOverlapFrames: number
      outputs: unknown[]
      cameraMotion?: DepthCameraKey[]
    }

await runAdapter((input: Input) => {
  try {
    if ('motion' in input)
      return computeDepthTrajectory(input.motion).keys.map((key) => [
        key.frameIndex,
        Math.sign(key.dx),
        Math.sign(key.dy),
      ])
    const plans = planDepthSegments(input.frameCount, input)
    const assembly = assembleDepthSegments({ ...input, plans })
    const trajectory = computeDepthTrajectory({
      ...input,
      frames: assembly.frames.map(({ sourceFrameIndex, ...frame }) => ({
        ...frame,
        index: sourceFrameIndex,
      })),
    })
    return {
      frames: assembly.frames.map((frame) => [frame.sourceFrameIndex, frame.timeMs, frame.depth]),
      reordered: assembly.reorderedFrames,
      fused: assembly.seam.fusedFrames,
      tracked: trajectory.trackedFrames,
      compensated: trajectory.cameraCompensated,
      keys: trajectory.keys.map((key) => [key.frameIndex, key.dx, key.dy]),
    }
  } catch (error) {
    if (
      error instanceof DepthDomainError &&
      [
        'DEPTH_SEAM_INVALID',
        'DEPTH_TRAJECTORY_INCOMPLETE',
        'DEPTH_FRAME_TIME_INVALID',
        'DEPTH_FRAME_DUPLICATE',
      ].includes(error.code)
    )
      return { error: error.code }
    throw error
  }
})
