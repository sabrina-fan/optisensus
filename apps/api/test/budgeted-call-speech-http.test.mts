import assert from 'node:assert/strict'
import { test } from 'node:test'
import {
  speechApi,
  speechBody,
  speechOf,
  synthesisApi,
  synthesisBody,
  synthesisOf,
} from './support/mp-006-test-support.mts'
import {
  COMPUTE,
  FEE,
  SPEECH_MODEL,
  SYNC_MODEL,
  TOKENS_MODEL,
  account,
  configureSpeechBudget,
  newModelScenario,
  reservationsByUsage,
  submission,
  submit,
  summary,
  activeHarness as harness,
  useBudgetHarness,
} from './support/budgeted-call-http-fixtures.mts'

useBudgetHarness()

test('语音转写按真实 usageId 预留结算并幂等重放', async () => {
  const sc = await harness.newScenario('ic')
  await configureSpeechBudget(sc, 'speech.transcribe', true)
  const submitted = speechOf(
    await speechApi(harness, sc, '', { method: 'POST', body: speechBody('speech-budget-1') }),
    202,
  )
  assert.equal(submitted.status, 'transcribing')
  assert.ok(submitted.usageId)
  assert.match(submitted.usageId, /^usage_spc_sim_/u)
  const first = await summary(sc)
  const reserved = reservationsByUsage(first, submitted.usageId)
  assert.equal(reserved.length, 2)
  assert.ok(reserved.every((entry) => entry.status === 'reserved'))
  assert.equal(account(first, FEE, SPEECH_MODEL).reservedAmount, 100)
  const fetched = speechOf(await speechApi(harness, sc, `/${submitted.transcriptionId}`), 200)
  assert.equal(fetched.status, 'succeeded')
  assert.equal(fetched.usageId, submitted.usageId)
  const settled = await summary(sc)
  const settledReservations = reservationsByUsage(settled, submitted.usageId!)
  assert.ok(settledReservations.every((entry) => entry.status === 'settled'))
  assert.equal(account(settled, FEE, SPEECH_MODEL).settledAmount, 120)
  assert.equal(account(settled, COMPUTE, SPEECH_MODEL).settledAmount, 300)
  const ledgerIds = settled.ledgerEntries.map((entry) => entry.id).join(',')
  const replay = speechOf(
    await speechApi(harness, sc, '', { method: 'POST', body: speechBody('speech-budget-1') }),
    202,
  )
  assert.equal(replay.transcriptionId, submitted.transcriptionId)
  const replayed = await summary(sc)
  assert.equal(replayed.ledgerEntries.map((entry) => entry.id).join(','), ledgerIds)
  assert.equal(account(replayed, FEE, SPEECH_MODEL).settledAmount, 120)
})

test('语音取消按平台终态释放预留', async () => {
  const cancelSc = await harness.newScenario('ic')
  await configureSpeechBudget(cancelSc, 'speech.transcribe', false)
  const pending = speechOf(
    await speechApi(harness, cancelSc, '', { method: 'POST', body: speechBody('speech-cancel-1') }),
    202,
  )
  assert.ok(pending.usageId)
  const cancelled = speechOf(
    await speechApi(harness, cancelSc, `/${pending.transcriptionId}/cancel`, {
      method: 'POST',
      body: {},
    }),
    200,
  )
  assert.equal(cancelled.status, 'cancelled')
  const released = await summary(cancelSc)
  assert.ok(reservationsByUsage(released, pending.usageId!).every((entry) => entry.status === 'released'))
  assert.equal(account(released, FEE, SPEECH_MODEL).reservedAmount, 0)
  assert.equal(
    released.ledgerEntries.some((entry) => entry.kind === 'settle'),
    false,
  )
})

