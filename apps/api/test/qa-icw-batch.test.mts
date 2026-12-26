import assert from 'node:assert/strict'
import { test } from 'node:test'
import { setup, startRun, runOf } from './support/ic-006-image-workflow-support.mts'
import { startModelHarness } from './support/mp-005-harness.mts'

test('系列批次允许 2 到 20 张，逐张派发，重放不重复消费，普通批次仍限 2 到 8 项', async (t) => {
  const harness = await startModelHarness()
  t.after(() => harness.close())
  const submissions = () =>
    harness.simulator.requests.filter((r) => r.method === 'POST' && r.path === '/v1/models/invocations')

  const state = await setup(harness, { profileKey: 'image-default', count: 2, aspectRatio: '9:16' }, '系列')
  harness.simulator.publish(state.sc.group.namespace, 'image-default', {
    parameters: { prompt: { type: 'string', required: true } },
  })
  const send = (n: number, series = true) =>
    startRun(
      harness,
      state,
      'series-' + n + '-' + String(series),
      Array.from({ length: n }, (_, i) => ({
        variables: { subject: '海' },
        ...(series ? { seriesPrompt: '海 ' + i } : {}),
      })),
    )
  const start = submissions().length
  for (const n of [1, 9]) assert.equal((await send(n, false)).status, 400)
  for (const n of [0, 21]) assert.equal((await send(n)).status, 400)
  assert.equal(submissions().length, start)
  for (const n of [2, 20]) {
    const run = runOf(await send(n), 202)
    assert.equal(run.items.length, n)
    assert.equal(run.status, 'succeeded', JSON.stringify(run.items[0]?.error))
    assert.equal(new Set(run.items.map((item) => item.invocation?.invocationId)).size, n)
    assert.ok(run.items.every((item) => item.result?.registered.length === 1))
    await harness.restart()
    assert.deepEqual(runOf(await send(n)).items, run.items)
  }
  assert.equal(submissions().length - start, 22)
})
