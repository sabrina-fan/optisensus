import assert from 'node:assert/strict'
import type { Mp005Simulator } from './mp-005-simulator.mts'
import type {
  SimGenerationConfig,
  SimGenerationKind,
  SimGenerationRole,
  SimParameterField,
  SimUsageShape,
} from './mp-005-simulator-types.mts'
import { seedCredential } from './mp-005-test-support.mts'

export type ModelSseEvent = { event: string; data: Record<string, unknown> }

export function parseModelSse(text: string): ModelSseEvent[] {
  const frames = text
    .split('\n\n')
    .map((frame) => frame.trim())
    .filter((frame) => frame.length > 0)
  return frames.map((frame) => {
    let event = ''
    const data: string[] = []
    for (const line of frame.split('\n')) {
      if (line.startsWith('event: ')) event = line.slice(7)
      if (line.startsWith('data: ')) data.push(line.slice(6))
    }
    assert.ok(event.length > 0, `SSE 帧缺少事件名: ${frame}`)
    const parsed: unknown = JSON.parse(data.join('\n'))
    assert.ok(typeof parsed === 'object' && parsed !== null && !Array.isArray(parsed))
    return { event, data: parsed as Record<string, unknown> }
  })
}

export type LProfileSeed = {
  readonly chatModes?: Record<string, unknown>
  readonly profileKey: string
  readonly modelId: string
  readonly purpose?: string
  readonly provider?: string
  readonly credentialAlias?: string
  readonly capabilities?: string[]
  readonly parameters?: Record<string, SimParameterField>
  readonly generation?: SimGenerationConfig
  readonly usageShape?: SimUsageShape
}

function defaultParameters(purpose: string): Record<string, SimParameterField> {
  if (purpose === 'vision.ocr') return { language: { type: 'string', default: 'zh' } }
  if (purpose === 'vision.depth') {
    return {
      depthRangeStartFrame: { type: 'integer', min: 0, max: 5399 },
      depthRangeEndFrame: { type: 'integer', min: 0, max: 5400 },
    }
  }
  if (purpose === 'media.generate') return {}
  return { prompt: { type: 'string', required: true, minLength: 1, maxLength: 200 } }
}

export function seedLProfile(simulator: Mp005Simulator, ns: string, input: LProfileSeed): void {
  const purpose = input.purpose ?? 'text.generate'
  const provider = input.provider ?? 'http'
  const credentialAlias = input.credentialAlias ?? 'vendor-l'
  seedCredential(simulator, ns, credentialAlias, provider, 'encrypted')
  const profile = simulator.seedProfile(ns, {
    purpose,
    profileKey: input.profileKey,
    displayName: `合成模型 ${input.profileKey}`,
    modelId: input.modelId,
    provider,
    credentialAlias,
    capabilities: input.capabilities ?? [purpose],
    parameters: input.parameters ?? defaultParameters(purpose),
    ...(input.generation === undefined ? {} : { generation: input.generation }),
    ...(input.usageShape === undefined ? {} : { usageShape: input.usageShape }),
  })
  if (input.chatModes) profile.versions[0]!.config.chatModes = input.chatModes
}

export function seedBookTranscription(simulator: Mp005Simulator, namespace: string): void {
  seedLProfile(simulator, namespace, {
    profileKey: 'transcription-default',
    modelId: 'synthetic-transcription-v1',
    purpose: 'speech.transcribe',
    capabilities: ['speech.transcribe'],
    parameters: {},
  })
}

