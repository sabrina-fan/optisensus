import assert from 'node:assert/strict'
import type { UploadedAsset } from './assets-http-flow.mts'
import { assertNoRemakeLeaks, frameOf, referenceOf } from './remake-http-harness-assertions.mts'
import type { RemakeHarness, RemakeReferenceView, RemakeScenario } from './remake-http-harness-types.mts'
import { frameOutput, importFreshReference } from './remake-http-flow-helpers.mts'

type OutputContext = {
  sc: RemakeScenario
  uploaded: UploadedAsset
  reference: RemakeReferenceView
}

type RejectedOutputCase = {
  requestKey: string
  overrides: Record<string, unknown>
  reason: string
  omit?: readonly string[]
}

async function expectRejectedOutput(
  h: RemakeHarness,
  context: OutputContext,
  testCase: RejectedOutputCase,
): Promise<void> {
  const { sc, uploaded, reference } = context
  const { requestKey, overrides, reason, omit = [] } = testCase
  const created = await h.createFrame(sc, reference.id, { timeSeconds: '0.1', requestKey })
  assert.equal(created.status, 201, created.text)
  const pending = frameOf(created, 201)
  h.simulator.complete(
    pending.executionId!,
    frameOutput(pending, uploaded.version.versionId, overrides, omit),
  )
  const reconciled = await h.reconcileFrame(sc, reference.id, pending.id)
  assert.equal(reconciled.status, 200, reconciled.text)
  assertNoRemakeLeaks(reconciled)
  const rejected = frameOf(reconciled, 200)
  assert.equal(rejected.status, 'rejected', `${requestKey} -> ${JSON.stringify(rejected)}`)
  assert.equal(rejected.taskStatus, 'succeeded')
  assert.equal(rejected.basis, null)
  assert.equal(rejected.error?.code, 'REMAKE_FRAME_OUTPUT_INVALID')
  assert.equal(rejected.error?.reason, reason, requestKey)
  assert.equal(rejected.verifiedAt, null)
  const again = frameOf(await h.reconcileFrame(sc, reference.id, pending.id), 200)
  assert.deepEqual(again, rejected)
  const fetched = frameOf(await h.getFrame(sc, reference.id, pending.id), 200)
  assert.deepEqual(fetched, rejected)
}

async function verifyIdentityRejectedOutputs(h: RemakeHarness, context: OutputContext): Promise<void> {
  await expectRejectedOutput(h, context, {
    requestKey: 'bad-source',
    overrides: { sourceObjectVersion: 'av_other' },
    reason: 'source_object_version_mismatch',
  })
  await expectRejectedOutput(h, context, {
    requestKey: 'bad-dims',
    overrides: { width: 1280, height: 720 },
    reason: 'output_dimensions_mismatch',
  })
  await expectRejectedOutput(h, context, {
    requestKey: 'bad-mime',
    overrides: { contentType: 'image/jpeg' },
    reason: 'content_type_mismatch',
  })
  await expectRejectedOutput(h, context, {
    requestKey: 'bad-sha',
    overrides: { sha256: 'abc' },
    reason: 'sha256_invalid',
  })
  await expectRejectedOutput(h, context, {
    requestKey: 'too-large',
    overrides: { byteSize: 32 * 1024 * 1024 + 1 },
    reason: 'byte_size_invalid',
  })
  await expectRejectedOutput(h, context, {
    requestKey: 'zero-bytes',
    overrides: { byteSize: 0 },
    reason: 'byte_size_invalid',
  })
}

async function verifyShapeRejectedOutputs(h: RemakeHarness, context: OutputContext): Promise<void> {
  await expectRejectedOutput(h, context, {
    requestKey: 'extra-field',
    overrides: { extra: true },
    reason: 'output_fields_invalid',
  })
  await expectRejectedOutput(h, context, {
    requestKey: 'missing-height',
    overrides: {},
    reason: 'output_fields_invalid',
    omit: ['height'],
  })
  await expectRejectedOutput(h, context, {
    requestKey: 'missing-actual',
    overrides: {},
    reason: 'output_fields_invalid',
    omit: ['actual'],
  })
  await expectRejectedOutput(h, context, {
    requestKey: 'bad-actual',
    overrides: { actual: { pts: 9000 } },
    reason: 'actual_invalid',
  })
  await expectRejectedOutput(h, context, {
    requestKey: 'empty-object',
    overrides: { objectVersion: '' },
    reason: 'object_version_missing',
  })
  await expectRejectedOutput(h, context, {
    requestKey: 'long-object',
    overrides: { objectVersion: 'v'.repeat(257) },
    reason: 'object_version_invalid',
  })
}

async function verifyTimingRejectedOutputs(h: RemakeHarness, context: OutputContext): Promise<void> {
  await expectRejectedOutput(h, context, {
    requestKey: 'after-requested',
    overrides: { actual: { pts: 9001, timeBaseNumerator: 1, timeBaseDenominator: 90000 } },
    reason: 'actual_after_requested',
  })
  await expectRejectedOutput(h, context, {
    requestKey: 'boundary-exact',
    overrides: { actual: { pts: 6000, timeBaseNumerator: 1, timeBaseDenominator: 90000 } },
    reason: 'actual_frame_not_covering_point',
  })
  await expectRejectedOutput(h, context, {
    requestKey: 'negative-actual',
    overrides: { actual: { pts: -1, timeBaseNumerator: 1, timeBaseDenominator: 90000 } },
    reason: 'actual_negative',
  })
}

