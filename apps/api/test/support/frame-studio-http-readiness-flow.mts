import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import type { StudioScenario } from './frame-studio-http-harness.mts'
import { putPart, type UploadTicket } from './assets-http-flow.mts'
import {
  TIME_BASE,
  assetsPath,
  codeOf,
  createUploadTicket,
  harness,
  mappingOf,
  post,
  readiness,
  sha256Hex,
} from './frame-studio-http-helpers.mts'

type CompletedUpload = {
  readonly asset: { readonly id: string }
  readonly version: {
    readonly versionId: string
    readonly sha256: string
    readonly byteSize: number
  }
}

async function assertInitialAndPartialReadiness(
  sc: StudioScenario,
  ticket: UploadTicket,
  bytes: Buffer,
): Promise<void> {
  const unknownUpload = await readiness(sc, { kind: 'upload', uploadId: 'upl_missing' })
  assert.equal(unknownUpload.status, 200, unknownUpload.text)
  const unknownView = (unknownUpload.body as { readiness: { readiness: Record<string, unknown> } }).readiness
    .readiness
  assert.equal(unknownView.state, 'failed')
  assert.equal(unknownView.reason, 'OBJECT_MISSING')

  const partial0 = await readiness(sc, { kind: 'upload', uploadId: ticket.uploadId })
  const view0 = (partial0.body as { readiness: { readiness: Record<string, unknown> } }).readiness.readiness
  assert.equal(view0.state, 'uploading')
  assert.equal(view0.reason, 'UPLOAD_PARTIAL')

  const parts: Buffer[] = []
  for (let offset = 0; offset < bytes.length; offset += ticket.partSizeBytes) {
    parts.push(bytes.subarray(offset, offset + ticket.partSizeBytes))
  }
  assert.equal(parts.length, ticket.partCount)
  const partOne = await putPart(ticket.uploadGrant.url, 1, parts[0]!, 'video/mp4')
  assert.equal(partOne.status, 200, partOne.text)
  const partial1 = await readiness(sc, { kind: 'upload', uploadId: ticket.uploadId })
  assert.equal(
    (partial1.body as { readiness: { readiness: { reason: string } } }).readiness.readiness.reason,
    'UPLOAD_PARTIAL',
  )

  for (const [index, part] of parts.slice(1).entries()) {
    const uploaded = await putPart(ticket.uploadGrant.url, index + 2, part, 'video/mp4')
    assert.equal(uploaded.status, 200, uploaded.text)
  }
  const partialAll = await readiness(sc, { kind: 'upload', uploadId: ticket.uploadId })
  const allView = (partialAll.body as { readiness: { readiness: Record<string, unknown> } }).readiness
    .readiness
  assert.equal(allView.state, 'uploading')
  assert.equal(allView.reason, 'UPLOAD_IN_PROGRESS')
}

async function completeUploadedSource(
  sc: StudioScenario,
  ticket: UploadTicket,
  bytes: Buffer,
): Promise<CompletedUpload> {
  const sha256 = sha256Hex(bytes)
  const complete = await post(sc, `${assetsPath(sc)}/uploads/${ticket.uploadId}/complete`, {
    sha256,
    name: '真实合成视频',
    category: 'video',
    purpose: 'source',
  })
  assert.equal(complete.status, 201, complete.text)
  const completed = complete.body as CompletedUpload
  harness().platform.registerSource(completed.version.versionId, harness().clip.path)
  return completed
}

