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
  type SandboxPaths,
  type Tools,
} from './reference-media-core.js'

const PERSON_SOURCE_VERSION = 'head-motion-v2-min-pixels'
const PRODUCT_VIDEO_VERSION = 'video-crop-v1'

type VideoDimensions = { width: number; height: number }

type PersonVideoRequest = {
  role: JmReferenceRole
  bytes: Buffer
  fileName: string
  crop: CropRegion | null
  trim: TrimRange | null
}

type ProductVideoRequest = {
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
  video: VideoDimensions | null
  crop: CropRegion | null
}): CropRegion {
  const { video } = input
  if (!video) invalid('人物参考视频缺少视频画面')
  const sourceWidth = video.width
  const sourceHeight = video.height
  if (sourceWidth * sourceHeight < PERSON_MIN_VIDEO_PIXELS) {
    invalid(
      `人物参考视频分辨率过低（${sourceWidth}×${sourceHeight}），头部移动时无法清晰保留面貌，请更换更清晰的视频`,
    )
  }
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
  request: PersonVideoRequest
  inputPath: string
  paths: SandboxPaths
  env: NodeJS.ProcessEnv
  tools: Tools
}): Promise<ProcessedReferenceMedia> {
  const { request, inputPath, paths, env, tools } = input
  const probe = await probeOrFail(inputPath, env, tools, '人物参考视频')
  const region = personVideoRegion({ role: request.role, video: probe.video, crop: request.crop })
  const trim = personTrimOf(probe.durationSeconds, request.trim)
  const output = personOutputSize(region.width, region.height)
  const outputPath = join(paths.tmpDir, 'output.mp4')
  await runFfmpeg(
    personFfmpegArgs({ inputPath, outputPath, region, output, trim }),
    env,
    tools,
    '人物参考视频裁切',
  )
  return readProcessedVideo({
    outputPath,
    fileName: request.fileName,
    width: output.width,
    height: output.height,
    audio: false,
    version: videoOutputVersion('person'),
    crop: region,
    trim,
  })
}

export async function processPersonVideo(input: PersonVideoRequest): Promise<ProcessedReferenceMedia> {
  return withSandbox(input.bytes, '.mp4', (inputPath, paths, env, tools) =>
    renderPersonVideo({ request: input, inputPath, paths, env, tools }),
  )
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

function productVideoRegion(input: { video: VideoDimensions | null; crop: CropRegion | null }): CropRegion {
  const { video } = input
  if (!video) invalid('产品参考视频缺少视频画面')
  const cropResult = checkReferenceCrop({
    role: 'product',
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

async function renderProductVideo(input: {
  request: ProductVideoRequest
  inputPath: string
  paths: SandboxPaths
  env: NodeJS.ProcessEnv
  tools: Tools
}): Promise<ProcessedReferenceMedia> {
  const { request, inputPath, paths, env, tools } = input
  const probe = await probeOrFail(inputPath, env, tools, '产品参考视频')
  const region = productVideoRegion({ video: probe.video, crop: request.crop })
  const trim = productTrimOf(request.trim, probe.durationSeconds)
  const hasAudio = probe.audio !== null
  const outputPath = join(paths.tmpDir, 'output.mp4')
  await runFfmpeg(
    productFfmpegArgs({ inputPath, outputPath, region, trim, hasAudio }),
    env,
    tools,
    '产品参考视频裁切',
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

export async function processProductVideo(input: ProductVideoRequest): Promise<ProcessedReferenceMedia> {
  return withSandbox(input.bytes, '.mp4', (inputPath, paths, env, tools) =>
    renderProductVideo({ request: input, inputPath, paths, env, tools }),
  )
}
