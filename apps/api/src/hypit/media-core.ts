import { fail, type HypitDiagnosticCode } from './errors.ts'
import { runProcess } from './process.ts'

export type MediaDeps = {
  ffmpegPath: string
  ffprobePath: string
  timeoutMs?: number
}

export type MediaStreamInfo = {
  video: { width: number; height: number; frameRate: number; frameRateRational: string }
  audio: boolean
  durationSeconds: number
  sizeBytes: number
}

const DEFAULT_TIMEOUT_MS = 30_000

function mediaTimeout(deps: MediaDeps): number {
  return deps.timeoutMs ?? DEFAULT_TIMEOUT_MS
}

export function round3(value: number): number {
  return Math.round(value * 1000) / 1000
}

function parseRatio(raw: string | undefined): number {
  if (raw === undefined || raw.length === 0) return 0
  const [numText, denText] = raw.split('/')
  const numerator = Number(numText)
  const denominator = denText === undefined ? 1 : Number(denText)
  if (!Number.isFinite(numerator) || !Number.isFinite(denominator) || denominator === 0) return 0
  return numerator / denominator
}

type FfprobeStream = {
  codec_type?: string
  width?: number
  height?: number
  avg_frame_rate?: string
  r_frame_rate?: string
  duration?: string
}

type FfprobeOutput = {
  streams?: FfprobeStream[]
  format?: { duration?: string; size?: string }
}

function parseProbeJson(raw: string): FfprobeOutput {
  try {
    return JSON.parse(raw) as FfprobeOutput
  } catch {
    return fail('MEDIA_INVALID', '媒体探测输出无法解析')
  }
}

async function runFfprobeJson(args: readonly string[], deps: MediaDeps, label: string): Promise<unknown> {
  const result = await runProcess({
    command: deps.ffprobePath,
    args: ['-v', 'error', '-protocol_whitelist', 'file', ...args],
    timeoutMs: mediaTimeout(deps),
    label,
    missingCode: 'DEPENDENCY_MISSING',
    timeoutCode: 'MEDIA_TIMEOUT',
    failureCode: 'MEDIA_INVALID',
  })
  return parseProbeJson(result.stdout.toString('utf8'))
}

function requireVideoStream(streams: readonly FfprobeStream[]): FfprobeStream {
  const video = streams.find((stream) => stream.codec_type === 'video')
  if (video === undefined) fail('MEDIA_INVALID', '媒体不含有效的视频流')
  return video
}

function resolveDuration(output: FfprobeOutput, video: FfprobeStream): number {
  const duration = Number(output.format?.duration ?? video.duration)
  if (!Number.isFinite(duration) || duration <= 0) fail('MEDIA_INVALID', '媒体不含有效的视频流')
  return duration
}

type VideoSpec = { width: number; height: number; frameRate: number; rational: string }

function resolveVideoSpec(video: FfprobeStream): VideoSpec {
  const rational = video.avg_frame_rate !== '0/0' ? video.avg_frame_rate : video.r_frame_rate
  const frameRate = parseRatio(rational)
  if (!Number.isFinite(frameRate) || frameRate <= 0) fail('MEDIA_INVALID', '媒体视频流参数不完整')
  const width = video.width
  const height = video.height
  if (width === undefined) fail('MEDIA_INVALID', '媒体视频流参数不完整')
  if (height === undefined) fail('MEDIA_INVALID', '媒体视频流参数不完整')
  return { width, height, frameRate: round3(frameRate), rational: rational ?? '' }
}

function parseStreamInfo(parsed: unknown): MediaStreamInfo {
  const output = parsed as FfprobeOutput
  const streams = output.streams ?? []
  const video = requireVideoStream(streams)
  const audio = streams.find((stream) => stream.codec_type === 'audio')
  const duration = resolveDuration(output, video)
  const spec = resolveVideoSpec(video)
  const sizeBytes = Number(output.format?.size ?? 0)
  return {
    video: {
      width: spec.width,
      height: spec.height,
      frameRate: spec.frameRate,
      frameRateRational: spec.rational,
    },
    audio: audio !== undefined,
    durationSeconds: round3(duration),
    sizeBytes: Number.isFinite(sizeBytes) ? sizeBytes : 0,
  }
}

export async function inspectMedia(inputPath: string, deps: MediaDeps): Promise<MediaStreamInfo> {
  if (inputPath.length === 0) fail('MEDIA_INVALID', '缺少媒体路径')
  const parsed = await runFfprobeJson(
    ['-print_format', 'json', '-show_format', '-show_streams', inputPath],
    deps,
    'ffprobe 探测',
  )
  return parseStreamInfo(parsed)
}

export async function frameTimestamps(inputPath: string, deps: MediaDeps): Promise<number[]> {
  const parsed = (await runFfprobeJson(
    ['-select_streams', 'v:0', '-show_entries', 'frame=best_effort_timestamp_time', '-of', 'json', inputPath],
    deps,
    'ffprobe 帧时间戳',
  )) as { frames?: { best_effort_timestamp_time?: string }[] }
  const frames = parsed.frames ?? []
  const times: number[] = []
  for (const frame of frames) {
    const value = Number(frame.best_effort_timestamp_time)
    if (Number.isFinite(value)) times.push(round3(value))
  }
  if (times.length === 0) fail('MEDIA_INVALID', '媒体没有可读取的视频帧时间戳')
  return times
}

export function runFfmpeg(
  args: readonly string[],
  deps: MediaDeps,
  label = 'ffmpeg 媒体命令',
): ReturnType<typeof runProcess> {
  return runProcess({
    command: deps.ffmpegPath,
    args,
    timeoutMs: mediaTimeout(deps),
    label,
    missingCode: 'DEPENDENCY_MISSING',
    timeoutCode: 'MEDIA_TIMEOUT',
    failureCode: 'MEDIA_INVALID',
  })
}

export async function verifyMediaTools(
  deps: MediaDeps,
  timeoutCode: HypitDiagnosticCode = 'MEDIA_TIMEOUT',
): Promise<void> {
  const timeoutMs = Math.min(mediaTimeout(deps), 15_000)
  await runProcess({
    command: deps.ffmpegPath,
    args: ['-version'],
    timeoutMs,
    label: 'ffmpeg 依赖',
    missingCode: 'DEPENDENCY_MISSING',
    timeoutCode,
    failureCode: 'DEPENDENCY_MISSING',
  })
  await runProcess({
    command: deps.ffprobePath,
    args: ['-version'],
    timeoutMs,
    label: 'ffprobe 依赖',
    missingCode: 'DEPENDENCY_MISSING',
    timeoutCode,
    failureCode: 'DEPENDENCY_MISSING',
  })
}
