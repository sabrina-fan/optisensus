import { renderFail, type RenderErrorCode } from './errors.ts'
import { runSandboxCommand } from './process.ts'
import type { RenderRecipe } from './recipe.ts'
import type { SandboxJob } from './sandbox-types.ts'

export type MediaToolDeps = {
  ffmpegPath: string
  ffprobePath: string
}

export type ToolVersions = {
  ffmpeg: string
  ffprobe: string
}

type ProbedVideoStream = {
  codec: string
  width: number
  height: number
  frameRate: number
  rational: string
  frameCount: number | null
  durationSeconds: number | null
  pixelFormat: string | null
}

type ProbedAudioStream = {
  codec: string
  sampleRate: number
  channels: number
  durationSeconds: number | null
}

export type ProbedMedia = {
  formatName: string
  durationSeconds: number
  sizeBytes: number
  video: ProbedVideoStream | null
  audio: ProbedAudioStream | null
}

type OutputAudioSummary = {
  codec: string
  sampleRate: number
  channels: number
  durationSeconds: number | null
  mode: RenderRecipe['audio']['mode']
}

export type OutputSummary = {
  width: number
  height: number
  fps: number
  frames: number
  durationSeconds: number
  videoCodec: string
  pixelFormat: string
  audio: OutputAudioSummary
}

type ProbeOptions = {
  path: string
  deps: MediaToolDeps
  env: NodeJS.ProcessEnv
  timeoutMs: number
  countFrames?: boolean
  invalidCode?: RenderErrorCode
  job?: SandboxJob
}

type RawRecord = Record<string, unknown>

function isRecord(value: unknown): value is RawRecord {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}

function numeric(value: unknown): number | undefined {
  if (typeof value === 'number' && Number.isFinite(value)) return value
  if (typeof value === 'string' && value.length > 0) {
    const parsed = Number(value)
    if (Number.isFinite(parsed)) return parsed
  }
  return undefined
}

function optionalString(value: unknown): string | null {
  return typeof value === 'string' && value.length > 0 ? value : null
}

function parseRational(raw: string | undefined): number {
  if (raw === undefined || raw.length === 0) return 0
  const parts = raw.split('/')
  const numerator = Number(parts[0])
  const denominator = parts.length > 1 ? Number(parts[1]) : 1
  if (!Number.isFinite(numerator) || !Number.isFinite(denominator) || denominator === 0) return 0
  const value = numerator / denominator
  return Number.isFinite(value) ? value : 0
}

function parseFrameCount(stream: RawRecord): number | null {
  const counted = numeric(stream.nb_read_frames)
  if (counted !== undefined && counted >= 0) return Math.trunc(counted)
  const declared = numeric(stream.nb_frames)
  if (declared !== undefined && declared >= 0) return Math.trunc(declared)
  return null
}

function parseVideo(stream: RawRecord): ProbedVideoStream | null {
  if (stream.codec_type !== 'video') return null
  const codec = optionalString(stream.codec_name)
  const width = numeric(stream.width)
  const height = numeric(stream.height)
  if (codec === null || width === undefined || height === undefined) return null
  const rational = optionalString(stream.avg_frame_rate) ?? optionalString(stream.r_frame_rate) ?? ''
  const frameRate = parseRational(rational)
  if (frameRate <= 0) return null
  return {
    codec,
    width: Math.trunc(width),
    height: Math.trunc(height),
    frameRate,
    rational,
    frameCount: parseFrameCount(stream),
    durationSeconds: numeric(stream.duration) ?? null,
    pixelFormat: optionalString(stream.pix_fmt),
  }
}

function parseAudio(stream: RawRecord): ProbedAudioStream | null {
  if (stream.codec_type !== 'audio') return null
  const codec = optionalString(stream.codec_name)
  const sampleRate = numeric(stream.sample_rate)
  const channels = numeric(stream.channels)
  if (codec === null || sampleRate === undefined || channels === undefined) return null
  return {
    codec,
    sampleRate: Math.trunc(sampleRate),
    channels: Math.trunc(channels),
    durationSeconds: numeric(stream.duration) ?? null,
  }
}

