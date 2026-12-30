import assert from 'node:assert/strict'
import type { TestContext } from 'node:test'
import { startApiHttpTestEnvironment, type ApiHttpTestEnvironment } from './api-http-test-env.mts'
import { narrationBase, submitCurrent } from './jm-010-generation-api-checks.mts'
import {
  GENERATION_PROFILE,
  GENERATION_ASYNC_PROFILE,
  attemptOfAttempt,
  readBudget,
  refreshGeneration,
  submitOperations,
  generationResponseOf,
} from './jm-010-generation-fixtures.mts'
import { mutateGenerationRecord, previewOf, previewRemake } from './jm-011-recovery-fixtures.mts'
import { assertJmError } from './jm-http-flow.mts'

const yuan = (amount: string) => ({ currency: 'CNY' as const, amount })
const zero = yuan('0.000000')

async function order(env: ApiHttpTestEnvironment, key: string, unknown = false, asyncModel = false) {
  const profileKey = asyncModel ? GENERATION_ASYNC_PROFILE : GENERATION_PROFILE
  const base = await narrationBase(env, key, { profileKey, cny: true, pricing: false, account: 0 })
  base.models.setModelCost({
    profileKey,
    priceVersion: 'meter-v1',
    ...(unknown && { priceSource: 'unknown' as const }),
    estimatedCny: unknown ? null : yuan('5.000000'),
    calculatedCny: null,
    chargedCny: unknown ? null : zero,
  })
  const submit = () => submitCurrent(base, 1, key)
  return { base, submit }
}

async function confirmedZero(env: ApiHttpTestEnvironment) {
  const { base, submit } = await order(env, 'meter-zero')
  const attempt = attemptOfAttempt(await submit())
  assert.equal(attempt.status, 'succeeded')
  assert.partialDeepStrictEqual(await readBudget(base), {
    credit_plan: { committed: 0 },
    requests: [
      { status: 'settled', reservation_id: null, estimated_amount_cny: yuan('5.000000'), charged_cny: zero },
    ],
  })
  const replay = generationResponseOf(await submit())
  assert.equal(replay.replayed, true)
  assert.equal(replay.attempt?.attemptId, attempt.attemptId)
  assert.equal(submitOperations(base), 1)
  assert.partialDeepStrictEqual(attempt, { reservedAmount: null, reserved_amount_cny: null })
}

async function unknownPrice(env: ApiHttpTestEnvironment) {
  const { base, submit } = await order(env, 'meter-unknown', true)
  const attempt = attemptOfAttempt(await submit())
  assert.equal(attempt.status, 'succeeded')
  assert.partialDeepStrictEqual(await readBudget(base), {
    requests: [
      { status: 'review_required', reservation_id: null, estimated_amount_cny: null, charged_cny: null },
    ],
    ledger_entries: [],
  })
  const preview = previewOf(await previewRemake(base, 1))
  assert.equal(preview.eligible, true)
  assert.partialDeepStrictEqual(preview.cost, {
    additional_estimated_amount_cny: null,
    shortfall_cny: null,
    account_shortfall_cny: null,
  })
  const invocation = base.models.invocation(base.group.namespace, attempt.invocationId!)
  assert.ok(invocation?.cost)
  Object.assign(invocation.cost, { chargedCny: yuan('3.250000') })
  for (let i = 0; i < 2; i++) {
    const recovered = attemptOfAttempt(await refreshGeneration(base, { attemptId: attempt.attemptId }))
    assert.equal(recovered.versionId, attempt.versionId)
  }
  const settled = await readBudget(base)
  assert.partialDeepStrictEqual(settled, {
    credit_plan: { committed: 0 },
    requests: [{ status: 'settled', estimated_amount_cny: null, charged_cny: yuan('3.250000') }],
    actual_spent_total_cny: yuan('3.250000'),
  })
  assert.equal(settled.ledger_entries.filter((entry) => entry.kind === 'settle').length, 1)
  assert.equal(submitOperations(base), 1)
}

