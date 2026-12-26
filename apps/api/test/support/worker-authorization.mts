import assert from 'node:assert/strict'
import { setTaskCancelRequested } from '../../../../infrastructure/database/support/worker-probe.mts'
import { MP003_PATHS, type FrameRequestV2 } from '../../src/mp-003-contract.ts'
import type { SimulatedExecution, SimulatorRequestLog } from './mp-003-simulator-types.mts'
import { taskOf, pngBoxBody, futureIso, type TaskHarness, type TaskEvent } from './tasks-http-harness.mts'

export function assertRenewalGrants(
  requests: readonly SimulatorRequestLog[],
  execution: SimulatedExecution,
  renewEvents: readonly TaskEvent[],
) {
  assert.deepEqual(
    renewEvents
      .filter((event) => event.type === 'task.authorization_renewed')
      .map((event) => event.payload.authorizationExpiresAt),
    [execution.authorizationExpiresAt],
  )

  const path = MP003_PATHS.renew(execution.executionId)
  const renewals = requests.filter((request) => request.method === 'POST' && request.path === path)
  assert.equal(renewals.length, 1)
  const { transfer } = renewals[0]!.body as Pick<FrameRequestV2, 'transfer'>
  const original = execution.request.transfer
  const read = transfer.readGrants[0]
  const write = transfer.writeGrant
  assert.ok(read.url && read.url !== original.readGrants[0]!.url)
  assert.ok(write.url && write.url !== original.writeGrant.url)
  assert.equal(read.expiresAt, execution.authorizationExpiresAt)
  assert.ok(Number.isFinite(Date.parse(write.expiresAt)))
  assert.equal(read.objectVersion, original.readGrants[0]!.objectVersion)
  assert.equal(read.sha256, original.readGrants[0]!.sha256)
  assert.equal(read.byteSize, original.readGrants[0]!.byteSize)
  assert.equal(write.contentType, original.writeGrant.contentType)
  assert.equal(write.maxBytes, original.writeGrant.maxBytes)
}

export async function overlappingRenewal(
  h: TaskHarness,
  change: 'newer' | 'progress' | 'terminal' | 'cancel',
) {
  const sc = await h.scenario('ic')
  const body = pngBoxBody('auth-overlap-' + change)
  const { id } = taskOf(await h.createTask(sc, body), 201)
  const task = taskOf(await h.postAction(sc, id, 'reconcile'), 200)
  const executionId = task.executionId
  assert.ok(executionId)
  const renew = (expiry: string) => h.postAction(sc, id, 'authorization', { authorizationExpiresAt: expiry })
  const early = futureIso(600000)
  const latest = futureIso(900000)
  const held = new Promise<() => void>((resolve) => {
    h.simulator.faults.holdNextRenewReceipt = resolve
  })
  const pending = renew(early)
  const send = await Promise.race([held, pending.then((r) => assert.fail('续签未挂起 ' + r.status))])
  try {
    if (change === 'newer')
      assert.equal(taskOf(await renew(latest), 200).source.authorizationExpiresAt, latest)
    else if (change === 'cancel') await setTaskCancelRequested(h.adminUrl, id)
    else {
      if (change === 'progress') h.simulator.progress(executionId, 45)
      else h.simulator.complete(executionId)
      taskOf(await h.postAction(sc, id, 'reconcile'), 200)
    }
  } finally {
    send()
  }
  const response = await pending
  const after = taskOf(await h.getTask(sc, id), 200)
  if (change === 'progress') {
    assert.equal(taskOf(response, 200).source.authorizationExpiresAt, early)
    assert.equal(after.progress, 45)
  } else {
    assert.equal(response.status, 409)
    assert.equal((response.body as { code: string }).code, 'AUTHORIZATION_CONFLICT')
    assert.equal(
      after.source.authorizationExpiresAt,
      change === 'newer' ? latest : task.source.authorizationExpiresAt,
    )
    if (change === 'terminal') assert.equal(after.status, 'succeeded')
  }
  const events = await h.events(sc, id)
  assert.equal(
    events.filter((e) => e.type === 'task.authorization_renewed').length,
    change === 'newer' || change === 'progress' ? 1 : 0,
  )
  assert.equal(h.simulator.submissionsFor(body.intentKey).length, 1)
}

export async function failedRenewal(h: TaskHarness) {
  const sc = await h.scenario('ic')
  const body = pngBoxBody('auth-remote-terminal')
  const { id } = taskOf(await h.createTask(sc, body), 201)
  const task = taskOf(await h.postAction(sc, id, 'reconcile'), 200)
  assert.ok(task.executionId)
  h.simulator.complete(task.executionId)
  const response = await h.postAction(sc, id, 'authorization', { authorizationExpiresAt: futureIso(600000) })
  assert.equal(response.status, 409)
  const after = taskOf(await h.getTask(sc, id), 200)
  assert.equal(after.source.authorizationExpiresAt, task.source.authorizationExpiresAt)
  const events = await h.events(sc, id)
  assert.equal(events.filter((e) => e.type === 'task.authorization_renew_failed').length, 1)
  assert.equal(events.filter((e) => e.type === 'task.authorization_renewed').length, 0)
}
