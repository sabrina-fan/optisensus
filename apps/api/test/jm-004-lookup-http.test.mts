import assert from 'node:assert/strict'
import {
  acceptInvitation,
  createActiveAccount,
  inviteMember,
  openingIdFor,
} from './support/permissions-http-flow.mts'
import { setBudget } from './support/jm-http-narration-fixtures.mts'
import { after, before, test } from 'node:test'
import { readTranscription, transcribe, transcriptionOf } from './support/jm-004-http-support.mts'
import {
  setupTranscriptionBase,
  TRANSCRIBE_BODY,
  type TranscriptionBase,
} from './support/jm-004-transcription-happy.mts'
import {
  setTenSecondScenario,
  startJmConcurrencyHarness,
  type JmConcurrencyHarness,
} from './support/jm-write-concurrency-fixtures.mts'

let harness: JmConcurrencyHarness
before(async () => {
  harness = await startJmConcurrencyHarness('JM-004 只读查单')
})
after(async () => {
  await harness?.env.stop()
})

const path = '/v1/speech/transcriptions'
function submit(base: TranscriptionBase, body = TRANSCRIBE_BODY) {
  return transcribe(base.ctx, base.group, base.project.id, base.task.id, body)
}

async function refresh(base: TranscriptionBase) {
  return (await readTranscription(base.ctx, base.group, base.project.id, base.task.id)).transcription
}

async function loseReceipt(label: string, withBudget = false) {
  const sim = harness.simulator()
  const base = await setupTranscriptionBase(harness.context(), harness.env.platform, sim, label)
  if (withBudget) await enableBudget(base)
  setTenSecondScenario(sim, 'transcribing', ['succeeded', 'succeeded'])
  sim.setSpeechExtra({ transcriptionId: null })
  try {
    assert.equal((await submit(base)).status, 502)
  } finally {
    sim.setSpeechExtra(undefined)
  }
  return base
}

test('撤权后刷新只读找回已受理的原单，查单不推进，后续按单号同步', async () => {
  const base = await loseReceipt('jm-revoked')
  const sim = base.simulator
  sim.setAuthorization(base.group.namespace, 'speech-primary', 'revoked', null)
  const recovered = await refresh(base)
  assert.equal(recovered?.transcriptionId, 'spc_sim_1')
  assert.equal(recovered.status, 'transcribing')
  assertLookupAsset(base)
  assert.equal(sim.requests.filter((r) => r.path === path).length, 1)
  assert.equal(sim.requests.filter((r) => r.path === path + '/lookup').length, 1)
  assert.equal((await refresh(base))?.status, 'saving')
  assert.equal((await refresh(base))?.status, 'succeeded')
})

const model = 'synthetic-speech-v1'
const unit = 'provider_fee_micros'

async function budget(base: TranscriptionBase, suffix: string, method = 'GET', body?: unknown) {
  const response = await base.ctx.client.request(
    `/v1/workbench/workspaces/${base.group.workspaceId}/workbenches/jm/usage/${suffix}`,
    {
      method,
      cookie: base.group.account.cookie,
      ...(body === undefined ? {} : { body }),
    },
  )
  assert.equal(response.status, method === 'POST' ? 201 : 200, response.text)
  return response.body as import('./support/budgeted-call-http-fixtures.mts').SummaryView
}

async function enableBudget(base: TranscriptionBase) {
  await setBudget(base.ctx, base.group, model, unit, 1000)
  await budget(base, 'pricing-rules', 'POST', {
    entitlementId: openingIdFor(base.group.namespace),
    taskKind: 'speech',
    operation: 'speech.transcribe',
    model,
    terms: [{ unit, estimateAmount: 100, multiplierNumerator: 1, multiplierDenominator: 1 }],
  })
}

