import assert from 'node:assert/strict'
import { after, before, test } from 'node:test'
import { identityConfig } from './support/identity-http-fixtures.mts'
import { startModelHarness, type ModelHarness } from './support/mp-005-harness.mts'
import { assertNoInternalLeak, assertServiceClaims } from './support/mp-005-test-support.mts'
import {
  analysisApi,
  analysisBody,
  analysisOf,
  assertApiError,
  sourceSha,
  sourceUrl,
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

test('MP-006-V 提交音频分析携带契约 0.4.0、身份上下文、来源与分析参数，并经统一网关转发', async () => {
  const sc = await harness.newScenario('ic')
  const ns = sc.group.namespace
  const traceId = 'trace-analysis-flow-01'
  const before = harness.simulator.requests.length
  const submitted = await analysisApi(harness, sc, '', {
    method: 'POST',
    body: analysisBody('flow-1', {
      normalization: { sampleRate: 24000, channels: 2 },
      analysis: { silence: { noiseDb: -45, minDurationMs: 620 }, voice: { minVoiceMs: 250 } },
    }),
    headers: { 'x-trace-id': traceId },
  })
  const created = analysisOf(submitted, 202)
  assert.equal(submitted.headers.get('x-trace-id'), traceId)
  assert.equal(created.status, 'normalizing')
  assert.equal(created.cancelRequested, false)
  assert.equal(created.analysis, null)
  assert.equal(created.normalizedAudio, null)
  assert.equal(created.normalizationExecutionId, 'run_sim_0001')
  assert.equal(created.modelInvocationId, null)
  const submitRecord = harness.simulator.requests[before]
  assert.ok(submitRecord)
  assert.equal(submitRecord.method, 'POST')
  assert.equal(submitRecord.path, '/v1/speech/analyses')
  assert.equal(submitRecord.traceHeader, traceId)
  assertServiceClaims(submitRecord, ns, sc.group.account.userId, 'platform.probe speech.execute')
  assert.deepEqual(submitRecord.body, {
    contractVersion: '0.4.0',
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
      purpose: 'speech.analyze',
      profileKey: 'analysis-default',
      parameters: { language_hints: ['zh'] },
    },
    analysis: { silence: { noiseDb: -45, minDurationMs: 620 }, voice: { minVoiceMs: 250 } },
  })
})

test('MP-006-V 查询音频分析返回静音、人声、语速与复核证据，响应剥离来源与额外字段', async () => {
  const sc = await harness.newScenario('ic')
  const ns = sc.group.namespace
  const created = analysisOf(
    await analysisApi(harness, sc, '', {
      method: 'POST',
      body: analysisBody('flow-2', {
        normalization: { sampleRate: 24000, channels: 2 },
        analysis: { silence: { noiseDb: -45, minDurationMs: 620 } },
      }),
    }),
    202,
  )
  const fetched = await analysisApi(harness, sc, `/${created.analysisId}`, {
    headers: { 'x-trace-id': 'trace-analysis-flow-02' },
  })
  const view = analysisOf(fetched, 200)
  assert.equal(view.analysisId, created.analysisId)
  assert.equal(view.status, 'succeeded')
  assert.equal(fetched.headers.get('x-trace-id'), 'trace-analysis-flow-02')
  assert.ok(!fetched.text.includes(sourceUrl))
  assert.ok(!fetched.text.includes('synthetic-secret'))
  assertNoInternalLeak(fetched, ns)
  assert.deepEqual(view.source, {
    objectVersion: 'src-synthetic-1',
    sha256: sourceSha,
    byteSize: 32078,
  })
  assert.deepEqual(view.normalization, { format: 'wav', sampleRate: 24000, channels: 2 })
  assert.deepEqual(view.analysisOptions, {
    silence: { noiseDb: -45, minDurationMs: 620 },
    voice: { frameMs: 20, energyDb: -40, minVoiceMs: 160, minSilenceMs: 250, padMs: 60 },
  })
  assert.ok(view.analysis)
  assert.equal(view.analysis.timeBase, 'milliseconds')
  assert.equal(view.analysis.audio.original.sampleRate, 44100)
  assert.equal(view.analysis.audio.normalized.sampleRate, 24000)
  assert.equal(view.analysis.silence.totalMs, 2500)
  assert.equal(view.analysis.voice.totalMs, 3120)
  assert.equal(view.analysis.localVoice.minVoiceMs, 160)
  assert.equal(view.analysis.voiceComparison.consistent, true)
  assert.equal(view.analysis.speechRate.value, 4.55)
  assert.deepEqual(view.analysis.review, { required: false, reasons: [] })
  const getRecord = harness.simulator.requests.at(-1)
  assert.ok(getRecord)
  assert.equal(getRecord.method, 'GET')
  assert.equal(getRecord.path, `/v1/speech/analyses/${created.analysisId}`)
  assert.equal(getRecord.traceHeader, 'trace-analysis-flow-02')
  assertServiceClaims(getRecord, ns, sc.group.account.userId, 'platform.probe speech.read')
  assert.deepEqual(getRecord.headers, {
    tenantId: identityConfig.tenantId,
    namespace: ns,
    actorId: sc.group.account.userId,
  })
})