async function verifyAcceptedBoundaryFrame(h: RemakeHarness, context: OutputContext): Promise<void> {
  const { sc, uploaded, reference } = context
  const boundaryCreated = await h.createFrame(sc, reference.id, {
    timeSeconds: '0.1',
    requestKey: 'boundary-accepted',
  })
  assert.equal(boundaryCreated.status, 201, boundaryCreated.text)
  const boundaryPending = frameOf(boundaryCreated, 201)
  h.simulator.complete(
    boundaryPending.executionId!,
    frameOutput(boundaryPending, uploaded.version.versionId, {
      actual: { pts: 6001, timeBaseNumerator: 1, timeBaseDenominator: 90000 },
    }),
  )
  const boundaryReady = frameOf(await h.reconcileFrame(sc, reference.id, boundaryPending.id), 200)
  assert.equal(boundaryReady.status, 'ready')
  assert.equal(boundaryReady.basis?.actual.pts, 6001)
  assert.equal(boundaryReady.basis?.actualSeconds, '6001/90000')
  assert.equal(boundaryReady.basis?.pointSeconds, '1/10')
  assert.equal(boundaryReady.basis?.frameDurationSeconds, '1/30')
  assertNoRemakeLeaks(boundaryReady)
}

export async function runOutputRejectionFlow(h: RemakeHarness): Promise<void> {
  const sc = await h.scenario('outputs', 'ic')
  const { uploaded, reference } = await importFreshReference(h, sc, 71)
  const context = { sc, uploaded, reference }
  await verifyIdentityRejectedOutputs(h, context)
  await verifyShapeRejectedOutputs(h, context)
  await verifyTimingRejectedOutputs(h, context)
  await verifyAcceptedBoundaryFrame(h, context)
}

async function importWithProbeOverride(
  h: RemakeHarness,
  sc: RemakeScenario,
  assetId: string,
  versionId: string,
): Promise<RemakeReferenceView> {
  h.simulator.setProbeOverride({
    width: 1080,
    height: 1920,
    codedWidth: 1920,
    codedHeight: 1080,
    rotation: 90,
  })
  try {
    return referenceOf(
      await h.importReference(sc, {
        assetId,
        versionId,
      }),
      201,
    )
  } finally {
    h.simulator.setProbeOverride(undefined)
  }
}

async function importRotatedReference(
  h: RemakeHarness,
  sc: RemakeScenario,
): Promise<{ uploaded: UploadedAsset; reference: RemakeReferenceView }> {
  const uploaded = await h.uploadVideo(sc, { seed: 91 })
  const reference = await importWithProbeOverride(h, sc, uploaded.asset.id, uploaded.version.versionId)
  assert.equal(reference.probe.width, 1080)
  assert.equal(reference.probe.height, 1920)
  assert.equal(reference.probe.rotation, 90)
  assert.equal(reference.durationSeconds, '1')
  return { uploaded, reference }
}

async function verifyRotatedFrames(h: RemakeHarness, input: OutputContext): Promise<void> {
  const { sc, uploaded, reference } = input
  const goodCreated = await h.createFrame(sc, reference.id, {
    timeSeconds: '0',
    requestKey: 'rotated-good',
  })
  assert.equal(goodCreated.status, 201, goodCreated.text)
  const goodPending = frameOf(goodCreated, 201)
  h.simulator.complete(
    goodPending.executionId!,
    frameOutput(goodPending, uploaded.version.versionId, {
      width: 1080,
      height: 1920,
      actual: { pts: 0, timeBaseNumerator: 1, timeBaseDenominator: 90000 },
    }),
  )
  const goodReady = frameOf(await h.reconcileFrame(sc, reference.id, goodPending.id), 200)
  assert.equal(goodReady.status, 'ready')
  assert.equal(goodReady.basis?.sourceWidth, 1080)
  assert.equal(goodReady.basis?.sourceHeight, 1920)
  assert.equal(goodReady.basis?.output.width, 1080)
  assert.equal(goodReady.basis?.output.height, 1920)
  assert.equal(goodReady.basis?.actualSeconds, '0')

  const badCreated = await h.createFrame(sc, reference.id, {
    timeSeconds: '0',
    requestKey: 'rotated-bad',
  })
  assert.equal(badCreated.status, 201, badCreated.text)
  const badPending = frameOf(badCreated, 201)
  h.simulator.complete(
    badPending.executionId!,
    frameOutput(badPending, uploaded.version.versionId, {
      width: 1080,
      height: 1079,
      actual: { pts: 0, timeBaseNumerator: 1, timeBaseDenominator: 90000 },
    }),
  )
  const badRejected = frameOf(await h.reconcileFrame(sc, reference.id, badPending.id), 200)
  assert.equal(badRejected.status, 'rejected')
  assert.equal(badRejected.error?.code, 'REMAKE_FRAME_OUTPUT_INVALID')
  assert.equal(badRejected.error?.reason, 'output_dimensions_mismatch')
  assert.equal(badRejected.basis, null)
}

export async function runRotatedFlow(h: RemakeHarness): Promise<void> {
  const sc = await h.scenario('rotated', 'ic')
  const { uploaded, reference } = await importRotatedReference(h, sc)
  await verifyRotatedFrames(h, { sc, uploaded, reference })
}
