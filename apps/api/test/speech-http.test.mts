import assert from 'node:assert/strict'
import { after, before, test } from 'node:test'
import { identityConfig } from './support/identity-http-fixtures.mts'
import { startModelHarness, type ModelHarness } from './support/mp-005-harness.mts'
import { assertNoInternalLeak, assertServiceClaims } from './support/mp-005-test-support.mts'
import {
  assertApiError,
  assertPreservedTimeline,
  sourceSha,
  sourceUrl,
  speechApi,
  speechBody,
  speechOf,
  speechPath,
} from './support/mp-006-test-support.mts'
import {
  invalidInputBody,
  roleForbiddenBody,
  workbenchForbiddenBody,
} from './support/permissions-http-flow.mts'

let harness: ModelHarness

before(async () => {
  harness = await startModelHarness()
})

after(async () => {
  await harness.close()
})

test('MP-006 提交转写携带当前契约、身份上下文、来源授权和模型选择', async () => {
  const sc = await harness.newScenario('ic')
  const ns = sc.group.namespace
  const traceId = 'trace-speech-flow-01'
  const before = harness.simulator.requests.length
  const submitted = await speechApi(harness, sc, '', {
    method: 'POST',
    body: speechBody('flow-1', { normalization: { sampleRate: 24000, channels: 2 } }),
    headers: { 'x-trace-id': traceId },
  })
  const created = speechOf(submitted, 202)
  assert.equal(submitted.headers.get('x-trace-id'), traceId)
  assert.equal(created.status, 'transcribing')
  assert.equal(created.timeline, null)
  assert.equal(created.cancelRequested, false)
  const submitRecord = harness.simulator.requests[before]
  assert.ok(submitRecord)
  assert.equal(submitRecord.method, 'POST')
  assert.equal(submitRecord.path, '/v1/speech/transcriptions')
  assert.equal(submitRecord.traceHeader, traceId)
  assertServiceClaims(submitRecord, ns, sc.group.account.userId, 'platform.probe speech.execute')
  assert.deepEqual(submitRecord.body, {
    contractVersion: '0.3.0',
    context: {
      clientId: identityConfig.clientId,
      environment: 'test',
      tenantId: identityConfig.tenantId,
      namespace: ns,
      actorId: sc.group.account.userId,
      traceId,
    },
    idempotencyKey: 'flow-1',
    source: {
      readGrant: {
        url: sourceUrl,
        expiresAt: '2026-12-24T10:05:00.000Z',
        sha256: sourceSha,
        byteSize: 32078,
        objectVersion: 'src-synthetic-1',
      },
    },
    normalization: { sampleRate: 24000, channels: 2 },
    model: {
      purpose: 'speech.transcribe',
      profileKey: 'transcription-default',
      parameters: { language_hints: ['zh'], punctuation: true },
    },
  })
})

test('MP-006 查询保留重复台词、逐词标点、缺口和 OpenCC，响应剥离来源与额外字段', async () => {
  const sc = await harness.newScenario('ic')
  const ns = sc.group.namespace
  const created = speechOf(
    await speechApi(harness, sc, '', {
      method: 'POST',
      body: speechBody('flow-2', { normalization: { sampleRate: 24000, channels: 2 } }),
    }),
    202,
  )
  harness.simulator.setSpeechExtra({
    secret: 'synthetic-secret-leak',
    sourceUrl,
    ownerNamespace: ns,
    credential: 'synthetic-secret',
  })
  try {
    const fetched = await speechApi(harness, sc, `/${created.transcriptionId}`, {
      headers: { 'x-trace-id': 'trace-speech-flow-02' },
    })
    const transcription = speechOf(fetched, 200)
    assert.equal(transcription.transcriptionId, created.transcriptionId)
    assert.equal(transcription.status, 'succeeded')
    assert.equal(fetched.headers.get('x-trace-id'), 'trace-speech-flow-02')
    assert.ok(!fetched.text.includes(sourceUrl))
    assert.ok(!fetched.text.includes('synthetic-secret-leak'))
    assert.ok(!fetched.text.includes('credential'))
    assertNoInternalLeak(fetched, ns)
    assert.deepEqual(transcription.source, {
      objectVersion: 'src-synthetic-1',
      sha256: sourceSha,
      byteSize: 32078,
    })
    assert.deepEqual(transcription.normalization, { format: 'wav', sampleRate: 24000, channels: 2 })
    assertPreservedTimeline(transcription.timeline)
    const getRecord = harness.simulator.requests.at(-1)
    assert.ok(getRecord)
    assert.equal(getRecord.method, 'GET')
    assert.equal(getRecord.path, `/v1/speech/transcriptions/${created.transcriptionId}`)
    assert.equal(getRecord.traceHeader, 'trace-speech-flow-02')
    assertServiceClaims(getRecord, ns, sc.group.account.userId, 'platform.probe speech.read')
    assert.deepEqual(getRecord.headers, {
      tenantId: identityConfig.tenantId,
      namespace: ns,
      actorId: sc.group.account.userId,
    })
  } finally {
    harness.simulator.setSpeechExtra(undefined)
  }
})

