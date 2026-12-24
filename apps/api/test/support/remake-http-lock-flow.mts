import assert from 'node:assert/strict'
import type { UploadedAsset } from './assets-http-flow.mts'
import {
  assertNoRemakeLeaks,
  frameOf,
  framesOf,
  referenceOf,
  referencesOf,
} from './remake-http-harness-assertions.mts'
import type {
  RemakeFrameView,
  RemakeHarness,
  RemakeReferenceView,
  RemakeScenario,
} from './remake-http-harness-types.mts'
import { frameSubmissions } from './remake-http-flow-helpers.mts'

type LockFixture = {
  sc: RemakeScenario
  v1: UploadedAsset
  v2: UploadedAsset
  ref1: RemakeReferenceView
}

type LockedInput = {
  sc: RemakeScenario
  v1: UploadedAsset
  ref1: RemakeReferenceView
}

type LockedPending = {
  pending1: RemakeFrameView
  ready1: RemakeFrameView
}

async function setupLockedVersions(h: RemakeHarness): Promise<LockFixture> {
  const sc = await h.scenario('lock', 'ic')
  const v1 = await h.uploadVideo(sc, { seed: 11, fileName: '参考片-v1.mp4' })
  const ref1 = referenceOf(
    await h.importReference(sc, { assetId: v1.asset.id, versionId: v1.version.versionId }),
    201,
  )
  const v2 = await h.uploadVideo(sc, {
    seed: 12,
    assetId: v1.asset.id,
    fileName: '参考片-v2.mp4',
    name: '参考片',
  })
  assert.notEqual(v2.version.versionId, v1.version.versionId)
  assert.equal(v2.version.versionNumber, 2)
  const replaced = await h.replaceCurrentVersion(sc, v1.asset.id, v2.sha256)
  assert.equal(replaced.status, 200, replaced.text)
  assert.equal(
    (replaced.body as { reference?: { versionId?: string } }).reference?.versionId,
    v2.version.versionId,
  )
  return { sc, v1, v2, ref1 }
}

async function verifyLockedV1Frame(h: RemakeHarness, input: LockedInput): Promise<LockedPending> {
  const { sc, v1, ref1 } = input
  const created1 = await h.createFrame(sc, ref1.id, { timeSeconds: '0.5', requestKey: 'lock-v1' })
  assert.equal(created1.status, 201, created1.text)
  const pending1 = frameOf(created1, 201)
  const submission1 = frameSubmissions(h).at(-1)!.body as Record<string, unknown>
  assert.equal(submission1.assetVersionId, v1.version.versionId)
  assert.equal(
    (submission1.transfer as { readGrants: { objectVersion: string }[] }).readGrants[0]!.objectVersion,
    v1.version.versionId,
  )
  h.simulator.complete(pending1.executionId!)
  const ready1 = frameOf(await h.reconcileFrame(sc, ref1.id, pending1.id), 200)
  assert.equal(ready1.status, 'ready')
  assert.equal(ready1.basis?.sourceVersionId, v1.version.versionId)
  assert.equal(ready1.basis?.sourceObjectVersion, v1.version.versionId)
  assert.equal(ready1.basis?.sourceSha256, v1.sha256)
  assert.equal(ready1.basis?.actualSeconds, '1/2')
  return { pending1, ready1 }
}

async function verifyLockedV2Frame(h: RemakeHarness, input: LockFixture): Promise<void> {
  const { sc, v1, v2, ref1 } = input
  const ref2 = referenceOf(
    await h.importReference(sc, { assetId: v1.asset.id, versionId: v2.version.versionId }),
    201,
  )
  assert.notEqual(ref2.id, ref1.id)
  assert.equal(ref2.sourceVersionId, v2.version.versionId)
  const created2 = await h.createFrame(sc, ref2.id, { timeSeconds: '0.5', requestKey: 'lock-v2' })
  assert.equal(created2.status, 201, created2.text)
  const pending2 = frameOf(created2, 201)
  const submission2 = frameSubmissions(h).at(-1)!.body as Record<string, unknown>
  assert.equal(submission2.assetVersionId, v2.version.versionId)
  assert.equal(
    (submission2.transfer as { readGrants: { objectVersion: string }[] }).readGrants[0]!.objectVersion,
    v2.version.versionId,
  )
  h.simulator.complete(pending2.executionId!)
  const ready2 = frameOf(await h.reconcileFrame(sc, ref2.id, pending2.id), 200)
  assert.equal(ready2.status, 'ready')
  assert.equal(ready2.basis?.sourceVersionId, v2.version.versionId)
  assert.equal(ready2.basis?.sourceSha256, v2.sha256)
}

type UnavailableInput = LockedInput & LockedPending

async function verifyUnavailableSourceRejected(h: RemakeHarness, input: UnavailableInput): Promise<void> {
  const { sc, v1, ref1, pending1, ready1 } = input
  const submissionsBefore = frameSubmissions(h).length
  assert.equal(h.platform.markPendingDelete(v1.version.versionId), true)
  const blocked = await h.createFrame(sc, ref1.id, { timeSeconds: '0.25', requestKey: 'lock-v1-gone' })
  assert.equal(blocked.status, 409, blocked.text)
  assert.equal((blocked.body as { code?: string }).code, 'REMAKE_SOURCE_UNAVAILABLE')
  assertNoRemakeLeaks(blocked)
  assert.equal(frameSubmissions(h).length, submissionsBefore)
  assert.equal(framesOf(await h.listFrames(sc, ref1.id)).length, 1)
  const stillReady = frameOf(await h.getFrame(sc, ref1.id, pending1.id), 200)
  assert.deepEqual(stillReady, ready1)
  const stillRef = referenceOf(await h.getReference(sc, ref1.id), 200)
  assert.equal(stillRef.sourceVersionId, v1.version.versionId)

  const v3 = await h.uploadVideo(sc, { seed: 13, fileName: '待下架.mp4' })
  assert.equal(h.platform.markPendingDelete(v3.version.versionId), true)
  const beforeCount = referencesOf(await h.listReferences(sc)).length
  const rejectedImport = await h.importReference(sc, {
    assetId: v3.asset.id,
    versionId: v3.version.versionId,
  })
  assert.equal(rejectedImport.status, 409, rejectedImport.text)
  assert.equal((rejectedImport.body as { code?: string }).code, 'REMAKE_SOURCE_UNAVAILABLE')
  assert.equal(referencesOf(await h.listReferences(sc)).length, beforeCount)
}

export async function runLockFlow(h: RemakeHarness): Promise<void> {
  const fixture = await setupLockedVersions(h)
  const pending = await verifyLockedV1Frame(h, {
    sc: fixture.sc,
    v1: fixture.v1,
    ref1: fixture.ref1,
  })
  await verifyLockedV2Frame(h, fixture)
  await verifyUnavailableSourceRejected(h, {
    sc: fixture.sc,
    v1: fixture.v1,
    ref1: fixture.ref1,
    ...pending,
  })
}
