import { SIM005_VERSION } from './support/mp-005-simulator-types.mts'
import assert from 'node:assert/strict'
import { after, before, test } from 'node:test'
import { startModelHarness, type ModelHarness, type ModelScenario } from './support/mp-005-harness.mts'
import { FAILURE_CASES, seedRejectionModels } from './support/mp-005-test-fixtures.mts'
import {
  assertApiError,
  invocationOf,
  seedCredential,
  submitBody,
  type InvocationView,
  type SubmitBody,
} from './support/mp-005-test-support.mts'

let harness: ModelHarness
let sc: ModelScenario
let ns: string

function submit(body: SubmitBody) {
  return harness.api(sc, '/invocations', { method: 'POST', body })
}

function getInvocation(invocationId: string) {
  return harness.api(sc, `/invocations/${invocationId}`)
}

function cancelInvocation(invocationId: string) {
  return harness.api(sc, `/invocations/${invocationId}/cancel`, { method: 'POST', body: {} })
}

function capabilities() {
  return harness.api(sc, '/capabilities')
}

function validEnvelope(invocation: InvocationView, replayed: boolean) {
  return {
    contractVersion: SIM005_VERSION,
    traceId: 'trace-override-01',
    replayed,
    invocation,
  }
}

async function baselineInvocation(key: string, profileKey: string): Promise<InvocationView> {
  return invocationOf(
    await submit(
      submitBody(key, {
        profileKey,
        parameters: { prompt: '基线请求' },
      }),
    ),
    202,
  )
}

before(async () => {
  harness = await startModelHarness()
  sc = await harness.newScenario('ic')
  ns = sc.group.namespace
  seedRejectionModels(harness.simulator, ns)
})

after(async () => {
  await harness.close()
})

test('MP-005 中台错误码逐项映射为业务错误且不泄漏内部信息', async () => {
  const requestsBefore = harness.simulator.requests.length
  for (const [simStatus, simCode, status, code, message] of FAILURE_CASES) {
    harness.simulator.failNext(simStatus, simCode)
    const response = await capabilities()
    assertApiError(response, status, code, message)
  }
  assert.equal(harness.simulator.requests.length, requestsBefore + FAILURE_CASES.length)
})

test('MP-005 提交遇中台异常不产生调用记录，恢复后下一次提交成功', async () => {
  const operationsBefore = harness.simulator.operations.length
  harness.simulator.failNext(503, 'MODELS_NOT_CONFIGURED')
  const failed = await submit(
    submitBody('fault-recover-1', {
      profileKey: 'chat-valid',
      parameters: { prompt: '失败请求' },
    }),
  )
  assertApiError(failed, 503, 'PLATFORM_UNAVAILABLE', '中台服务不可用，请稍后重试')
  assert.equal(harness.simulator.operations.length, operationsBefore)
  const recovered = invocationOf(
    await submit(
      submitBody('fault-recover-1', {
        profileKey: 'chat-valid',
        parameters: { prompt: '恢复请求' },
      }),
    ),
    202,
  )
  assert.equal(recovered.status, 'succeeded')
  assert.equal(recovered.configVersion, 1)
  assert.equal(harness.simulator.operations.length, operationsBefore + 1)
})

test('MP-005 中台能力或查单响应结构异常时不透传并返回 502', async () => {
  const operationsBefore = harness.simulator.operations.length
  harness.simulator.overrideNext(200, {
    contractVersion: '9.9.9',
    traceId: 'trace-override-01',
    profiles: [],
  })
  assertApiError(await capabilities(), 502, 'PLATFORM_RESPONSE_INVALID', '中台响应异常，请稍后重试')
  harness.simulator.overrideNext(200, {
    contractVersion: SIM005_VERSION,
    traceId: 'trace-override-01',
    invocation: null,
  })
  assertApiError(
    await getInvocation('00000000-0000-4000-8000-0000000000aa'),
    502,
    'PLATFORM_RESPONSE_INVALID',
    '中台响应异常，请稍后重试',
  )
  assert.equal(harness.simulator.operations.length, operationsBefore)
})

