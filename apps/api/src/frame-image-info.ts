export type ImageFormat = 'png' | 'jpeg' | 'webp'

export type ImageInfoFailure = 'EMPTY' | 'UNSUPPORTED_TYPE' | 'UNDECODABLE' | 'TOO_MANY_PIXELS'

export type ImageInfo = {
  readonly format: ImageFormat
  readonly width: number
  readonly height: number
  readonly pixels: number
}

export type ImageInfoResult =
  | { readonly ok: true; readonly info: ImageInfo }
  | { readonly ok: false; readonly code: ImageInfoFailure }

type Dimensions = { readonly width: number; readonly height: number }

export const MAX_ATTACHMENT_PIXELS = 24_000_000

const PNG_SIGNATURE = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a])
const JPEG_SOF = new Set([0xc0, 0xc1, 0xc2, 0xc3, 0xc5, 0xc6, 0xc7, 0xc9, 0xca, 0xcb, 0xcd, 0xce, 0xcf])

function failure(code: ImageInfoFailure): ImageInfoResult {
  return { ok: false, code }
}

function validDims(dims: Dimensions | undefined): dims is Dimensions {
  return dims !== undefined && dims.width >= 1 && dims.height >= 1
}

function infoOf(format: ImageFormat, dims: Dimensions): ImageInfo {
  return { format, width: dims.width, height: dims.height, pixels: dims.width * dims.height }
}

function readU16(bytes: Buffer, offset: number): number | undefined {
  if (offset < 0 || offset + 2 > bytes.length) return undefined
  return bytes.readUInt16BE(offset)
}

function readU32(bytes: Buffer, offset: number): number | undefined {
  if (offset < 0 || offset + 4 > bytes.length) return undefined
  return bytes.readUInt32BE(offset)
}

function readU24(bytes: Buffer, offset: number): number | undefined {
  if (offset < 0 || offset + 3 > bytes.length) return undefined
  return bytes[offset]! | (bytes[offset + 1]! << 8) | (bytes[offset + 2]! << 16)
}

function pngDimensions(bytes: Buffer): Dimensions | undefined {
  if (bytes.length < 33) return undefined
  if (!bytes.subarray(0, 8).equals(PNG_SIGNATURE)) return undefined
  if (bytes.toString('ascii', 12, 16) !== 'IHDR') return undefined
  const width = readU32(bytes, 16)
  const height = readU32(bytes, 20)
  if (width === undefined || height === undefined) return undefined
  const dims = { width, height }
  return validDims(dims) ? dims : undefined
}

function pngHasImageData(bytes: Buffer): boolean {
  let offset = 8
  let sawData = false
  while (offset + 12 <= bytes.length) {
    const length = readU32(bytes, offset)
    if (length === undefined) return false
    const type = bytes.toString('ascii', offset + 4, offset + 8)
    const end = offset + 12 + length
    if (end > bytes.length) return false
    if (type === 'IDAT') sawData = true
    if (type === 'IEND') return sawData
    offset = end
  }
  return false
}

function pngInfo(bytes: Buffer): ImageInfo | undefined {
  const dims = pngDimensions(bytes)
  return dims !== undefined && pngHasImageData(bytes) ? infoOf('png', dims) : undefined
}

function skipJpegEntropy(bytes: Buffer, start: number): number | undefined {
  let index = start
  while (index < bytes.length) {
    if (bytes[index] !== 0xff) {
      index += 1
      continue
    }
    let next = index + 1
    while (next < bytes.length && bytes[next] === 0xff) next += 1
    if (next >= bytes.length) return undefined
    const marker = bytes[next]!
    if (marker === 0x00 || (marker >= 0xd0 && marker <= 0xd7)) {
      index = next + 1
      continue
    }
    return index
  }
  return undefined
}

type JpegState = { width: number; height: number; sawScan: boolean }

function markerAt(bytes: Buffer, offset: number): { marker: number; next: number } | undefined {
  if (bytes[offset] !== 0xff) return undefined
  let next = offset
  while (bytes[next] === 0xff) next += 1
  const marker = bytes[next]
  return marker === undefined ? undefined : { marker, next: next + 1 }
}

function isStandaloneMarker(marker: number): boolean {
  return marker === 0x00 || marker === 0x01 || (marker >= 0xd0 && marker <= 0xd7)
}

function jpegSegmentEnd(bytes: Buffer, offset: number): number | undefined {
  const length = readU16(bytes, offset)
  if (length === undefined || length < 2) return undefined
  return offset + length <= bytes.length ? offset + length : undefined
}

function readJpegFrame(bytes: Buffer, offset: number, marker: number, state: JpegState): void {
  if (!JPEG_SOF.has(marker)) return
  state.height = readU16(bytes, offset + 3) ?? 0
  state.width = readU16(bytes, offset + 5) ?? 0
}

