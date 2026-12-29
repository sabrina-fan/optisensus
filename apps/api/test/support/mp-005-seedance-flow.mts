import { sha256 } from './mp-005-simulator-params.mts'
import { SIM005_VERSION } from './mp-005-simulator-types.mts'
import assert from 'node:assert/strict'
import * as flow from './mp-005-generation-flow.mts'
import * as gen from './mp-005-generation-asserts.mts'
import type { SimOperation, SimRequestRecord } from './mp-005-simulator-types.mts'

export type SegmentReference = {
  role: string
  assetId: string
  versionId: string
  realPerson?: boolean
  assetUri?: string
}

type SampleView = { assetVersionId: string; digest: string; mediaType: string }

export const SEGMENT_REFS: readonly SegmentReference[] = [
  {
    role: 'reference',
    assetId: flow.GEN_IMAGE_EXTERNAL,
    versionId: flow.GEN_IMAGE_EXTERNAL_VERSION,
    realPerson: true,
    assetUri: 'asset://seedance-segment-01',
  },
  {
    role: 'first_frame',
    assetId: flow.GEN_IMAGE_OWNER,
    versionId: flow.GEN_IMAGE_OWNER_VERSION,
  },
  {
    role: 'last_frame',
    assetId: flow.GEN_IMAGE_SECOND,
    versionId: flow.GEN_IMAGE_SECOND_VERSION,
  },
  {
    role: 'video_reference',
    assetId: flow.GEN_VIDEO,
    versionId: flow.GEN_VIDEO_VERSION,
  },
  {
    role: 'audio_reference',
    assetId: flow.GEN_AUDIO,
    versionId: flow.GEN_AUDIO_VERSION,
  },
]

const SAMPLES = new Map<string, SampleView>([
  [
    `${flow.GEN_IMAGE_EXTERNAL}|${flow.GEN_IMAGE_EXTERNAL_VERSION}`,
    { assetVersionId: flow.GEN_IMAGE_EXTERNAL_VERSION, digest: '2'.repeat(64), mediaType: 'image/webp' },
  ],
  [
    `${flow.GEN_IMAGE_OWNER}|${flow.GEN_IMAGE_OWNER_VERSION}`,
    { assetVersionId: flow.GEN_IMAGE_OWNER_VERSION, digest: '1'.repeat(64), mediaType: 'image/png' },
  ],
  [
    `${flow.GEN_IMAGE_SECOND}|${flow.GEN_IMAGE_SECOND_VERSION}`,
    { assetVersionId: flow.GEN_IMAGE_SECOND_VERSION, digest: '3'.repeat(64), mediaType: 'image/jpeg' },
  ],
  [
    `${flow.GEN_VIDEO}|${flow.GEN_VIDEO_VERSION}`,
    { assetVersionId: flow.GEN_VIDEO_VERSION, digest: '4'.repeat(64), mediaType: 'video/mp4' },
  ],
  [
    `${flow.GEN_AUDIO}|${flow.GEN_AUDIO_VERSION}`,
    { assetVersionId: flow.GEN_AUDIO_VERSION, digest: '5'.repeat(64), mediaType: 'audio/mpeg' },
  ],
])

export function seedanceRequest(
  idempotencyKey: string,
  overrides: Record<string, unknown> = {},
): Record<string, unknown> {
  return flow.generationBody(idempotencyKey, {
    profileKey: 'seedance-video',
    kind: 'video',
    aspectRatio: '9:16',
    resolution: '720p',
    references: SEGMENT_REFS.map((ref) =>
      ref.role.endsWith('_frame') ? { ...ref, role: 'reference' } : ref,
    ),
    parameters: { prompt: '合成分段视频', durationSec: 5 },
    ...overrides,
  })
}

function expectedReferences(references: readonly SegmentReference[]): Record<string, unknown>[] {
  return references.map(({ role, assetId, versionId, realPerson, assetUri }) => {
    const sample = SAMPLES.get(`${assetId}|${versionId}`)
    assert.ok(sample, `缺少合成样片 ${assetId}`)
    return {
      role,
      sample,
      ...(realPerson === undefined ? {} : { realPerson }),
      ...(assetUri === undefined ? {} : { assetUri }),
    }
  })
}

