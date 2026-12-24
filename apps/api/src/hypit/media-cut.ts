import { diagnosticOf, fail, type HypitResult } from './errors.ts'
import { inspectMedia, round3, runFfmpeg, type MediaDeps, type MediaStreamInfo } from './media-core.ts'
import { withStagedOutput } from './staging.ts'

export type CutRange = {
  start: number
  end: number
}

export type CutResult = {
  path: string
  start: number
  end: number
  spans: CutRange[]
  mapping: {
    sourceStart: number
    sourceEnd: number
    nominalOutputStart: number
    nominalOutputEnd: number
  }[]
  seconds: number
  actualSeconds: number
  hasVideo: boolean
  hasAudio: boolean
  labeled: boolean
}

function validateRange(range: CutRange, durationSeconds: number): void {
  const { start, end } = range
  if (!Number.isFinite(start) || !Number.isFinite(end) || start < 0 || start >= end) {
    fail('MEDIA_OUT_OF_RANGE', `剪段范围不合法：${start}–${end}`)
  }
  if (end > durationSeconds + 0.001) {
    fail('MEDIA_OUT_OF_RANGE', `剪段结束时间超出媒体时长：${end}`)
  }
}

function encodeArgs(inputPath: string, range: CutRange, info: MediaStreamInfo, stagePath: string): string[] {
  const seconds = range.end - range.start
  const audioArgs = info.audio ? ['-map', '0:a:0', '-c:a', 'aac', '-ar', '16000', '-ac', '1'] : ['-an']
  return [
    '-y',
    '-v',
    'error',
    '-ss',
    String(range.start),
    '-t',
    String(seconds),
    '-i',
    inputPath,
    '-map',
    '0:v:0',
    ...audioArgs,
    '-c:v',
    'libx264',
    '-preset',
    'veryfast',
    '-pix_fmt',
    'yuv420p',
    '-movflags',
    '+faststart',
    stagePath,
  ]
}

async function cutClipUnsafe(
  inputPath: string,
  range: CutRange,
  outputPath: string,
  deps: MediaDeps,
): Promise<CutResult> {
  const source = await inspectMedia(inputPath, deps)
  validateRange(range, source.durationSeconds)
  const output = await withStagedOutput(outputPath, 'cut.mp4', async (stagePath) => {
    await runFfmpeg(encodeArgs(inputPath, range, source, stagePath), deps, 'ffmpeg 剪段')
    return inspectMedia(stagePath, deps)
  })
  const seconds = round3(range.end - range.start)
  const actualSeconds = round3(output.durationSeconds)
  if (Math.abs(actualSeconds - seconds) > 0.2) {
    fail('MEDIA_INVALID', `剪段结果时长异常：期望 ${seconds} 秒，实际 ${actualSeconds} 秒`)
  }
  return {
    path: outputPath,
    start: range.start,
    end: range.end,
    spans: [{ start: range.start, end: range.end }],
    mapping: [
      {
        sourceStart: range.start,
        sourceEnd: range.end,
        nominalOutputStart: 0,
        nominalOutputEnd: seconds,
      },
    ],
    seconds,
    actualSeconds,
    hasVideo: true,
    hasAudio: output.audio,
    labeled: false,
  }
}

export async function cutClip(
  inputPath: string,
  range: CutRange,
  outputPath: string,
  deps: MediaDeps,
): Promise<HypitResult<CutResult>> {
  try {
    return { ok: true, ...(await cutClipUnsafe(inputPath, range, outputPath, deps)) }
  } catch (error) {
    return { ok: false, diagnostic: diagnosticOf(error) }
  }
}
