import assert from 'node:assert/strict'
import { test } from 'node:test'
import { startModelHarness } from './support/mp-005-harness.mts'
import { connectGeneratedClient } from '@optisensus/database'
import { usagePath } from './support/budgeted-call-http-fixtures.mts'
import { submitBody, invocationOf, capabilitiesOf } from './support/mp-005-test-support.mts'
import { seedLProfile } from './support/mp-005-l-fixtures.mts'

const { parseInvocationView } = (await import(
  new URL('../dist/mp-005-views.js', import.meta.url).href
)) as typeof import('../src/mp-005-views.ts')
const modelId = 'chat-fixture'
const profileKey = 'text-enabled'
const at = '2026-12-30T05:00:00.000Z'
const invocation = {
  invocationId: 'test',
  usageId: 'usage_demo',
  status: 'succeeded',
  profileKey,
  configVersion: 1,
  modelId,
  purpose: 'text.generate',
  provider: 'bailian',
  credentialAlias: 'chat',
  parameters: {},
  inputDigest: 'a'.repeat(64),
  providerRequestId: 'order',
  cancelRequested: false,
  output: { text: 'ok' },
  error: null,
  stream: null,
  createdAt: at,
  updatedAt: at,
  completedAt: at,
}
test('MP-005 金额和明细随回执保留，分项守恒，缺失不补零，未知字段拒绝', () => {
  const textDetails = {
    meteredAt: at,
    cachedInputTokens: 0,
    uncachedInputTokens: 43,
    reasoningTokens: 10,
    nonReasoningOutputTokens: 3,
    tariffVersion: 'rate-v1',
    tariffBand: 'off_peak',
    inputRateCny: '1.000000',
    cacheRateCny: '0.020000',
    outputRateCny: '4.000000',
    calculatedFeeCny: '0.000095',
  }
  const usage = { inputTokens: 43, outputTokens: 13, totalTokens: 56 }
  assert.deepEqual(parseInvocationView({ ...invocation, usage })?.usage, usage)
  for (const details of [textDetails, { meteredAt: at }]) {
    const full = { ...usage, textDetails: details }
    assert.deepEqual(parseInvocationView({ ...invocation, usage: full })?.usage, full)
  }
  for (const extra of [
    { cachedInputTokens: 1 },
    { reasoningTokens: 8 },
    { tariffBand: 'other' },
    { reasoning_content: 'private' },
    { meteredAt: 'x' },
    { cacheRateCny: '-0.2' },
    { calculatedFeeCny: '0.000096' },
    { outputRateCny: undefined },
  ]) {
    assert.equal(
      parseInvocationView({ ...invocation, usage: { ...usage, textDetails: { ...textDetails, ...extra } } }),
      undefined,
    )
  }
})

test('MP-005 已授权通用文本免个人限额，其他模型仍受预算保护', async (t) => {
  const ctx = await setupMeter(t)
  await assertSingleSubmission(ctx)
  const submit = await assertBudgetBoundaries(ctx)
  const { h, sc, db, body, submissions, read, base } = ctx
  const raced = await Promise.all([submit({ idempotencyKey: 'race' }), submit({ idempotencyKey: 'race' })])
  assert.equal(raced.filter((r) => r.status === 202).length, 1)
  assert.equal(submissions(), 2)
  const stream = await h.api(sc, '/invocations/stream', {
    method: 'POST',
    body: {
      ...body,
      input: { messages: [{ role: 'user', content: 'stream' }], stream: true },
      idempotencyKey: 'stream',
    },
  })
  assert.equal(stream.status, 200, stream.text)
  assert.match(stream.text, /event: completed/u)
  assert.equal((await read()).length, 3)
  for (const key of ['cy', 'jm'] as const) {
    const target = await h.newScenario(key)
    seedLProfile(h.simulator, target.group.namespace, base)
    const text = await h.api(target, '/invocations', { method: 'POST', body })
    assert.equal(text.status, 202, text.text)
    assert.equal(
      await db.textUsageOrder.count({
        where: {
          ownerNamespace: target.group.namespace,
          workbench: key,
          userId: target.group.account.userId,
        },
      }),
      1,
    )
  }
  assert.equal((await read()).length, 3)
})

async function setupMeter(t: import('node:test').TestContext) {
  const h = await startModelHarness({
    extraEnv: { OPTISENSUS_BUDGET_UNCONFIGURED_MODE: undefined, OPTISENSUS_TEXT_MODEL_ID: modelId },
  })
  t.after(() => h.close())
  const sc = await h.newScenario('ic')
  const db = await connectGeneratedClient('business', h.adminUrl)
  t.after(() => db.$disconnect())
  const base = {
    profileKey,
    modelId,
    provider: 'bailian',
    parameters: {},
    usageShape: 'tokens-only' as const,
  }
  const seed = (model: typeof base & { purpose?: string; capabilities?: string[] }) =>
    seedLProfile(h.simulator, sc.group.namespace, model)
  seed(base)
  seed({ ...base, profileKey: 'not-current', modelId: 'other' })
  seed({ ...base, profileKey: 'wrong-channel', provider: 'http' })
  seed({
    ...base,
    profileKey: 'speech-other',
    purpose: 'speech.transcribe',
    capabilities: ['audio.transcribe'],
  })
  const capabilities = capabilitiesOf(await h.api(sc, '/capabilities?purpose=text.generate'))
  assert.deepEqual(
    capabilities.map((p) => p.profileKey),
    [profileKey],
  )
  const read = () => db.textUsageOrder.findMany({ where: { ownerNamespace: sc.group.namespace } })
  const submissions = () => h.simulator.operations.filter((op) => op.kind === 'submit').length
  const body = submitBody('metered-text-key-1', { profileKey, parameters: {}, input: { prompt: '合成测试' } })

  return { h, sc, db, base, submissions, read, body }
}
type Meter = Awaited<ReturnType<typeof setupMeter>>

