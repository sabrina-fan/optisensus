import assert from 'node:assert/strict'
import { test } from 'node:test'
import {
  activeHarness as h,
  configureSpeechBudget,
  SPEECH_MODEL,
  summary,
  useBudgetHarness,
} from './support/budgeted-call-http-fixtures.mts'
import { synthesisApi, synthesisBody, synthesisOf } from './support/mp-006-test-support.mts'
import type { AudioInput } from '../src/canvas-assistant/generation-audio.js'
import { parseSynthesisResponse } from '../src/mp-006-synthesis-views.ts'
import { validSynthesis, synthesisResponseWith } from './support/mp-006-view-fixtures.mts'

useBudgetHarness()
const profileKey = 'synthesis-default'
const expectedModel = { modelId: SPEECH_MODEL, configVersion: 1 }
const purpose = 'speech.synthesize'
const voice = 'authorized-voice-a'
const model = { purpose, profileKey, parameters: {} }

async function scenario(extraCompute = false) {
  const sc = await h.newScenario('ic')
  await configureSpeechBudget(sc, purpose, extraCompute)
  const post = (key: string, pin?: typeof expectedModel) =>
    synthesisApi(h, sc, '', {
      method: 'POST',
      body: synthesisBody(key, { model: pin ? { ...model, expectedModel: pin } : model }),
    })
  const publish = () => h.simulator.publish(sc.group.namespace, profileKey, { displayName: '合成新版本' })
  const submits = () =>
    h.simulator.requests.filter((r) => r.path === '/v1/speech/syntheses' && r.method === 'POST')
  return { sc, post, publish, submits }
}

test('MP-006 同键不可换版、改型号、去锁或加锁，热发布只查原受理号，账本不增长', async () => {
  const { sc, post, publish, submits } = await scenario()
  const first = await post('pinned', expectedModel)
  const created = synthesisOf(first, 202)
  assert.deepEqual(Reflect.get(created, 'expectedModel'), expectedModel)
  const legacy = synthesisOf(await post('old'), 202)
  assert.equal(Object.hasOwn(legacy, 'expectedModel'), false)
  const before = await summary(sc)
  assert.equal(before.counts.reservations, 2)
  assert.equal(before.totals.settledAmount, 160)
  const count = submits().length
  assert.equal(publish(), 2)
  for (const pin of [
    undefined,
    { ...expectedModel, configVersion: 2 },
    { ...expectedModel, modelId: 'other' },
  ]) {
    assert.equal((await post('pinned', pin)).status, 409)
  }
  assert.equal((await post('old', expectedModel)).status, 409)
  assert.deepEqual(synthesisOf(await post('pinned', expectedModel), 202), created)
  assert.deepEqual(synthesisOf(await post('old'), 202), legacy)
  assert.equal(submits().length, count)
  assert.deepEqual((await summary(sc)).ledgerEntries, before.ledgerEntries)
})

test('MP-006 批准后的同型号换版返回失败订单，不重复结算或降级重送', async () => {
  const { sc, post, publish, submits } = await scenario()
  const approved = { ...expectedModel }
  assert.equal(publish(), 2)
  const offset = submits().length
  const response = await post('stale', approved)
  const failed = synthesisOf(response, 202)
  assert.equal(failed.status, 'failed')
  assert.equal(failed.error?.code, 'MODEL_CONFIG_CHANGED')
  assert.equal(failed.audio, null)
  assert.equal(failed.modelInvocationId, null)
  assert.equal(failed.usageId, null)
  assert.deepEqual(Reflect.get(failed, 'expectedModel'), approved)
  const [request] = submits().slice(offset)
  assert.ok(request)
  assert.deepEqual((request.body as { model: unknown }).model, { ...model, expectedModel })
  const before = await summary(sc)
  assert.equal(before.totals.reservedAmount, 0)
  assert.equal(before.totals.settledAmount, 0)
  assert.equal(before.reservations[0]?.status, 'released')
  assert.equal(before.reservations[0]?.releaseReason, 'platform_rejected:MODEL_CONFIG_CHANGED')
  assert.deepEqual(before.ledgerEntries.map((entry) => entry.kind).sort(), ['release', 'reserve'])
  assert.deepEqual(synthesisOf(await post('stale', approved), 202), failed)
  assert.equal(submits().length, offset + 1)
  assert.deepEqual((await summary(sc)).ledgerEntries, before.ledgerEntries)
})

