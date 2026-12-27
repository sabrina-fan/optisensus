import assert from 'node:assert/strict'
import { test } from 'node:test'

import type { AudioInput } from '../src/canvas-assistant/generation-audio.js'
import type { AudioAsset, AudioLink } from '../src/canvas-assistant/generation-audio-archive.js'
import type { RegisterGeneratedArtifactInput } from '../src/asset-store-types.js'
import { parseSynthesisResponse, type SpeechSynthesisView } from '../src/mp-006-synthesis-views.ts'
import { isRecord } from '../src/mp-005-contract.ts'
import { validSynthesis, synthesisResponseWith, sha } from './support/mp-006-view-fixtures.mts'

async function built(file: string, name: string) {
  const module: unknown = await import(new URL('../dist/' + file + '.js', import.meta.url).href)
  assert.ok(isRecord(module))
  const value = module[name]
  assert.ok(typeof value === 'function')
  return value
}
const prepareAudio = (await built(
  'canvas-assistant/generation-audio',
  'prepareAudio',
)) as typeof import('../src/canvas-assistant/generation-audio.js').prepareAudio
function unexpected(): never {
  throw new Error('unexpected service access')
}

const project = { workspaceId: 'ws', ownerNamespace: 'ns', projectId: 'project' }
const scope = { ...project, userId: 'actor', workbench: 'ic' as const }
const voice = 'authorized-voice-a'
const prompt = '你好。请坐。'
const instructions = '轻声'
const profile = {
  purpose: 'speech.synthesize',
  profileKey: 'synthesis-default',
  modelId: 'tts',
  displayName: '本机',
  provider: 'local',
  configVersion: 1,
  capabilities: [],
  available: true,
  unavailableReason: null,
  authorization: { state: 'active', authorized: true, expiresAt: null },
  rateLimit: null,
  parameters: {
    voice: { type: 'enum', enum: [voice, 'other'], default: voice, required: true },
    instructions: { type: 'string', maxLength: 6, required: false },
  },
} satisfies AudioInput['profile']
function input(): AudioInput {
  return {
    kind: 'audio',
    profile,
    references: [],
    args: { prompt, instructions, title: '标题', sourceNodeIds: ['text'] },
    req: {
      scope,
      key: 'audio-1',
      recovering: false,
      services: { gateway: { forSpeech: unexpected, forAssets: unexpected }, assets: { store: unexpected } },
    },
  }
}

test('IC-010 合成预检拒绝越权音色、未声明或超限参数及媒体引用，不接触送单服务', async () => {
  const base = input()
  for (const changes of [
    { voice: 'unlisted' },
    { instructions: '1234567' },
    { prompt: ' ' },
    { prompt: '字'.repeat(2001) },
    { seconds: 1 },
    { generateAudio: true },
    { referenceAudio: 'private' },
  ]) {
    await assert.rejects(prepareAudio({ ...base, args: { ...base.args, ...changes } }), {
      code: 'ASSISTANT_TOOL_ARGUMENTS_INVALID',
    })
  }
  const invalid: AudioInput['profile']['parameters'][] = [
    { voice: profile.parameters.voice },
    { ...profile.parameters, voice: { type: 'string', required: false } },
    { ...profile.parameters, extra: { type: 'string', required: true } },
  ]
  for (const parameters of invalid)
    await assert.rejects(prepareAudio({ ...base, profile: { ...profile, parameters } }), {
      code: 'ASSISTANT_TOOL_ARGUMENTS_INVALID',
    })
  for (const role of ['reference', 'video_reference', 'audio_reference'] as const) {
    await assert.rejects(prepareAudio({ ...base, references: [{ role, assetId: 'a', versionId: 'v' }] }), {
      code: 'ASSISTANT_TOOL_ARGUMENTS_INVALID',
    })
  }
})

