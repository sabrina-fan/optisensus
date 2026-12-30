import { crc32, createInflate } from 'node:zlib'
import { parseImageInfo } from './frame-image-info.ts'
import { assertKeys, failInput, identifierValue, plainRecord, sha256Value } from './canvas/validate.ts'
import { sha256Hex } from './imports/index.ts'
import { MAX_CANVAS_ARCHIVE_BYTES } from './canvas-archive-zip.ts'
import { pngMembers } from './canvas-png-zip.ts'
import { accessFail } from './access-policy.ts'

const maxPixels = 4096 * 4096
const imageKeys = ['nodeId', 'sha256', 'x', 'y']
function invalid(): never {
  return failInput('画布 PNG 格式或像素无效')
}

// 只接收浏览器生成的非交错 8 位灰度、RGB、灰度透明和 RGBA。
function raster(bytes: Buffer) {
  const result = parseImageInfo(bytes)
  if (!result.ok || result.info.format !== 'png' || bytes.readUInt32BE(8) !== 13) return invalid()
  const { width, height, pixels } = result.info
  const channels = new Map([
    [0, 1],
    [2, 3],
    [4, 2],
    [6, 4],
  ]).get(bytes[25]!)
  if (!channels || bytes[24] !== 8 || bytes.readUIntBE(26, 3) !== 0 || Math.max(width, height) > 16384)
    return invalid()
  return { width, height, pixels, stride: width * channels + 1 }
}

const ancillary = new Map([
  ['sRGB', 1],
  ['gAMA', 4],
  ['pHYs', 9],
  ['cHRM', 32],
  ['cICP', 4],
])
function checkHeader(type: string, length: number, color: number) {
  if (type === 'tRNS' && ((color === 0 && length === 2) || (color === 2 && length === 6))) return
  if (ancillary.get(type) !== length) return invalid()
}
function finished(length: number, remaining: number, data: Buffer[]) {
  if (length || remaining || !data.length) return invalid()
  return data
}

function readChunk(bytes: Buffer, cursor: number) {
  const length = bytes.readUInt32BE(cursor)
  const end = cursor + 8 + length
  const type = bytes.toString('latin1', cursor + 4, cursor + 8)
  if (end + 4 > bytes.length || crc32(bytes.subarray(cursor + 4, end)) !== bytes.readUInt32BE(end))
    return invalid()
  if (cursor === 8 && type !== 'IHDR') return invalid()
  return { length, type, end }
}

function chunks(bytes: Buffer) {
  const data: Buffer[] = []
  const seen = new Set<string>()
  let cursor = 8
  while (cursor + 12 <= bytes.length && data.length <= 16384) {
    const { length, type, end } = readChunk(bytes, cursor)
    if (type === 'IEND') return finished(length, bytes.length - end - 4, data)

    if (type === 'IDAT') data.push(bytes.subarray(cursor + 8, end))
    else if (cursor !== 8) {
      if (data.length || seen.has(type)) return invalid()
      checkHeader(type, length, bytes[25]!)
      seen.add(type)
    }

    cursor = end + 4
  }
  return invalid()
}

// 流式检查实际解压行数与滤镜，不为压缩输入分配无上限像素缓冲区。
async function verifyRows(bytes: Buffer, stride: number, height: number) {
  const data = Buffer.concat(chunks(bytes))
  const stream = createInflate()
  let total = 0
  try {
    stream.end(data)
    for await (const chunk of stream as AsyncIterable<Buffer>) {
      if (total + chunk.length > stride * height) return invalid()
      for (let i = (stride - (total % stride)) % stride; i < chunk.length; i += stride)
        if (chunk[i]! > 4) return invalid()
      total += chunk.length
    }
    if (total !== stride * height || stream.bytesWritten !== data.length) return invalid()
  } catch {
    return invalid()
  } finally {
    stream.destroy()
  }
}

function coordinate(value: unknown, query: boolean) {
  if (query && (typeof value !== 'string' || !/^-?(?:\d+(?:\.\d+)?|\.\d+)$/u.test(value))) return invalid()
  const n = query ? Number(value) : value
  if (typeof n !== 'number' || !Number.isFinite(n)) return invalid()
  return n
}

function item(value: unknown, bytes: Buffer, query = false) {
  const row = plainRecord(value, 'PNG', failInput)
  assertKeys(row, imageKeys, [], 'PNG', failInput)
  const sha256 = sha256Value(row.sha256, 'sha256', failInput)
  if (sha256 !== sha256Hex(bytes)) return invalid()
  return {
    bytes,
    sha256,
    nodeId: identifierValue(row.nodeId, 'nodeId', failInput),
    x: coordinate(row.x, query),
    y: coordinate(row.y, query),
    ...raster(bytes),
  }
}
export type PngItem = ReturnType<typeof item>

function decode(query: Record<string, unknown>, mime: string | undefined, body: Buffer) {
  const { expectedVersion, sourceNodeId, ...rest } = query
  if (
    typeof expectedVersion !== 'string' ||
    !/^[1-9]\d*$/u.test(expectedVersion) ||
    !Number.isSafeInteger(Number(expectedVersion))
  )
    return invalid()
  const source =
    sourceNodeId === undefined ? undefined : identifierValue(sourceNodeId, 'sourceNodeId', failInput)
  let items: PngItem[]
  if (mime === 'image/png') items = [item(rest, body, true)]
  else if (mime === 'application/octet-stream' && source && !Object.keys(rest).length)
    items = pngMembers(body).map(({ entry, bytes }) => item(entry, bytes))
  else return invalid()
  return { expectedVersion: Number(expectedVersion), source, items }
}

export async function parseCanvasPng(
  query: Record<string, unknown>,
  mime: string | undefined,
  body: unknown,
) {
  if (!Buffer.isBuffer(body) || !body.length) return invalid()
  if (body.length > MAX_CANVAS_ARCHIVE_BYTES)
    accessFail('PAYLOAD_TOO_LARGE', '画布图片超过上限', 413, 'png_size')
  const parsed = decode(query, mime, body)
  const { items } = parsed
  if (
    new Set(items.map((i) => i.nodeId)).size !== items.length ||
    items.reduce((n, i) => n + i.pixels, 0) > maxPixels
  )
    return invalid()
  for (const i of items) await verifyRows(i.bytes, i.stride, i.height)
  return parsed
}