test('语音提交明确 4xx 释放预留，5xx 结果未知保留待核对', async () => {
  const rejected = await harness.newScenario('ic')
  await configureSpeechBudget(rejected, 'speech.transcribe', false)
  harness.simulator.failNextSpeech(403, 'SPEECH_VOICE_UNAVAILABLE')
  const denied = await speechApi(harness, rejected, '', {
    method: 'POST',
    body: speechBody('speech-reject-403-1'),
  })
  assert.equal(denied.status, 403, denied.text)
  assert.equal((denied.body as { code: string }).code, 'SPEECH_VOICE_UNAVAILABLE')
  const released = await summary(rejected)
  assert.equal(released.reservations.length, 1)
  assert.equal(released.reservations[0]!.status, 'released')
  assert.equal(released.reservations[0]!.releaseReason, 'platform_rejected:SPEECH_VOICE_UNAVAILABLE')
  assert.deepEqual(released.ledgerEntries.map((entry) => entry.kind).sort(), ['release', 'reserve'])
  assert.equal(account(released, FEE, SPEECH_MODEL).reservedAmount, 0)
  assert.equal(account(released, FEE, SPEECH_MODEL).settledAmount, 0)

  const unknown = await harness.newScenario('ic')
  await configureSpeechBudget(unknown, 'speech.transcribe', false)
  harness.simulator.failNextSpeech(503, 'SPEECH_UNAVAILABLE')
  const failed = await speechApi(harness, unknown, '', {
    method: 'POST',
    body: speechBody('speech-unknown-503-1'),
  })
  assert.equal(failed.status, 503, failed.text)
  const reserved = await summary(unknown)
  assert.equal(reserved.reservations.length, 1)
  assert.equal(reserved.reservations[0]!.status, 'reserved')
  assert.ok(
    reserved.ledgerEntries.some(
      (entry) => entry.kind === 'review' && entry.reason === 'call_outcome_unknown:platform_unavailable',
    ),
  )
  assert.equal(
    reserved.ledgerEntries.some((entry) => entry.kind === 'settle' || entry.kind === 'release'),
    false,
  )
  assert.equal(account(reserved, FEE, SPEECH_MODEL).reservedAmount, 100)
})

test('语音合成按真实 usageId 直接结算', async () => {
  const synthSc = await harness.newScenario('ic')
  await configureSpeechBudget(synthSc, 'speech.synthesize', false)
  const synthResponse = await harness.request(
    `/v1/workbench/workspaces/${synthSc.group.workspaceId}/workbenches/${synthSc.group.workbench}/speech/syntheses`,
    {
      method: 'POST',
      cookie: synthSc.group.account.cookie,
      body: {
        idempotencyKey: 'speech-synth-1',
        synthesis: { text: '合成配音', voice: 'zh-CN-synthetic', rate: 1 },
        model: {
          purpose: 'speech.synthesize',
          profileKey: 'synthesis-default',
          parameters: {},
        },
      },
    },
  )
  assert.equal(synthResponse.status, 202, synthResponse.text)
  const synthesis = (synthResponse.body as { synthesis: { synthesisId: string; usageId: string } }).synthesis
  assert.match(synthesis.usageId, /^usage_syn_sim_/u)
  const synthView = await summary(synthSc)
  const synthReservations = reservationsByUsage(synthView, synthesis.usageId)
  assert.equal(synthReservations.length, 1)
  assert.equal(synthReservations[0]!.status, 'settled')
  assert.equal(account(synthView, FEE, SPEECH_MODEL).settledAmount, 80)
})

