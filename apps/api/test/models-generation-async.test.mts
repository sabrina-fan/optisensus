import assert from 'node:assert/strict'
import { after, before, test } from 'node:test'
import { projectForbiddenBody, roleForbiddenBody } from './support/permissions-http-flow.mts'
import * as flow from './support/mp-005-generation-flow.mts'
import * as gen from './support/mp-005-generation-asserts.mts'
import { assertApiError, assertNoInternalLeak } from './support/mp-005-test-support.mts'
import type { SimRequestRecord } from './support/mp-005-simulator-types.mts'

let fx: flow.GenerationFixture

const ref = flow.generationReference
const body = flow.generationBody

function submitRecords(records: SimRequestRecord[]): SimRequestRecord[] {
  return records.filter((record) => record.method === 'POST' && record.path === '/v1/models/invocations')
}

function lookupRecords(records: SimRequestRecord[]): SimRequestRecord[] {
  return records.filter(
    (record) => record.method === 'GET' && record.path === '/v1/models/invocations/lookup',
  )
}

async function submitPending(): Promise<{
  readonly response: flow.GenerationResponse
  readonly assetsBefore: number
  readonly operationsBefore: number
}> {
  const assetsBefore = await gen.projectAssetCount(fx, fx.projectA.id)
  const operationsBefore = fx.harness.simulator.operations.length
  const request = body('gen-async-1', {
    profileKey: 'image-async',
    references: [ref('reference', flow.GEN_IMAGE_OWNER, flow.GEN_IMAGE_OWNER_VERSION)],
    aspectRatio: '16:9',
  })
  const response = flow.generationResponseOf(await flow.postGeneration(fx, fx.projectA.id, request), 202)
  assert.equal(response.replayed, false)
  assert.equal(response.generation, null)
  assert.deepEqual(response.registered, [])
  assert.equal(response.invocation.status, 'pending')
  assert.equal(response.invocation.output, null)
  assert.equal(response.invocation.usage, null)
  assert.equal(response.invocation.error, null)
  assert.equal(response.invocation.completedAt, null)
  assert.equal(await gen.projectAssetCount(fx, fx.projectA.id), assetsBefore)
  assert.equal(fx.harness.simulator.operations.length, operationsBefore + 1)
  return { response, assetsBefore, operationsBefore }
}

async function collectAndVerify(
  invocationId: string,
  assetsBefore: number,
): Promise<flow.GenerationResponse> {
  const requestsBefore = fx.harness.simulator.requests.length
  const collected = flow.generationResponseOf(
    await flow.collectGeneration(fx, fx.projectA.id, invocationId),
    200,
  )
  assert.equal(collected.invocation.status, 'succeeded')
  assert.ok(collected.generation)
  assert.equal(collected.generation.kind, 'image')
  assert.equal(collected.generation.artifacts.length, 1)
  const [artifact, registration] = gen.artifactAndRegistration(collected, 0)
  await gen.assertRegisteredArtifact(fx, artifact, registration, {
    projectId: fx.projectA.id,
    category: 'image',
    assetName: '生成图片 1',
    fileExtension: 'png',
  })
  const lookupOperation = fx.harness.simulator.operations.at(-1)
  assert.equal(lookupOperation?.kind, 'lookup')
  assert.equal(lookupOperation?.outcome, 'succeeded')
  const getRecord = fx.harness.simulator.requests
    .slice(requestsBefore)
    .find((record) => record.method === 'GET' && record.path === `/v1/models/invocations/${invocationId}`)
  assert.ok(getRecord)
  assert.equal(getRecord.headers?.namespace, fx.ns)
  assert.equal(getRecord.headers?.actorId, fx.ownerId)
  assert.ok(getRecord.claims?.scope.split(/\s+/u).includes('model.execute'))
  assert.equal(await gen.projectAssetCount(fx, fx.projectA.id), assetsBefore + 1)
  return collected
}

async function assertCollectedReplay(
  invocationId: string,
  collected: flow.GenerationResponse,
  assetsBefore: number,
): Promise<void> {
  const operations = fx.harness.simulator.operations.length
  const holds = gen.heldRequestCount(fx)
  const again = flow.generationResponseOf(await flow.collectGeneration(fx, fx.projectA.id, invocationId), 200)
  assert.equal(again.invocation.status, 'succeeded')
  assert.deepEqual(again.generation, collected.generation)
  assert.deepEqual(again.registered, collected.registered)
  assert.equal(fx.harness.simulator.operations.length, operations)
  assert.equal(await gen.projectAssetCount(fx, fx.projectA.id), assetsBefore + 1)
  assert.equal(gen.heldRequestCount(fx), holds)
}

