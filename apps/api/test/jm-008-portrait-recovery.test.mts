import { deferred } from './support/worker-platform-proxy.mts'
import { setTimeout as waitUntilDue } from 'node:timers/promises'
import assert from 'node:assert/strict'
import { channel } from 'node:diagnostics_channel'
import type { ServerResponse } from 'node:http'
import { before, after, test } from 'node:test'
import { databaseAdminUrl } from '@optisensus/database'
import { readJmOutboxRecovery } from '../../../infrastructure/database/support/worker-outbox-recovery-probe.mts'
import { startApiHttpTestEnvironment, type ApiHttpTestEnvironment } from './support/api-http-test-env.mts'
import { replaceCurrent, submitCurrent, tourBase } from './support/jm-010-generation-api-checks.mts'
import {
  attemptOfAttempt,
  generationOf,
  getGeneration,
  GENERATION_ASYNC_PROFILE,
  overridePrompt,
  stopGeneration,
  readBudget,
  refreshGeneration,
  submitOperations,
  type GenerationBase,
  type GenerationAttemptView,
} from './support/jm-010-generation-fixtures.mts'
import { createTourTask } from './support/jm-007-tour-http-flow.mts'
import { applyLibrary, assertJmError } from './support/jm-http-flow.mts'

let env: ApiHttpTestEnvironment
before(async () => {
  env = await startApiHttpTestEnvironment({
    batch: 'jm',
    label: '带看持有一致性',
    partSizeBytes: 65536,
    media: true,
    models: true,
  })
})
after(async () => env?.stop())

async function recover(base: GenerationBase, attempt: GenerationAttemptView) {
  const db = databaseAdminUrl(env.container.adminUrl, env.space.database)
  const id = 'jmpr_' + attempt.attemptId
  const row = await readJmOutboxRecovery(db, id)
  assert.equal(row?.status, 'pending')
  assert.equal(row.attempts, 1)
  assert.equal(row.lastErrorCode, 'PLATFORM_UNAVAILABLE')
  assert.ok(row.nextAttemptAt)
  const version = attempt.references[0]!.platformVersionId
  const holder = 'jm-portrait:' + attempt.attemptId
  assert.equal(base.platform.isHeld(version, holder), attempt.status !== 'failed')
  // Honor the persisted retry deadline without mutating the queue or polling.
  const remaining = Date.parse(row.nextAttemptAt) - Date.now()
  assert.ok(remaining <= 1000)
  if (remaining > 0) await waitUntilDue(remaining)
  const refresh = () => refreshGeneration(base, { attemptId: attempt.attemptId })
  const responses = await Promise.all([refresh(), submitCurrent(base, 1, attempt.idempotencyKey), refresh()])
  for (const response of responses) {
    const replay = attemptOfAttempt(response)
    assert.equal(replay.attemptId, attempt.attemptId)
    assert.equal(replay.status, attempt.status)
    assert.deepEqual(replay.references, attempt.references)
  }
  const done = await readJmOutboxRecovery(db, id)
  assert.equal(done?.status, 'done')
  assert.equal(base.platform.isHeld(version, holder), false)
  assert.deepEqual(
    base.platform.holdEvents
      .filter((e) => e.holderId === holder && e.action === 'release')
      .map((e) => e.outcome),
    ['fault', 'released'],
  )
}

test('释放失败仍保存成片和唯一结算，同服务并发重放与刷新只补释放', async () => {
  const base = await tourBase(env, 'portrait-release')
  const other = await createTourTask({ ...base, simulator: base.models })
  base.platform.failNext('release')
  const result = await submitCurrent(base, 1, 'portrait-release')
  const saved = generationOf(await getGeneration(base)).attempts[0]!
  assert.equal(saved.status, 'succeeded')
  assert.ok(saved.versionId)
  assert.equal(attemptOfAttempt(result).versionId, saved.versionId)
  const budget = await readBudget(base)
  assert.deepEqual(
    budget.requests.map((r) => r.status),
    ['settled'],
  )
  // An unrelated task's synchronous cleanup must not bypass the portrait lease.
  const applied = await applyLibrary(base.ctx, base.group, base.project.id, other.id, {
    libraryId: base.task.libraryId,
  })
  assert.equal(applied.status, 200)
  await recover(base, saved)
  assert.deepEqual(await readBudget(base), budget)
  assert.equal(submitOperations(base), 1)
})

test('持有与释放都失败时保留失败终态，零预留零提交', async () => {
  const base = await tourBase(env, 'portrait-acquire')
  base.platform.failNext('hold')
  base.platform.failNext('release')
  const response = await submitCurrent(base, 1, 'portrait-acquire')
  const saved = generationOf(await getGeneration(base)).attempts[0]!
  assert.equal(saved.status, 'failed')
  assertJmError(response, base.group, 503, 'PLATFORM_UNAVAILABLE')
  await recover(base, saved)
  assert.equal(submitOperations(base), 0)
  assert.deepEqual((await readBudget(base)).requests, [])
})