test('MP-006 取消转写保持幂等并携带执行作用域与空请求体', async () => {
  const sc = await harness.newScenario('ic')
  const ns = sc.group.namespace
  const created = speechOf(
    await speechApi(harness, sc, '', { method: 'POST', body: speechBody('cancel-1') }),
    202,
  )
  const before = harness.simulator.requests.length
  const cancelled = await speechApi(harness, sc, `/${created.transcriptionId}/cancel`, {
    method: 'POST',
    body: {},
    headers: { 'x-trace-id': 'trace-speech-cancel-01' },
  })
  const view = speechOf(cancelled, 200)
  assert.equal(view.status, 'cancelled')
  assert.equal(view.cancelRequested, true)
  assert.equal(view.timeline, null)
  assert.equal(cancelled.headers.get('x-trace-id'), 'trace-speech-cancel-01')
  const cancelRecord = harness.simulator.requests[before]
  assert.ok(cancelRecord)
  assert.equal(cancelRecord.method, 'POST')
  assert.equal(cancelRecord.path, `/v1/speech/transcriptions/${created.transcriptionId}/cancel`)
  assert.equal(cancelRecord.traceHeader, 'trace-speech-cancel-01')
  assert.deepEqual(cancelRecord.body, {})
  assertServiceClaims(cancelRecord, ns, sc.group.account.userId, 'platform.probe speech.execute')
  assert.deepEqual(cancelRecord.headers, {
    tenantId: identityConfig.tenantId,
    namespace: ns,
    actorId: sc.group.account.userId,
  })
  const repeated = speechOf(
    await speechApi(harness, sc, `/${created.transcriptionId}/cancel`, { method: 'POST', body: {} }),
    200,
  )
  assert.equal(repeated.status, 'cancelled')
  assert.equal(repeated.cancelRequested, true)
})

test('MP-006 权限边界拒绝只读成员写入、匿名访问与跨工作台，并隔离其他范围查询', async () => {
  const sc = await harness.newScenario('ic')
  const ns = sc.group.namespace
  const created = speechOf(
    await speechApi(harness, sc, '', { method: 'POST', body: speechBody('perm-1') }),
    202,
  )
  const viewer = await harness.addViewer(sc)
  const viewerGet = await harness.request(speechPath(sc, `/${created.transcriptionId}`), {
    cookie: viewer.cookie,
  })
  assert.equal(speechOf(viewerGet, 200).transcriptionId, created.transcriptionId)
  for (const response of [
    await speechApi(harness, sc, '', {
      method: 'POST',
      body: speechBody('perm-viewer'),
      cookie: viewer.cookie,
    }),
    await speechApi(harness, sc, `/${created.transcriptionId}/cancel`, {
      method: 'POST',
      body: {},
      cookie: viewer.cookie,
    }),
  ]) {
    assert.equal(response.status, 403, response.text)
    assert.deepEqual(response.body, roleForbiddenBody)
    assertNoInternalLeak(response, ns)
  }
  const anonymousGet = await harness.request(speechPath(sc, `/${created.transcriptionId}`))
  assert.equal(anonymousGet.status, 401)
  const anonymousSubmit = await harness.request(speechPath(sc), {
    method: 'POST',
    body: speechBody('perm-anon'),
  })
  assert.equal(anonymousSubmit.status, 401)
  const foreignWorkbench = await harness.request(
    `/v1/workbench/workspaces/${sc.group.workspaceId}/workbenches/jm/speech/transcriptions`,
    { cookie: sc.group.account.cookie, method: 'POST', body: speechBody('perm-foreign') },
  )
  assert.equal(foreignWorkbench.status, 403)
  assert.deepEqual(foreignWorkbench.body, workbenchForbiddenBody)
  assertNoInternalLeak(foreignWorkbench, ns)
  const other = await harness.newScenario('cy')
  assertApiError(
    await speechApi(harness, other, `/${created.transcriptionId}`),
    404,
    'SPEECH_NOT_FOUND',
    '转写任务不存在',
  )
  assertApiError(
    await speechApi(harness, other, `/${created.transcriptionId}/cancel`, {
      method: 'POST',
      body: {},
    }),
    404,
    'SPEECH_NOT_FOUND',
    '转写任务不存在',
  )
})