function parseProbe(raw: unknown, invalidCode: RenderErrorCode): ProbedMedia {
  if (!isRecord(raw)) renderFail(invalidCode, '媒体探测输出无法解析')
  const format = isRecord(raw.format) ? raw.format : {}
  const streams = Array.isArray(raw.streams) ? raw.streams.filter(isRecord) : []
  const durationSeconds = numeric(format.duration)
  if (durationSeconds === undefined || durationSeconds <= 0) {
    renderFail(invalidCode, '媒体时长不可用')
  }
  const videoStream = streams.find((stream) => stream.codec_type === 'video')
  const audioStream = streams.find((stream) => stream.codec_type === 'audio')
  return {
    formatName: optionalString(format.format_name) ?? '',
    durationSeconds,
    sizeBytes: numeric(format.size) ?? 0,
    video: videoStream === undefined ? null : parseVideo(videoStream),
    audio: audioStream === undefined ? null : parseAudio(audioStream),
  }
}

export async function probeMediaFile(options: ProbeOptions): Promise<ProbedMedia> {
  const args = [
    '-v',
    'error',
    '-protocol_whitelist',
    'file',
    ...(options.countFrames === true ? ['-count_frames'] : []),
    '-print_format',
    'json',
    '-show_format',
    '-show_streams',
    options.path,
  ]
  const result = await runSandboxCommand({
    command: options.deps.ffprobePath,
    toolRole: 'ffprobe',
    args,
    env: options.env,
    timeoutMs: options.timeoutMs,
    label: 'ffprobe 媒体探测',
    missingCode: 'RENDER_DEPENDENCY_MISSING',
    timeoutCode: 'RENDER_TIMEOUT',
    failureCode: options.invalidCode ?? 'RENDER_INPUT_MISMATCH',
    ...(options.job === undefined ? {} : { job: options.job }),
  })
  let parsed: unknown
  try {
    parsed = JSON.parse(result.stdout.toString('utf8'))
  } catch {
    return renderFail(options.invalidCode ?? 'RENDER_INPUT_MISMATCH', '媒体探测输出无法解析')
  }
  return parseProbe(parsed, options.invalidCode ?? 'RENDER_INPUT_MISMATCH')
}

type VersionLineOptions = {
  toolPath: string
  env: NodeJS.ProcessEnv
  timeoutMs: number
  label: string
  role: 'ffmpeg' | 'ffprobe'
  job?: SandboxJob
}

async function versionLine(options: VersionLineOptions): Promise<string> {
  const result = await runSandboxCommand({
    command: options.toolPath,
    toolRole: options.role,
    args: ['-version'],
    env: options.env,
    timeoutMs: options.timeoutMs,
    label: options.label,
    missingCode: 'RENDER_DEPENDENCY_MISSING',
    timeoutCode: 'RENDER_TIMEOUT',
    failureCode: 'RENDER_FAILED',
    ...(options.job === undefined ? {} : { job: options.job }),
  })
  const line = result.stdout.toString('utf8').split('\n')[0]?.trim() ?? ''
  return line.length > 0 ? line.slice(0, 160) : 'unknown'
}

export async function readToolVersions(
  deps: MediaToolDeps,
  env: NodeJS.ProcessEnv,
  timeoutMs: number,
  job?: SandboxJob,
): Promise<ToolVersions> {
  const budget = Math.min(timeoutMs, 15_000)
  const shared = {
    env,
    timeoutMs: budget,
    ...(job === undefined ? {} : { job }),
  }
  const ffmpeg = await versionLine({
    ...shared,
    toolPath: deps.ffmpegPath,
    label: 'ffmpeg 版本',
    role: 'ffmpeg',
  })
  const ffprobe = await versionLine({
    ...shared,
    toolPath: deps.ffprobePath,
    label: 'ffprobe 版本',
    role: 'ffprobe',
  })
  return { ffmpeg, ffprobe }
}

export function assertVideoInputUsable(probe: ProbedMedia, recipe: RenderRecipe): void {
  if (probe.video === null) {
    renderFail('RENDER_INPUT_MISMATCH', '输入视频不含视频流', 'INPUT:video')
  }
  const requiredSeconds = recipe.output.frames / recipe.output.fps
  if (probe.durationSeconds + 0.02 < requiredSeconds) {
    renderFail(
      'RENDER_INPUT_TOO_SHORT',
      '输入视频短于固定配方输出时长',
      `INPUT_DURATION:${probe.durationSeconds}`,
    )
  }
  if (recipe.audio.mode === 'source' && probe.audio === null) {
    renderFail('RENDER_AUDIO_INVALID', '固定配方要求源音轨，但输入不含音轨', 'AUDIO:source-missing')
  }
}

