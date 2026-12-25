import {
  PERSON_MAX_SECONDS,
  PERSON_MIN_CROP_EDGE,
  PERSON_MIN_SECONDS,
  WARDROBE_LOW_QUALITY_MESSAGE,
  WARDROBE_MIN_CROP_EDGE,
  WARDROBE_MIN_OUTPUT_EDGE,
  type CropRegion,
  type JmReferenceRole,
  type PolicyResult,
} from './reference-policy-base.ts'

const PERSON_CROP_TOO_LARGE_MESSAGE =
  '人物参考裁切范围过大：宽不得超过画面宽度的 78%，高不得超过画面高度的 65%。' +
  '人物参考头部移动范围过大，无法在保留面貌的同时分离原服装；未上传或提交生成'

function evenCeil(value: number): number {
  return Math.ceil((value - 1e-6) / 2) * 2
}

function sourceSizeValid(sourceWidth: number, sourceHeight: number): boolean {
  return (
    Number.isInteger(sourceWidth) && sourceWidth > 0 && Number.isInteger(sourceHeight) && sourceHeight > 0
  )
}

function regionShapeError(region: CropRegion): string | null {
  if (
    !Number.isInteger(region.x) ||
    !Number.isInteger(region.y) ||
    !Number.isInteger(region.width) ||
    !Number.isInteger(region.height)
  ) {
    return '裁切区域必须为整数坐标'
  }
  if (region.x < 0 || region.y < 0) return '裁切区域起点不能为负数'
  return null
}

function cropEdgeError(role: JmReferenceRole, region: CropRegion): string | null {
  const minEdge = role === 'wardrobe' ? WARDROBE_MIN_CROP_EDGE : 64
  if (region.width >= minEdge && region.height >= minEdge) return null
  return role === 'wardrobe'
    ? `服装参考裁切区域至少 ${WARDROBE_MIN_CROP_EDGE}×${WARDROBE_MIN_CROP_EDGE} 像素`
    : `参考裁切区域至少 ${minEdge}×${minEdge} 像素`
}

function regionOutOfBounds(region: CropRegion, sourceWidth: number, sourceHeight: number): boolean {
  return region.x + region.width > sourceWidth || region.y + region.height > sourceHeight
}

function personCropExceedsLimit(region: CropRegion, sourceWidth: number, sourceHeight: number): boolean {
  const maxWidth = Math.floor(sourceWidth * 0.78)
  const maxHeight = Math.floor(sourceHeight * 0.65)
  return region.width > maxWidth || region.height > maxHeight
}

export function defaultCropRegion(
  role: JmReferenceRole,
  sourceWidth: number,
  sourceHeight: number,
): CropRegion {
  if (role !== 'person') return { x: 0, y: 0, width: sourceWidth, height: sourceHeight }
  const width = Math.max(PERSON_MIN_CROP_EDGE, Math.floor(sourceWidth * 0.78))
  const height = Math.max(PERSON_MIN_CROP_EDGE, Math.floor(sourceHeight * 0.65))
  return {
    x: Math.max(0, Math.floor((sourceWidth - width) / 2)),
    y: Math.max(0, Math.floor((sourceHeight - height) / 2)),
    width: Math.min(width, sourceWidth),
    height: Math.min(height, sourceHeight),
  }
}

export function checkReferenceCrop(input: {
  role: JmReferenceRole
  region: CropRegion | null | undefined
  sourceWidth: number
  sourceHeight: number
}): PolicyResult<CropRegion> {
  const { role, region, sourceWidth, sourceHeight } = input
  if (!sourceSizeValid(sourceWidth, sourceHeight)) {
    return { ok: false, message: '无法读取参考媒体画面尺寸' }
  }
  if (!region) {
    return { ok: true, value: defaultCropRegion(role, sourceWidth, sourceHeight) }
  }
  const shape = regionShapeError(region)
  if (shape) return { ok: false, message: shape }
  const edgeError = cropEdgeError(role, region)
  if (edgeError) return { ok: false, message: edgeError }
  if (regionOutOfBounds(region, sourceWidth, sourceHeight)) {
    return { ok: false, message: '裁切区域超出参考媒体画面范围' }
  }
  if (role === 'person' && personCropExceedsLimit(region, sourceWidth, sourceHeight)) {
    return { ok: false, message: PERSON_CROP_TOO_LARGE_MESSAGE }
  }
  return { ok: true, value: { x: region.x, y: region.y, width: region.width, height: region.height } }
}

