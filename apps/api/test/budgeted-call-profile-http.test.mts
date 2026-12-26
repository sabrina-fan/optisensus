import assert from 'node:assert/strict'
import { test } from 'node:test'
import {
  COMPUTE,
  SYNC_MODEL,
  account,
  createRule,
  newModelScenario,
  putBudget,
  seedModelProfile,
  submission,
  submit,
  summary,
  activeHarness as harness,
  useBudgetHarness,
} from './support/budgeted-call-http-fixtures.mts'
import { seedBookTranscription, seedLProfile, parseModelSse } from './support/mp-005-l-fixtures.mts'
import { submitBody } from './support/mp-005-test-support.mts'
import {
  analysisApi,
  analysisBody,
  synthesisApi,
  synthesisBody,
  speechApi,
  speechBody,
  speechOf,
} from './support/mp-006-test-support.mts'
import { createAssistantCanvas, runAssistant } from './support/canvas-assistant-http.mts'
import { withWorkflowGate } from './support/image-workflow-gate.mts'
import { runBody } from './support/canvas-assistant-suite.mts'

useBudgetHarness()
const other = 'vendor-other-budget-v1'

async function dualPricing(
  sc: Awaited<ReturnType<typeof newModelScenario>>,
  model: string,
  taskKind = 'model_invocation',
  operation = 'text.generate',
) {
  await putBudget(sc, model, COMPUTE, 1000)
  await putBudget(sc, other, COMPUTE, 1000)
  await createRule(sc, taskKind, operation, model, [{ unit: COMPUTE, estimateAmount: 50 }])
  await createRule(sc, taskKind, operation, other, [{ unit: COMPUTE, estimateAmount: 80 }])
}

test('同用途双价按授权档案计费，重放不增加流水', async () => {
  const sc = await newModelScenario({ modelId: SYNC_MODEL })
  seedModelProfile(sc, { profileKey: 'budget-other', modelId: other })
  await dualPricing(sc, SYNC_MODEL)
  const result = submission(await submit(sc, 'dual-sync'))
  assert.equal(result.modelId, SYNC_MODEL)
  const first = await summary(sc)
  assert.deepEqual(
    first.reservations.map((r) => [r.model, r.estimatedAmount, r.settledAmount]),
    [[SYNC_MODEL, 50, 17]],
  )
  assert.equal(account(first, COMPUTE, SYNC_MODEL).settledAmount, 17)
  assert.equal(account(first, COMPUTE, other).settledAmount, 0)
  assert.equal((await submit(sc, 'dual-sync')).status, 200)
  assert.deepEqual((await summary(sc)).ledgerEntries, first.ledgerEntries)
  const second = submission(await submit(sc, 'dual-other', 'budget-other'))
  assert.equal(second.modelId, other)
  const both = await summary(sc)
  assert.equal(account(both, COMPUTE, SYNC_MODEL).settledAmount, 17)
  assert.equal(account(both, COMPUTE, other).settledAmount, 17)
  assert.equal(both.reservations.find((r) => r.model === other)?.estimatedAmount, 80)
})

test('流式提交按档案选择低版本价目', async () => {
  const sc = await harness.newScenario('ic')
  const modelId = 'vendor-l-stream-v1'
  seedLProfile(harness.simulator, sc.group.namespace, { profileKey: 'stream-basic', modelId })
  await dualPricing(sc, modelId)
  const res = await harness.api(sc, '/invocations/stream', {
    method: 'POST',
    headers: { Accept: 'text/event-stream' },
    body: submitBody('dual-stream', {
      profileKey: 'stream-basic',
      parameters: { prompt: '合成流式' },
      input: { stream: true, messages: [{ role: 'user', content: '合成输入' }] },
    }),
  })
  assert.equal(res.status, 200, res.text)
  assert.equal(parseModelSse(res.text).at(-1)?.event, 'completed')
  assert.deepEqual(
    (await summary(sc)).reservations.map((r) => r.model),
    [modelId],
  )
})

test('转写按语音档案预留与结算，重放不重复预留', async () => {
  const sc = await harness.newScenario('ic')
  const model = 'synthetic-transcription-v1'
  seedBookTranscription(harness.simulator, sc.group.namespace)
  await dualPricing(sc, model, 'speech', 'speech.transcribe')
  const send = () => speechApi(harness, sc, '', { method: 'POST', body: speechBody('dual-speech') })
  const pending = speechOf(await send(), 202)
  assert.equal(account(await summary(sc), COMPUTE, model).reservedAmount, 50)
  assert.equal(speechOf(await send(), 202).transcriptionId, pending.transcriptionId)
  speechOf(await speechApi(harness, sc, '/' + pending.transcriptionId), 200)
  const view = await summary(sc)
  assert.deepEqual(
    view.reservations.map((r) => [r.model, r.settledAmount]),
    [[model, 300]],
  )
  assert.equal(view.ledgerEntries.length, 2)
})

