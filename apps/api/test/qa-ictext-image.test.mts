import assert from 'node:assert/strict'
import { createHash } from 'node:crypto'
import { test } from 'node:test'
import {
  validateImageCreation,
  buildImageGenerationBody,
  emptyImageCreationDraft,
} from '../../web/lib/image-creation-model.ts'
import * as flow from './support/mp-005-generation-flow.mts'
import { modelRequests, modelSubmitBody } from './support/script-video-http-model-helpers.mts'
import { seedLProfile } from './support/mp-005-l-fixtures.mts'

// 7db82413 canvas-panorama.ts:6–15,25–32。用户片段最后替换，内部占位符不再展开。
const cases = [
  [
    true,
    false,
    '  海岸\n{{userPrompt}}，末。 ',
    '24b3abc707510adb4e991c84f9c8371fb9a90cf5d96db46f17e8f092a596e6fc',
  ],
  [true, true, ' \n\t ', '67c594592848653a8bc08372be10454b0ebb92598b3d40d44c66418569a13e97'],
  [false, false, ' 海岸\n\n末。 ', '海岸\n\n末。'],
  [false, true, ' 换色\n\n末。 ', '换色\n\n末。'],
] as const

test('IC-004/007 普通与球形全景的有图、无图请求逐字核对并回读登记', async (t) => {
  const fx = await flow.startGenerationFixture()
  t.after(() => fx.close())
  const { sim, profile, asset, capability } = prepareImage(fx)
  for (const [index, [panorama, image, prompt, expected]] of cases.entries()) {
    const draft = {
      ...emptyImageCreationDraft(),
      profileKey: profile.profileKey,
      prompt,
      panorama,
      references: image ? [{ ...asset, assetId: asset.id }] : [],
    }
    const validated = validateImageCreation(draft, [capability], [asset])
    assert.ok(validated.ok)
    const body = buildImageGenerationBody(validated.request, 'ic-image-' + index)
    const start = modelRequests(sim).length
    const response = await flow.postGeneration(fx, fx.projectA.id, body)
    assert.equal(flow.generationResponseOf(response, 202).registered.length, 1)
    const calls = modelRequests(sim).slice(start)
    assert.equal(calls.length, 1)
    const sent = modelSubmitBody(calls[0]!)
    assert.equal(sent.profileKey, 'image-sphere')
    assert.equal(sent.purpose, 'media.generate')
    assert.deepEqual(sent.input, {
      generation: {
        kind: 'image',
        aspectRatio: panorama ? '2:1' : '1:1',
        count: 1,
        references: image
          ? [
              {
                role: 'reference',
                sample: {
                  assetVersionId: flow.GEN_IMAGE_OWNER_VERSION,
                  digest: '1'.repeat(64),
                  mediaType: 'image/png',
                },
              },
            ]
          : [],
      },
    })
    const params = sent.parameters as { prompt: string }
    assert.deepEqual(Object.keys(params), ['prompt'])
    assert.equal(
      panorama ? createHash('sha256').update(params.prompt).digest('hex') : params.prompt,
      expected,
    )
  }
})

function prepareImage(fx: flow.GenerationFixture) {
  const sim = fx.harness.simulator
  const profile = {
    profileKey: 'image-sphere',
    modelId: 'vendor-l-image-v1',
    purpose: 'media.generate',
    capabilities: ['generation.image'],
    parameters: { prompt: { type: 'string' as const, required: true } },
  }
  seedLProfile(sim, fx.ns, {
    ...profile,
    generation: {
      kinds: ['image'],
      aspectRatios: ['1:1', '2:1'],
      resolutions: [],
      maxCount: 1,
      referenceRoles: ['reference'],
      maxReferences: 1,
      workflows: [],
    },
  })
  const asset = {
    id: flow.GEN_IMAGE_OWNER,
    name: 'ref',
    versionId: flow.GEN_IMAGE_OWNER_VERSION,
    contentType: 'image/png',
    byteSize: 16,
    digest: '1'.repeat(64),
  }
  const capability = {
    ...profile,
    authorization: { state: 'active' as const, authorized: true, expiresAt: null },
    available: true,
    unavailableReason: null,
    rateLimit: null,
    displayName: '合成',
    configVersion: 1,
    provider: 'http',
  }
  return { sim, profile, asset, capability }
}
