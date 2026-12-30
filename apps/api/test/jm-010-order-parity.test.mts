import { meteredOrders } from './support/jm-010-metered-orders.mts'
import assert from 'node:assert/strict'
import { createHash } from 'node:crypto'
import { channel } from 'node:diagnostics_channel'
import { setTimeout as delay } from 'node:timers/promises'
import { after, before, test } from 'node:test'
import { syntheticPng } from './support/jm-008-reference-http-flow.mts'
import {
  uploadJmReference,
  sendJmReferenceUpload,
  reconfirmJmReferences,
  attemptReference,
} from './support/jm-010-generation-jm008-helpers.mts'
import { startApiHttpTestEnvironment, type ApiHttpTestEnvironment } from './support/api-http-test-env.mts'
import {
  assertSubmitBlocked,
  requestsOf,
  tourBase,
  narrationBase,
  replaceCurrent,
  submitCurrent,
} from './support/jm-010-generation-api-checks.mts'
import {
  GENERATION_ASYNC_PROFILE,
  NARRATION_SEGMENTS,
  generationOf,
  getGeneration,
  readBudget,
  refreshGeneration,
  attemptOfAttempt,
  currentTask,
  generationResponseOf,
  submitOperations,
  stopGeneration,
} from './support/jm-010-generation-fixtures.mts'
import {
  mutateGenerationRecord,
  previewOf,
  previewRemake,
  remakeGeneration,
} from './support/jm-011-recovery-fixtures.mts'
import { assertJmError } from './support/jm-http-flow.mts'

let env: ApiHttpTestEnvironment
before(async () => {
  env = await startApiHttpTestEnvironment({ batch: 'jm', label: '即梦原单恢复', media: true, models: true })
})
after(async () => {
  await env?.stop()
})

test('重制原单可重放，同键更换预览或改走普通替换均冲突', async () => {
  const base = await narrationBase(env, 'order-remake')
  generationResponseOf(await submitCurrent(base, 1, 'order-first'))
  const body = {
    segmentIndex: 1,
    idempotencyKey: 'order-remake',
    expectedVersion: (await currentTask(base)).version,
    previewSignature: previewOf(await previewRemake(base, 1)).previewSignature,
  }
  const accepted = generationResponseOf(await remakeGeneration(base, body))
  const next = previewOf(await previewRemake(base, 1))
  assert.notEqual(next.previewSignature, body.previewSignature)
  const replay = generationResponseOf(await remakeGeneration(base, body))
  assert.equal(replay.replayed, true)
  assert.equal(replay.attempt!.attemptId, accepted.attempt!.attemptId)
  assertJmError(
    await remakeGeneration(base, { ...body, previewSignature: next.previewSignature }),
    base.group,
    409,
    'JM_GENERATION_CONFLICT',
  )
  assertJmError(await replaceCurrent(base, 1, body.idempotencyKey), base.group, 409, 'JM_GENERATION_CONFLICT')
  assert.equal(submitOperations(base), 2)
})

test('升级前已受理的单段替换仍能用原键找回，不能跨模式复用', async () => {
  const base = await narrationBase(env, 'order-legacy')
  attemptOfAttempt(await submitCurrent(base, 1, 'order-seed'))
  const accepted = attemptOfAttempt(await replaceCurrent(base, 1, 'order-legacy'))
  // 历史格式仅保存 mode、segmentIndex、taskId 的规范 JSON 指纹。
  const legacy = JSON.stringify({ mode: 'replace', segmentIndex: 1, taskId: base.task.id })
  await mutateGenerationRecord(env, base.task.id, accepted.attemptId, (record) => ({
    ...record,
    requestDigest: createHash('sha256').update(legacy).digest('hex'),
  }))
  const replay = generationResponseOf(await replaceCurrent(base, 1, 'order-legacy'))
  assert.equal(replay.replayed, true)
  assert.equal(replay.attempt!.attemptId, accepted.attemptId)
  assert.equal(replay.attempt!.versionId, accepted.versionId)
  assertJmError(await submitCurrent(base, 1, 'order-legacy'), base.group, 409, 'JM_GENERATION_CONFLICT')
  assert.equal(submitOperations(base), 2)
})