test('CY 转写受理后才产生用量，同范围并行原单按编号对账且重复查询只扣一次', async (t) => {
  t.after(() => harness.simulator.setSpeechExtra(undefined))
  const sc = await harness.newScenario('cy')
  await configureSpeechBudget(sc, 'speech.transcribe', false)
  harness.simulator.setSpeechExtra({ usageId: null, modelInvocationId: null })
  const post = async (key: string) =>
    speechOf(await speechApi(harness, sc, '', { method: 'POST', body: speechBody(key) }), 202)
  const first = await post('late-first')
  const [original] = (await summary(sc)).reservations
  const second = await post('late-second')
  assert.equal(first.usageId, null)
  assert.notEqual(first.transcriptionId, second.transcriptionId)
  await harness.restart()
  harness.simulator.setSpeechExtra(undefined)
  const read = () => speechApi(harness, sc, `/${first.transcriptionId}`)
  const [a, b] = await Promise.all([read(), read()])
  const done = speechOf(a, 200)
  assert.equal(speechOf(b, 200).usageId, done.usageId)
  assert.equal(done.status, 'succeeded')
  assert.ok(done.usageId)
  const settled = await summary(sc)
  assert.deepEqual(
    reservationsByUsage(settled, done.usageId).map((r) => r.id),
    [original!.id],
  )
  assert.equal(account(settled, FEE, SPEECH_MODEL).settledAmount, 120)
  assert.equal((await post('late-first')).transcriptionId, first.transcriptionId)
  const replayed = await summary(sc)
  assert.equal(replayed.ledgerEntries.filter((e) => e.kind === 'settle').length, 1)
  assert.equal(account(replayed, FEE, SPEECH_MODEL).reservedAmount, 100)
})

test('TTS 合成中无用量不提前核销，终态查询补齐原单，同键重放不多扣', async (t) => {
  const sc = await harness.newScenario('cy')
  await configureSpeechBudget(sc, 'speech.synthesize', false)
  t.after(() => harness.simulator.setSpeechExtra(undefined))
  harness.simulator.setSpeechExtra({
    status: 'synthesizing',
    usageId: null,
    audio: null,
    completedAt: null,
    modelInvocationId: null,
  })
  const post = async () =>
    synthesisOf(
      await synthesisApi(harness, sc, '', {
        method: 'POST',
        body: synthesisBody('late-synthesis'),
      }),
      202,
    )
  const pending = await post()
  assert.equal(pending.usageId, null)
  const before = await summary(sc)
  assert.deepEqual(
    before.ledgerEntries.map((e) => e.kind),
    ['reserve'],
  )
  harness.simulator.setSpeechExtra(undefined)
  const done = synthesisOf(await synthesisApi(harness, sc, `/${pending.synthesisId}`), 200)
  assert.ok(done.usageId)
  assert.equal((await summary(sc)).reservations[0]!.usageId, done.usageId)
  assert.equal((await post()).synthesisId, pending.synthesisId)
  const after = await summary(sc)
  assert.equal(after.reservations.length, 1)
  assert.equal(after.reservations[0]!.id, before.reservations[0]!.id)
  assert.equal(account(after, FEE, SPEECH_MODEL).settledAmount, 80)
})

test('转写取消时仍无用量只记一次待核对，后续释放凭据归回原单', async (t) => {
  const sc = await harness.newScenario('cy')
  await configureSpeechBudget(sc, 'speech.transcribe', false)
  t.after(() => harness.simulator.setSpeechExtra(undefined))
  harness.simulator.setSpeechExtra({ usageId: null, modelInvocationId: null })
  const pending = speechOf(
    await speechApi(harness, sc, '', { method: 'POST', body: speechBody('cancel-late') }),
    202,
  )
  const path = `/${pending.transcriptionId}`
  const cancelled = speechOf(
    await speechApi(harness, sc, path + '/cancel', { method: 'POST', body: {} }),
    200,
  )
  assert.equal(cancelled.status, 'cancelled')
  speechOf(await speechApi(harness, sc, path), 200)
  const held = await summary(sc)
  assert.equal(held.reservations[0]!.status, 'reserved')
  assert.deepEqual(
    held.ledgerEntries.filter((e) => e.kind === 'review').map((e) => e.reason),
    ['usage_reference_missing'],
  )
  harness.simulator.setSpeechExtra(undefined)
  const released = speechOf(await speechApi(harness, sc, path), 200)
  assert.ok(released.usageId)
  const after = await summary(sc)
  assert.equal(after.reservations[0]!.usageId, released.usageId)
  assert.equal(after.reservations[0]!.status, 'released')
  assert.equal(account(after, FEE, SPEECH_MODEL).settledAmount, 0)
})

