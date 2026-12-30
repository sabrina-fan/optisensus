import assert from 'node:assert/strict'
import type { ApiHttpTestEnvironment } from './api-http-test-env.mts'
import {
  createEditorGroup,
  editorStateOf,
  editorDetailOf,
  editorContext,
  initEditor,
  requestEditor,
  uploadEditorImage,
  uploadEditorVideo,
} from './editor-http-flow.mts'

async function prepareLayers(env: ApiHttpTestEnvironment) {
  const ctx = editorContext(env)
  const target = await createEditorGroup(ctx, 'edlayer')
  const source = await uploadEditorVideo(ctx, target)
  const image = await uploadEditorImage(ctx, target, 31)
  const initialized = await initEditor(ctx, target, {
    source: { assetId: source.asset.id, versionId: source.version.versionId },
    width: 1080,
    height: 1920,
    fps: 30,
    frameCount: 60,
    subtitles: [],
  })
  const initial = editorStateOf(initialized, 201)

  const layers = assertLayers(initial)
  const rows = layers.map(({ nodeId, instance }, index) => ({
    nodeId,
    instance,
    fromFrame: 12,
    toFrame: 36,
    assetId: image.asset.id,
    versionId: image.version.versionId,
    x: [25, 50, 100][index],
    y: [75, 50, 0][index],
  }))
  const save = (expectedRevision: number, replacements: unknown[], extra = {}) =>
    requestEditor(ctx, target.group, target.project.id, '/revisions', {
      method: 'POST',
      cookie: target.group.account.cookie,
      body: { expectedRevision, replacements, subtitles: [], ...extra },
    })
  return { ctx, target, save, rows, layers }
}

export async function verifyEditorLayers(env: ApiHttpTestEnvironment) {
  const { ctx, target, save, rows, layers } = await prepareLayers(env)
  for (const patch of [
    { nodeId: '#root' },
    { instance: 'copy-99' },
    { layout: { x: 1 } },
    { x: -1 },
    { nodeId: 'video-main' },
  ]) {
    const bad = await save(0, [...rows, { ...rows[1], ...patch }])
    assert.equal(bad.status, 400, bad.text)
  }
  const stale = await save(0, rows, { projectVersion: 9999 })
  assert.equal(stale.status, 409, stale.text)
  const saved = await save(0, rows.toReversed())
  assert.equal(saved.status, 201, saved.text)
  const latest = editorStateOf(saved, 201).active
  assert.ok(latest)
  assert.deepEqual(
    latest.snapshot.replacements.map(({ nodeId, instance, fromFrame, toFrame }) => [
      nodeId,
      instance,
      fromFrame,
      toFrame,
    ]),
    layers.map((layer) => [layer.nodeId, layer.instance, 12, 36]),
  )
  const read = async () => editorStateOf(await requestEditor(ctx, target.group, target.project.id, ''), 200)
  assert.deepEqual((await read()).active, latest)
  assert.deepEqual((latest.snapshot as { layers?: unknown }).layers, layers)
  assert.deepEqual(
    latest.summary.replacements.map((row) => (row as { instance?: string }).instance),
    ['main', 'main', 'copy-1'],
  )
  assert.equal((await save(0, [])).status, 409)
  assert.equal((await save(1, [...rows, rows[1]])).status, 400)
  assert.equal((await read()).currentRevision, 1)
  const restored = editorStateOf(await save(1, [rows[0], rows[2]]), 201)
  assert.deepEqual(
    restored.active?.snapshot.replacements,
    latest.snapshot.replacements.filter((row) => row.nodeId === 'video-main'),
  )
  assert.deepEqual(
    editorDetailOf(await requestEditor(ctx, target.group, target.project.id, '/revisions/1')),
    latest,
  )
  assert.deepEqual((await read()).active, restored.active)
}

function assertLayers(initial: ReturnType<typeof editorStateOf>) {
  const layers = (
    initial as {
      layers?: {
        nodeId: string
        instance: string
        kind: string
        label: string
        fromFrame: number
        toFrame: number
        layout: { x: number; y: number; width: number; height: number }
      }[]
    }
  ).layers
  assert.ok(layers, '公开状态应返回受控图层目录')
  assert.deepEqual(
    layers.map((layer) => [layer.nodeId, layer.instance, layer.kind]),
    [
      ['video-main', 'main', 'video'],
      ['scene-art', 'main', 'image'],
      ['video-main', 'copy-1', 'video'],
    ],
  )
  assert.ok(layers.every((layer) => layer.fromFrame === 0 && layer.toFrame === 60))
  assert.deepEqual(
    layers.map((layer) => layer.layout),
    [
      { x: 0, y: 0, width: 100, height: 100 },
      { x: 5, y: 5, width: 40, height: 40 },
      { x: 55, y: 5, width: 40, height: 40 },
    ],
  )
  return layers
}
