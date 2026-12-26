import assert from 'node:assert/strict'
import { test } from 'node:test'
import { parseUnifiedUsageDetail } from '../src/unified-usage.ts'
import { seedLProfile } from './support/mp-005-l-fixtures.mts'
import { speechApi, speechBody, speechOf } from './support/mp-006-test-support.mts'
import {
  COMPUTE,
  FEE,
  SPEECH_MODEL,
  TOKENS_MODEL,
  account,
  createRule,
  newModelScenario,
  platformUsage,
  putBudget,
  reservationsByUsage,
  submission,
  submit,
  summary,
  activeHarness as harness,
  useBudgetHarness,
} from './support/budgeted-call-http-fixtures.mts'

useBudgetHarness()

async function configureSpeechBudget(
  sc: Awaited<ReturnType<typeof harness.newScenario>>,
  operation: 'speech.transcribe' | 'speech.synthesize',
  extraCompute: boolean,
): Promise<void> {
  seedLProfile(harness.simulator, sc.group.namespace, {
    purpose: operation,
    profileKey: operation === 'speech.transcribe' ? 'transcription-default' : 'synthesis-default',
    modelId: SPEECH_MODEL,
    parameters: {},
  })
  await putBudget(sc, SPEECH_MODEL, FEE, 1_000_000)
  if (extraCompute) await putBudget(sc, SPEECH_MODEL, COMPUTE, 1_000_000)
  await createRule(sc, 'speech', operation, SPEECH_MODEL, [
    { unit: FEE, estimateAmount: 100 },
    ...(extraCompute ? [{ unit: COMPUTE, estimateAmount: 50 }] : []),
  ])
}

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

test('统一用量详情解析严格、unknown 费用不伪造 0，跨命名空间访问被拒绝', async () => {
  const sc = await newModelScenario({ modelId: TOKENS_MODEL, usageShape: 'tokens-only' })
  const submitted = submission(await submit(sc, 'budget-usage-detail-1'))
  const invocation = submitted as unknown as { usageId: string; invocationId: string }
  const detail = await platformUsage(sc.group.namespace, `/v1/usage/${invocation.usageId}/detail`)
  assert.equal(detail.status, 200)
  const parsed = parseUnifiedUsageDetail(detail.body)
  assert.ok(parsed)
  assert.equal(parsed.usageId, invocation.usageId)
  assert.equal(parsed.subjectKind, 'model_invocation')
  assert.equal(parsed.subjectId, invocation.invocationId)
  assert.equal(parsed.state, 'settled')
  assert.equal(parsed.quantity, 1)
  assert.equal(parsed.receipts.length, 1)
  const feeTotal = parsed.totals.find((entry) => entry.unit === FEE)
  assert.ok(feeTotal)
  assert.equal(feeTotal.measured, null)
  assert.equal(feeTotal.unknownCount, 1)
  assert.notEqual(feeTotal.measured, 0)
  assert.equal(parsed.totals.find((entry) => entry.unit === 'input_tokens')?.measured, 4)
  assert.equal(parsed.totals.find((entry) => entry.unit === 'output_tokens')?.measured, 2)
  assert.equal(parsed.totals.find((entry) => entry.unit === 'total_tokens')?.measured, 6)
  const feeMeter = parsed.receipts[0]!.meters.find((meter) => meter.unit === FEE)
  assert.ok(feeMeter)
  assert.equal(feeMeter.quantity, null)
  assert.equal(parseUnifiedUsageDetail({ ...detail.body, totals: undefined }), undefined)
  assert.equal(parseUnifiedUsageDetail({ ...detail.body, receipts: undefined }), undefined)

  const summaryResponse = await platformUsage(sc.group.namespace, `/v1/usage/${invocation.usageId}`)
  assert.equal(summaryResponse.status, 200)
  assert.equal(summaryResponse.body.usageId, invocation.usageId)
  assert.equal(summaryResponse.body.state, 'settled')
  assert.equal('receipts' in summaryResponse.body, false)

  const foreign = await platformUsage('ns_foreign_synthetic', `/v1/usage/${invocation.usageId}`)
  assert.equal(foreign.status, 403)
  assert.equal(foreign.body.code, 'USAGE_ACCESS_DENIED')
  const foreignDetail = await platformUsage('ns_foreign_synthetic', `/v1/usage/${invocation.usageId}/detail`)
  assert.equal(foreignDetail.status, 403)
  assert.equal(foreignDetail.body.code, 'USAGE_ACCESS_DENIED')
  const missing = await platformUsage(sc.group.namespace, '/v1/usage/usage_missing_synthetic')
  assert.equal(missing.status, 404)
  assert.equal(missing.body.code, 'USAGE_NOT_FOUND')
})
