import { sampleFaces } from './reference-media-faces.js'
import { portraitRegion } from './reference-policy-crop-face.js'
import { readFile } from 'node:fs/promises'
import { join } from 'node:path'
import {
  checkPersonTrim,
  checkReferenceCrop,
  PERSON_MIN_VIDEO_PIXELS,
  personOutputSize,
  type CropRegion,
  type JmReferenceRole,
  type TrimRange,
} from './reference-policy.js'
import { sha256HexOf } from './reference-platform.js'
import {
  invalid,
  probeOrFail,
  round3,
  runFfmpeg,
  withSandbox,
  type ProcessedReferenceMedia,
  type SandboxContext,
} from './reference-media-core.js'

export const PORTRAIT_VERSION = 'head-motion-face-v1'
const PERSON_SOURCE_VERSION = 'head-motion-v2-min-pixels'
const PRODUCT_VIDEO_VERSION = 'video-crop-v1'

type VideoDimensions = { width: number; height: number }

type VideoRequest = {
  autoPortrait?: boolean
  role: JmReferenceRole
  bytes: Buffer
  fileName: string
  crop: CropRegion | null
  trim: TrimRange | null
}

function videoOutputVersion(role: JmReferenceRole): string {
  return role === 'person' ? PERSON_SOURCE_VERSION : PRODUCT_VIDEO_VERSION
}

function personVideoRegion(input: {
  role: JmReferenceRole
  video: VideoDimensions
  crop: CropRegion | null
}): CropRegion {
  const { video } = input
  const sourceWidth = video.width
  const sourceHeight = video.height
  const cropResult = checkReferenceCrop({
    role: input.role,
    region: input.crop,
    sourceWidth,
    sourceHeight,
  })
  if (!cropResult.ok) invalid(cropResult.message)
  return cropResult.value
}

function personTrimOf(sourceSeconds: number, trim: TrimRange | null): TrimRange {
  const trimResult = checkPersonTrim({
    sourceSeconds,
    start: trim?.start ?? null,
    duration: trim?.duration ?? null,
  })
  if (!trimResult.ok) invalid(trimResult.message)
  return { start: trimResult.start, duration: trimResult.duration }
}

function videoFfmpegArgs(input: {
  inputPath: string
  outputPath: string
  trim: TrimRange
  filter: string
  audioArgs: string[]
}): string[] {
  return [
    '-v',
    'error',
    '-nostdin',
    '-y',
    '-ss',
    String(input.trim.start),
    '-t',
    String(input.trim.duration),
    '-protocol_whitelist',
    'file',
    '-i',
    input.inputPath,
    '-vf',
    input.filter,
    '-c:v',
    'libx264',
    '-preset',
    'veryfast',
    '-crf',
    '20',
    '-pix_fmt',
    'yuv420p',
    ...input.audioArgs,
    '-movflags',
    '+faststart',
    input.outputPath,
  ]
}

function personFfmpegArgs(input: {
  inputPath: string
  outputPath: string
  region: CropRegion
  output: VideoDimensions
  trim: TrimRange
}): string[] {
  const { region, output } = input
  return videoFfmpegArgs({
    inputPath: input.inputPath,
    outputPath: input.outputPath,
    trim: input.trim,
    filter: `crop=${region.width}:${region.height}:${region.x}:${region.y},scale=${output.width}:${output.height}:flags=lanczos,setsar=1`,
    audioArgs: ['-an'],
  })
}

async function readProcessedVideo(input: {
  outputPath: string
  fileName: string
  width: number
  height: number
  audio: boolean
  version: string
  crop: CropRegion
  trim: TrimRange
}): Promise<ProcessedReferenceMedia> {
  const rendered = await readFile(input.outputPath)
  return {
    bytes: rendered,
    sha256: sha256HexOf(rendered),
    kind: 'video' as const,
    contentType: 'video/mp4',
    fileName: input.fileName,
    width: input.width,
    height: input.height,
    audio: input.audio,
    version: input.version,
    crop: input.crop,
    trim: input.trim,
  }
}

