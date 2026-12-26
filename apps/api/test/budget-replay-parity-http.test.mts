import { connectGeneratedClient } from '@optisensus/database'
import type * as BudgetOps from '../src/task-budget-call-ops.ts'
import { speechApi, speechBody, speechOf } from './support/mp-006-test-support.mts'
import { seedLProfile } from './support/mp-005-l-fixtures.mts'
import assert from 'node:assert/strict'
import { test } from 'node:test'
import { submitBody } from './support/mp-005-test-support.mts'
import {
  ASYNC_MODEL,
  SYNC_MODEL,
  activeHarness as harness,
  configureModelBudget,
  configureSpeechBudget,
  newModelScenario,
  submission,
  submit,
  summary,
  useBudgetHarness,
} from './support/budgeted-call-http-fixtures.mts'

useBudgetHarness()

test('已取号后重试遇到 403 不得释放原预留', async () => {
  const sc = await newModelScenario({ modelId: ASYNC_MODEL })
  await configureModelBudget(sc, ASYNC_MODEL)
  const send = () => submit(sc, 'bound-retry-denied')
  const original = submission(await send())
  assert.ok(original.usageId)
  harness.simulator.failNextSubmit(403, 'MODEL_ACCESS_DENIED')
  assert.equal((await send()).status, 403)
  const after = await summary(sc)
  assert.deepEqual(
    after.reservations.map((r) => [r.status, r.usageId]),
    [
      ['reserved', original.usageId],
      ['reserved', original.usageId],
    ],
  )
  assert.equal(
    after.ledgerEntries.some((e) => e.kind === 'release'),
    false,
  )
})

test('已受理的原单重启后撤权，只查原单并补结算，不签发新单', async () => {
  const sc = await newModelScenario({ modelId: SYNC_MODEL })
  await configureModelBudget(sc, SYNC_MODEL)
  const send = () => submit(sc, 'recover-bound')
  harness.simulator.failNextUsageDetail(503, 'PLATFORM_UNAVAILABLE')
  const original = submission(await send())
  assert.ok(original.usageId)
  const pending = await summary(sc)
  assert.equal(pending.totals.reservedAmount, 150)
  await harness.restart()
  harness.simulator.setAuthorization(sc.group.namespace, 'budget-chat', 'revoked', null)
  const start = harness.simulator.requests.length
  const replay = await send()
  assert.equal(replay.status, 200, replay.text)
  assert.deepEqual(replay.body, { status: 'ok', replayed: true, invocation: original })
  const after = await summary(sc)
  assert.equal(after.totals.reservedAmount, 0)
  assert.equal(after.ledgerEntries.filter((e) => e.kind === 'settle').length, 2)
  assert.equal((await submit(sc, 'recover-new')).status, 403)
  assert.equal(
    harness.simulator.requests.slice(start).some((r) => r.method === 'POST'),
    false,
  )
})

test('未知结果后再次被拒不能退款', async () => {
  const sc = await newModelScenario({ modelId: SYNC_MODEL })
  await configureModelBudget(sc, SYNC_MODEL)
  const send = () => submit(sc, 'unknown-then-denied')
  harness.simulator.failNextSubmit(503, 'MODEL_PROVIDER_UNAVAILABLE')
  assert.equal((await send()).status, 503)
  harness.simulator.failNextSubmit(403, 'MODEL_ACCESS_DENIED')
  assert.equal((await send()).status, 403)
  assert.equal((await summary(sc)).totals.reservedAmount, 150)
})

test('档案换模后只能重放原输入与原模型，不能跨工作空间读取', async () => {
  const sc = await newModelScenario({ modelId: ASYNC_MODEL })
  await configureModelBudget(sc, ASYNC_MODEL)
  const key = 'profile-replaced'
  const original = submission(await submit(sc, key))
  const before = await summary(sc)
  const other = await newModelScenario({ modelId: SYNC_MODEL })
  await configureModelBudget(other, SYNC_MODEL)
  harness.simulator.setAuthorization(other.group.namespace, 'budget-chat', 'revoked', null)
  harness.simulator.publish(sc.group.namespace, 'budget-chat', { modelId: SYNC_MODEL })
  const start = harness.simulator.requests.length
  for (const change of [
    { parameters: { prompt: '合成提示词 ' } },
    { input: { messages: [{ role: 'user', content: '其他输入' }] } },
  ]) {
    const response = await harness.api(sc, '/invocations', {
      method: 'POST',
      body: submitBody(key, { profileKey: 'budget-chat', ...change }),
    })
    assert.equal(response.status, 409, response.text)
    assert.equal(response.text.includes(original.invocationId), false)
  }
  assert.deepEqual((await summary(sc)).ledgerEntries, before.ledgerEntries)
  assert.equal((await submit(other, key)).status, 403)
  const response = await submit(sc, key)
  assert.equal(response.status, 200, response.text)
  assert.deepEqual(response.body, { status: 'ok', replayed: true, invocation: original })
  assert.equal(
    harness.simulator.requests.slice(start).some((r) => r.method === 'POST'),
    false,
  )
  assert.equal((await summary(sc)).totals.reservedAmount, 150)
})