function depthSeeds(): LProfileSeed[] {
  return [
    { profileKey: 'depth-default', modelId: 'vendor-l-depth-v1', purpose: 'vision.depth' },
    { profileKey: 'depth-text', modelId: 'vendor-l-depth-text-v1', purpose: 'vision.depth' },
    { profileKey: 'depth-missing', modelId: 'vendor-l-depth-missing-v1', purpose: 'vision.depth' },
    { profileKey: 'depth-gap', modelId: 'vendor-l-depth-gap-v1', purpose: 'vision.depth' },
    { profileKey: 'depth-order', modelId: 'vendor-l-depth-order-v1', purpose: 'vision.depth' },
    { profileKey: 'depth-values', modelId: 'vendor-l-depth-values-v1', purpose: 'vision.depth' },
    { profileKey: 'depth-flat', modelId: 'vendor-l-depth-flat-v1', purpose: 'vision.depth' },
    { profileKey: 'depth-dims', modelId: 'vendor-l-depth-dims-v1', purpose: 'vision.depth' },
    { profileKey: 'depth-unordered', modelId: 'vendor-l-depth-unordered-v1', purpose: 'vision.depth' },
    { profileKey: 'depth-track', modelId: 'vendor-l-depth-track-v1', purpose: 'vision.depth' },
    { profileKey: 'depth-track-async', modelId: 'vendor-l-depth-track-async-v1', purpose: 'vision.depth' },
    {
      profileKey: 'depth-track-seam-dims',
      modelId: 'vendor-l-depth-track-seam-dims-v1',
      purpose: 'vision.depth',
    },
    {
      profileKey: 'depth-track-seam-missing',
      modelId: 'vendor-l-depth-track-seam-missing-v1',
      purpose: 'vision.depth',
    },
    {
      profileKey: 'depth-missing-async',
      modelId: 'vendor-l-depth-missing-async-v1',
      purpose: 'vision.depth',
    },
    {
      profileKey: 'depth-unordered-async',
      modelId: 'vendor-l-depth-unordered-async-v1',
      purpose: 'vision.depth',
    },
    { profileKey: 'depth-flat-async', modelId: 'vendor-l-depth-flat-async-v1', purpose: 'vision.depth' },
    {
      profileKey: 'depth-track-seam-missing-async',
      modelId: 'vendor-l-depth-track-seam-missing-async-v1',
      purpose: 'vision.depth',
    },
    { profileKey: 'depth-async', modelId: 'vendor-l-depth-async-v1', purpose: 'vision.depth' },
    { profileKey: 'depth-async-text', modelId: 'vendor-l-depth-async-text-v1', purpose: 'vision.depth' },
    {
      profileKey: 'depth-nocancel',
      modelId: 'vendor-l-depth-no-cancel-async-v1',
      purpose: 'vision.depth',
    },
    {
      profileKey: 'depth-bailian',
      modelId: 'vendor-l-depth-bailian-v1',
      purpose: 'vision.depth',
      provider: 'bailian',
      credentialAlias: 'vendor-depth-bailian',
      capabilities: ['vision.depth', 'depth.frame-sequence'],
    },
  ]
}

const allRoles: SimGenerationRole[] = [
  'reference',
  'first_frame',
  'last_frame',
  'video_reference',
  'audio_reference',
  'mask',
]

const imageGeneration: SimGenerationConfig = {
  kinds: ['image'],
  aspectRatios: ['1:1', '16:9', '9:16'],
  resolutions: [],
  maxCount: 4,
  referenceRoles: ['reference', 'mask'],
  maxReferences: 3,
  workflows: [],
}

const videoGeneration: SimGenerationConfig = {
  kinds: ['video'],
  aspectRatios: ['16:9', '9:16'],
  resolutions: [],
  maxCount: 2,
  referenceRoles: ['reference', 'first_frame', 'last_frame', 'video_reference', 'audio_reference'],
  maxReferences: 4,
  workflows: [],
}

const workflowGeneration: SimGenerationConfig = {
  kinds: ['workflow'],
  aspectRatios: ['16:9'],
  resolutions: [],
  maxCount: 1,
  referenceRoles: ['reference', 'first_frame', 'last_frame', 'mask'],
  maxReferences: 3,
  workflows: [
    { key: 'upscale', versions: ['v1', 'v2'] },
    { key: 'restyle', versions: ['v1'] },
  ],
}