async function renderPersonVideo(input: {
  request: VideoRequest
  context: SandboxContext
}): Promise<ProcessedReferenceMedia> {
  const { request, context } = input
  const probe = await probeOrFail(context.inputPath, context, '人物参考视频')
  const video = probe.video
  if (!video) invalid('人物参考视频缺少视频画面')
  if (video.width * video.height < PERSON_MIN_VIDEO_PIXELS) {
    invalid(
      `人物参考视频分辨率过低（${video.width}×${video.height}），头部移动时无法清晰保留面貌，请更换更清晰的视频`,
    )
  }
  const trim = personTrimOf(probe.durationSeconds, request.trim)
  const crop = request.autoPortrait
    ? portraitRegion(await sampleFaces(context, video, trim, 'portrait'), video)
    : request.crop
  const region = personVideoRegion({ role: request.role, video, crop })
  const output = personOutputSize(region.width, region.height)
  const outputPath = join(context.workDir, 'output.mp4')
  await runFfmpeg(
    personFfmpegArgs({ inputPath: context.inputPath, outputPath, region, output, trim }),
    context,
    '人物参考视频裁切',
  )
  return readProcessedVideo({
    outputPath,
    fileName: request.fileName,
    width: output.width,
    height: output.height,
    audio: false,
    version: request.autoPortrait ? PORTRAIT_VERSION : videoOutputVersion('person'),
    crop: region,
    trim,
  })
}

export async function processPersonVideo(input: VideoRequest): Promise<ProcessedReferenceMedia> {
  return withSandbox(input.bytes, '.mp4', (context) => renderPersonVideo({ request: input, context }))
}

function assertProductStart(start: number, sourceSeconds: number): void {
  if (!Number.isFinite(start) || start < 0 || start >= sourceSeconds) {
    invalid('裁短起点必须在视频时长范围内')
  }
}

function productDurationOf(input: TrimRange | null, sourceSeconds: number, start: number): number {
  return input?.duration ?? Math.min(sourceSeconds, Math.max(0, sourceSeconds - start))
}

function assertProductDuration(duration: number, available: number): void {
  if (!Number.isFinite(duration) || duration <= 0) invalid('裁短时长必须大于 0 秒')
  if (duration > available + 0.05) {
    invalid(`裁短时长不能超过源视频剩余时长 ${available.toFixed(2)} 秒`)
  }
}

function productTrimOf(input: TrimRange | null, sourceSeconds: number): TrimRange {
  const start = input?.start ?? 0
  assertProductStart(start, sourceSeconds)
  const available = sourceSeconds - start
  const duration = productDurationOf(input, sourceSeconds, start)
  assertProductDuration(duration, available)
  return { start: round3(start), duration: round3(Math.min(duration, available)) }
}

function supplementalVideoRegion(input: {
  video: VideoDimensions | null
  crop: CropRegion | null
  role: JmReferenceRole
}): CropRegion {
  const { video } = input
  if (!video) invalid('参考视频缺少视频画面')
  const cropResult = checkReferenceCrop({
    role: input.role,
    region: input.crop,
    sourceWidth: video.width,
    sourceHeight: video.height,
  })
  if (!cropResult.ok) invalid(cropResult.message)
  return cropResult.value
}

function productFfmpegArgs(input: {
  inputPath: string
  outputPath: string
  region: CropRegion
  trim: TrimRange
  hasAudio: boolean
}): string[] {
  const { region } = input
  return videoFfmpegArgs({
    inputPath: input.inputPath,
    outputPath: input.outputPath,
    trim: input.trim,
    filter: `crop=${region.width}:${region.height}:${region.x}:${region.y},setsar=1`,
    audioArgs: input.hasAudio ? ['-c:a', 'aac', '-b:a', '96k', '-ar', '44100', '-ac', '1'] : ['-an'],
  })
}

async function renderSupplementalVideo(input: {
  request: VideoRequest
  context: SandboxContext
}): Promise<ProcessedReferenceMedia> {
  const { request, context } = input
  const label = request.role === 'location' ? '场地参考视频' : '产品参考视频'
  const probe = await probeOrFail(context.inputPath, context, label)
  const region = supplementalVideoRegion({ video: probe.video, crop: request.crop, role: request.role })
  const trim = productTrimOf(request.trim, probe.durationSeconds)
  const hasAudio = probe.audio !== null
  const outputPath = join(context.workDir, 'output.mp4')
  await runFfmpeg(
    productFfmpegArgs({ inputPath: context.inputPath, outputPath, region, trim, hasAudio }),
    context,
    `${label}裁切`,
  )
  return readProcessedVideo({
    outputPath,
    fileName: request.fileName,
    width: region.width,
    height: region.height,
    audio: hasAudio,
    version: PRODUCT_VIDEO_VERSION,
    crop: region,
    trim,
  })
}

export async function processSupplementalVideo(input: VideoRequest): Promise<ProcessedReferenceMedia> {
  return withSandbox(input.bytes, '.mp4', (context) => renderSupplementalVideo({ request: input, context }))
}