test('MP-006 本地拒绝非法来源、模型、编号与篡改字段且不触达中台', async () => {
  const sc = await harness.newScenario('ic')
  const ns = sc.group.namespace
  const before = harness.simulator.requests.length
  const valid = speechBody('local-1')
  const grant = (valid.source as { readGrant: Record<string, unknown> }).readGrant
  const variants: unknown[] = [
    { ...valid, context: { actorId: 'spoofed' } },
    { ...valid, contractVersion: '0.2.0' },
    { ...valid, namespace: ns },
    { ...valid, actorId: 'spoofed' },
    { ...valid, secret: 'synthetic-secret-injected' },
    { ...valid, idempotencyKey: 'bad key' },
    { ...valid, idempotencyKey: 'x'.repeat(129) },
    { ...valid, source: { readGrant: { ...grant, url: 'http://storage.example.test/x.wav' } } },
    { ...valid, source: { readGrant: { ...grant, url: 'https://user:pass@storage.example.test/x.wav' } } },
    { ...valid, source: { readGrant: { ...grant, sha256: 'A'.repeat(64) } } },
    { ...valid, source: { readGrant: { ...grant, byteSize: 0 } } },
    { ...valid, source: { readGrant: { ...grant, expiresAt: 'not-a-date' } } },
    { ...valid, source: { readGrant: { ...grant, extra: true } } },
    { ...valid, normalization: { sampleRate: 7999 } },
    { ...valid, normalization: { channels: 3 } },
    { ...valid, normalization: { format: 'mp3' } },
    { ...valid, model: { ...(valid.model as object), purpose: '1bad' } },
    { ...valid, model: { ...(valid.model as object), profileKey: 'bad key' } },
    { ...valid, model: { ...(valid.model as object), parameters: [] } },
    { ...valid, model: { ...(valid.model as object), provider: 'spoofed' } },
    { idempotencyKey: 'missing-source', model: valid.model },
    [],
    {},
  ]
  for (const body of variants) {
    const response = await speechApi(harness, sc, '', { method: 'POST', body })
    assert.equal(response.status, 400, response.text)
    assert.deepEqual(response.body, invalidInputBody)
    assertNoInternalLeak(response, ns)
  }
  for (const response of [
    await speechApi(harness, sc, '/bad%20id'),
    await speechApi(harness, sc, '/bad%21id'),
    await speechApi(harness, sc, '/spc_bad%20id/cancel', { method: 'POST', body: {} }),
    await speechApi(harness, sc, '/spc_sim_1/cancel', { method: 'POST', body: { reason: 'tamper' } }),
    await speechApi(harness, sc, '/spc_sim_1/cancel', { method: 'POST', body: ['tamper'] }),
  ]) {
    assert.equal(response.status, 400, response.text)
    assert.deepEqual(response.body, invalidInputBody)
  }
  assert.equal(harness.simulator.requests.length, before)
  const accepted = await speechApi(harness, sc, '', { method: 'POST', body: valid })
  speechOf(accepted, 202)
  assert.equal(harness.simulator.requests.length, before + 1)
})

