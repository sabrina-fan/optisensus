import { modelSubmitBody } from './script-video-http-model-helpers.mts'
import { videoPrice, videoBudget } from './ic-video-price.mts'
import { openingIdFor } from './permissions-http-flow.mts'
import { configureTestModelBudget } from './model-budget-test-api.mts'
import { seedLProfile } from './mp-005-l-fixtures.mts'
import type { startImageProposals } from './ic-010-image-proposals.mts'
import assert from 'node:assert/strict'
import type { GenerationInput } from '../../src/canvas-assistant/generation-types.js'
const { prepareGeneration, quoteGeneration } = (await import(
  new URL('../../dist/canvas-assistant/generation.js', import.meta.url).href
)) as typeof import('../../src/canvas-assistant/generation.js')
const { createEmptyCanvasDocument } = (await import(
  new URL('../../dist/canvas/index.js', import.meta.url).href
)) as typeof import('../../src/canvas/index.js')

const key = 'media-portrait'
const scope = { userId: 'owner', workbench: 'ic' as const, workspaceId: 'ws', ownerNamespace: 'ns' }
const image = {
  authorization: { state: 'active', authorized: true, expiresAt: null },
  available: true,
  unavailableReason: null,
  displayName: '合成',
  provider: 'http',
  rateLimit: null,
  purpose: 'media.generate',
  profileKey: 'image',
  modelId: 'image-v1',
  configVersion: 1,
  capabilities: ['generation.image'],
  parameters: { prompt: { type: 'string', required: true } },
  generation: {
    kinds: ['image'],
    maxCount: 1,
    maxReferences: 0,
    referenceRoles: [],
    aspectRatios: ['1:1'],
    resolutions: [],
    workflows: [],
  },
} satisfies GenerationInput['profile']

const { generationConfig } = (await import(
  new URL('../../dist/canvas-assistant/generation-config.js', import.meta.url).href
)) as typeof import('../../src/canvas-assistant/generation-config.js')

function portrait(profileKey: string, capabilities: string[], resolutions: string[]) {
  return {
    ...image,
    provider: profileKey,
    purpose: 'video.generate',
    profileKey,
    modelId: profileKey + '-v1',
    capabilities,
    generation: {
      ...image.generation,
      kinds: ['video' as const],
      maxCount: 1,
      aspectRatios: ['9:16'],
      resolutions,
    },
  }
}
const happy = portrait('happywan', ['video.generate', 'generation.video'], ['480p', '720p'])
const seed = portrait('seedance', ['video.generate', 'media.generate'], ['480p', '720p', '1080p'])

export async function checkVideoConfig() {
  const config = await generationConfig(
    {
      async listCapabilities(_, _user, { purpose }) {
        if (purpose !== 'video.generate') return []
        return [
          seed,
          happy,
          image,
          { ...seed, profileKey: 'disabled', available: false },
          {
            ...seed,
            profileKey: 'expired',
            authorization: { ...seed.authorization, expiresAt: '2020-01-01T00:00:00Z' },
          },
          { ...seed, profileKey: 'no-video', capabilities: ['media.generate'] },
          { ...seed, profileKey: 'wrong-kind', generation: image.generation },
        ]
      },
    },
    scope,
  )
  assert.deepEqual(
    config.video.map((p) => [p.profileKey, p.maxCount, p.aspectRatios, p.resolutions]),
    [
      ['happywan', 1, ['9:16'], ['480p', '720p']],
      ['seedance', 1, ['9:16'], ['480p', '720p', '1080p']],
    ],
  )
  assert.deepEqual(config.image, [])
  assert.deepEqual(config.audio, [])
}

export async function checkAudioConfig() {
  const speech = { ...image, purpose: 'speech.synthesize', capabilities: ['audio.synthesize'] }
  const config = await generationConfig(
    {
      async listCapabilities(_, _user, { purpose }) {
        if (purpose !== 'speech.synthesize') return []
        return [
          { ...speech, profileKey: 'new' },
          { ...speech, profileKey: 'old', capabilities: ['speech.synthesize'] },
          { ...speech, profileKey: 'wrong', purpose: 'audio.synthesize' },
          { ...speech, profileKey: 'revoked', authorization: { ...speech.authorization, authorized: false } },
          { ...speech, profileKey: 'video', capabilities: ['video.generate'] },
        ]
      },
    },
    scope,
  )
  assert.deepEqual(
    config.audio.map((p) => p.profileKey),
    ['new', 'old'],
  )
}

export async function checkMissingOrder() {
  let sent = 0
  const req = request([seed], {
    async resume(_: unknown, purpose: string, id: string) {
      assert.equal(purpose, 'video.generate')
      assert.equal(id, key)
      return null
    },
    async submit() {
      sent++
      throw new Error('unexpected order')
    },
  })
  req.recovering = true
  const plan = await prepareGeneration(req, 'video')
  await assert.rejects(plan(), { code: 'PRICE_CHANGED' })
  assert.equal(sent, 0)
}

