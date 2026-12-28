import { withVideoPrices } from './video-order-ic-fixture.mts'
import assert from 'node:assert/strict'
import type { ApiResponse } from './support/identity-http-client.mts'
import * as flow from './support/mp-005-generation-flow.mts'
import { projectModelsPath } from './support/mp-005-harness.mts'
import { seedLProfile } from './support/mp-005-l-fixtures.mts'
import type { SimGenerationConfig, SimParameterField } from './support/mp-005-simulator-types.mts'

export type PreflightResponse = {
  status: string
  preflight: {
    profileKey: string
    configVersion: number
    kind: string
    parameters: Record<string, unknown>
    references: { role: string; assetId: string; versionId: string; mediaType: string }[]
    aspectRatio?: string
    resolution?: string
    count?: number
  }
}

const IC_VIDEO_PARAMS: Record<string, SimParameterField> = {
  prompt: { type: 'string', required: true, minLength: 1, maxLength: 400 },
  negativePrompt: { type: 'string', required: false, maxLength: 400 },
  duration: { type: 'enum', required: false, enum: ['6', '10'], default: '6' },
  aspectRatio: { type: 'enum', required: false, enum: ['16:9', '9:16'], default: '16:9' },
  generateAudio: { type: 'boolean', required: false, default: false },
}

export const IC_VIDEO_ROLES = [
  'reference',
  'first_frame',
  'last_frame',
  'video_reference',
  'audio_reference',
] as const

export const VIDEO_GENERATION: SimGenerationConfig = {
  kinds: ['video'],
  resolutions: [],
  aspectRatios: ['16:9', '9:16'],
  maxCount: 2,
  referenceRoles: [...IC_VIDEO_ROLES],
  maxReferences: 4,
  workflows: [],
}

export const SEEDANCE_VIDEO_GENERATION: SimGenerationConfig = {
  kinds: ['video'],
  resolutions: ['480p', '720p', '1080p'],
  aspectRatios: ['9:16', '16:9'],
  maxCount: 1,
  referenceRoles: ['reference', 'first_frame', 'last_frame', 'video_reference', 'audio_reference'],
  maxReferences: 5,
  workflows: [],
}

const LIMITED_GENERATION: SimGenerationConfig = {
  kinds: ['video'],
  resolutions: [],
  aspectRatios: ['16:9'],
  maxCount: 1,
  referenceRoles: ['first_frame'],
  maxReferences: 1,
  workflows: [],
}

export let fx: flow.GenerationFixture
export let viewerCookie: string

export function preflight(
  projectId: string,
  body: unknown,
  options: { scenario?: flow.GenerationFixture['sc']; cookie?: string } = {},
): Promise<ApiResponse> {
  const scenario = options.scenario ?? fx.sc
  return fx.harness.request(projectModelsPath(scenario, projectId, '/generate/preflight'), {
    method: 'POST',
    body,
    cookie: options.cookie ?? scenario.group.account.cookie,
  })
}

export function validBody(key: string, overrides: Record<string, unknown> = {}): Record<string, unknown> {
  return {
    purpose: 'media.generate',
    profileKey: 'video-ic',
    idempotencyKey: key,
    parameters: {
      prompt: '合成海边日落镜头',
      negativePrompt: '合成负面词',
      duration: '6',
      aspectRatio: '9:16',
      generateAudio: true,
    },
    kind: 'video',
    aspectRatio: '9:16',
    count: 1,
    references: [
      flow.generationReference('first_frame', flow.GEN_IMAGE_OWNER, flow.GEN_IMAGE_OWNER_VERSION),
      flow.generationReference('last_frame', flow.GEN_IMAGE_SECOND, flow.GEN_IMAGE_SECOND_VERSION),
      flow.generationReference('video_reference', flow.GEN_VIDEO, flow.GEN_VIDEO_VERSION),
      flow.generationReference('audio_reference', flow.GEN_AUDIO, flow.GEN_AUDIO_VERSION),
    ],
    ...overrides,
  }
}

export function assertNoPlatformExecution(requestsBefore: number, operationsBefore: number): void {
  const added = fx.harness.simulator.requests.slice(requestsBefore)
  for (const record of added) {
    assert.equal(record.method, 'GET', `预检不得触发 ${record.method} ${record.path}`)
    assert.ok(record.path.startsWith('/v1/models/capabilities'), `预检不得调用 ${record.path}`)
  }
  assert.equal(fx.harness.simulator.operations.length, operationsBefore)
}

async function seedIcProfiles(): Promise<void> {
  seedLProfile(fx.harness.simulator, fx.ns, {
    profileKey: 'video-ic',
    modelId: 'vendor-l-video-ic-v1',
    purpose: 'media.generate',
    capabilities: [
      'generation.video',
      ...IC_VIDEO_ROLES.map((role) => `generation.role.${role}`),
      'generation.max_references.4',
      'generation.max_count.2',
    ],
    parameters: IC_VIDEO_PARAMS,
    generation: VIDEO_GENERATION,
  })
  seedLProfile(fx.harness.simulator, fx.ns, {
    profileKey: 'video-limited',
    modelId: 'vendor-l-video-limited-v1',
    purpose: 'media.generate',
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
    generation: LIMITED_GENERATION,
  })
  for (const key of ['video-ic-disabled', 'video-ic-revoked', 'video-ic-expired']) {
    seedLProfile(fx.harness.simulator, fx.ns, {
      profileKey: key,
      modelId: `vendor-l-${key}-v1`,
      purpose: 'media.generate',
      capabilities: ['generation.video', 'generation.role.first_frame'],
      parameters: IC_VIDEO_PARAMS,
      generation: VIDEO_GENERATION,
    })
  }
  fx.harness.simulator.setProfileEnabled(fx.ns, 'video-ic-disabled', false)
  fx.harness.simulator.setAuthorization(fx.ns, 'video-ic-revoked', 'revoked', null)
  fx.harness.simulator.setAuthorization(fx.ns, 'video-ic-expired', 'active', '2020-01-01T00:00:00.000Z')
}

export async function startVideoFixture() {
  fx = await flow.startGenerationFixture()
  fx = await withVideoPrices(fx)
  await seedIcProfiles()
  const viewer = await fx.harness.addViewer(fx.sc)
  viewerCookie = viewer.cookie
}
