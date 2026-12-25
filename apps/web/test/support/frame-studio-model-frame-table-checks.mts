import assert from 'node:assert/strict'
import { deriveFrameTable, resolveProbePoint } from '../../lib/frame-studio-frame-table.ts'
import { secondsToPoint, type StudioProbeTiming } from '../../lib/frame-studio-rational.ts'
import { PROBE, TB } from './frame-studio-model-fixtures.mts'

function pointsOrThrow() {
  const low = secondsToPoint('0.04166', TB)
  const high = secondsToPoint('0.04167', TB)
  if (!low.ok || !high.ok) throw new Error('seconds conversion failed')
  return { low: low.point, high: high.point }
}

function assertFrameBoundaries(): void {
  const table = deriveFrameTable(PROBE)
  assert.ok(table)
  assert.equal(table.version, 'probe-cfr-1_300000-24_1')
  assert.equal(table.frames.length, 12)
  assert.deepEqual(table.frames[0], { frameIndex: 0, startPts: 0, endPts: 12_500 })
  assert.deepEqual(table.frames[1], { frameIndex: 1, startPts: 12_500, endPts: 25_000 })
  const { low, high } = pointsOrThrow()
  const r0 = resolveProbePoint(PROBE, low)
  const r1 = resolveProbePoint(PROBE, high)
  assert.equal(r0.ok, true)
  assert.equal(r1.ok, true)
  if (!r0.ok || !r1.ok) return
  assert.equal(r0.mapping.frameIndex, 0)
  assert.equal(r0.mapping.frameStartPts, 0)
  assert.equal(r0.mapping.frameEndPts, 12_500)
  assert.equal(r1.mapping.frameIndex, 1)
  assert.equal(r1.mapping.frameStartPts, 12_500)
  assert.equal(r1.mapping.frameEndPts, 25_000)
}

function assertFrameTableRejects(): void {
  const { low } = pointsOrThrow()
  const tailGapProbe: StudioProbeTiming = { ...PROBE, durationPts: 145_000 }
  const gapPoint = secondsToPoint('0.46875', TB)
  assert.equal(gapPoint.ok, true)
  if (gapPoint.ok) {
    const gap = resolveProbePoint(tailGapProbe, gapPoint.point)
    assert.equal(gap.ok, false)
    if (!gap.ok) {
      assert.equal(gap.code, 'MAPPING_GAP')
      assert.match(gap.message, /空隙/u)
    }
  }
  const unknown = resolveProbePoint({ ...PROBE, endConfirmed: false }, low)
  assert.equal(unknown.ok, false)
  if (!unknown.ok) assert.equal(unknown.code, 'MAPPING_UNKNOWN')
  const mismatch = resolveProbePoint(PROBE, { ...low, timeBaseDenominator: 90_000 })
  assert.equal(mismatch.ok, false)
  if (!mismatch.ok) assert.equal(mismatch.code, 'MAPPING_MISMATCH')
  const out = resolveProbePoint(PROBE, { ...low, pts: 150_000 })
  assert.equal(out.ok, false)
  if (!out.ok) assert.equal(out.code, 'POINT_OUT_OF_FRAME')
  const negative = resolveProbePoint(PROBE, { ...low, pts: -1 })
  assert.equal(negative.ok, false)
  if (!negative.ok) assert.equal(negative.code, 'POINT_OUT_OF_FRAME')
}

export function assertFrameTablePolicy(): void {
  assertFrameBoundaries()
  assertFrameTableRejects()
}