export async function checkLegacyRecovery() {
  const legacy = { ...seed, purpose: 'media.generate', capabilities: ['generation.video'] }
  const lookups: unknown[] = []
  const req = request([happy, legacy], {
    async resume(_: unknown, operation: string, id: string) {
      lookups.push([operation, id])
      return { invocation: { ...legacy, invocationId: 'old-order', status: 'running', usageId: null } }
    },
    async submit() {
      throw new Error('旧单不得补投')
    },
  })
  req.recovering = true
  const plan = await prepareGeneration(req, 'video')
  const { outcome } = await plan()
  assert.partialDeepStrictEqual(outcome, { taskId: 'old-order', status: 'pending' })
  assert.deepEqual(lookups, [['media.generate', key]])
}

export async function checkInvalidProfiles() {
  let quotes = 0
  const orders = {
    async quote() {
      quotes++
      return {}
    },
  }
  for (const profiles of [
    [seed, { ...seed, purpose: 'media.generate' }],
    [seed, { ...seed, modelId: 'another' }],
    [{ ...seed, configVersion: 2 }],
    [{ ...seed, modelId: 'replacement' }],
    [{ ...seed, unavailableReason: 'MODEL_PROFILE_DISABLED' as const }],
    [{ ...seed, capabilities: ['media.generate'] }],
    [{ ...seed, generation: image.generation }],
    [{ ...seed, authorization: { ...seed.authorization, authorized: false } }],
  ]) {
    const req = request(profiles, orders)
    await assert.rejects(quoteGeneration(req), { code: 'ASSISTANT_TARGET_FORBIDDEN' })
    await assert.rejects(prepareGeneration(req, 'video'), { code: 'ASSISTANT_TARGET_FORBIDDEN' })
  }
  for (const kind of ['image', 'audio'] as const) {
    const req = request([seed], orders)
    req.name = 'generate_' + kind
    req.args = { prompt: '合成', sourceNodeIds: [] }
    await assert.rejects(prepareGeneration(req, kind), { code: 'ASSISTANT_TARGET_FORBIDDEN' })
  }
  assert.equal(quotes, 0)
}
export async function checkPinnedProfile() {
  const quoted: Record<string, unknown>[] = []
  const sent: unknown[] = []
  const req = request([seed], {
    async quote(_: unknown, body: Record<string, unknown>) {
      quoted.push(body)
      return {}
    },
    async submit(_: unknown, body: unknown) {
      sent.push(body)
      return { invocation: { ...seed, purpose: 'media.generate', invocationId: 'wrong', status: 'running' } }
    },
  })
  await quoteGeneration(req)
  req.options.confirmation = 'confirmed'
  const plan = await prepareGeneration(req, 'video')
  await assert.rejects(plan(), { code: 'ASSISTANT_INVOCATION_FAILED' })
  assert.equal(quoted.length, 1)
  assert.partialDeepStrictEqual(quoted[0], {
    kind: 'video',
    purpose: 'video.generate',
    profileKey: 'seedance',
    expectedModel: { modelId: 'seedance-v1', configVersion: 1 },
    aspectRatio: '9:16',
    resolution: '1080p',
  })
  assert.deepEqual(sent, [{ ...quoted[0], confirmation: 'confirmed' }])
}

function request(profiles: GenerationInput['profile'][], videoOrders: object) {
  return {
    name: 'generate_video',
    key,
    scope,
    allowedNodeIds: [],
    grantId: 'grant',
    expectedVersion: 1,
    canvas: { id: 'canvas', version: 1, document: createEmptyCanvasDocument() },
    options: {
      profileKey: seed.profileKey,
      expectedModel: { modelId: seed.modelId, configVersion: 1 },
      generationMode: 'execute',
    },
    args: { prompt: '合成', sourceNodeIds: [], size: '1080x1920' },
    services: {
      gateway: {
        async listCapabilities(_: unknown, user: string, { purpose }: { purpose: string }) {
          assert.equal(user, scope.userId)
          return profiles.filter((p) => p.purpose === purpose)
        },
      },
      models: { async preflightProjectGeneration() {} },
      videoOrders,
    },
  } as unknown as GenerationInput['req']
}