const expectedModel = { modelId: profile.modelId, configVersion: profile.configVersion }
function parseReceipt() {
  const view = parseSynthesisResponse(
    synthesisResponseWith({
      ...validSynthesis(),
      expectedModel,
      text: prompt,
      rate: 1,
      parameters: { instructions },
    }),
  )
  assert.ok(view)
  return view
}
const receipt = parseReceipt()
const pending: SpeechSynthesisView = { ...receipt, status: 'synthesizing', audio: null, completedAt: null }
const caller = { actorId: 'actor', ownerNamespace: 'ns' }
const order = { taskId: 'syn_test_001', usageId: 'usage_test_001' }
test('IC-010 仅确认后按项目和本人送单，恢复时查原单，回执不泄露正文', async () => {
  const data = input()
  const sends: unknown[] = []
  const speech = {
    async submitSynthesis(actor: unknown, request: unknown) {
      sends.push({ actor, request })
      return pending
    },
    async lookupSynthesis(actor: unknown, request: unknown) {
      assert.deepEqual({ actor, request }, sends[0])
      return pending
    },
    async getSynthesis(actor: unknown, id: string) {
      assert.deepEqual(actor, caller)
      assert.equal(id, order.taskId)
      return { ...pending, status: 'failed' as const, error: { code: 'SPEECH_FAILED', retryable: false } }
    },
  }
  data.req.services.gateway.forSpeech = (bound, user) => {
    assert.deepEqual(bound, scope)
    assert.equal(user, 'actor')
    return speech
  }
  const execute = await prepareAudio(data)
  assert.equal(sends.length, 0)
  assert.deepEqual(await execute(), { ...order, status: 'pending', artifacts: [] })
  const recover = await prepareAudio(data)
  data.req.recovering = true
  assert.deepEqual(await recover(), { ...order, status: 'failed', code: 'SPEECH_FAILED', artifacts: [] })
  const model = {
    purpose: 'speech.synthesize',
    profileKey: 'synthesis-default',
    parameters: { instructions },
    expectedModel,
  }
  const request = { idempotencyKey: 'audio-1', synthesis: { text: prompt, voice, rate: 1 }, model }
  assert.deepEqual(sends, [{ actor: caller, request }])
  speech.lookupSynthesis = async () => ({ ...pending, voice: 'other' })
  await assert.rejects(recover(), { code: 'PLATFORM_RESPONSE_INVALID' })
  speech.lookupSynthesis = async () => {
    throw new Error('lookup unavailable')
  }
  await assert.rejects(recover(), /lookup unavailable/)
  assert.equal(sends.length, 1)
})

function holdScenario() {
  const holds = new Set<string>()
  const releases: string[] = []
  const queued: string[] = []
  const platform = {
    async acquireHold(actor: unknown, version: string, holder: string) {
      assert.deepEqual(actor, caller)
      assert.equal(version, 'av_tts_1')
      holds.add(holder)
    },
    async releaseHold(actor: unknown, version: string, holder: string) {
      assert.deepEqual(actor, caller)
      assert.equal(version, 'av_tts_1')
      assert.ok(holds.delete(holder))
      releases.push(holder)
    },
  }
  return { platform, holds, releases, queued }
}
function archiveScenario() {
  const data = input()
  const { platform, holds, releases, queued } = holdScenario()
  const assets = new Map<string, AudioAsset>()
  const links = new Map<string, AudioLink>()
  const store = {
    assetById: async (id: string) => assets.get(id) ?? null,
    versionLinkByPlatformId: async (id: string) => links.get(id) ?? null,
    async enqueueReleaseOutbox(row: { holderId: string }) {
      queued.push(row.holderId)
    },
    async registerGeneratedArtifact(row: RegisterGeneratedArtifactInput) {
      const { assetId, workspaceId, ownerNamespace, projectId, platformVersionId, category, purpose } = row
      const existing = links.get(platformVersionId)
      if (existing) {
        const asset = assets.get(existing.assetId)
        assert.ok(asset)
        return { created: false, asset, link: existing }
      }
      const owner = { workspaceId, ownerNamespace }
      const asset = { ...owner, id: assetId, projectId, category, purpose, status: 'active' }
      const { digest: sha256, mediaType: contentType, byteSize } = row
      const link = { ...owner, assetId, platformVersionId, sha256, contentType, byteSize }
      assets.set(assetId, asset)
      links.set(platformVersionId, link)
      return { created: true, asset, link }
    },
  }
  const speech = {
    submitSynthesis: unexpected,
    getSynthesis: unexpected,
    lookupSynthesis: async () => receipt,
  }
  data.req.recovering = true
  data.req.services = {
    gateway: { forAssets: () => platform, forSpeech: () => speech },
    assets: { store: async () => store },
  }
  return { data, holds, releases, queued, platform, assets, links, store }
}

