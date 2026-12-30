import { speechLookup } from './support/ic-node-speech.mts'
import assert from 'node:assert/strict'
import { test } from 'node:test'
import { createEmptyCanvasDocument } from '../src/canvas/document.ts'
import type { CanvasNode } from '../src/canvas/types.ts'

const source: CanvasNode = {
  id: 'source',
  type: 'config',
  title: '生成',
  width: 250,
  height: 160,
  position: { x: 0, y: 0 },
  metadata: { count: 2 },
  ports: [{ direction: 'output', mediaType: 'any', id: 'out' }],
}

async function mediaOrder(
  h: import('./support/mp-005-harness.mts').ModelHarness,
  sc: import('./support/mp-005-harness.mts').ModelScenario,
  projectId: string,
  kind: 'video' | 'audio' | 'image',
) {
  const cookie = sc.group.account.cookie
  const base = '/v1/workbench/workspaces/' + sc.group.workspaceId + '/workbenches/ic/canvases'
  const document = createEmptyCanvasDocument()
  document.nodes.push({ ...source, metadata: { generationMode: kind, prompt: '晨光' } })
  const created = await h.request(base, { method: 'POST', cookie, body: { name: '晨光', document } })
  assert.equal(created.status, 201, created.text)
  const { canvas } = created.body as { canvas: { id: string; version: number } }
  const path = base + '/' + canvas.id
  const post = (body: unknown) => h.request(path + '/node-orders', { method: 'POST', cookie, body })
  return {
    get version() {
      return canvas.version
    },
    async reserve(parameters: unknown) {
      const response = await post({
        action: 'reserve',
        kind,
        projectId,
        nodeId: source.id,
        sourceVersion: canvas.version,
        parameters,
        prompt: '晨光',
      })
      assert.equal(response.status, 200, response.text)
    },
    async reopen() {
      const reply = await post({ action: 'resume' })
      assert.equal(reply.status, 200, reply.text)
      assert.deepEqual((reply.body as { errors: string[] }).errors, [], reply.text)
      const saved = await h.request(path, { cookie, method: 'GET' })
      const opened = (saved.body as { canvas: { version: number; document: typeof document } }).canvas
      canvas.version = opened.version
      return opened.document
    },
  }
}

test('IC-NODE-WRITEBACK 视频按原始两份输出顺序重开，保留任务和固定版本', { timeout: 130000 }, async (t) => {
  const flow = await import('./support/mp-005-generation-flow.mts')
  const { seedLProfile } = await import('./support/mp-005-l-fixtures.mts')
  const { projectModelsPath } = await import('./support/mp-005-harness.mts')
  const { fundVideo, videoPrice } = await import('./support/ic-video-price.mts')
  const { VIDEO_GENERATION: g } = await import('./ic-008-video-fixture.mts')
  const fx = await flow.startGenerationFixture()
  t.after(() => fx.close())
  const { harness: h, sc, projectA } = fx
  const modelId = 'vendor-l-video-v1'
  const profileKey = 'video-default'
  seedLProfile(h.simulator, fx.ns, {
    profileKey,
    modelId,
    purpose: 'media.generate',
    generation: g,
    capabilities: [
      'generation.video',
      'generation.max_count.' + g.maxCount,
      'generation.max_references.' + g.maxReferences,
      ...g.referenceRoles.map((role) => 'generation.role.' + role),
    ],
    parameters: { aspectRatio: { type: 'enum', enum: g.aspectRatios } },
  })
  videoPrice(h.simulator, profileKey, true)
  await fundVideo(h.base, sc.group, modelId)
  const scene = await mediaOrder(h, sc, projectA.id, 'video')
  const body = flow.generationBody('node-video-restart', {
    kind: 'video',
    profileKey,
    count: 2,
    aspectRatio: '16:9',
    expectedModel: { modelId, configVersion: 1 },
  })
  const quote = await h.request(projectModelsPath(sc, projectA.id, '/generate/video/quote'), {
    method: 'POST',
    cookie: sc.group.account.cookie,
    body,
  })
  assert.equal(quote.status, 200, quote.text)
  const { confirmation } = (quote.body as { quote: { confirmation: string } }).quote
  await scene.reserve(body)
  const result = flow.generationResponseOf(
    await flow.postGeneration(fx, projectA.id, { ...body, confirmation }),
    202,
  )
  await h.restart()
  const before = scene.version
  const saved = await scene.reopen()
  assert.equal(scene.version, before + 1)
  assert.equal(saved.edges.length, 2)
  assert.deepEqual(
    saved.nodes.slice(1).map((n) => (n.metadata.assetReference as { versionId: string }).versionId),
    result.registered.map((r) => r.version.versionId),
  )
  assert.deepEqual(await scene.reopen(), saved)
  assert.equal(scene.version, before + 1)
})

