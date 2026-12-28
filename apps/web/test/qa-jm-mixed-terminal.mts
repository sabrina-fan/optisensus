import assert from 'node:assert/strict'
import test from 'node:test'
import { services, create } from '../../api/test/qa-jm-mixed-runtime.mts'
import { settle } from '../../api/test/qa-jm-mixed-billing.mts'
import { attemptOfAttempt } from '../../api/test/support/jm-010-generation-fixtures.mts'
for (const terminal of ['cancelled', 'failed']) {
  test('JM 混价 无价原单迟到实扣和累计退款 ' + terminal, async (t) => {
    const base = await services(t, true)
    const task = await create(base, terminal)
    const { control, orders } = base.local
    control.async = true
    const request = {
      expectedVersion: task.applied.version,
      idempotencyKey: 'mixed-' + terminal,
      segmentIndex: 1,
    }
    const first = attemptOfAttempt(await task.generate('submit', request))

    assert.ok(['running', 'pending'].includes(first.status))
    control.failed = terminal === 'failed'
    const done = attemptOfAttempt(
      await (control.failed
        ? task.generate('refresh', { attemptId: first.attemptId })
        : task.generate('stop', { reason: '合成停止' })),
    )
    const pending = await task.budget()
    assert.equal(pending.requests.length, 1)
    assert.partialDeepStrictEqual(pending, {
      reserved_total: 0,
      actual_spent_total: 0,
      requests: [{ status: 'review_required', reservation_id: null, price_source: 'unknown' }],
    })
    assert.equal(done.invocationId, first.invocationId)
    assert.equal(done.attemptId, first.attemptId)
    t.diagnostic(
      JSON.stringify({
        status: done.status,
        invocation: done.invocationId,
        usage: pending.requests[0]?.usage_id,
      }),
    )
    assert.equal(done.status, terminal)
    assert.equal(control.cancels, control.failed ? 0 : 1)
    await settle(base, task, done, true)
    const final = await task.budget()
    assert.equal(
      final.ledger_entries.some((e) => e.kind === 'reserve'),
      false,
    )
    assert.equal(final.requests.length, 1)
    assert.equal(final.account?.available_amount, 98750000)
    assert.equal(orders.length, 1)
  })
}
