import { asRecord } from '../lib/identity-client.ts'
import { updateMemberRole } from './support/permissions-web-api.mts'
import { configureWebModelBudget } from './support/model-budget-web-api.mts'
import { test } from 'node:test'
import assert from 'node:assert/strict'
import {
  setupImageCreationRuntime,
  IC007_REFS,
  IC007_PROFILES,
  projectAssetCount,
  type ImageCreationRuntime,
} from './support/ic-007-image-runtime.mts'

function record(value: unknown) {
  const result = asRecord(value)
  assert.ok(result)
  return result
}

function invocationId(value: unknown) {
  const id = record(value).invocationId
  assert.ok(typeof id === 'string' && id.length > 0)
  return id
}

function api(runtime: ImageCreationRuntime) {
  const { services, workspaceId, projectId, owner } = runtime
  const base = services.apiBase + '/v1/workbench/workspaces/' + workspaceId + '/workbenches/ic'
  async function call(
    body: unknown,
    action = '/recover',
    project = projectId,
    cookie = owner.cookie,
    root = base,
  ) {
    const response = await fetch(root + '/projects/' + project + '/models/generate' + action, {
      method: 'POST',
      headers: { Cookie: cookie, 'Content-Type': 'application/json' },
      body: JSON.stringify(body),
      redirect: 'error',
      signal: AbortSignal.timeout(5000),
    })
    return { status: response.status, data: record(await response.json()) }
  }
  async function usage() {
    const res = await fetch(base + '/usage/summary', {
      headers: { Cookie: owner.cookie },
      redirect: 'error',
      signal: AbortSignal.timeout(5000),
    })
    assert.equal(res.status, 200)
    const body = record(await res.json())
    const totals = record(body.totals)
    const { settledAmount, reservedAmount } = totals
    assert.ok(typeof settledAmount === 'number' && typeof reservedAmount === 'number')
    return { totals: { ...totals, settledAmount, reservedAmount }, counts: body.counts }
  }
  return { call, usage, base }
}
const request = {
  purpose: 'media.generate',
  profileKey: IC007_PROFILES.standard,
  kind: 'image',
  count: 1,
  expectedModel: { modelId: 'vendor-l-ic-image-v1', configVersion: 1 },
  parameters: { prompt: '合成山谷' },
  aspectRatio: '4:3',
  idempotencyKey: 'ic003-recovery-synthetic-order',
  references: [IC007_REFS.b, IC007_REFS.a].map(({ assetId, versionId }) => ({
    role: 'reference',
    assetId,
    versionId,
  })),
}
test('IC-003 项目原单只查，未受理不派发，已受理同号同归档且用量不变', { timeout: 90000 }, async (t) => {
  const runtime = await setupImageCreationRuntime(true)
  t.after(() => runtime.close())
  const { call, usage } = api(runtime)
  const sim = runtime.services.modelSimulator
  await configureWebModelBudget(runtime.services.apiBase, runtime.owner, {
    workspaceId: runtime.workspaceId,
    workbench: 'ic',
    model: request.expectedModel.modelId,
    operation: 'media.generate',
    terms: [{ unit: 'provider_fee_micros', estimateAmount: 100 }],
  })
  const before = await usage()
  const missing = await call(request)
  assert.equal(missing.status, 404)
  assert.equal(missing.data.code, 'MODEL_INVOCATION_NOT_FOUND')
  assert.deepEqual(await usage(), before)
  assert.equal(sim.operations.length, 0)
  const original = await call(request, '')
  assert.equal(original.status, 202)
  const paid = await usage()
  assert.equal(paid.totals.settledAmount - before.totals.settledAmount, 80)
  assert.ok(paid.totals.settledAmount > before.totals.settledAmount)
  const count = await projectAssetCount(runtime)
  for (const result of await Promise.all([call(request), call(request)])) {
    assert.equal(result.status, 200)
    assert.equal(result.data.replayed, true)
    assert.equal(invocationId(result.data.invocation), invocationId(original.data.invocation))
    assert.deepEqual(result.data.registered, original.data.registered)
  }
  await checkScope(runtime)
  await checkProof(runtime, invocationId(original.data.invocation))
  assert.equal(sim.operations.length, 1)
  assert.equal(await projectAssetCount(runtime), count)
  assert.deepEqual(await usage(), paid)
  await unsettled(runtime)
})

type Reply = Awaited<ReturnType<ReturnType<typeof api>['call']>>
function refused(reply: Reply, status: number) {
  assert.equal(reply.status, status)
  assert.equal(reply.data.invocation, undefined)
  assert.equal(reply.data.registered, undefined)
  assert.equal(reply.data.generation, undefined)
}