test('已有原预留，换签重交被拒、换模后缺单或异参均不释放，显式原输入查回且只结一次', async () => {
  const base = await loseReceipt('jm-lookup-budget', true)
  const sim = base.simulator
  const original = await budget(base, 'summary')
  assert.equal(original.totals.reservedAmount, 100)
  assert.equal(original.reservations[0]?.usageId, null)
  sim.failNextSpeech(403, 'MODEL_AUTHORIZATION_REVOKED')
  assert.equal((await submit(base)).status, 403)
  assert.deepEqual((await budget(base, 'summary')).ledgerEntries, original.ledgerEntries)
  sim.seedProfile(base.group.namespace, {
    purpose: 'speech.transcribe',
    profileKey: 'speech-primary',
    modelId: 'replacement',
    provider: 'http',
    credentialAlias: 'vendor-speech',
    capabilities: ['speech.transcribe'],
    parameters: {},
  })
  const before = sim.requests.filter((r) => r.path === path).length
  assert.equal((await submit(base, { ...TRANSCRIBE_BODY, modelParameters: { language: 'en' } })).status, 409)
  sim.failNextSpeech(404, 'SPEECH_NOT_FOUND')
  assert.equal((await submit(base)).status, 404)
  assert.deepEqual((await budget(base, 'summary')).ledgerEntries, original.ledgerEntries)
  sim.setSpeechExtra({ parameters: { language: 'en' } })
  try {
    assert.equal((await submit(base)).status, 502)
  } finally {
    sim.setSpeechExtra(undefined)
  }
  assert.equal((await budget(base, 'summary')).reservations[0]?.usageId, null)
  const found = transcriptionOf(await submit(base), 202)
  assert.ok(found.transcriptionId)
  assert.equal(sim.requests.filter((r) => r.path === path).length, before)
  const bound = await budget(base, 'summary')
  assert.equal(bound.reservations[0]?.id, original.reservations[0]?.id)
  assert.equal(bound.reservations[0]?.usageId, 'usage_' + found.transcriptionId)
  await refresh(base)
  assert.equal((await refresh(base))?.status, 'succeeded')
  const settled = await budget(base, 'summary')
  assert.equal(settled.counts.reservations, 1)
  assert.equal(settled.totals.settledAmount, 120)
  assert.equal(settled.totals.reservedAmount, 0)
})

test('原单无预算，重放时新增账户缺价目，预检拒绝后查回原单不建预留', async () => {
  const base = await loseReceipt('jm-preflight')
  await setBudget(base.ctx, base.group, model, unit, 1000)
  const before = base.simulator.requests.filter((r) => r.path === path).length
  const found = transcriptionOf(await submit(base), 202)
  assert.ok(found.transcriptionId)
  assert.equal(base.simulator.requests.filter((r) => r.path === path).length, before)
  assert.equal((await budget(base, 'summary')).counts.reservations, 0)
  assertLookupAsset(base)
})

test('档案停用后其他可写成员不能代查代交，原主体显式重试只发原请求语义', async () => {
  const base = await loseReceipt('jm-lookup-owner')
  const { ctx, group, simulator: sim } = base
  sim.setProfileEnabled(group.namespace, 'speech-primary', false)
  const account = await createActiveAccount(ctx, 'lookup-member@example.test', '合成同事')
  const invitation = await inviteMember(ctx, group.account.cookie, group.workspaceId, account.email, 'member')
  await acceptInvitation(ctx, account.cookie, invitation)
  const member = { ...base, group: { ...group, account } }
  const start = sim.requests.length
  assert.equal((await refresh(member))?.transcriptionId, null)
  assert.equal((await submit(member)).status, 409)
  assert.equal(sim.requests.slice(start).filter((r) => r.path.startsWith(path)).length, 0)
  const found = transcriptionOf(await submit(base), 202)
  assert.equal(found.status, 'transcribing')
  const calls = sim.requests.slice(start).filter((r) => r.path.startsWith(path))
  assert.deepEqual(
    calls.map((r) => r.path),
    [path + '/lookup'],
  )
  const lookup = calls[0]
  assert.equal(lookup?.claims?.actorId, group.account.userId)
  assert.ok(lookup?.claims?.scope.split(' ').includes('speech.read'))
  const original = sim.requests.findLast((r) => r.path === path)
  assert.ok(original)
  type Payload = {
    idempotencyKey: string
    model: unknown
    source: { readGrant: { objectVersion: string; sha256: string; byteSize: number } }
  }
  const first = original.body as Payload
  const query = lookup.body as Payload
  assert.equal(query.idempotencyKey, first.idempotencyKey)
  assert.deepEqual(query.model, first.model)
  for (const key of ['objectVersion', 'sha256', 'byteSize'] as const)
    assert.equal(query.source.readGrant[key], first.source.readGrant[key])
})

