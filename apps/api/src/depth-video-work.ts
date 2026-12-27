import { execFile } from 'node:child_process'
import { writeFile, stat } from 'node:fs/promises'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { promisify } from 'node:util'
import { DepthDomainError, depthFail } from './depth/errors.ts'
import { DEPTH_LIMITS, type DepthCameraKey, type DepthTrajectory } from './depth/types.ts'
import type { Calibration } from './depth-calibration.ts'
import { verifyTimeline, businessTimeline, type WorkTimeline } from './depth-timeline.ts'

const execute = promisify(execFile)
const worker = fileURLToPath(new URL('./depth-flow.py', import.meta.url))
const python = fileURLToPath(
  new URL(
    process.platform === 'win32' ? '../../../.venv/Scripts/python.exe' : '../../../.venv/bin/python',
    import.meta.url,
  ),
)

function runFlow(dir: string, check = false) {
  return execute(
    process.env.OPTISENSUS_DEPTH_PYTHON || python,
    ['-I', '-B', worker, ...(check ? ['--check'] : [])],
    { ...options, cwd: dir, timeout: check ? 30000 : 180000 },
  )
}
const input = [
  '-max_alloc',
  '67108864',
  '-protocol_whitelist',
  'file',
  '-format_whitelist',
  'mov,mp4,m4a,3gp,3g2,mj2',
  '-threads',
  '1',
]
const options = {
  env: { PATH: process.env.PATH, HOME: process.env.HOME, NODE_ENV: process.env.NODE_ENV ?? 'production' },
  timeout: 90000,
  maxBuffer: 12 * 1024 * 1024,
  killSignal: 'SIGKILL' as const,
}

async function probe(dir: string, file: string, codec?: string) {
  const result = await execute(
    'ffprobe',
    [
      '-v',
      'error',
      ...input.map((value) => (file === 'preview.avi' && value.startsWith('mov,') ? 'avi' : value)),
      '-show_entries',
      'stream=codec_type,codec_name,width,height,duration_ts,time_base:frame=pts,width,height',
      '-select_streams',
      'v',
      '-of',
      'json',
      file,
    ],
    { ...options, cwd: dir },
  )
  const info = JSON.parse(result.stdout) as {
    streams: { codec_name: string; width: number; height: number; duration_ts: number; time_base: string }[]
    frames: { pts: number; width: number; height: number }[]
  }
  const stream = info.streams[0]
  if (
    !stream ||
    info.streams.length !== 1 ||
    (codec && stream.codec_name !== codec) ||
    info.frames.some((frame) => frame.width !== stream.width || frame.height !== stream.height)
  )
    return depthFail('DEPTH_OUTPUT_INVALID', '编码、视频流数量或逐帧尺寸无效')
  return {
    width: stream.width,
    height: stream.height,
    timeBase: stream.time_base,
    duration: stream.duration_ts,
    pts: info.frames.map((frame) => frame.pts),
  }
}

function failed(error: unknown): never {
  if (error instanceof DepthDomainError) throw error
  return depthFail('DEPTH_OUTPUT_INVALID', '视频解析失败或超过资源限制')
}

export async function prepareWork(dir: string, config: Calibration) {
  try {
    const timeline = businessTimeline(await probe(dir, 'source.mp4'))
    if (
      timeline.frameCount > DEPTH_LIMITS.maxFrames ||
      config.cuts?.some((frame) => frame >= timeline.frameCount) ||
      config.calibration.some(
        ({ frame, near, far }) =>
          frame >= timeline.frameCount ||
          [near, far].some(([x, y]) => x! >= timeline.width || y! >= timeline.height),
      )
    )
      return depthFail('INVALID_DEPTH_REQUEST', '工作片超过 5400 帧或校准位置越界')
    await execute(
      'ffmpeg',
      [
        '-v',
        'error',
        '-nostdin',
        '-xerror',
        ...input,
        '-noautorotate',
        '-i',
        'source.mp4',
        '-map',
        '0:v:0',
        '-an',
        '-map_metadata',
        '-1',
        '-vf',
        `setpts=PTS-STARTPTS,fps=30:round=up,scale=${timeline.width}:${timeline.height}:flags=bicubic,setsar=1`,
        '-pix_fmt',
        'yuv420p',
        '-c:v',
        'libx264',
        '-threads',
        '2',
        '-preset',
        'veryfast',
        '-crf',
        '16',
        '-movie_timescale',
        '90000',
        '-fs',
        String(DEPTH_LIMITS.maxArtifactBytes),
        'work.mp4',
      ],
      { ...options, cwd: dir },
    )
    verifyTimeline(await probe(dir, 'work.mp4', 'h264'), timeline)
    await runFlow(dir, true).catch(() =>
      depthFail('DEPTH_ARTIFACT_RENDER_FAILED', 'OpenCV 运行环境不可用，未提交任务', 503),
    )
    return timeline
  } catch (error) {
    return failed(error)
  }
}

type Track = {
  shots: { start: number; end: number; tracked: number }[]
  inverted: boolean
  trajectory: DepthTrajectory
}

export async function trackWork(
  dir: string,
  timeline: WorkTimeline,
  config: Calibration,
  camera: readonly DepthCameraKey[],
): Promise<Track> {
  try {
    verifyTimeline(await probe(dir, 'work.mp4', 'h264'), timeline)
    verifyTimeline(await probe(dir, 'depth.mp4', 'hevc'), timeline)
    await writeFile(
      join(dir, 'job.json'),
      JSON.stringify({ ...timeline, ...config, camera, maxBytes: DEPTH_LIMITS.maxArtifactBytes }),
    )
    const result = await runFlow(dir)
    const track = JSON.parse(result.stdout) as Track
    if (
      !track.trajectory ||
      track.trajectory.keys.some((k) => ![k.frameIndex, k.dx, k.dy].every(Number.isFinite))
    )
      return depthFail('DEPTH_FRAME_VALUES_INVALID', '深度方向不明、重复帧或内容错位')
    if ((await stat(join(dir, 'preview.avi'))).size > DEPTH_LIMITS.maxArtifactBytes)
      return depthFail('DEPTH_ARTIFACT_RENDER_FAILED', '深度视频超过大小限制')
    verifyTimeline(await probe(dir, 'preview.avi', 'ffv1'), timeline)
    return track
  } catch (error) {
    return failed(error)
  }
}