test('MP-005 中台提交响应状态与重放标记不一致或调用结构异常时返回 502', async () => {
  const base = await baselineInvocation('fault-submit-base', 'chat-valid')
  harness.simulator.overrideNext(200, validEnvelope(base, false))
  const acceptedMismatch = await submit(
    submitBody('fault-submit-1', {
      profileKey: 'chat-valid',
      parameters: { prompt: '状态不一致' },
    }),
  )
  assertApiError(acceptedMismatch, 502, 'PLATFORM_RESPONSE_INVALID', '中台响应异常，请稍后重试')
  harness.simulator.overrideNext(202, validEnvelope(base, true))
  const replayMismatch = await submit(
    submitBody('fault-submit-2', {
      profileKey: 'chat-valid',
      parameters: { prompt: '重放不一致' },
    }),
  )
  assertApiError(replayMismatch, 502, 'PLATFORM_RESPONSE_INVALID', '中台响应异常，请稍后重试')
  harness.simulator.overrideNext(202, validEnvelope({ ...base, status: 'bogus' }, false))
  const malformed = await submit(
    submitBody('fault-submit-3', {
      profileKey: 'chat-valid',
      parameters: { prompt: '结构异常' },
    }),
  )
  assertApiError(malformed, 502, 'PLATFORM_RESPONSE_INVALID', '中台响应异常，请稍后重试')
})

test('MP-005 查单保留平台用量标识，未知时只允许显式空值', async () => {
  const view = await baselineInvocation('usage-reference-check', 'chat-valid')
  assert.match(view.usageId ?? '', /^usage_/u)
  const responseWithUsage = (usageId: unknown) => {
    harness.simulator.overrideNext(200, {
      ...validEnvelope(view, false),
      invocation: { ...view, usageId },
    })
    return getInvocation(view.invocationId)
  }
  for (const invalid of [
    undefined,
    '',
    'usage_',
    'usage_a/b',
    'usage_a b',
    'inv_1',
    'usage_' + 'a'.repeat(123),
  ]) {
    assertApiError(
      await responseWithUsage(invalid),
      502,
      'PLATFORM_RESPONSE_INVALID',
      '中台响应异常，请稍后重试',
    )
  }
  assert.equal(invocationOf(await responseWithUsage(null), 200).usageId, null)
  assert.equal(invocationOf(await getInvocation(view.invocationId), 200).usageId, view.usageId)
})

test('MP-005 取消响应结构异常时返回 502，原调用保持等待状态', async () => {
  const pending = await baselineInvocation('fault-cancel-base', 'job-cancel')
  assert.equal(pending.status, 'pending')
  const cancelOperationsBefore = harness.simulator.operations.filter(
    (operation) => operation.kind === 'cancel',
  ).length
  harness.simulator.overrideNext(202, {
    contractVersion: SIM005_VERSION,
    traceId: 'trace-override-01',
    invocation: { ...pending, cancelRequested: 'not-bool' },
  })
  const malformed = await cancelInvocation(pending.invocationId)
  assertApiError(malformed, 502, 'PLATFORM_RESPONSE_INVALID', '中台响应异常，请稍后重试')
  assert.equal(harness.simulator.invocation(ns, pending.invocationId)?.status, 'pending')
  assert.equal(
    harness.simulator.operations.filter((operation) => operation.kind === 'cancel').length,
    cancelOperationsBefore,
  )
})

function seedBailianChat() {
  seedCredential(harness.simulator, ns, 'vendor-bailian', 'bailian')
  harness.simulator.seedProfile(ns, {
    purpose: 'text.generate',
    profileKey: 'bailian-chat',
    displayName: '合成百炼对话',
    modelId: 'chat-fixture',
    provider: 'bailian',
    credentialAlias: 'vendor-bailian',
    capabilities: ['text.generate'],
    parameters: { prompt: { type: 'string', required: true, minLength: 1, maxLength: 50 } },
    usageShape: 'tokens-only',
  })
}

