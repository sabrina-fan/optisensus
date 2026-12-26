import assert from 'node:assert/strict'
import { restoreLegacyReference } from '../../../../infrastructure/database/support/jm-reference-history.mts'
import { submitCurrent } from './jm-010-generation-api-checks.mts'
import { assertJmError, jmSend, jmTaskPath, getTask, taskOf } from './jm-http-flow.mts'
import { errorMessage } from './jm-007-tour-http-flow.mts'
import { readSegmentState } from './jm-013-segment-review-fixtures.mts'
import { PERSON_CROP } from './jm-008-reference-http-assert.mts'
import { databaseAdminUrl } from '@optisensus/database'
import {
  assertRoundNumber,
  removeReservationRound,
  corruptPendingReservation,
  countPendingReservations,
} from '../../../../infrastructure/database/support/jm-budget-rounds.mts'
import type { ApiHttpTestEnvironment } from './api-http-test-env.mts'
import { budgetOf, reserveBudget, releaseBudget, createBudgetTask } from './jm-009-http-fixtures.mts'
import { roundResponseOf } from './jm-015-round-support.mts'
import { syntheticPng, syntheticVideo, createReferenceUpload } from './jm-008-reference-http-flow.mts'
import { acceptInvitation, createActiveAccount, inviteMember } from './permissions-http-flow.mts'
import { createNamedProject } from './projects-http-flow.mts'
import {
  currentTask,
  generationOf,
  getGeneration,
  readBudget,
  segmentBaseOf,
  referenceBaseOf,
  GENERATION_PROFILE,
  submitOperations,
  type GenerationBase,
} from './jm-010-generation-fixtures.mts'
import {
  readJmReferences,
  reconfirmJmReferences,
  removeJmReference,
  sendJmReferenceUpload,
  sendReconfirmJmReferences,
} from './jm-010-generation-jm008-helpers.mts'

type BlockedSnapshot = {
  version: number
  budget: unknown
  submits: number
  attempts: number
}

async function snapshotForBlocked(base: GenerationBase): Promise<BlockedSnapshot> {
  const generation = generationOf(await getGeneration(base))
  return {
    version: (await currentTask(base)).version,
    budget: await readBudget(base),
    submits: submitOperations(base),
    attempts: generation.attempts.length,
  }
}

export async function assertStaleSubmitBlocked(
  base: GenerationBase,
  key: string,
  pattern: RegExp,
): Promise<void> {
  const before = await snapshotForBlocked(base)
  const response = await submitCurrent(base, 2, key)
  assertJmError(response, base.group, 409, 'JM_GENERATION_REFERENCE_INVALID')
  assert.match(errorMessage(response), pattern)
  assert.deepEqual(await snapshotForBlocked(base), before)
}

export async function assertConfirmationBoundary(
  base: GenerationBase,
  env: ApiHttpTestEnvironment,
  role: 'person' | 'product',
  previousVersion: unknown,
) {
  assert.ok(typeof previousVersion === 'string')
  const current = await currentTask(base)
  const refs = await readJmReferences(base)
  const budget = await readBudget(base)
  const confirm = await reconfirmJmReferences(base)
  assert.equal(confirm.changed, true)
  assert.equal(confirm.locked, true)
  assert.ok(current.spent > 0)
  assert.equal(confirm.task_version, current.version + 1)
  assert.deepEqual(confirm.confirmed_segment_indexes, [1, 2])
  assert.deepEqual((await readJmReferences(base)).references, refs.references)
  assert.deepEqual(await readBudget(base), budget)
  const admin = databaseAdminUrl(env.container.adminUrl, env.space.database)
  await restoreLegacyReference(admin, current.id, role, previousVersion)
  const before = await currentTask(base)
  assertJmError(await sendReconfirmJmReferences(base, before.version), base.group, 409, 'JM_TASK_LOCKED')
  assert.deepEqual(await currentTask(base), before)
  assert.deepEqual(await readBudget(base), budget)
}

