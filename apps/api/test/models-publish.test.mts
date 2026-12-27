import { SIM005_VERSION } from './support/mp-005-simulator-types.mts'
import assert from 'node:assert/strict'
import { after, before, test } from 'node:test'
import { identityConfig } from './support/identity-http-fixtures.mts'
import { startModelHarness, type ModelHarness, type ModelScenario } from './support/mp-005-harness.mts'
import {
  assertApiError,
  assertNoInternalLeak,
  assertServiceClaims,
  capabilitiesOf,
  invocationOf,
  profileOf,
  seedChatDefaults,
  seedCredential,
  submitBody,
  submitResultOf,
  type InvocationView,
  type SubmitBody,
} from './support/mp-005-test-support.mts'

let harness: ModelHarness
let sc: ModelScenario
let ns: string
let task1: InvocationView
let task2: InvocationView
let task3: InvocationView
let task4: InvocationView
let task3Body: SubmitBody

function post(body: SubmitBody, traceHeader?: string) {
  return harness.api(sc, '/invocations', {
    method: 'POST',
    body,
    ...(traceHeader === undefined ? {} : { headers: { 'x-trace-id': traceHeader } }),
  })
}

function getInvocation(invocationId: string) {
  return harness.api(sc, `/invocations/${invocationId}`)
}

before(async () => {
  harness = await startModelHarness()
  sc = await harness.newScenario('ic')
  ns = sc.group.namespace
  seedChatDefaults(harness.simulator, ns)
  seedCredential(harness.simulator, ns, 'vendor-b', 'mock', 'mock')
})

after(async () => {
  await harness.close()
})

test('MP-005 初版提交异步任务，默认参数与服务身份上下文正确', async () => {
  const firstBody = submitBody('task-1', { parameters: { prompt: '合成请求一' } })
  const firstResponse = await post(firstBody, 'trace-models-submit-01')
  const first = submitResultOf(firstResponse, 202)
  assert.equal(first.replayed, false)
  task1 = first.invocation
  assert.equal(task1.status, 'pending')
  assert.equal(task1.configVersion, 1)
  assert.equal(task1.modelId, 'vendor-a-async-v1')
  assert.equal(task1.provider, 'http')
  assert.equal(task1.credentialAlias, 'vendor-a')
  assert.deepEqual(task1.parameters, { prompt: '合成请求一', temperature: 0.2 })
  assert.equal(task1.output, null)
  assert.equal(task1.usage, null)
  assert.equal(task1.completedAt, null)
  assert.equal(task1.cancelRequested, false)
  assert.equal(task1.error, null)
  assert.match(task1.inputDigest, /^[0-9a-f]{64}$/u)
  assert.ok(task1.providerRequestId)
  assertNoInternalLeak(firstResponse, ns)
  const record = harness.simulator.requests.at(-1)
  assert.ok(record)
  assert.equal(record.method, 'POST')
  assert.equal(record.path, '/v1/models/invocations')
  assert.equal(record.traceHeader, 'trace-models-submit-01')
  assertServiceClaims(record, ns, sc.group.account.userId, 'platform.probe model.execute')
  assert.deepEqual(record.body, {
    contractVersion: SIM005_VERSION,
    context: {
      clientId: identityConfig.clientId,
      environment: 'test',
      tenantId: identityConfig.tenantId,
      namespace: ns,
      actorId: sc.group.account.userId,
      traceId: 'trace-models-submit-01',
    },
    ...firstBody,
  })
})

test('MP-005 初版第二个异步任务保持等待，随后记录在发布前版本', async () => {
  task2 = invocationOf(await post(submitBody('task-2', { parameters: { prompt: '合成请求二' } })), 202)
  assert.equal(task2.status, 'pending')
  assert.equal(task2.configVersion, 1)
  assert.equal(task2.modelId, 'vendor-a-async-v1')
})

test('MP-005 发布 v2 后新任务使用新模型、新凭据与新参数', async () => {
  const version2 = harness.simulator.publish(ns, 'chat-default', {
    modelId: 'vendor-b-sync-v2',
    provider: 'mock',
    credentialAlias: 'vendor-b',
    capabilities: ['text.generate', 'vision.analyze', 'audio.transcribe'],
    parameters: {
      prompt: { type: 'string', required: true },
      maxTokens: { type: 'integer', min: 1, max: 500, default: 64 },
    },
  })
  assert.equal(version2, 2)
  const profiles = capabilitiesOf(await harness.api(sc, '/capabilities?purpose=text.generate'))
  const profile = profileOf(profiles, 'chat-default')
  assert.equal(profile.configVersion, 2)
  assert.equal(profile.modelId, 'vendor-b-sync-v2')
  assert.equal(profile.provider, 'mock')
  assert.deepEqual(profile.capabilities, ['text.generate', 'vision.analyze', 'audio.transcribe'])
  task3Body = submitBody('task-3', {
    parameters: { prompt: '第二版请求' },
    input: { messages: [{ role: 'user', content: '第二版输入' }] },
  })
  task3 = invocationOf(await post(task3Body), 202)
  assert.equal(task3.status, 'succeeded')
  assert.equal(task3.configVersion, 2)
  assert.equal(task3.modelId, 'vendor-b-sync-v2')
  assert.equal(task3.provider, 'mock')
  assert.equal(task3.credentialAlias, 'vendor-b')
  assert.deepEqual(task3.parameters, { prompt: '第二版请求', maxTokens: 64 })
  assert.deepEqual(task3.output, {
    text: 'synthetic:vendor-b-sync-v2:v2',
    parameters: { prompt: '第二版请求', maxTokens: 64 },
  })
  assert.deepEqual(task3.usage, {
    inputTokens: 4,
    outputTokens: 2,
    totalTokens: 6,
    providerFeeMicros: 0,
  })
  assert.equal(task3.error, null)
  assert.ok(task3.completedAt)
  const operation = harness.simulator.operations.at(-1)
  assert.equal(operation?.kind, 'submit')
  assert.equal(operation?.modelId, 'vendor-b-sync-v2')
  assert.equal(operation?.configVersion, 2)
  assert.equal(operation?.credentialAlias, 'vendor-b')
})

