import assert from 'node:assert/strict'
import type { ProbeResultV3 } from '../../src/mp-003-contract.ts'
import { mapRemakeTime } from '../../src/remake-domain.ts'

export const SHA = 'a'.repeat(64)

export const shiftedProbe: ProbeResultV3 = {
  assetVersionId: 'av-shifted',
  sourceObjectVersion: 'av-shifted',
  width: 1920,
  height: 1080,
  codedWidth: 1920,
  codedHeight: 1080,
  rotation: 0,
  firstPts: 3_000,
  durationPts: 180_000,
  timeBaseNumerator: 1,
  timeBaseDenominator: 90_000,
  frameRateNumerator: 30,
  frameRateDenominator: 1,
  endConfirmed: true,
  hasAudio: false,
  videoCodec: 'h264',
  formatName: 'mp4',
}

export function mediaTime(pts: number) {
  return { pts, timeBaseNumerator: 1, timeBaseDenominator: 90_000 }
}

export function remakeSource(probe: ProbeResultV3) {
  return {
    sourceVersionId: probe.assetVersionId,
    sourceObjectVersion: probe.sourceObjectVersion,
    sourceSha256: SHA,
    sourceByteSize: 64,
    probe,
  }
}

export function remakeOutput(overrides: Record<string, unknown> = {}) {
  return {
    byteSize: 128,
    sha256: SHA,
    contentType: 'image/png',
    actual: mediaTime(93_000),
    sourceObjectVersion: 'av-shifted',
    objectVersion: 'out-1',
    width: 1920,
    height: 1080,
    ...overrides,
  }
}

export function mappedRemake(probe: ProbeResultV3, seconds: string) {
  const mapped = mapRemakeTime(probe, seconds)
  assert.equal(mapped.ok, true)
  if (!mapped.ok) throw new Error('mapping failed')
  return mapped.mapping
}
