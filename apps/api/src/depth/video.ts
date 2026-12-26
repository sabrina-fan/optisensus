import { createHash } from 'node:crypto'
import { createCanvas } from '@napi-rs/canvas'
import { DepthDomainError, depthFail } from './errors.ts'
import { DEPTH_LIMITS, type DepthDimensions, type DepthFrame, type DepthVideoArtifact } from './types.ts'

type MuxInput = {
  readonly jpegFrames: readonly Buffer[]
  readonly width: number
  readonly height: number
  readonly frameIntervalMs: number
}

function gcd(left: number, right: number): number {
  let a = left
  let b = right
  while (b !== 0) {
    const next = a % b
    a = b
    b = next
  }
  return Math.max(1, a)
}

function u16(value: number): Buffer {
  const bytes = Buffer.alloc(2)
  bytes.writeUInt16LE(value & 0xffff, 0)
  return bytes
}

function i16(value: number): Buffer {
  const bytes = Buffer.alloc(2)
  bytes.writeInt16LE(value, 0)
  return bytes
}

function u32(value: number): Buffer {
  const bytes = Buffer.alloc(4)
  bytes.writeUInt32LE(value >>> 0, 0)
  return bytes
}

function fourcc(text: string): Buffer {
  return Buffer.from(text, 'ascii')
}

function chunk(id: string, payload: Buffer): Buffer {
  const pad = payload.length % 2 === 1 ? Buffer.alloc(1) : Buffer.alloc(0)
  return Buffer.concat([fourcc(id), u32(payload.length), payload, pad])
}

function listChunk(type: string, payload: Buffer): Buffer {
  return chunk('LIST', Buffer.concat([fourcc(type), payload]))
}

function mainHeader(width: number, height: number, input: MuxInput): Buffer {
  return Buffer.concat([
    u32(input.frameIntervalMs * 1000),
    u32(0),
    u32(0),
    u32(0x10),
    u32(input.jpegFrames.length),
    u32(0),
    u32(1),
    u32(Math.max(0, ...input.jpegFrames.map((frame) => frame.length))),
    u32(width),
    u32(height),
    Buffer.alloc(16),
  ])
}

export function timeBaseOf(frameIntervalMs: number): { scale: number; rate: number } {
  const divisor = gcd(1000, frameIntervalMs)
  return { rate: 1000 / divisor, scale: frameIntervalMs / divisor }
}

function streamHeader(width: number, height: number, input: MuxInput): Buffer {
  const { rate, scale } = timeBaseOf(input.frameIntervalMs)
  return Buffer.concat([
    fourcc('vids'),
    fourcc('MJPG'),
    u32(0),
    u16(0),
    u16(0),
    u32(0),
    u32(scale),
    u32(rate),
    u32(0),
    u32(input.jpegFrames.length),
    u32(Math.max(0, ...input.jpegFrames.map((frame) => frame.length))),
    u32(0xffffffff),
    u32(0),
    i16(0),
    i16(0),
    i16(width),
    i16(height),
  ])
}

function streamFormat(width: number, height: number): Buffer {
  return Buffer.concat([
    u32(40),
    u32(width),
    u32(height),
    u16(1),
    u16(24),
    fourcc('MJPG'),
    u32(width * height * 3),
    u32(0),
    u32(0),
    u32(0),
    u32(0),
  ])
}

function movieBody(input: MuxInput): { payload: Buffer; index: Buffer } {
  const parts: Buffer[] = []
  const indexEntries: Buffer[] = []
  let offset = 4
  for (const frame of input.jpegFrames) {
    const pad = frame.length % 2 === 1 ? 1 : 0
    parts.push(chunk('00dc', frame))
    indexEntries.push(Buffer.concat([fourcc('00dc'), u32(0x10), u32(offset), u32(frame.length)]))
    offset += 8 + frame.length + pad
  }
  return { payload: Buffer.concat(parts), index: Buffer.concat(indexEntries) }
}