export async function assertFrozenReferenceProtection(base: GenerationBase, generated = 2): Promise<void> {
  const taskBefore = await currentTask(base)
  const refsBefore = await readJmReferences(base)
  const budgetBefore = await readBudget(base)
  const generationBefore = generationOf(await getGeneration(base))
  const segmentStateBefore = await readSegmentState(segmentBaseOf(base))
  const submitsBefore = submitOperations(base)
  const holds = structuredClone(base.platform.holdEvents)
  const blockedUpload = await sendJmReferenceUpload(base, 'person', {
    fileName: '人物C.mp4',
    contentType: 'video/mp4',
    bytes: syntheticVideo({ width: 720, height: 1280, seconds: 3, color: 'gold' }),
    crop: PERSON_CROP,
    trim: { start: 0.4, duration: 2.2 },
  })
  assertJmError(blockedUpload, base.group, 409, 'JM_TASK_LOCKED')
  assert.match(errorMessage(blockedUpload), /在当前任务重新制作/u)
  const blockedRemove = await removeJmReference(base, 'product')
  assertJmError(blockedRemove, base.group, 409, 'JM_TASK_LOCKED')
  assert.equal((await currentTask(base)).version, taskBefore.version)
  assert.deepEqual((await currentTask(base)).spent, taskBefore.spent)
  assert.deepEqual(await readJmReferences(base), refsBefore)
  assert.deepEqual(await readBudget(base), budgetBefore)
  assert.deepEqual(generationOf(await getGeneration(base)), generationBefore)
  assert.deepEqual(await readSegmentState(segmentBaseOf(base)), segmentStateBefore)
  assert.equal(submitOperations(base), submitsBefore)
  assert.deepEqual(base.platform.holdEvents, holds)
  for (let index = 0; index < generated; index++) {
    const versions = segmentStateBefore.segments[index]!.versions
    assert.equal(versions.length, 1)
    assert.equal(versions[0]!.isActive, true)
  }
}

export async function assertReconfirmIsolation(base: GenerationBase): Promise<void> {
  const task = await currentTask(base)
  const otherProject = await createNamedProject(base.ctx, base.group, 'JM010 参考隔离项目')
  const crossProject = await jmSend(
    base.ctx,
    base.group,
    'POST',
    `${jmTaskPath(base.group, otherProject.id)}/${base.task.id}/references/reconfirm`,
    { expectedVersion: task.version },
  )
  assertJmError(crossProject, base.group, 403, 'PROJECT_FORBIDDEN')
  const viewer = await createActiveAccount(
    base.ctx,
    `jm010-ref-viewer-${Date.now()}@example.test`,
    'JM010 只读成员',
  )
  const invite = await inviteMember(
    base.ctx,
    base.group.account.cookie,
    base.group.workspaceId,
    viewer.email,
    'viewer',
  )
  await acceptInvitation(base.ctx, viewer.cookie, invite)
  const viewerBase: GenerationBase = { ...base, group: { ...base.group, account: viewer } }
  const viewerResponse = await sendReconfirmJmReferences(viewerBase, task.version)
  assertJmError(viewerResponse, base.group, 403, 'ROLE_FORBIDDEN')
  assert.equal((await currentTask(base)).version, task.version)
}

export async function assertRestartEditable(base: GenerationBase, env: ApiHttpTestEnvironment) {
  const paid = await currentTask(base)
  const before = await readBudget(base)
  assert.equal(paid.spent, 160)
  assert.equal(before.actual_spent_total, 160)
  const admin = databaseAdminUrl(env.container.adminUrl, env.space.database)
  await assertRoundNumber(admin, paid.id, 1, 2)
  // 合成一笔没有轮次字段的旧版实扣，另一笔保留新格式。
  await removeReservationRound(admin, paid.id, before.requests[0]!.reservation_id)
  assert.deepEqual(await readBudget(base), before)
  const response = roundResponseOf(
    await jmSend(
      base.ctx,
      base.group,
      'POST',
      jmTaskPath(base.group, base.project.id) + '/' + paid.id + '/restart',
      {
        id: paid.id,
        confirmed: true,
        mode: 'reuse',
        request_key: 'rk-jm008-restart',
        expectedVersion: paid.version,
      },
    ),
  )
  assert.equal(response.rounds[0]!.spent, 160)
  const fresh = await currentTask(base)
  assert.equal(fresh.spent, 0)
  assert.equal(fresh.id, paid.id)
  const budget = await readBudget(base)
  assert.deepEqual(budget.requests, [])
  assert.equal(budget.account!.settled_amount, before.account!.settled_amount)
  const api = referenceBaseOf(base)
  for (const old of before.requests) {
    assertJmError(
      await reserveBudget(api, paid.id, {
        segmentIndex: old.segment_index,
        idempotencyKey: old.idempotency_key,
      }),
      base.group,
      409,
      'JM_BUDGET_REQUEST_CONFLICT',
    )
  }
  assert.deepEqual(await readBudget(base), budget)
  await assertConcurrentReserve(base, admin)
  assert.equal((await removeJmReference(base, 'product')).status, 200)
  const attempt = await submitCurrent(base, 1, 'jm008-paid-second-round')
  assert.equal(attempt.status, 200, attempt.text)
  const second = await readBudget(base)
  assert.equal(second.actual_spent_total, 80)
  assert.equal(second.account!.settled_amount, before.account!.settled_amount + 80)
  assert.equal(second.requests.length, 2)
  const paidAgain = second.requests.find((r) => r.status === 'settled')
  assert.ok(paidAgain?.usage_id)
  await removeReservationRound(admin, paid.id, paidAgain.reservation_id)
  assert.deepEqual(await readBudget(base), second)
  assertJmError(await removeJmReference(base, 'person'), base.group, 409, 'JM_TASK_LOCKED')
  await assertLegacySpend(base, admin)
}

