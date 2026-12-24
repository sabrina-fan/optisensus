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
import {
  assertApiError,
  assertNoInternalLeak,
  type InvocationView,
  type SubmitBody,
} from './mp-005-test-support.mts'

export type DepthSampleView = {
  assetVersionId: string
  digest: string
  mediaType: string
}

export type DepthFrameView = {
  index: number
  timeMs: number
  width: number
  height: number
  depth: number[]
}

export type DepthOutputView = {
  sample: DepthSampleView
  frameCount: number
  frameIntervalMs: number
  frames: DepthFrameView[]
}

export type DepthResponse = {
  status: string
  replayed: boolean
  invocation: InvocationView
  depth: DepthOutputView | null
}

export type DepthFixture = {
  readonly harness: ModelHarness
  readonly assets: ConnectedBusinessClient
  readonly sc: ModelScenario
  readonly otherSc: ModelScenario
  readonly ns: string
  readonly projectA: ProjectIdentity
  readonly projectB: ProjectIdentity
  readonly otherProject: ProjectIdentity
  close(): Promise<void>
}

export const DEPTH_OWNER_ASSET = 'asset_depth_owner'
export const DEPTH_OWNER_VERSION = 'pv_depth_owner'
export const DEPTH_OWNER_DIGEST = 'c'.repeat(64)
export const DEPTH_USAGE = {
  inputTokens: 40,
  outputTokens: 15,
  totalTokens: 55,
  providerFeeMicros: 60,
}

function depthBody(key: string, overrides: Record<string, unknown> = {}): Record<string, unknown> {
  return {
    purpose: 'vision.depth',
    profileKey: 'depth-default',
    idempotencyKey: key,
    parameters: {},
    assetId: DEPTH_OWNER_ASSET,
    versionId: DEPTH_OWNER_VERSION,
    frameCount: 3,
    frameIntervalMs: 100,
    ...overrides,
  }
}

function postDepth(
  fixture: DepthFixture,
  projectId: string,
  body: unknown,
  options: { scenario?: ModelScenario; cookie?: string } = {},
): Promise<ApiResponse> {
  const scenario = options.scenario ?? fixture.sc
  return fixture.harness.request(projectModelsPath(scenario, projectId, '/depth'), {
    method: 'POST',
    body,
    cookie: options.cookie ?? scenario.group.account.cookie,
  })
}

function depthResponseOf(response: ApiResponse, status: number): DepthResponse {
  assert.equal(response.status, status, response.text)
  const body = response.body as DepthResponse
  assert.equal(body.status, 'ok')
  return body
}

function expectedDepthOutput(
  sample: DepthSampleView,
  frameCount: number,
  frameIntervalMs: number,
): DepthOutputView {
  return {
    sample,
    frameCount,
    frameIntervalMs,
    frames: Array.from({ length: frameCount }, (_, index) => ({
      index,
      timeMs: index * frameIntervalMs,
      width: 2,
      height: 2,
      depth: [Number((0.1 + (index % 9) * 0.1).toFixed(1)), 0.2, 0.3, 0.4],
    })),
  }
}

type DepthSubmitExpected = {
  readonly profileKey: string
  readonly parameters: Record<string, unknown>
  readonly sample: DepthSampleView
  readonly frameCount: number
  readonly frameIntervalMs: number
}

function assertReplayMatches(first: DepthResponse, replay: DepthResponse): void {
  assert.equal(replay.replayed, true)
  assert.deepEqual(replay.depth, first.depth)
  assert.equal(replay.invocation.invocationId, first.invocation.invocationId)
  assert.equal(replay.invocation.status, first.invocation.status)
}

function assertDepthSubmitRecord(record: SimRequestRecord | undefined, expected: DepthSubmitExpected): void {
  assert.ok(record)
  assert.equal(record.method, 'POST')
  assert.equal(record.path, '/v1/models/invocations')
  const submitted = record.body as SubmitBody
  assert.equal(submitted.purpose, 'vision.depth')
  assert.equal(submitted.profileKey, expected.profileKey)
  assert.deepEqual(submitted.parameters, expected.parameters)
  assert.deepEqual(submitted.input, {
    depth: {
      sample: expected.sample,
      frameCount: expected.frameCount,
      frameIntervalMs: expected.frameIntervalMs,
    },
  })
}

function assertBlockedDepth(
  fixture: DepthFixture,
  key: string,
  profileKey: string,
  errorCode: string,
): Promise<void> {
  return blockedCase(fixture, key, profileKey, errorCode)
}

