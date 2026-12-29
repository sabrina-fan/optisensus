import { SIM005_VERSION } from './mp-005-simulator-types.mts'
import assert from 'node:assert/strict'
import {
  countProjectAssets,
  readGeneratedAsset,
  readGeneratedVersionLink,
} from '../../../../infrastructure/database/support/mp-005-assets.mts'
import {
  holdRequests,
  postGeneration,
  releaseHoldRequests,
  type GeneratedRegistrationView,
  type GenerationArtifactView,
  type GenerationFixture,
  type GenerationOutputView,
  type GenerationResponse,
} from './mp-005-generation-flow.mts'
import type { SimRequestRecord } from './mp-005-simulator-types.mts'
import { assertApiError } from './mp-005-test-support.mts'
import { projectModelsPath } from './mp-005-harness.mts'

export async function assertUnsupportedVideo(
  fx: GenerationFixture,
  request: Record<string, unknown>,
  modelId: string,
) {
  const { harness, sc, projectA } = fx
  const before = harness.simulator.requests.length
  const unconfirmed = await postGeneration(fx, projectA.id, request)
  assertApiError(unconfirmed, 409, 'PRICE_CHANGED', '请先核对并确认视频费用')
  assert.equal(harness.simulator.requests.length, before)
  const quote = await harness.request(projectModelsPath(sc, projectA.id, '/generate/video/quote'), {
    method: 'POST',
    cookie: sc.group.account.cookie,
    body: { ...request, expectedModel: { modelId, configVersion: 1 } },
  })
  assertApiError(quote, 422, 'MODEL_GENERATION_COMBINATION_UNSUPPORTED', '模型不支持该生成参数组合')
  assert.equal(harness.simulator.requests.length, before + 1)
  const lookup = harness.simulator.requests[before]!
  assert.equal(lookup.method, 'GET')
  assert.match(lookup.path, /^\/v1\/models\/capabilities/u)
}

export type ArtifactExpectation = {
  readonly projectId: string
  readonly category: 'image' | 'video'
  readonly assetName: string
  readonly fileExtension: string
}

export function generatedOf(response: GenerationResponse): GenerationOutputView {
  assert.ok(response.generation)
  return response.generation
}

export function artifactAndRegistration(
  response: GenerationResponse,
  index: number,
): [GenerationArtifactView, GeneratedRegistrationView] {
  const artifact = generatedOf(response).artifacts[index]
  const registration = response.registered[index]
  assert.ok(artifact)
  assert.ok(registration)
  return [artifact, registration]
}

export function submitRecord(fixture: GenerationFixture, since: number): SimRequestRecord {
  const record = fixture.harness.simulator.requests
    .slice(since)
    .find((item) => item.method === 'POST' && item.path === '/v1/models/invocations')
  assert.ok(record, '缺少中台提交请求记录')
  return record
}

export function assertSubmitBody(
  record: SimRequestRecord,
  fixture: GenerationFixture,
  expected: {
    profileKey: string
    idempotencyKey: string
    generation: Record<string, unknown>
    parameters?: Record<string, unknown>
  },
): void {
  const body = record.body as Record<string, unknown>
  assert.deepEqual(
    {
      contractVersion: body.contractVersion,
      purpose: body.purpose,
      profileKey: body.profileKey,
      idempotencyKey: body.idempotencyKey,
      parameters: body.parameters,
      input: body.input,
    },
    {
      contractVersion: SIM005_VERSION,
      purpose: 'media.generate',
      profileKey: expected.profileKey,
      idempotencyKey: expected.idempotencyKey,
      parameters: expected.parameters ?? {},
      input: { generation: expected.generation },
    },
  )
  const context = body.context as Record<string, unknown>
  assert.equal(context.namespace, fixture.ns)
  assert.equal(context.actorId, fixture.ownerId)
  assert.equal(context.traceId, record.traceHeader)
  assert.ok(record.claims?.scope.split(/\s+/u).includes('model.execute'))
  assert.equal(record.claims?.ownerNamespace, fixture.ns)
  assert.equal(record.claims?.actorId, fixture.ownerId)
}

export function assertSubmitEnvelope(
  record: SimRequestRecord,
  fixture: GenerationFixture,
  profileKey: string,
  idempotencyKey: string,
): Record<string, unknown> {
  const body = record.body as Record<string, unknown>
  assert.equal(body.contractVersion, SIM005_VERSION)
  assert.equal(body.purpose, 'media.generate')
  assert.equal(body.profileKey, profileKey)
  assert.equal(body.idempotencyKey, idempotencyKey)
  const context = body.context as Record<string, unknown>
  assert.equal(context.namespace, fixture.ns)
  assert.equal(context.actorId, fixture.ownerId)
  assert.ok(record.claims?.scope.split(/\s+/u).includes('model.execute'))
  const input = body.input
  assert.ok(typeof input === 'object' && input !== null)
  assert.ok(typeof (input as Record<string, unknown>).generation === 'object')
  return body
}

