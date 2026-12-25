import assert from 'node:assert/strict'
import { addStaticAttachment, EMPTY_ATTACHMENT_STATE } from '../../lib/frame-studio-attachments.ts'
import type { StudioProbeTiming } from '../../lib/frame-studio-rational.ts'

export const TB = { timeBaseNumerator: 1, timeBaseDenominator: 300_000 }
export const PROBE: StudioProbeTiming = {
  ...TB,
  firstPts: 0,
  durationPts: 150_000,
  frameRateNumerator: 24,
  frameRateDenominator: 1,
  endConfirmed: true,
}

export function pngBytes(size = 16): Uint8Array {
  const bytes = new Uint8Array(Math.max(16, size))
  bytes.set([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a])
  return bytes
}

export function jpegBytes(size = 16): Uint8Array {
  const bytes = new Uint8Array(Math.max(16, size))
  bytes.set([0xff, 0xd8, 0xff, 0xe0])
  return bytes
}

export function webpBytes(size = 32): Uint8Array {
  const bytes = new Uint8Array(Math.max(16, size))
  const text = 'RIFF\0\0\0\0WEBP'
  for (let index = 0; index < text.length; index += 1) bytes[index] = text.charCodeAt(index)
  return bytes
}

export function staticState() {
  const first = addStaticAttachment(EMPTY_ATTACHMENT_STATE, {
    id: 'static-1',
    fileName: 'guide.png',
    declaredType: 'image/png',
    bytes: pngBytes(),
    width: 1920,
    height: 1080,
    seconds: '0.000',
    versionId: 'astv_1',
    sourceFileName: 'clip.mp4',
  })
  assert.equal(first.ok, true)
  if (!first.ok) throw new Error('first add failed')
  return first.state
}