test('明确拒绝已退回的预留不能再支持发单', async () => {
  const sc = await newModelScenario({ modelId: SYNC_MODEL })
  await configureModelBudget(sc, SYNC_MODEL)
  const send = () => submit(sc, 'released-no-submit')
  harness.simulator.failNextSubmit(403, 'MODEL_ACCESS_DENIED')
  assert.equal((await send()).status, 403)
  const before = await summary(sc)
  const start = harness.simulator.requests.length
  assert.equal((await send()).status, 409)
  assert.equal(
    harness.simulator.requests.slice(start).some((r) => r.method === 'POST'),
    false,
  )
  assert.deepEqual((await summary(sc)).ledgerEntries, before.ledgerEntries)
})

test('中台补齐默认值后仍按原始请求判断重放', async () => {
  const sc = await harness.newScenario('ic')
  const ns = sc.group.namespace
  seedLProfile(harness.simulator, ns, {
    profileKey: 'budget-chat',
    modelId: ASYNC_MODEL,
    parameters: {
      prompt: { type: 'string', required: true },
      count: { type: 'integer', default: 1 },
    },
  })
  await configureModelBudget(sc, ASYNC_MODEL)
  const key = 'default-replay'
  const original = submission(await submit(sc, key))
  harness.simulator.setAuthorization(ns, 'budget-chat', 'revoked', null)
  const changed = await harness.api(sc, '/invocations', {
    method: 'POST',
    body: submitBody(key, { profileKey: 'budget-chat', parameters: { prompt: '合成提示词', count: 1 } }),
  })
  assert.equal(changed.status, 409)
  const replay = await submit(sc, key)
  assert.equal(replay.status, 200, replay.text)
  assert.deepEqual(replay.body, { status: 'ok', replayed: true, invocation: original })
})

test('语音先收到受理号，旧请求的迟到拒绝不可退回预留，最终只扣一次', async (t) => {
  t.after(() => harness.simulator.setSpeechExtra(undefined))
  const sc = await harness.newScenario('cy')
  await configureSpeechBudget(sc, 'speech.transcribe', false)
  harness.simulator.setSpeechExtra({ usageId: null, modelInvocationId: null })
  const order = speechOf(
    await speechApi(harness, sc, '', { method: 'POST', body: speechBody('stale-reject') }),
    202,
  )
  assert.equal(order.usageId, null)
  const [reservation] = (await summary(sc)).reservations
  assert.ok(reservation)
  const database = await connectGeneratedClient(
    'business',
    harness.space.runtimeEnv.OPTISENSUS_ASSETS_DATABASE_URL!,
  )
  try {
    const { taskCallBudgetMethods } = (await import(
      new URL('../dist/task-budget-call-ops.js', import.meta.url).href
    )) as typeof BudgetOps
    const released = await taskCallBudgetMethods(database).releaseTaskBudgetInScope(
      reservation.taskId,
      { workbench: 'cy', workspaceId: sc.group.workspaceId, ownerNamespace: sc.group.namespace },
      'platform_rejected:SPEECH_VOICE_UNAVAILABLE',
      new Date(),
    )
    assert.equal(released.length, 0)
  } finally {
    await database.$disconnect()
  }
  assert.equal((await summary(sc)).reservations[0]?.status, 'reserved')
  harness.simulator.setSpeechExtra(undefined)
  const read = () => speechApi(harness, sc, `/${order.transcriptionId}`)
  assert.equal(speechOf(await read(), 200).status, 'succeeded')
  assert.equal(speechOf(await read(), 200).status, 'succeeded')
  const settled = await summary(sc)
  assert.equal(settled.ledgerEntries.filter((e) => e.kind === 'release').length, 0)
  assert.equal(settled.ledgerEntries.filter((e) => e.kind === 'settle').length, 1)
})
