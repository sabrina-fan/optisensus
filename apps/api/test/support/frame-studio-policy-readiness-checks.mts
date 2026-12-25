import assert from 'node:assert/strict'
import { displayOf, evaluateSourceReadiness, pointFailure } from '../../src/frame-readiness.ts'
import { probeBase, readinessInput, type ReadinessOverrides } from './frame-studio-policy-fixtures.mts'

function assertUploadAndBaseReadiness(): void {
  const partial = evaluateSourceReadiness({
    upload: { status: 'pending', uploadedPartCount: 1, partCount: 3 },
  })
  assert.equal(partial.state, 'uploading')
  assert.equal(partial.reason, 'UPLOAD_PARTIAL')

  const complete = evaluateSourceReadiness({
    upload: { status: 'pending', uploadedPartCount: 3, partCount: 3 },
  })
  assert.equal(complete.state, 'uploading')
  assert.equal(complete.reason, 'UPLOAD_IN_PROGRESS')

  const unregistered = evaluateSourceReadiness({
    upload: { status: 'ready', uploadedPartCount: 3, partCount: 3 },
  })
  assert.equal(unregistered.state, 'confirming')
  assert.equal(unregistered.reason, 'UPLOAD_READY_UNREGISTERED')

  const pendingProbe = evaluateSourceReadiness(readinessInput({ probe: undefined }))
  assert.equal(pendingProbe.state, 'confirming')
  assert.equal(pendingProbe.reason, 'PROBE_PENDING')

  const ready = evaluateSourceReadiness(readinessInput())
  assert.equal(ready.state, 'locatable')
  assert.equal(ready.reason, null)
  if (ready.state === 'locatable') {
    assert.deepEqual(ready.display, {
      displayWidth: 1920,
      displayHeight: 1080,
      rotation: 0,
      screenshotWidth: 1280,
      screenshotHeight: 720,
    })
  }

  const rotated = evaluateSourceReadiness(
    readinessInput({
      probe: { ...probeBase, width: 1080, height: 1920, codedWidth: 1920, codedHeight: 1080, rotation: 90 },
    }),
  )
  assert.equal(rotated.state, 'locatable')
  if (rotated.state === 'locatable') {
    assert.deepEqual(rotated.display, {
      displayWidth: 1080,
      displayHeight: 1920,
      rotation: 90,
      screenshotWidth: 720,
      screenshotHeight: 1280,
    })
  }
  assert.deepEqual(displayOf({ width: 1080, height: 1920, rotation: 270 }), {
    displayWidth: 1080,
    displayHeight: 1920,
    rotation: 270,
    screenshotWidth: 720,
    screenshotHeight: 1280,
  })
}

function assertReadinessFailureCases(): void {
  const cases: [ReadinessOverrides, string][] = [
    [{ link: undefined }, 'OBJECT_MISSING'],
    [{ platformVersion: { ...readinessInput().platformVersion!, status: 'pending' } }, 'OBJECT_MISSING'],
    [{ reference: null }, 'REFERENCE_UNCONFIRMED'],
    [{ reference: { state: 'removed' } }, 'REFERENCE_UNCONFIRMED'],
    [{ holds: { library: false, reference: true } }, 'HOLDS_UNCONFIRMED'],
    [{ holds: { library: true, reference: false } }, 'HOLDS_UNCONFIRMED'],
    [
      { platformVersion: { ...readinessInput().platformVersion!, sha256: 'b'.repeat(64) } },
      'DIGEST_MISMATCH',
    ],
    [{ platformVersion: { ...readinessInput().platformVersion!, byteSize: 1 } }, 'SIZE_MISMATCH'],
    [
      { platformVersion: { ...readinessInput().platformVersion!, contentType: 'audio/mp4' } },
      'CONTENT_TYPE_MISMATCH',
    ],
    [{ probe: undefined, probeError: 'ASSET_UNAVAILABLE' }, 'PROBE_FAILED'],
    [{ probe: { ...probeBase, endConfirmed: false } }, 'PROBE_UNCONFIRMED'],
    [{ probe: { ...probeBase, videoCodec: '' } }, 'NO_VIDEO_TRACK'],
    [{ probe: { ...probeBase, durationPts: 0 } }, 'INVALID_TIMEBASE'],
    [{ probe: { ...probeBase, timeBaseDenominator: 0 } }, 'INVALID_TIMEBASE'],
    [{ probe: { ...probeBase, assetVersionId: 'av_2' } }, 'PROBE_FAILED'],
    [{ probe: { ...probeBase, sourceObjectVersion: 'av_2' } }, 'PROBE_FAILED'],
    [{ mapping: undefined }, 'MAPPING_UNKNOWN'],
    [
      { mapping: { ...readinessInput().mapping!, timeBaseNumerator: 1, timeBaseDenominator: 90000 } },
      'MAPPING_MISMATCH',
    ],
    [
      { mapping: { ...readinessInput().mapping!, frameStartPts: 150000, frameEndPts: 175000 } },
      'MAPPING_MISMATCH',
    ],
    [
      { requestPoint: { pts: 12500, timeBaseNumerator: 1, timeBaseDenominator: 300000 } },
      'POINT_OUT_OF_FRAME',
    ],
    [{ requestPoint: { pts: 12498, timeBaseNumerator: 1, timeBaseDenominator: 90000 } }, 'MAPPING_MISMATCH'],
  ]
  for (const [overrides, reason] of cases) {
    const view = evaluateSourceReadiness(readinessInput(overrides))
    assert.equal(view.state, 'failed', JSON.stringify(overrides))
    assert.equal(view.reason, reason, JSON.stringify(overrides))
    assert.ok(view.message.length > 0)
  }
}

function assertPointFailureBoundaries(): void {
  const mapping = readinessInput().mapping!
  assert.equal(
    pointFailure(mapping, probeBase, { pts: 0, timeBaseNumerator: 1, timeBaseDenominator: 300000 }),
    undefined,
  )
  assert.equal(
    pointFailure(mapping, probeBase, { pts: 12499, timeBaseNumerator: 1, timeBaseDenominator: 300000 }),
    undefined,
  )
  assert.equal(
    pointFailure(mapping, probeBase, { pts: 12500, timeBaseNumerator: 1, timeBaseDenominator: 300000 }),
    'POINT_OUT_OF_FRAME',
  )
}

export function assertReadinessPolicy(): void {
  assertUploadAndBaseReadiness()
  assertReadinessFailureCases()
  assertPointFailureBoundaries()
}