const broadGeneration: SimGenerationConfig = {
  kinds: ['image', 'video', 'workflow'] as SimGenerationKind[],
  aspectRatios: ['1:1', '16:9'],
  resolutions: [],
  maxCount: 10,
  referenceRoles: allRoles,
  maxReferences: 8,
  workflows: [{ key: 'upscale', versions: ['v1'] }],
}

const seedanceParameters: Record<string, SimParameterField> = {
  prompt: { type: 'string', required: true, minLength: 1, maxLength: 4000 },
  durationSec: { type: 'integer', required: true, min: 1, max: 30 },
  watermark: { type: 'boolean', default: false },
  generateAudio: { type: 'boolean' },
}

const seedanceBroadParameters: Record<string, SimParameterField> = {
  prompt: { type: 'string', required: true, minLength: 1, maxLength: 4000 },
  durationSec: { type: 'integer', required: true, min: 1, max: 60 },
  watermark: { type: 'boolean', default: false },
  generateAudio: { type: 'boolean' },
  fps: { type: 'integer', min: 1, max: 60 },
}

const seedanceGeneration: SimGenerationConfig = {
  kinds: ['video'],
  aspectRatios: ['9:16', '16:9'],
  resolutions: ['480p', '720p', '1080p'],
  maxCount: 1,
  referenceRoles: ['reference', 'first_frame', 'last_frame', 'video_reference', 'audio_reference'],
  maxReferences: 5,
  workflows: [],
}

const seedanceBroadGeneration: SimGenerationConfig = {
  kinds: ['video'],
  aspectRatios: ['9:16', '16:9', '2:1'],
  resolutions: ['480p', '720p', '1080p', '1440p'],
  maxCount: 2,
  referenceRoles: ['reference', 'first_frame', 'last_frame', 'video_reference', 'audio_reference', 'mask'],
  maxReferences: 6,
  workflows: [],
}

function seedanceSeed(
  profileKey: string,
  modelId: string,
  generation: SimGenerationConfig,
  parameters: Record<string, SimParameterField>,
  extra: Partial<LProfileSeed> = {},
): LProfileSeed {
  return generationSeed(profileKey, modelId, generation, {
    provider: 'seedance',
    credentialAlias: 'vendor-seedance',
    capabilities: ['media.generate', 'generation.video'],
    parameters,
    ...extra,
  })
}

function generationSeed(
  profileKey: string,
  modelId: string,
  generation?: SimGenerationConfig,
  extra: Partial<LProfileSeed> = {},
): LProfileSeed {
  return {
    profileKey,
    modelId,
    purpose: 'media.generate',
    capabilities:
      generation === undefined ? ['media.generate'] : generation.kinds.map((kind) => `generation.${kind}`),
    ...(generation === undefined ? {} : { generation }),
    ...extra,
  }
}