test('双价下缺价、额度不足、撤权和跨模型复用幂等键均不得改账', async () => {
  const sc = await newModelScenario({ modelId: SYNC_MODEL })
  await dualPricing(sc, SYNC_MODEL)
  seedModelProfile(sc, { profileKey: 'no-price', modelId: 'vendor-unpriced' })
  seedModelProfile(sc, { profileKey: 'budget-other', modelId: other })
  const before = harness.simulator.operations.length
  const missing = await submit(sc, 'dual-missing', 'no-price')
  assert.equal(missing.status, 409, missing.text)
  assert.equal((missing.body as { code: string }).code, 'PRICING_RULE_MISSING')
  await putBudget(sc, SYNC_MODEL, COMPUTE, 49)
  const insufficient = await submit(sc, 'dual-insufficient')
  assert.equal(insufficient.status, 409, insufficient.text)
  assert.equal((insufficient.body as { code: string }).code, 'BUDGET_EXCEEDED')
  await putBudget(sc, SYNC_MODEL, COMPUTE, 1000)
  harness.simulator.setAuthorization(sc.group.namespace, 'budget-chat', 'revoked', null)
  const denied = await submit(sc, 'dual-denied')
  assert.equal(denied.status, 403, denied.text)
  assert.equal(harness.simulator.operations.length, before)
  assert.deepEqual((await summary(sc)).ledgerEntries, [])
  harness.simulator.setAuthorization(sc.group.namespace, 'budget-chat', 'active', null)
  submission(await submit(sc, 'dual-conflict', 'budget-other'))
  const first = await summary(sc)
  assert.equal(account(first, COMPUTE, other).settledAmount, 17)
  const conflict = await submit(sc, 'dual-conflict')
  assert.equal(conflict.status, 409, conflict.text)
  assert.equal((conflict.body as { code: string }).code, 'LEDGER_IDEMPOTENCY_CONFLICT')
  assert.deepEqual((await summary(sc)).ledgerEntries, first.ledgerEntries)
})

test('画布助手业务代理以当前用户和请求档案结算', async () => {
  const sc = await harness.newScenario('ic')
  const modelId = 'vendor-l-canvas-chat-v1'
  seedLProfile(harness.simulator, sc.group.namespace, { profileKey: 'canvas-chat', modelId })
  await dualPricing(sc, modelId)
  const canvas = await createAssistantCanvas(harness, sc)
  const chat = await runAssistant(harness, sc, canvas.id, runBody(undefined, 'canvas-chat', '你好'))
  assert.equal(chat.status, 200, chat.text)
  assert.deepEqual(
    (await summary(sc)).reservations.map((r) => [r.model, r.settledAmount]),
    [[modelId, 17]],
  )
})

for (const [purpose, profileKey, api, body] of [
  ['speech.analyze', 'analysis-default', analysisApi, analysisBody],
  ['speech.synthesize', 'synthesis-default', synthesisApi, synthesisBody],
] as const) {
  test(purpose + ' 双价按语音档案选择账户', async () => {
    const sc = await harness.newScenario('ic')
    const modelId = 'synthetic-' + profileKey
    seedLProfile(harness.simulator, sc.group.namespace, { profileKey, modelId, purpose, parameters: {} })
    await dualPricing(sc, modelId, 'speech', purpose)
    const response = await api(harness, sc, '', { method: 'POST', body: body('dual-' + profileKey) })
    assert.equal(response.status, 202, response.text)
    assert.deepEqual(
      (await summary(sc)).reservations.map((r) => [r.model, r.estimatedAmount]),
      [[modelId, 50]],
    )
  })
}

