import assert from 'node:assert/strict'
import {
  assertNoRemakeLeaks,
  frameOf,
  framesOf,
  referenceOf,
  referencesOf,
  syntheticVideo,
} from './remake-http-harness-assertions.mts'
import type {
  RemakeFrameView,
  RemakeHarness,
  RemakeReferenceView,
  RemakeScenario,
} from './remake-http-harness-types.mts'
import { frameSubmissions, probeRequests } from './remake-http-flow-helpers.mts'
import type { UploadedAsset } from './assets-http-flow.mts'
import { createApiClient } from './identity-http-client.mts'

type CoreReferenceInput = {
  uploaded: UploadedAsset
  reference: RemakeReferenceView
}

type CoreFrameInput = CoreReferenceInput & {
  pending: RemakeFrameView
}

type CoreReplayInput = {
  reference: RemakeReferenceView
  pending: RemakeFrameView
  ready: RemakeFrameView
}

type CoreSubmissionInput = {
  uploaded: UploadedAsset
  pending: RemakeFrameView
}

async function importCoreReference(h: RemakeHarness, sc: RemakeScenario) {
  const bytes = syntheticVideo(7, 64)
  const uploaded = await h.uploadVideo(sc, { bytes, fileName: '参考片.mp4', name: '参考片' })
  assert.equal(uploaded.asset.category, 'video')
  assert.equal(uploaded.version.sha256, uploaded.sha256)
  assert.equal(uploaded.version.byteSize, 64)
  assert.equal(uploaded.version.contentType, 'video/mp4')

  const imported = await h.importReference(sc, {
    assetId: uploaded.asset.id,
    versionId: uploaded.version.versionId,
  })
  assert.equal(imported.status, 201, imported.text)
  assert.equal((imported.body as { replayed?: boolean }).replayed, false)
  assertNoRemakeLeaks(imported)
  const reference = referenceOf(imported, 201)
  assert.match(reference.id, /^rr_/u)
  assert.equal(reference.assetId, uploaded.asset.id)
  assert.equal(reference.sourceVersionId, uploaded.version.versionId)
  assert.equal(reference.sourceObjectVersion, uploaded.version.versionId)
  assert.equal(reference.sha256, uploaded.sha256)
  assert.equal(reference.byteSize, 64)
  assert.equal(reference.contentType, 'video/mp4')
  assert.equal(reference.fileName, '参考片.mp4')
  assert.equal(reference.durationSeconds, '1')
  assert.equal(reference.probe.assetVersionId, uploaded.version.versionId)
  assert.equal(reference.probe.sourceObjectVersion, uploaded.version.versionId)
  assert.equal(reference.probe.width, 1920)
  assert.equal(reference.probe.height, 1080)
  assert.equal(reference.probe.rotation, 0)
  assert.equal(reference.probe.endConfirmed, true)
  assert.equal(reference.probe.hasAudio, true)
  assert.equal(probeRequests(h).length, 1)
  const probeRequest = probeRequests(h)[0]!.body as Record<string, unknown>
  assert.equal(probeRequest.contractVersion, '0.3.0')
  assert.equal(probeRequest.assetVersionId, uploaded.version.versionId)
  const probeSource = probeRequest.source as Record<string, unknown>
  assert.equal(probeSource.role, 'source')
  assert.equal(probeSource.sha256, uploaded.sha256)
  assert.equal(probeSource.byteSize, 64)
  assert.equal(probeSource.objectVersion, uploaded.version.versionId)
  assert.match(String(probeSource.url), /^https:\/\//u)
  return { uploaded, reference }
}

async function verifyCoreReferenceQueries(
  h: RemakeHarness,
  sc: RemakeScenario,
  uploaded: UploadedAsset,
  reference: RemakeReferenceView,
): Promise<void> {
  const listed = await h.listReferences(sc)
  assert.equal(listed.status, 200)
  assert.equal(referencesOf(listed).length, 1)
  assertNoRemakeLeaks(listed)
  const fetched = await h.getReference(sc, reference.id)
  assert.deepEqual(referenceOf(fetched, 200), reference)
  assertNoRemakeLeaks(fetched)

  const replayImport = await h.importReference(sc, {
    assetId: uploaded.asset.id,
    versionId: uploaded.version.versionId,
  })
  assert.equal(replayImport.status, 200)
  assert.equal((replayImport.body as { replayed?: boolean }).replayed, true)
  assert.equal(referenceOf(replayImport, 200).id, reference.id)
  assert.equal(probeRequests(h).length, 1)
}

async function createPendingCoreFrame(
  h: RemakeHarness,
  sc: RemakeScenario,
  reference: RemakeReferenceView,
): Promise<RemakeFrameView> {
  const created = await h.createFrame(sc, reference.id, {
    timeSeconds: '1/3',
    requestKey: 'core-frame-1',
  })
  assert.equal(created.status, 201, created.text)
  assertNoRemakeLeaks(created)
  const pending = frameOf(created, 201)
  assert.match(pending.id, /^rfb_/u)
  assert.equal(pending.referenceId, reference.id)
  assert.equal(pending.requestKey, 'core-frame-1')
  assert.equal(pending.status, 'pending')
  assert.equal(pending.requestedSeconds, '1/3')
  assert.equal(pending.pointSeconds, '1/3')
  assert.equal(pending.durationSeconds, '1')
  assert.deepEqual(pending.selection, {
    strategy: 'timestamp',
    point: { pts: 30000, timeBaseNumerator: 1, timeBaseDenominator: 90000 },
  })
  assert.equal(pending.basis, null)
  assert.equal(pending.error, null)
  assert.equal(pending.intentKey, `remake-frame-${reference.id}-core-frame-1`)
  assert.equal(typeof pending.taskId, 'string')
  assert.ok(pending.taskId.startsWith('tsk_'))
  assert.ok(pending.executionId !== null && pending.executionId.length > 0)
  return pending
}

function verifyCoreFrameSubmission(h: RemakeHarness, sc: RemakeScenario, input: CoreSubmissionInput): void {
  const { uploaded, pending } = input
  assert.equal(frameSubmissions(h).length, 1)
  const submission = frameSubmissions(h)[0]!.body as Record<string, unknown>
  assert.equal(submission.contractVersion, '0.2.0')
  assert.equal(submission.operation, 'media.frame')
  assert.equal(submission.idempotencyKey, pending.intentKey)
  assert.equal(submission.assetVersionId, uploaded.version.versionId)
  assert.deepEqual(submission.selection, pending.selection)
  assert.deepEqual(submission.output, { format: 'png', sizing: { mode: 'source' } })
  const transfer = submission.transfer as {
    readGrants: Record<string, unknown>[]
    writeGrant: Record<string, unknown>
  }
  assert.equal(transfer.readGrants.length, 1)
  const readGrant = transfer.readGrants[0]!
  assert.equal(readGrant.role, 'source')
  assert.equal(readGrant.sha256, uploaded.sha256)
  assert.equal(readGrant.byteSize, 64)
  assert.equal(readGrant.objectVersion, uploaded.version.versionId)
  assert.match(String(readGrant.url), /^https:\/\//u)
  assert.equal(transfer.writeGrant.contentType, 'image/png')
  assert.equal(transfer.writeGrant.maxBytes, 32 * 1024 * 1024)
  assert.match(String(transfer.writeGrant.url), /^http:\/\/(?:127\.0\.0\.1|localhost)(?::\d+)?\//u)
  const context = submission.context as Record<string, unknown>
  assert.equal(context.clientId, 'client-synthetic')
  assert.equal(context.environment, 'test')
  assert.equal(context.tenantId, 'tenant-synthetic')
  assert.equal(context.namespace, sc.group.namespace)
  assert.equal(context.actorId, sc.group.account.userId)
}

async function verifyCoreReadyFrame(
  h: RemakeHarness,
  sc: RemakeScenario,
  input: CoreFrameInput,
): Promise<RemakeFrameView> {
  const { uploaded, reference, pending } = input
  const executionId = pending.executionId!
  const completed = h.simulator.complete(executionId)
  assert.equal(completed.status, 'succeeded')
  const reconciled = await h.reconcileFrame(sc, reference.id, pending.id)
  assert.equal(reconciled.status, 200, reconciled.text)
  assertNoRemakeLeaks(reconciled)
  const ready = frameOf(reconciled, 200)
  assert.equal(ready.status, 'ready')
  assert.equal(ready.taskStatus, 'succeeded')
  assert.equal(ready.error, null)
  assert.ok(ready.verifiedAt !== null)
  assert.ok(ready.basis !== null)
  const basis = ready.basis!
  assert.equal(basis.sourceVersionId, uploaded.version.versionId)
  assert.equal(basis.sourceObjectVersion, uploaded.version.versionId)
  assert.equal(basis.sourceSha256, uploaded.sha256)
  assert.equal(basis.sourceByteSize, 64)
  assert.equal(basis.sourceWidth, 1920)
  assert.equal(basis.sourceHeight, 1080)
  assert.equal(basis.requestedSeconds, '1/3')
  assert.equal(basis.pointSeconds, '1/3')
  assert.equal(basis.durationSeconds, '1')
  assert.equal(basis.frameDurationSeconds, '1/30')
  assert.deepEqual(basis.selection, pending.selection)
  assert.deepEqual(basis.actual, { pts: 30000, timeBaseNumerator: 1, timeBaseDenominator: 90000 })
  assert.equal(basis.actualSeconds, '1/3')
  assert.equal(basis.output.contentType, 'image/png')
  assert.match(basis.output.objectVersion, /^av_/u)
  assert.ok(
    h.platform.requests.some(
      (entry) =>
        entry.method === 'POST' && /^\/v1\/storage\/write-grants\/[^/]+\/complete$/u.test(entry.pathname),
    ),
  )
  assert.equal(basis.output.width, 1920)
  assert.equal(basis.output.height, 1080)
  assert.equal(basis.output.byteSize, 128)
  assert.match(basis.output.sha256, /^[0-9a-f]{64}$/u)
  const taskPath = `/v1/workbench/workspaces/${sc.group.workspaceId}/workbenches/${sc.group.workbench}/projects/${sc.project.id}/tasks/${encodeURIComponent(pending.taskId)}`
  const taskResponse = await createApiClient(h.base).request(taskPath, {
    cookie: sc.group.account.cookie,
  })
  assert.equal(taskResponse.status, 200, taskResponse.text)
  const task = (taskResponse.body as { task?: { output?: { objectVersion?: string } } }).task
  assert.equal(task?.output?.objectVersion, basis.output.objectVersion)
  return ready
}

async function verifyCoreReplayAndRestart(
  h: RemakeHarness,
  sc: RemakeScenario,
  input: CoreReplayInput,
): Promise<void> {
  const { reference, pending, ready } = input
  const replayFrame = await h.createFrame(sc, reference.id, {
    timeSeconds: '1/3',
    requestKey: 'core-frame-1',
  })
  assert.equal(replayFrame.status, 200)
  assert.equal((replayFrame.body as { replayed?: boolean }).replayed, true)
  assert.equal(frameOf(replayFrame, 200).id, pending.id)
  assert.equal(frameSubmissions(h).length, 1)

  const conflict = await h.createFrame(sc, reference.id, {
    timeSeconds: '0.5',
    requestKey: 'core-frame-1',
  })
  assert.equal(conflict.status, 409, conflict.text)
  assert.equal((conflict.body as { code?: string }).code, 'REMAKE_REQUEST_CONFLICT')
  assert.equal(framesOf(await h.listFrames(sc, reference.id)).length, 1)

  const framesList = await h.listFrames(sc, reference.id)
  assert.equal(framesList.status, 200)
  assert.equal(framesOf(framesList).length, 1)
  assertNoRemakeLeaks(framesList)
  const got = await h.getFrame(sc, reference.id, pending.id)
  assert.equal(got.status, 200)
  assert.deepEqual(frameOf(got, 200), ready)
  assertNoRemakeLeaks(got)

  const terminalReconcile = await h.reconcileFrame(sc, reference.id, pending.id)
  assert.equal(terminalReconcile.status, 200)
  assert.deepEqual(frameOf(terminalReconcile, 200), ready)

  await h.restart()
  const afterRestartRef = await h.getReference(sc, reference.id)
  assert.deepEqual(referenceOf(afterRestartRef, 200), reference)
  const afterRestartFrame = await h.getFrame(sc, reference.id, pending.id)
  assert.deepEqual(frameOf(afterRestartFrame, 200), ready)
  assert.equal(referencesOf(await h.listReferences(sc)).length, 1)
  assert.equal(framesOf(await h.listFrames(sc, reference.id)).length, 1)
}

export async function runCoreFlow(h: RemakeHarness): Promise<void> {
  const sc = await h.scenario('core', 'ic')
  const { uploaded, reference } = await importCoreReference(h, sc)
  await verifyCoreReferenceQueries(h, sc, uploaded, reference)
  const pending = await createPendingCoreFrame(h, sc, reference)
  verifyCoreFrameSubmission(h, sc, { uploaded, pending })
  const ready = await verifyCoreReadyFrame(h, sc, { uploaded, reference, pending })
  await verifyCoreReplayAndRestart(h, sc, { reference, pending, ready })
}
