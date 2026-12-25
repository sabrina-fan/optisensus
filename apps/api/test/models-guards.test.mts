import assert from 'node:assert/strict'
import { after, before, test } from 'node:test'
import type { ApiResponse } from './support/identity-http-client.mts'
import {
  modelsPath,
  startModelHarness,
  type ModelHarness,
  type ModelScenario,
} from './support/mp-005-harness.mts'
import {
  assertApiError,
  assertNoInternalLeak,
  capabilitiesOf,
  invocationOf,
  seedChatDefaults,
  submitBody,
} from './support/mp-005-test-support.mts'
import {
  invalidInputBody,
  roleForbiddenBody,
  workbenchForbiddenBody,
} from './support/permissions-http-flow.mts'

let harness: ModelHarness

async function setupOwner(workbench: 'ic' | 'cy' = 'ic'): Promise<ModelScenario> {
  const scenario = await harness.newScenario(workbench)
  seedChatDefaults(harness.simulator, scenario.group.namespace)
  return scenario
}

function assertForbidden(response: ApiResponse, body: unknown): void {
  assert.equal(response.status, 403)
  assert.deepEqual(response.body, body)
}

function assertLocalRejected(response: ApiResponse, requestsBefore: number, ns: string): void {
  assert.equal(response.status, 400, response.text)
  assert.deepEqual(response.body, invalidInputBody)
  assertNoInternalLeak(response, ns)
  assert.equal(harness.simulator.requests.length, requestsBefore)
}

before(async () => {
  harness = await startModelHarness()
})

after(async () => {
  await harness.close()
})

test('MP-005 只读成员可查能力与查单，提交和取消返回角色拒绝', async () => {
  const sc = await setupOwner()
  const ns = sc.group.namespace
  const created = invocationOf(
    await harness.api(sc, '/invocations', { method: 'POST', body: submitBody('perm-1') }),
    202,
  )
  const invocationId = created.invocationId
  const viewer = await harness.addViewer(sc)
  const viewerCapabilities = await harness.api(sc, '/capabilities', { cookie: viewer.cookie })
  capabilitiesOf(viewerCapabilities)
  const viewerLookup = await harness.api(sc, `/invocations/${invocationId}`, {
    cookie: viewer.cookie,
  })
  assert.equal(invocationOf(viewerLookup, 200).invocationId, invocationId)

  const viewerSubmit = await harness.api(sc, '/invocations', {
    cookie: viewer.cookie,
    method: 'POST',
    body: submitBody('perm-viewer-submit'),
  })
  assertForbidden(viewerSubmit, roleForbiddenBody)
  assertNoInternalLeak(viewerSubmit, ns)
  const viewerCancel = await harness.api(sc, `/invocations/${invocationId}/cancel`, {
    cookie: viewer.cookie,
    method: 'POST',
    body: {},
  })
  assertForbidden(viewerCancel, roleForbiddenBody)
  assertNoInternalLeak(viewerCancel, ns)
})

test('MP-005 未登录请求返回 401，未授权工作台返回 403 且不泄露命名空间', async () => {
  const sc = await setupOwner()
  const ns = sc.group.namespace
  const anonymousGet = await harness.request(modelsPath(sc, '/capabilities'))
  assert.equal(anonymousGet.status, 401)
  const anonymousBody = anonymousGet.body as Record<string, unknown>
  assert.equal(typeof anonymousBody.code, 'string')
  assert.equal(typeof anonymousBody.message, 'string')
  assert.deepEqual(Object.keys(anonymousBody).sort(), ['code', 'message'])
  assertNoInternalLeak(anonymousGet, ns)
  const anonymousSubmit = await harness.request(modelsPath(sc, '/invocations'), {
    method: 'POST',
    body: submitBody('perm-anon'),
  })
  assert.equal(anonymousSubmit.status, 401)
  const anonymousCancel = await harness.request(
    modelsPath(sc, '/invocations/00000000-0000-4000-8000-000000000001/cancel'),
    { method: 'POST', body: {} },
  )
  assert.equal(anonymousCancel.status, 401)

  const foreignWorkbench = await harness.request(
    `/v1/workbench/workspaces/${sc.group.workspaceId}/workbenches/jm/models/capabilities`,
    { cookie: sc.group.account.cookie },
  )
  assertForbidden(foreignWorkbench, workbenchForbiddenBody)
  assertNoInternalLeak(foreignWorkbench, ns)
})

