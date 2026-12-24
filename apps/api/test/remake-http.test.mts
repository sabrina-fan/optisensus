import assert from 'node:assert/strict'
import { createHash } from 'node:crypto'
import { after, before, test } from 'node:test'
import { syntheticPng } from './support/assets-http-flow.mts'
import {
  acceptInvitation,
  createActiveAccount,
  grantEntitlement,
  inviteMember,
} from './support/permissions-http-flow.mts'
import { createNamedProject } from './support/projects-http-flow.mts'
import {
  assertNoRemakeLeaks,
  frameOf,
  framesOf,
  referenceOf,
  referencesOf,
  startRemakeHarness,
  syntheticVideo,
  type RemakeFrameView,
  type RemakeHarness,
} from './support/remake-http-harness.mts'

let h: RemakeHarness

before(async () => {
  h = await startRemakeHarness()
})

after(async () => {
  await h?.close()
})

function probeRequests() {
  return h.simulator.requests.filter((entry) => entry.path === '/v3/media/probe')
}

function frameSubmissions() {
  return h.simulator.requests.filter((entry) => entry.path === '/v2/media/frame-jobs')
}

test('仅开通无限画布即可导入合成参考片、锁定时点取帧并生成依据，重启后保持', async () => {
  const sc = await h.scenario('core', 'ic')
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
  assert.equal(probeRequests().length, 1)
  const probeRequest = probeRequests()[0]!.body as Record<string, unknown>
  assert.equal(probeRequest.contractVersion, '0.3.0')
  assert.equal(probeRequest.assetVersionId, uploaded.version.versionId)
  const probeSource = probeRequest.source as Record<string, unknown>
  assert.equal(probeSource.role, 'source')
  assert.equal(probeSource.sha256, uploaded.sha256)
  assert.equal(probeSource.byteSize, 64)
  assert.equal(probeSource.objectVersion, uploaded.version.versionId)
  assert.match(String(probeSource.url), /^https:\/\//u)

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
  assert.equal(probeRequests().length, 1)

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
  assert.equal(frameSubmissions().length, 1)
  const submission = frameSubmissions()[0]!.body as Record<string, unknown>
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
  assert.match(String(transfer.writeGrant.url), /^https:\/\//u)
  const context = submission.context as Record<string, unknown>
  assert.equal(context.clientId, 'client-synthetic')
  assert.equal(context.environment, 'test')
  assert.equal(context.tenantId, 'tenant-synthetic')
  assert.equal(context.namespace, sc.group.namespace)
  assert.equal(context.actorId, sc.group.account.userId)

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
  assert.equal(basis.output.objectVersion, `out-${executionId}`)
  assert.equal(basis.output.width, 1920)
  assert.equal(basis.output.height, 1080)
  assert.equal(basis.output.byteSize, 128)
  assert.match(basis.output.sha256, /^[0-9a-f]{64}$/u)

  const replayFrame = await h.createFrame(sc, reference.id, {
    timeSeconds: '1/3',
    requestKey: 'core-frame-1',
  })
  assert.equal(replayFrame.status, 200)
  assert.equal((replayFrame.body as { replayed?: boolean }).replayed, true)
  assert.equal(frameOf(replayFrame, 200).id, pending.id)
  assert.equal(frameSubmissions().length, 1)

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
})

function frameOutput(
  frame: RemakeFrameView,
  sourceVersionId: string,
  overrides: Record<string, unknown> = {},
  omit: readonly string[] = [],
): Record<string, unknown> {
  const selection = frame.selection as {
    point: { pts: number; timeBaseNumerator: number; timeBaseDenominator: number }
  }
  const output: Record<string, unknown> = {
    byteSize: 128,
    sha256: createHash('sha256').update(`${frame.executionId}:${frame.intentKey}`).digest('hex'),
    contentType: 'image/png',
    actual: selection.point,
    sourceObjectVersion: sourceVersionId,
    objectVersion: `out-${frame.executionId}`,
    width: 1920,
    height: 1080,
    ...overrides,
  }
  for (const key of omit) delete output[key]
  return output
}

async function importFreshReference(sc: Awaited<ReturnType<RemakeHarness['scenario']>>, seed: number) {
  const uploaded = await h.uploadVideo(sc, { seed })
  const imported = await h.importReference(sc, {
    assetId: uploaded.asset.id,
    versionId: uploaded.version.versionId,
  })
  return { uploaded, reference: referenceOf(imported, 201) }
}

test('源版本锁定在素材版本切换后仍使用旧版本取帧，旧版本下架后拒绝新取帧', async () => {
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

  const created1 = await h.createFrame(sc, ref1.id, { timeSeconds: '0.5', requestKey: 'lock-v1' })
  assert.equal(created1.status, 201, created1.text)
  const pending1 = frameOf(created1, 201)
  const submission1 = frameSubmissions().at(-1)!.body as Record<string, unknown>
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

  const ref2 = referenceOf(
    await h.importReference(sc, { assetId: v1.asset.id, versionId: v2.version.versionId }),
    201,
  )
  assert.notEqual(ref2.id, ref1.id)
  assert.equal(ref2.sourceVersionId, v2.version.versionId)
  const created2 = await h.createFrame(sc, ref2.id, { timeSeconds: '0.5', requestKey: 'lock-v2' })
  assert.equal(created2.status, 201, created2.text)
  const pending2 = frameOf(created2, 201)
  const submission2 = frameSubmissions().at(-1)!.body as Record<string, unknown>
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

  const submissionsBefore = frameSubmissions().length
  assert.equal(h.platform.markPendingDelete(v1.version.versionId), true)
  const blocked = await h.createFrame(sc, ref1.id, { timeSeconds: '0.25', requestKey: 'lock-v1-gone' })
  assert.equal(blocked.status, 409, blocked.text)
  assert.equal((blocked.body as { code?: string }).code, 'REMAKE_SOURCE_UNAVAILABLE')
  assertNoRemakeLeaks(blocked)
  assert.equal(frameSubmissions().length, submissionsBefore)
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
})

test('拒绝越界或格式错误的时间点，合法小数时间可按请求键重放', async () => {
  const sc = await h.scenario('time', 'ic')
  const uploaded = await h.uploadVideo(sc, { seed: 21 })
  const reference = referenceOf(
    await h.importReference(sc, { assetId: uploaded.asset.id, versionId: uploaded.version.versionId }),
    201,
  )
  const submissionsBefore = frameSubmissions().length
  for (const [body, status, code] of [
    [{ timeSeconds: '-1' }, 422, 'REMAKE_TIME_OUT_OF_RANGE'],
    [{ timeSeconds: '1' }, 422, 'REMAKE_TIME_OUT_OF_RANGE'],
    [{ timeSeconds: '2' }, 422, 'REMAKE_TIME_OUT_OF_RANGE'],
    [{ timeSeconds: 'abc' }, 400, 'INVALID_INPUT'],
    [{ timeSeconds: '1/0' }, 400, 'REMAKE_TIME_INVALID'],
    [{}, 400, 'INVALID_INPUT'],
    [{ timeSeconds: null }, 400, 'INVALID_INPUT'],
    [{ timeSeconds: '0.25', requestKey: 'bad key!' }, 400, 'INVALID_INPUT'],
    [{ timeSeconds: '0.25', ownerNamespace: 'ns_x' }, 400, 'INVALID_INPUT'],
  ] as const) {
    const response = await h.createFrame(sc, reference.id, body)
    assert.equal(response.status, status, `${JSON.stringify(body)} -> ${response.text}`)
    assert.equal((response.body as { code?: string }).code, code, JSON.stringify(body))
    assertNoRemakeLeaks(response)
  }
  assert.equal(frameSubmissions().length, submissionsBefore)
  assert.equal(framesOf(await h.listFrames(sc, reference.id)).length, 0)

  const created = await h.createFrame(sc, reference.id, {
    timeSeconds: 0.25,
    requestKey: 'time-num',
  })
  assert.equal(created.status, 201, created.text)
  const pending = frameOf(created, 201)
  assert.equal(pending.requestedSeconds, '1/4')
  assert.equal(pending.pointSeconds, '1/4')
  assert.equal(pending.durationSeconds, '1')
  assert.deepEqual(pending.selection, {
    strategy: 'timestamp',
    point: { pts: 22500, timeBaseNumerator: 1, timeBaseDenominator: 90000 },
  })
  h.simulator.complete(pending.executionId!)
  const ready = frameOf(await h.reconcileFrame(sc, reference.id, pending.id), 200)
  assert.equal(ready.status, 'ready')
  assert.equal(ready.basis?.actualSeconds, '1/4')
  assert.equal(ready.basis?.actual.pts, 22500)
})

test('异常参考片源拒绝建立依据且不落库、不创建取帧任务', async () => {
  const sc = await h.scenario('sources', 'ic')
  const probesBeforeNonVideo = probeRequests().length
  const png = await h.uploadVideo(sc, {
    bytes: syntheticPng(3),
    fileName: '封面.png',
    contentType: 'image/png',
  })
  const nonVideo = await h.importReference(sc, {
    assetId: png.asset.id,
    versionId: png.version.versionId,
  })
  assert.equal(nonVideo.status, 422, nonVideo.text)
  assert.equal((nonVideo.body as { code?: string }).code, 'REMAKE_SOURCE_NOT_VIDEO')
  assert.equal(probeRequests().length, probesBeforeNonVideo)
  assertNoRemakeLeaks(nonVideo)

  const video = await h.uploadVideo(sc, { seed: 31 })
  const missing = await h.importReference(sc, {
    assetId: video.asset.id,
    versionId: 'av_missing',
  })
  assert.equal(missing.status, 404, missing.text)
  assert.equal((missing.body as { code?: string }).code, 'REMAKE_SOURCE_NOT_FOUND')

  for (const body of [
    { assetId: video.asset.id },
    { assetId: video.asset.id, versionId: video.version.versionId, ownerNamespace: 'ns_x' },
    { assetId: video.asset.id, versionId: video.version.versionId, extra: 1 },
  ]) {
    const malformed = await h.importReference(sc, body)
    assert.equal(malformed.status, 400, malformed.text)
    assert.equal((malformed.body as { code?: string }).code, 'INVALID_INPUT')
    assertNoRemakeLeaks(malformed)
  }

  const pendingDelete = await h.uploadVideo(sc, { seed: 32 })
  assert.equal(h.platform.markPendingDelete(pendingDelete.version.versionId), true)
  const unavailable = await h.importReference(sc, {
    assetId: pendingDelete.asset.id,
    versionId: pendingDelete.version.versionId,
  })
  assert.equal(unavailable.status, 409, unavailable.text)
  assert.equal((unavailable.body as { code?: string }).code, 'REMAKE_SOURCE_UNAVAILABLE')

  const probeCases: {
    label: string
    status: number
    code: string
    setup: () => void
  }[] = [
    {
      label: '探针拒绝',
      status: 422,
      code: 'REMAKE_SOURCE_PROBE_REJECTED',
      setup: () => h.simulator.failNextProbe(422, 'UNSUPPORTED_MEDIA', false),
    },
    {
      label: '探针不可用',
      status: 503,
      code: 'REMAKE_PROBE_UNAVAILABLE',
      setup: () => h.simulator.failNextProbe(503, 'UNAVAILABLE', true),
    },
    {
      label: '结束位置未确认',
      status: 422,
      code: 'REMAKE_SOURCE_INDETERMINATE',
      setup: () => h.simulator.setProbeOverride({ endConfirmed: false, endReason: 'eof_not_reached' }),
    },
    {
      label: '展示尺寸与编码尺寸不一致',
      status: 422,
      code: 'REMAKE_SOURCE_PROBE_INVALID',
      setup: () => h.simulator.setProbeOverride({ codedWidth: 1280 }),
    },
    {
      label: '旋转方向无效',
      status: 422,
      code: 'REMAKE_SOURCE_PROBE_INVALID',
      setup: () => h.simulator.setProbeOverride({ rotation: 45 }),
    },
    {
      label: '探针版本不一致',
      status: 422,
      code: 'REMAKE_SOURCE_PROBE_MISMATCH',
      setup: () => h.simulator.setProbeOverride({ assetVersionId: 'av_other' }),
    },
    {
      label: '探针对象版本不一致',
      status: 422,
      code: 'REMAKE_SOURCE_PROBE_MISMATCH',
      setup: () => h.simulator.setProbeOverride({ sourceObjectVersion: 'av_other' }),
    },
    {
      label: '探针额外字段',
      status: 422,
      code: 'REMAKE_SOURCE_PROBE_INVALID',
      setup: () => h.simulator.setProbeOverride((base) => ({ ...base, unexpected: true })),
    },
    {
      label: '探针缺字段',
      status: 422,
      code: 'REMAKE_SOURCE_PROBE_INVALID',
      setup: () =>
        h.simulator.setProbeOverride((base) => {
          const rest = { ...base }
          delete rest.codedHeight
          return rest
        }),
    },
    {
      label: '探针音频标记非法',
      status: 422,
      code: 'REMAKE_SOURCE_PROBE_INVALID',
      setup: () => h.simulator.setProbeOverride({ hasAudio: 'yes' }),
    },
  ]
  const submissionsBefore = frameSubmissions().length
  const probesBefore = probeRequests().length
  for (const [index, entry] of probeCases.entries()) {
    const source = await h.uploadVideo(sc, { seed: 40 + index })
    entry.setup()
    const rejected = await h.importReference(sc, {
      assetId: source.asset.id,
      versionId: source.version.versionId,
    })
    h.simulator.setProbeOverride(undefined)
    assert.equal(rejected.status, entry.status, `${entry.label} -> ${rejected.text}`)
    assert.equal((rejected.body as { code?: string }).code, entry.code, entry.label)
    assertNoRemakeLeaks(rejected)
    assert.equal(referencesOf(await h.listReferences(sc)).length, 0, entry.label)
  }
  assert.ok(probeRequests().length > probesBefore)
  assert.equal(frameSubmissions().length, submissionsBefore)

  const healthy = await h.uploadVideo(sc, { seed: 60 })
  const good = await h.importReference(sc, {
    assetId: healthy.asset.id,
    versionId: healthy.version.versionId,
  })
  assert.equal(good.status, 201, good.text)
  assert.equal(referencesOf(await h.listReferences(sc)).length, 1)
})

test('异常取帧输出被拒绝且不生成依据，终态不被后续核对覆盖', async () => {
  const sc = await h.scenario('outputs', 'ic')
  const { uploaded, reference } = await importFreshReference(sc, 71)

  const expectRejected = async (
    requestKey: string,
    overrides: Record<string, unknown>,
    expectedReason: string,
    omit: readonly string[] = [],
  ): Promise<void> => {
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
    assert.equal(rejected.error?.reason, expectedReason, requestKey)
    assert.equal(rejected.verifiedAt, null)
    const again = frameOf(await h.reconcileFrame(sc, reference.id, pending.id), 200)
    assert.deepEqual(again, rejected)
    const fetched = frameOf(await h.getFrame(sc, reference.id, pending.id), 200)
    assert.deepEqual(fetched, rejected)
  }

  await expectRejected('bad-source', { sourceObjectVersion: 'av_other' }, 'source_object_version_mismatch')
  await expectRejected('bad-dims', { width: 1280, height: 720 }, 'output_dimensions_mismatch')
  await expectRejected('bad-mime', { contentType: 'image/jpeg' }, 'content_type_mismatch')
  await expectRejected('bad-sha', { sha256: 'abc' }, 'sha256_invalid')
  await expectRejected('too-large', { byteSize: 32 * 1024 * 1024 + 1 }, 'byte_size_invalid')
  await expectRejected('zero-bytes', { byteSize: 0 }, 'byte_size_invalid')
  await expectRejected('extra-field', { extra: true }, 'output_fields_invalid')
  await expectRejected('missing-height', {}, 'output_fields_invalid', ['height'])
  await expectRejected('missing-actual', {}, 'output_fields_invalid', ['actual'])
  await expectRejected('bad-actual', { actual: { pts: 9000 } }, 'actual_invalid')
  await expectRejected('empty-object', { objectVersion: '' }, 'object_version_missing')
  await expectRejected('long-object', { objectVersion: 'v'.repeat(257) }, 'object_version_invalid')
  await expectRejected(
    'after-requested',
    { actual: { pts: 9001, timeBaseNumerator: 1, timeBaseDenominator: 90000 } },
    'actual_after_requested',
  )
  await expectRejected(
    'boundary-exact',
    { actual: { pts: 6000, timeBaseNumerator: 1, timeBaseDenominator: 90000 } },
    'actual_frame_not_covering_point',
  )
  await expectRejected(
    'negative-actual',
    { actual: { pts: -1, timeBaseNumerator: 1, timeBaseDenominator: 90000 } },
    'actual_negative',
  )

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
})

test('取帧任务失败、取消与未完成不生成依据，完成后才生成', async () => {
  const sc = await h.scenario('tasks', 'ic')
  const { uploaded, reference } = await importFreshReference(sc, 81)

  const failedCreated = await h.createFrame(sc, reference.id, {
    timeSeconds: '0.1',
    requestKey: 'task-failed',
  })
  assert.equal(failedCreated.status, 201, failedCreated.text)
  const failedPending = frameOf(failedCreated, 201)
  h.simulator.fail(failedPending.executionId!, 'INVALID_MEDIA', false)
  const failedFrame = frameOf(await h.reconcileFrame(sc, reference.id, failedPending.id), 200)
  assert.equal(failedFrame.status, 'rejected')
  assert.equal(failedFrame.taskStatus, 'failed')
  assert.equal(failedFrame.error?.code, 'REMAKE_FRAME_TASK_FAILED')
  assert.equal(failedFrame.error?.reason, 'failed')
  assert.equal(failedFrame.basis, null)
  assert.equal(failedFrame.verifiedAt, null)
  const failedAgain = frameOf(await h.reconcileFrame(sc, reference.id, failedPending.id), 200)
  assert.deepEqual(failedAgain, failedFrame)

  const cancelledCreated = await h.createFrame(sc, reference.id, {
    timeSeconds: '0.1',
    requestKey: 'task-cancelled',
  })
  assert.equal(cancelledCreated.status, 201, cancelledCreated.text)
  const cancelledPending = frameOf(cancelledCreated, 201)
  h.simulator.cancel(cancelledPending.executionId!)
  const cancelledFrame = frameOf(await h.reconcileFrame(sc, reference.id, cancelledPending.id), 200)
  assert.equal(cancelledFrame.status, 'rejected')
  assert.equal(cancelledFrame.taskStatus, 'cancelled')
  assert.equal(cancelledFrame.error?.code, 'REMAKE_FRAME_TASK_FAILED')
  assert.equal(cancelledFrame.error?.reason, 'cancelled')
  assert.equal(cancelledFrame.basis, null)

  const pendingCreated = await h.createFrame(sc, reference.id, {
    timeSeconds: '0.1',
    requestKey: 'task-pending',
  })
  assert.equal(pendingCreated.status, 201, pendingCreated.text)
  const pending = frameOf(pendingCreated, 201)
  assert.equal(pending.status, 'pending')
  const reconciledPending = await h.reconcileFrame(sc, reference.id, pending.id)
  assert.equal(reconciledPending.status, 200, reconciledPending.text)
  const stillPending = frameOf(reconciledPending, 200)
  assert.equal(stillPending.status, 'pending')
  assert.equal(stillPending.basis, null)
  assert.equal(stillPending.error, null)
  assert.equal(stillPending.verifiedAt, null)
  assert.equal(stillPending.executionId, pending.executionId)
  h.simulator.complete(pending.executionId!)
  const finished = frameOf(await h.reconcileFrame(sc, reference.id, pending.id), 200)
  assert.equal(finished.status, 'ready')
  assert.equal(finished.basis?.sourceVersionId, uploaded.version.versionId)
  assert.equal(finished.basis?.actualSeconds, '1/10')
})

test('旋转参考片按显示尺寸校验取帧输出', async () => {
  const sc = await h.scenario('rotated', 'ic')
  const uploaded = await h.uploadVideo(sc, { seed: 91 })
  h.simulator.setProbeOverride({
    width: 1080,
    height: 1920,
    codedWidth: 1920,
    codedHeight: 1080,
    rotation: 90,
  })
  let reference
  try {
    reference = referenceOf(
      await h.importReference(sc, {
        assetId: uploaded.asset.id,
        versionId: uploaded.version.versionId,
      }),
      201,
    )
  } finally {
    h.simulator.setProbeOverride(undefined)
  }
  assert.equal(reference.probe.width, 1080)
  assert.equal(reference.probe.height, 1920)
  assert.equal(reference.probe.rotation, 90)
  assert.equal(reference.durationSeconds, '1')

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
})

test('权限与项目隔离：只读成员可读不可写，跨项目与跨工作台不可访问', async () => {
  const sc = await h.scenario('perm', 'ic')
  const { uploaded, reference } = await importFreshReference(sc, 101)
  const created = await h.createFrame(sc, reference.id, {
    timeSeconds: '0.5',
    requestKey: 'perm-frame',
  })
  assert.equal(created.status, 201, created.text)
  const pending = frameOf(created, 201)
  h.simulator.complete(pending.executionId!)
  const ready = frameOf(await h.reconcileFrame(sc, reference.id, pending.id), 200)
  assert.equal(ready.status, 'ready')

  const ctx = h.context()
  const viewer = await createActiveAccount(ctx, 'remake-viewer@example.test', '复刻只读成员')
  const invitationId = await inviteMember(
    ctx,
    sc.group.account.cookie,
    sc.group.workspaceId,
    viewer.email,
    'viewer',
  )
  await acceptInvitation(ctx, viewer.cookie, invitationId)
  const viewerList = await h.listReferences(sc, { cookie: viewer.cookie })
  assert.equal(viewerList.status, 200, viewerList.text)
  assert.equal(referencesOf(viewerList).length, 1)
  const viewerGet = await h.getReference(sc, reference.id, { cookie: viewer.cookie })
  assert.equal(referenceOf(viewerGet, 200).id, reference.id)
  const viewerFrames = await h.listFrames(sc, reference.id)
  assert.equal(viewerFrames.status, 200)
  for (const attempt of [
    await h.importReference(
      sc,
      { assetId: uploaded.asset.id, versionId: uploaded.version.versionId },
      { cookie: viewer.cookie },
    ),
    await h.createFrame(
      sc,
      reference.id,
      { timeSeconds: '0.5', requestKey: 'viewer-write' },
      { cookie: viewer.cookie },
    ),
    await h.reconcileFrame(sc, reference.id, pending.id, { cookie: viewer.cookie }),
  ]) {
    assert.equal(attempt.status, 403, attempt.text)
    assert.equal((attempt.body as { code?: string }).code, 'ROLE_FORBIDDEN')
    assertNoRemakeLeaks(attempt)
  }

  const otherProject = await createNamedProject(ctx, sc.group, '另一复刻项目')
  const otherList = await h.request(sc, '', { projectId: otherProject.id })
  assert.equal(otherList.status, 200)
  assert.equal(referencesOf(otherList).length, 0)
  for (const attempt of [
    await h.getReference(sc, reference.id, { projectId: otherProject.id }),
    await h.createFrame(
      sc,
      reference.id,
      { timeSeconds: '0.5', requestKey: 'cross-project' },
      { projectId: otherProject.id },
    ),
    await h.reconcileFrame(sc, reference.id, pending.id, { projectId: otherProject.id }),
    await h.getFrame(sc, reference.id, pending.id, { projectId: otherProject.id }),
  ]) {
    assert.equal(attempt.status, 404, attempt.text)
    assert.equal((attempt.body as { code?: string }).code, 'REMAKE_REFERENCE_NOT_FOUND')
    assertNoRemakeLeaks(attempt)
  }

  const other = await h.scenario('other', 'ic')
  assert.equal(referencesOf(await h.listReferences(other)).length, 0)
  const foreign = await h.getReference(other, reference.id)
  assert.equal(foreign.status, 404)
  assert.equal((foreign.body as { code?: string }).code, 'REMAKE_REFERENCE_NOT_FOUND')
  assertNoRemakeLeaks(foreign)

  const icOnlyCy = await h.request(sc, '', { workbench: 'cy' })
  assert.equal(icOnlyCy.status, 403, icOnlyCy.text)
  assert.equal((icOnlyCy.body as { code?: string }).code, 'WORKBENCH_FORBIDDEN')

  const cyNamespace = await grantEntitlement(ctx, sc.group.account.cookie, sc.group.workspaceId, 'cy')
  assert.match(cyNamespace, /^ns_[a-f0-9]{32}$/u)
  const cyProject = await createNamedProject(ctx, { ...sc.group, workbench: 'cy' }, 'CY 工作台项目')
  const cyRoute = await h.request(sc, '', { workbench: 'cy', projectId: cyProject.id })
  assert.equal(cyRoute.status, 403, cyRoute.text)
  assert.equal((cyRoute.body as { code?: string }).code, 'REMAKE_WORKBENCH_FORBIDDEN')
  assertNoRemakeLeaks(cyRoute)
  const icStill = await h.listReferences(sc)
  assert.equal(icStill.status, 200)
  assert.equal(referencesOf(icStill).length, 1)

  for (const path of ['/rr_missing', '/bad%20id']) {
    const missing = await h.request(sc, path)
    assert.equal(missing.status, 404, missing.text)
    assert.equal((missing.body as { code?: string }).code, 'REMAKE_REFERENCE_NOT_FOUND')
    assertNoRemakeLeaks(missing)
  }
  const missingFrame = await h.getFrame(sc, reference.id, 'rfb_missing')
  assert.equal(missingFrame.status, 404)
  assert.equal((missingFrame.body as { code?: string }).code, 'REMAKE_FRAME_NOT_FOUND')
  const missingReconcile = await h.reconcileFrame(sc, reference.id, 'rfb_missing')
  assert.equal(missingReconcile.status, 404)
  assert.equal((missingReconcile.body as { code?: string }).code, 'REMAKE_FRAME_NOT_FOUND')
})