test('IC-NODE-WRITEBACK 合成语音丢失回执，重开只查询一次并绑定固定版本', { timeout: 130000 }, async (t) => {
  const { startModelHarness } = await import('./support/mp-005-harness.mts')
  const { synthesisBody, synthesisApi, synthesisOf } = await import('./support/mp-006-test-support.mts')
  const h = await startModelHarness()
  t.after(() => h.close())
  const proxy = await speechLookup(h.simulator.url)
  t.after(() => proxy.server[Symbol.asyncDispose]())
  h.setEnv({ TC_PLATFORM_BASE_URL: proxy.url })
  await h.restart()
  const sc = await h.newScenario('ic')
  const project = await h.createProject(sc, '合成音频')
  const scene = await mediaOrder(h, sc, project.id, 'audio')
  const body = synthesisBody('node-speech-reopen', { text: '晨光', rate: 1.25 })
  await scene.reserve(body)
  const result = synthesisOf(await synthesisApi(h, sc, '', { method: 'POST', body }), 202)
  await h.restart()
  const saved = await scene.reopen()
  assert.equal(saved.nodes.length, 2)
  assert.partialDeepStrictEqual(saved.nodes[1], {
    type: 'audio',
    metadata: {
      generationInvocationId: result.synthesisId,
      assetReference: { versionId: result.audio?.versionId },
    },
  })
  assert.deepEqual(await scene.reopen(), saved)
  assert.deepEqual(proxy.calls, ['POST /v1/speech/syntheses', 'POST /v1/speech/syntheses/lookup'])
})

test(
  'IC-NODE-WRITEBACK 分张成功和失败混合，单独重试保留旧版本且重开不重复派单',
  { timeout: 120000 },
  async (t) => {
    const flow = await import('./support/mp-005-generation-flow.mts')
    const fx = await flow.startGenerationFixture()
    t.after(() => fx.close())
    const scene = await mediaOrder(fx.harness, fx.sc, fx.projectA.id, 'image')
    const send = async (key: string, fail: boolean) => {
      const profileKey = fail ? 'generation-text' : 'image-default'
      const modelId = fail ? 'vendor-l-generation-text-v1' : 'vendor-l-image-v1'
      const parameters = flow.generationBody(key, {
        profileKey,
        count: 1,
        aspectRatio: '16:9',
        expectedModel: { modelId, configVersion: 1 },
      })
      await scene.reserve(parameters)
      return flow.generationResponseOf(await flow.postGeneration(fx, fx.projectA.id, parameters), 202)
    }
    const first = await send('node-split-1', false)
    const failed = await send('node-split-2', true)
    assert.equal(failed.invocation.status, 'failed')
    const operations = fx.harness.simulator.operations.length
    const saved = await scene.reopen()
    assert.equal(saved.nodes.length, 2)
    assert.equal(saved.nodes[1]?.metadata.generationInvocationId, first.invocation.invocationId)
    assert.equal(fx.harness.simulator.operations.length, operations)
    const retry = await send('node-split-retry-2', false)
    const updated = await scene.reopen()
    assert.equal(updated.nodes.length, 3)
    assert.deepEqual(updated.nodes.slice(0, 2), saved.nodes)
    assert.equal(updated.nodes[2]?.metadata.generationInvocationId, retry.invocation.invocationId)
    assert.deepEqual(await scene.reopen(), updated)
    assert.equal(fx.harness.simulator.operations.length, operations + 1)
  },
)