function assertRegistrationShape(
  artifact: GenerationArtifactView,
  registration: GeneratedRegistrationView,
  expected: ArtifactExpectation,
): void {
  assert.deepEqual(Object.keys(registration).sort(), ['assetId', 'assetName', 'index', 'version'])
  assert.equal(registration.index, artifact.index)
  assert.equal(registration.assetName, expected.assetName)
  const version = registration.version
  assert.deepEqual(Object.keys(version).sort(), [
    'byteSize',
    'contentType',
    'createdAt',
    'fileName',
    'sha256',
    'versionId',
    'versionNumber',
  ])
  assert.deepEqual(
    {
      versionId: version.versionId,
      sha256: version.sha256,
      byteSize: version.byteSize,
      contentType: version.contentType,
      fileName: version.fileName,
      versionNumber: version.versionNumber,
    },
    {
      versionId: artifact.platformVersionId,
      sha256: artifact.digest,
      byteSize: artifact.byteSize,
      contentType: artifact.mediaType,
      fileName: `generated-${artifact.platformVersionId}.${expected.fileExtension}`,
      versionNumber: 1,
    },
  )
  assert.ok(!Number.isNaN(Date.parse(version.createdAt)))
}

async function assertRegistrationRows(
  fixture: GenerationFixture,
  artifact: GenerationArtifactView,
  registration: GeneratedRegistrationView,
  expected: ArtifactExpectation,
): Promise<void> {
  const asset = await readGeneratedAsset(fixture.assets, registration.assetId)
  assert.ok(asset)
  assert.deepEqual(
    {
      projectId: asset.projectId,
      workspaceId: asset.workspaceId,
      ownerNamespace: asset.ownerNamespace,
      category: asset.category,
      purpose: asset.purpose,
      status: asset.status,
      name: asset.name,
    },
    {
      projectId: expected.projectId,
      workspaceId: fixture.sc.group.workspaceId,
      ownerNamespace: fixture.ns,
      category: expected.category,
      purpose: 'output',
      status: 'active',
      name: expected.assetName,
    },
  )
  const link = await readGeneratedVersionLink(fixture.assets, artifact.platformVersionId)
  assert.ok(link)
  assert.equal(asset.currentVersionLinkId, link.id)
  assert.deepEqual(
    {
      assetId: link.assetId,
      workspaceId: link.workspaceId,
      ownerNamespace: link.ownerNamespace,
      platformUploadId: link.platformUploadId,
      sha256: link.sha256,
      byteSize: Number(link.byteSize),
      contentType: link.contentType,
      fileName: link.fileName,
      versionNumber: link.versionNumber,
    },
    {
      assetId: registration.assetId,
      workspaceId: fixture.sc.group.workspaceId,
      ownerNamespace: fixture.ns,
      platformUploadId: null,
      sha256: artifact.digest,
      byteSize: artifact.byteSize,
      contentType: artifact.mediaType,
      fileName: `generated-${artifact.platformVersionId}.${expected.fileExtension}`,
      versionNumber: 1,
    },
  )
}

function assertArtifactHold(
  fixture: GenerationFixture,
  artifact: GenerationArtifactView,
  registration: GeneratedRegistrationView,
): void {
  const holds = holdRequests(fixture, artifact.platformVersionId)
  assert.equal(holds.length, 1, `素材 ${artifact.platformVersionId} 应登记一次存储占用`)
  const hold = holds[0]
  assert.deepEqual(hold?.body, { holderId: `asset:${registration.assetId}` })
  assert.equal(hold?.claims?.ownerNamespace, fixture.ns)
  assert.equal(hold?.claims?.actorId, fixture.ownerId)
  assert.ok(hold?.claims?.scope.split(/\s+/u).includes('storage.write'))
  assert.deepEqual(releaseHoldRequests(fixture, artifact.platformVersionId), [])
}

export async function assertRegisteredArtifact(
  fixture: GenerationFixture,
  artifact: GenerationArtifactView,
  registration: GeneratedRegistrationView,
  expected: ArtifactExpectation,
): Promise<void> {
  assertRegistrationShape(artifact, registration, expected)
  await assertRegistrationRows(fixture, artifact, registration, expected)
  assertArtifactHold(fixture, artifact, registration)
}

export async function projectAssetCount(fixture: GenerationFixture, projectId: string): Promise<number> {
  return countProjectAssets(fixture.assets, projectId)
}

export function heldRequestCount(fixture: GenerationFixture): number {
  return fixture.harness.simulator.requests.filter(
    (record) => record.path.endsWith('/holds') || record.path.includes('/holds/'),
  ).length
}
