import assert from 'node:assert/strict'
import { test } from 'node:test'
import {
  createTemplate,
  createCanvas,
  documentWithConfig,
  imageWorkflowsPath,
  runOf,
} from './support/ic-006-image-workflow-support.mts'
import { startModelHarness } from './support/mp-005-harness.mts'
import { seedLProfiles } from './support/mp-005-l-fixtures.mts'
import { modelRequests, modelSubmitBody } from './support/script-video-http-model-helpers.mts'

// 7db82413 creative-workflow-workspace.tsx:1872–1883 及 image.ts:539。
// 重复占位、字面负词、布尔值与空串必须贯穿模板绑定和逐图派单。
const snapshot = {
  schema: 'optisensus.image-workflow/v1',
  variables: [
    { key: 'scene.name', type: 'textarea' },
    { key: 'back-lit', type: 'boolean', defaultValue: 'true' },
    { key: 'fog', required: false, defaultValue: '雾' },
  ],
  promptTemplate: ' {{ scene.name }} / {{scene.name}}\n逆光 {{back-lit}}，{{fog}} ',
  negativePrompt: '  水印 {{fog}} ',
  systemPrompt: '  暖色\n写实  ',
}
test('IC-006 动态模板到逐张出站，原样保留重复变量与字面负词，空串覆盖默认值', async (t) => {
  const h = await startModelHarness()
  t.after(() => h.close())
  const sc = await h.newScenario('ic')
  seedLProfiles(h.simulator, sc.group.namespace)
  h.simulator.publish(sc.group.namespace, 'image-default', {
    parameters: { prompt: { type: 'string', required: true } },
  })
  const project = await h.createProject(sc, '批量')
  const tpl = await createTemplate(h, sc, '重复变量', snapshot)
  const canvas = await createCanvas(
    h,
    sc,
    '节点',
    documentWithConfig({ profileKey: 'image-default', aspectRatio: '1:1', count: 2 }),
  )
  const post = (path: string, body: unknown) =>
    h.request(imageWorkflowsPath(sc, project.id) + path, {
      method: 'POST',
      cookie: sc.group.account.cookie,
      body,
    })
  const binding = await post('/bindings', {
    templateId: tpl.templateId,
    templateVersion: 1,
    canvasId: canvas.id,
    nodeId: 'config-node',
    expectedCanvasVersion: canvas.version,
  })
  assert.equal(binding.status, 201)
  const {
    binding: { bindingId },
  } = binding.body as { binding: { bindingId: string } }
  const items = [
    { variables: { 'scene.name': '$&\n岸' } },
    { variables: { 'scene.name': '雨', 'back-lit': 'false', fog: '' } },
  ]
  const send = () => post('/runs', { bindingId, idempotencyKey: 'ic-batch-edge', items })
  const run = runOf(await send(), 202)
  assert.equal(runOf(await send()).runId, run.runId)
  const first = '暖色\n写实\n\n$&\n岸 / $&\n岸\n逆光 开启，雾\n\n避免：水印 {{fog}}'
  const last = '暖色\n写实\n\n雨 / 雨\n逆光 关闭，\n\n避免：水印 {{fog}}'
  const calls = modelRequests(h.simulator).map(modelSubmitBody)
  assert.deepEqual(
    calls.map((r) => r.parameters),
    [first, first, last, last].map((prompt) => ({ prompt })),
  )
  assert.equal(new Set(calls.map((r) => r.idempotencyKey)).size, 4)
  for (const call of calls) {
    assert.equal(call.profileKey, 'image-default')
    assert.equal(call.purpose, 'media.generate')
    assert.deepEqual(call.input, {
      generation: { kind: 'image', references: [], aspectRatio: '1:1', count: 1 },
    })
  }
  assert.equal(run.items.length, 4)
  for (const item of run.items) assert.equal(item.result?.registered.length, 1)
})
