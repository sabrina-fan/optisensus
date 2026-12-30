import assert from 'node:assert/strict'
import { markBudgetReview, reserveBudget } from './jm-009-http-fixtures.mts'
import { withCostServer, configure } from './jm-cny-cost.mts'
import { createTask, taskOf, assertJmError } from './jm-http-flow.mts'
import { narrationBase, assertSubmitBlocked } from './jm-010-generation-api-checks.mts'
import {
  type GenerationBase,
  readBudget,
  submitOperations,
  submitGeneration,
  generationResponseOf,
  NARRATION_SEGMENTS,
} from './jm-010-generation-fixtures.mts'

const options = { cny: true, pricing: false, account: 0 }
const segments = NARRATION_SEGMENTS.slice(0, 1)

async function blocked(base: GenerationBase, reason: string, action: RegExp) {
  const view = await readBudget(base)
  assert.equal(view.pause_reason, reason)
  assert.match(view.pause_message ?? '', action)
  assert.partialDeepStrictEqual(view, { meter_only: true, paused: true, account: null })
  for (const row of view.rows) {
    assert.equal(row.pause_reason, reason)
    assert.equal(row.can_reserve, false)
    assert.match(row.basis, action)
    assert.ok(!('video_signature' in row))
  }
  assert.deepEqual(view.requests, [])
  assert.deepEqual(view.ledger_entries, [])
  assert.equal(submitOperations(base), 0)
}

async function checkPrerequisites(base: GenerationBase) {
  const { models, group, profileKey, ctx, project } = base
  const task = taskOf(
    await createTask(ctx, group, project, {
      name: '未选择模型',
      kind: 'narration',
      script: segments[0]!.text,
      segments,
      budget_cny: { currency: 'CNY', amount: '1' },
    }),
    201,
  )
  await blocked({ ...base, task }, 'MODEL_REQUIRED', /选择.*模型/u)
  models.setAuthorization(group.namespace, profileKey, 'revoked', null)
  await blocked(base, 'AUTHORIZATION_REVOKED', /授权.*撤销/u)
  models.setAuthorization(group.namespace, profileKey, 'active', null)
  models.setProfileEnabled(group.namespace, profileKey, false)
  await blocked(base, 'MODEL_DISABLED', /停用/u)
  models.setProfileEnabled(group.namespace, profileKey, true)
  models.publish(group.namespace, profileKey, { displayName: '新版合成视频' })
  await blocked(base, 'MODEL_CONFIG_CHANGED', /重新保存/u)
}

export function meteredCostScenario() {
  return withCostServer(true, async (env, cost) => {
    const draft = await narrationBase(env, 'jm-meter', { ...options, applyLibrary: false })
    await blocked(draft, 'MATERIAL_REQUIRED', /套用.*素材库/u)
    await assertSubmitBlocked(draft, 1, 'missing-library', 409, 'JM_MATERIAL_REQUIRED')
    await checkPrerequisites(draft)
    const empty = await narrationBase(env, 'jm-empty', { ...options, segments: [], applyLibrary: false })
    await blocked(empty, 'MATERIAL_REQUIRED', /套用.*素材库/u)
    const frozen = await narrationBase(env, 'jm-frozen', { ...options, applyLibrary: false })
    await checkFrozen(frozen)
    assert.equal(cost.quoteKey, '')

    const multi = await narrationBase(env, 'jm-multi', options)
    cost.estimate = '101.000000'
    cost.priceSource = 'admin'
    const later = await readBudget(multi)
    assert.equal(later.paused, false)
    assert.equal(later.task_budget, 100000000)
    assert.equal(later.rows[0]?.estimated_amount, 101000000)
    assert.equal(later.rows[0]?.can_reserve, true)
    assert.equal(later.rows[1]?.pause_reason, 'QUOTE_PENDING')
    assert.equal(submitOperations(multi), 0)
    const base = await narrationBase(env, 'jm-ready', { ...options, segments })
    cost.priceSource = 'provider'
    cost.estimate = '0.000000'
    const zero = await readBudget(base)
    assert.partialDeepStrictEqual(zero, {
      paused: false,
      estimated_total: 0,
      rows: [
        {
          price_source: 'provider',
          estimated_amount_cny: { currency: 'CNY', amount: '0.000000' },
          can_reserve: true,
        },
      ],
    })
    cost.priceSource = 'unknown'
    cost.priceVersion = 'jm-unknown'
    const unknown = await readBudget(base)
    assert.partialDeepStrictEqual(unknown, {
      paused: false,
      estimated_total: null,
      account: null,
      rows: [
        {
          price_source: 'unknown',
          estimated_amount_cny: null,
          can_reserve: true,
          price_version: 'jm-unknown',
        },
      ],
    })
    assert.match(unknown.rows[0]!.basis, /未知/u)
    assert.deepEqual(unknown.requests, [])
    assert.deepEqual(unknown.ledger_entries, [])
    assert.equal(submitOperations(base), 0)
    await confirmOnce(base)
    assert.equal(cost.submittedVersion, 'jm-unknown')
  })
}