test('无人访问且首次查单中断，进程仍能按原单取回，只生成并结算一次', async () => {
  const base = await narrationBase(env, 'order-idle', { profileKey: GENERATION_ASYNC_PROFILE })
  const pending = generationResponseOf(await submitCurrent(base, 1, 'order-idle')).attempt!
  assert.equal(pending.status, 'pending')
  assert.ok(pending.invocationId)
  const responses = channel('http.server.response.finish')
  base.models.failNext(503, 'MODEL_PROVIDER_UNAVAILABLE')
  await new Promise<void>((resolve, reject) => {
    const observe = () => {
      if (
        !base.models.operations.some(
          (op) =>
            op.kind === 'lookup' && op.invocationId === pending.invocationId && op.outcome === 'succeeded',
        )
      )
        return
      responses.unsubscribe(observe)
      clearTimeout(limit)
      resolve()
    }
    const limit = setTimeout(() => {
      responses.unsubscribe(observe)
      reject(new Error('无人访问时原单未自动取回'))
    }, 35000)
    responses.subscribe(observe)
  })
  // 查单回执抵达后留出本地写回时间，期间没有工作台请求。
  await delay(500)
  const lookups = base.models.requests.filter(
    (r) => r.method === 'GET' && r.path.includes(pending.invocationId!),
  )
  assert.ok(lookups.length >= 2)
  for (const lookup of lookups) {
    assert.equal(lookup.headers.actorId, base.group.account.userId)
    assert.equal(lookup.headers.namespace, base.group.namespace)
  }
  const budget = await readBudget(base)
  assert.deepEqual(
    requestsOf(budget, 1).map((entry) => entry.status),
    ['settled'],
  )
  const generation = generationOf(await getGeneration(base))
  assert.equal(generation.attempts.length, 1)
  const result = generation.attempts[0]!
  assert.equal(result.attemptId, pending.attemptId)
  assert.equal(result.invocationId, pending.invocationId)
  assert.equal(result.status, 'succeeded')
  assert.equal(result.versionNumber, 1)
  assert.equal(submitOperations(base), 1)
})

test('提交仍有租约时刷新不抢单，过期后并发恢复只发一单', async () => {
  const base = await narrationBase(env, 'order-lease')
  base.models.failNextSubmit(502, 'MODEL_PROVIDER_UNAVAILABLE')
  const failed = attemptOfAttempt(await submitCurrent(base, 1, 'order-lease'))
  assert.equal(failed.status, 'uncertain')
  const attemptId = failed.attemptId
  const setLease = (until: number) =>
    mutateGenerationRecord(env, base.task.id, attemptId, (record) => ({
      ...record,
      status: 'submitting',
      completedAt: null,
      errorCode: null,
      errorMessage: null,
      submitLeaseUntil: until,
    }))
  await setLease(Date.now() + 60000)
  const refresh = () => refreshGeneration(base, { attemptId })
  assert.equal(attemptOfAttempt(await refresh()).status, 'submitting')
  assert.equal(submitOperations(base), 1)
  await setLease(Date.now() - 1000)
  const offset = base.models.requests.length
  const responses = await Promise.all([refresh(), refresh(), refresh()])
  for (const response of responses) assert.equal(attemptOfAttempt(response).attemptId, attemptId)
  const result = generationOf(await getGeneration(base)).attempts[0]!
  assert.equal(result.status, 'succeeded')
  assert.equal(result.attemptId, attemptId)
  assert.equal(submitOperations(base), 2)
  assert.equal(
    base.models.requests.slice(offset).filter((r) => r.method === 'POST' && r.path.endsWith('/invocations'))
      .length,
    1,
  )
})