function generationSeeds(): LProfileSeed[] {
  return [
    generationSeed('image-default', 'vendor-l-image-v1', imageGeneration),
    generationSeed('video-default', 'vendor-l-video-v1', videoGeneration),
    generationSeed('workflow-default', 'vendor-l-workflow-v1', workflowGeneration),
    generationSeed('workflow-video', 'vendor-l-workflow-video-v1', workflowGeneration),
    generationSeed('generation-broad', 'vendor-l-generation-broad-v1', broadGeneration),
    generationSeed('image-async', 'vendor-l-image-async-v1', imageGeneration),
    generationSeed('generation-noconfig', 'vendor-l-image-v1', undefined),
    generationSeed('generation-bailian', 'vendor-l-image-bailian-v1', imageGeneration, {
      provider: 'bailian',
      credentialAlias: 'vendor-gen-bailian',
    }),
    generationSeed('generation-text', 'vendor-l-generation-text-v1', imageGeneration),
    generationSeed('generation-short', 'vendor-l-generation-short-v1', imageGeneration),
    generationSeed('generation-bad-type', 'vendor-l-generation-bad-type-v1', imageGeneration),
    generationSeed('generation-bad-version', 'vendor-l-generation-bad-version-v1', imageGeneration),
    generationSeed('generation-bad-digest', 'vendor-l-generation-bad-digest-v1', imageGeneration),
    generationSeed('generation-dupe-version', 'vendor-l-generation-dupe-version-v1', imageGeneration),
    generationSeed('generation-gap', 'vendor-l-generation-gap-v1', imageGeneration),
    generationSeed('generation-duration', 'vendor-l-generation-duration-v1', imageGeneration),
    generationSeed('generation-async-invalid', 'vendor-l-generation-text-async-v1', imageGeneration),
    seedanceSeed('seedance-video', 'vendor-l-seedance-v1', seedanceGeneration, seedanceParameters),
    seedanceSeed(
      'seedance-video-async',
      'vendor-l-seedance-async-v1',
      seedanceGeneration,
      seedanceParameters,
    ),
    seedanceSeed(
      'seedance-nocancel',
      'vendor-l-seedance-no-cancel-async-v1',
      seedanceGeneration,
      seedanceParameters,
    ),
    seedanceSeed(
      'seedance-broad',
      'vendor-l-seedance-broad-v1',
      seedanceBroadGeneration,
      seedanceBroadParameters,
    ),
  ]
}

export function seedLProfiles(simulator: Mp005Simulator, ns: string): void {
  const profiles: LProfileSeed[] = [
    { profileKey: 'stream-basic', modelId: 'vendor-l-stream-v1' },
    { profileKey: 'stream-interrupt', modelId: 'vendor-l-stream-interrupt-v1' },
    { profileKey: 'structured-basic', modelId: 'vendor-l-structured-v1' },
    { profileKey: 'structured-json', modelId: 'vendor-l-structured-json-v1' },
    { profileKey: 'structured-invalid', modelId: 'vendor-l-structured-invalid-v1' },
    { profileKey: 'structured-badjson', modelId: 'vendor-l-structured-badjson-v1' },
    { profileKey: 'tools-basic', modelId: 'vendor-l-tools-v1' },
    { profileKey: 'tools-invalid', modelId: 'vendor-l-tools-invalid-v1' },
    { profileKey: 'tools-undeclared', modelId: 'vendor-l-tools-undeclared-v1' },
    { profileKey: 'tools-badjson', modelId: 'vendor-l-tools-badjson-v1' },
    {
      profileKey: 'ocr-default',
      modelId: 'vendor-l-ocr-v1',
      purpose: 'vision.ocr',
      provider: 'bailian',
      credentialAlias: 'vendor-ocr',
    },
    {
      profileKey: 'ocr-blank',
      modelId: 'vendor-l-blank-frame-v1',
      purpose: 'vision.ocr',
      provider: 'bailian',
      credentialAlias: 'vendor-ocr',
    },
    {
      profileKey: 'ocr-missing',
      modelId: 'vendor-l-ocr-missing-v1',
      purpose: 'vision.ocr',
      provider: 'bailian',
      credentialAlias: 'vendor-ocr',
    },
    {
      profileKey: 'ocr-badbox',
      modelId: 'vendor-l-ocr-badbox-v1',
      purpose: 'vision.ocr',
      provider: 'bailian',
      credentialAlias: 'vendor-ocr',
    },
    {
      profileKey: 'ocr-mismatch',
      modelId: 'vendor-l-ocr-mismatch-v1',
      purpose: 'vision.ocr',
      provider: 'bailian',
      credentialAlias: 'vendor-ocr',
    },
    ...depthSeeds(),
    ...generationSeeds(),
  ]
  for (const profile of profiles) seedLProfile(simulator, ns, profile)
}
