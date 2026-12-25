import assert from 'node:assert/strict'
import { connectGeneratedClient, type ConnectedBusinessClient } from '@optisensus/database'
import { seedLAsset, type LAssetSeed } from '../../../../infrastructure/database/support/mp-005-assets.mts'
import type { ApiResponse } from './identity-http-client.mts'
import type { ProjectIdentity } from './projects-http-flow.mts'
import { seedLProfiles } from './mp-005-l-fixtures.mts'
import type { SimRequestRecord } from './mp-005-simulator-types.mts'
import {
  projectModelsPath,
  startModelHarness,
  type ModelHarness,
  type ModelScenario,
} from './mp-005-harness.mts'
import type { InvocationView } from './mp-005-test-support.mts'

export type GenerationArtifactView = {
  index: number
  platformVersionId: string
  digest: string
  mediaType: string
  byteSize: number
  width: number
  height: number
  durationMs?: number
}

export type GenerationOutputView = {
  kind: 'image' | 'video' | 'workflow'
  artifacts: GenerationArtifactView[]
}

export type RegisteredVersionView = {
  versionId: string
  sha256: string
  byteSize: number
  contentType: string
  fileName: string
  versionNumber: number
  createdAt: string
}

export type GeneratedRegistrationView = {
  index: number
  assetId: string
  assetName: string
  version: RegisteredVersionView
}

export type GenerationResponse = {
  status: string
  replayed?: boolean
  invocation: InvocationView
  generation: GenerationOutputView | null
  registered: GeneratedRegistrationView[]
}

export type GenerationFixture = {
  readonly harness: ModelHarness
  readonly assets: ConnectedBusinessClient
  readonly sc: ModelScenario
  readonly ns: string
  readonly ownerId: string
  readonly projectA: ProjectIdentity
  readonly projectB: ProjectIdentity
  readonly otherSc: ModelScenario
  readonly otherProject: ProjectIdentity
  close(): Promise<void>
}

export const GENERATION_USAGE = {
  inputTokens: 50,
  outputTokens: 20,
  totalTokens: 70,
  providerFeeMicros: 80,
}

export const GEN_IMAGE_OWNER = 'asset_gen_image_owner'
export const GEN_IMAGE_OWNER_VERSION = 'pv_gen_image_owner'
export const GEN_IMAGE_EXTERNAL = 'asset_gen_image_external'
export const GEN_IMAGE_EXTERNAL_VERSION = 'pv_gen_image_external'
export const GEN_IMAGE_SECOND = 'asset_gen_image_second'
export const GEN_IMAGE_SECOND_VERSION = 'pv_gen_image_second'
export const GEN_VIDEO = 'asset_gen_video'
export const GEN_VIDEO_VERSION = 'pv_gen_video'
export const GEN_AUDIO = 'asset_gen_audio'
export const GEN_AUDIO_VERSION = 'pv_gen_audio'
export const GEN_RELEASED = 'asset_gen_released'
export const GEN_RELEASED_VERSION = 'pv_gen_released'
export const GEN_STALE = 'asset_gen_stale'
export const GEN_STALE_VERSION = 'pv_gen_stale'
export const GEN_DELETED = 'asset_gen_deleted'
export const GEN_DELETED_VERSION = 'pv_gen_deleted'
export const GEN_FOREIGN = 'asset_gen_foreign'
export const GEN_FOREIGN_VERSION = 'pv_gen_foreign'

export const GEN_SAMPLES = {
  owner: { assetVersionId: GEN_IMAGE_OWNER_VERSION, digest: '1'.repeat(64), mediaType: 'image/png' },
  external: {
    assetVersionId: GEN_IMAGE_EXTERNAL_VERSION,
    digest: '2'.repeat(64),
    mediaType: 'image/webp',
  },
  second: {
    assetVersionId: GEN_IMAGE_SECOND_VERSION,
    digest: '3'.repeat(64),
    mediaType: 'image/jpeg',
  },
  video: { assetVersionId: GEN_VIDEO_VERSION, digest: '4'.repeat(64), mediaType: 'video/mp4' },
  audio: { assetVersionId: GEN_AUDIO_VERSION, digest: '5'.repeat(64), mediaType: 'audio/mpeg' },
} as const

export function generationReference(
  role: string,
  assetId: string,
  versionId: string,
): Record<string, unknown> {
  return { role, assetId, versionId }
}

export function generationBody(
  idempotencyKey: string,
  overrides: Record<string, unknown> = {},
): Record<string, unknown> {
  return {
    purpose: 'media.generate',
    profileKey: 'image-default',
    idempotencyKey,
    parameters: {},
    kind: 'image',
    ...overrides,
  }
}

export function postGeneration(
  fixture: GenerationFixture,
  projectId: string,
  body: unknown,
  options: { scenario?: ModelScenario; cookie?: string } = {},
): Promise<ApiResponse> {
  const scenario = options.scenario ?? fixture.sc
  return fixture.harness.request(projectModelsPath(scenario, projectId, '/generate'), {
    method: 'POST',
    body,
    cookie: options.cookie ?? scenario.group.account.cookie,
  })
}

export function collectGeneration(
  fixture: GenerationFixture,
  projectId: string,
  invocationId: string,
  options: { scenario?: ModelScenario; cookie?: string } = {},
): Promise<ApiResponse> {
  const scenario = options.scenario ?? fixture.sc
  return fixture.harness.request(
    projectModelsPath(scenario, projectId, `/generate/${encodeURIComponent(invocationId)}`),
    {
      method: 'GET',
      cookie: options.cookie ?? scenario.group.account.cookie,
    },
  )
}

