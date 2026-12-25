import assert from 'node:assert/strict'
import { after, before, test } from 'node:test'
import { invalidInputBody } from './support/permissions-http-flow.mts'
import * as flow from './support/mp-005-generation-flow.mts'
import * as gen from './support/mp-005-generation-asserts.mts'
import { seedLProfile } from './support/mp-005-l-fixtures.mts'
import { assertApiError, assertNoInternalLeak } from './support/mp-005-test-support.mts'

let fx: flow.GenerationFixture

const SHORT_ASYNC_PROFILE = 'generation-short-async'
const SHORT_ASYNC_MODEL = 'vendor-l-generation-short-async-v1'

function generationPath(invocationId: string, search = ''): string {
  const { workspaceId, workbench } = fx.sc.group
  return (
    `/v1/workbench/workspaces/${workspaceId}/workbenches/${workbench}` +
    `/projects/${fx.projectA.id}/models/generate/${encodeURIComponent(invocationId)}${search}`
  )
}

function collectWithQuery(
  invocationId: string,
  search: string,
): Promise<Awaited<ReturnType<typeof fx.harness.request>>> {
  return fx.harness.request(generationPath(invocationId, search), {
    cookie: fx.sc.group.account.cookie,
  })
}

async function submitShortAsync(count: number): Promise<string> {
  const response = flow.generationResponseOf(
    await flow.postGeneration(
      fx,
      fx.projectA.id,
      flow.generationBody(`gen-collect-count-${count}`, {
        profileKey: SHORT_ASYNC_PROFILE,
        aspectRatio: '1:1',
        count,
      }),
    ),
    202,
  )
  assert.equal(response.invocation.status, 'pending')
  assert.equal(response.generation, null)
  assert.deepEqual(response.registered, [])
  return response.invocation.invocationId
}

before(async () => {
  fx = await flow.startGenerationFixture()
  seedLProfile(fx.harness.simulator, fx.ns, {
    profileKey: SHORT_ASYNC_PROFILE,
    modelId: SHORT_ASYNC_MODEL,
    purpose: 'media.generate',
    capabilities: ['generation.image'],
    parameters: {},
    generation: {
      kinds: ['image'],
      resolutions: [],
      aspectRatios: ['1:1', '16:9'],
      maxCount: 4,
      referenceRoles: ['reference', 'mask'],
      maxReferences: 3,
      workflows: [],
    },
  })
})

after(async () => {
  await fx?.close()
})

test('IC-007 异步收集按请求数量与类型核对实际产物后再归档', async () => {
  const assetsBefore = await gen.projectAssetCount(fx, fx.projectA.id)
  const holdsBefore = gen.heldRequestCount(fx)
  const invocationId = await submitShortAsync(2)

  const mismatch = await collectWithQuery(invocationId, '?kind=image&count=2')
  assertApiError(mismatch, 502, 'PLATFORM_RESPONSE_INVALID', '中台响应异常，请稍后重试')
  assertNoInternalLeak(mismatch, fx.ns)
  assert.equal(await gen.projectAssetCount(fx, fx.projectA.id), assetsBefore)
  assert.equal(gen.heldRequestCount(fx), holdsBefore)

  const wrongKind = await collectWithQuery(invocationId, '?kind=video&count=1')
  assertApiError(wrongKind, 502, 'PLATFORM_RESPONSE_INVALID', '中台响应异常，请稍后重试')
  assert.equal(await gen.projectAssetCount(fx, fx.projectA.id), assetsBefore)
  assert.equal(gen.heldRequestCount(fx), holdsBefore)

  const invalidQueries = [
    '?kind=image&count=0',
    '?kind=image&count=11',
    '?kind=image&count=1.5',
    '?kind=image',
    '?count=1',
    '?kind=image&count=1&extra=1',
  ]
  for (const search of invalidQueries) {
    const invalid = await collectWithQuery(invocationId, search)
    assert.equal(invalid.status, 400, `${search} ${invalid.text}`)
    assert.deepEqual(invalid.body, invalidInputBody)
  }
  assert.equal(await gen.projectAssetCount(fx, fx.projectA.id), assetsBefore)

  const matched = await collectWithQuery(invocationId, '?kind=image&count=1')
  assert.equal(matched.status, 200, matched.text)
  const body = flow.generationResponseOf(matched, 200)
  assert.equal(body.invocation.status, 'succeeded')
  assert.ok(body.generation)
  assert.equal(body.generation.kind, 'image')
  assert.equal(body.generation.artifacts.length, 1)
  assert.equal(body.registered.length, 1)
  const [artifact, registration] = gen.artifactAndRegistration(body, 0)
  await gen.assertRegisteredArtifact(fx, artifact, registration, {
    projectId: fx.projectA.id,
    category: 'image',
    assetName: '生成图片 1',
    fileExtension: 'png',
  })
  assert.equal(await gen.projectAssetCount(fx, fx.projectA.id), assetsBefore + 1)
  assert.equal(gen.heldRequestCount(fx), holdsBefore + 1)
})
