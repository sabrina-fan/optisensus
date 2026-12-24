import { createHash } from 'node:crypto'
import type { MediaProbe } from './types.ts'

type Range = { start: number; end: number; type: string }

const TAKE_KEY_BYTES = 65_536

function invalidProbe(): MediaProbe {
  return { corrupt: true, durationMs: null, width: null, height: null }
}

function boxes(bytes: Buffer, start: number, end: number): Range[] {
  const ranges: Range[] = []
  let offset = start
  while (offset + 8 <= end) {
    let size = bytes.readUInt32BE(offset)
    const type = bytes.toString('latin1', offset + 4, offset + 8)
    let header = 8
    if (size === 1) {
      if (offset + 16 > end) throw new Error('box header truncated')
      const large = bytes.readBigUInt64BE(offset + 8)
      if (large > BigInt(end - offset)) throw new Error('box size invalid')
      size = Number(large)
      header = 16
    } else if (size === 0) {
      size = end - offset
    }
    if (size < header || offset + size > end) throw new Error('box size invalid')
    ranges.push({ start: offset + header, end: offset + size, type })
    offset += size
  }
  if (offset !== end) throw new Error('box truncated')
  return ranges
}

function mvhdDuration(body: Buffer, start: number, end: number): number {
  if (start + 4 > end) throw new Error('mvhd truncated')
  const version = body.readUInt8(start)
  if (version === 1) {
    if (start + 32 > end) throw new Error('mvhd truncated')
    const timescale = body.readUInt32BE(start + 20)
    const duration = Number(body.readBigUInt64BE(start + 24))
    if (timescale === 0 || duration < 0) throw new Error('mvhd invalid')
    return Math.round((duration / timescale) * 1000)
  }
  if (start + 20 > end) throw new Error('mvhd truncated')
  const timescale = body.readUInt32BE(start + 12)
  const duration = body.readUInt32BE(start + 16)
  if (timescale === 0) throw new Error('mvhd invalid')
  return Math.round((duration / timescale) * 1000)
}

function tkhdSize(body: Buffer, start: number, end: number): { width: number; height: number } {
  if (start + 4 > end) throw new Error('tkhd truncated')
  const version = body.readUInt8(start)
  const sizeOffset = start + (version === 1 ? 88 : 76)
  if (sizeOffset + 8 > end) throw new Error('tkhd truncated')
  return {
    width: Math.round(body.readUInt32BE(sizeOffset) / 65_536),
    height: Math.round(body.readUInt32BE(sizeOffset + 4) / 65_536),
  }
}

function trackSize(moov: Buffer, start: number, end: number): { width: number; height: number } | null {
  for (const trak of boxes(moov, start, end).filter((box) => box.type === 'trak')) {
    const children = boxes(moov, trak.start, trak.end)
    const tkhd = children.find((box) => box.type === 'tkhd')
    if (!tkhd) continue
    const size = tkhdSize(moov, tkhd.start, tkhd.end)
    if (size.width > 0 && size.height > 0) return size
  }
  return null
}

function probeMp4(bytes: Buffer): MediaProbe {
  try {
    const top = boxes(bytes, 0, bytes.length)
    if (!top.some((box) => box.type === 'ftyp')) return invalidProbe()
    const moov = top.find((box) => box.type === 'moov')
    if (!moov) return invalidProbe()
    const children = boxes(bytes, moov.start, moov.end)
    const mvhd = children.find((box) => box.type === 'mvhd')
    if (!mvhd) return invalidProbe()
    const durationMs = mvhdDuration(bytes, mvhd.start, mvhd.end)
    const size = trackSize(bytes, moov.start, moov.end)
    if (!size) return invalidProbe()
    return { corrupt: false, durationMs, width: size.width, height: size.height }
  } catch {
    return invalidProbe()
  }
}

function probePng(bytes: Buffer): MediaProbe {
  const signature = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a])
  if (bytes.length < 33 || !bytes.subarray(0, 8).equals(signature)) return invalidProbe()
  if (bytes.toString('latin1', 12, 16) !== 'IHDR') return invalidProbe()
  return { corrupt: false, durationMs: null, width: bytes.readUInt32BE(16), height: bytes.readUInt32BE(20) }
}