test('取消时释放失败不回滚取消与退回，原单可恢复释放', async () => {
  const base = await tourBase(env, 'portrait-cancel', { profileKey: GENERATION_ASYNC_PROFILE })
  await overridePrompt(base, 1, '合成首段')
  const pending = attemptOfAttempt(await submitCurrent(base, 1, 'portrait-cancel'))
  const invocation = base.models.invocation(base.group.namespace, pending.invocationId!)
  assert.ok(invocation)
  base.models.setUsageOverride(invocation.usageId, { state: 'released' })
  base.platform.failNext('release')
  const stopped = attemptOfAttempt(await stopGeneration(base, {}))
  assert.equal(stopped.status, 'cancelled')
  const budget = await readBudget(base)
  assert.equal(budget.reserved_total, 0)
  assert.equal(budget.actual_spent_total, 0)
  await recover(base, stopped)
  assert.deepEqual(await readBudget(base), budget)
  assert.equal(submitOperations(base), 1)
})

test('仅衍生缓存过期，重放仍锁旧版，新单从授权原件重新取景，后续复用新版', async () => {
  const base = await tourBase(env, 'portrait-expire')
  const first = attemptOfAttempt(await submitCurrent(base, 1, 'portrait-expire'))
  const original = first.references[0]!
  assert.ok(base.platform.markPendingDelete(original.platformVersionId))
  const reads = () => base.platform.readGrants.filter((g) => g.versionId === original.sourceVersionId).length
  const replay = attemptOfAttempt(await submitCurrent(base, 1, 'portrait-expire'))
  assert.deepEqual(replay.references, first.references)
  assert.equal(reads(), 1)
  const next = attemptOfAttempt(await replaceCurrent(base, 1, 'portrait-replace'))
  const fresh = next.references[0]!
  assert.notEqual(fresh.platformVersionId, original.platformVersionId)
  assert.notEqual(fresh.platformVersionId, original.sourceVersionId)
  assert.equal(fresh.sourceVersionId, original.sourceVersionId)
  assert.equal(fresh.digest, original.digest)
  assert.equal(reads(), 2)
  const third = attemptOfAttempt(await replaceCurrent(base, 1, 'portrait-reuse'))
  assert.deepEqual(third.references, next.references)
  assert.equal(reads(), 2)
  assert.equal(submitOperations(base), 3)
})

test('本机释放回执未返回时可读终态和已结算账本，重放不会重复释放', async (t) => {
  const base = await tourBase(env, 'portrait-pause')
  const events = channel('http.server.request.start')
  const host = new URL(base.platform.url).host
  const gate = deferred()
  const reached = deferred()
  function intercept(event: unknown) {
    const { response } = event as { response: ServerResponse }
    const request = response.req
    if (
      request.headers.host !== host ||
      request.method !== 'DELETE' ||
      !request.url?.includes('/holds/jm-portrait')
    )
      return
    events.unsubscribe(intercept)
    const end = response.end.bind(response)
    t.mock.method(response, 'end', (payload: Buffer) => {
      reached.resolve()
      void gate.promise.then(() => end(payload))
      return response
    })
  }
  events.subscribe(intercept)
  const send = () => submitCurrent(base, 1, 'portrait-pause')
  const pending = send()
  let limit: ReturnType<typeof setTimeout> | undefined
  const timeout = new Promise<never>((_, reject) => {
    limit = setTimeout(() => reject(new Error('未到达人物释放回执')), 15000)
  })
  try {
    await Promise.race([timeout, reached.promise, pending.then(() => assert.fail('未拦到人物释放回执'))])
    const current = generationOf(await getGeneration(base)).attempts[0]!
    assert.equal(current.status, 'succeeded')
    assert.deepEqual(
      (await readBudget(base)).requests.map((r) => r.status),
      ['settled'],
    )
    assert.equal(attemptOfAttempt(await send()).attemptId, current.attemptId)
    assert.equal(
      base.platform.holdEvents.filter(
        (e) => e.holderId === 'jm-portrait:' + current.attemptId && e.action === 'release',
      ).length,
      1,
    )
  } finally {
    clearTimeout(limit)
    events.unsubscribe(intercept)
    gate.resolve()
    await pending
  }
  assert.equal(submitOperations(base), 1)
})

test('原件失效时不得利用旧缓存送单或重做取景', async () => {
  const base = await tourBase(env, 'portrait-expired-source')
  const first = attemptOfAttempt(await submitCurrent(base, 1, 'portrait-expired-source'))
  const source = first.references[0]!.sourceVersionId!
  assert.ok(base.platform.markPendingDelete(source))
  const budget = await readBudget(base)
  assertJmError(
    await replaceCurrent(base, 1, 'portrait-no-source'),
    base.group,
    409,
    'JM_GENERATION_REFERENCE_INVALID',
  )
  assert.equal(submitOperations(base), 1)
  assert.deepEqual(await readBudget(base), budget)
  assert.equal(base.platform.readGrants.filter((g) => g.versionId === source).length, 1)
})