async function assertLocatableReadiness(
  sc: StudioScenario,
  ticket: UploadTicket,
  completed: CompletedUpload,
): Promise<void> {
  const locatable = await readiness(sc, {
    kind: 'upload',
    uploadId: ticket.uploadId,
    mapping: mappingOf(0),
    requestPoint: { pts: 12498, ...TIME_BASE },
  })
  assert.equal(locatable.status, 200, locatable.text)
  const ready = (locatable.body as { readiness: Record<string, unknown> }).readiness
  const readyView = ready.readiness as Record<string, unknown>
  assert.equal(readyView.state, 'locatable', JSON.stringify(ready))
  assert.equal(readyView.reason, null)
  const probe = readyView.probe as Record<string, unknown>
  assert.equal(probe.width, 1920)
  assert.equal(probe.height, 1080)
  assert.equal(probe.durationPts, 150000)
  assert.equal(probe.timeBaseDenominator, 300000)
  assert.equal(probe.endConfirmed, true)
  assert.equal(probe.videoCodec, 'h264')
  assert.deepEqual(readyView.display, {
    displayWidth: 1920,
    displayHeight: 1080,
    rotation: 0,
    screenshotWidth: 1280,
    screenshotHeight: 720,
  })
  assert.deepEqual(readyView.mapping, mappingOf(0))

  const byVersion = await readiness(sc, {
    kind: 'version',
    assetId: completed.asset.id,
    versionId: completed.version.versionId,
    mapping: mappingOf(0),
    requestPoint: { pts: 12498, ...TIME_BASE },
  })
  assert.equal(
    (byVersion.body as { readiness: { readiness: { state: string } } }).readiness.readiness.state,
    'locatable',
  )
}

async function assertSlowProbeBeyondReadyTimeout(
  sc: StudioScenario,
  completed: CompletedUpload,
): Promise<void> {
  harness().platform.setProbeDelay(1700)
  try {
    const started = Date.now()
    const slow = await readiness(sc, {
      kind: 'version',
      assetId: completed.asset.id,
      versionId: completed.version.versionId,
      mapping: mappingOf(0),
    })
    assert.equal(slow.status, 200, slow.text)
    const slowView = (slow.body as { readiness: { readiness: Record<string, unknown> } }).readiness.readiness
    assert.equal(slowView.state, 'locatable', JSON.stringify(slow.body))
    assert.equal((slowView.probe as Record<string, unknown>).width, 1920)
    assert.ok(Date.now() - started >= 1500, '慢探测应跨过就绪超时窗口')
  } finally {
    harness().platform.setProbeDelay(0)
  }
}

async function assertMappingReadinessFailures(sc: StudioScenario, completed: CompletedUpload): Promise<void> {
  const noMapping = await readiness(sc, {
    kind: 'version',
    assetId: completed.asset.id,
    versionId: completed.version.versionId,
  })
  assert.equal(noMapping.status, 200, noMapping.text)
  const noMappingEnvelope = noMapping.body as {
    readiness: {
      readiness: Record<string, unknown>
      probe?: Record<string, unknown>
      display?: Record<string, unknown>
    }
  }
  const noMappingView = noMappingEnvelope.readiness.readiness
  assert.equal(noMappingView.state, 'failed')
  assert.equal(noMappingView.reason, 'MAPPING_UNKNOWN')
  assert.equal(noMappingEnvelope.readiness.probe?.width, 1920)
  assert.equal(noMappingEnvelope.readiness.probe?.height, 1080)
  assert.equal(noMappingEnvelope.readiness.probe?.durationPts, 150000)
  assert.deepEqual(noMappingEnvelope.readiness.display, {
    displayWidth: 1920,
    displayHeight: 1080,
    rotation: 0,
    screenshotWidth: 1280,
    screenshotHeight: 720,
  })

  const mismatch = await readiness(sc, {
    kind: 'version',
    assetId: completed.asset.id,
    versionId: completed.version.versionId,
    mapping: mappingOf(0),
    requestPoint: { pts: 12498, timeBaseNumerator: 1, timeBaseDenominator: 90000 },
  })
  const mismatchEnvelope = mismatch.body as {
    readiness: {
      readiness: Record<string, unknown>
      probe?: Record<string, unknown>
      display?: Record<string, unknown>
    }
  }
  const mismatchView = mismatchEnvelope.readiness.readiness
  assert.equal(mismatchView.state, 'failed')
  assert.equal(mismatchView.reason, 'MAPPING_MISMATCH')
  assert.equal(mismatchEnvelope.readiness.probe?.durationPts, 150000)
  assert.equal(mismatchEnvelope.readiness.display?.displayWidth, 1920)
}

