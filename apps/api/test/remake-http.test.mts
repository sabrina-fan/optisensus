import assert from 'node:assert/strict'
import { after, before, test } from 'node:test'
import {
  assertNoRemakeLeaks,
  frameOf,
  framesOf,
  referenceOf,
  startRemakeHarness,
  type RemakeHarness,
} from './support/remake-http-harness.mts'
import { runCoreFlow } from './support/remake-http-core-flow.mts'
import { frameSubmissions, importFreshReference } from './support/remake-http-flow-helpers.mts'
import { runLockFlow } from './support/remake-http-lock-flow.mts'
import { runOutputRejectionFlow, runRotatedFlow } from './support/remake-http-output-flow.mts'
import { runPermissionFlow } from './support/remake-http-permission-flow.mts'
import { runSourceFlow } from './support/remake-http-source-flow.mts'

let h: RemakeHarness

before(async () => {
  h = await startRemakeHarness()
})

after(async () => {
  await h?.close()
})

test('仅开通无限画布即可导入合成参考片、锁定时点取帧并生成依据，重启后保持', async () => {
  await runCoreFlow(h)
})

test('源版本锁定在素材版本切换后仍使用旧版本取帧，旧版本下架后拒绝新取帧', async () => {
  await runLockFlow(h)
})

test('拒绝越界或格式错误的时间点，合法小数时间可按请求键重放', async () => {
  const sc = await h.scenario('time', 'ic')
  const uploaded = await h.uploadVideo(sc, { seed: 21 })
  const reference = referenceOf(
    await h.importReference(sc, { assetId: uploaded.asset.id, versionId: uploaded.version.versionId }),
    201,
  )
  const submissionsBefore = frameSubmissions(h).length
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
  assert.equal(frameSubmissions(h).length, submissionsBefore)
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
  await runSourceFlow(h)
})

test('异常取帧输出被拒绝且不生成依据，终态不被后续核对覆盖', async () => {
  await runOutputRejectionFlow(h)
})

test('取帧任务失败、取消与未完成不生成依据，完成后才生成', async () => {
  const sc = await h.scenario('tasks', 'ic')
  const { uploaded, reference } = await importFreshReference(h, sc, 81)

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
  await runRotatedFlow(h)
})

test('权限与项目隔离：只读成员可读不可写，跨项目与跨工作台不可访问', async () => {
  await runPermissionFlow(h)
})