test('IC-010 并发找回同一合成版本，仅保留归档素材持有，拒绝摘要漂移和跨项目复用', async () => {
  const { data, holds, releases, assets, links } = archiveScenario()
  const [a, b] = await Promise.all([prepareAudio(data), prepareAudio(data)])
  const [one, two] = await Promise.all([a(), b()])
  assert.deepEqual(one, two)
  assert.equal(assets.size, 1)
  const [asset] = assets.values()
  assert.ok(asset)
  assert.equal(asset.category, 'audio')
  assert.equal(asset.purpose, 'output')
  assert.deepEqual([...holds], ['asset:' + asset.id])
  assert.equal(releases.length, 1)
  const format = { byteSize: 48044, mediaType: 'audio/wav', durationMs: 400 }
  const artifact = { assetId: asset.id, versionId: 'av_tts_1', digest: sha, ...format }
  assert.deepEqual(one, { ...order, status: 'succeeded', artifacts: [artifact] })
  assert.deepEqual(await b(), one)
  assert.equal(releases.length, 1)
  asset.projectId = 'foreign'
  await assert.rejects(b(), { code: 'ASSISTANT_TARGET_FORBIDDEN' })
  asset.projectId = scope.projectId
  const link = links.get('av_tts_1')
  assert.ok(link)
  link.sha256 = '0'.repeat(64)
  await assert.rejects(b(), { code: 'ASSISTANT_TARGET_FORBIDDEN' })
  assert.deepEqual([...holds], ['asset:' + asset.id])
})

test('IC-010 归档提交后丢回执保留自己的持有，未提交则释放，释放失败登记补偿', async () => {
  const saved = archiveScenario()
  const persist = saved.store.registerGeneratedArtifact.bind(saved.store)
  saved.store.registerGeneratedArtifact = async (row) => {
    await persist(row)
    throw new Error('lost commit response')
  }
  const result = await (await prepareAudio(saved.data))()
  assert.equal(result.status, 'succeeded')
  assert.ok(result.artifacts[0])
  assert.deepEqual([...saved.holds], ['asset:' + result.artifacts[0].assetId])
  for (const unavailable of [true, false]) {
    const s = archiveScenario()
    s.store.registerGeneratedArtifact = async () => {
      throw new Error('rollback')
    }
    if (unavailable)
      s.platform.releaseHold = async () => {
        throw new Error('offline')
      }
    await assert.rejects(await prepareAudio(s.data), /rollback/)
    assert.equal(s.holds.size, unavailable ? 1 : 0)
    assert.deepEqual(s.queued, [...s.holds])
  }
})

