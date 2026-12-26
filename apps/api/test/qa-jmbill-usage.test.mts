import assert from 'node:assert/strict'
import { test } from 'node:test'
import { parseUnifiedUsageDetail } from '../src/unified-usage.ts'
import {
  ASYNC_MODEL,
  COMPUTE,
  FEE,
  TOKENS_MODEL,
  account,
  configureModelBudget,
  newModelScenario,
  platformUsage,
  submission,
  reservationsByUsage,
  submit,
  summary,
  activeHarness as harness,
  useBudgetHarness,
} from './support/budgeted-call-http-fixtures.mts'

useBudgetHarness()

for (const cancelled of [false, true]) {
  test(`通用预算：${cancelled ? '异步取消' : '只报 token'}没有费用凭据时保留预留并待核`, async () => {
    const modelId = cancelled ? ASYNC_MODEL : TOKENS_MODEL
    const sc = await newModelScenario({ modelId, usageShape: 'tokens-only' })
    await configureModelBudget(sc, modelId)
    const invocation = submission(await submit(sc, 'qa-bill-unknown'))
    assert.ok(invocation.usageId && invocation.providerRequestId)
    if (cancelled) {
      const result = await harness.api(sc, `/invocations/${invocation.invocationId}/cancel`, {
        method: 'POST',
        body: {},
      })
      assert.equal(result.status, 202, result.text)
    }
    const path = `/v1/usage/${invocation.usageId}`
    const response = await platformUsage(sc.group.namespace, path + '/detail')
    const detail = parseUnifiedUsageDetail(response.body)
    assert.ok(detail)
    assert.equal(detail.subjectKind, 'model_invocation')
    assert.equal(detail.subjectId, invocation.invocationId)
    assert.equal(detail.executionId, null)
    assert.equal(detail.state, 'unknown')
    assert.equal(detail.quantity, 0)
    assert.equal((await platformUsage(sc.group.namespace, path)).body.state, 'unknown')
    assert.equal(detail.receipts.length, 1)
    const receipt = detail.receipts[0]!
    assert.equal(receipt.executionId, null)
    assert.equal(receipt.usageId, invocation.usageId)
    assert.equal(receipt.providerRequestId, invocation.providerRequestId)
    assert.equal(receipt.outcome, cancelled ? 'cancelled' : 'succeeded')
    assert.deepEqual(
      receipt.meters.find((m) => m.unit === FEE),
      { unit: FEE, quantity: null, source: 'unknown' },
    )
    assert.deepEqual(
      detail.totals.find((t) => t.unit === FEE),
      { unit: FEE, measured: null, estimated: null, unknownCount: 1 },
    )
    const view = await summary(sc)
    const held = reservationsByUsage(view, invocation.usageId)
    assert.equal(held.length, 2)
    assert.ok(held.every((r) => r.status === 'reserved' && r.measuredQuantity === null))
    assert.equal(account(view, FEE, modelId).reservedAmount, 100)
    assert.equal(account(view, COMPUTE, modelId).reservedAmount, 50)
    assert.equal(
      view.ledgerEntries.filter((e) => e.kind === 'review' && e.reason === 'platform_usage_unknown').length,
      2,
    )
    assert.equal(
      view.ledgerEntries.some((e) => e.kind === 'settle' || e.kind === 'release'),
      false,
    )
  })
}