test('带看换参考并重新确认后生成，受理后禁止再换，重放与重制均保留确认版本', async () => {
  const base = await tourBase(env, 'order-product')
  const product = (red: number) => ({
    fileName: '合成产品.png',
    contentType: 'image/png',
    bytes: syntheticPng(800, 600, [red, 120, 200]),
    crop: { x: 100, y: 50, width: 200, height: 240 },
  })
  const before = await uploadJmReference(base, 'product', product(10))
  const after = await uploadJmReference(base, 'product', product(170))
  assert.notEqual(before.processed.platform_version_id, after.processed.platform_version_id)
  await reconfirmJmReferences(base)
  const original = attemptOfAttempt(await submitCurrent(base, 1, 'order-product'))
  assert.equal(attemptReference(original, 'product').platformVersionId, after.processed.platform_version_id)
  assertJmError(await sendJmReferenceUpload(base, 'product', product(90)), base.group, 409, 'JM_TASK_LOCKED')
  const replay = generationResponseOf(await submitCurrent(base, 1, 'order-product'))
  assert.equal(replay.replayed, true)
  assert.equal(replay.attempt!.versionId, original.versionId)
  assert.equal(
    attemptReference(replay.attempt!, 'product').platformVersionId,
    after.processed.platform_version_id,
  )
  const next = previewOf(await previewRemake(base, 1))
  const remake = attemptOfAttempt(
    await remakeGeneration(base, {
      segmentIndex: 1,
      idempotencyKey: 'order-product-new',
      previewSignature: next.previewSignature,
    }),
  )
  assert.equal(remake.status, 'succeeded')
  assert.notEqual(remake.versionId, original.versionId)
  assert.equal(attemptReference(remake, 'product').platformVersionId, after.processed.platform_version_id)
  assert.equal(submitOperations(base), 2)
})

test('未确认受理的原单持续查无结果时，不重提、不反复改任务版本', async () => {
  const base = await narrationBase(env, 'order-uncertain')
  base.models.failNextSubmit(502, 'MODEL_PROVIDER_UNAVAILABLE')
  const uncertain = attemptOfAttempt(await submitCurrent(base, 1, 'order-uncertain'))
  assert.equal(uncertain.status, 'uncertain')
  const before = await currentTask(base)
  const refreshed = attemptOfAttempt(await refreshGeneration(base, { attemptId: uncertain.attemptId }))
  assert.equal(refreshed.status, 'uncertain')
  assert.equal((await currentTask(base)).version, before.version)
  assert.equal(submitOperations(base), 1)
  assert.deepEqual(
    requestsOf(await readBudget(base), 1).map((entry) => entry.status),
    ['review_required'],
  )
})

test('周期恢复只取在途或有未处理账务的任务，不重复装载已结算历史', async () => {
  const base = await narrationBase(env, 'order-scan')
  const result = attemptOfAttempt(await submitCurrent(base, 1, 'order-scan'))
  assert.equal(result.status, 'succeeded')
  const { connectJmStore } = (await import(
    new URL('../dist/jm-store.js', import.meta.url).href
  )) as typeof import('../src/jm-store.ts')
  const urls = env.space.runtimeEnv
  const store = await connectJmStore(urls.OPTISENSUS_JM_DATABASE_URL!, urls.OPTISENSUS_ASSETS_DATABASE_URL!)
  const selected = async () =>
    (await store.tasksWithGenerationState()).some((task) => task.id === base.task.id)
  try {
    assert.equal(await selected(), false)
    await mutateGenerationRecord(env, base.task.id, result.attemptId, (record) => ({
      ...record,
      budgetIntent: { kind: 'release', releaseKind: 'released', reason: 'synthetic' },
    }))
    assert.equal(await selected(), true)
    await mutateGenerationRecord(env, base.task.id, result.attemptId, (record) => ({
      ...record,
      budgetIntent: null,
    }))
    assert.equal(await selected(), false)
  } finally {
    await store.disconnect()
  }
})

test('单段准入：已结算首段可用剩余500微元重做，预览不重复计算旧支出', async () => {
  const base = await narrationBase(env, 'order-row-remake', {
    budget: 580,
    segments: [...NARRATION_SEGMENTS.slice(0, 2), { ...NARRATION_SEGMENTS[2]!, duration: 5 }],
  })
  const first = attemptOfAttempt(await submitCurrent(base, 1, 'row-original'))
  const budget = await readBudget(base)
  assert.equal(budget.rows[0]?.state, 'settled')
  assert.equal(budget.rows[0]?.remaining_estimate_amount, 0)
  assert.equal(budget.rows[0]?.can_reserve, true)
  assert.equal(budget.rows[0]?.pause_reason, null)
  assert.equal(budget.actual_spent_total, 80)
  assert.equal(budget.estimated_remaining, 550)
  assert.equal(budget.shortfall, 50)
  assert.equal(budget.paused, true)
  const preview = previewOf(await previewRemake(base, 1))
  assert.equal(preview.eligible, true)
  assert.equal(preview.cost.committedAmount, 80)
  assert.equal(preview.cost.additionalEstimatedAmount, 500)
  assert.equal(preview.cost.remainingAfter, 0)
  assert.equal(submitOperations(base), 1)
  const body = {
    segmentIndex: 1,
    idempotencyKey: 'row-remake',
    expectedVersion: preview.taskVersion,
    previewSignature: preview.previewSignature,
  }
  const remade = attemptOfAttempt(await remakeGeneration(base, body))
  assert.equal(remade.status, 'succeeded')
  assert.notEqual(remade.versionId, first.versionId)
  assert.equal(generationResponseOf(await remakeGeneration(base, body)).replayed, true)
  const after = await readBudget(base)
  assert.equal(after.actual_spent_total, 160)
  assert.equal(after.reserved_total, 0)
  assert.equal(after.rows[0]?.can_reserve, false)
  assert.equal(after.rows[0]?.pause_reason, 'TASK_BUDGET_EXCEEDED')
  assert.equal(after.reconciliation.balanced, true)
  assert.equal(submitOperations(base), 2)
})