test('MP-006 中台来源、幂等与取消错误码按固定映射脱敏返回', async () => {
  const sc = await harness.newScenario('ic')
  const created = speechOf(
    await speechApi(harness, sc, '', { method: 'POST', body: speechBody('fault-1') }),
    202,
  )
  harness.simulator.failNext(400, 'GRANT_EXPIRED')
  assertApiError(
    await speechApi(harness, sc, '', { method: 'POST', body: speechBody('fault-expired') }),
    400,
    'SPEECH_SOURCE_EXPIRED',
    '音频读取授权已过期',
  )
  harness.simulator.failNext(409, 'SPEECH_IDEMPOTENCY_CONFLICT')
  assertApiError(
    await speechApi(harness, sc, '', { method: 'POST', body: speechBody('fault-conflict') }),
    409,
    'SPEECH_IDEMPOTENCY_CONFLICT',
    '幂等键对应不同请求',
  )
  harness.simulator.failNext(404, 'SPEECH_NOT_FOUND')
  assertApiError(
    await speechApi(harness, sc, `/${created.transcriptionId}`),
    404,
    'SPEECH_NOT_FOUND',
    '转写任务不存在',
  )
  harness.simulator.failNext(409, 'SPEECH_NOT_CANCELLABLE')
  assertApiError(
    await speechApi(harness, sc, `/${created.transcriptionId}/cancel`, { method: 'POST', body: {} }),
    409,
    'SPEECH_NOT_CANCELLABLE',
    '转写任务不可取消',
  )
  harness.simulator.failNext(409, 'SPEECH_CANCEL_UNSUPPORTED')
  assertApiError(
    await speechApi(harness, sc, `/${created.transcriptionId}/cancel`, { method: 'POST', body: {} }),
    409,
    'SPEECH_CANCEL_UNSUPPORTED',
    '模型供应商不支持取消',
  )
  harness.simulator.failNext(502, 'SPEECH_CANCEL_REJECTED')
  assertApiError(
    await speechApi(harness, sc, `/${created.transcriptionId}/cancel`, { method: 'POST', body: {} }),
    502,
    'SPEECH_CANCEL_REJECTED',
    '模型供应商拒绝了取消请求',
  )
})

test('MP-006 中台鉴权、平台不可用与异常响应按固定映射脱敏返回并可恢复', async () => {
  const sc = await harness.newScenario('ic')
  const ns = sc.group.namespace
  const created = speechOf(
    await speechApi(harness, sc, '', { method: 'POST', body: speechBody('fault-2') }),
    202,
  )
  harness.simulator.failNext(403, 'FORBIDDEN')
  assertApiError(
    await speechApi(harness, sc, `/${created.transcriptionId}`),
    403,
    'SPEECH_ACCESS_DENIED',
    '无权访问语音转写',
  )
  harness.simulator.failNext(401, 'UNAUTHENTICATED')
  assertApiError(
    await speechApi(harness, sc, `/${created.transcriptionId}`),
    503,
    'SERVICE_IDENTITY_NOT_CONFIGURED',
    '业务服务身份未通过中台校验',
  )
  harness.simulator.failNext(503, 'SPEECH_NOT_CONFIGURED')
  assertApiError(
    await speechApi(harness, sc, `/${created.transcriptionId}`),
    503,
    'PLATFORM_UNAVAILABLE',
    '中台服务不可用，请稍后重试',
  )
  harness.simulator.failNext(500, 'INTERNAL_ERROR')
  assertApiError(
    await speechApi(harness, sc, `/${created.transcriptionId}`),
    503,
    'PLATFORM_UNAVAILABLE',
    '中台服务不可用，请稍后重试',
  )
  harness.simulator.overrideNext(202, { unexpected: true })
  assertApiError(
    await speechApi(harness, sc, '', { method: 'POST', body: speechBody('fault-shape') }),
    502,
    'PLATFORM_RESPONSE_INVALID',
    '中台响应异常，请稍后重试',
  )
  harness.simulator.overrideNext(200, { contractVersion: '0.2.0', traceId: 't', transcription: {} })
  assertApiError(
    await speechApi(harness, sc, `/${created.transcriptionId}`),
    502,
    'PLATFORM_RESPONSE_INVALID',
    '中台响应异常，请稍后重试',
  )
  harness.simulator.overrideNext(200, 'not-an-object')
  assertApiError(
    await speechApi(harness, sc, `/${created.transcriptionId}`),
    502,
    'PLATFORM_RESPONSE_INVALID',
    '中台响应异常，请稍后重试',
  )
  const recovered = speechOf(await speechApi(harness, sc, `/${created.transcriptionId}`), 200)
  assert.equal(recovered.status, 'succeeded')
  assertNoInternalLeak(await speechApi(harness, sc, `/${created.transcriptionId}`), ns)
})