test('MP-005 同一幂等键重放返回原调用且不重复触达，不同参数报 409', async () => {
  const operationsAfterSync = harness.simulator.operations.length
  const replay = await post(task3Body)
  const replayed = submitResultOf(replay, 200)
  assert.equal(replayed.replayed, true)
  assert.equal(replayed.invocation.invocationId, task3.invocationId)
  assert.deepEqual(replayed.invocation.output, task3.output)
  assert.equal(harness.simulator.operations.length, operationsAfterSync)
  assertApiError(
    await post({ ...task3Body, parameters: { prompt: '不同参数' } }),
    409,
    'MODEL_IDEMPOTENCY_CONFLICT',
    '幂等键对应不同请求',
  )
  assert.equal(harness.simulator.operations.length, operationsAfterSync)
})

test('MP-005 回退 v3 后新任务沿用 v1 配置，v2 已完成任务保持原记录', async () => {
  const version3 = harness.simulator.rollback(ns, 'chat-default', 1)
  assert.equal(version3, 3)
  const profiles = capabilitiesOf(await harness.api(sc, '/capabilities?purpose=text.generate'))
  const profile = profileOf(profiles, 'chat-default')
  assert.equal(profile.configVersion, 3)
  assert.equal(profile.modelId, 'vendor-a-async-v1')
  assert.equal(profile.provider, 'http')
  assert.deepEqual(profile.capabilities, ['text.generate', 'vision.analyze'])
  task4 = invocationOf(await post(submitBody('task-4', { parameters: { prompt: '回退后请求' } })), 202)
  assert.equal(task4.configVersion, 3)
  assert.equal(task4.modelId, 'vendor-a-async-v1')
  assert.equal(task4.credentialAlias, 'vendor-a')
  assert.equal(task4.status, 'pending')
  const lookupTask3 = invocationOf(await getInvocation(task3.invocationId), 200)
  assert.equal(lookupTask3.configVersion, 2)
  assert.equal(lookupTask3.modelId, 'vendor-b-sync-v2')
  assert.equal(lookupTask3.credentialAlias, 'vendor-b')
  assert.deepEqual(lookupTask3.output, task3.output)
})

test('MP-005 原任务跨发布与回退仍按固定 v1 配置和凭据查单', async () => {
  const lookupResponse = await getInvocation(task2.invocationId)
  const lookedUp = invocationOf(lookupResponse, 200)
  assert.equal(lookedUp.status, 'succeeded')
  assert.equal(lookedUp.configVersion, 1)
  assert.equal(lookedUp.modelId, 'vendor-a-async-v1')
  assert.equal(lookedUp.credentialAlias, 'vendor-a')
  assert.deepEqual(lookedUp.output, {
    text: 'synthetic:vendor-a-async-v1:v1',
    parameters: { prompt: '合成请求二', temperature: 0.2 },
  })
  assert.equal(lookedUp.usage?.totalTokens, 6)
  assert.ok(lookedUp.completedAt)
  const operation = harness.simulator.operations.at(-1)
  assert.equal(operation?.kind, 'lookup')
  assert.equal(operation?.invocationId, task2.invocationId)
  assert.equal(operation?.modelId, 'vendor-a-async-v1')
  assert.equal(operation?.configVersion, 1)
  assert.equal(operation?.credentialAlias, 'vendor-a')
  assertNoInternalLeak(lookupResponse, ns)

  const lookupTask1 = invocationOf(await getInvocation(task1.invocationId), 200)
  assert.equal(lookupTask1.configVersion, 1)
  assert.equal(lookupTask1.modelId, 'vendor-a-async-v1')
  assert.deepEqual(lookupTask1.output, {
    text: 'synthetic:vendor-a-async-v1:v1',
    parameters: { prompt: '合成请求一', temperature: 0.2 },
  })

  const lookupTask4 = invocationOf(await getInvocation(task4.invocationId), 200)
  assert.equal(lookupTask4.configVersion, 3)
  assert.equal(lookupTask4.modelId, 'vendor-a-async-v1')
  assert.deepEqual(lookupTask4.output, {
    text: 'synthetic:vendor-a-async-v1:v3',
    parameters: { prompt: '回退后请求', temperature: 0.2 },
  })
  assert.equal(harness.simulator.operations.at(-1)?.configVersion, 3)
})