test('仅 A 发布价目时已授权 B 不得调用供应商或动用 A 的账户', async () => {
  const sc = await newModelScenario({ modelId: SYNC_MODEL })
  seedModelProfile(sc, { profileKey: 'budget-other', modelId: other })
  await putBudget(sc, SYNC_MODEL, COMPUTE, 1000)
  await createRule(sc, 'model_invocation', 'text.generate', SYNC_MODEL, [
    { unit: COMPUTE, estimateAmount: 50 },
  ])
  const before = harness.simulator.requests.length
  const response = await submit(sc, 'single-other', 'budget-other')
  const view = await summary(sc)
  assert.deepEqual(
    {
      status: response.status,
      code: (response.body as { code?: string }).code,
      posts: harness.simulator.requests.slice(before).filter((r) => r.method === 'POST').length,
      reservations: view.reservations.map((r) => [r.model, r.estimatedAmount, r.settledAmount]),
      entries: view.ledgerEntries.length,
    },
    { status: 409, code: 'PRICING_RULE_MISSING', posts: 0, reservations: [], entries: 0 },
  )
  submission(await submit(sc, 'single-right'))
  assert.equal(account(await summary(sc), COMPUTE, SYNC_MODEL).settledAmount, 17)
})

test('原预留重放不要求第二份余额，撤权或同档案换模后不能借旧预留提交', async () => {
  const sc = await newModelScenario({ modelId: SYNC_MODEL })
  await putBudget(sc, SYNC_MODEL, COMPUTE, 50)
  await createRule(sc, 'model_invocation', 'text.generate', SYNC_MODEL, [
    { unit: COMPUTE, estimateAmount: 50 },
  ])
  const send = () => submit(sc, 'single-replay')
  submission(await send())
  const first = await summary(sc)
  assert.equal((await send()).status, 200)
  const start = harness.simulator.requests.length
  const ns = sc.group.namespace
  harness.simulator.setAuthorization(ns, 'budget-chat', 'revoked', null)
  assert.equal((await send()).status, 403)
  harness.simulator.setAuthorization(ns, 'budget-chat', 'active', null)
  harness.simulator.publish(ns, 'budget-chat', { modelId: other })
  const changed = await send()
  assert.equal(changed.status, 409, changed.text)
  assert.equal((changed.body as { code: string }).code, 'LEDGER_IDEMPOTENCY_CONFLICT')
  assert.equal(
    harness.simulator.requests.slice(start).some((r) => r.method === 'POST'),
    false,
  )
  assert.deepEqual((await summary(sc)).ledgerEntries, first.ledgerEntries)
})

test('单价流式及语音均拒绝已授权但没有匹配价目的模型', async () => {
  const sc = await harness.newScenario('ic')
  const ns = sc.group.namespace
  seedLProfile(harness.simulator, ns, { profileKey: 'stream-basic', modelId: 'vendor-l-stream-v1' })
  seedBookTranscription(harness.simulator, ns)
  await putBudget(sc, other, COMPUTE, 1000)
  for (const [kind, purpose] of [
    ['model_invocation', 'text.generate'],
    ['speech', 'speech.transcribe'],
  ] as const) {
    await createRule(sc, kind, purpose, other, [{ unit: COMPUTE, estimateAmount: 50 }])
  }
  const before = harness.simulator.requests.length
  const stream = await harness.api(sc, '/invocations/stream', {
    method: 'POST',
    headers: { Accept: 'text/event-stream' },
    body: submitBody('single-stream', {
      profileKey: 'stream-basic',
      parameters: { prompt: '合成流式' },
      input: { stream: true, messages: [{ role: 'user', content: '合成输入' }] },
    }),
  })
  const speech = await speechApi(harness, sc, '', { method: 'POST', body: speechBody('single-speech') })
  for (const res of [stream, speech]) {
    assert.equal(res.status, 409, res.text)
    assert.equal((res.body as { code: string }).code, 'PRICING_RULE_MISSING')
  }
  assert.equal(
    harness.simulator.requests.slice(before).some((r) => r.method === 'POST'),
    false,
  )
  assert.deepEqual((await summary(sc)).ledgerEntries, [])
})

test('目录查询后档案切换，实际回执模型不同则原预留待核对，不绑定也不扣款', async () => {
  const sc = await newModelScenario({ modelId: SYNC_MODEL })
  await dualPricing(sc, SYNC_MODEL)
  const response = await withWorkflowGate(
    harness,
    '/v1/models/invocations',
    () => submit(sc, 'model-switch'),
    async () => {
      harness.simulator.publish(sc.group.namespace, 'budget-chat', { modelId: other })
    },
  )
  assert.equal(submission(response).modelId, other)
  const view = await summary(sc)
  assert.equal(view.totals.settledAmount, 0)
  assert.deepEqual(
    view.reservations.map((r) => [r.model, r.status, r.usageId]),
    [[SYNC_MODEL, 'reserved', null]],
  )
  assert.ok(view.ledgerEntries.some((e) => e.kind === 'review' && e.reason === 'model_mismatch'))
})