function muxAvi(input: MuxInput): Buffer {
  const avih = chunk('avih', mainHeader(input.width, input.height, input))
  const strh = chunk('strh', streamHeader(input.width, input.height, input))
  const strf = chunk('strf', streamFormat(input.width, input.height))
  const hdrl = listChunk('hdrl', Buffer.concat([avih, listChunk('strl', Buffer.concat([strh, strf]))]))
  const movie = movieBody(input)
  const movi = listChunk('movi', movie.payload)
  const idx1 = chunk('idx1', movie.index)
  const body = Buffer.concat([fourcc('AVI '), hdrl, movi, idx1])
  return Buffer.concat([fourcc('RIFF'), u32(body.length), body])
}

function targetDimensions(dimensions: DepthDimensions): DepthDimensions {
  const edge = DEPTH_LIMITS.previewEdge
  const width =
    dimensions.width >= dimensions.height
      ? edge
      : Math.max(2, Math.round((edge * dimensions.width) / dimensions.height / 2) * 2)
  const height =
    dimensions.height >= dimensions.width
      ? edge
      : Math.max(2, Math.round((edge * dimensions.height) / dimensions.width / 2) * 2)
  return { width: width - (width % 2), height: height - (height % 2) }
}

function toneGray(depth: number): number {
  const clamped = Math.max(0, Math.min(1, depth))
  const tone = clamped / (0.12 + 0.88 * clamped)
  return Math.max(0, Math.min(255, Math.round(tone * 255)))
}

function encodeFrame(frame: DepthFrame, target: DepthDimensions): Buffer {
  const canvas = createCanvas(target.width, target.height)
  const context = canvas.getContext('2d')
  const image = context.createImageData(target.width, target.height)
  for (let y = 0; y < target.height; y += 1) {
    const sourceY = Math.min(frame.height - 1, Math.floor((y * frame.height) / target.height))
    for (let x = 0; x < target.width; x += 1) {
      const sourceX = Math.min(frame.width - 1, Math.floor((x * frame.width) / target.width))
      const gray = toneGray(frame.depth[sourceY * frame.width + sourceX] ?? 0)
      const offset = (y * target.width + x) * 4
      image.data[offset] = gray
      image.data[offset + 1] = gray
      image.data[offset + 2] = gray
      image.data[offset + 3] = 255
    }
  }
  context.putImageData(image, 0, 0)
  return canvas.toBuffer('image/jpeg', 75)
}

function checkFrames(frames: readonly DepthFrame[]): DepthDimensions {
  const first = frames[0]
  if (first === undefined) return depthFail('DEPTH_ARTIFACT_RENDER_FAILED', '深度帧为空，无法生成视频')
  for (const frame of frames) {
    if (frame.width !== first.width || frame.height !== first.height) {
      return depthFail('DEPTH_ARTIFACT_RENDER_FAILED', '深度帧尺寸不一致，无法生成视频')
    }
  }
  return { width: first.width, height: first.height }
}

export function renderDepthVideo(frames: readonly DepthFrame[], frameIntervalMs: number): DepthVideoArtifact {
  const source = checkFrames(frames)
  const target = targetDimensions(source)
  try {
    const jpegFrames = frames.map((frame) => encodeFrame(frame, target))
    const data = muxAvi({
      jpegFrames,
      width: target.width,
      height: target.height,
      frameIntervalMs,
    })
    const { scale, rate } = timeBaseOf(frameIntervalMs)
    if (data.length === 0 || data.length > DEPTH_LIMITS.maxArtifactBytes) {
      return depthFail('DEPTH_ARTIFACT_RENDER_FAILED', '深度视频大小超出限制')
    }
    return {
      contentType: 'video/x-msvideo',
      data,
      bytes: data.length,
      sha256: createHash('sha256').update(data).digest('hex'),
      width: target.width,
      height: target.height,
      frameCount: frames.length,
      frameIntervalMs,
      durationMs: frames.length * frameIntervalMs,
      timeBaseNumerator: scale,
      timeBaseDenominator: rate,
    }
  } catch (error) {
    if (error instanceof DepthDomainError) throw error
    return depthFail('DEPTH_ARTIFACT_RENDER_FAILED', '深度视频编码失败')
  }
}