async function budgetGateway(attempts: unknown[]) {
  const { generateKeyPairSync } = await import('node:crypto')
  const identity = {
    serviceJwtConfig: () => ({
      privateKey: generateKeyPairSync('ed25519').privateKey,
      keyId: 'local',
      issuer: 'test',
      audience: 'test',
      clientId: 'test',
      environment: 'test',
      tenantId: 'local',
      ownerNamespace: 'ns',
      scope: 'platform.probe',
      ttlSeconds: 60,
    }),
  }

  type Reservation = { scope: unknown; userId: string; request: unknown }
  const ledger = {
    listScopedReservations: async () => [],
    reserveCallBudget: async ({ scope, userId, request }: Reservation) => {
      attempts.push({ scope, userId, request })
      return []
    },
    bindSpeechOrder: async () => [],
  }
  const database = { store: async () => ledger }
  const Budget = (await built('budgeted-call.service', 'BudgetedCallService')) as new (
    db: typeof database,
  ) => unknown
  const Gateway = (await built('platform-gateway.service', 'PlatformGatewayService')) as new (
    auth: typeof identity,
    budget: unknown,
  ) => AudioInput['req']['services']['gateway']
  return new Gateway(identity, new Budget(database))
}
test('IC-010 预算网关合成回执丢失后按原键恢复，一次预留调用、一次送单、一个版本', async (t) => {
  const attempts: unknown[] = []
  const gateway = await budgetGateway(attempts)
  const { data, store } = archiveScenario()
  data.req.recovering = false
  data.req.services = { gateway, assets: { store: async () => store } }
  const submits: unknown[] = []
  const lookups: unknown[] = []
  const holders: string[] = []
  t.mock.method(globalThis, 'fetch', async (url: string, init: RequestInit) => {
    const path = new URL(url).pathname
    assert.ok(typeof init.body === 'string')
    const body: unknown = JSON.parse(init.body)
    assert.ok(isRecord(body))
    if (path.endsWith('/holds')) {
      assert.ok(typeof body.holderId === 'string')
      holders.push(body.holderId)
      return Response.json({ hold: {} })
    }
    const { idempotencyKey, model, synthesis } = body
    if (path === '/v1/speech/syntheses') {
      submits.push({ idempotencyKey, model, synthesis })
      throw new Error('lost response')
    }
    assert.equal(path, '/v1/speech/syntheses/lookup')
    lookups.push({ idempotencyKey, model, synthesis })
    return Response.json(synthesisResponseWith(receipt))
  })
  const execute = await prepareAudio(data)
  await assert.rejects(execute(), { code: 'PLATFORM_UNAVAILABLE' })
  data.req.recovering = true
  const result = await execute()
  assert.deepEqual(await execute(), result)
  assert.equal(result.status, 'succeeded')
  assert.ok(result.artifacts[0])
  assert.deepEqual(holders, ['asset:' + result.artifacts[0].assetId])
  assert.equal(submits.length, 1)
  assert.deepEqual(lookups, [submits[0], submits[0]])
  assert.deepEqual(attempts, [
    {
      scope: { workspaceId: 'ws', workbench: 'ic', projectId: 'project', ownerNamespace: 'ns' },
      userId: 'actor',
      request: { taskKind: 'speech', operation: 'speech.synthesize' },
    },
  ])
})

test('IC-010 获取持有时丢回执，清理候选持有且不登记素材', async () => {
  const scenario = archiveScenario()
  const acquire = scenario.platform.acquireHold.bind(scenario.platform)
  scenario.platform.acquireHold = async (...args) => {
    await acquire(...args)
    throw new Error('lost hold response')
  }
  await assert.rejects(await prepareAudio(scenario.data), /lost hold response/)
  assert.equal(scenario.holds.size, 0)
  assert.equal(scenario.assets.size, 0)
})

test('IC-010 原单用量号漂移时拒绝归档，过滤服务端含正文的错误', async () => {
  const data = input()
  data.req.recovering = true
  const speech = {
    submitSynthesis: unexpected,
    lookupSynthesis: async () => pending,
    getSynthesis: async () => ({ ...receipt, usageId: 'usage_wrong' }),
  }
  data.req.services.gateway.forSpeech = () => speech
  const run = await prepareAudio(data)
  await assert.rejects(run(), { code: 'PLATFORM_RESPONSE_INVALID' })
  Object.assign(speech, {
    lookupSynthesis: async () => ({
      ...pending,
      status: 'failed',
      error: { code: prompt, retryable: false },
    }),
  })
  assert.deepEqual(await run(), { ...order, status: 'failed', code: 'SPEECH_FAILED', artifacts: [] })
})

test('IC-010 按档案校验中台实际注入的固定语速', async () => {
  const data = input()
  const withRate = (min: number, required = true) => {
    const rate = { type: 'number' as const, required, min }
    const parameters = { ...profile.parameters, rate }
    return prepareAudio({ ...data, profile: { ...profile, parameters } })
  }
  await assert.rejects(withRate(2), { code: 'ASSISTANT_TOOL_ARGUMENTS_INVALID' })
  await assert.rejects(withRate(2, false), { code: 'ASSISTANT_TOOL_ARGUMENTS_INVALID' })
  await withRate(1)
})

test('IC-010 找回的调用号与原单冲突时不得归档', async () => {
  const { data, assets, holds } = archiveScenario()
  data.req.services.gateway.forSpeech = () => ({
    submitSynthesis: unexpected,
    lookupSynthesis: async () => pending,
    getSynthesis: async () => ({ ...receipt, modelInvocationId: 'inv_different' }),
  })
  await assert.rejects(await prepareAudio(data), { code: 'PLATFORM_RESPONSE_INVALID' })
  assert.equal(assets.size, 0)
  assert.equal(holds.size, 0)
})
