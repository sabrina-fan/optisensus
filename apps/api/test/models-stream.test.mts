import { SIM005_VERSION } from './support/mp-005-simulator-types.mts'
import assert from 'node:assert/strict'
import { after, before, test } from 'node:test'
import type { ApiResponse } from './support/identity-http-client.mts'
import { identityConfig } from './support/identity-http-fixtures.mts'
import { parseModelSse, seedLProfiles } from './support/mp-005-l-fixtures.mts'
import { startModelHarness, type ModelHarness, type ModelScenario } from './support/mp-005-harness.mts'
import {
  assertApiError,
  assertNoInternalLeak,
  assertServiceClaims,
  submitBody,
  type InvocationView,
} from './support/mp-005-test-support.mts'
import { invalidInputBody, roleForbiddenBody } from './support/permissions-http-flow.mts'

let harness: ModelHarness
let sc: ModelScenario
let ns: string

function stream(body: unknown, traceHeader?: string) {
  return harness.api(sc, '/invocations/stream', {
    method: 'POST',
    body,
    headers: {
      Accept: 'text/event-stream',
      ...(traceHeader === undefined ? {} : { 'x-trace-id': traceHeader }),
    },
  })
}

function assertSseResponse(response: ApiResponse): void {
  assert.equal(response.status, 200, response.text)
  assert.match(response.headers.get('content-type') ?? '', /^text\/event-stream/u)
  assert.equal(response.headers.get('cache-control'), 'no-store, no-transform')
}

function completedInvocation(response: ApiResponse): InvocationView {
  assertSseResponse(response)
  const events = parseModelSse(response.text)
  assert.equal(events.at(-1)?.event, 'completed')
  assert.equal(events.at(-1)?.data.status, 'ok')
  return events.at(-1)?.data.invocation as InvocationView
}

before(async () => {
  harness = await startModelHarness()
  sc = await harness.newScenario('ic')
  ns = sc.group.namespace
  seedLProfiles(harness.simulator, ns)
})

after(async () => {
  await harness.close()
})

function assertStreamChunks(events: ReturnType<typeof parseModelSse>): InvocationView {
  assert.deepEqual(
    events.map((item) => item.event),
    ['chunk', 'chunk', 'completed'],
  )
  const invocation = events[2]?.data.invocation as InvocationView
  assert.deepEqual(events[0]?.data, {
    status: 'ok',
    invocationId: invocation.invocationId,
    index: 0,
    delta: '合成',
  })
  assert.deepEqual(events[1]?.data, {
    status: 'ok',
    invocationId: invocation.invocationId,
    index: 1,
    delta: '字幕',
  })
  assert.equal(events[2]?.data.replayed, false)
  return invocation
}

function assertStreamInvocation(invocation: InvocationView): void {
  assert.equal(invocation.status, 'succeeded')
  assert.equal(invocation.profileKey, 'stream-basic')
  assert.equal(invocation.modelId, 'vendor-l-stream-v1')
  assert.deepEqual(invocation.parameters, { prompt: '合成流式' })
  assert.deepEqual(invocation.output, {
    text: '合成字幕',
    chunks: [
      { index: 0, delta: '合成' },
      { index: 1, delta: '字幕' },
    ],
  })
  assert.deepEqual(invocation.usage, {
    inputTokens: 11,
    outputTokens: 7,
    totalTokens: 18,
    providerFeeMicros: 9,
  })
  assert.deepEqual(invocation.stream, { complete: true, chunkCount: 2 })
  assert.equal(invocation.error, null)
  assert.ok(invocation.providerRequestId)
}

function assertStreamRecord(record: ReturnType<typeof harness.simulator.requests.at>): void {
  assert.ok(record)
  assert.equal(record.method, 'POST')
  assert.equal(record.path, '/v1/models/invocations/stream')
  assert.equal(record.traceHeader, 'trace-stream-01')
  assertServiceClaims(record, ns, sc.group.account.userId, 'platform.probe model.execute')
}