async function missingOrder(env: ApiHttpTestEnvironment, stopped: boolean) {
  const { base, submit } = await order(env, stopped ? 'meter-stop' : 'meter-lost', false, true)
  const pending = attemptOfAttempt(await submit())
  const attemptId = pending.attemptId
  await mutateGenerationRecord(env, base.task.id, attemptId, (record) => ({
    ...record,
    status: 'submitting',
    invocationId: null,
    providerRequestId: null,
    stopRequested: stopped,
    submitLeaseUntil: 0,
  }))
  const offset = base.models.requests.length
  base.models.failNextLookup(404, 'MODEL_INVOCATION_NOT_FOUND')
  const refresh = async () => attemptOfAttempt(await refreshGeneration(base, { attemptId }))
  const missing = await refresh()
  assert.equal(submitOperations(base), 1)
  assert.equal(
    base.models.requests.slice(offset).filter((r) => r.method === 'POST' && r.path.endsWith('/invocations'))
      .length,
    0,
  )
  assert.equal(missing.status, 'uncertain')
  assert.equal((await readBudget(base)).requests[0]?.status, 'review_required')
  assert.equal((await refresh()).invocationId, pending.invocationId)
  await refresh()
  assert.equal(submitOperations(base), 1)
  assert.equal((await readBudget(base)).requests[0]?.status, 'settled')
}

async function mismatchedOrder(env: ApiHttpTestEnvironment) {
  const { base, submit } = await order(env, 'meter-mismatch', false, true)
  const pending = attemptOfAttempt(await submit())
  const invocation = base.models.invocation(base.group.namespace, pending.invocationId!)
  assert.ok(invocation && pending.providerRequestId)
  const refresh = async () =>
    attemptOfAttempt(await refreshGeneration(base, { attemptId: pending.attemptId }))
  invocation.providerRequestId = 'other-order'
  const wrong = await refresh()
  assert.equal(wrong.status, 'uncertain')
  assert.equal(wrong.providerRequestId, pending.providerRequestId)
  assert.partialDeepStrictEqual(await readBudget(base), {
    requests: [{ status: 'review_required', review_reason: 'usage_reference_mismatch', charged_cny: null }],
    ledger_entries: [],
  })
  invocation.providerRequestId = pending.providerRequestId
  await refresh()
  await refresh()
  const final = await readBudget(base)
  assert.partialDeepStrictEqual(final, {
    requests: [{ status: 'settled', provider_request_id: pending.providerRequestId, charged_cny: zero }],
  })
  assert.equal(final.ledger_entries.filter((entry) => entry.kind === 'settle').length, 1)
  assert.equal(submitOperations(base), 1)
}

async function rejected(env: ApiHttpTestEnvironment) {
  const { base, submit } = await order(env, 'meter-reject')
  base.models.failNextSubmit(502, 'MODEL_PROVIDER_REJECTED')
  assertJmError(await submit(), base.group, 502, 'MODEL_PROVIDER_REJECTED')
  assert.equal(attemptOfAttempt(await submit()).status, 'failed')
  assert.equal(submitOperations(base), 1)
  assert.partialDeepStrictEqual(await readBudget(base), {
    requests: [{ status: 'released', charged_cny: null }],
    ledger_entries: [],
  })
}

export async function meteredOrders(t: TestContext) {
  const env = await startApiHttpTestEnvironment({
    batch: 'jm',
    label: '即梦仅计量',
    models: true,
    media: true,
    extraEnv: { OPTISENSUS_MODEL_METER_ONLY: 'true' },
  })
  t.after(() => env.stop())
  await t.test('实扣零与未冻结', () => confirmedZero(env))
  await t.test('缺价重做差额待核', () => unknownPrice(env))
  await t.test('查无不补单', () => missingOrder(env, false))
  await t.test('停止后查无不释放', () => missingOrder(env, true))
  await t.test('错单不认领，查回原单只记一次', () => mismatchedOrder(env))
  await t.test('明确拒绝释放原单', () => rejected(env))
}