export async function submitSeedanceRequest(
  fx: flow.GenerationFixture,
  request: Record<string, unknown>,
): Promise<flow.GenerationResponse> {
  const requestsBefore = fx.harness.simulator.requests.length
  const response = flow.generationResponseOf(await flow.postGeneration(fx, fx.projectA.id, request), 202)
  const records = fx.harness.simulator.requests.slice(requestsBefore)
  const record = assertDispatch(records, String(request.idempotencyKey), 0)
  assert.partialDeepStrictEqual(record.body, {
    expectedModel: request.expectedModel,
  })
  gen.assertSubmitBody(record, fx, {
    profileKey: request.profileKey as string,
    idempotencyKey: request.idempotencyKey as string,
    parameters: request.parameters as Record<string, unknown>,
    generation: {
      kind: request.kind,
      references: expectedReferences(request.references as SegmentReference[]),
      aspectRatio: request.aspectRatio,
      ...(request.resolution === undefined ? {} : { resolution: request.resolution }),
      ...(request.count === undefined ? {} : { count: request.count }),
      ...(request.workflow === undefined ? {} : { workflow: request.workflow }),
    },
  })
  return response
}

export function assertSeedanceSucceededInvocation(
  invocation: flow.GenerationResponse['invocation'],
  expected: { profileKey: string; modelId: string; parameters: Record<string, unknown> },
): void {
  assert.deepEqual(
    {
      status: invocation.status,
      purpose: invocation.purpose,
      profileKey: invocation.profileKey,
      configVersion: invocation.configVersion,
      provider: invocation.provider,
      modelId: invocation.modelId,
      credentialAlias: invocation.credentialAlias,
      parameters: invocation.parameters,
      cancelRequested: invocation.cancelRequested,
      stream: invocation.stream,
      error: invocation.error,
      usage: invocation.usage,
    },
    {
      status: 'succeeded',
      purpose: 'media.generate',
      profileKey: expected.profileKey,
      configVersion: 1,
      provider: 'seedance',
      modelId: expected.modelId,
      credentialAlias: 'vendor-seedance',
      parameters: expected.parameters,
      cancelRequested: false,
      stream: null,
      error: null,
      usage: flow.GENERATION_USAGE,
    },
  )
  assert.match(invocation.providerRequestId ?? '', /^provider-\d+$/u)
  assert.ok(invocation.completedAt)
}

export function assertVideoArtifact(
  response: flow.GenerationResponse,
  size: { width: number; height: number; durationMs: number },
): { artifact: flow.GenerationArtifactView; registration: flow.GeneratedRegistrationView } {
  const output = gen.generatedOf(response)
  assert.equal(output.kind, 'video')
  assert.equal(output.artifacts.length, 1)
  const [artifact, registration] = gen.artifactAndRegistration(response, 0)
  assert.equal(artifact.index, 0)
  assert.equal(artifact.mediaType, 'video/mp4')
  assert.equal(artifact.width, size.width)
  assert.equal(artifact.height, size.height)
  assert.equal(artifact.durationMs, size.durationMs)
  assert.ok(artifact.byteSize >= 5000)
  assert.match(artifact.platformVersionId, /^av_sim_[0-9a-f]{24}$/u)
  assert.match(artifact.digest, /^[0-9a-f]{64}$/u)
  assert.deepEqual(response.invocation.output, output)
  return { artifact, registration }
}

export async function assertVideoRegistration(
  fx: flow.GenerationFixture,
  artifact: flow.GenerationArtifactView,
  registration: flow.GeneratedRegistrationView,
): Promise<void> {
  await gen.assertRegisteredArtifact(fx, artifact, registration, {
    projectId: fx.projectA.id,
    category: 'video',
    assetName: '生成视频 1',
    fileExtension: 'mp4',
  })
}

