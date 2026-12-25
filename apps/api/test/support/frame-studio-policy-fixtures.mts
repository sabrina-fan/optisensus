import type { SourceReadinessInput } from '../../src/frame-readiness.ts'
import type { ProbeResultV3 } from '../../src/mp-003-contract.ts'

export function pngBytes(width: number, height: number): Buffer {
  const parts: Buffer[] = [Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a])]
  const chunk = (type: string, data: Buffer): Buffer => {
    const head = Buffer.alloc(8)
    head.writeUInt32BE(data.length, 0)
    head.write(type, 4, 4, 'ascii')
    const tail = Buffer.alloc(4)
    return Buffer.concat([head, data, tail])
  }
  const ihdr = Buffer.alloc(13)
  ihdr.writeUInt32BE(width, 0)
  ihdr.writeUInt32BE(height, 4)
  ihdr[8] = 8
  ihdr[9] = 2
  parts.push(chunk('IHDR', ihdr))
  parts.push(chunk('IDAT', Buffer.from([0x78, 0x9c, 0x03, 0x00, 0x00, 0x00, 0x00, 0x01])))
  parts.push(chunk('IEND', Buffer.alloc(0)))
  return Buffer.concat(parts)
}

export function jpegBytes(width: number, height: number): Buffer {
  const sof = Buffer.alloc(13)
  sof[0] = 0xff
  sof[1] = 0xc0
  sof.writeUInt16BE(11, 2)
  sof[4] = 8
  sof.writeUInt16BE(height, 5)
  sof.writeUInt16BE(width, 7)
  sof[9] = 1
  sof[10] = 1
  sof[11] = 0x11
  sof[12] = 0
  const sos = Buffer.from([0xff, 0xda, 0x00, 0x08, 0x01, 0x01, 0x00, 0x00, 0x3f, 0x00])
  return Buffer.concat([Buffer.from([0xff, 0xd8]), sof, sos, Buffer.from([0xff, 0xd9])])
}

export function webpBytes(width: number, height: number): Buffer {
  const bytes = Buffer.alloc(30)
  bytes.write('RIFF', 0, 4, 'ascii')
  bytes.writeUInt32LE(22, 4)
  bytes.write('WEBP', 8, 4, 'ascii')
  bytes.write('VP8 ', 12, 4, 'ascii')
  bytes.writeUInt32LE(10, 16)
  bytes[23] = 0x9d
  bytes[24] = 0x01
  bytes[25] = 0x2a
  bytes.writeUInt16LE(width & 0x3fff, 26)
  bytes.writeUInt16LE(height & 0x3fff, 28)
  return bytes
}

export const probeBase: ProbeResultV3 = {
  assetVersionId: 'av_1',
  sourceObjectVersion: 'av_1',
  width: 1920,
  height: 1080,
  codedWidth: 1920,
  codedHeight: 1088,
  rotation: 0,
  firstPts: 0,
  durationPts: 150000,
  timeBaseNumerator: 1,
  timeBaseDenominator: 300000,
  frameRateNumerator: 24,
  frameRateDenominator: 1,
  endConfirmed: true,
  hasAudio: false,
  videoCodec: 'h264',
  formatName: 'mp4',
}

export type ReadinessOverrides = {
  readonly [K in keyof SourceReadinessInput]?: SourceReadinessInput[K] | undefined
}

export function readinessInput(overrides: ReadinessOverrides = {}): SourceReadinessInput {
  const input: Record<string, unknown> = {
    link: {
      platformVersionId: 'av_1',
      sha256: 'a'.repeat(64),
      byteSize: 75_507,
      contentType: 'video/mp4',
      fileName: 'clip.mp4',
    },
    reference: { state: 'active' },
    holds: { library: true, reference: true },
    platformVersion: {
      versionId: 'av_1',
      status: 'ready',
      sha256: 'a'.repeat(64),
      byteSize: 75_507,
      contentType: 'video/mp4',
    },
    probe: probeBase,
    mapping: {
      version: 'm1',
      timeBaseNumerator: 1,
      timeBaseDenominator: 300000,
      frameIndex: 0,
      frameStartPts: 0,
      frameEndPts: 12500,
    },
    requestPoint: { pts: 12498, timeBaseNumerator: 1, timeBaseDenominator: 300000 },
    ...overrides,
  }
  for (const key of ['probe', 'link', 'mapping']) {
    if (input[key] === undefined) delete input[key]
  }
  return input as SourceReadinessInput
}