async function assertInvalidAsyncOutput(assetsBefore: number): Promise<void> {
  const invalid = flow.generationResponseOf(
    await flow.postGeneration(
      fx,
      fx.projectA.id,
      body('gen-async-invalid-1', {
        profileKey: 'generation-async-invalid',
        references: [ref('reference', flow.GEN_IMAGE_OWNER, flow.GEN_IMAGE_OWNER_VERSION)],
        aspectRatio: '1:1',
      }),
    ),
    202,
  )
  assert.equal(invalid.invocation.status, 'pending')
  assert.equal(invalid.generation, null)
  assert.deepEqual(invalid.registered, [])
  const invalidCollected = flow.generationResponseOf(
    await flow.collectGeneration(fx, fx.projectA.id, invalid.invocation.invocationId),
    200,
  )
  assert.equal(invalidCollected.invocation.status, 'failed')
  assert.deepEqual(invalidCollected.invocation.error, {
    code: 'MODEL_GENERATION_OUTPUT_INVALID',
    retryable: false,
  })
  assert.equal(invalidCollected.invocation.output, null)
  assert.deepEqual(invalidCollected.invocation.usage, flow.GENERATION_USAGE)
  assert.equal(invalidCollected.generation, null)
  assert.deepEqual(invalidCollected.registered, [])
  assert.equal(await gen.projectAssetCount(fx, fx.projectA.id), assetsBefore + 1)
}

async function assertGenerationAuth(): Promise<void> {
  const pending = flow.generationResponseOf(
    await flow.postGeneration(
      fx,
      fx.projectA.id,
      body('gen-auth-1', {
        profileKey: 'image-async',
        references: [ref('reference', flow.GEN_IMAGE_OWNER, flow.GEN_IMAGE_OWNER_VERSION)],
        aspectRatio: '9:16',
        count: 2,
      }),
    ),
    202,
  )
  const invocationId = pending.invocation.invocationId
  const viewer = await fx.harness.addViewer(fx.sc)
  const requestsBefore = fx.harness.simulator.requests.length
  const viewerPost = await flow.postGeneration(fx, fx.projectA.id, body('gen-auth-denied'), {
    cookie: viewer.cookie,
  })
  assert.equal(viewerPost.status, 403)
  assert.deepEqual(viewerPost.body, roleForbiddenBody)
  const viewerGet = await flow.collectGeneration(fx, fx.projectA.id, invocationId, {
    cookie: viewer.cookie,
  })
  assert.equal(viewerGet.status, 403)
  assert.deepEqual(viewerGet.body, roleForbiddenBody)
  const anonymous = await fx.harness.request(
    `/v1/workbench/workspaces/${fx.sc.group.workspaceId}/workbenches/${fx.sc.group.workbench}` +
      `/projects/${fx.projectA.id}/models/generate`,
    { method: 'POST', body: body('gen-auth-anon') },
  )
  assert.equal(anonymous.status, 401)
  assert.deepEqual(Object.keys(anonymous.body as object).sort(), ['code', 'message'])
  const foreign = await flow.postGeneration(fx, 'prj_missing_auth', body('gen-auth-foreign'))
  assert.equal(foreign.status, 403)
  assert.deepEqual(foreign.body, projectForbiddenBody)
  assert.equal(fx.harness.simulator.requests.length, requestsBefore)
}

function assertLookupRequest(lookup: SimRequestRecord | undefined, idempotencyKey: string): void {
  assert.ok(lookup)
  assert.equal(lookup.search, `?idempotencyKey=${idempotencyKey}`)
  assert.equal(lookup.body, undefined)
  assert.equal(lookup.headers?.namespace, fx.ns)
  assert.equal(lookup.headers?.actorId, fx.ownerId)
  assert.ok(lookup.claims?.scope.split(/\s+/u).includes('model.execute'))
  assert.equal(lookup.claims?.ownerNamespace, fx.ns)
  assert.equal(lookup.claims?.actorId, fx.ownerId)
}

