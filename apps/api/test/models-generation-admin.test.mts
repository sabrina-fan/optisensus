import assert from 'node:assert/strict'
import { after, before, test } from 'node:test'
import { PLATFORM_ADMIN_BASE } from './support/mp-005-admin-http-context.mts'
import { harnessAdminRequest } from './support/platform-admin-http.mts'
import * as flow from './support/mp-005-generation-flow.mts'
import * as gen from './support/mp-005-generation-asserts.mts'
import { assertApiError } from './support/mp-005-test-support.mts'

let fx: flow.GenerationFixture

function platformAdmin(suffix: string, options: Parameters<typeof fx.harness.request>[1] = {}) {
  return harnessAdminRequest(fx.harness, `${PLATFORM_ADMIN_BASE}${suffix}`, options)
}

async function createCustomGenerationProfile(): Promise<{
  readonly createdStatus: number
  readonly draft: Record<string, unknown>
  readonly responseBody: Record<string, unknown>
}> {
  const config = {
    provider: 'http',
    modelId: 'vendor-l-generation-custom-v1',
    credentialAlias: 'vendor-l',
    capabilities: ['media.generate', 'generation.image'],
    parameters: {},
    rateLimit: null,
    providerOptions: {},
    generation: { kinds: ['image'], maxCount: 2 },
  }
  const created = await platformAdmin('/profiles', {
    method: 'POST',
    body: {
      profileKey: 'generation-custom',
      purpose: 'media.generate',
      displayName: '合成自定义生成',
      config,
    },
  })
  const body = created.body as Record<string, unknown>
  const profile = body.profile as Record<string, unknown>
  const draft = profile.draft as Record<string, unknown>
  return { createdStatus: created.status, draft, responseBody: body }
}

async function assertCustomGenerationRejections(): Promise<void> {
  const operationsAfter = fx.harness.simulator.operations.length
  const cases: Record<string, unknown>[] = [
    { count: 3 },
    { kind: 'video' },
    {
      references: [flow.generationReference('reference', flow.GEN_IMAGE_OWNER, flow.GEN_IMAGE_OWNER_VERSION)],
    },
    { aspectRatio: '16:9' },
  ]
  for (const [index, overrides] of cases.entries()) {
    const request = flow.generationBody(`gen-custom-reject-${index}`, {
      profileKey: 'generation-custom',
      ...overrides,
    })
    if (request.kind === 'video') {
      await gen.assertUnsupportedVideo(fx, request, 'vendor-l-generation-custom-v1')
      continue
    }
    const rejected = await flow.postGeneration(fx, fx.projectA.id, request)
    assertApiError(rejected, 422, 'MODEL_GENERATION_COMBINATION_UNSUPPORTED', '模型不支持该生成参数组合')
  }
  assert.equal(fx.harness.simulator.operations.length, operationsAfter)
}

before(async () => {
  fx = await flow.startGenerationFixture()
})

after(async () => {
  await fx?.close()
})

test('MP-005-I 管理端规范化生成配置并用于能力组合校验', async () => {
  const { createdStatus, draft, responseBody } = await createCustomGenerationProfile()
  assert.equal(createdStatus, 201)
  const profile = responseBody.profile as Record<string, unknown>
  assert.deepEqual(draft.generation, {
    kinds: ['image'],
    aspectRatios: [],
    resolutions: [],
    maxCount: 2,
    referenceRoles: [],
    maxReferences: 0,
    workflows: [],
  })
  const adminRecord = fx.harness.simulator.requests.at(-1)
  assert.ok(adminRecord)
  assert.equal(profile.profileKey, 'generation-custom')
  assert.equal(adminRecord.path, '/v1/models/profiles')
  assert.deepEqual((adminRecord.body as Record<string, unknown>).config, draft)
  const published = await platformAdmin('/profiles/generation-custom/publish', {
    method: 'POST',
    body: {},
  })
  assert.equal(published.status, 201, published.text)
  const generated = flow.generationResponseOf(
    await flow.postGeneration(
      fx,
      fx.projectA.id,
      flow.generationBody('gen-custom-1', { profileKey: 'generation-custom', count: 2 }),
    ),
    202,
  )
  const output = gen.generatedOf(generated)
  assert.equal(output.kind, 'image')
  assert.equal(output.artifacts.length, 2)
  for (const artifact of output.artifacts) {
    assert.equal(artifact.width, 1024)
    assert.equal(artifact.height, 1024)
  }
  await assertCustomGenerationRejections()
  const malformed = await platformAdmin('/profiles', {
    method: 'POST',
    body: {
      profileKey: 'generation-invalid-config',
      purpose: 'media.generate',
      config: {
        provider: 'http',
        modelId: 'vendor-l-generation-custom-v1',
        credentialAlias: 'vendor-l',
        capabilities: ['media.generate'],
        parameters: {},
        rateLimit: null,
        providerOptions: {},
        generation: { kinds: ['image'], maxCount: 11 },
      },
    },
  })
  assert.equal(malformed.status, 400)
})

test('MP-005-I 管理端校验并规范化生成分辨率档位配置', async () => {
  const created = await platformAdmin('/profiles', {
    method: 'POST',
    body: {
      profileKey: 'generation-resolution',
      purpose: 'media.generate',
      config: {
        provider: 'seedance',
        modelId: 'vendor-l-seedance-v1',
        credentialAlias: 'vendor-seedance',
        capabilities: ['media.generate', 'generation.video'],
        parameters: {},
        rateLimit: null,
        providerOptions: {},
        generation: { kinds: ['video'], resolutions: ['720p', '480p'] },
      },
    },
  })
  assert.equal(created.status, 201, created.text)
  const profile = (created.body as Record<string, unknown>).profile as Record<string, unknown>
  const draft = profile.draft as Record<string, unknown>
  const generation = draft.generation as Record<string, unknown>
  assert.deepEqual(generation.resolutions, ['720p', '480p'])
  const adminRecord = fx.harness.simulator.requests.at(-1)
  assert.ok(adminRecord)
  assert.deepEqual((adminRecord.body as Record<string, unknown>).config, draft)
  for (const resolutions of [
    ['0p'],
    ['720p', '720p'],
    Array.from({ length: 17 }, (_, index) => `${index + 1}p`),
  ]) {
    const rejected = await platformAdmin('/profiles', {
      method: 'POST',
      body: {
        profileKey: `generation-resolution-bad-${resolutions.length}-${String(resolutions[0])}`,
        purpose: 'media.generate',
        config: {
          provider: 'seedance',
          modelId: 'vendor-l-seedance-v1',
          credentialAlias: 'vendor-seedance',
          capabilities: ['media.generate', 'generation.video'],
          parameters: {},
          rateLimit: null,
          providerOptions: {},
          generation: { kinds: ['video'], resolutions },
        },
      },
    })
    assert.equal(rejected.status, 400)
  }
})
