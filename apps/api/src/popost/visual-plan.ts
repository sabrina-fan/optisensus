import { writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import type { PlatformCaller } from '../platform-assets.client.js'
import { PopostError } from './errors.ts'
import { ffmpegRun, isTimeoutError, probeMedia, type MediaContext } from './media-run.ts'
import type { PopostPlatformService } from './platform.service.ts'
import type { PopostSpec } from './types.ts'

export type VisualKind = 'image' | 'video'

export type VisualPlan = {
  index: number
  versionId: string
  kind: VisualKind
  fileName: string
  assetPath: string
  materialId: string
}

export type VisualPlanInput = {
  spec: PopostSpec
  sceneSeconds: readonly number[]
  caller: PlatformCaller
  platform: PopostPlatformService
  assetsDir: string
  workDir: string
  ctx: MediaContext
}

const IMAGE_EXTENSIONS: Readonly<Record<string, string>> = {
  'image/png': 'png',
  'image/jpeg': 'jpg',
  'image/webp': 'webp',
  'image/bmp': 'bmp',
}

const VIDEO_EXTENSIONS: Readonly<Record<string, string>> = {
  'video/mp4': 'mp4',
  'video/webm': 'webm',
  'video/quicktime': 'mov',
  'video/x-matroska': 'mkv',
}

type KindAndExtension = { kind: VisualKind; extension: string }

function kindOf(contentType: string): KindAndExtension | undefined {
  const normalized = contentType.toLowerCase().split(';')[0]?.trim() ?? ''
  const image = IMAGE_EXTENSIONS[normalized]
  if (image !== undefined) return { kind: 'image', extension: image }
  const video = VIDEO_EXTENSIONS[normalized]
  if (video !== undefined) return { kind: 'video', extension: video }
  return undefined
}

function mediaInvalid(message: string): never {
  throw new PopostError('POPOST_MEDIA_INVALID', message)
}

async function checkVideoLength(
  input: VisualPlanInput,
  index: number,
  raw: string,
  seconds: number,
): Promise<void> {
  let probe
  try {
    probe = await probeMedia(input.ctx, raw)
  } catch (error) {
    if (isTimeoutError(error)) throw error
    return mediaInvalid('素材无法读取或不支持该格式')
  }
  if (probe.video === null) return mediaInvalid('素材不含视频流')
  if (probe.durationSeconds + 0.02 < seconds) {
    throw new PopostError(
      'POPOST_MEDIA_TOO_SHORT',
      `第 ${index + 1} 段视频短于所需的 ${seconds.toFixed(1)} 秒，请缩短分镜或更换素材`,
    )
  }
}

async function transcodeImage(
  input: VisualPlanInput,
  index: number,
  raw: string,
  output: string,
): Promise<void> {
  const { width, height } = input.spec
  try {
    await ffmpegRun(
      input.ctx,
      [
        '-y',
        '-hide_banner',
        '-loglevel',
        'error',
        '-i',
        raw,
        '-an',
        '-threads',
        '2',
        '-vf',
        `scale=${width}:${height}:force_original_aspect_ratio=increase,crop=${width}:${height},setsar=1`,
        '-frames:v',
        '1',
        '-q:v',
        '2',
        output,
      ],
      `第 ${index + 1} 段图片处理`,
    )
  } catch (error) {
    if (isTimeoutError(error)) throw error
    return mediaInvalid('素材无法读取或不支持该格式')
  }
}

async function transcodeVideo(
  input: VisualPlanInput,
  index: number,
  raw: string,
  output: string,
  seconds: number,
): Promise<void> {
  const { width, height } = input.spec
  try {
    await ffmpegRun(
      input.ctx,
      [
        '-y',
        '-hide_banner',
        '-loglevel',
        'error',
        '-i',
        raw,
        '-an',
        '-threads',
        '2',
        '-vf',
        `scale=${width}:${height}:force_original_aspect_ratio=increase,crop=${width}:${height},setsar=1`,
        '-t',
        String(seconds),
        '-r',
        '30',
        '-c:v',
        'libx264',
        '-pix_fmt',
        'yuv420p',
        '-preset',
        'veryfast',
        '-crf',
        '17',
        '-movflags',
        '+faststart',
        output,
      ],
      `第 ${index + 1} 段视频处理`,
    )
  } catch (error) {
    if (isTimeoutError(error)) throw error
    return mediaInvalid('素材无法读取或不支持该格式')
  }
}

async function planOne(input: VisualPlanInput, index: number): Promise<VisualPlan | null> {
  const scene = input.spec.scenes[index]!
  if (scene.visualVersionId === null) return null
  const downloaded = await input.platform.downloadInput(
    input.caller,
    scene.visualVersionId,
    'POPOST_MEDIA_INVALID',
  )
  const kind = kindOf(downloaded.version.contentType)
  if (kind === undefined) return mediaInvalid('素材类型不受支持')
  const seconds = input.sceneSeconds[index] ?? scene.seconds
  const raw = join(input.workDir, `visual-${index}.input.${kind.extension}`)
  await writeFile(raw, downloaded.bytes)
  const fileName = `visual-${index}.${kind.kind === 'video' ? 'mp4' : 'jpg'}`
  const output = join(input.assetsDir, fileName)
  if (kind.kind === 'video') {
    await checkVideoLength(input, index, raw, seconds)
    await transcodeVideo(input, index, raw, output, seconds)
  } else {
    await transcodeImage(input, index, raw, output)
  }
  return {
    index,
    versionId: scene.visualVersionId,
    kind: kind.kind,
    fileName,
    assetPath: output,
    materialId: `visual-${index}`,
  }
}

export async function planVisuals(input: VisualPlanInput): Promise<(VisualPlan | null)[]> {
  const plans: (VisualPlan | null)[] = []
  for (let index = 0; index < input.spec.scenes.length; index += 1) {
    plans.push(await planOne(input, index))
  }
  return plans
}