async function submitWithLostResponse(
  request: Record<string, unknown>,
  assetsBefore: number,
): Promise<flow.GenerationResponse> {
  const operationsBefore = fx.harness.simulator.operations.length
  const requestsBefore = fx.harness.simulator.requests.length
  fx.harness.simulator.loseNextResponseAfterCommit()
  const raw = await flow.postGeneration(fx, fx.projectA.id, request)
  const response = flow.generationResponseOf(raw, 200)
  assert.equal(response.replayed, true)
  assert.equal(response.invocation.status, 'succeeded')
  assert.ok(response.generation)
  assert.equal(response.generation.artifacts.length, 1)
  const [artifact, registration] = gen.artifactAndRegistration(response, 0)
  await gen.assertRegisteredArtifact(fx, artifact, registration, {
    projectId: fx.projectA.id,
    category: 'image',
    assetName: '生成图片 1',
    fileExtension: 'png',
  })
  assert.equal(fx.harness.simulator.operations.length, operationsBefore + 1)
  assert.equal(await gen.projectAssetCount(fx, fx.projectA.id), assetsBefore + 1)
  const records = fx.harness.simulator.requests.slice(requestsBefore)
  assert.equal(submitRecords(records).length, 1)
  const lookups = lookupRecords(records)
  assert.equal(lookups.length, 1)
  assertLookupRequest(lookups[0], 'gen-lost-1')
  return response
}

async function assertLostReplay(
  request: Record<string, unknown>,
  response: flow.GenerationResponse,
  assetsBefore: number,
): Promise<void> {
  const requestsBefore = fx.harness.simulator.requests.length
  const operationsBefore = fx.harness.simulator.operations.length
  const holdsBefore = gen.heldRequestCount(fx)
  const replay = flow.generationResponseOf(await flow.postGeneration(fx, fx.projectA.id, request), 200)
  assert.equal(replay.replayed, true)
  assert.deepEqual(replay.registered, response.registered)
  assert.equal(fx.harness.simulator.operations.length, operationsBefore)
  assert.equal(await gen.projectAssetCount(fx, fx.projectA.id), assetsBefore + 1)
  assert.equal(gen.heldRequestCount(fx), holdsBefore)
  const records = fx.harness.simulator.requests.slice(requestsBefore)
  assert.equal(lookupRecords(records).length, 0)
}

async function assertMissingLookupNoResubmit(assetsBefore: number): Promise<void> {
  const missingBody = body('gen-missing-1', {
    profileKey: 'image-default',
    references: [ref('mask', flow.GEN_IMAGE_OWNER, flow.GEN_IMAGE_OWNER_VERSION)],
    aspectRatio: '1:1',
  })
  const requestsBefore = fx.harness.simulator.requests.length
  const operationsBefore = fx.harness.simulator.operations.length
  fx.harness.simulator.failNext(503, 'SYNTHETIC_UNAVAILABLE')
  const missing = await flow.postGeneration(fx, fx.projectA.id, missingBody)
  assertApiError(missing, 503, 'PLATFORM_UNAVAILABLE', '中台服务不可用，请稍后重试')
  assert.equal(fx.harness.simulator.operations.length, operationsBefore)
  assert.equal(await gen.projectAssetCount(fx, fx.projectA.id), assetsBefore + 1)
  const records = fx.harness.simulator.requests.slice(requestsBefore)
  assert.equal(submitRecords(records).length, 1)
  const lookups = lookupRecords(records)
  assert.equal(lookups.length, 1)
  assertLookupRequest(lookups[0], 'gen-missing-1')
  assertNoInternalLeak(missing, fx.ns)
}

before(async () => {
  fx = await flow.startGenerationFixture()
})

after(async () => {
  await fx?.close()
})

test('MP-005-I 异步生成先返回待查，再按单查询并幂等登记产物', async () => {
  const { response, assetsBefore, operationsBefore } = await submitPending()
  assert.equal(fx.harness.simulator.operations.length, operationsBefore + 1)
  const invocationId = response.invocation.invocationId
  const collected = await collectAndVerify(invocationId, assetsBefore)
  await assertCollectedReplay(invocationId, collected, assetsBefore)
  await assertInvalidAsyncOutput(assetsBefore)
})

test('MP-005-I 生成入口与收集入口校验项目权限、角色与登录态', async () => {
  await assertGenerationAuth()
})

test('MP-005-I 提交响应丢失后沿原幂等键查单而不重复提交，查无记录也不补交', async () => {
  const request = body('gen-lost-1', {
    references: [ref('reference', flow.GEN_IMAGE_OWNER, flow.GEN_IMAGE_OWNER_VERSION)],
    aspectRatio: '9:16',
  })
  const assetsBefore = await gen.projectAssetCount(fx, fx.projectA.id)
  const response = await submitWithLostResponse(request, assetsBefore)
  await assertLostReplay(request, response, assetsBefore)
  await assertMissingLookupNoResubmit(assetsBefore)
})
