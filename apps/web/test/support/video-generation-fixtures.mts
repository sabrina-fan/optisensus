import assert from 'node:assert/strict'
import type { ModelCapability, ModelInvocation } from '../../lib/model-settings-model.ts'
import { deriveVideoPolicy, initialVideoDraft, validateVideoDraft } from '../../lib/video-generation-model.ts'
import type {
  VideoAsset,
  VideoGenerationRequestBody,
  VideoModelPolicy,
  VideoSubmitResult,
} from '../../lib/video-generation-types.ts'

export function fullCapabilities(overrides: Partial<ModelCapability> = {}): ModelCapability {
  return {
    profileKey: 'video-ic',
    purpose: 'media.generate',
    displayName: '合成 IC 视频模型',
    provider: 'http',
    modelId: 'vendor-l-video-ic-v1',
    capabilities: [
      'generation.video',
      'generation.role.reference',
      'generation.role.first_frame',
      'generation.role.last_frame',
      'generation.role.video_reference',
      'generation.role.audio_reference',
      'generation.max_references.4',
      'generation.max_count.2',
    ],
    configVersion: 1,
    parameters: {
      prompt: { type: 'string', required: true, minLength: 1, maxLength: 400 },
      negativePrompt: { type: 'string', required: false, maxLength: 400 },
      duration: { type: 'enum', required: false, enum: ['6', '10'], default: '6' },
      aspectRatio: { type: 'enum', required: false, enum: ['16:9', '9:16'], default: '16:9' },
      generateAudio: { type: 'boolean', required: false, default: false },
    },
    rateLimit: null,
    available: true,
    unavailableReason: null,
    authorization: { state: 'active', authorized: true, expiresAt: null },
    ...overrides,
  }
}

export function limitedPolicy(): VideoModelPolicy {
  const policy = deriveVideoPolicy(
    fullCapabilities({
      profileKey: 'video-limited',
      displayName: '合成受限视频模型',
      capabilities: [
        'generation.video',
        'generation.role.first_frame',
        'generation.max_references.1',
        'generation.max_count.1',
      ],
      parameters: {
        prompt: { type: 'string', required: true, minLength: 1, maxLength: 400 },
        aspectRatio: { type: 'enum', required: false, enum: ['16:9'], default: '16:9' },
      },
    }),
  )
  assert.ok(policy)
  return policy
}

export function fullPolicy(): VideoModelPolicy {
  const policy = deriveVideoPolicy(fullCapabilities())
  assert.ok(policy)
  return policy
}

export const ASSETS: VideoAsset[] = [
  {
    id: 'asset_image_a',
    name: '首帧图片',
    category: 'image',
    status: 'active',
    contentType: 'image/png',
    versionId: 'pv_image_a',
    fileName: 'a.png',
    byteSize: 120,
    versionNumber: 1,
    sha256: 'a'.repeat(64),
  },
  {
    id: 'asset_image_b',
    name: '尾帧图片',
    category: 'image',
    status: 'active',
    contentType: 'image/jpeg',
    versionId: 'pv_image_b',
    fileName: 'b.jpg',
    byteSize: 120,
    versionNumber: 1,
    sha256: 'b'.repeat(64),
  },
  {
    id: 'asset_video',
    name: '参考视频',
    category: 'video',
    status: 'active',
    contentType: 'video/mp4',
    versionId: 'pv_video',
    fileName: 'v.mp4',
    byteSize: 120,
    versionNumber: 1,
    sha256: 'c'.repeat(64),
  },
  {
    id: 'asset_audio',
    name: '参考音频',
    category: 'audio',
    status: 'active',
    contentType: 'audio/mpeg; x=1',
    versionId: 'pv_audio',
    fileName: 'a.mp3',
    byteSize: 120,
    versionNumber: 1,
    sha256: 'd'.repeat(64),
  },
]

export function validDraft(policy: VideoModelPolicy) {
  const draft = initialVideoDraft(policy)
  draft.parameterValues.prompt = '合成海边日落镜头'
  draft.parameterValues.negativePrompt = '合成负面词'
  draft.parameterValues.duration = '6'
  draft.parameterValues.generateAudio = true
  draft.aspectRatio = '9:16'
  draft.parameterValues.aspectRatio = '9:16'
  draft.count = 1
  draft.references = [
    { id: 'r1', role: 'first_frame', assetId: 'asset_image_a' },
    { id: 'r2', role: 'last_frame', assetId: 'asset_image_b' },
    { id: 'r3', role: 'video_reference', assetId: 'asset_video' },
    { id: 'r4', role: 'audio_reference', assetId: 'asset_audio' },
  ]
  return draft
}

export function validRequestBody(
  policy: VideoModelPolicy,
  idempotencyKey: string,
): VideoGenerationRequestBody {
  const result = validateVideoDraft(policy, validDraft(policy), ASSETS, idempotencyKey)
  assert.equal(result.ok, true)
  if (!result.ok) throw new Error('合成草稿应通过校验')
  return result.body
}

export function invocation(overrides: Partial<ModelInvocation> = {}): ModelInvocation {
  return {
    invocationId: 'inv_1',
    status: 'succeeded',
    purpose: 'media.generate',
    profileKey: 'video-ic',
    configVersion: 1,
    provider: 'http',
    modelId: 'vendor-l-video-ic-v1',
    credentialAlias: 'vendor-l',
    parameters: { prompt: '合成海边日落镜头' },
    inputDigest: 'e'.repeat(64),
    providerRequestId: 'provider-1',
    cancelRequested: false,
    output: null,
    error: null,
    usage: { inputTokens: 50, outputTokens: 20, totalTokens: 70, providerFeeMicros: 80 },
    createdAt: '2026-12-24T00:00:00.000Z',
    updatedAt: '2026-12-24T00:00:01.000Z',
    completedAt: '2026-12-24T00:00:01.000Z',
    ...overrides,
  }
}

export function submitResult(overrides: Partial<VideoSubmitResult> = {}): VideoSubmitResult {
  return {
    replayed: false,
    invocation: invocation(),
    generation: {
      kind: 'video',
      artifacts: [
        {
          index: 0,
          platformVersionId: 'av_sim_abc',
          digest: 'f'.repeat(64),
          mediaType: 'video/mp4',
          byteSize: 5000,
          width: 576,
          height: 1024,
          durationMs: 5000,
        },
      ],
    },
    registered: [
      {
        index: 0,
        assetId: 'ast_generated_1',
        assetName: '生成视频 1',
        version: {
          versionId: 'av_sim_abc',
          sha256: 'f'.repeat(64),
          byteSize: 5000,
          contentType: 'video/mp4',
          fileName: 'generated-av_sim_abc.mp4',
          versionNumber: 1,
          createdAt: '2026-12-24T00:00:01.000Z',
        },
      },
    ],
    ...overrides,
  }
}
