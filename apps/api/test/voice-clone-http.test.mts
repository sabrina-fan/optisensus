import { verifyPreview } from './voice-clone-preview.mts'
import { videoPrice } from './support/ic-video-price.mts'
import type { SpeechSynthesisView } from '../src/mp-006-synthesis-views.js'
import type { SummaryView } from './support/budgeted-call-http-fixtures.mts'
import assert from 'node:assert/strict'
import { createHash } from 'node:crypto'
import { voiceSimulator, verifyOrdinaryClients, seedVoiceFile } from './voice-clone-platform.mts'
import { after, before, test } from 'node:test'
import { startModelHarness, type ModelHarness, type ModelScenario } from './support/mp-005-harness.mts'
import { seedLProfile } from './support/mp-005-l-fixtures.mts'
import { openingIdFor } from './support/permissions-http-flow.mts'
import { configureTestModelBudget } from './support/model-budget-test-api.mts'
import type { ApiResponse } from './support/identity-http-client.mts'

const modelId = 'cosyvoice-v3.5-plus'
const expectedModel = { modelId, configVersion: 1 }
const base = { assetId: 'asset_voice', versionId: 'av_voice', enrollmentProfileKey: 'enroll-a' }
const synth = { synthesisProfileKey: 'clone-a', text: '合成测试', rate: 1, idempotencyKey: 'b'.repeat(32) }
const bytes = Buffer.alloc(1024)
Buffer.from(
  '52494646f803000057415645666d74201000000001000100803e0000007d00000200100064617461d4030000',
  'hex',
).copy(bytes)
const sha = (value: string | Buffer) => createHash('sha256').update(value).digest('hex')
let h: ModelHarness
let sc: ModelScenario
let projectId: string
let digest: string
const { proxy, outputs, fault } = voiceSimulator(() => h, modelId)
async function scenario() {
  sc = await h.newScenario('ic')
  projectId = (await h.createProject(sc)).id
  const { workspaceId, namespace, account } = sc.group
  const common = { modelId, provider: 'bailian' }
  seedLProfile(h.simulator, namespace, {
    ...common,
    purpose: 'speech.enroll',
    profileKey: base.enrollmentProfileKey,
    parameters: {},
  })
  seedLProfile(h.simulator, namespace, {
    ...common,
    purpose: 'speech.synthesize',
    profileKey: synth.synthesisProfileKey,
    capabilities: ['audio.synthesize', 'speech.clone'],
    parameters: { voice: { type: 'string' }, rate: { type: 'number' } },
  })
  for (const operation of ['speech.enroll', 'speech.synthesize', 'text.generate']) {
    await configureTestModelBudget(h.base, account, {
      workspaceId,
      entitlementId: openingIdFor(namespace),
      model: modelId,
      workbench: 'ic',
      operation,
      taskKind: operation === 'speech.synthesize' ? 'speech' : 'model_invocation',
    })
  }
  await seedAudio(base)
}
async function seedAudio(
  { assetId, versionId }: typeof base,
  retentionClass: 'original' | 'result' = 'original',
) {
  const { workspaceId, namespace, account } = sc.group
  await seedVoiceFile(h, {
    assetId,
    versionId,
    workspaceId,
    namespace,
    projectId,
    retentionClass,
    bytes,
    digest: sha(bytes),
  })
  digest = sha(
    JSON.stringify([namespace, account.userId, workspaceId, projectId, assetId, versionId, sha(bytes)]),
  )
}
before(async () => {
  h = await startModelHarness({ platform: true })
  await new Promise<void>((resolve) => proxy.listen(0, '127.0.0.1', resolve))
  const addr = proxy.address()
  assert.ok(addr && typeof addr !== 'string')
  h.setEnv({ TC_PLATFORM_BASE_URL: 'http://127.0.0.1:' + addr.port })
  await h.restart()
  await scenario()
})
after(async () => {
  proxy.close()
  await h?.close()
})
const root = () => '/v1/workbench/workspaces/' + sc.group.workspaceId + '/workbenches/ic'
function post(action: string, extra: object = {}, project = projectId, cookie = sc.group.account.cookie) {
  return h.request(root() + '/projects/' + project + '/speech/voice-clones/' + action, {
    method: 'POST',
    cookie,
    body: { ...base, ...extra },
  })
}
function voice(r: ApiResponse, state: string, revision: number) {
  assert.ok([200, 202].includes(r.status), r.status + ' ' + r.text)
  assert.deepEqual(r.body, { status: 'ok', voice: { state, revision } })
}
function sends(path = '/v1/models/invocations') {
  return h.simulator.requests
    .filter((r) => r.path === path && r.method === 'POST')
    .map((r) => r.body as Record<string, unknown>)
}
test('IC-003 声音复刻只接受项目授权的原件和明确同意，普通网关不能代投', async () => {
  voice(await post('lookup'), 'absent', 0)
  for (const body of [{}, { consent: false }, { consent: true, voiceId: 'other' }])
    assert.equal((await post('create', body)).status, 400)
  const consent = { consent: true }
  assert.equal((await post('create', consent, (await h.createProject(sc)).id)).status, 403)
  assert.equal((await post('create', consent, projectId, (await h.addViewer(sc)).cookie)).status, 403)
  assert.equal((await post('create', { ...consent, versionId: 'av_other' })).status, 403)
  const direct = {
    purpose: 'speech.enroll',
    profileKey: base.enrollmentProfileKey,
    parameters: {},
    input: { action: 'create' },
    idempotencyKey: 'unscoped',
  }
  assert.equal((await h.api(sc, '/invocations', { method: 'POST', body: direct })).status, 400)
  const regular = {
    model: { purpose: 'speech.synthesize', profileKey: synth.synthesisProfileKey, parameters: {} },
    synthesis: { text: 'test', voice: 'clone:other' },
    idempotencyKey: 'regular',
  }
  assert.equal(
    (
      await h.request(root() + '/speech/syntheses', {
        cookie: sc.group.account.cookie,
        method: 'POST',
        body: regular,
      })
    ).status,
    400,
  )
  await verifyOrdinaryClients(h.simulator.url)
  assert.equal(sends().length, 0)
  assert.equal(sends('/v1/speech/syntheses').length, 0)
})
test('IC-003 创建丢回执、重启查无、迟到恢复，查状态按版幂等，只用 OK 查询号合成', async () => {
  const consent = { consent: true }
  fault.lose = true
  voice(await post('create', consent), 'pending', 0)
  await h.restart()
  h.simulator.failNextLookup(404, 'MODEL_INVOCATION_NOT_FOUND')
  voice(await post('create', consent), 'pending', 0)
  assert.equal(sends().length, 1)
  voice(await post('refresh', { expectedRevision: 0 }), 'created', 0)
  voice(await post('lookup'), 'created', 0)
  voice(await post('create', consent), 'created', 0)
  assert.equal((await post('synthesize', synth)).status, 409)
  const first = sends()[0]!
  assert.equal(first.idempotencyKey, 'vce-' + digest)
  assert.deepEqual(first.input, {
    action: 'create',
    scopeDigest: digest,
    assetVersionId: base.versionId,
    audioSha256: sha(bytes),
    audioByteSize: bytes.length,
    mediaType: 'audio/wav',
    consent: true,
  })
  assert.deepEqual(first.expectedModel, expectedModel)
  assert.deepEqual(first.parameters, {})
  const refresh = (expectedRevision: number) => post('refresh', { expectedRevision })
  voice(await refresh(0), 'deploying', 1)
  voice(await refresh(0), 'deploying', 1)
  voice(await post('lookup'), 'deploying', 1)
  assert.equal(sends().length, 2)
  fault.corrupt = true
  assert.equal((await refresh(1)).status, 409)
  fault.corrupt = false
  assert.equal(sends().length, 2)
  const [id] = outputs.keys()
  assert.ok(id)
  const original = outputs.get(id)
  outputs.set(id, { action: 'create', targetModel: modelId, voiceId: 'synthetic-private' })
  const rejected = await post('lookup')
  assert.equal(rejected.status, 409)
  assert.doesNotMatch(rejected.text, /synthetic-private/u)
  outputs.set(id, original)
  fault.deployment = 'OK'
  fault.lose = true
  voice(await refresh(1), 'pending', 1)
  h.simulator.failNextLookup(404, 'MODEL_INVOCATION_NOT_FOUND')
  voice(await refresh(2), 'pending', 1)
  voice(await post('lookup'), 'ready', 2)
  voice(await refresh(2), 'ready', 2)
  assert.equal(sends().length, 3)
  await verifySynthesis()
})
async function verifySynthesis() {
  const [enrollmentId, , queryId] = outputs.keys()
  for (const n of [1, 2]) {
    const request = sends()[n]!
    assert.equal(request.idempotencyKey, 'vcq-' + digest + '-' + n)
    assert.deepEqual(request.input, { action: 'query', scopeDigest: digest, enrollmentId })
    assert.deepEqual(request.expectedModel, expectedModel)
  }
  assert.equal((await post('recover', synth)).status, 404)
  const made = await post('synthesize', synth)
  assert.equal(made.status, 202, made.text)
  assert.deepEqual((await post('recover', synth)).body, made.body)
  assert.deepEqual((await post('synthesize', synth)).body, made.body)
  assert.equal((await post('synthesize', { ...synth, text: '另一请求' })).status, 409)
  const orders = sends('/v1/speech/syntheses')
  assert.equal(orders.length, 1)
  assert.equal(orders[0]!.idempotencyKey, 'vcs-' + digest + '-' + synth.idempotencyKey)
  assert.deepEqual(orders[0]!.synthesis, { text: synth.text, voice: 'clone:' + queryId, rate: 1 })
  assert.deepEqual(orders[0]!.model, {
    purpose: 'speech.synthesize',
    profileKey: synth.synthesisProfileKey,
    parameters: {},
    expectedModel,
  })

  const view = (made.body as { synthesis: SpeechSynthesisView }).synthesis
  assert.partialDeepStrictEqual(view, {
    status: 'succeeded',
    text: synth.text,
    rate: synth.rate,
    voice: 'clone:' + queryId,
    audio: { versionId: 'av_sim_synthesis_0001', contentType: 'audio/wav', sha256: 'b'.repeat(64) },
  })
  assert.equal(
    (await h.request(root() + '/speech/syntheses/' + view.synthesisId, { cookie: sc.group.account.cookie }))
      .status,
    403,
  )
}
async function summary() {
  const response = await h.request(root() + '/usage/summary', { cookie: sc.group.account.cookie })
  assert.equal(response.status, 200, response.text)
  return response.body as SummaryView
}
test('IC-003 同源换文案与语速，回读旧单保留旧值，新单丢回执重启仅原键查回', async () => {
  const next = { ...synth, text: '新版测试第二段', rate: 1.25, idempotencyKey: 'voice-new' }
  for (const change of [
    { text: '' },
    { rate: null },
    { rate: 2.5 },
    { voice: 'clone:other' },
    { parameters: { rate: 0.8 } },
  ]) {
    assert.equal((await post('synthesize', { ...next, ...change })).status, 400)
  }
  const before = await summary()
  assert.equal(before.counts.reservations, 8)
  fault.loseSynthesis = true
  assert.ok((await post('synthesize', next)).status >= 500)
  await h.restart()
  const resumed = await post('recover', next)
  assert.equal(resumed.status, 200, resumed.text)
  assert.partialDeepStrictEqual(resumed.body, {
    synthesis: { text: next.text, rate: next.rate, audio: { contentType: 'audio/wav' } },
  })
  const after = await summary()
  assert.equal(after.counts.reservations, 10)
  assert.partialDeepStrictEqual((await post('recover', synth)).body, {
    synthesis: { text: synth.text, rate: 1 },
  })
  assert.deepEqual((await post('synthesize', next)).body, resumed.body)
  assert.equal((await post('recover', { ...next, rate: 0.8 })).status, 409)
  assert.deepEqual((await summary()).ledgerEntries, after.ledgerEntries)
  const orders = sends('/v1/speech/syntheses')
  assert.equal(orders.length, 2)
  assert.partialDeepStrictEqual(orders[1], {
    idempotencyKey: 'vcs-' + digest + '-' + sha(next.idempotencyKey).slice(0, 32),
    synthesis: { rate: next.rate, text: next.text },
  })
})
test('IC-003 撤权、其他账号、同标签不同服务与预置档案不复用，图像工作流不能借道', async () => {
  const { namespace, account } = sc.group
  const before = await summary()
  const common = { provider: 'bailian', modelId, parameters: {}, purpose: 'speech.enroll' }
  const member = await h.addMember(sc)
  voice(await post('lookup', {}, projectId, member.cookie), 'absent', 0)
  assert.equal((await post('recover', synth, projectId, member.cookie)).status, 409)
  for (const [profileKey, override] of Object.entries({
    wrong: { provider: 'http' },
    mixed: { capabilities: ['speech.enroll', 'other'] },
    old: { modelId: 'cosyvoice-v3-plus' },
    alias: {},
  })) {
    seedLProfile(h.simulator, namespace, { ...common, profileKey, ...override })
    assert.equal(
      (await post('create', { consent: true, enrollmentProfileKey: profileKey })).status,
      profileKey === 'alias' ? 409 : 403,
    )
  }
  seedLProfile(h.simulator, namespace, {
    ...common,
    purpose: 'speech.synthesize',
    profileKey: 'preset',
    capabilities: ['audio.synthesize'],
    parameters: { voice: { type: 'enum', enum: ['preset'] } },
  })
  assert.equal((await post('recover', { ...synth, synthesisProfileKey: 'preset' })).status, 403)
  for (const key of [base.enrollmentProfileKey, synth.synthesisProfileKey]) {
    h.simulator.setAuthorization(namespace, key, 'revoked', null)
    assert.equal((await post('recover', synth)).status, 403)
    h.simulator.setAuthorization(namespace, key, 'active', null)
  }
  const draft = await h.request(root() + '/projects/' + projectId + '/image-workflows/drafts', {
    method: 'POST',
    cookie: account.cookie,
    body: { profileKey: base.enrollmentProfileKey, idempotencyKey: 'draft', prompt: '合成测试' },
  })
  assert.equal(draft.status, 404, draft.text)
  assert.partialDeepStrictEqual(draft.body, { code: 'MODEL_PROFILE_NOT_FOUND' })
  assert.equal(sends().length, 3)
  assert.equal(sends('/v1/speech/syntheses').length, 2)
  assert.deepEqual((await summary()).ledgerEntries, before.ledgerEntries)
})
test('IC-003 换源重验，结果文件不可用，人工最多八次，旧版查询无副作用', async () => {
  const count = sends().length
  const result = { ...base, assetId: 'asset_result', versionId: 'av_result' }
  await seedAudio(result, 'result')
  assert.equal((await post('create', { ...result, consent: true })).status, 403)
  const source = { ...base, assetId: 'asset_switch', versionId: 'av_switch' }
  await seedAudio(source)
  voice(await post('lookup', source), 'absent', 0)
  assert.equal((await post('synthesize', { ...synth, ...source })).status, 409)
  fault.deployment = 'DEPLOYING'
  voice(await post('create', { ...source, consent: true }), 'created', 0)
  voice(await post('create', { ...source, consent: true }), 'created', 0)
  voice(await post('refresh', { ...source, expectedRevision: 2 }), 'created', 0)
  for (let expectedRevision = 0; expectedRevision < 8; expectedRevision++)
    voice(await post('refresh', { ...source, expectedRevision }), 'deploying', expectedRevision + 1)
  const before = await summary()
  for (const expectedRevision of [0, 7, 8])
    voice(await post('refresh', { ...source, expectedRevision }), 'deploying', 8)
  assert.equal(sends().length, count + 9)
  assert.equal(sends().at(-1)?.idempotencyKey, 'vcq-' + digest + '-8')
  assert.deepEqual((await summary()).ledgerEntries, before.ledgerEntries)
})
test('IC-003 本人显式试听只签原单 WAV，回读、切号、撤权与错版不重投', async () => {
  await verifyPreview({ h, sc, projectId, post, summary, fault, synth, base })
})
test('IC-003 未配置计量拒绝派单，计量模式实扣未知待核，不可用终态不能续查', async () => {
  sc = await h.newScenario('ic')
  projectId = (await h.createProject(sc)).id
  const source = { ...base, assetId: 'asset_meter', versionId: 'av_meter' }
  await seedAudio(source)
  seedLProfile(h.simulator, sc.group.namespace, {
    modelId,
    provider: 'bailian',
    profileKey: base.enrollmentProfileKey,
    purpose: 'speech.enroll',
    parameters: {},
  })
  const count = sends().length
  const command = { ...source, consent: true }
  const denied = await post('create', command)
  assert.equal(denied.status, 409, denied.text)
  assert.equal(sends().length, count)
  h.setEnv({ OPTISENSUS_MODEL_METER_ONLY: 'true' })
  await h.restart()
  videoPrice(h.simulator, base.enrollmentProfileKey)
  fault.deployment = 'UNDEPLOYED'
  voice(await post('create', command), 'created', 0)
  voice(await post('refresh', { ...source, expectedRevision: 0 }), 'unavailable', 1)
  voice(await post('refresh', { ...source, expectedRevision: 1 }), 'unavailable', 1)
  assert.equal(sends().length, count + 2)
  const ledger = await summary()
  assert.equal(ledger.counts.reservations, 2)
  for (const row of ledger.reservations)
    assert.partialDeepStrictEqual(row, {
      reviewReason: 'model_cost_unconfirmed',
      meterOnly: true,
      settledAmount: 0,
      cost: { state: 'pending', netCny: null },
    })
})