test('MP-006 换版拒绝在同一任务退回费用和算力，重开或同键换版不产生用量', async () => {
  const { sc, post, publish, submits } = await scenario(true)
  assert.equal(publish(), 2)
  const offset = submits().length
  const failed = synthesisOf(await post('stale-two-units', expectedModel), 202)
  assert.equal(failed.usageId, null)
  const before = await summary(sc)
  assert.equal(before.counts.reservations, 2)
  assert.equal(before.totals.reservedAmount, 0)
  assert.equal(before.totals.settledAmount, 0)
  assert.deepEqual(
    before.ledgerEntries
      .filter((e) => e.kind === 'release')
      .map((e) => e.reservedDelta)
      .sort((a, b) => a - b),
    [-100, -50],
  )
  const read = await synthesisApi(h, sc, '/' + failed.synthesisId)
  assert.deepEqual(synthesisOf(read, 200), failed)
  assert.equal((await post('stale-two-units', { ...expectedModel, configVersion: 2 })).status, 409)
  assert.deepEqual(synthesisOf(await post('stale-two-units', expectedModel), 202), failed)
  assert.equal(submits().length, offset + 1)
  assert.deepEqual((await summary(sc)).ledgerEntries, before.ledgerEntries)
})

test('MP-006 已有调用、已待核或缺少拒绝证据时不能凭换版释放预留', async (t) => {
  const { sc, post, publish } = await scenario()
  t.after(() => h.simulator.setSpeechExtra(undefined))
  assert.equal(publish(), 2)
  const variants = [
    { modelInvocationId: 'inv_existing' },
    { audio: validSynthesis().audio },
    { metering: { characters: Array.from('你好，欢迎使用语音合成。').length, providerCharacters: 1 } },
    { metering: { characters: 1, providerCharacters: null } },
    { completedAt: null },
    { error: { code: 'MODEL_CONFIG_CHANGED', retryable: true } },
    { error: { code: 'UPSTREAM_RESULT_UNKNOWN', retryable: false } },
  ]
  for (const [index, extra] of variants.entries()) {
    const key = 'ambiguous-' + index
    h.simulator.setSpeechExtra(extra)
    const failed = synthesisOf(await post(key, expectedModel), 202)
    assert.equal(failed.status, 'failed')
    h.simulator.setSpeechExtra(undefined)
    const replay = synthesisOf(await post(key, expectedModel), 202)
    assert.equal(replay.synthesisId, failed.synthesisId)
    assert.equal(replay.error?.code, 'MODEL_CONFIG_CHANGED')
    assert.equal((await summary(sc)).totals.reservedAmount, (index + 1) * 100)
  }
  const held = await summary(sc)
  assert.equal(held.totals.settledAmount, 0)
  assert.equal(held.ledgerEntries.filter((e) => e.kind === 'review').length, variants.length)
  assert.ok(held.reservations.every((row) => row.status === 'reserved'))
})

test('MP-006 锁版错单没有执行证明时也不能释放预算', async (t) => {
  const { sc, post, publish } = await scenario()
  t.after(() => h.simulator.setSpeechExtra(undefined))
  assert.equal(publish(), 2)
  for (const [index, extra] of [
    { text: '另一份合成文本' },
    { voice: 'unauthorized' },
    { rate: 0.8 },
    { profileKey: 'wrong-profile' },
    { parameters: { gain: 7 } },
  ].entries()) {
    h.simulator.setSpeechExtra(extra)
    const response = await post('mismatch-' + index, expectedModel)
    assert.equal(response.status, 502)
    assert.equal((response.body as { code: string }).code, 'PLATFORM_RESPONSE_INVALID')
    assert.equal((await summary(sc)).totals.reservedAmount, (index + 1) * 100)
  }
})

