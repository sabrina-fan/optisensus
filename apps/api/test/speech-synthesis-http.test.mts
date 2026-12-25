import assert from 'node:assert/strict'
import { after, before, test } from 'node:test'
import { identityConfig } from './support/identity-http-fixtures.mts'
import { startModelHarness, type ModelHarness } from './support/mp-005-harness.mts'
import { assertNoInternalLeak, assertServiceClaims } from './support/mp-005-test-support.mts'
import {
  assertApiError,
  synthesisApi,
  synthesisBody,
  synthesisOf,
  synthesisPath,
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

const expectedSynthesisAudio = {
  versionId: 'av_sim_synthesis_0001',
  format: 'wav',
  contentType: 'audio/wav',
  sha256: 'b'.repeat(64),
  byteSize: 32044,
  durationPts: 28800,
  timeBaseNumerator: 1,
  timeBaseDenominator: 24000,
  sampleRate: 24000,
  channels: 1,
  codec: 'pcm_s16le',
}

function assertSynthesisCreated(
  created: ReturnType<typeof synthesisOf>,
  submitted: Awaited<ReturnType<typeof synthesisApi>>,
  ns: string,
): void {
  assert.equal(created.status, 'succeeded')
  assert.equal(created.purpose, 'speech.synthesize')
  assert.equal(created.profileKey, 'synthesis-default')
  assert.deepEqual(created.parameters, { style: 'calm' })
  assert.equal(created.text, '你好，世界')
  assert.equal(created.voice, 'authorized-voice-a')
  assert.equal(created.rate, 1.25)
  assert.equal(created.modelInvocationId, 'inv_sim_synthesis_0001')
  assert.equal(created.error, null)
  assert.deepEqual(created.audio, expectedSynthesisAudio)
  assert.deepEqual(created.metering, { characters: 5, providerCharacters: 5 })
  assert.ok(!submitted.text.includes('synthetic-secret'))
  assert.ok(!submitted.text.includes('audioUrl'))
  assertNoInternalLeak(submitted, ns)
}

function assertSynthesisSubmitRecord(
  record: (typeof harness.simulator.requests)[number] | undefined,
  ns: string,
  actorId: string,
  traceId: string,
): void {
  assert.ok(record)
  assert.equal(record.method, 'POST')
  assert.equal(record.path, '/v1/speech/syntheses')
  assert.equal(record.traceHeader, traceId)
  assertServiceClaims(record, ns, actorId, 'platform.probe speech.execute')
  assert.deepEqual(record.body, {
    contractVersion: '0.4.0',
    context: {
      clientId: identityConfig.clientId,
      environment: 'test',
      tenantId: identityConfig.tenantId,
      namespace: ns,
      actorId,
      traceId,
    },
    idempotencyKey: 'syn-flow-1',
    synthesis: { text: '你好，世界', voice: 'authorized-voice-a', rate: 1.25 },
    model: {
      purpose: 'speech.synthesize',
      profileKey: 'synthesis-default',
      parameters: { style: 'calm' },
    },
  })
}

test('MP-006 提交合成携带当前契约、授权音色、语速与模型选择，幂等重放返回同一任务', async () => {
  const sc = await harness.newScenario('ic')
  const ns = sc.group.namespace
  const traceId = 'trace-synthesis-submit-01'
  const body = synthesisBody('syn-flow-1', {
    text: '你好，世界',
    voice: 'authorized-voice-a',
    rate: 1.25,
    model: {
      purpose: 'speech.synthesize',
      profileKey: 'synthesis-default',
      parameters: { style: 'calm' },
    },
  })
  const before = harness.simulator.requests.length
  const submitted = await synthesisApi(harness, sc, '', {
    method: 'POST',
    body,
    headers: { 'x-trace-id': traceId },
  })
  const created = synthesisOf(submitted, 202)
  assert.equal(submitted.headers.get('x-trace-id'), traceId)
  assertSynthesisCreated(created, submitted, ns)
  assertSynthesisSubmitRecord(harness.simulator.requests[before], ns, sc.group.account.userId, traceId)
  const replayed = synthesisOf(await synthesisApi(harness, sc, '', { method: 'POST', body }), 202)
  assert.equal(replayed.synthesisId, created.synthesisId)
  assert.equal(harness.simulator.requests.length, before + 2)
})

test('MP-006 查询合成携带读取作用域与身份头，响应剥离供应商地址与额外字段', async () => {
  const sc = await harness.newScenario('ic')
  const ns = sc.group.namespace
  const created = synthesisOf(
    await synthesisApi(harness, sc, '', {
      method: 'POST',
      body: synthesisBody('syn-flow-2', { text: '你好，世界', voice: 'authorized-voice-b', rate: 0.75 }),
    }),
    202,
  )
  harness.simulator.setSpeechExtra({
    secret: 'synthetic-secret-leak',
    audioUrl: 'http://127.0.0.1:9/synthetic/audio.wav',
    providerCredential: 'synthetic-secret',
    ownerNamespace: ns,
  })
  try {
    const fetched = await synthesisApi(harness, sc, `/${created.synthesisId}`, {
      headers: { 'x-trace-id': 'trace-synthesis-get-01' },
    })
    const synthesis = synthesisOf(fetched, 200)
    assert.equal(synthesis.synthesisId, created.synthesisId)
    assert.equal(synthesis.status, 'succeeded')
    assert.equal(synthesis.voice, 'authorized-voice-b')
    assert.equal(synthesis.rate, 0.75)
    assert.equal(synthesis.audio?.format, 'wav')
    assert.equal(fetched.headers.get('x-trace-id'), 'trace-synthesis-get-01')
    assert.ok(!fetched.text.includes('synthetic-secret-leak'))
    assert.ok(!fetched.text.includes('127.0.0.1'))
    assert.ok(!fetched.text.includes('secret'))
    assertNoInternalLeak(fetched, ns)
    const getRecord = harness.simulator.requests.at(-1)
    assert.ok(getRecord)
    assert.equal(getRecord.method, 'GET')
    assert.equal(getRecord.path, `/v1/speech/syntheses/${created.synthesisId}`)
    assert.equal(getRecord.traceHeader, 'trace-synthesis-get-01')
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

test('MP-006 合成权限边界拒绝只读成员写入、匿名访问与跨工作台，并隔离其他范围查询', async () => {
  const sc = await harness.newScenario('ic')
  const ns = sc.group.namespace
  const created = synthesisOf(
    await synthesisApi(harness, sc, '', { method: 'POST', body: synthesisBody('syn-perm-1') }),
    202,
  )
  const viewer = await harness.addViewer(sc)
  const viewerGet = await harness.request(synthesisPath(sc, `/${created.synthesisId}`), {
    cookie: viewer.cookie,
  })
  assert.equal(synthesisOf(viewerGet, 200).synthesisId, created.synthesisId)
  const viewerSubmit = await synthesisApi(harness, sc, '', {
    method: 'POST',
    body: synthesisBody('syn-perm-viewer'),
    cookie: viewer.cookie,
  })
  assert.equal(viewerSubmit.status, 403, viewerSubmit.text)
  assert.deepEqual(viewerSubmit.body, roleForbiddenBody)
  assertNoInternalLeak(viewerSubmit, ns)
  const anonymousGet = await harness.request(synthesisPath(sc, `/${created.synthesisId}`))
  assert.equal(anonymousGet.status, 401)
  const anonymousSubmit = await harness.request(synthesisPath(sc), {
    method: 'POST',
    body: synthesisBody('syn-perm-anon'),
  })
  assert.equal(anonymousSubmit.status, 401)
  const foreignWorkbenchSubmit = await harness.request(
    `/v1/workbench/workspaces/${sc.group.workspaceId}/workbenches/jm/speech/syntheses`,
    { cookie: sc.group.account.cookie, method: 'POST', body: synthesisBody('syn-perm-foreign') },
  )
  assert.equal(foreignWorkbenchSubmit.status, 403)
  assert.deepEqual(foreignWorkbenchSubmit.body, workbenchForbiddenBody)
  assertNoInternalLeak(foreignWorkbenchSubmit, ns)
  const foreignWorkbenchGet = await harness.request(
    `/v1/workbench/workspaces/${sc.group.workspaceId}/workbenches/jm/speech/syntheses/${created.synthesisId}`,
    { cookie: sc.group.account.cookie },
  )
  assert.equal(foreignWorkbenchGet.status, 403)
  assert.deepEqual(foreignWorkbenchGet.body, workbenchForbiddenBody)
  assertNoInternalLeak(foreignWorkbenchGet, ns)
  const other = await harness.newScenario('cy')
  assertApiError(
    await synthesisApi(harness, other, `/${created.synthesisId}`),
    404,
    'SPEECH_SYNTHESIS_NOT_FOUND',
    '合成任务不存在',
  )
})

test('MP-006 本地拒绝非法合成文本、音色、语速、模型、编号与篡改字段且不触达中台', async () => {
  const sc = await harness.newScenario('ic')
  const ns = sc.group.namespace
  const before = harness.simulator.requests.length
  const valid = synthesisBody('syn-local-1', { text: '你好', rate: 1.5 })
  const model = valid.model as Record<string, unknown>
  const synthesis = valid.synthesis as Record<string, unknown>
  const variants: unknown[] = [
    { ...valid, context: { actorId: 'spoofed' } },
    { ...valid, contractVersion: '0.2.0' },
    { ...valid, namespace: ns },
    { ...valid, actorId: 'spoofed' },
    { ...valid, secret: 'synthetic-secret-injected' },
    { ...valid, idempotencyKey: 'bad key' },
    { ...valid, idempotencyKey: 'x'.repeat(129) },
    { idempotencyKey: 'missing-model', synthesis: valid.synthesis },
    { idempotencyKey: 'missing-synthesis', model: valid.model },
    { ...valid, synthesis: null },
    { ...valid, synthesis: { ...synthesis, text: '' } },
    { ...valid, synthesis: { ...synthesis, text: '字'.repeat(2001) } },
    { ...valid, synthesis: { ...synthesis, text: '😀'.repeat(2001) } },
    { ...valid, synthesis: { ...synthesis, voice: '' } },
    { ...valid, synthesis: { ...synthesis, voice: 'bad voice' } },
    { ...valid, synthesis: { ...synthesis, voice: 'v'.repeat(129) } },
    { ...valid, synthesis: { ...synthesis, rate: 0.49 } },
    { ...valid, synthesis: { ...synthesis, rate: 2.01 } },
    { ...valid, synthesis: { ...synthesis, rate: '1' } },
    { ...valid, synthesis: { ...synthesis, rate: null } },
    { ...valid, synthesis: { ...synthesis, extra: true } },
    { ...valid, model: null },
    { ...valid, model: { ...model, purpose: '1bad' } },
    { ...valid, model: { ...model, profileKey: 'bad key' } },
    { ...valid, model: { ...model, parameters: [] } },
    { ...valid, model: { ...model, secret: 'synthetic-secret-injected' } },
    { ...valid, model: { ...model, provider: 'spoofed' } },
    [],
    {},
  ]
  for (const body of variants) {
    const response = await synthesisApi(harness, sc, '', { method: 'POST', body })
    assert.equal(response.status, 400, response.text)
    assert.deepEqual(response.body, invalidInputBody)
    assertNoInternalLeak(response, ns)
  }
  for (const suffix of ['/bad%20id', '/spc_sim_1', '/syn_bad%20id', '/syn_bad%21id']) {
    const response = await synthesisApi(harness, sc, suffix)
    assert.equal(response.status, 400, response.text)
    assert.deepEqual(response.body, invalidInputBody)
  }
  assert.equal(harness.simulator.requests.length, before)
  const accepted = synthesisApi(harness, sc, '', { method: 'POST', body: valid })
  synthesisOf(await accepted, 202)
  assert.equal(harness.simulator.requests.length, before + 1)
})

test('MP-006 合成文本按 Unicode 码点校验 2000 字符边界并计量', async () => {
  const sc = await harness.newScenario('ic')
  const text = '😀'.repeat(2000)
  const created = synthesisOf(
    await synthesisApi(harness, sc, '', {
      method: 'POST',
      body: synthesisBody('syn-emoji-2000', { text }),
    }),
    202,
  )
  assert.equal(created.text, text)
  assert.equal(created.metering.characters, 2000)
  assert.equal(created.metering.providerCharacters, 2000)
})

test('MP-006 合成音色不可用、任务不存在与幂等冲突按固定映射脱敏返回', async () => {
  const sc = await harness.newScenario('ic')
  const created = synthesisOf(
    await synthesisApi(harness, sc, '', { method: 'POST', body: synthesisBody('syn-fault-1') }),
    202,
  )
  harness.simulator.failNext(403, 'SPEECH_VOICE_UNAVAILABLE')
  const voiceBefore = harness.simulator.requests.length
  assertApiError(
    await synthesisApi(harness, sc, '', {
      method: 'POST',
      body: synthesisBody('syn-fault-voice', { voice: 'unauthorized-voice' }),
    }),
    403,
    'SPEECH_VOICE_UNAVAILABLE',
    '音色不可用或未授权，未替换为系统语音',
  )
  assert.equal(harness.simulator.requests.length, voiceBefore + 1)
  harness.simulator.failNext(404, 'SPEECH_SYNTHESIS_NOT_FOUND')
  assertApiError(
    await synthesisApi(harness, sc, `/${created.synthesisId}`),
    404,
    'SPEECH_SYNTHESIS_NOT_FOUND',
    '合成任务不存在',
  )
  harness.simulator.failNext(409, 'SPEECH_IDEMPOTENCY_CONFLICT')
  assertApiError(
    await synthesisApi(harness, sc, '', { method: 'POST', body: synthesisBody('syn-fault-conflict') }),
    409,
    'SPEECH_IDEMPOTENCY_CONFLICT',
    '幂等键对应不同请求',
  )
})

test('MP-006 合成鉴权、平台不可用与异常响应按固定映射脱敏返回并可恢复', async () => {
  const sc = await harness.newScenario('ic')
  const ns = sc.group.namespace
  const created = synthesisOf(
    await synthesisApi(harness, sc, '', { method: 'POST', body: synthesisBody('syn-fault-recover') }),
    202,
  )
  harness.simulator.failNext(401, 'UNAUTHENTICATED')
  assertApiError(
    await synthesisApi(harness, sc, `/${created.synthesisId}`),
    503,
    'SERVICE_IDENTITY_NOT_CONFIGURED',
    '业务服务身份未通过中台校验',
  )
  harness.simulator.failNext(503, 'SPEECH_NOT_CONFIGURED')
  assertApiError(
    await synthesisApi(harness, sc, '', { method: 'POST', body: synthesisBody('syn-fault-config') }),
    503,
    'PLATFORM_UNAVAILABLE',
    '中台服务不可用，请稍后重试',
  )
  harness.simulator.overrideNext(202, { contractVersion: '0.4.0', traceId: 't', synthesis: {} })
  assertApiError(
    await synthesisApi(harness, sc, '', { method: 'POST', body: synthesisBody('syn-fault-shape') }),
    502,
    'PLATFORM_RESPONSE_INVALID',
    '中台响应异常，请稍后重试',
  )
  harness.simulator.overrideNext(200, { contractVersion: '0.2.0', traceId: 't', synthesis: {} })
  assertApiError(
    await synthesisApi(harness, sc, `/${created.synthesisId}`),
    502,
    'PLATFORM_RESPONSE_INVALID',
    '中台响应异常，请稍后重试',
  )
  const recovered = synthesisOf(await synthesisApi(harness, sc, `/${created.synthesisId}`), 200)
  assert.equal(recovered.status, 'succeeded')
  assertNoInternalLeak(await synthesisApi(harness, sc, `/${created.synthesisId}`), ns)
})