async function assertSingleSubmission({ h, sc, submissions, read, body }: Meter) {
  const result = await h.api(sc, '/invocations', { method: 'POST', body })
  assert.equal(result.status, 202, result.text)
  const accepted = invocationOf(result, 202)
  const [original] = await read()
  assert.equal(original?.invocationId, accepted.invocationId)
  assert.equal(original?.userId, sc.group.account.userId)
  assert.equal(original?.costState, 'pending')
  assert.equal(original?.chargedCny, null)
  assert.ok(accepted.usage?.totalTokens !== undefined)
  assert.equal(original?.totalTokens, BigInt(accepted.usage.totalTokens))
  assert.equal(
    JSON.stringify(original, (_key, v: unknown) => (typeof v === 'bigint' ? v.toString() : v)).includes(
      '合成测试',
    ),
    false,
  )
  const replay = await h.api(sc, '/invocations', { method: 'POST', body })
  assert.equal(replay.status, 200, replay.text)
  assert.equal(invocationOf(replay, 200).invocationId, accepted.invocationId)
  assert.equal(submissions(), 1)
  assert.deepEqual(await read(), [original])
}
async function assertBudgetBoundaries({ h, sc, body, read, submissions }: Meter) {
  const summary = async (cookie = sc.group.account.cookie) => {
    const res = await h.request(usagePath(sc, '/summary?pageSize=20'), { cookie })
    assert.equal(res.status, 200, res.text)
    return res.body as { counts: { accounts: number }; textUsage?: Record<string, unknown> }
  }
  const view = await summary()
  assert.equal(view.counts.accounts, 0)
  assert.partialDeepStrictEqual(view.textUsage, {
    orders: 1,
    pending: 1,
    confirmed: 0,
    chargedCny: null,
    calculatedCny: null,
  })
  const viewer = await h.addViewer(sc)
  assert.equal((await summary(viewer.cookie)).textUsage, undefined)
  const submit = (changes: Record<string, unknown>, cookie = sc.group.account.cookie) =>
    h.api(sc, '/invocations', { method: 'POST', body: { ...body, ...changes }, cookie })
  const nonchat = await submit({ idempotencyKey: 'not-voice', input: { text: '不能用于合成语音' } })
  assert.equal(nonchat.status, 400)
  assert.equal((await submit({ input: { prompt: '不同内容' } })).status, 409)
  assert.equal((await submit({ profileKey: 'wrong-channel' })).status, 403)
  assert.equal((await submit({ profileKey: 'not-current' })).status, 403)
  assert.equal((await submit({ idempotencyKey: 'readonly' }, viewer.cookie)).status, 403)
  const denied = await submit({
    purpose: 'speech.transcribe',
    profileKey: 'speech-other',
    idempotencyKey: 'speech',
  })
  assert.equal(denied.status, 409, denied.text)
  assert.partialDeepStrictEqual(denied.body, { code: 'BUDGET_ACCOUNT_MISSING' })
  h.simulator.setAuthorization(sc.group.namespace, profileKey, 'revoked', null)
  assert.equal((await submit({ idempotencyKey: 'noaccess' })).status, 403)
  assert.equal((await read()).length, 1)
  assert.equal(submissions(), 1)
  h.simulator.setAuthorization(sc.group.namespace, profileKey, 'active', null)

  return submit
}

test('脚本分镜使用已配置的文本模型，未开预算仍按用户记账，同键重放不重投', async (t) => {
  const { h, sc, base, body, read, submissions } = await setupMeter(t)
  const purpose = 'script.storyboard'
  const profileKey = 'storyboard-default'
  seedLProfile(h.simulator, sc.group.namespace, {
    ...base,
    profileKey,
    purpose,
    capabilities: ['text.generate', 'vision.analyze'],
  })
  const views = capabilitiesOf(await h.api(sc, '/capabilities?purpose=' + purpose))
  assert.deepEqual(
    views.map((x) => x.profileKey),
    [profileKey],
  )
  const request = {
    ...body,
    purpose,
    profileKey,
    expectedModel: { modelId, configVersion: views[0]!.configVersion },
    input: { messages: [{ role: 'user', content: '合成分镜' }] },
  }
  const first = await h.api(sc, '/invocations', { method: 'POST', body: request })
  const original = invocationOf(first, 202)
  assert.equal(original.status, 'succeeded')
  const again = invocationOf(await h.api(sc, '/invocations', { method: 'POST', body: request }), 200)
  assert.equal(again.invocationId, original.invocationId)
  assert.equal(submissions(), 1)
  const orders = await read()
  assert.equal(orders.length, 1)
  assert.equal(orders[0]!.purpose, purpose)
  assert.equal(orders[0]!.invocationId, original.invocationId)
  assert.equal(orders[0]!.userId, sc.group.account.userId)
  assert.equal(orders[0]!.chargedCny, null)
})