export function assertOperation(
  operation: SimOperation | undefined,
  expected: {
    kind: SimOperation['kind']
    modelId: string
    providerRequestId: string | null
    outcome: string
  },
): void {
  assert.deepEqual(
    {
      kind: operation?.kind,
      modelId: operation?.modelId,
      configVersion: operation?.configVersion,
      credentialAlias: operation?.credentialAlias,
      providerRequestId: operation?.providerRequestId,
      outcome: operation?.outcome,
    },
    {
      kind: expected.kind,
      modelId: expected.modelId,
      configVersion: 1,
      credentialAlias: 'vendor-seedance',
      providerRequestId: expected.providerRequestId,
      outcome: expected.outcome,
    },
  )
}

export async function assertSeedanceReplay(
  fx: flow.GenerationFixture,
  request: Record<string, unknown>,
  response: flow.GenerationResponse,
  assetsBefore: number,
): Promise<void> {
  const operations = fx.harness.simulator.operations.length
  const holds = gen.heldRequestCount(fx)
  const start = fx.harness.simulator.requests.length
  const replay = flow.generationResponseOf(await flow.postGeneration(fx, fx.projectA.id, request), 200)
  const records = fx.harness.simulator.requests.slice(start)
  assert.equal(submitRecords(records).length, 0)
  assert.deepEqual(
    lookupRecords(records).map((r) => r.search),
    ['?idempotencyKey=' + String(request.idempotencyKey)],
  )
  assert.equal(replay.replayed, true)
  assert.equal(replay.invocation.invocationId, response.invocation.invocationId)
  assert.equal(replay.invocation.providerRequestId, response.invocation.providerRequestId)
  assert.deepEqual(replay.generation, response.generation)
  assert.deepEqual(replay.registered, response.registered)
  assert.equal(fx.harness.simulator.operations.length, operations)
  assert.equal(await gen.projectAssetCount(fx, fx.projectA.id), assetsBefore + 1)
  assert.equal(gen.heldRequestCount(fx), holds)
}

export function submitRecords(records: readonly SimRequestRecord[]): SimRequestRecord[] {
  return records.filter((record) => record.method === 'POST' && record.path === '/v1/models/invocations')
}

function lookupRecords(records: readonly SimRequestRecord[]): SimRequestRecord[] {
  return records.filter(
    (record) => record.method === 'GET' && record.path === '/v1/models/invocations/lookup',
  )
}

export function unknownLookupBody(
  request: Record<string, unknown>,
  submitted: SimRequestRecord,
): Record<string, unknown> {
  const now = '2026-12-24T00:00:00.000Z'
  return {
    contractVersion: SIM005_VERSION,
    traceId: 'trace-seedance-unknown',
    invocation: {
      invocationId: 'inv-seedance-unknown',
      usageId: null,
      status: 'unknown',
      purpose: 'media.generate',
      profileKey: request.profileKey,
      configVersion: 1,
      provider: 'seedance',
      modelId: 'vendor-l-seedance-async-v1',
      credentialAlias: 'vendor-seedance',
      parameters: request.parameters,
      inputDigest: sha256((submitted.body as { input: unknown }).input),
      providerRequestId: 'provider-unknown-42',
      cancelRequested: false,
      output: null,
      error: { code: 'UPSTREAM_RESULT_UNKNOWN', retryable: false },
      usage: null,
      stream: null,
      createdAt: now,
      updatedAt: now,
      completedAt: null,
    },
  }
}

export function assertDispatch(records: readonly SimRequestRecord[], key: string, recoveries: number) {
  const submits = submitRecords(records)
  assert.equal(submits.length, 1)
  const [sent] = submits
  assert.ok(sent)
  assert.partialDeepStrictEqual(sent.body, { idempotencyKey: key, expectedPriceVersion: 'known-1' })
  const index = records.indexOf(sent)
  const search = '?idempotencyKey=' + key
  assert.deepEqual(
    lookupRecords(records.slice(0, index)).map((r) => r.search),
    [search],
  )
  assert.deepEqual(
    lookupRecords(records.slice(index + 1)).map((r) => r.search),
    Array.from({ length: recoveries }, () => search),
  )
  return sent
}
