import { join, resolve } from 'node:path'
import { diagnosticOf, type HypitResult } from './errors.ts'
import { runFfmpeg, round3, type MediaDeps } from './media-core.ts'
import { resolveFrameIndex } from './media-probe.ts'
import { withStagedOutput } from './staging.ts'

type FrameRecord = {
  requestedAt: number
  at: number
  path: string
}

export type FramesResult = {
  directory: string
  labeled: boolean
  frames: FrameRecord[]
  frameIndex: number
}

function frameLabel(requestedAt: number): string {
  return requestedAt.toFixed(3).replace('.', '_').replace('-', 'm')
}

function frameFileName(requestedAt: number): string {
  return `frame-${frameLabel(requestedAt)}s.jpg`
}

async function framesAtUnsafe(
  inputPath: string,
  requestedAt: number,
  toDir: string,
  deps: MediaDeps,
): Promise<FramesResult> {
  const selected = await resolveFrameIndex(inputPath, requestedAt, deps)
  const directory = resolve(toDir)
  const outputPath = join(directory, frameFileName(requestedAt))
  await withStagedOutput(outputPath, 'frame.jpg', async (stagePath) => {
    await runFfmpeg(
      [
        '-y',
        '-v',
        'error',
        '-i',
        inputPath,
        '-vf',
        "select='eq(n\\," + selected.index + ")'",
        '-frames:v',
        '1',
        '-fps_mode',
        'vfr',
        '-q:v',
        '3',
        '-pix_fmt',
        'yuvj420p',
        '-an',
        stagePath,
      ],
      deps,
      'ffmpeg 取帧',
    )
  })
  return {
    directory,
    labeled: false,
    frameIndex: selected.index,
    frames: [{ requestedAt: round3(requestedAt), at: round3(selected.at), path: outputPath }],
  }
}

export async function framesAt(
  inputPath: string,
  requestedAt: number,
  toDir: string,
  deps: MediaDeps,
): Promise<HypitResult<FramesResult>> {
  try {
    return { ok: true, ...(await framesAtUnsafe(inputPath, requestedAt, toDir, deps)) }
  } catch (error) {
    return { ok: false, diagnostic: diagnosticOf(error) }
  }
}
