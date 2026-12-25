import assert from 'node:assert/strict'
import { createHash } from 'node:crypto'
import { mkdir, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { createCanvas } from '@napi-rs/canvas'
import { runCommand } from './frame-studio-command.mts'

export const FFMPEG_BIN = '/opt/homebrew/bin/ffmpeg'
export const FFPROBE_BIN = '/opt/homebrew/bin/ffprobe'

export type SyntheticClip = {
  readonly path: string
  readonly sha256: string
  readonly byteSize: number
  readonly cleanup: () => Promise<void>
}

export type VideoFrame = {
  readonly pts: number
  readonly end: number
}

export type VideoProbeData = {
  readonly width: number
  readonly height: number
  readonly codedWidth: number
  readonly codedHeight: number
  readonly rotation: 0 | 90 | 180 | 270
  readonly firstPts: number
  readonly durationPts: number
  readonly timeBaseNumerator: number
  readonly timeBaseDenominator: number
  readonly frameRateNumerator: number
  readonly frameRateDenominator: number
  readonly endConfirmed: boolean
  readonly hasAudio: boolean
  readonly videoCodec: string
  readonly audioCodec?: string
  readonly formatName: string
  readonly frames: readonly VideoFrame[]
}

function parseRate(value: unknown): { numerator: number; denominator: number } | undefined {
  if (typeof value !== 'string') return undefined
  const match = /^(\d+)\/(\d+)$/u.exec(value)
  if (match === null) return undefined
  let numerator = Number(match[1])
  let denominator = Number(match[2])
  if (!Number.isSafeInteger(numerator) || !Number.isSafeInteger(denominator) || denominator === 0) {
    return undefined
  }
  const gcd = (a: number, b: number): number => (b === 0 ? a : gcd(b, a % b))
  const factor = gcd(numerator, denominator)
  numerator /= factor
  denominator /= factor
  return { numerator, denominator }
}

function parseTimeBase(value: unknown): { numerator: number; denominator: number } | undefined {
  return parseRate(value)
}

function sideDataRotation(stream: Record<string, unknown>): unknown {
  const sideData = stream.side_data_list
  if (!Array.isArray(sideData)) return undefined
  let raw: unknown
  for (const entry of sideData) {
    if (typeof entry !== 'object' || entry === null) continue
    const rotation = (entry as Record<string, unknown>).rotation
    if (rotation !== undefined) raw = rotation
  }
  return raw
}

function rotationNumber(raw: unknown): number | undefined {
  if (typeof raw === 'number') return Number.isFinite(raw) ? raw : undefined
  if (typeof raw !== 'string') return undefined
  const numeric = Number(raw)
  return Number.isFinite(numeric) ? numeric : undefined
}

function rotationOf(stream: Record<string, unknown>): 0 | 90 | 180 | 270 {
  let raw = sideDataRotation(stream)
  if (raw === undefined) {
    const tags = stream.tags
    if (typeof tags === 'object' && tags !== null) raw = (tags as Record<string, unknown>).rotate
  }
  const numeric = rotationNumber(raw)
  if (numeric === undefined) return 0
  const normalized = (((Math.round(numeric / 90) * 90) % 360) + 360) % 360
  if (normalized === 90 || normalized === 180 || normalized === 270) return normalized
  return 0
}

function numberField(value: unknown): number | undefined {
  return typeof value === 'number' && Number.isFinite(value) ? value : undefined
}

function stringField(value: unknown): string | undefined {
  return typeof value === 'string' && value.length > 0 ? value : undefined
}

function framePtsOf(frame: Record<string, unknown>): number | undefined {
  const pts = numberField(frame.best_effort_timestamp) ?? numberField(frame.pts)
  return pts === undefined ? undefined : Math.trunc(pts)
}

function frameDurationOf(frame: Record<string, unknown>): number | undefined {
  return numberField(frame.duration) ?? numberField(frame.pkt_duration) ?? numberField(frame.duration_ts)
}

function normalizeFrames(
  rawFrames: readonly Record<string, unknown>[],
  fallbackDuration: number,
): VideoFrame[] {
  const points = rawFrames
    .map(framePtsOf)
    .filter((value): value is number => value !== undefined)
    .sort((left, right) => left - right)
  const unique = [...new Set(points)]
  return unique.map((pts, index) => {
    const next = unique[index + 1]
    if (next !== undefined) return { pts, end: next }
    const declared = rawFrames.map(frameDurationOf).find((value) => value !== undefined && value > 0)
    return { pts, end: pts + (declared ?? fallbackDuration) }
  })
}

async function runProbe(path: string): Promise<Record<string, unknown>> {
  const result = await runCommand({
    command: FFPROBE_BIN,
    args: [
      '-v',
      'error',
      '-print_format',
      'json',
      '-select_streams',
      'v:0',
      '-show_streams',
      '-show_format',
      '-show_frames',
      '-show_entries',
      'stream=codec_name,width,height,coded_width,coded_height,time_base,start_pts,duration_ts,avg_frame_rate,r_frame_rate:stream_side_data_list=rotation:stream_tags=rotate:format=format_name,duration:frame=pts,best_effort_timestamp,duration,pkt_duration',
      path,
    ],
  })
  if (result.code !== 0) throw new Error(`ffprobe 失败: ${result.stderr.slice(0, 200)}`)
  return JSON.parse(result.stdout.toString('utf8')) as Record<string, unknown>
}

function firstStream(parsed: Record<string, unknown>): Record<string, unknown> {
  const streams = Array.isArray(parsed.streams) ? (parsed.streams as Record<string, unknown>[]) : []
  const stream = streams[0]
  if (stream === undefined) throw new Error('视频缺少视频轨')
  return stream
}

function formatRecordOf(parsed: Record<string, unknown>): Record<string, unknown> {
  if (typeof parsed.format === 'object' && parsed.format !== null) {
    return parsed.format as Record<string, unknown>
  }
  return {}
}

type VideoDimensions = {
  readonly width: number
  readonly height: number
  readonly codedWidth: number
  readonly codedHeight: number
}

function dimensionsOf(stream: Record<string, unknown>): VideoDimensions {
  const width = numberField(stream.width)
  const height = numberField(stream.height)
  const codedWidth = numberField(stream.coded_width) ?? width
  const codedHeight = numberField(stream.coded_height) ?? height
  if (width === undefined || height === undefined || codedWidth === undefined || codedHeight === undefined) {
    throw new Error('视频尺寸无效')
  }
  return { width, height, codedWidth, codedHeight }
}

function durationPtsOf(
  stream: Record<string, unknown>,
  format: Record<string, unknown>,
  timeBase: { numerator: number; denominator: number },
  frames: readonly VideoFrame[],
  firstPts: number,
): number {
  const formatSeconds = numberField(Number(format.duration))
  const streamDuration = numberField(stream.duration_ts)
  if (streamDuration !== undefined && streamDuration > 0) return Math.trunc(streamDuration)
  if (formatSeconds !== undefined && formatSeconds > 0) {
    return Math.round((formatSeconds * timeBase.denominator) / timeBase.numerator)
  }
  if (frames.length > 0) return frames.at(-1)!.end - firstPts
  return 0
}

function endConfirmedOf(
  frames: readonly VideoFrame[],
  firstPts: number,
  durationPts: number,
  fallbackDuration: number,
): boolean {
  const lastFrame = frames.at(-1)
  if (frames.length === 0 || lastFrame === undefined) return false
  if (lastFrame.end <= lastFrame.pts) return false
  return lastFrame.end <= firstPts + durationPts + fallbackDuration
}

export async function inspectVideo(path: string): Promise<VideoProbeData> {
  const parsed = await runProbe(path)
  const stream = firstStream(parsed)
  const timeBase = parseTimeBase(stream.time_base)
  const frameRate = parseRate(stream.avg_frame_rate) ?? parseRate(stream.r_frame_rate)
  if (timeBase === undefined || frameRate === undefined) throw new Error('视频时间基或帧率无效')
  const format = formatRecordOf(parsed)
  const dimensions = dimensionsOf(stream)
  const firstPts = Math.trunc(numberField(stream.start_pts) ?? 0)
  const rawFrames = Array.isArray(parsed.frames) ? (parsed.frames as Record<string, unknown>[]) : []
  const fallbackDuration = Math.max(
    1,
    Math.round((timeBase.denominator * frameRate.denominator) / frameRate.numerator),
  )
  const frames = normalizeFrames(rawFrames, fallbackDuration)
  const durationPts = durationPtsOf(stream, format, timeBase, frames, firstPts)
  return {
    ...dimensions,
    rotation: rotationOf(stream),
    firstPts,
    durationPts,
    timeBaseNumerator: timeBase.numerator,
    timeBaseDenominator: timeBase.denominator,
    frameRateNumerator: frameRate.numerator,
    frameRateDenominator: frameRate.denominator,
    endConfirmed: endConfirmedOf(frames, firstPts, durationPts, fallbackDuration),
    hasAudio: false,
    videoCodec: stringField(stream.codec_name) ?? '',
    formatName: stringField(format.format_name) ?? '',
    frames,
  }
}

export function scaledOutputDimensions(
  sourceWidth: number,
  sourceHeight: number,
  maxLongEdge: number,
): { width: number; height: number } {
  const longEdge = Math.max(sourceWidth, sourceHeight)
  if (longEdge <= maxLongEdge) return { width: sourceWidth, height: sourceHeight }
  const roundHalfUp = (value: number): number => Math.max(1, Math.floor(value + 0.5))
  if (sourceWidth >= sourceHeight) {
    return { width: maxLongEdge, height: roundHalfUp((sourceHeight * maxLongEdge) / sourceWidth) }
  }
  return { width: roundHalfUp((sourceWidth * maxLongEdge) / sourceHeight), height: maxLongEdge }
}

export function jpegQualityQscale(qualityPercent: number): number {
  const clamped = Math.min(100, Math.max(1, Math.floor(qualityPercent)))
  const mapped = 31 - ((clamped - 1) * 29) / 99
  return Math.min(31, Math.max(2, Math.round(mapped)))
}

export async function extractFrameJpeg(input: {
  readonly sourcePath: string
  readonly frameIndex: number
  readonly width: number
  readonly height: number
  readonly qualityPercent: number
  readonly outputPath: string
}): Promise<Buffer> {
  const result = await runCommand({
    command: FFMPEG_BIN,
    args: [
      '-v',
      'error',
      '-y',
      '-i',
      input.sourcePath,
      '-vf',
      'select=eq(n\\,' +
        String(input.frameIndex) +
        '),scale=' +
        String(input.width) +
        ':' +
        String(input.height) +
        ':flags=lanczos',
      '-frames:v',
      '1',
      '-q:v',
      String(jpegQualityQscale(input.qualityPercent)),
      '-f',
      'image2',
      '-update',
      '1',
      input.outputPath,
    ],
  })
  if (result.code !== 0) throw new Error(`ffmpeg 取帧失败: ${result.stderr.slice(0, 200)}`)
  return readFile(input.outputPath)
}

async function drawSolidFrames(
  dir: string,
  width: number,
  height: number,
  frameCount: number,
  colors: readonly string[],
): Promise<void> {
  for (let index = 0; index < frameCount; index += 1) {
    const canvas = createCanvas(width, height)
    const context = canvas.getContext('2d')
    context.fillStyle = colors[index % colors.length]!
    context.fillRect(0, 0, width, height)
    await writeFile(join(dir, `frame_${String(index).padStart(3, '0')}.png`), canvas.toBuffer('image/png'))
  }
}

async function encodeSyntheticClip(dir: string, outputPath: string, fps: number): Promise<void> {
  const result = await runCommand({
    command: FFMPEG_BIN,
    args: [
      '-v',
      'error',
      '-y',
      '-framerate',
      String(fps),
      '-i',
      join(dir, 'frame_%03d.png'),
      '-c:v',
      'libx264',
      '-preset',
      'ultrafast',
      '-pix_fmt',
      'yuv420p',
      '-video_track_timescale',
      String(300_000),
      '-g',
      '1',
      '-bf',
      '0',
      '-movflags',
      '+faststart',
      outputPath,
    ],
  })
  if (result.code !== 0) throw new Error(`合成视频生成失败: ${result.stderr.slice(0, 200)}`)
}

export async function generateSyntheticClip(
  input: {
    readonly dir?: string
    readonly width?: number
    readonly height?: number
    readonly frameCount?: number
    readonly fps?: number
    readonly colors?: readonly string[]
    readonly fileName?: string
  } = {},
): Promise<SyntheticClip> {
  const width = input.width ?? 1920
  const height = input.height ?? 1080
  const frameCount = input.frameCount ?? 12
  const fps = input.fps ?? 24
  const colors = input.colors ?? [
    '#ff0000',
    '#00ff00',
    '#0000ff',
    '#ffff00',
    '#ff00ff',
    '#00ffff',
    '#ff8000',
    '#8000ff',
    '#00ff80',
    '#ffffff',
    '#808080',
    '#000000',
  ]
  const dir = input.dir ?? (await mkdtemp(join(tmpdir(), 'frame-studio-clip-')))
  await mkdir(dir, { recursive: true })
  await drawSolidFrames(dir, width, height, frameCount, colors)
  const outputPath = join(dir, input.fileName ?? 'synthetic-clip.mp4')
  await encodeSyntheticClip(dir, outputPath, fps)
  const bytes = await readFile(outputPath)
  return {
    path: outputPath,
    sha256: createHash('sha256').update(bytes).digest('hex'),
    byteSize: bytes.length,
    cleanup: async () => {
      await rm(dir, { recursive: true, force: true })
    },
  }
}

export {
  cleanupDir,
  createMinimalJpeg,
  createMinimalPng,
  createMinimalWebp,
} from './frame-studio-image-fixtures.mts'

export { assert }
