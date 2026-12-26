import { runAdapter } from '../adapter.mts'
import { execFileSync } from 'node:child_process'
import {
  assembleDepthSegments,
  planDepthSegments,
  computeDepthTrajectory,
  renderDepthVideo,
  DepthDomainError,
  type DepthCameraKey,
} from '../../../apps/api/src/depth/index.ts'

type Input = Omit<Parameters<typeof assembleDepthSegments>[0], 'plans'> & {
  segmentFrameLimit: number
  cameraMotion?: DepthCameraKey[]
}

await runAdapter((input: Input) => {
  try {
    const plans = planDepthSegments(input.frameCount, input)
    const result = assembleDepthSegments({ ...input, plans })
    const frames = result.frames.map(({ sourceFrameIndex, ...frame }) => ({
      ...frame,
      index: sourceFrameIndex,
    }))
    const trajectory = computeDepthTrajectory({ ...input, frames })
    const key = trajectory.keys.at(-1)
    if (!key) throw new Error('缺少轨迹末帧')
    const video = renderDepthVideo(frames, input.frameIntervalMs)
    const count = execFileSync(
      'ffprobe',
      [
        '-v',
        'error',
        '-select_streams',
        'v:0',
        '-count_frames',
        '-show_entries',
        'stream=nb_read_frames',
        '-of',
        'csv=p=0',
        'pipe:0',
      ],
      { input: video.data, encoding: 'utf8', timeout: 2500 },
    )
    return {
      timeline: frames.map((f) => f.timeMs),
      fused: result.seam.fusedFrames,
      tracked: trajectory.trackedFrames,
      last: [key.frameIndex, Math.sign(key.dx), Math.sign(key.dy)],
      decoded: Number(count),
      durationMs: video.durationMs,
    }
  } catch (error) {
    if (
      error instanceof DepthDomainError &&
      ['DEPTH_FRAMES_MISSING', 'DEPTH_SEAM_INVALID', 'DEPTH_TRAJECTORY_INCOMPLETE'].includes(error.code)
    )
      return { error: error.code }
    throw error
  }
})