test('已受理的转写同键重试遭拒不释放原单，后续仍可结算', async (t) => {
  const sc = await harness.newScenario('cy')
  await configureSpeechBudget(sc, 'speech.transcribe', false)
  t.after(() => harness.simulator.setSpeechExtra(undefined))
  harness.simulator.setSpeechExtra({ usageId: null, modelInvocationId: null })
  const post = () => speechApi(harness, sc, '', { method: 'POST', body: speechBody('retry-rejected') })
  const pending = speechOf(await post(), 202)
  harness.simulator.setSpeechExtra(undefined)
  harness.simulator.failNextSpeech(403, 'SPEECH_VOICE_UNAVAILABLE')
  assert.equal((await post()).status, 403)
  assert.equal((await summary(sc)).reservations[0]!.status, 'reserved')
  speechOf(await speechApi(harness, sc, `/${pending.transcriptionId}`), 200)
  assert.equal(account(await summary(sc), FEE, SPEECH_MODEL).settledAmount, 120)
})

test('迟到用量属于其他模型调用时不污染预留，正确回执可恢复', async (t) => {
  const sc = await newModelScenario({ modelId: TOKENS_MODEL, usageShape: 'tokens-only' })
  const other = submission(await submit(sc, 'other-invocation'))
  await configureSpeechBudget(sc, 'speech.transcribe', false)
  t.after(() => harness.simulator.setSpeechExtra(undefined))
  harness.simulator.setSpeechExtra({ usageId: null, modelInvocationId: null })
  const pending = speechOf(
    await speechApi(harness, sc, '', { method: 'POST', body: speechBody('wrong-subject') }),
    202,
  )
  const read = async () => speechOf(await speechApi(harness, sc, `/${pending.transcriptionId}`), 200)
  harness.simulator.setSpeechExtra({ usageId: other.usageId })
  assert.equal((await read()).usageId, other.usageId)
  const held = await summary(sc)
  assert.equal(held.reservations[0]!.usageId, null)
  assert.equal(held.reservations[0]!.status, 'reserved')
  assert.ok(held.ledgerEntries.some((e) => e.kind === 'review'))
  harness.simulator.setSpeechExtra(undefined)
  const done = await read()
  assert.ok(done.usageId)
  const after = await summary(sc)
  assert.equal(after.reservations[0]!.usageId, done.usageId)
  assert.equal(account(after, FEE, SPEECH_MODEL).settledAmount, 120)
})

test('中台模型调用回执按 modelInvocationId 归属，unknown 保留实号待核，重放后恢复', async (t) => {
  const sc = await newModelScenario({ modelId: SYNC_MODEL })
  // 用模拟平台的模型调用构造中台语音服务实际关联的 model_invocation 详情。
  const invocation = submission(await submit(sc, 'speech-linked-invocation'))
  assert.ok(invocation.usageId)
  await configureSpeechBudget(sc, 'speech.transcribe', true)
  t.after(() => harness.simulator.setSpeechExtra(undefined))
  harness.simulator.setSpeechExtra({ usageId: null, modelInvocationId: null })
  const post = async () =>
    speechOf(
      await speechApi(harness, sc, '', {
        method: 'POST',
        body: speechBody('speech-unknown-linked'),
      }),
      202,
    )
  const pending = await post()
  harness.simulator.setSpeechExtra({
    usageId: invocation.usageId,
    modelInvocationId: invocation.invocationId,
  })
  harness.simulator.setUsageOverride(invocation.usageId, { state: 'unknown' })
  const done = speechOf(await speechApi(harness, sc, `/${pending.transcriptionId}`), 200)
  assert.equal(done.status, 'succeeded')
  const held = await summary(sc)
  assert.equal(reservationsByUsage(held, invocation.usageId).length, 2)
  assert.ok(held.reservations.every((r) => r.status === 'reserved' && r.measuredQuantity === null))
  assert.equal(held.ledgerEntries.filter((e) => e.reason === 'platform_usage_unknown').length, 2)
  harness.simulator.setUsageOverride(invocation.usageId, undefined)
  assert.equal((await post()).transcriptionId, pending.transcriptionId)
  const settled = await summary(sc)
  assert.equal(account(settled, COMPUTE, SPEECH_MODEL).settledAmount, 17)
  assert.ok(settled.reservations.every((r) => r.executionId === invocation.providerRequestId))
})