export function personOutputSize(width: number, height: number): { width: number; height: number } {
  const scale = Math.max(720 / width, 640 / height)
  return {
    width: evenCeil(Math.max(1, width * scale)),
    height: evenCeil(Math.max(1, height * scale)),
  }
}

export type TrimResult = { ok: true; start: number; duration: number } | { ok: false; message: string }

function sourceSecondsValid(sourceSeconds: number): boolean {
  return Number.isFinite(sourceSeconds) && sourceSeconds > 0
}

function trimStartValid(start: number, sourceSeconds: number): boolean {
  return Number.isFinite(start) && start >= 0 && start < sourceSeconds
}

function trimDurationPositive(duration: number): boolean {
  return Number.isFinite(duration) && duration > 0
}

export function checkPersonTrim(input: {
  sourceSeconds: number
  start?: number | null
  duration?: number | null
}): TrimResult {
  const sourceSeconds = input.sourceSeconds
  if (!sourceSecondsValid(sourceSeconds)) {
    return { ok: false, message: '无法读取人物参考视频时长' }
  }
  const start = input.start ?? 0
  if (!trimStartValid(start, sourceSeconds)) {
    return { ok: false, message: '裁短起点必须在视频时长范围内' }
  }
  const available = sourceSeconds - start
  const requested = input.duration ?? Math.min(PERSON_MAX_SECONDS, available)
  if (!trimDurationPositive(requested)) {
    return { ok: false, message: '裁短时长必须大于 0 秒' }
  }
  if (requested > available + 0.05) {
    return { ok: false, message: `裁短时长不能超过源视频剩余时长 ${available.toFixed(2)} 秒` }
  }
  const duration = Math.min(requested, available, PERSON_MAX_SECONDS)
  if (duration < PERSON_MIN_SECONDS) {
    return {
      ok: false,
      message: `人物参考视频至少保留 ${PERSON_MIN_SECONDS} 秒，当前仅 ${duration.toFixed(2)} 秒`,
    }
  }
  return { ok: true, start: Number(start.toFixed(3)), duration: Number(duration.toFixed(3)) }
}

export type WardrobeRegionResult =
  | { ok: true; region: CropRegion; outputWidth: number; outputHeight: number; scale: number }
  | { ok: false; message: string }

function frameSizeValid(frameWidth: number, frameHeight: number): boolean {
  return Number.isInteger(frameWidth) && Number.isInteger(frameHeight) && frameWidth > 0 && frameHeight > 0
}

function wardrobeRegionBoundaryValid(region: CropRegion, frameWidth: number, frameHeight: number): boolean {
  return (
    region.width >= WARDROBE_MIN_CROP_EDGE &&
    region.height >= WARDROBE_MIN_CROP_EDGE &&
    region.x + region.width <= frameWidth &&
    region.y + region.height <= frameHeight
  )
}

function wardrobeRegionOutput(region: CropRegion): WardrobeRegionResult {
  const shortest = Math.min(region.width, region.height)
  const scale = shortest >= WARDROBE_MIN_OUTPUT_EDGE ? 1 : WARDROBE_MIN_OUTPUT_EDGE / shortest
  return {
    ok: true,
    region: { ...region },
    scale,
    outputWidth: evenCeil(region.width * scale),
    outputHeight: evenCeil(region.height * scale),
  }
}

export function validateWardrobeRegion(input: {
  region: CropRegion | null | undefined
  frameWidth: number
  frameHeight: number
}): WardrobeRegionResult {
  const { frameWidth, frameHeight } = input
  if (!frameSizeValid(frameWidth, frameHeight)) {
    return { ok: false, message: '无法读取首段视频画面尺寸，请重新选取首段视频' }
  }
  if (Math.min(frameWidth, frameHeight) < WARDROBE_MIN_OUTPUT_EDGE) {
    return {
      ok: false,
      message: `首段画面清晰度不足（${frameWidth}×${frameHeight}），${WARDROBE_LOW_QUALITY_MESSAGE}`,
    }
  }
  const region = input.region ?? { x: 0, y: 0, width: frameWidth, height: frameHeight }
  const shape = regionShapeError(region)
  if (shape) return { ok: false, message: shape }
  if (!wardrobeRegionBoundaryValid(region, frameWidth, frameHeight)) {
    return {
      ok: false,
      message: `首段上衣裁切区域过小或超出画面（至少 ${WARDROBE_MIN_CROP_EDGE}×${WARDROBE_MIN_CROP_EDGE}），${WARDROBE_LOW_QUALITY_MESSAGE}`,
    }
  }
  return wardrobeRegionOutput(region)
}