import { invocationView } from './support/mp-005-simulator-model.mts'

async function localPending(key: string, lost: boolean) {
  const base = await narrationBase(env, key, { profileKey: GENERATION_ASYNC_PROFILE })
  const pending = attemptOfAttempt(await submitCurrent(base, 1, key))
  const invocation = base.models.invocation(base.group.namespace, pending.invocationId!)!
  invocation.provider = 'jimeng'
  const attemptId = pending.attemptId
  await mutateGenerationRecord(env, base.task.id, attemptId, (r) => ({
    ...r,
    provider: 'jimeng',
    ...(lost
      ? {
          status: 'submitting' as const,
          invocationId: null,
          providerRequestId: null,
          submitLeaseUntil: Date.now() + 60000,
        }
      : {}),
  }))
  const refresh = async () => attemptOfAttempt(await refreshGeneration(base, { attemptId }))
  return { base, attemptId, invocation, refresh }
}

test('OPT-JIMENG B2 停止后原单暂缺保留预留，找回只结算一次', async () => {
  const { base, attemptId, invocation, refresh } = await localPending('local-stop', true)
  assert.equal(generationResponseOf(await stopGeneration(base, {})).generation.activeJimeng, true)
  await mutateGenerationRecord(env, base.task.id, attemptId, (r) => ({ ...r, submitLeaseUntil: 0 }))
  base.models.failNextLookup(404, 'MODEL_INVOCATION_NOT_FOUND')
  assert.equal((await refresh()).status, 'uncertain')
  const held = await readBudget(base)
  assert.equal(held.requests[0]?.status, 'review_required')
  assert.equal(held.reserved_total, 500)
  await assertSubmitBlocked(base, 2, 'local-stop-next', 409, 'JM_GENERATION_STOPPED')
  assert.equal((await refresh()).invocationId, invocation.id)
  const completed = await refresh()
  assert.equal(completed.status, 'stopped')
  assert.ok(completed.artifact)
  await refresh()
  const final = await readBudget(base)
  assert.equal(final.actual_spent_total, 80)
  assert.equal(final.reserved_total, 0)
  assert.deepEqual(
    final.ledger_entries.filter((e) => ['settle', 'release'].includes(e.kind)).map((e) => e.kind),
    ['settle'],
  )
  assert.equal(submitOperations(base), 1)
  assert.equal(base.models.requests.filter((r) => r.path.endsWith('/cancel')).length, 0)
  assert.equal(generationOf(await getGeneration(base)).stopped, true)
})

test('OPT-JIMENG R2 仅在登录状态变化时增加版本', async () => {
  const { base, invocation, refresh } = await localPending('local-login', false)
  const version = async () => (await currentTask(base)).version
  const check = async (login: boolean) => {
    const error = login ? { code: 'JIMENG_NEED_LOGIN', retryable: false } : null
    base.models.overrideNext(200, {
      contractVersion: '0.8.0',
      traceId: 'fixture',
      invocation: { ...invocationView(invocation), error },
    })
    assert.equal((await refresh()).errorCode, error?.code ?? null)
    return version()
  }
  const initial = await version()
  const waiting = await check(true)
  assert.equal(waiting, initial + 1)
  assert.equal(await check(true), waiting)
  assert.equal(await check(false), waiting + 1)
  assert.equal(await check(false), waiting + 1)
})

test('JM 仅计量原单、实扣和网页积分', meteredOrders)