async function checkScope(runtime: ImageCreationRuntime) {
  const { base, call } = api(runtime)
  const { workspaceId, owner, viewer, services, projectId, otherProjectId } = runtime
  refused(await call(request, '/recover', projectId, viewer.cookie), 403)
  await updateMemberRole(services.apiBase, owner.cookie, workspaceId, viewer.userId, 'admin')
  refused(await call(request, '/recover', projectId, viewer.cookie), 404)
  refused(await call(request, '/recover', otherProjectId), 403)
  const other = await call(
    request,
    '/recover',
    projectId,
    owner.cookie,
    base.replace('/workbenches/ic', '/workbenches/cy'),
  )
  assert.ok([400, 403, 404].includes(other.status))
  assert.equal(other.data.invocation, undefined)
}

async function checkProof(runtime: ImageCreationRuntime, id: string) {
  const { call } = api(runtime)
  const sim = runtime.services.modelSimulator
  const original = sim.invocation(runtime.namespace, id)
  assert.ok(original)
  for (const change of [
    { parameters: { prompt: '改写原词' } },
    { aspectRatio: '1:1' },
    { references: [...request.references].reverse() },
    { idempotencyKey: 'ic003-other-order' },
    { expectedModel: { ...request.expectedModel, configVersion: 2 } },
    { profileKey: IC007_PROFILES.async },
    { expectedModel: { ...request.expectedModel, modelId: 'other' } },
  ])
    refused(await call({ ...request, ...change }), 404)
  for (const change of [
    { count: 2 },
    { kind: 'video' },
    { expectedModel: undefined },
    { invocationId: id },
  ]) {
    refused(await call({ ...request, ...change }), 400)
  }
  refused(
    await call({ ...request, references: [{ ...request.references[0], versionId: IC007_REFS.a.versionId }] }),
    403,
  )
  const otherId = 'cd6ac43c-69f0-4557-94e2-bfbc795e9294'
  const saved = { ...original }
  // 同键改参重提属于冲突。只查原单时，任何绑定不符都不得暴露其他调用。
  refused(await call({ ...request, aspectRatio: '1:1' }, ''), 409)
  for (const change of [
    { id: otherId },
    { inputDigest: 'f'.repeat(64) },
    { parameters: { prompt: '错误回执' } },
  ] as const) {
    Object.assign(original, change)
    try {
      const result = await call(request)
      refused(result, 404)
      assert.equal(result.data.code, 'MODEL_INVOCATION_NOT_FOUND')
      assert.ok(!JSON.stringify(result.data).includes(otherId))
    } finally {
      Object.assign(original, saved)
    }
  }
  sim.setAuthorization(runtime.namespace, request.profileKey, 'revoked', null)
  refused(await call(request), 403)
  sim.setAuthorization(runtime.namespace, request.profileKey, 'active', '2020-01-01T00:00:00.000Z')
  refused(await call(request), 403)
  sim.setAuthorization(runtime.namespace, request.profileKey, 'active', null)
  sim.failNext(503, 'PLATFORM_UNAVAILABLE')
  const unavailable = await call(request)
  assert.ok(unavailable.status >= 500)
  assert.equal(unavailable.data.invocation, undefined)
}

async function unsettled(runtime: ImageCreationRuntime) {
  const { call, usage } = api(runtime)
  const sim = runtime.services.modelSimulator
  const delayed = { ...request, idempotencyKey: 'ic003-recover-settlement' }
  const initial = await usage()
  sim.failNextUsageDetail(503, 'PLATFORM_UNAVAILABLE')
  const original = await call(delayed, '')
  assert.equal(original.status, 202)
  const reserved = await usage()
  assert.equal(reserved.totals.reservedAmount - initial.totals.reservedAmount, 100)
  const results = await Promise.all([call(delayed), call(delayed)])
  for (const result of results) {
    assert.equal(result.status, 200)
    assert.equal(invocationId(result.data.invocation), invocationId(original.data.invocation))
  }
  const paid = await usage()
  assert.equal(paid.totals.reservedAmount, initial.totals.reservedAmount)
  assert.equal(paid.totals.settledAmount - initial.totals.settledAmount, 80)
  assert.equal((await call(delayed)).status, 200)
  assert.deepEqual(await usage(), paid)
  assert.equal(sim.operations.length, 2)
  const absent = { ...request, idempotencyKey: 'ic003-recover-absent' }
  sim.failNextSubmit(503, 'PLATFORM_UNAVAILABLE')
  assert.ok((await call(absent, '')).status >= 500)
  const prior = sim.operations.slice()
  assert.equal(prior.length, 3)
  assert.equal(prior[2]?.outcome, 'failed')
  assert.equal(prior[2]?.providerRequestId, null)
  const unknown = await usage()
  const before = sim.requests.length
  refused(await call(absent), 404)
  assert.deepEqual(sim.operations, prior)
  assert.equal(sim.operations.filter((op) => op.outcome !== 'failed').length, 2)
  assert.ok(sim.requests.slice(before).every((r) => r.method === 'GET'))
  assert.deepEqual(await usage(), unknown)
}