test('MP-005 真实百炼三字段用量可解析并走通调用，未知字段与非法用量仍被拒绝', async () => {
  seedBailianChat()
  const billed = invocationOf(
    await submit(
      submitBody('usage-bailian-1', {
        profileKey: 'bailian-chat',
        parameters: { prompt: '三字段用量' },
      }),
    ),
    202,
  )
  assert.equal(billed.status, 'succeeded')
  assert.deepEqual(billed.output, {
    text: 'synthetic:chat-fixture:v1',
    parameters: { prompt: '三字段用量' },
  })
  assert.deepEqual(billed.usage, { inputTokens: 4, outputTokens: 2, totalTokens: 6 })
  assert.equal(billed.usage !== null && 'providerFeeMicros' in billed.usage, false)
  const fetched = invocationOf(await getInvocation(billed.invocationId), 200)
  assert.deepEqual(fetched.usage, { inputTokens: 4, outputTokens: 2, totalTokens: 6 })

  const full = await baselineInvocation('usage-full-1', 'chat-valid')
  assert.deepEqual(full.usage, {
    inputTokens: 4,
    outputTokens: 2,
    totalTokens: 6,
    providerFeeMicros: 0,
  })

  harness.simulator.overrideNext(200, {
    contractVersion: SIM005_VERSION,
    traceId: 'trace-override-01',
    invocation: { ...full, usage: { audioMs: 3000 } },
  })
  assert.deepEqual(invocationOf(await getInvocation(full.invocationId), 200).usage, { audioMs: 3000 })

  const invalidUsages: Record<string, unknown>[] = [
    { audioMs: -1 },
    { audioMs: 30.5 },
    { audioMs: '3000' },
    { inputTokens: 4, outputTokens: 2, totalTokens: 6, providerFeeMicros: 1, currency: 'CNY' },
    { inputTokens: -1, outputTokens: 2, totalTokens: 6, providerFeeMicros: 1 },
    { inputTokens: 4, outputTokens: 2.5, totalTokens: 6, providerFeeMicros: 1 },
    { inputTokens: 4, outputTokens: 2, totalTokens: '6', providerFeeMicros: 1 },
    { inputTokens: 4, outputTokens: 2, totalTokens: 6, providerFeeMicros: null },
  ]
  for (const usage of invalidUsages) {
    harness.simulator.overrideNext(200, {
      contractVersion: SIM005_VERSION,
      traceId: 'trace-override-01',
      invocation: { ...full, usage },
    })
    assertApiError(
      await getInvocation(full.invocationId),
      502,
      'PLATFORM_RESPONSE_INVALID',
      '中台响应异常，请稍后重试',
    )
  }
})

test('MP-CNY 模型查单向旧客户端无损返回费用，币种、精度及双字段冲突拒绝', async () => {
  const full = await baselineInvocation('cny-fee-1', 'chat-valid')
  const fetchUsage = (usage: Record<string, unknown>) => {
    harness.simulator.overrideNext(200, {
      contractVersion: SIM005_VERSION,
      traceId: 'trace-override-01',
      invocation: { ...full, usage },
    })
    return getInvocation(full.invocationId)
  }
  const providerFeeCny = { currency: 'CNY', amount: '3.256800' }
  const legacy = { inputTokens: 4, providerFeeMicros: 3256800 }
  for (const usage of [
    { inputTokens: 4, providerFeeCny },
    { ...legacy, providerFeeCny },
  ]) {
    assert.deepEqual(invocationOf(await fetchUsage(usage), 200).usage, legacy)
  }
  assert.deepEqual(invocationOf(await fetchUsage({ inputTokens: 4, providerFeeCny: null }), 200).usage, {
    inputTokens: 4,
  })
  for (const usage of [
    { providerFeeCny, providerFeeMicros: 3256801 },
    { providerFeeCny: null, providerFeeMicros: 0 },
    { providerFeeCny: { currency: 'USD', amount: '1' } },
    { providerFeeCny: { currency: 'CNY', amount: '1.0000001' } },
    { providerFeeCny: { currency: 'CNY', amount: '9007199254.740992' } },
  ]) {
    assertApiError(await fetchUsage(usage), 502, 'PLATFORM_RESPONSE_INVALID', '中台响应异常，请稍后重试')
  }
})

test('MP-CNY 查单仅按请求头显示已确认的人民币，未知费用显式为空', async () => {
  const full = await baselineInvocation('cny-query-1', 'chat-valid')
  const get = async (usage: Record<string, unknown>, currency: string) => {
    harness.simulator.overrideNext(200, {
      contractVersion: SIM005_VERSION,
      traceId: 'trace-override-01',
      invocation: { ...full, usage },
    })
    return invocationOf(
      await harness.api(sc, `/invocations/${full.invocationId}`, {
        headers: { 'X-Optisensus-Money': currency },
      }),
      200,
    ).usage
  }
  const confirmed = { providerFeeCny: { currency: 'CNY', amount: '3.2568' } }
  assert.deepEqual(await get(confirmed, 'CNY'), {
    providerFeeMicros: 3256800,
    providerFeeCny: { currency: 'CNY', amount: '3.256800' },
  })
  assert.deepEqual(await get(confirmed, 'USD'), { providerFeeMicros: 3256800 })
  assert.deepEqual(await get({ totalTokens: 6 }, 'CNY'), { totalTokens: 6, providerFeeCny: null })
  assert.deepEqual(await get({ providerFeeMicros: 12 }, 'CNY'), {
    providerFeeMicros: 12,
    providerFeeCny: null,
  })
})
