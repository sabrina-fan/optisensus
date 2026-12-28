import { openingIdFor } from './support/permissions-http-flow.mts'
import assert from 'node:assert/strict'
import { after, before, test } from 'node:test'
import { configureTestModelBudget } from './support/model-budget-test-api.mts'
import { usagePath, type SummaryView } from './support/budgeted-call-http-fixtures.mts'
import * as flow from './support/mp-005-generation-flow.mts'
import { projectModelsPath } from './support/mp-005-harness.mts'

let fx: flow.GenerationFixture
before(async () => {
  fx = await flow.startGenerationFixture()
})
after(async () => {
  await fx?.close()
})

const pin = { modelId: 'vendor-l-image-v1', configVersion: 1 }
function preflight(body: unknown) {
  return fx.harness.request(projectModelsPath(fx.sc, fx.projectA.id, '/generate/preflight'), {
    method: 'POST',
    body,
    cookie: fx.sc.group.account.cookie,
  })
}
function submit(body: unknown) {
  return flow.postGeneration(fx, fx.projectA.id, body)
}

test('预检接受精确版本，拒绝错误型号、版本以及畸形锁，未锁定调用方沿用原协议', async () => {
  const request = flow.generationBody('qa-ic-pre')
  assert.equal((await preflight(request)).status, 200)
  assert.equal((await preflight({ ...request, expectedModel: pin })).status, 200)
  for (const expectedModel of [
    { ...pin, modelId: 'other' },
    { ...pin, configVersion: 2 },
  ]) {
    const result = await preflight({ ...request, expectedModel })
    assert.equal(result.status, 409)
    assert.match(result.text, /MODEL_CONFIG_CHANGED/u)
  }
  const before = fx.harness.simulator.requests.length
  for (const expectedModel of [
    null,
    [],
    {},
    true,
    { modelId: 'a' },
    { ...pin, extra: 1 },
    ...['', ' x', 'a'.repeat(129)].map((modelId) => ({ ...pin, modelId })),
    ...[0, -1, 1.5, '1', Number.MAX_SAFE_INTEGER + 1].map((configVersion) => ({ ...pin, configVersion })),
  ]) {
    const body = { ...request, expectedModel }
    assert.equal((await preflight(body)).status, 400)
    assert.equal((await submit(body)).status, 400)
  }
  assert.equal(fx.harness.simulator.requests.length, before)
})

test('预检后同型号换版拒绝新单，原单查单与原键恢复仍返回已受理版本', async () => {
  const { account, workspaceId } = fx.sc.group
  await configureTestModelBudget(fx.harness.base, account, {
    entitlementId: openingIdFor(fx.sc.group.namespace),
    workspaceId,
    workbench: 'ic',
    model: pin.modelId,
    operation: 'media.generate',
    terms: [{ unit: 'total_tokens', estimateAmount: 100 }],
  })
  const readUsage = async () => {
    const response = await fx.harness.request(usagePath(fx.sc, '/summary'), { cookie: account.cookie })
    assert.equal(response.status, 200)
    return response.body as SummaryView
  }
  const accepted = flow.generationBody('qa-ic-accepted', { expectedModel: pin })
  const original = flow.generationResponseOf(await submit(accepted), 202)
  const next = flow.generationBody('qa-ic-race', { expectedModel: pin })
  assert.equal((await preflight(next)).status, 200)
  const sim = fx.harness.simulator
  const count = sim.operations.length
  assert.equal(sim.publish(fx.ns, 'image-default', { modelId: pin.modelId }), 2)
  const refused = await submit(next)
  assert.equal(refused.status, 409)
  assert.match(refused.text, /MODEL_CONFIG_CHANGED/u)
  assert.equal(sim.operations.length, count)
  const usage = await readUsage()
  assert.deepEqual(usage.reservations.map((r) => r.status).sort(), ['released', 'settled'])
  assert.equal(usage.totals.reservedAmount, 0)
  assert.equal(usage.totals.settledAmount, 70)
  const replay = flow.generationResponseOf(await submit(accepted), 200)
  assert.equal(replay.replayed, true)
  assert.equal(replay.invocation.invocationId, original.invocation.invocationId)
  assert.equal(replay.invocation.configVersion, 1)
  assert.deepEqual(replay.registered, original.registered)
  assert.equal(sim.operations.length, count)
  const collected = flow.generationResponseOf(
    await flow.collectGeneration(fx, fx.projectA.id, original.invocation.invocationId),
    200,
  )
  assert.equal(collected.invocation.configVersion, 1)
  assert.deepEqual((await readUsage()).totals, usage.totals)
  const legacy = flow.generationResponseOf(await submit(flow.generationBody('qa-ic-old')), 202)
  assert.equal(legacy.invocation.configVersion, 2)
})
