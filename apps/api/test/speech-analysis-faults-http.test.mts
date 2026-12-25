import assert from 'node:assert/strict'
import { after, before, test } from 'node:test'
import { startModelHarness, type ModelHarness } from './support/mp-005-harness.mts'
import { assertNoInternalLeak } from './support/mp-005-test-support.mts'
import { analysisApi, analysisBody, analysisOf, assertApiError } from './support/mp-006-test-support.mts'

let harness: ModelHarness

before(async () => {
  harness = await startModelHarness()
})

after(async () => {
  await harness.close()
})

test('MP-006-V 中台来源、幂等、权限与平台错误码按固定映射脱敏返回', async () => {
  const sc = await harness.newScenario('ic')
  const ns = sc.group.namespace
  const created = analysisOf(
    await analysisApi(harness, sc, '', { method: 'POST', body: analysisBody('fault-1') }),
    202,
  )
  harness.simulator.failNext(400, 'GRANT_EXPIRED')
  assertApiError(
    await analysisApi(harness, sc, '', { method: 'POST', body: analysisBody('fault-expired') }),
    400,
    'SPEECH_SOURCE_EXPIRED',
    '音频读取授权已过期',
  )
  harness.simulator.failNext(409, 'SPEECH_IDEMPOTENCY_CONFLICT')
  assertApiError(
    await analysisApi(harness, sc, '', { method: 'POST', body: analysisBody('fault-conflict') }),
    409,
    'SPEECH_IDEMPOTENCY_CONFLICT',
    '幂等键对应不同请求',
  )
  harness.simulator.failNext(404, 'SPEECH_NOT_FOUND')
  assertApiError(
    await analysisApi(harness, sc, `/${created.analysisId}`),
    404,
    'SPEECH_NOT_FOUND',
    '转写任务不存在',
  )
  harness.simulator.failNext(403, 'FORBIDDEN')
  assertApiError(
    await analysisApi(harness, sc, `/${created.analysisId}`),
    403,
    'SPEECH_ACCESS_DENIED',
    '无权访问语音转写',
  )
  harness.simulator.failNext(401, 'UNAUTHENTICATED')
  assertApiError(
    await analysisApi(harness, sc, `/${created.analysisId}`),
    503,
    'SERVICE_IDENTITY_NOT_CONFIGURED',
    '业务服务身份未通过中台校验',
  )
  harness.simulator.failNext(503, 'SPEECH_NOT_CONFIGURED')
  assertApiError(
    await analysisApi(harness, sc, `/${created.analysisId}`),
    503,
    'PLATFORM_UNAVAILABLE',
    '中台服务不可用，请稍后重试',
  )
  harness.simulator.failNext(500, 'INTERNAL_ERROR')
  assertApiError(
    await analysisApi(harness, sc, `/${created.analysisId}`),
    503,
    'PLATFORM_UNAVAILABLE',
    '中台服务不可用，请稍后重试',
  )
  assertNoInternalLeak(await analysisApi(harness, sc, `/${created.analysisId}`), ns)
})

test('MP-006-V 中台 415 保留内容类型结构化错误', async () => {
  const sc = await harness.newScenario('ic')
  const created = analysisOf(
    await analysisApi(harness, sc, '', { method: 'POST', body: analysisBody('fault-415') }),
    202,
  )
  harness.simulator.failNext(415, 'CONTENT_TYPE_NOT_ALLOWED')
  assertApiError(
    await analysisApi(harness, sc, `/${created.analysisId}`),
    415,
    'PLATFORM_CONTENT_TYPE_NOT_ALLOWED',
    '中台不支持该内容类型',
  )
})

test('MP-006-V 音频分析取消错误码与异常响应按固定映射脱敏返回并可恢复', async () => {
  const sc = await harness.newScenario('ic')
  const ns = sc.group.namespace
  const created = analysisOf(
    await analysisApi(harness, sc, '', { method: 'POST', body: analysisBody('fault-cancel') }),
    202,
  )
  harness.simulator.failNext(409, 'SPEECH_NOT_CANCELLABLE')
  assertApiError(
    await analysisApi(harness, sc, `/${created.analysisId}/cancel`, { method: 'POST', body: {} }),
    409,
    'SPEECH_NOT_CANCELLABLE',
    '转写任务不可取消',
  )
  harness.simulator.failNext(409, 'SPEECH_CANCEL_UNSUPPORTED')
  assertApiError(
    await analysisApi(harness, sc, `/${created.analysisId}/cancel`, { method: 'POST', body: {} }),
    409,
    'SPEECH_CANCEL_UNSUPPORTED',
    '模型供应商不支持取消',
  )
  harness.simulator.failNext(502, 'SPEECH_CANCEL_REJECTED')
  assertApiError(
    await analysisApi(harness, sc, `/${created.analysisId}/cancel`, { method: 'POST', body: {} }),
    502,
    'SPEECH_CANCEL_REJECTED',
    '模型供应商拒绝了取消请求',
  )
  harness.simulator.failNext(502, 'SPEECH_CANCEL_FAILED')
  assertApiError(
    await analysisApi(harness, sc, `/${created.analysisId}/cancel`, { method: 'POST', body: {} }),
    502,
    'SPEECH_CANCEL_FAILED',
    '取消转写失败，请稍后重试',
  )
  harness.simulator.overrideNext(202, { unexpected: true })
  assertApiError(
    await analysisApi(harness, sc, '', { method: 'POST', body: analysisBody('fault-shape') }),
    502,
    'PLATFORM_RESPONSE_INVALID',
    '中台响应异常，请稍后重试',
  )
  harness.simulator.overrideNext(200, { contractVersion: '0.2.0', traceId: 't', analysis: {} })
  assertApiError(
    await analysisApi(harness, sc, `/${created.analysisId}`),
    502,
    'PLATFORM_RESPONSE_INVALID',
    '中台响应异常，请稍后重试',
  )
  harness.simulator.overrideNext(200, 'not-an-object')
  assertApiError(
    await analysisApi(harness, sc, `/${created.analysisId}`),
    502,
    'PLATFORM_RESPONSE_INVALID',
    '中台响应异常，请稍后重试',
  )
  const recovered = analysisOf(await analysisApi(harness, sc, `/${created.analysisId}`), 200)
  assert.equal(recovered.status, 'succeeded')
  assertNoInternalLeak(await analysisApi(harness, sc, `/${created.analysisId}`), ns)
})