async function assertConcurrentReserve(base: GenerationBase, admin: string) {
  const api = referenceBaseOf(base)
  const { id, version } = await currentTask(base)
  const refs = await readJmReferences(base)
  const gate = base.platform.pauseNextHold()
  const start = base.platform.holdEvents.length
  const pending = sendJmReferenceUpload(base, 'product', {
    fileName: '并发.png',
    contentType: 'image/png',
    bytes: syntheticPng(800, 600, [33, 55, 22]),
    crop: { x: 40, y: 30, width: 300, height: 220 },
  })
  const body = { segmentIndex: 1, idempotencyKey: 'jm008-round-two' }
  try {
    await Promise.race([gate.started, pending.then((r) => assert.fail(r.text))])
    const reserved = budgetOf(await reserveBudget(api, id, body))
    assert.equal((await currentTask(base)).version, version + 1)
    assert.ok(reserved.reserved_total > 0)
    assert.equal(reserved.requests.length, 1)
    await assertRoundNumber(admin, id, 2, 1)
    await removeReservationRound(admin, id, reserved.requests[0]!.reservation_id)
    assert.deepEqual(budgetOf(await reserveBudget(api, id, body)), reserved)
  } finally {
    gate.release()
  }
  assertJmError(await pending, base.group, 409, 'JM_TASK_LOCKED')
  assert.equal((await currentTask(base)).version, version + 1)
  assert.equal(refs.locked, false)
  assert.deepEqual(await readJmReferences(base), { ...refs, task_version: version + 1, locked: true })
  const events = base.platform.holdEvents.slice(start)
  assert.deepEqual(
    events.map((e) => e.action),
    ['acquire', 'release'],
  )
  assert.equal(events[0]!.versionId, events[1]!.versionId)
  assert.deepEqual(base.platform.activeHolds(events[0]!.versionId), [])
  const released = budgetOf(
    await releaseBudget(api, id, body.idempotencyKey, {
      reason: 'cancelled_before_submit',
      kind: 'cancelled',
    }),
  )
  assert.equal(released.reserved_total, 0)
  assert.equal(released.actual_spent_total, 0)
  assert.equal((await readJmReferences(base)).locked, false)
  assert.equal((await currentTask(base)).spent, 0)
}

async function assertLegacySpend(base: GenerationBase, admin: string) {
  const api = referenceBaseOf(base)
  const task = await createBudgetTask(api, {
    spent: 23,
    budget: 5000,
    modelProfileKey: GENERATION_PROFILE,
    modelParameters: { prompt: '旧版任务', durationSec: 5 },
  })
  assert.equal(task.spent, 23)
  const key = 'jm008-import-release'
  budgetOf(await reserveBudget(api, task.id, { segmentIndex: 1, idempotencyKey: key }))
  budgetOf(await releaseBudget(api, task.id, key, { reason: 'cancelled_before_submit', kind: 'cancelled' }))
  const latest = taskOf(await getTask(base.ctx, base.group, base.project.id, task.id), 200)
  assert.equal(latest.spent, 23)
  assertJmError(
    await createReferenceUpload(api, task.id, 'product', {
      fileName: '锁定.png',
      contentType: 'image/png',
      byteSize: 500,
    }),
    base.group,
    409,
    'JM_TASK_LOCKED',
  )

  const pending = { segmentIndex: 1, idempotencyKey: 'jm008-unresolved-legacy' }
  budgetOf(await reserveBudget(api, task.id, pending))
  await corruptPendingReservation(admin, task.id)
  assertJmError(
    await reserveBudget(api, task.id, { ...pending, idempotencyKey: 'jm008-another-key' }),
    base.group,
    409,
    'JM_STATE_INCONSISTENT',
  )
  assert.equal(await countPendingReservations(admin, task.id), 1)
}
