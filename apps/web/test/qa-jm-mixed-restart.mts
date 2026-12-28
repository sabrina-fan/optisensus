import assert from 'node:assert/strict'
import test, { type TestContext } from 'node:test'
import { setTimeout as waitForLease } from 'node:timers/promises'
import { services, create, type Mixed } from '../../api/test/qa-jm-mixed-runtime.mts'
import { settle } from '../../api/test/qa-jm-mixed-billing.mts'
import { attemptOfAttempt, generationResponseOf } from '../../api/test/support/jm-010-generation-fixtures.mts'

async function recover(t: TestContext, unpriced: boolean) {
  const base = await services(t, unpriced)
  const task = await create(base, unpriced ? '无价断流' : '丢回执')
  base.local.control.async = unpriced
  const trace = observeCrash(t, base)
  const request = { expectedVersion: task.applied.version, idempotencyKey: 'mixed-restart', segmentIndex: 1 }
  await assert.rejects(task.generate('submit', request), /fetch failed|socket|reset/iu)
  const { calls, received } = trace()
  assert.ok(received)
  assert.equal(calls.length, 1)
  const original = calls[0]!
  assert.ok(original.signed && original.key && original.invocationId && original.usageId)
  await base.restart()
  assert.equal(base.local.orders.length, 1)
  const held = await task.budget()
  assert.equal(held.reserved_total, unpriced ? 0 : 5000125)
  assert.equal(held.requests.length, 1)
  // 等待正式 90 秒提交租约自然过期，不修改数据库或应用时钟。
  await waitForLease(Math.max(0, received + 90100 - Date.now()))
  const a = attemptOfAttempt(await task.generate('refresh', {}))
  assert.equal(a.invocationId, original.invocationId)
  assert.deepEqual(calls, [original, { ...original, lookup: true, status: 200 }])
  return { base, task, calls, original, held, request, a }
}

test('丢回执后重启两端，只查同键原单', async (t) => {
  const { base, task, calls, original, held, request, a } = await recover(t, false)
  assert.equal(a.status, 'succeeded')
  const replay = generationResponseOf(await task.generate('submit', request))
  assert.equal(replay.replayed, true)
  assert.equal(replay.attempt?.attemptId, a.attemptId)
  await settle(base, task, a)
  const after = await task.budget()
  assert.equal(after.requests.length, 1)
  assert.equal(after.requests[0]?.usage_id, original.usageId)
  assert.equal(after.requests[0]?.reservation_id, held.requests[0]?.reservation_id)
  assert.equal(after.ledger_entries.filter((e) => e.kind === 'reserve').length, 1)
  assert.equal(calls.filter((c) => !c.lookup).length, 1)
  assert.equal(base.local.orders.length, 1)
})

function observeCrash(t: TestContext, base: Mixed) {
  const { env, api } = base
  const submit = env.urls.platformApi + '/v1/models/invocations'
  const forward = globalThis.fetch
  const calls: {
    key: string
    invocationId: string
    usageId: string
    lookup: boolean
    signed: boolean
    status: number
  }[] = []
  const pid = env.pids()[api.name]
  assert.ok(pid)
  let received = 0
  // 透明转发，真实中台已返回 202、网关尚未交付时终止本批业务进程。
  t.mock.method(globalThis, 'fetch', async (...args: Parameters<typeof fetch>) => {
    const r = await forward(...args)
    const url = args[0]
    if (typeof url !== 'string') return r
    const lookup = url.startsWith(submit + '/lookup?')
    if (url === submit || lookup) {
      const init = args[1]!
      const key = lookup
        ? new URL(url).searchParams.get('idempotencyKey')!
        : (JSON.parse(Buffer.from(init.body as Uint8Array).toString()) as { idempotencyKey: string })
            .idempotencyKey
      const { invocation } = (await r.clone().json()) as {
        invocation: { invocationId: string; usageId: string }
      }
      const signed = new Headers(init.headers).get('authorization')?.startsWith('Bearer ') === true
      calls.push({
        key,
        invocationId: invocation.invocationId,
        usageId: invocation.usageId,
        lookup,
        signed,
        status: r.status,
      })
      console.log(JSON.stringify(calls.at(-1)))
      if (!lookup && r.status === 202 && !received) {
        received = Date.now()
        process.kill(pid, 'SIGKILL')
      }
    }
    return r
  })
  return () => ({ calls, received })
}

test('JM-011 无价断流后双端重启，取消原单并核对迟扣和累计退款', async (t) => {
  const { base, task, calls, original, a } = await recover(t, true)
  assert.ok(['pending', 'running'].includes(a.status))
  const done = attemptOfAttempt(await task.generate('stop', { reason: '恢复后取消' }))
  assert.equal(done.status, 'cancelled')
  assert.equal(done.attemptId, a.attemptId)
  assert.equal(done.invocationId, original.invocationId)
  assert.equal(base.local.control.cancels, 1)
  await settle(base, task, done, true)
  const final = await task.budget()
  assert.equal(final.requests.length, 1)
  assert.equal(final.requests[0]?.usage_id, original.usageId)
  assert.equal(final.requests[0]?.reservation_id, null)
  assert.equal(final.ledger_entries.filter((e) => e.kind === 'reserve').length, 0)
  assert.equal(final.actual_spent_total, 1250000)
  assert.equal(final.account?.available_amount, 98750000)
  assert.equal(calls.filter((c) => !c.lookup).length, 1)
  assert.equal(base.local.orders.length, 1)
})
