import { expect } from '@playwright/test'
import { canvas, image, video } from '../lib/business-api/ic.ts'
import {
  archive,
  denied,
  edge,
  invocation,
  models,
  node,
  ok,
  project,
  target,
  test,
  time,
} from './business-ic-canvas-offline.mts'

const path = models + '/generate'
const mask = { assetId: 'mask', versionId: 'blue-v2', name: '蓝色标记', contentType: 'image/png' }
const snapshot = {
  profileKey: 'studio',
  modelId: 'local',
  configVersion: 2,
  prompt: '只将蓝色高亮区域改成雪山',
  aspectRatio: '16:9',
  count: 1,
  references: [mask],
}
const edit = { projectId: target.projectId, taskId: 'target', idempotencyKey: 'idem_mask', snapshot }
const pending = { invocation, generation: null, registered: [], replayed: false }

function completed(kind: 'image' | 'video', invocationId = 'order-1') {
  const mediaType = kind === 'image' ? 'image/png' : 'video/mp4'
  const digest = 'c'.repeat(64)
  const artifact = {
    index: 0,
    platformVersionId: 'output-v1',
    digest,
    mediaType,
    byteSize: 500,
    width: 1024,
    height: 576,
  }
  const generation = { kind, artifacts: [artifact] }
  const version = {
    versionId: 'output-v1',
    sha256: digest,
    byteSize: 500,
    contentType: mediaType,
    fileName: kind === 'image' ? 'snow.png' : 'snow.mp4',
    versionNumber: 1,
    createdAt: time,
  }
  return ok({
    invocation: { ...invocation, invocationId, status: 'succeeded', output: generation, completedAt: time },
    generation,
    registered: [{ index: 0, assetId: 'snow', assetName: '雪山', version }],
  })
}

test('IC-003 画布蒙版编辑提交固定模型和标记图，原单取回只读归档，拒绝串单', async ({ http }) => {
  const submit = () => image.submitImageGeneration({ ...target, ...edit })
  const expected = [
    [
      'POST',
      path,
      {
        purpose: 'media.generate',
        profileKey: 'studio',
        expectedModel: { modelId: 'local', configVersion: 2 },
        idempotencyKey: 'idem_mask',
        parameters: { prompt: '只将蓝色高亮区域改成雪山' },
        kind: 'image',
        references: [{ role: 'reference', assetId: 'mask', versionId: 'blue-v2' }],
        aspectRatio: '16:9',
        count: 1,
      },
    ],
  ]
  http.reply = () => ok(pending)
  const { task } = await submit()
  expect(task).toMatchObject({ id: 'target', status: 'pending', invocationId: 'order-1', registered: [] })
  expect(http.calls.splice(0)).toEqual(expected)
  const collect = () => image.collectImageGeneration({ ...target, task })
  const query = [['GET', path + '/order-1?kind=image&count=1']]
  http.reply = () => completed('image')
  expect(await collect()).toMatchObject({
    ok: true,
    task: {
      id: 'target',
      status: 'succeeded',
      invocationId: 'order-1',
      registered: [{ assetId: 'snow', versionId: 'output-v1' }],
    },
  })
  expect(http.calls.splice(0)).toEqual(query)
  http.reply = () => completed('image', 'other')
  expect(await collect()).toMatchObject({
    ok: false,
    kind: 'uncertain',
    error: { code: 'IMAGE_RESPONSE_INVALID' },
  })
  expect(http.calls.splice(0)).toEqual(query)
  http.reply = denied
  expect(await submit()).toMatchObject({ task: { status: 'failed', error: { code: 'FORBIDDEN' } } })
  expect(http.calls).toEqual(expected)
})

test('IC-003 回查视频节点结果只取原单，拒绝或单号不符不重新生成', async ({ http }) => {
  const collect = () => video.collectVideoGeneration(target.workspaceId, target.projectId, 'order-1')
  const expected = [['POST', path + '/video/collect', { invocationId: 'order-1' }]]
  http.reply = () => completed('video')
  expect(await collect()).toMatchObject({
    invocation: { invocationId: 'order-1', status: 'succeeded' },
    registered: [{ assetId: 'snow', version: { versionId: 'output-v1', contentType: 'video/mp4' } }],
  })
  expect(http.calls.splice(0)).toEqual(expected)
  http.reply = () => completed('video', 'other')
  await expect(collect()).rejects.toMatchObject({ code: 'VIDEO_RESPONSE_INVALID' })
  expect(http.calls.splice(0)).toEqual(expected)
  http.reply = denied
  await expect(collect()).rejects.toMatchObject({ code: 'FORBIDDEN' })
  expect(http.calls).toEqual(expected)
})

const child = {
  ...node,
  id: 'target',
  title: '雪山',
  position: { x: 336, y: 0 },
  ports: [{ id: 'in', direction: 'input', mediaType: 'image' }, ...node.ports],
  metadata: { status: 'loading', imageEdit: edit, prompt: snapshot.prompt, aspectRatio: '16:9' },
}
const promptNode = { ...node, metadata: { ...node.metadata, prompt: '晨雾中的雪山' } }
const saves: [string, Parameters<typeof canvas.saveCanvasDocument>[3]][] = [
  ['持久化蒙版编辑子节点', { ...project.document, nodes: [node, child], edges: [edge] }],
  ['保存节点提示词', { ...project.document, nodes: [promptNode] }],
]
for (const [operation, document] of saves) {
  test('IC-003 ' + operation + ' 带原版本写入，冲突不重试覆盖', async ({ http }) => {
    const save = () => canvas.saveCanvasDocument(target.workspaceId, project.id, 3, structuredClone(document))
    const expected = [['PUT', archive + '/document', { expectedVersion: 3, document }]]
    http.reply = () => ok({ canvas: { ...project, version: 4, document } })
    expect(await save()).toMatchObject({ ok: true, value: { id: 'c+1', version: 4, document } })
    expect(http.calls.splice(0)).toEqual(expected)
    http.reply = () =>
      Response.json({ code: 'CANVAS_VERSION_CONFLICT', message: '画布已更新' }, { status: 412 })
    expect(await save()).toMatchObject({ ok: false, error: { status: 412, code: 'CANVAS_VERSION_CONFLICT' } })
    expect(http.calls).toEqual(expected)
  })
}