function nextJpegOffset(
  bytes: Buffer,
  marker: number,
  segmentEnd: number,
  state: JpegState,
): number | undefined {
  if (marker !== 0xda) return segmentEnd
  state.sawScan = true
  return skipJpegEntropy(bytes, segmentEnd)
}

function jpegDimsOf(state: JpegState): Dimensions | undefined {
  return state.width > 0 && state.sawScan ? { width: state.width, height: state.height } : undefined
}

function jpegDimensions(bytes: Buffer): Dimensions | undefined {
  const state: JpegState = { width: 0, height: 0, sawScan: false }
  let offset = 2
  while (offset < bytes.length) {
    const found = markerAt(bytes, offset)
    if (found === undefined) return undefined
    if (found.marker === 0xd9) return jpegDimsOf(state)
    if (isStandaloneMarker(found.marker)) {
      offset = found.next
      continue
    }
    const segmentEnd = jpegSegmentEnd(bytes, found.next)
    if (segmentEnd === undefined) return undefined
    readJpegFrame(bytes, found.next, found.marker, state)
    const next = nextJpegOffset(bytes, found.marker, segmentEnd, state)
    if (next === undefined) return undefined
    offset = next
  }
  return undefined
}

function jpegInfo(bytes: Buffer): ImageInfo | undefined {
  if (bytes.length < 4 || bytes[0] !== 0xff || bytes[1] !== 0xd8) return undefined
  const dims = jpegDimensions(bytes)
  return validDims(dims) ? infoOf('jpeg', dims) : undefined
}

function webpLossy(bytes: Buffer): Dimensions | undefined {
  if (bytes.length < 30 || bytes.toString('ascii', 12, 16) !== 'VP8 ') return undefined
  if (bytes[23] !== 0x9d || bytes[24] !== 0x01 || bytes[25] !== 0x2a) return undefined
  const width = (bytes[26]! | (bytes[27]! << 8)) & 0x3fff
  const height = (bytes[28]! | (bytes[29]! << 8)) & 0x3fff
  return width > 0 && height > 0 ? { width, height } : undefined
}

function webpLossless(bytes: Buffer): Dimensions | undefined {
  if (bytes.length < 25 || bytes.toString('ascii', 12, 16) !== 'VP8L' || bytes[20] !== 0x2f) return undefined
  const bits = bytes.readUInt32LE(21)
  const width = (bits & 0x3fff) + 1
  const height = ((bits >> 14) & 0x3fff) + 1
  return { width, height }
}

function webpExtended(bytes: Buffer): Dimensions | undefined {
  if (bytes.length < 30 || bytes.toString('ascii', 12, 16) !== 'VP8X') return undefined
  return { width: readU24(bytes, 24)! + 1, height: readU24(bytes, 27)! + 1 }
}

const WEBP_READERS: Record<string, (bytes: Buffer) => Dimensions | undefined> = {
  'VP8 ': webpLossy,
  VP8L: webpLossless,
  VP8X: webpExtended,
}

function webpChunk(bytes: Buffer): string | undefined {
  if (bytes.length < 20) return undefined
  if (bytes.toString('ascii', 0, 4) !== 'RIFF' || bytes.toString('ascii', 8, 12) !== 'WEBP') return undefined
  const declared = bytes.readUInt32LE(4)
  if (declared + 8 > bytes.length) return undefined
  return bytes.toString('ascii', 12, 16)
}

function webpInfo(bytes: Buffer): ImageInfo | undefined {
  const chunk = webpChunk(bytes)
  if (chunk === undefined) return undefined
  const dims = WEBP_READERS[chunk]?.(bytes)
  return validDims(dims) ? infoOf('webp', dims) : undefined
}

function infoOfBytes(bytes: Buffer): ImageInfo | undefined {
  return pngInfo(bytes) ?? jpegInfo(bytes) ?? webpInfo(bytes)
}

export function parseImageInfo(bytes: Buffer): ImageInfoResult {
  if (bytes.length === 0) return failure('EMPTY')
  const info = infoOfBytes(bytes)
  if (info === undefined) return failure('UNDECODABLE')
  if (info.pixels > MAX_ATTACHMENT_PIXELS) return failure('TOO_MANY_PIXELS')
  return { ok: true, info }
}

export function contentTypeOf(format: ImageFormat): string {
  return format === 'jpeg' ? 'image/jpeg' : `image/${format}`
}

export function parseImageContentType(value: string): ImageFormat | undefined {
  const normalized = value.split(';', 1)[0]!.trim().toLowerCase()
  if (normalized === 'image/jpeg' || normalized === 'image/jpg') return 'jpeg'
  if (normalized === 'image/png') return 'png'
  if (normalized === 'image/webp') return 'webp'
  return undefined
}

export function unsupportedImageType(): ImageInfoResult {
  return failure('UNSUPPORTED_TYPE')
}