test('MP-005 流式调用按序返回分块与完成事件，用量和记录可追溯', async () => {
  const requestsBefore = harness.simulator.requests.length
  const operationsBefore = harness.simulator.operations.length
  const body = submitBody('stream-1', {
    profileKey: 'stream-basic',
    parameters: { prompt: '合成流式' },
    input: { stream: true, messages: [{ role: 'user', content: '合成输入' }] },
  })
  const response = await stream(body, 'trace-stream-01')
  assertSseResponse(response)
  assert.equal(response.headers.get('x-trace-id'), 'trace-stream-01')
  const events = parseModelSse(response.text)
  const invocation = assertStreamChunks(events)
  assertStreamInvocation(invocation)
  assertNoInternalLeak(response, ns)
  assert.equal(harness.simulator.requests.length, requestsBefore + 1)
  assert.equal(harness.simulator.operations.length, operationsBefore + 1)
  const record = harness.simulator.requests.at(-1)
  assertStreamRecord(record)
  assert.deepEqual(record?.body, {
    contractVersion: SIM005_VERSION,
    context: {
      clientId: identityConfig.clientId,
      environment: 'test',
      tenantId: identityConfig.tenantId,
      namespace: ns,
      actorId: sc.group.account.userId,
      traceId: 'trace-stream-01',
    },
    ...body,
  })
})

test('MP-005 流式重放只返回完成事件且不重复调用供应商', async () => {
  const body = submitBody('stream-1', {
    profileKey: 'stream-basic',
    parameters: { prompt: '合成流式' },
    input: { stream: true, messages: [{ role: 'user', content: '合成输入' }] },
  })
  const operationsBefore = harness.simulator.operations.length
  const response = await stream(body, 'trace-stream-replay-01')
  assertSseResponse(response)
  const events = parseModelSse(response.text)
  assert.deepEqual(
    events.map((item) => item.event),
    ['completed'],
  )
  assert.equal(events[0]?.data.replayed, true)
  const invocation = events[0]?.data.invocation as InvocationView
  assert.equal(invocation.status, 'succeeded')
  assert.deepEqual(invocation.stream, { complete: true, chunkCount: 2 })
  assert.equal(harness.simulator.operations.length, operationsBefore)
})

test('MP-005 断流保留可追溯状态、已收文本与供应商标识，查单和取消一致', async () => {
  const operationsBefore = harness.simulator.operations.length
  const body = submitBody('stream-interrupt-1', {
    profileKey: 'stream-interrupt',
    parameters: { prompt: '合成断流' },
    input: { stream: true, messages: [{ role: 'user', content: '断流输入' }] },
  })
  const response = await stream(body, 'trace-stream-interrupt-01')
  assertSseResponse(response)
  const events = parseModelSse(response.text)
  assert.deepEqual(
    events.map((item) => item.event),
    ['chunk', 'completed'],
  )
  const invocation = events[1]?.data.invocation as InvocationView
  assert.equal(events[0]?.data.invocationId, invocation.invocationId)
  assert.equal(events[0]?.data.delta, '部分')
  assert.equal(invocation.status, 'interrupted')
  assert.deepEqual(invocation.output, {
    text: '部分',
    chunks: [{ index: 0, delta: '部分' }],
  })
  assert.deepEqual(invocation.stream, { complete: false, chunkCount: 1 })
  assert.deepEqual(invocation.error, {
    code: 'MODEL_STREAM_INTERRUPTED',
    retryable: false,
  })
  assert.equal(invocation.usage, null)
  assert.ok(invocation.providerRequestId)
  assert.ok(invocation.completedAt)
  assert.equal(harness.simulator.operations.length, operationsBefore + 1)
  const lookup = await harness.api(sc, `/invocations/${invocation.invocationId}`)
  assert.equal(lookup.status, 200)
  const lookedUp = (lookup.body as { invocation: InvocationView }).invocation
  assert.equal(lookedUp.status, 'interrupted')
  assert.deepEqual(lookedUp.stream, { complete: false, chunkCount: 1 })
  assert.deepEqual(lookedUp.output, invocation.output)
  assert.equal(lookedUp.providerRequestId, invocation.providerRequestId)
  assert.equal(lookedUp.completedAt, invocation.completedAt)
  const replay = await stream(body)
  const replayInvocation = completedInvocation(replay)
  assert.equal(replayInvocation.invocationId, invocation.invocationId)
  assert.equal(replayInvocation.status, 'interrupted')
  assert.equal(harness.simulator.operations.length, operationsBefore + 1)
  const cancelResponse = await harness.api(sc, `/invocations/${invocation.invocationId}/cancel`, {
    method: 'POST',
    body: {},
  })
  assertApiError(cancelResponse, 409, 'MODEL_INVOCATION_NOT_CANCELLABLE', '模型调用不可取消')
  assert.equal(harness.simulator.operations.length, operationsBefore + 1)
})

