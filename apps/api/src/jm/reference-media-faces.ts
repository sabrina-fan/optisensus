import { execFile } from 'node:child_process'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { promisify } from 'node:util'
import { JmError } from './errors.js'
import { runFfmpeg, type SandboxContext } from './reference-media-core.js'
import type { CropRegion, TrimRange } from './reference-policy.js'

const execute = promisify(execFile)
const worker = fileURLToPath(new URL('./reference-face.py', import.meta.url))
const python = fileURLToPath(
  new URL(
    process.platform === 'win32' ? '../../../../.venv/Scripts/python.exe' : '../../../../.venv/bin/python',
    import.meta.url,
  ),
)
const schedules = {
  portrait: [0.08, 0.25, 0.45, 0.65, 0.85],
  wardrobe: [0.22, 0.38, 0.56, 0.72, 0.1],
}

type Size = { width: number; height: number }
export type FaceSample = { timeMs: number; faces: CropRegion[] }

function decodeFrame(frame: unknown, size: Size, source: Size): CropRegion[] {
  if (!Array.isArray(frame) || frame.length > 2) throw new Error('invalid frame')
  return frame.map((box: unknown) => {
    if (!Array.isArray(box) || box.length !== 4 || !box.every(Number.isSafeInteger))
      throw new Error('invalid box')
    const [x, y, w, h] = box as [number, number, number, number]
    if (x < 0 || y < 0 || w < 1 || h < 1 || x + w > size.width || y + h > size.height)
      throw new Error('invalid bounds')
    return {
      x: (x * source.width) / size.width,
      y: (y * source.height) / size.height,
      width: (w * source.width) / size.width,
      height: (h * source.height) / size.height,
    }
  })
}

export async function sampleFaces(
  context: SandboxContext,
  source: Size,
  range: TrimRange,
  kind: keyof typeof schedules,
): Promise<FaceSample[]> {
  const scale = Math.min(1, 640 / source.width, 1920 / source.height)
  const width = Math.max(1, Math.round(source.width * scale))
  const height = Math.max(1, Math.round(source.height * scale))
  const times = schedules[kind].map((f) => Math.round((range.start + range.duration * f) * 1000))
  for (const [index, time] of times.entries()) {
    await runFfmpeg(
      [
        '-v',
        'error',
        '-nostdin',
        '-ss',
        String(time / 1000),
        '-protocol_whitelist',
        'file',
        '-i',
        context.inputPath,
        '-frames:v',
        '1',
        '-vf',
        `scale=${width}:${height}:flags=bilinear,format=gray`,
        '-threads',
        '1',
        '-f',
        'rawvideo',
        join(context.workDir, `sample-${index}.gray`),
      ],
      context,
      '自动取景抽帧',
    )
  }
  try {
    const { stdout } = await execute(
      process.env.OPTISENSUS_DEPTH_PYTHON || python,
      ['-I', '-B', worker, String(width), String(height)],
      { cwd: context.workDir, env: context.env, timeout: 30000, maxBuffer: 16384, killSignal: 'SIGKILL' },
    )
    const frames: unknown = JSON.parse(stdout)
    if (!Array.isArray(frames) || frames.length !== times.length) throw new Error('invalid frames')
    return times.map((timeMs, i) => ({ timeMs, faces: decodeFrame(frames[i], { width, height }, source) }))
  } catch {
    throw new JmError('JM_REFERENCE_PROCESS_FAILED', '人脸检测服务不可用，请稍后重试')
  }
}