test('跨命名空间同单号和同键各自留账，错单查询不触碰另一个租户', async (t) => {
  t.after(() => harness.simulator.setSpeechExtra(undefined))
  const sc = await harness.newScenario('cy')
  const other = await harness.newScenario('cy')
  await configureSpeechBudget(sc, 'speech.transcribe', false)
  await configureSpeechBudget(other, 'speech.transcribe', false)
  const post = async (scenario: typeof sc) =>
    speechOf(
      await speechApi(harness, scenario, '', {
        method: 'POST',
        body: speechBody('same-tenant-key'),
      }),
      202,
    )
  harness.simulator.setSpeechExtra({ usageId: null, modelInvocationId: null })
  const first = await post(sc)
  harness.simulator.setSpeechExtra({
    transcriptionId: first.transcriptionId,
    usageId: null,
    modelInvocationId: null,
  })
  await post(other)
  harness.simulator.setSpeechExtra(undefined)
  const path = `/${first.transcriptionId}`
  assert.equal((await speechApi(harness, other, path)).status, 404)
  speechOf(await speechApi(harness, sc, path), 200)
  assert.equal(account(await summary(sc), FEE, SPEECH_MODEL).settledAmount, 120)
  const untouched = await summary(other)
  assert.deepEqual(
    untouched.ledgerEntries.map((e) => e.kind),
    ['reserve'],
  )
  assert.equal(untouched.reservations[0]!.usageId, null)
})

test('转写非终态补录实号，错号与缺号均不覆盖，取消按原用量释放', async (t) => {
  const sc = await harness.newScenario('cy')
  await configureSpeechBudget(sc, 'speech.transcribe', false)
  t.after(() => {
    harness.simulator.setSpeechExtra(undefined)
    harness.simulator.setSpeechScenario(undefined)
  })
  harness.simulator.setSpeechScenario({ steps: ['transcribing', 'transcribing'] })
  harness.simulator.setSpeechExtra({ usageId: null, modelInvocationId: null })
  const pending = speechOf(
    await speechApi(harness, sc, '', {
      method: 'POST',
      body: speechBody('late-before-cancel'),
    }),
    202,
  )
  const path = `/${pending.transcriptionId}`
  harness.simulator.setSpeechExtra(undefined)
  const active = speechOf(await speechApi(harness, sc, path), 200)
  assert.equal(active.status, 'transcribing')
  assert.ok(active.usageId)
  assert.equal((await summary(sc)).reservations[0]!.usageId, active.usageId)
  harness.simulator.setSpeechExtra({ usageId: 'usage_foreign_synthetic' })
  speechOf(await speechApi(harness, sc, path), 200)
  const held = await summary(sc)
  assert.equal(held.reservations[0]!.usageId, active.usageId)
  assert.ok(held.ledgerEntries.some((e) => e.reason === 'usage_reference_mismatch'))
  harness.simulator.setSpeechExtra({ usageId: null })
  speechOf(await speechApi(harness, sc, path + '/cancel', { method: 'POST', body: {} }), 200)
  const released = await summary(sc)
  assert.equal(released.reservations[0]!.usageId, active.usageId)
  assert.equal(released.reservations[0]!.status, 'released')
  assert.equal(released.ledgerEntries.filter((e) => e.kind === 'release').length, 1)
})
