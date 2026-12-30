import { confirmFlowVideo } from './support/qa-flow-video.mts'
import assert from 'node:assert/strict'
import { test } from 'node:test'
import {
  deriveVideoPolicy,
  initialVideoDraft,
  validateVideoDraft,
} from '../../web/lib/video-generation-model.ts'
import type { ModelCapability } from '../../web/lib/model-settings-types.ts'
import * as flow from './support/mp-005-generation-flow.mts'
import { modelRequests, modelSubmitBody } from './support/script-video-http-model-helpers.mts'

// InfiniteCanvas upstream (user)/video/page.tsx:482，系统词为空，负词独立。
const template: ModelCapability = {
  profileKey: 'video-default',
  modelId: 'vendor-l-video-v1',
  purpose: 'media.generate',
  capabilities: [
    'generation.video',
    'generation.role.reference',
    'generation.role.video_reference',
    'generation.role.audio_reference',
  ],
  parameters: {
    prompt: { type: 'string', required: true },
    negativePrompt: { type: 'string', required: false },
    duration: { type: 'enum', required: true, enum: ['6', '10'], default: '6' },
    aspectRatio: { type: 'enum', required: true, enum: ['9:16', '16:9'] },
    generateAudio: { type: 'boolean', required: true },
  },
  authorization: { state: 'active', authorized: true, expiresAt: null },
  available: true,
  unavailableReason: null,
  rateLimit: null,
  displayName: '合成',
  configVersion: 1,
  provider: 'http',
}
const sources = [
  [flow.GEN_IMAGE_OWNER, flow.GEN_IMAGE_OWNER_VERSION, 'image/png', '1', 'reference'],
  [flow.GEN_VIDEO, flow.GEN_VIDEO_VERSION, 'video/mp4', '4', 'video_reference'],
  [flow.GEN_AUDIO, flow.GEN_AUDIO_VERSION, 'audio/mpeg', '5', 'audio_reference'],
] as const
test('IC-008 普通视频六秒竖屏，图、视频、音频顺序及独立负词', async (t) => {
  const fx = await flow.startGenerationFixture()
  t.after(() => fx.close())
  const sim = fx.harness.simulator
  const configVersion = sim.publish(fx.ns, template.profileKey, {
    parameters: template.parameters,
    capabilities: template.capabilities,
  })
  const profile = { ...template, configVersion }
  const policy = deriveVideoPolicy(profile)
  assert.ok(policy)
  const draft = initialVideoDraft(policy)
  draft.references = sources.map(([assetId, , , , role]) => ({ assetId, id: assetId, role }))
  Object.assign(draft.parameterValues, {
    prompt: '  雨声\n\n“走，走！”  ',
    negativePrompt: ' 无字\n无抖动 ',
    generateAudio: true,
  })
  const assets = sources.map(([id, versionId, contentType, digit]) => ({
    id,
    versionId,
    contentType,
    sha256: digit.repeat(64),
    status: 'active',
    name: id,
    fileName: id,
    category: contentType.split('/')[0]!,
    byteSize: 100,
    versionNumber: 1,
  }))
  const result = validateVideoDraft(policy, draft, assets, 'ic-video-six')
  assert.ok(result.ok)
  const confirmed = await confirmFlowVideo(fx, result.body, profile)
  const response = await flow.postGeneration(fx, fx.projectA.id, confirmed)
  assert.equal(flow.generationResponseOf(response, 202).registered.length, 1)
  const calls = modelRequests(sim)
  assert.equal(calls.length, 1)
  const sent = modelSubmitBody(calls[0]!)
  assert.equal(sent.purpose, 'media.generate')
  assert.equal(sent.profileKey, 'video-default')
  assert.deepEqual(sent.expectedModel, confirmed.expectedModel)
  assert.deepEqual(sent.parameters, {
    prompt: '雨声\n\n“走，走！”',
    negativePrompt: '无字\n无抖动',
    duration: '6',
    aspectRatio: '9:16',
    generateAudio: true,
  })
  assert.deepEqual(sent.input, {
    generation: {
      kind: 'video',
      aspectRatio: '9:16',
      count: 1,
      references: sources.map(([, assetVersionId, mediaType, digit, role]) => ({
        role,
        sample: { assetVersionId, mediaType, digest: digit.repeat(64) },
      })),
    },
  })
})
