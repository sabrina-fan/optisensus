import { parseImageContentType, parseImageInfo } from '../frame-image-info.js'
import { createCanvas, loadImage } from '@napi-rs/canvas'
import {
  checkReferenceCrop,
  defaultCropRegion,
  WARDROBE_MIN_OUTPUT_EDGE,
  type CropRegion,
  type JmReferenceRole,
  type TrimRange,
} from './reference-policy.js'
import { sha256HexOf } from './reference-platform.js'
import { evenCeil, invalid, type ProcessedReferenceMedia } from './reference-media-core.js'
import { processPersonVideo, processSupplementalVideo } from './reference-media-video.js'

export type { ProcessedReferenceMedia }

const PRODUCT_IMAGE_VERSION = 'image-crop-v1'
const WARDROBE_IMAGE_VERSION = 'wardrobe-crop-v1'

async function readImageDimensions(bytes: Buffer): Promise<{ width: number; height: number }> {
  let image: Awaited<ReturnType<typeof loadImage>>
  try {
    image = await loadImage(bytes)
  } catch {
    invalid('参考图片无法解析，请更换文件后重试')
  }
  const width = Number(image.width)
  const height = Number(image.height)
  if (!Number.isInteger(width) || !Number.isInteger(height) || width <= 0 || height <= 0) {
    invalid('参考图片无法解析，请更换文件后重试')
  }
  return { width, height }
}

async function encodeImageCrop(input: {
  bytes: Buffer
  region: CropRegion
  outputWidth: number
  outputHeight: number
}): Promise<Buffer> {
  let image: Awaited<ReturnType<typeof loadImage>>
  try {
    image = await loadImage(input.bytes)
  } catch {
    invalid('参考图片无法解析，请更换文件后重试')
  }
  const canvas = createCanvas(input.outputWidth, input.outputHeight)
  const context = canvas.getContext('2d')
  context.drawImage(
    image,
    input.region.x,
    input.region.y,
    input.region.width,
    input.region.height,
    0,
    0,
    input.outputWidth,
    input.outputHeight,
  )
  return canvas.toBuffer('image/png')
}

async function processImage(input: {
  role: JmReferenceRole
  bytes: Buffer
  fileName: string
  crop: CropRegion | null
}): Promise<ProcessedReferenceMedia> {
  const { bytes, crop, role } = input
  const dimensions = await readImageDimensions(bytes)
  const cropResult = checkReferenceCrop({
    role,
    region: crop ?? defaultCropRegion(role, dimensions.width, dimensions.height),
    sourceWidth: dimensions.width,
    sourceHeight: dimensions.height,
  })
  if (!cropResult.ok) invalid(cropResult.message)
  const region = cropResult.value
  let outputWidth = region.width
  let outputHeight = region.height
  if (role === 'wardrobe') {
    const shortest = Math.min(region.width, region.height)
    const scale = shortest >= WARDROBE_MIN_OUTPUT_EDGE ? 1 : WARDROBE_MIN_OUTPUT_EDGE / shortest
    outputWidth = evenCeil(region.width * scale)
    outputHeight = evenCeil(region.height * scale)
  }
  const rendered = await encodeImageCrop({ bytes, region, outputWidth, outputHeight })
  return {
    bytes: rendered,
    sha256: sha256HexOf(rendered),
    kind: 'image' as const,
    contentType: 'image/png',
    fileName: input.fileName,
    width: outputWidth,
    height: outputHeight,
    audio: null,
    version: role === 'wardrobe' ? WARDROBE_IMAGE_VERSION : PRODUCT_IMAGE_VERSION,
    crop: region,
    trim: null,
  }
}

export async function processReferenceMedia(input: {
  autoPortrait?: boolean
  role: JmReferenceRole
  contentType: string
  fileName: string
  bytes: Buffer
  crop: CropRegion | null
  trim: TrimRange | null
}): Promise<ProcessedReferenceMedia> {
  const { role, contentType, bytes } = input
  if (role === 'scene_image') {
    const image = parseImageInfo(bytes)
    if (!image.ok || image.info.format !== parseImageContentType(contentType)) {
      invalid('场景选款图无法解析或与声明格式不符，请选择 PNG、JPEG 或 WebP 图片')
    }
  }
  if (contentType === 'video/mp4') {
    if (role === 'person') return processPersonVideo(input)
    return processSupplementalVideo(input)
  }
  return processImage({ role, bytes, fileName: input.fileName, crop: input.crop })
}