test('MP-005 流式入口与非流式入口各自校验 stream 标记，非法请求不触达中台', async () => {
  const requestsBefore = harness.simulator.requests.length
  const plain = submitBody('local-stream-1', {
    profileKey: 'stream-basic',
    parameters: { prompt: '非流式带标记' },
    input: { stream: true, messages: [] },
  })
  const plainResponse = await harness.api(sc, '/invocations', { method: 'POST', body: plain })
  assert.equal(plainResponse.status, 400, plainResponse.text)
  assert.deepEqual(plainResponse.body, invalidInputBody)
  assertNoInternalLeak(plainResponse, ns)
  const invalidStreamBodies: unknown[] = [
    submitBody('local-stream-2', {
      profileKey: 'stream-basic',
      parameters: { prompt: '缺标记' },
      input: { messages: [] },
    }),
    submitBody('local-stream-3', {
      profileKey: 'stream-basic',
      parameters: { prompt: '假标记' },
      input: { stream: false, messages: [] },
    }),
    submitBody('local-stream-4', {
      profileKey: 'stream-basic',
      parameters: { prompt: '字符串标记' },
      input: { stream: 'true', messages: [] },
    }),
    { ...plain, extra: 'tamper' },
  ]
  for (const body of invalidStreamBodies) {
    const response = await stream(body)
    assert.equal(response.status, 400, response.text)
    assert.deepEqual(response.body, invalidInputBody)
    assertNoInternalLeak(response, ns)
  }
  assert.equal(harness.simulator.requests.length, requestsBefore)
})

test('MP-005 流式调用的角色、匿名与流前中台错误均阻断且不产生调用', async () => {
  const viewer = await harness.addViewer(sc)
  const requestsBefore = harness.simulator.requests.length
  const operationsBefore = harness.simulator.operations.length
  const body = submitBody('stream-auth-1', {
    profileKey: 'stream-basic',
    parameters: { prompt: '权限校验' },
    input: { stream: true, messages: [] },
  })
  const viewerResponse = await harness.api(sc, '/invocations/stream', {
    method: 'POST',
    body,
    cookie: viewer.cookie,
  })
  assert.equal(viewerResponse.status, 403)
  assert.deepEqual(viewerResponse.body, roleForbiddenBody)
  assert.equal(harness.simulator.requests.length, requestsBefore)
  const anonymous = await harness.request(
    `/v1/workbench/workspaces/${sc.group.workspaceId}/workbenches/${sc.group.workbench}/models/invocations/stream`,
    { method: 'POST', body },
  )
  assert.equal(anonymous.status, 401)
  assert.deepEqual(Object.keys(anonymous.body as object).sort(), ['code', 'message'])
  assert.equal(harness.simulator.requests.length, requestsBefore)

  harness.simulator.failNext(429, 'MODEL_RATE_LIMITED')
  const rateLimited = await stream(
    submitBody('stream-rate-1', {
      profileKey: 'stream-basic',
      parameters: { prompt: '限流' },
      input: { stream: true, messages: [] },
    }),
  )
  assertApiError(rateLimited, 429, 'MODEL_RATE_LIMITED', '模型调用过于频繁，请稍后重试')
  assert.match(rateLimited.headers.get('content-type') ?? '', /^application\/json/u)
  harness.simulator.overrideNext(200, {
    contractVersion: SIM005_VERSION,
    traceId: 'trace-stream-wrong-01',
    replayed: false,
  })
  const wrongMedia = await stream(
    submitBody('stream-media-1', {
      profileKey: 'stream-basic',
      parameters: { prompt: '响应类型异常' },
      input: { stream: true, messages: [] },
    }),
  )
  assertApiError(wrongMedia, 502, 'PLATFORM_RESPONSE_INVALID', '中台响应异常，请稍后重试')
  assert.equal(harness.simulator.operations.length, operationsBefore)
})

test('MP-CNY 流式完成事件不猜测旧回执的币种', async () => {
  const body = submitBody('stream-cny', {
    profileKey: 'stream-basic',
    parameters: { prompt: '合成流式' },
    input: { stream: true, messages: [{ role: 'user', content: '合成输入' }] },
  })
  const response = await harness.api(sc, '/invocations/stream', {
    method: 'POST',
    body,
    headers: { Accept: 'text/event-stream', 'X-Optisensus-Money': 'CNY' },
  })
  assert.deepEqual(completedInvocation(response).usage, {
    inputTokens: 11,
    outputTokens: 7,
    totalTokens: 18,
    providerFeeMicros: 9,
    providerFeeCny: null,
  })
  assertStreamInvocation(completedInvocation(await stream(body)))
})