async function confirmOnce(base: GenerationBase) {
  const input = { expectedVersion: base.task.version, segmentIndex: 1, idempotencyKey: 'meter-once' }
  const submit = (expectedPriceVersion: string) => submitGeneration(base, { ...input, expectedPriceVersion })
  assertJmError(await submit('jm-test-price'), base.group, 409, 'JM_BUDGET_REQUEST_CONFLICT')
  assert.equal(submitOperations(base), 0)
  assert.deepEqual((await readBudget(base)).requests, [])
  assert.equal(generationResponseOf(await submit('jm-unknown')).attempt?.status, 'succeeded')
  assert.equal(generationResponseOf(await submit('jm-unknown')).replayed, true)
  assert.equal(submitOperations(base), 1)
  const pending = await readBudget(base)
  assert.equal(pending.requests.length, 1)
  assert.partialDeepStrictEqual(pending, {
    paused: true,
    pause_reason: 'REVIEW_REQUIRED',
    reserved_total: 0,
    requests: [
      {
        price_source: 'unknown',
        estimated_amount_cny: null,
        reservation_id: null,
        review_reason: 'platform_usage_cost_pending',
        cost_state: 'pending',
        calculated_cny: null,
        charged_cny: null,
      },
    ],
  })
  assert.ok(pending.ledger_entries.length > 0)
  assert.ok(pending.ledger_entries.every((entry) => entry.kind === 'review'))
}

async function checkFrozen(base: GenerationBase) {
  const { models, group, task, profileKey } = base
  await configure(base, base.modelId)
  const fixture = { ...base, simulator: models }
  const key = 'old-reservation'
  const res = await reserveBudget(fixture, task.id, { segmentIndex: 2, idempotencyKey: key })
  assert.equal(res.status, 200, res.text)
  const reserved = await readBudget(base)
  assert.partialDeepStrictEqual(reserved, {
    pause_reason: 'SEGMENT_ACTIVE',
    reserved_total: 3000000,
    rows: [{ index: 2, can_reserve: false, pause_reason: 'SEGMENT_ACTIVE' }],
  })
  assert.equal(reserved.requests.length, 1)
  const review = await markBudgetReview(fixture, task.id, key, { reason: 'receipt_missing' })
  assert.equal(review.status, 200, review.text)
  const before = await readBudget(base)
  models.setAuthorization(group.namespace, profileKey, 'revoked', null)
  const after = await readBudget(base)
  assert.equal(after.pause_reason, 'REVIEW_REQUIRED')
  assert.equal(after.reserved_total, 3000000)
  assert.deepEqual(after.requests, before.requests)
  assert.deepEqual(after.ledger_entries, before.ledger_entries)
  assert.equal(submitOperations(base), 0)
}