test('MP-006-V 无有效人声样例明确交人工复核且语速为空，取消保持幂等', async () => {
  const sc = await harness.newScenario('ic')
  const reviewModel = {
    purpose: 'speech.analyze',
    profileKey: 'analysis-review',
    parameters: { language_hints: ['zh'] },
  }
  const reviewJob = analysisOf(
    await analysisApi(harness, sc, '', {
      method: 'POST',
      body: analysisBody('review-1', { model: reviewModel }),
    }),
    202,
  )
  const review = analysisOf(await analysisApi(harness, sc, `/${reviewJob.analysisId}`), 200)
  assert.equal(review.status, 'succeeded')
  assert.ok(review.analysis)
  assert.equal(review.analysis.speechRate.value, null)
  assert.equal(review.analysis.speechRate.effectiveMs, null)
  assert.equal(review.analysis.voice.totalMs, 0)
  assert.equal(review.analysis.localVoice.totalMs, 0)
  assert.deepEqual(review.analysis.review, { required: true, reasons: ['no_valid_voice'] })
})

test('MP-006-V 取消音频分析保持幂等并携带执行作用域与空请求体', async () => {
  const sc = await harness.newScenario('ic')
  const created = analysisOf(
    await analysisApi(harness, sc, '', { method: 'POST', body: analysisBody('cancel-1') }),
    202,
  )
  const before = harness.simulator.requests.length
  const cancelled = await analysisApi(harness, sc, `/${created.analysisId}/cancel`, {
    method: 'POST',
    body: {},
    headers: { 'x-trace-id': 'trace-analysis-cancel-01' },
  })
  const view = analysisOf(cancelled, 200)
  assert.equal(view.status, 'cancelled')
  assert.equal(view.cancelRequested, true)
  assert.equal(view.analysis, null)
  assert.equal(view.normalizedAudio, null)
  assert.equal(cancelled.headers.get('x-trace-id'), 'trace-analysis-cancel-01')
  const cancelRecord = harness.simulator.requests[before]
  assert.ok(cancelRecord)
  assert.equal(cancelRecord.method, 'POST')
  assert.equal(cancelRecord.path, `/v1/speech/analyses/${created.analysisId}/cancel`)
  assert.equal(cancelRecord.traceHeader, 'trace-analysis-cancel-01')
  assert.deepEqual(cancelRecord.body, {})
  assertServiceClaims(
    cancelRecord,
    sc.group.namespace,
    sc.group.account.userId,
    'platform.probe speech.execute',
  )
  assert.deepEqual(cancelRecord.headers, {
    tenantId: identityConfig.tenantId,
    namespace: sc.group.namespace,
    actorId: sc.group.account.userId,
  })
  const repeated = analysisOf(
    await analysisApi(harness, sc, `/${created.analysisId}/cancel`, { method: 'POST', body: {} }),
    200,
  )
  assert.equal(repeated.status, 'cancelled')
  assert.equal(repeated.cancelRequested, true)
})