function isSofMarker(marker: number): boolean {
  return marker >= 0xc0 && marker <= 0xcf && ![0xc4, 0xc8, 0xcc].includes(marker)
}

function jpegSofProbe(bytes: Buffer, offset: number, length: number): MediaProbe {
  if (length < 7) return invalidProbe()
  const height = bytes.readUInt16BE(offset + 5)
  const width = bytes.readUInt16BE(offset + 7)
  return { corrupt: false, durationMs: null, width, height }
}

function jpegSegmentLength(bytes: Buffer, offset: number): number | undefined {
  if (bytes.readUInt8(offset) !== 0xff) return undefined
  const length = bytes.readUInt16BE(offset + 2)
  if (length < 2 || offset + 2 + length > bytes.length) return undefined
  return length
}

function probeJpeg(bytes: Buffer): MediaProbe {
  if (bytes.length < 4 || bytes.readUInt16BE(0) !== 0xffd8) return invalidProbe()
  let offset = 2
  while (offset + 4 <= bytes.length) {
    const marker = bytes.readUInt8(offset + 1)
    if ([0xd9, 0xda].includes(marker)) break
    const length = jpegSegmentLength(bytes, offset)
    if (length === undefined) return invalidProbe()
    if (isSofMarker(marker)) return jpegSofProbe(bytes, offset, length)
    offset += 2 + length
  }
  return invalidProbe()
}

function probeWebp(bytes: Buffer): MediaProbe {
  if (
    bytes.length < 30 ||
    bytes.toString('latin1', 0, 4) !== 'RIFF' ||
    bytes.toString('latin1', 8, 12) !== 'WEBP'
  ) {
    return invalidProbe()
  }
  const chunk = bytes.toString('latin1', 12, 16)
  if (chunk === 'VP8X') {
    return {
      corrupt: false,
      durationMs: null,
      width: 1 + bytes.readUIntLE(24, 3),
      height: 1 + bytes.readUIntLE(27, 3),
    }
  }
  if (chunk === 'VP8 ') {
    return {
      corrupt: false,
      durationMs: null,
      width: bytes.readUInt16LE(26) & 0x3fff,
      height: bytes.readUInt16LE(28) & 0x3fff,
    }
  }
  if (chunk === 'VP8L') {
    const bits = bytes.readUInt32LE(21)
    return {
      corrupt: false,
      durationMs: null,
      width: (bits & 0x3fff) + 1,
      height: ((bits >> 14) & 0x3fff) + 1,
    }
  }
  return invalidProbe()
}

function probeImage(contentType: string, bytes: Buffer): MediaProbe {
  if (contentType === 'image/png') return probePng(bytes)
  if (contentType === 'image/jpeg') return probeJpeg(bytes)
  if (contentType === 'image/webp') return probeWebp(bytes)
  return invalidProbe()
}

export function probeMedia(contentType: string, bytes: Buffer): MediaProbe {
  if (contentType === 'image/png' || contentType === 'image/jpeg' || contentType === 'image/webp') {
    return probeImage(contentType, bytes)
  }
  if (contentType === 'video/mp4' || contentType === 'video/quicktime') return probeMp4(bytes)
  if (contentType === 'video/webm') {
    return { corrupt: false, durationMs: null, width: null, height: null }
  }
  return invalidProbe()
}

export function takeKeyOf(bytes: Buffer): string {
  const size = Buffer.alloc(8)
  size.writeBigUInt64LE(BigInt(bytes.length))
  const head = bytes.subarray(0, TAKE_KEY_BYTES)
  const tail = bytes.length > TAKE_KEY_BYTES ? bytes.subarray(bytes.length - TAKE_KEY_BYTES) : Buffer.alloc(0)
  return createHash('sha256').update(size).update(head).update(tail).digest('hex').slice(0, 24)
}
