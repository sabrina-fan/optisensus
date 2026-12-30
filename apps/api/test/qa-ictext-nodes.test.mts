import { confirmFlowVideo } from './support/qa-flow-video.mts'
import { openingIdFor } from './support/permissions-http-flow.mts'
import { synthesisApi, synthesisOf } from './support/mp-006-test-support.mts'
import assert from 'node:assert/strict'
import { test } from 'node:test'
import { planNode } from '../../web/app/ic-001/canvas/canvas-node-plan.ts'
import { nodeRequest } from '../../web/app/ic-001/canvas/canvas-node-request.ts'
import type { CanvasNode } from '../../web/lib/canvas-archive-types.ts'
import * as flow from './support/mp-005-generation-flow.mts'
import { modelRequests, modelSubmitBody } from './support/script-video-http-model-helpers.mts'
import { seedLProfile } from './support/mp-005-l-fixtures.mts'
import { configureTestModelBudget } from './support/model-budget-test-api.mts'

// 7db82413 canvas-client-page.tsx:3371, canvas-node-generation.ts:36–133,212。
// 以公开节点请求构造器驱动真实业务 HTTP 入口，在中台替身处核对。
function node(id: string, type: string, metadata: CanvasNode['metadata']): CanvasNode {
  return { id, type, title: id, position: { x: 0, y: 0 }, width: 160, height: 160, ports: [], metadata }
}
function request(
  target: CanvasNode,
  inputs: CanvasNode[],
  profileKey: string,
  modelId = 'synthetic',
  configVersion = 1,
) {
  const edges = inputs.map(({ id }, i) => ({
    id,
    fromNodeId: id,
    toNodeId: target.id,
    fromPortId: 'out',
    toPortId: 'in',
    referenceOrder: i + 1,
  }))
  const plan = planNode({ nodes: [target, ...inputs], edges }, target.id)
  return {
    ...nodeRequest(plan, target.metadata, { profileKey, modelId, configVersion }),
    idempotencyKey: 'ic-text-' + target.id,
  }
}
const a = node('a', 'text', { content: '甲\n"再来"\\再来！' })
const b = node('b', 'text', { content: '  乙  尾。' })
const x = node('x', 'image', {
  assetReference: { assetId: flow.GEN_IMAGE_OWNER, versionId: flow.GEN_IMAGE_OWNER_VERSION },
})
const y = node('y', 'image', {
  assetReference: { assetId: flow.GEN_IMAGE_SECOND, versionId: flow.GEN_IMAGE_SECOND_VERSION },
})
const first = { assetVersionId: flow.GEN_IMAGE_OWNER_VERSION, digest: '1'.repeat(64), mediaType: 'image/png' }
const last = {
  assetVersionId: flow.GEN_IMAGE_SECOND_VERSION,
  digest: '3'.repeat(64),
  mediaType: 'image/jpeg',
}

test('IC-003 文本修改和排除上游的完整单轮请求到达模型边界', async (t) => {
  const fx = await flow.startGenerationFixture()
  t.after(() => fx.close())
  const { harness: h, sc, ns } = fx
  seedLProfile(h.simulator, ns, { profileKey: 'ic-copy', modelId: 'ic-copy', parameters: {} })
  await configureTestModelBudget(h.base, sc.group.account, {
    entitlementId: openingIdFor(sc.group.namespace),
    workspaceId: sc.group.workspaceId,
    workbench: 'ic',
    operation: 'text.generate',
    model: 'ic-copy',
  })
  for (const [excludeUpstreamText, content] of [
    [
      false,
      '请根据要求修改以下文本。\n\n原文：\n旧文。\n\n修改要求：\n再写\n一次\n\n甲\n"再来"\\再来！\n\n  乙  尾。',
    ],
    [true, '请根据要求修改以下文本。\n\n原文：\n旧文。\n\n修改要求：\n再写\n一次'],
  ] as const) {
    const target = node(excludeUpstreamText ? 'solo' : 'edit', 'text', {
      content: ' 旧文。 ',
      prompt: '再写\n一次',
      excludeUpstreamText,
    })
    const body = request(target, [a, b], 'ic-copy')
    const start = modelRequests(h.simulator).length
    const response = await h.api(sc, '/invocations', { method: 'POST', body })
    assert.equal(response.status, 202)
    const calls = modelRequests(h.simulator).slice(start)
    assert.equal(calls.length, 1)
    const sent = modelSubmitBody(calls[0]!)
    assert.equal(sent.profileKey, 'ic-copy')
    assert.equal(sent.purpose, 'text.generate')
    assert.deepEqual(sent.parameters, {})
    assert.deepEqual(sent.input, { messages: [{ role: 'user', content }] })
  }
})