test('MP-006-V 音频分析权限边界拒绝只读成员写入、匿名访问与跨工作台，并隔离其他范围', async () => {
  const sc = await harness.newScenario('ic')
  const ns = sc.group.namespace
  const created = analysisOf(
    await analysisApi(harness, sc, '', { method: 'POST', body: analysisBody('perm-1') }),
    202,
  )
  const viewer = await harness.addViewer(sc)
  const viewerGet = await harness.request(
    `/v1/workbench/workspaces/${sc.group.workspaceId}/workbenches/${sc.group.workbench}/speech/analyses/${created.analysisId}`,
    { cookie: viewer.cookie },
  )
  assert.equal(analysisOf(viewerGet, 200).analysisId, created.analysisId)
  for (const response of [
    await analysisApi(harness, sc, '', {
      method: 'POST',
      body: analysisBody('perm-viewer'),
      cookie: viewer.cookie,
    }),
    await analysisApi(harness, sc, `/${created.analysisId}/cancel`, {
      method: 'POST',
      body: {},
      cookie: viewer.cookie,
    }),
  ]) {
    assert.equal(response.status, 403, response.text)
    assert.deepEqual(response.body, roleForbiddenBody)
    assertNoInternalLeak(response, ns)
  }
  const anonymousGet = await harness.request(
    `/v1/workbench/workspaces/${sc.group.workspaceId}/workbenches/${sc.group.workbench}/speech/analyses/${created.analysisId}`,
  )
  assert.equal(anonymousGet.status, 401)
  const anonymousSubmit = await harness.request(
    `/v1/workbench/workspaces/${sc.group.workspaceId}/workbenches/${sc.group.workbench}/speech/analyses`,
    { method: 'POST', body: analysisBody('perm-anon') },
  )
  assert.equal(anonymousSubmit.status, 401)
  const foreignWorkbench = await harness.request(
    `/v1/workbench/workspaces/${sc.group.workspaceId}/workbenches/jm/speech/analyses`,
    { cookie: sc.group.account.cookie, method: 'POST', body: analysisBody('perm-foreign') },
  )
  assert.equal(foreignWorkbench.status, 403)
  assert.deepEqual(foreignWorkbench.body, workbenchForbiddenBody)
  assertNoInternalLeak(foreignWorkbench, ns)
  const other = await harness.newScenario('cy')
  assertApiError(
    await analysisApi(harness, other, `/${created.analysisId}`),
    404,
    'SPEECH_NOT_FOUND',
    '转写任务不存在',
  )
  assertApiError(
    await analysisApi(harness, other, `/${created.analysisId}/cancel`, { method: 'POST', body: {} }),
    404,
    'SPEECH_NOT_FOUND',
    '转写任务不存在',
  )
})

test('MP-006-V 本地拒绝非法分析参数、编号与篡改字段且不触达中台', async () => {
  const sc = await harness.newScenario('ic')
  const ns = sc.group.namespace
  const before = harness.simulator.requests.length
  const valid = analysisBody('local-1')
  const grant = (valid.source as { readGrant: Record<string, unknown> }).readGrant
  const variants: unknown[] = [
    { ...valid, context: { actorId: 'spoofed' } },
    { ...valid, contractVersion: '0.2.0' },
    { ...valid, namespace: ns },
    { ...valid, actorId: 'spoofed' },
    { ...valid, secret: 'synthetic-secret-injected' },
    { ...valid, idempotencyKey: 'bad key' },
    { ...valid, source: { readGrant: { ...grant, url: 'http://storage.example.test/x.wav' } } },
    { ...valid, source: { readGrant: { ...grant, sha256: 'A'.repeat(64) } } },
    { ...valid, source: { readGrant: { ...grant, byteSize: 0 } } },
    { ...valid, source: { readGrant: { ...grant, expiresAt: 'not-a-date' } } },
    { ...valid, source: { readGrant: { ...grant, extra: true } } },
    { ...valid, normalization: { sampleRate: 7999 } },
    { ...valid, normalization: { channels: 3 } },
    { ...valid, model: { ...(valid.model as object), purpose: '1bad' } },
    { ...valid, model: { ...(valid.model as object), profileKey: 'bad key' } },
    { ...valid, model: { ...(valid.model as object), parameters: [] } },
    { ...valid, model: { ...(valid.model as object), provider: 'spoofed' } },
    { ...valid, analysis: null },
    { ...valid, analysis: [] },
    { ...valid, analysis: { extra: true } },
    { ...valid, analysis: { silence: { noiseDb: -81 } } },
    { ...valid, analysis: { silence: { minDurationMs: 620.5 } } },
    { ...valid, analysis: { voice: { padMs: 1001 } } },
    { ...valid, analysis: { voice: { extra: true } } },
    { idempotencyKey: 'missing-source', model: valid.model },
    [],
    {},
  ]
  for (const body of variants) {
    const response = await analysisApi(harness, sc, '', { method: 'POST', body })
    assert.equal(response.status, 400, response.text)
    assert.deepEqual(response.body, invalidInputBody)
    assertNoInternalLeak(response, ns)
  }
  for (const response of [
    await analysisApi(harness, sc, '/bad%20id'),
    await analysisApi(harness, sc, '/spc_wrong_prefix'),
    await analysisApi(harness, sc, '/spa_bad%20id/cancel', { method: 'POST', body: {} }),
    await analysisApi(harness, sc, '/spa_sim_1/cancel', { method: 'POST', body: { reason: 'tamper' } }),
    await analysisApi(harness, sc, '/spa_sim_1/cancel', { method: 'POST', body: ['tamper'] }),
  ]) {
    assert.equal(response.status, 400, response.text)
    assert.deepEqual(response.body, invalidInputBody)
  }
  assert.equal(harness.simulator.requests.length, before)
  const accepted = await analysisApi(harness, sc, '', { method: 'POST', body: valid })
  analysisOf(accepted, 202)
  assert.equal(harness.simulator.requests.length, before + 1)
})
