import assert from 'node:assert/strict'
import { test } from 'node:test'
import { usagePath, type SummaryView } from './support/budgeted-call-http-fixtures.mts'
import { configureTestModelBudget } from './support/model-budget-test-api.mts'
import { openingIdFor } from './support/permissions-http-flow.mts'
import { projectModelsPath } from './support/mp-005-harness.mts'
import * as flow from './support/mp-005-generation-flow.mts'

const profileKey = 'workflow-default'
const modelId = 'vendor-l-workflow-v1'
const order = flow.generationBody('node-workflow-1', {
  profileKey,
  expectedModel: { modelId, configVersion: 1 },
  kind: 'workflow',
  workflow: { key: 'restyle', version: 'v1' },
})

async function usage(fx: flow.GenerationFixture) {
  const result = await fx.harness.request(usagePath(fx.sc, '/summary'), {
    cookie: fx.sc.group.account.cookie,
  })
  assert.equal(result.status, 200)
  const { reservations, ledgerEntries } = result.body as SummaryView
  return { reservations, ledgerEntries }
}

test('IC-NODE-WORKFLOW 未发布版本预检及直接送单在预算预留前拒绝', async (t) => {
  const fx = await flow.startGenerationFixture()
  t.after(() => fx.close())
  const { harness, sc, projectA } = fx
  await configureTestModelBudget(harness.base, sc.group.account, {
    entitlementId: openingIdFor(fx.ns),
    workspaceId: sc.group.workspaceId,
    workbench: 'ic',
    model: modelId,
    operation: 'media.generate',
  })
  const initial = await usage(fx)
  const { simulator } = harness
  const count = () => simulator.operations.filter((entry) => entry.kind === 'submit').length
  const before = count()
  const bad = { ...order, workflow: { key: 'restyle', version: 'v2' } }
  const preflight = await harness.request(projectModelsPath(sc, projectA.id, '/generate/preflight'), {
    method: 'POST',
    cookie: sc.group.account.cookie,
    body: bad,
  })
  const rejected = await flow.postGeneration(fx, projectA.id, bad)
  assert.deepEqual([preflight.status, rejected.status, await usage(fx)], [422, 422, initial])

  const submit = (input: Record<string, unknown>) =>
    flow.postGeneration(fx, projectA.id, { ...order, ...input })
  const ref = flow.generationReference
  const stale = await submit({ references: [ref('reference', flow.GEN_DELETED, flow.GEN_DELETED_VERSION)] })
  assert.equal(stale.status, 403, stale.text)
  const wrong = await submit({ references: [ref('first_frame', flow.GEN_VIDEO, flow.GEN_VIDEO_VERSION)] })
  assert.equal(wrong.status, 422, wrong.text)
  simulator.setAuthorization(fx.ns, profileKey, 'revoked', null)
  assert.equal((await submit({})).status, 403)
  simulator.setAuthorization(fx.ns, profileKey, 'active', null)
  assert.equal(count(), before)
  assert.deepEqual(await usage(fx), initial)
  const original = flow.generationResponseOf(await submit({}), 202)
  assert.equal(original.invocation.status, 'succeeded')
  const settled = await usage(fx)
  assert.ok(settled.reservations.length > 0)
  const configVersion = simulator.publish(fx.ns, profileKey, {
    generation: {
      kinds: ['workflow'],
      maxCount: 1,
      maxReferences: 0,
      workflows: [],
      aspectRatios: [],
      resolutions: [],
      referenceRoles: [],
    },
  })
  assert.equal((await submit({ idempotencyKey: 'changed' })).status, 409)
  const empty = await submit({ idempotencyKey: 'empty', expectedModel: { modelId, configVersion } })
  assert.equal(empty.status, 422, empty.text)
  const replay = flow.generationResponseOf(await submit({}), 200)
  assert.equal(replay.invocation.invocationId, original.invocation.invocationId)
  assert.deepEqual(replay.registered, original.registered)
  assert.equal(count(), before + 1)
  assert.deepEqual(await usage(fx), settled)
})