test('MP-006 锁版缺证、错版及旧服务回执均不结算，未锁原单也不能凭空多出证明', async () => {
  const sc = await h.newScenario('ic')
  const post = (key: string, pin?: typeof expectedModel) =>
    synthesisApi(h, sc, '', {
      method: 'POST',
      body: synthesisBody(key, { model: pin ? { ...model, expectedModel: pin } : model }),
    })
  const base = { ...validSynthesis(), parameters: {}, rate: 1, text: '你好，欢迎使用语音合成。' }
  for (const [i, [contractVersion, proof]] of (
    [
      ['0.5.1', undefined],
      ['0.5.1', { ...expectedModel, configVersion: 2 }],
      ['0.5.0', expectedModel],
      ['0.5.0', undefined],
      ['0.5.1', expectedModel],
    ] as const
  ).entries()) {
    const synthesis = proof ? { ...base, expectedModel: proof } : base
    h.simulator.overrideNext(202, { ...synthesisResponseWith(synthesis), contractVersion })
    const r = await post('proof-' + i, i === 4 ? undefined : expectedModel)
    assert.equal(h.simulator.requests.at(-1)?.path, '/v1/speech/syntheses')
    assert.equal(r.status, 502, r.text)
    assert.equal((r.body as { code: string }).code, 'PLATFORM_RESPONSE_INVALID')
  }
  assert.equal((await summary(sc)).totals.settledAmount, 0)
})

test('IC-010 锁版的提交、查单或推进任一回执缺证或错版均不触发音频归档', async () => {
  const { prepareAudio } = (await import(
    new URL('../dist/canvas-assistant/generation-audio.js', import.meta.url).href
  )) as typeof import('../src/canvas-assistant/generation-audio.js')
  const receipt = parseSynthesisResponse(
    synthesisResponseWith({ ...validSynthesis(), parameters: {}, rate: 1 }),
  )
  assert.ok(receipt)
  const pending = {
    ...receipt,
    expectedModel,
    status: 'synthesizing' as const,
    audio: null,
    completedAt: null,
  }
  function blocked(): never {
    throw new Error('不应进入归档或创建新单')
  }
  for (const phase of ['submit', 'lookup', 'advance']) {
    for (const wrong of [receipt, { ...receipt, expectedModel: { ...expectedModel, configVersion: 2 } }]) {
      const speech = {
        submitSynthesis: phase === 'submit' ? async () => wrong : blocked,
        lookupSynthesis: async () => (phase === 'lookup' ? wrong : pending),
        getSynthesis: phase === 'advance' ? async () => wrong : blocked,
      }
      const data: AudioInput = {
        kind: 'audio',
        references: [],
        args: { prompt: receipt.text, voice, sourceNodeIds: [] },
        profile: {
          ...model,
          ...expectedModel,
          displayName: '合成',
          provider: 'local',
          available: true,
          capabilities: [],
          unavailableReason: null,
          rateLimit: null,
          authorization: { authorized: true, state: 'active', expiresAt: null },
          parameters: { voice: { type: 'enum', enum: [voice], default: voice, required: true } },
        },
        req: {
          key: 'audio-check',
          recovering: phase !== 'submit',
          scope: {
            userId: 'actor',
            ownerNamespace: 'ns',
            projectId: 'project',
            workspaceId: 'ws',
            workbench: 'ic',
          },
          services: { gateway: { forSpeech: () => speech, forAssets: blocked }, assets: { store: blocked } },
        },
      }
      await assert.rejects((await prepareAudio(data))(), { code: 'PLATFORM_RESPONSE_INVALID' })
    }
  }
})