type Suite = Awaited<ReturnType<typeof startImageProposals>>
export async function portraitProposal(
  { h, sim, profileKey, prompt, proposal }: Pick<Suite, 'h' | 'sim' | 'profileKey' | 'prompt' | 'proposal'>,
  provider: 'happywan' | 'seedance',
) {
  const portraitProfile = provider === 'happywan' ? happy : seed
  const paid = await h.newScenario('ic')
  const { group } = paid
  const project = await h.createProject(paid, '专用视频核价')
  const purpose = 'video.generate'
  const modelId = provider + '-portrait-async-v1'
  const choice = { profileKey: provider + '-video', expectedModel: { modelId, configVersion: 1 } }
  seedLProfile(sim, group.namespace, { profileKey, modelId: 'assistant-chat-v1' })
  seedLProfile(sim, group.namespace, {
    profileKey: choice.profileKey,
    modelId,
    purpose,
    provider,
    credentialAlias: 'portrait-provider',
    capabilities: portraitProfile.capabilities,
    parameters: {
      prompt: { type: 'string', required: true },
      durationSec: { type: 'integer', required: true, min: 2, max: 45 },
    },
    generation: portraitProfile.generation,
  })
  videoPrice(sim, choice.profileKey, true)
  const p = await proposal(
    'generate_video',
    { prompt, sourceNodeIds: [], seconds: 6, size: provider === 'happywan' ? '720x1280' : '1080x1920' },
    choice.profileKey,
    undefined,
    { sc: paid, projectId: project.id },
  )
  assert.equal(p.result.status, 200, p.result.text)
  await configureTestModelBudget(h.base, group.account, {
    workspaceId: group.workspaceId,
    workbench: 'ic',
    entitlementId: openingIdFor(group.namespace),
    model: modelId,
    operation: purpose,
    ...videoBudget,
  })
  return { group, choice, p, purpose }
}

export async function assertSingleSettlement(
  h: Suite['h'],
  group: Suite['sc']['group'],
  usageId: string | undefined,
) {
  assert.ok(usageId)
  const summary = await h.request(
    '/v1/workbench/workspaces/' + group.workspaceId + '/workbenches/ic/usage/summary',
    { cookie: group.account.cookie },
  )
  assert.equal(summary.status, 200, summary.text)
  const { reservations, ledgerEntries } = summary.body as {
    reservations: { usageId: string; taskId: string; status: string }[]
    ledgerEntries: { taskId: string; kind: string }[]
  }
  const bills = reservations.filter((r) => r.usageId === usageId)
  assert.equal(bills.length, 1)
  assert.equal(bills[0]?.status, 'settled')
  assert.equal(ledgerEntries.filter((r) => r.taskId === bills[0]?.taskId && r.kind === 'settle').length, 1)
}

export async function checkSingleImage(suite: Suite) {
  const { sim, ns, proposal, prompt, generated } = suite
  const profileKey = 'standard-image'
  const modelId = 'single-image-v1'
  seedLProfile(sim, ns, {
    profileKey,
    modelId,
    purpose: 'media.generate',
    capabilities: ['generation.image', 'generation.role.reference'],
    generation: { ...image.generation, maxCount: 1, maxReferences: 1, referenceRoles: ['reference'] },
    parameters: image.parameters,
  })
  const options = { profileKey, expectedModel: { modelId, configVersion: 1 }, generationMode: 'execute' }
  const start = generated().length
  const first = await proposal('generate_image', { prompt, count: 1, sourceNodeIds: [] }, 'single-image')
  const made = await first.decide(options)
  assert.equal(made.status, 200, made.text)
  assert.partialDeepStrictEqual(made.body, { result: { status: 'succeeded', count: 1 } })
  assert.deepEqual((await first.decide(options)).body, made.body)
  const { change, result } = made.body as {
    change: { id: string }
    result: { artifacts: { versionId: string }[] }
  }
  assert.equal(result.artifacts.length, 1)
  assert.equal((await first.apply(change.id)).status, 200)
  const { document, version } = await first.open()
  const id = document.nodes.at(-1)!.id
  const edit = await proposal('edit_image', { prompt, count: 1, sourceNodeIds: [id] }, 'single-edit', {
    id: first.id,
    version,
    allowed: [id],
  })
  const edited = await edit.decide(options)
  assert.equal(edited.status, 200, edited.text)
  assert.partialDeepStrictEqual(edited.body, { result: { status: 'succeeded', count: 1 } })
  assert.deepEqual((await edit.decide(options)).body, edited.body)
  const requests = generated().slice(start).map(modelSubmitBody)
  assert.equal(requests.length, 2)
  const order = { purpose: 'media.generate', profileKey, expectedModel: options.expectedModel }
  assert.partialDeepStrictEqual(requests[0], {
    ...order,
    input: { generation: { kind: 'image', count: 1, references: [] } },
  })
  assert.partialDeepStrictEqual(requests[1], {
    ...order,
    input: {
      generation: {
        kind: 'image',
        count: 1,
        references: [{ role: 'reference', sample: { assetVersionId: result.artifacts[0]!.versionId } }],
      },
    },
  })
}