async function blockedCase(
  fixture: DepthFixture,
  key: string,
  profileKey: string,
  errorCode: string,
): Promise<void> {
  const operationsBefore = fixture.harness.simulator.operations.length
  const body = depthBody(key, { profileKey })
  const raw = await postDepth(fixture, fixture.projectA.id, body)
  const response = depthResponseOf(raw, 202)
  const invocation = response.invocation
  assert.deepEqual(
    {
      replayed: response.replayed,
      depth: response.depth,
      status: invocation.status,
      code: invocation.error?.code,
      retryable: invocation.error?.retryable,
      output: invocation.output,
      stream: invocation.stream,
      usage: invocation.usage,
      profileKey: invocation.profileKey,
      hasProvider: typeof invocation.providerRequestId === 'string',
      hasCompleted: typeof invocation.completedAt === 'string',
    },
    {
      replayed: false,
      depth: null,
      status: 'failed',
      code: errorCode,
      retryable: false,
      output: null,
      stream: null,
      usage: DEPTH_USAGE,
      profileKey,
      hasProvider: true,
      hasCompleted: true,
    },
  )
  assert.ok(!raw.text.includes('普通视频描述'))
  assert.equal(fixture.harness.simulator.operations.length, operationsBefore + 1)
  const replayOperations = fixture.harness.simulator.operations.length
  const replay = depthResponseOf(await postDepth(fixture, fixture.projectA.id, body), 200)
  assert.equal(replay.replayed, true)
  assert.equal(replay.depth, null)
  assert.equal(replay.invocation.invocationId, invocation.invocationId)
  assert.equal(replay.invocation.error?.code, errorCode)
  assert.equal(fixture.harness.simulator.operations.length, replayOperations)
}

async function seedDepthAssets(fixture: Omit<DepthFixture, 'close'>): Promise<void> {
  const { assets, sc, ns, projectA, projectB, otherProject, otherSc } = fixture
  const base = { workspaceId: sc.group.workspaceId, ownerNamespace: ns, projectId: projectA.id }
  const seeds: LAssetSeed[] = [
    {
      ...base,
      assetId: DEPTH_OWNER_ASSET,
      versionId: DEPTH_OWNER_VERSION,
      digest: DEPTH_OWNER_DIGEST,
      contentType: 'VIDEO/MP4; codecs=avc1',
    },
    {
      ...base,
      assetId: 'asset_depth_image',
      versionId: 'pv_depth_image',
      digest: 'e'.repeat(64),
      contentType: 'image/png',
    },
    {
      ...base,
      assetId: 'asset_depth_ref_ok',
      versionId: 'pv_depth_ref_ok',
      digest: 'd'.repeat(64),
      contentType: 'video/webm',
      reference: { projectId: projectB.id, state: 'active' },
    },
    {
      ...base,
      assetId: 'asset_depth_ref_released',
      versionId: 'pv_depth_ref_released',
      reference: { projectId: projectB.id, state: 'released' },
    },
    {
      ...base,
      assetId: 'asset_depth_ref_stale',
      versionId: 'pv_depth_ref_stale',
      reference: { projectId: projectB.id, state: 'active', platformVersionId: 'pv_depth_old' },
    },
    { ...base, assetId: 'asset_depth_deleted', versionId: 'pv_depth_deleted', status: 'deleted' },
    {
      workspaceId: otherSc.group.workspaceId,
      ownerNamespace: otherSc.group.namespace,
      projectId: otherProject.id,
      assetId: 'asset_depth_foreign',
      versionId: 'pv_depth_foreign',
    },
  ]
  for (const seed of seeds) await seedLAsset(assets, seed)
}

async function startDepthFixture(): Promise<DepthFixture> {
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
    const projectA = await harness.createProject(sc, '深度授权项目甲')
    const projectB = await harness.createProject(sc, '深度授权项目乙')
    const otherProject = await harness.createProject(otherSc, '深度外部项目')
    const fixture = { harness, assets, sc, otherSc, ns, projectA, projectB, otherProject }
    await seedDepthAssets(fixture)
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

export {
  assertApiError,
  assertBlockedDepth,
  assertDepthSubmitRecord,
  assertReplayMatches,
  assertNoInternalLeak,
  depthBody,
  depthResponseOf,
  expectedDepthOutput,
  postDepth,
  startDepthFixture,
  type SubmitBody,
}
