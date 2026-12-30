import { confirmFlowVideo } from './support/qa-flow-video.mts'
import { openingIdFor } from './support/permissions-http-flow.mts'
import assert from 'node:assert/strict'
import { test } from 'node:test'
import { nodeRequest } from '../../web/app/ic-001/canvas/canvas-node-request.ts'
import { planNode } from '../../web/app/ic-001/canvas/canvas-node-plan.ts'
import { parseCapabilitiesEnvelope } from '../../web/lib/model-settings-envelopes.ts'
import * as flow from './support/mp-005-generation-flow.mts'
import { projectModelsPath } from './support/mp-005-harness.mts'
import { seedLProfile } from './support/mp-005-l-fixtures.mts'
import { modelRequests, modelSubmitBody } from './support/script-video-http-model-helpers.mts'
import { configureTestModelBudget } from './support/model-budget-test-api.mts'

const timeout = { timeout: 120000 }
function config(metadata: Record<string, unknown>) {
  return {
    id: 'config',
    type: 'config',
    title: '合成',
    width: 120,
    height: 120,
    ports: [],
    metadata,
    position: { x: 0, y: 0 },
  }
}
async function published(fx: flow.GenerationFixture, purpose: string, key: string) {
  const response = await fx.harness.api(fx.sc, '/capabilities?purpose=' + purpose, { method: 'GET' })
  const profile = parseCapabilitiesEnvelope(response.body)?.find((p) => p.profileKey === key)
  assert.ok(profile?.available && profile.authorization.authorized)
  return profile
}
test('IC-003 文本系统词与两目标经业务入口逐单出站，同键重放只受理一次', timeout, async (t) => {
  const fx = await flow.startGenerationFixture()
  t.after(() => fx.close())
  const { harness: h, sc } = fx
  const key = 'node-text'
  seedLProfile(h.simulator, fx.ns, { profileKey: key, modelId: key, parameters: {} })
  await configureTestModelBudget(h.base, sc.group.account, {
    entitlementId: openingIdFor(sc.group.namespace),
    workspaceId: sc.group.workspaceId,
    workbench: 'ic',
    operation: 'text.generate',
    model: key,
  })
  const profile = await published(fx, 'text.generate', key)
  const target = config({ generationMode: 'text', count: 2 })
  const plan = planNode({ nodes: [target], edges: [] }, target.id, '  山风\n吹过。  ')
  const ids = new Set<string>()
  for (const i of [0, 1, 0]) {
    const body = {
      ...nodeRequest(plan, target.metadata, profile, '  限两行。\n保留标点！  '),
      idempotencyKey: 'node-text-' + i,
    }
    const start = modelRequests(h.simulator).length
    const response = await h.api(sc, '/invocations', { method: 'POST', body })
    assert.equal(response.status, ids.size === 2 ? 200 : 202)
    const { invocation } = response.body as { invocation: { invocationId: string; configVersion: number } }
    assert.equal(invocation.configVersion, profile.configVersion)
    ids.add(invocation.invocationId)
    const calls = modelRequests(h.simulator).slice(start)
    assert.equal(calls.length, 1)
    const sent = modelSubmitBody(calls[0]!)
    assert.deepEqual(sent.parameters, {})
    assert.deepEqual(sent.input, {
      messages: [
        { role: 'system', content: '限两行。\n保留标点！' },
        { role: 'user', content: '山风\n吹过。' },
      ],
    })
  }
  assert.equal(ids.size, 2)
})
test('IC-003 已发布视频枚举比例与时长经过预检、首帧版本解析和归档', timeout, async (t) => {
  const fx = await flow.startGenerationFixture()
  t.after(() => fx.close())
  const { harness: h, sc } = fx
  const { key, profile, target } = await videoFixture(fx)
  const assetId = flow.GEN_IMAGE_OWNER,
    versionId = flow.GEN_IMAGE_OWNER_VERSION
  const pic = { ...config({ assetReference: { assetId, versionId } }), id: 'pic', type: 'image' }
  const edges = [{ id: 'a', fromNodeId: 'pic', fromPortId: 'out', toNodeId: target.id, toPortId: 'in' }]
  const plan = planNode({ nodes: [pic, target], edges }, target.id, '  山风\n吹过。  ')
  const body = { ...nodeRequest(plan, target.metadata, profile), idempotencyKey: 'node-video' }
  const start = modelRequests(h.simulator).length
  const check = await h.request(projectModelsPath(sc, fx.projectA.id, '/generate/preflight'), {
    method: 'POST',
    cookie: sc.group.account.cookie,
    body,
  })
  assert.equal(check.status, 200)
  const parameters = {
    prompt: '山风\n吹过。',
    duration: '6',
    aspectRatio: '9:16',
    generateAudio: true,
    watermark: false,
  }
  assert.deepEqual((check.body as { preflight: unknown }).preflight, {
    profileKey: key,
    configVersion: profile.configVersion,
    kind: 'video',
    count: 1,
    aspectRatio: '9:16',
    parameters,
    references: [{ role: 'first_frame', assetId, versionId, mediaType: 'image/png' }],
  })
  assert.equal(modelRequests(h.simulator).length, start)
  const confirmed = await confirmFlowVideo(fx, body, profile)
  const response = flow.generationResponseOf(await flow.postGeneration(fx, fx.projectA.id, confirmed), 202)
  assert.equal(response.registered.length, 1)
  const calls = modelRequests(h.simulator).slice(start)
  assert.equal(calls.length, 1)
  const sent = modelSubmitBody(calls[0]!)
  assert.deepEqual(sent.expectedModel, confirmed.expectedModel)
  assert.deepEqual(sent.parameters, parameters)
  assert.deepEqual(sent.input, {
    generation: {
      kind: 'video',
      count: 1,
      aspectRatio: '9:16',
      references: [
        {
          role: 'first_frame',
          sample: { assetVersionId: versionId, digest: '1'.repeat(64), mediaType: 'image/png' },
        },
      ],
    },
  })
})

async function videoFixture(fx: flow.GenerationFixture) {
  const key = 'video-default'
  fx.harness.simulator.publish(fx.ns, key, {
    capabilities: ['generation.video', 'generation.role.first_frame'],
    parameters: {
      prompt: { type: 'string', required: true },
      duration: { type: 'enum', enum: ['6', '10'] },
      aspectRatio: { type: 'enum', enum: ['16:9', '9:16'], default: '16:9' },
      generateAudio: { type: 'boolean' },
      watermark: { type: 'boolean' },
    },
  })
  const profile = await published(fx, 'media.generate', key)
  const target = config({
    generationMode: 'video',
    seconds: '6',
    size: '9:16',
    firstFrameNodeId: 'pic',
    generateAudio: 'true',
    watermark: 'false',
  })

  return { key, profile, target }
}
