import { isRenderError } from '../render/errors.ts'
import { runSandboxCommand } from '../render/process.ts'
import type { SandboxJob } from '../render/sandbox-types.ts'
import { fail, type HypitDiagnosticCode } from './errors.ts'
import { runProcess, type ProcessResult } from './process.ts'

type MediaSandbox = {
  job: SandboxJob
  env: NodeJS.ProcessEnv
}

export type MediaDeps = {
  ffmpegPath: string
  ffprobePath: string
  timeoutMs?: number
  sandbox?: MediaSandbox
}

type MediaCommandSpec = {
  role: 'ffmpeg' | 'ffprobe'
  command: string
  args: readonly string[]
  deps: MediaDeps
  label: string
  timeoutMs?: number
  missingCode: HypitDiagnosticCode
  timeoutCode: HypitDiagnosticCode
  failureCode: HypitDiagnosticCode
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
  codec_name?: string
  sample_rate?: string
  channels?: number
  codec_type?: string
  width?: number
  height?: number
  avg_frame_rate?: string
  r_frame_rate?: string
  duration?: string
}

type FfprobeOutput = {
  streams?: FfprobeStream[]
  format?: { format_name?: string; duration?: string; size?: string }
}

function parseProbeJson(raw: string): FfprobeOutput {
  try {
    return JSON.parse(raw) as FfprobeOutput
  } catch {
    return fail('MEDIA_INVALID', '媒体探测输出无法解析')
  }
}

function mapRenderFailure(error: unknown, spec: MediaCommandSpec): never {
  if (!isRenderError(error)) throw error
  if (error.code === 'RENDER_DEPENDENCY_MISSING') {
    fail(spec.missingCode, `缺少依赖：${spec.label}`, error.detail)
  }
  if (error.code === 'RENDER_TIMEOUT') {
    fail(spec.timeoutCode, `${spec.label}超时`, error.detail)
  }
  fail(spec.failureCode, `${spec.label}失败`, error.detail ?? error.message)
}

async function runMediaCommand(spec: MediaCommandSpec): Promise<ProcessResult> {
  const timeoutMs = spec.timeoutMs ?? mediaTimeout(spec.deps)
  if (spec.deps.sandbox === undefined) {
    return runProcess({
      command: spec.command,
      args: spec.args,
      timeoutMs,
      label: spec.label,
      missingCode: spec.missingCode,
      timeoutCode: spec.timeoutCode,
      failureCode: spec.failureCode,
    })
  }
  try {
    return await runSandboxCommand({
      command: spec.command,
      toolRole: spec.role,
      args: spec.args,
      env: spec.deps.sandbox.env,
      timeoutMs,
      label: spec.label,
      job: spec.deps.sandbox.job,
      missingCode: 'RENDER_DEPENDENCY_MISSING',
      timeoutCode: 'RENDER_TIMEOUT',
      failureCode: 'RENDER_FAILED',
    })
  } catch (error) {
    mapRenderFailure(error, spec)
  }
}

async function runFfprobeJson(args: readonly string[], deps: MediaDeps, label: string): Promise<unknown> {
  const result = await runMediaCommand({
    role: 'ffprobe',
    command: deps.ffprobePath,
    args: ['-v', 'error', '-protocol_whitelist', 'file', ...args],
    deps,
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

async function probeStreams(inputPath: string, deps: MediaDeps) {
  if (inputPath.length === 0) fail('MEDIA_INVALID', '缺少媒体路径')
  const parsed = await runFfprobeJson(
    ['-print_format', 'json', '-show_format', '-show_streams', inputPath],
    deps,
    'ffprobe 探测',
  )
  return parsed as FfprobeOutput
}

export async function inspectMedia(inputPath: string, deps: MediaDeps): Promise<MediaStreamInfo> {
  return parseStreamInfo(await probeStreams(inputPath, deps))
}

export async function inspectRenderedMp4(path: string, deps: MediaDeps) {
  const parsed = await probeStreams(path, deps)
  const streams = parsed.streams ?? []
  const video = requireVideoStream(streams)
  verifyAudio(streams.find((stream) => stream.codec_type === 'audio'))
  if (
    !parsed.format?.format_name?.split(',').includes('mp4') ||
    streams.length !== 2 ||
    video.codec_name !== 'h264'
  )
    fail('RENDER_FAILED', '成片必须是单视频、单音频的 H.264 MP4')
  return parseStreamInfo(parsed)
}

function verifyAudio(audio: FfprobeStream | undefined) {
  if (audio?.codec_name !== 'aac' || audio.sample_rate !== '48000' || audio.channels !== 2)
    fail('RENDER_FAILED', '成片音轨与预设不一致')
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
): Promise<ProcessResult> {
  return runMediaCommand({
    role: 'ffmpeg',
    command: deps.ffmpegPath,
    args,
    deps,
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
  await runMediaCommand({
    role: 'ffmpeg',
    command: deps.ffmpegPath,
    args: ['-version'],
    deps,
    timeoutMs,
    label: 'ffmpeg 依赖',
    missingCode: 'DEPENDENCY_MISSING',
    timeoutCode,
    failureCode: 'DEPENDENCY_MISSING',
  })
  await runMediaCommand({
    role: 'ffprobe',
    command: deps.ffprobePath,
    args: ['-version'],
    deps,
    timeoutMs,
    label: 'ffprobe 依赖',
    missingCode: 'DEPENDENCY_MISSING',
    timeoutCode,
    failureCode: 'DEPENDENCY_MISSING',
  })
}
