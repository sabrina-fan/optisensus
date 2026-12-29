import assert from 'node:assert/strict'

const profile = {
  provider: 'jimeng',
  purpose: 'media.generate',
  profileKey: 'local',
  displayName: '本机',
  modelId: 'seedance2.0mini',
  configVersion: 1,
  available: true,
  authorization: { state: 'active' as const, authorized: true, expiresAt: null },
  unavailableReason: null,
  rateLimit: null,
  capabilities: ['media.generate'],
  parameters: {
    prompt: { type: 'string' as const, required: false },
    durationSec: { type: 'integer' as const, min: 6, max: 8, required: true },
  },
  generation: {
    kinds: ['video' as const],
    resolutions: ['720p'],
    aspectRatios: ['9:16'],
    workflows: [],
    referenceRoles: ['reference' as const, 'first_frame' as const],
    maxCount: 1,
    maxReferences: 12,
    modes: ['image2video', 'multimodal2video'],
  },
}

export async function checkJimengPreflight() {
  const { preflightGeneration } = (await import(
    new URL('../../dist/mp-005-generation-preflight.js', import.meta.url).href
  )) as typeof import('../../src/mp-005-generation-preflight.ts')
  const ref = { role: 'reference' as const, assetId: 'image', versionId: 'version' }
  const body = {
    purpose: profile.purpose,
    profileKey: 'local',
    idempotencyKey: 'test',
    kind: 'video' as const,
    resolution: '720p',
    aspectRatio: '9:16',
    parameters: { durationSec: 7 },
    references: [ref],
  }
  const check = (
    patch: Partial<import('../../src/mp-005-contract.ts').ModelGenerationSubmission>,
    types = ['image/png'],
  ) => preflightGeneration(profile, { ...body, ...patch }, types).ok
  assert.ok(check({}))
  assert.equal(preflightGeneration({ ...profile, modelId: 'seedance2.5' }, body, ['image/png']).ok, false)
  assert.equal(check({ references: [{ ...ref, role: 'mask' }] }), false)
  assert.equal(check({ references: [{ ...ref, realPerson: true, assetUri: 'asset://authorized' }] }), false)
  assert.equal(check({ references: [] }, []), false)
  assert.equal(check({ references: [{ ...ref, role: 'first_frame' }] }), false)
  assert.ok(
    check({ references: [{ ...ref, role: 'first_frame' }], parameters: { durationSec: 6, prompt: '合成' } }),
  )
  assert.ok(
    check({ references: Array<typeof ref>(12).fill(ref) }, [
      ...Array<string>(9).fill('image/png'),
      ...Array<string>(3).fill('video/mp4'),
    ]),
  )
  assert.equal(
    check({ references: Array<typeof ref>(10).fill(ref) }, Array<string>(10).fill('image/png')),
    false,
  )
  assert.equal(check({}, ['audio/wav']), false)
  for (const patch of [
    { resolution: '4k' },
    { aspectRatio: 'adaptive' },
    { count: 2 },
    { references: [{ ...ref, realPerson: true }] },
    { workflow: { key: 'bad', version: '1' } },
  ])
    assert.equal(check(patch), false)
  for (const extra of [
    { durationSec: 5 },
    { draft: true },
    { session: 's' },
    { omniReferenceTaskType: 'edit' },
    { omniReferenceTaskType: 'extend' },
    { mode: 'multiframe2video' },
  ])
    assert.equal(check({ parameters: { durationSec: 7, ...extra } }), false)
}

const model: import('../../src/mp-005-views.ts').ModelCapabilityView = {
  provider: 'jimeng',
  purpose: 'video.generate',
  profileKey: 'local',
  displayName: '本机',
  modelId: 'seedance2.0mini',
  configVersion: 1,
  available: true,
  authorization: { state: 'active', authorized: true, expiresAt: null },
  unavailableReason: null,
  rateLimit: null,
  capabilities: ['video.generate'],
  parameters: {
    prompt: { type: 'string', required: false },
    durationSec: { type: 'integer', min: 4, max: 7, required: false },
  },
  generation: {
    kinds: ['video'],
    resolutions: ['720p'],
    aspectRatios: ['9:16'],
    workflows: [],
    referenceRoles: ['reference', 'audio_reference'],
    maxCount: 1,
    maxReferences: 2,
    modes: ['multimodal2video'],
  },
}

export async function checkJimengPlan() {
  const { generationParameters } = (await import(
    new URL('../../dist/jm/generation-plan.js', import.meta.url).href
  )) as typeof import('../../src/jm/generation-plan.ts')
  const task = { id: 'task', modelParameters: {} }
  const plan: import('../../src/jm/generation-plan.ts').GenerationPlan = {
    prompt: '合成',
    durationSec: 6,
    resolution: '720p',
    aspectRatio: '9:16',
    mode: 'standard',
    continuity: null,
    references: [
      {
        role: 'reference',
        label: 'person',
        mediaType: 'image/png',
        digest: 'image',
        platformVersionId: 'image',
      },
      {
        role: 'audio_reference',
        label: 'voice',
        mediaType: 'audio/wav',
        digest: 'audio',
        platformVersionId: 'voice',
      },
    ],
  }
  const parameters = generationParameters(task, model, plan)
  assert.deepEqual(parameters, { prompt: '合成', durationSec: 6 })
  const { invocationInputOf } = (await import(
    new URL('../../dist/jm/generation-invocation.js', import.meta.url).href
  )) as typeof import('../../src/jm/generation-invocation.ts')
  const order = invocationInputOf({ ...model, ...plan, parameters, modelIdempotencyKey: 'synthetic' })
  assert.deepEqual(order.expectedModel, { modelId: 'seedance2.0mini', configVersion: 1 })
  assert.equal(order.purpose, 'video.generate')
  assert.equal(order.idempotencyKey, 'synthetic')
  assert.deepEqual(order.parameters, { prompt: '合成', durationSec: 6 })
  assert.throws(() => generationParameters(task, model, { ...plan, durationSec: 8 }))
  assert.throws(() => generationParameters(task, model, { ...plan, resolution: '480p', mode: 'draft' }))
  assert.throws(() =>
    generationParameters(
      task,
      { ...model, generation: { ...model.generation!, modes: ['text2video'] } },
      plan,
    ),
  )
}