async function assertPointAndProbeReadiness(sc: StudioScenario, completed: CompletedUpload): Promise<void> {
  const outside = await readiness(sc, {
    kind: 'version',
    assetId: completed.asset.id,
    versionId: completed.version.versionId,
    mapping: mappingOf(0),
    requestPoint: { pts: 12500, ...TIME_BASE },
  })
  const outsideEnvelope = outside.body as {
    readiness: {
      readiness: Record<string, unknown>
      probe?: Record<string, unknown>
      display?: Record<string, unknown>
    }
  }
  const outsideView = outsideEnvelope.readiness.readiness
  assert.equal(outsideView.state, 'failed')
  assert.equal(outsideView.reason, 'POINT_OUT_OF_FRAME')
  assert.match(String(outsideView.message), /不吸附/u)
  assert.equal(outsideEnvelope.readiness.probe?.durationPts, 150000)
  assert.equal(outsideEnvelope.readiness.display?.screenshotWidth, 1280)

  harness().platform.setProbeMutation({ endConfirmed: false })
  const unconfirmed = await readiness(sc, {
    kind: 'version',
    assetId: completed.asset.id,
    versionId: completed.version.versionId,
    mapping: mappingOf(0),
  })
  const unconfirmedView = (unconfirmed.body as { readiness: { readiness: Record<string, unknown> } })
    .readiness.readiness
  assert.equal(unconfirmedView.reason, 'PROBE_UNCONFIRMED')
  harness().platform.setProbeMutation(undefined)

  harness().platform.setProbeMutation({
    width: 1080,
    height: 1920,
    codedWidth: 1920,
    codedHeight: 1080,
    rotation: 90,
  })
  const rotated = await readiness(sc, {
    kind: 'version',
    assetId: completed.asset.id,
    versionId: completed.version.versionId,
    mapping: mappingOf(0),
  })
  const rotatedView = (rotated.body as { readiness: { readiness: Record<string, unknown> } }).readiness
    .readiness
  assert.equal(rotatedView.state, 'locatable')
  assert.deepEqual(rotatedView.display, {
    displayWidth: 1080,
    displayHeight: 1920,
    rotation: 90,
    screenshotWidth: 720,
    screenshotHeight: 1280,
  })
  harness().platform.setProbeMutation(undefined)
}

async function assertInvalidAndObjectReadiness(
  sc: StudioScenario,
  completed: CompletedUpload,
): Promise<void> {
  const badInput = await readiness(sc, {
    kind: 'version',
    assetId: completed.asset.id,
    versionId: completed.version.versionId,
    mapping: { broken: true },
  })
  assert.equal(badInput.status, 400, badInput.text)
  assert.equal(codeOf(badInput), 'FRAME_READINESS_INPUT_INVALID')

  await harness().registerBytes(completed.version.versionId, Buffer.from('corrupt-video'))
  const corrupt = await readiness(sc, {
    kind: 'version',
    assetId: completed.asset.id,
    versionId: completed.version.versionId,
    mapping: mappingOf(0),
  })
  const corruptView = (corrupt.body as { readiness: { readiness: Record<string, unknown> } }).readiness
    .readiness
  assert.equal(corruptView.state, 'failed')
  assert.equal(corruptView.reason, 'PROBE_FAILED')
  harness().platform.registerSource(completed.version.versionId, harness().clip.path)

  harness().platform.assets.markPendingDelete(completed.version.versionId)
  const deleted = await readiness(sc, {
    kind: 'version',
    assetId: completed.asset.id,
    versionId: completed.version.versionId,
    mapping: mappingOf(0),
  })
  const deletedView = (deleted.body as { readiness: { readiness: Record<string, unknown> } }).readiness
    .readiness
  assert.equal(deletedView.state, 'failed')
  assert.equal(deletedView.reason, 'OBJECT_MISSING')
}

export async function runReadinessHttpFlow(): Promise<void> {
  const sc = await harness().scenario('readiness')
  const bytes = await readFile(harness().clip.path)
  const ticket = await createUploadTicket(sc, bytes)
  assert.equal(ticket.partCount, 3)
  assert.equal(ticket.partSizeBytes, 32768)
  await assertInitialAndPartialReadiness(sc, ticket, bytes)
  const completed = await completeUploadedSource(sc, ticket, bytes)
  await assertLocatableReadiness(sc, ticket, completed)
  await assertSlowProbeBeyondReadyTimeout(sc, completed)
  await assertMappingReadinessFailures(sc, completed)
  await assertPointAndProbeReadiness(sc, completed)
  await assertInvalidAndObjectReadiness(sc, completed)
}