function verifyVideoPart(probe: ProbedMedia, recipe: RenderRecipe): ProbedVideoStream {
  const video = probe.video
  if (video === null) return renderFail('RENDER_OUTPUT_INVALID', '渲染输出缺少视频流', 'OUTPUT:video-missing')
  if (video.codec !== 'h264') {
    renderFail('RENDER_OUTPUT_INVALID', '渲染输出视频编码不是 h264', `OUTPUT_CODEC:${video.codec}`)
  }
  if (video.pixelFormat !== null && video.pixelFormat !== 'yuv420p') {
    renderFail('RENDER_OUTPUT_INVALID', '渲染输出像素格式不是 yuv420p', `OUTPUT_PIX_FMT:${video.pixelFormat}`)
  }
  if (video.width !== recipe.output.width || video.height !== recipe.output.height) {
    renderFail(
      'RENDER_OUTPUT_INVALID',
      '渲染输出尺寸与固定配方不一致',
      `OUTPUT_SIZE:${video.width}x${video.height}`,
    )
  }
  if (Math.abs(video.frameRate - recipe.output.fps) > 0.01) {
    renderFail('RENDER_OUTPUT_INVALID', '渲染输出帧率与固定配方不一致', `OUTPUT_FPS:${video.frameRate}`)
  }
  if (video.frameCount === null) {
    renderFail('RENDER_OUTPUT_INVALID', '无法读取渲染输出帧数', 'OUTPUT:frames-missing')
  }
  if (video.frameCount !== recipe.output.frames) {
    renderFail(
      'RENDER_FRAME_MISMATCH',
      '渲染输出帧数与固定配方不一致',
      `FRAMES:${video.frameCount}/${recipe.output.frames}`,
    )
  }
  return video
}

function verifyAudioPart(probe: ProbedMedia, recipe: RenderRecipe): ProbedAudioStream {
  const audio = probe.audio
  if (audio === null) return renderFail('RENDER_AUDIO_INVALID', '渲染输出缺少音轨', 'OUTPUT:audio-missing')
  if (audio.codec !== 'aac') {
    renderFail('RENDER_AUDIO_INVALID', '渲染输出音频编码不是 aac', `AUDIO_CODEC:${audio.codec}`)
  }
  if (audio.sampleRate !== 48000) {
    renderFail('RENDER_AUDIO_INVALID', '渲染输出音频采样率不是 48000', `AUDIO_RATE:${audio.sampleRate}`)
  }
  if (audio.channels !== 2) {
    renderFail('RENDER_AUDIO_INVALID', '渲染输出音频声道数不是 2', `AUDIO_CHANNELS:${audio.channels}`)
  }
  const expected = recipe.output.frames / recipe.output.fps
  if (audio.durationSeconds !== null && Math.abs(audio.durationSeconds - expected) > 0.25) {
    renderFail(
      'RENDER_AUDIO_INVALID',
      '渲染输出音轨时长与固定配方不一致',
      `AUDIO_DURATION:${audio.durationSeconds}`,
    )
  }
  return audio
}

export function verifyOutputProbe(probe: ProbedMedia, recipe: RenderRecipe): OutputSummary {
  const expectedDuration = recipe.output.frames / recipe.output.fps
  if (Math.abs(probe.durationSeconds - expectedDuration) > 0.15) {
    renderFail(
      'RENDER_OUTPUT_INVALID',
      '渲染输出时长与固定配方不一致',
      `OUTPUT_DURATION:${probe.durationSeconds}`,
    )
  }
  const video = verifyVideoPart(probe, recipe)
  const audio = verifyAudioPart(probe, recipe)
  return {
    width: video.width,
    height: video.height,
    fps: Math.round(video.frameRate * 1000) / 1000,
    frames: video.frameCount ?? 0,
    durationSeconds: probe.durationSeconds,
    videoCodec: video.codec,
    pixelFormat: video.pixelFormat ?? 'yuv420p',
    audio: {
      codec: audio.codec,
      sampleRate: audio.sampleRate,
      channels: audio.channels,
      durationSeconds: audio.durationSeconds,
      mode: recipe.audio.mode,
    },
  }
}