test('同模型重新发布后参数定义不同，刷新只读查询，远端冲突保留原预留', async () => {
  const base = await loseReceipt('jm-lookup-schema', true)
  const sim = base.simulator
  sim.seedProfile(base.group.namespace, {
    purpose: 'speech.transcribe',
    profileKey: 'speech-primary',
    modelId: model,
    provider: 'http',
    credentialAlias: 'vendor-speech',
    capabilities: ['speech.transcribe'],
    parameters: {},
  })
  const start = sim.requests.length
  sim.failNextSpeech(409, 'SPEECH_IDEMPOTENCY_CONFLICT')
  assert.equal((await submit(base)).status, 409)
  assert.equal((await budget(base, 'summary')).totals.reservedAmount, 100)
  assert.equal((await refresh(base))?.status, 'transcribing')
  assert.equal(sim.requests.slice(start).filter((r) => r.path === path).length, 0)
})

function assertLookupAsset(base: TranscriptionBase) {
  const original = base.simulator.requests.findLast((r) => r.path === path)
  const lookup = base.simulator.requests.findLast((r) => r.path === path + '/lookup')
  assert.ok(original && lookup)
  type Payload = { source: { readGrant: Record<string, unknown> }; idempotencyKey: string }
  const sent = original.body as Payload
  const query = lookup.body as Payload
  assert.equal(query.idempotencyKey, sent.idempotencyKey)
  const { url, expiresAt, objectVersion, sha256, byteSize } = sent.source.readGrant
  assert.equal(typeof url, 'string')
  assert.equal(typeof expiresAt, 'string')
  assert.deepEqual(query.source, { readGrant: { objectVersion, sha256, byteSize } })
}

test('目录瞬断 502/503 时只查原单，未命中不能补交', async () => {
  const base = await loseReceipt('jm-lookup-outage')
  const sim = base.simulator
  const start = sim.requests.length
  sim.failNext(503, 'PLATFORM_UNAVAILABLE')
  sim.failNextSpeech(404, 'SPEECH_NOT_FOUND')
  assert.equal((await submit(base)).status, 404)
  sim.failNext(502, 'BAD_GATEWAY')
  assert.equal((await refresh(base))?.status, 'transcribing')
  assert.deepEqual(
    sim.requests
      .slice(start)
      .filter((r) => r.path.startsWith(path))
      .map((r) => r.path),
    [path + '/lookup', path + '/lookup'],
  )
  assertLookupAsset(base)
})

test('转写记录保持原随机号和素材后缀，旧记录没有指纹时只能查回原单', async () => {
  const base = await loseReceipt('jm-lookup-upgrade')
  const { connectJmStore } = (await import(
    new URL('../dist/jm-store.js', import.meta.url).href
  )) as typeof import('../src/jm-store.ts')
  const env = harness.env.space.runtimeEnv
  const store = await connectJmStore(env.OPTISENSUS_JM_DATABASE_URL!, env.OPTISENSUS_ASSETS_DATABASE_URL!)
  const scope = {
    workspaceId: base.group.workspaceId,
    ownerNamespace: base.group.namespace,
    workbench: 'jm' as const,
    projectId: base.project.id,
  }
  const taskId = base.task.id
  try {
    const row = await store.transcriptionForTask(taskId, scope)
    const benchmark = await store.latestBenchmark(taskId, scope)
    assert.ok(row?.profileKey && row.progress && benchmark)
    assert.match(row.id, /^jmtx2_[0-9a-f-]{36}:[^:]+$/u)
    assert.equal(row.id.split(':')[1], benchmark.id)
    assert.match(row.requestDigest ?? '', /^[0-9a-f]{64}$/u)
    assert.match(row.profileDigest ?? '', /^[0-9a-f]{64}$/u)
    await store.updateTranscription({
      scope,
      taskId,
      expectedUpdatedAt: row.updatedAt,
      expectedStatus: 'queued',
      expectedPlatformTranscriptionId: null,
      status: 'failed',
      now: new Date(),
    })
    const legacy = await store.beginTranscription({
      id: row.id,
      scope,
      taskId,
      profileKey: row.profileKey,
      modelParameters: row.parameters,
      transcribeModel: row.transcribeModel,
      keywords: row.keywords,
      createdByUserId: row.createdByUserId,
      progress: row.progress,
      now: new Date(),
    })
    assert.equal(legacy.requestDigest, null)
    assert.equal(legacy.profileDigest, null)
    const start = base.simulator.requests.length
    assert.ok(transcriptionOf(await submit(base), 202).transcriptionId)
    assert.equal(base.simulator.requests.slice(start).filter((r) => r.path === path).length, 0)
    assertLookupAsset(base)
  } finally {
    await store.disconnect()
  }
})