export function generationResponseOf(response: ApiResponse, status: number): GenerationResponse {
  assert.equal(response.status, status, response.text)
  const body = response.body as GenerationResponse
  assert.equal(body.status, 'ok')
  assert.ok(Array.isArray(body.registered))
  return body
}

export function holdRequests(fixture: GenerationFixture, platformVersionId: string): SimRequestRecord[] {
  const suffix = `/v1/storage/assets/${encodeURIComponent(platformVersionId)}/holds`
  return fixture.harness.simulator.requests.filter(
    (record) => record.path === suffix && record.method === 'POST',
  )
}

export function releaseHoldRequests(
  fixture: GenerationFixture,
  platformVersionId: string,
): SimRequestRecord[] {
  const prefix = `/v1/storage/assets/${encodeURIComponent(platformVersionId)}/holds/`
  return fixture.harness.simulator.requests.filter(
    (record) => record.path.startsWith(prefix) && record.method === 'DELETE',
  )
}

function ownerAssetSeeds(base: {
  workspaceId: string
  ownerNamespace: string
  projectId: string
}): LAssetSeed[] {
  return [
    {
      ...base,
      assetId: GEN_IMAGE_OWNER,
      versionId: GEN_IMAGE_OWNER_VERSION,
      digest: '1'.repeat(64),
      contentType: 'IMAGE/PNG; x=1',
    },
    {
      ...base,
      assetId: GEN_IMAGE_SECOND,
      versionId: GEN_IMAGE_SECOND_VERSION,
      digest: '3'.repeat(64),
      contentType: 'image/jpeg',
    },
    {
      ...base,
      assetId: GEN_VIDEO,
      versionId: GEN_VIDEO_VERSION,
      digest: '4'.repeat(64),
      contentType: 'video/mp4',
    },
    {
      ...base,
      assetId: GEN_AUDIO,
      versionId: GEN_AUDIO_VERSION,
      digest: '5'.repeat(64),
      contentType: 'audio/mpeg',
    },
    {
      ...base,
      assetId: GEN_DELETED,
      versionId: GEN_DELETED_VERSION,
      digest: '8'.repeat(64),
      contentType: 'image/png',
      status: 'deleted',
    },
  ]
}

function referenceAssetSeeds(fixture: Omit<GenerationFixture, 'close'>): LAssetSeed[] {
  const { sc, ns, projectA, projectB, otherSc, otherProject } = fixture
  const external = { workspaceId: sc.group.workspaceId, ownerNamespace: ns, projectId: projectB.id }
  return [
    {
      ...external,
      assetId: GEN_IMAGE_EXTERNAL,
      versionId: GEN_IMAGE_EXTERNAL_VERSION,
      digest: '2'.repeat(64),
      contentType: 'image/webp',
      reference: { projectId: projectA.id, state: 'active' },
    },
    {
      ...external,
      assetId: GEN_RELEASED,
      versionId: GEN_RELEASED_VERSION,
      digest: '6'.repeat(64),
      contentType: 'image/png',
      reference: { projectId: projectA.id, state: 'released' },
    },
    {
      ...external,
      assetId: GEN_STALE,
      versionId: GEN_STALE_VERSION,
      digest: '7'.repeat(64),
      contentType: 'image/png',
      reference: { projectId: projectA.id, state: 'active', platformVersionId: 'pv_gen_stale_old' },
    },
    {
      workspaceId: otherSc.group.workspaceId,
      ownerNamespace: otherSc.group.namespace,
      projectId: otherProject.id,
      assetId: GEN_FOREIGN,
      versionId: GEN_FOREIGN_VERSION,
      digest: '9'.repeat(64),
      contentType: 'image/png',
    },
  ]
}

async function seedGenerationAssets(fixture: Omit<GenerationFixture, 'close'>): Promise<void> {
  const { assets, sc, ns, projectA } = fixture
  const base = { workspaceId: sc.group.workspaceId, ownerNamespace: ns, projectId: projectA.id }
  const seeds = [...ownerAssetSeeds(base), ...referenceAssetSeeds(fixture)]
  for (const seed of seeds) await seedLAsset(assets, seed)
}

export async function startGenerationFixture(): Promise<GenerationFixture> {
  const harness = await startModelHarness()
  const sc = await harness.newScenario('ic')
  const otherSc = await harness.newScenario('cy')
  const ns = sc.group.namespace
  seedLProfiles(harness.simulator, ns)
  const assets = await connectGeneratedClient(
    'business',
    harness.space.runtimeEnv.OPTISENSUS_ASSETS_DATABASE_URL!,
  )
  try {
    const projectA = await harness.createProject(sc, '生成授权项目甲')
    const projectB = await harness.createProject(sc, '生成授权项目乙')
    const otherProject = await harness.createProject(otherSc, '生成外部项目')
    const fixture = {
      harness,
      assets,
      sc,
      ns,
      ownerId: sc.group.account.userId,
      projectA,
      projectB,
      otherSc,
      otherProject,
    }
    await seedGenerationAssets(fixture)
    return {
      ...fixture,
      async close() {
        await assets.$disconnect().catch(() => undefined)
        await harness.close()
      },
    }
  } catch (error) {
    await assets.$disconnect().catch(() => undefined)
    await harness.close()
    throw error
  }
}