test('MP-005 跨范围查单、取消与跨工作台访问均被拒绝且不泄露其他调用', async () => {
  const sc = await setupOwner()
  const ns = sc.group.namespace
  const created = invocationOf(
    await harness.api(sc, '/invocations', { method: 'POST', body: submitBody('scope-1') }),
    202,
  )
  const other = await harness.newScenario('cy')
  assert.deepEqual(
    capabilitiesOf(await harness.api(other, '/capabilities')).map((item) => item.profileKey),
    ['chat-default'],
  )
  const crossLookup = await harness.api(other, `/invocations/${created.invocationId}`)
  assertApiError(crossLookup, 404, 'MODEL_INVOCATION_NOT_FOUND', '模型调用不存在')
  assertNoInternalLeak(crossLookup, ns)
  const crossCancel = await harness.api(other, `/invocations/${created.invocationId}/cancel`, {
    method: 'POST',
    body: {},
  })
  assertApiError(crossCancel, 404, 'MODEL_INVOCATION_NOT_FOUND', '模型调用不存在')
  assertNoInternalLeak(crossCancel, ns)
  const wrongOwner = await harness.request(
    `/v1/workbench/workspaces/${other.group.workspaceId}/workbenches/cy/models/capabilities`,
    { cookie: sc.group.account.cookie },
  )
  assertForbidden(wrongOwner, workbenchForbiddenBody)
})

test('MP-005 非法查询、身份或密钥字段在入口被拒绝且不触达中台', async () => {
  const sc = await setupOwner()
  const ns = sc.group.namespace
  const requestsBefore = harness.simulator.requests.length
  const badQueries = [
    '/capabilities?unknown=1',
    '/capabilities?purpose=',
    '/capabilities?purpose=Text%20Generate',
    '/capabilities?purpose=text.generate&extra=1',
  ]
  for (const suffix of badQueries) {
    assertLocalRejected(await harness.api(sc, suffix), requestsBefore, ns)
  }
  const valid = submitBody('local-1')
  const variants: unknown[] = [
    { ...valid, namespace: ns },
    { ...valid, userId: sc.group.account.userId },
    { ...valid, actorId: sc.group.account.userId },
    { ...valid, secret: 'synthetic-secret-injected' },
    { ...valid, credentialAlias: 'vendor-a' },
    { purpose: 'text.generate', profileKey: 'chat-default', idempotencyKey: 'local-2' },
    { ...valid, idempotencyKey: undefined },
    { ...valid, purpose: 'Text Generate' },
    { ...valid, purpose: '' },
    { ...valid, profileKey: 'bad key' },
    { ...valid, profileKey: 'x'.repeat(129) },
    { ...valid, idempotencyKey: 'bad key' },
    { ...valid, parameters: [] },
    { ...valid, parameters: 'prompt' },
    { ...valid, input: [] },
    { ...valid, input: null },
    [],
    {},
  ]
  for (const body of variants) {
    assertLocalRejected(await harness.api(sc, '/invocations', { method: 'POST', body }), requestsBefore, ns)
  }
  assert.equal(harness.simulator.requests.length, requestsBefore)
})

test('MP-005 非法调用编号与非空取消体被拒绝，合法请求随后正常触达', async () => {
  const sc = await setupOwner()
  const ns = sc.group.namespace
  const requestsBefore = harness.simulator.requests.length
  const validId = '00000000-0000-4000-8000-000000000001'
  assertLocalRejected(await harness.api(sc, '/invocations/bad%20id'), requestsBefore, ns)
  assertLocalRejected(await harness.api(sc, '/invocations/bad%21id'), requestsBefore, ns)
  assertLocalRejected(
    await harness.api(sc, `/invocations/${validId}/cancel`, {
      method: 'POST',
      body: { reason: 'tamper' },
    }),
    requestsBefore,
    ns,
  )
  assertLocalRejected(
    await harness.api(sc, `/invocations/${validId}/cancel`, { method: 'POST', body: ['tamper'] }),
    requestsBefore,
    ns,
  )
  assertLocalRejected(
    await harness.api(sc, '/invocations/bad%20id/cancel', { method: 'POST', body: {} }),
    requestsBefore,
    ns,
  )
  assert.equal(harness.simulator.requests.length, requestsBefore)
  const accepted = await harness.api(sc, '/invocations', {
    method: 'POST',
    body: submitBody('local-1'),
    headers: { 'x-trace-id': 'trace-models-local-02' },
  })
  invocationOf(accepted, 202)
  assert.equal(harness.simulator.requests.length, requestsBefore + 1)
})