async function mediaNodeRequest(fx: flow.GenerationFixture, kind: 'image' | 'video') {
  const sim = fx.harness.simulator
  const image = kind === 'image'
  const profileKey = kind + '-default'
  const configVersion = sim.publish(fx.ns, profileKey, {
    ...(!image && {
      capabilities: ['generation.video', 'generation.role.first_frame', 'generation.role.last_frame'],
    }),
    parameters: {
      prompt: { type: 'string', required: true },
      ...(image
        ? {}
        : {
            duration: { type: 'integer' },
            generateAudio: { type: 'boolean' },
            aspectRatio: { type: 'enum', enum: ['16:9'] },
          }),
    },
  })
  const target = node(kind, 'config', {
    generationMode: kind,
    aspectRatio: '16:9',
    composerContent: '  @[node:y] → @[node:x]，@[node:b]与@[node:b]  ',
    ...(image ? {} : { firstFrameNodeId: 'x', lastFrameNodeId: 'y', seconds: '6', generateAudio: false }),
  })
  const modelId = image ? 'vendor-l-image-v1' : 'vendor-l-video-v1'
  const draft = request(target, [x, y, b], profileKey, modelId, configVersion)
  const body = image ? draft : await confirmFlowVideo(fx, draft, { profileKey, modelId, configVersion })
  return { body, profileKey, modelId, configVersion }
}

test('IC-003 两图逆序引用、重复文本块及视频首尾帧逐字到达出口并单次归档', async (t) => {
  const fx = await flow.startGenerationFixture()
  t.after(() => fx.close())
  const sim = fx.harness.simulator
  for (const kind of ['image', 'video'] as const) {
    const image = kind === 'image'
    const { body, profileKey, modelId, configVersion } = await mediaNodeRequest(fx, kind)
    const send = () => flow.postGeneration(fx, fx.projectA.id, body)
    const start = modelRequests(sim).length
    const result = flow.generationResponseOf(await send(), 202)
    assert.equal(result.registered.length, 1)
    const calls = modelRequests(sim).slice(start)
    assert.equal(calls.length, 1)
    const sent = modelSubmitBody(calls[0]!)
    assert.equal(sent.profileKey, profileKey)
    if (!image) assert.deepEqual(sent.expectedModel, { modelId, configVersion })
    assert.equal(sent.purpose, 'media.generate')
    assert.deepEqual(
      sent.parameters,
      image
        ? { prompt: '图片2 → 图片1，【文本1】与【文本1】\n\n【文本1】\n  乙  尾。' }
        : {
            prompt: '尾帧 → 首帧，【文本1】与【文本1】\n\n【文本1】\n  乙  尾。',
            duration: 6,
            generateAudio: false,
          },
    )
    assert.deepEqual(sent.input, {
      generation: {
        kind,
        aspectRatio: '16:9',
        count: 1,
        references: [
          { role: image ? 'reference' : 'first_frame', sample: first },
          { role: image ? 'reference' : 'last_frame', sample: last },
        ],
      },
    })
    assert.deepEqual(flow.generationResponseOf(await send(), 200).registered, result.registered)
    if (!image) assert.equal(modelRequests(sim).length, start + 1)
  }
})

test('IC-003 语音节点保留繁简、停顿、重复句和末字，按原编号回读音频', async (t) => {
  const fx = await flow.startGenerationFixture()
  t.after(() => fx.close())
  const { sc, harness: h } = fx
  const audio = node('audio', 'audio', {
    prompt: ' 風，风。风。 ',
    audioVoice: 'authorized-voice-b',
    audioSpeed: 0.75,
  })
  const body = request(audio, [a, b], 'synthesis-default')
  const created = synthesisOf(await synthesisApi(h, sc, '', { method: 'POST', body }), 202)
  const expected = {
    text: '風，风。风。 \n\n甲\n"再来"\\再来！\n\n  乙  尾。',
    voice: 'authorized-voice-b',
    rate: 0.75,
  }
  assert.equal(created.text, expected.text)
  assert.equal(created.status, 'succeeded')
  assert.ok(created.audio?.versionId)
  assert.deepEqual(synthesisOf(await synthesisApi(h, sc, '/' + created.synthesisId), 200), created)
  const calls = h.simulator.requests.filter((r) => r.method === 'POST' && r.path === '/v1/speech/syntheses')
  assert.equal(calls.length, 1)
  const sent = modelSubmitBody(calls[0]!)
  assert.deepEqual(sent.model, {
    purpose: 'speech.synthesize',
    profileKey: 'synthesis-default',
    parameters: {},
  })
  assert.deepEqual(sent.synthesis, expected)
})
