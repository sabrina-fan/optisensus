import './ic-node-writeback-media.mts'
import assert from 'node:assert/strict'
import { test } from 'node:test'
import { createEmptyCanvasDocument, parseCanvasDocument } from '../src/canvas/document.ts'
import { appendOutputs, sourceDigest } from '../src/canvas-node-writeback.ts'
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
function output(index: number) {
  return {
    ref: {
      assetId: 'a' + index,
      versionId: 'v' + index,
      versionLinkId: 'l' + index,
      referenceId: 'r' + index,
    },
    media: {
      storageKey: 'result' + index,
      path: 'media/r' + index + '.png',
      mimeType: 'image/png',
      bytes: 10,
      sha256: 'a'.repeat(64),
    },
  }
}
test('IC-NODE-WRITEBACK 保留源节点和参数，按输出避让，任务重放与主动再生成分开', () => {
  const doc = createEmptyCanvasDocument()
  doc.nodes.push(source, { ...source, id: 'occupied', position: { x: 346, y: 0 } })
  const order = {
    nodeId: 'source',
    kind: 'image' as const,
    taskId: 'task',
    sourceDigest: sourceDigest(doc, 'source'),
    snapshot: { prompt: '晨光\n海面', parameters: { count: 2 } },
  }
  const next = parseCanvasDocument(appendOutputs(doc, order, [output(1), output(2)]))
  assert.deepEqual(next.nodes.slice(0, 2), doc.nodes)
  assert.equal(next.nodes.length, 4)
  assert.equal(next.edges.length, 2)
  assert.ok(next.nodes[2]!.position.y >= 160)
  assert.ok(next.nodes[3]!.position.y >= next.nodes[2]!.position.y + next.nodes[2]!.height)
  assert.deepEqual(
    next.nodes.slice(2).map((n) => n.metadata.assetReference),
    [output(1).ref, output(2).ref],
  )
  assert.deepEqual(next.nodes[2]!.metadata.generationSnapshot, order.snapshot)
  assert.deepEqual(appendOutputs(next, order, [output(1), output(2)]), next)
  assert.equal(appendOutputs(next, { ...order, taskId: 'new' }, [output(3)]).nodes.length, 5)
  const changed = structuredClone(doc)
  changed.nodes[0]!.metadata.count = 3
  assert.throws(() => appendOutputs(changed, order, [output(1)]), /冲突/u)
  changed.nodes.shift()
  assert.throws(() => appendOutputs(changed, order, [output(1)]), /冲突/u)
})

test('IC-NODE-WRITEBACK HTTP 派单后断开，重启双窗口只写一次，撤权零写', { timeout: 150000 }, async (t) => {
  const flow = await import('./support/mp-005-generation-flow.mts')
  const fx = await flow.startGenerationFixture()
  t.after(() => fx.close())
  const { sc, harness, projectA } = fx
  const cookie = sc.group.account.cookie
  const base = '/v1/workbench/workspaces/' + sc.group.workspaceId + '/workbenches/ic/canvases'
  const canvas = await createSource(harness, base, cookie)
  const path = base + '/' + canvas.id
  const order = (body: unknown, session = cookie) =>
    harness.request(path + '/node-orders', { method: 'POST', cookie: session, body })
  const parameters = flow.generationBody('ic003-restart-test', {
    count: 1,
    aspectRatio: '16:9',
    expectedModel: { modelId: 'vendor-l-image-v1', configVersion: 1 },
  })
  const input = {
    action: 'reserve',
    projectId: projectA.id,
    nodeId: 'source',
    kind: 'image',
    sourceVersion: canvas.version,
    prompt: '山间晨光',
    parameters,
  }
  const viewer = await harness.addViewer(sc)
  assert.equal((await order(input, viewer.cookie)).status, 403)
  const reserved = await order(input)
  assert.equal(reserved.status, 200, reserved.text)
  assert.equal((await order(input)).status, 200)
  const generated = flow.generationResponseOf(await flow.postGeneration(fx, projectA.id, parameters), 202)
  await harness.restart()
  const mark = harness.simulator.requests.length
  const resume = () => order({ action: 'resume' })
  assert.equal((await order({ action: 'resume' }, viewer.cookie)).status, 403)
  for (const response of await Promise.all([resume(), resume()])) {
    assert.equal(response.status, 200, response.text)
    assert.deepEqual((response.body as { errors: string[] }).errors, [], response.text)
  }
  await resume()
  const saved = await harness.request(path, { method: 'GET', cookie })
  const current = (
    saved.body as { canvas: { version: number; document: ReturnType<typeof createEmptyCanvasDocument> } }
  ).canvas
  assert.equal(current.version, canvas.version + 1)
  assert.equal(current.document.edges.length, 1)
  assert.equal(current.document.nodes.length, 2)
  const output = current.document.nodes[1]!.metadata
  assert.equal(output.generationInvocationId, generated.invocation.invocationId)
  assert.equal(
    (output.assetReference as { versionId: string }).versionId,
    generated.registered[0]!.version.versionId,
  )
  assert.equal(
    harness.simulator.requests
      .slice(mark)
      .filter((r) => r.method === 'POST' && r.path === '/v1/models/invocations').length,
    0,
  )
})

async function createSource(
  harness: import('./support/mp-005-harness.mts').ModelHarness,
  base: string,
  cookie: string,
) {
  const document = createEmptyCanvasDocument()
  document.nodes.push({ ...source, metadata: { generationMode: 'image', prompt: '山间晨光' } })
  const created = await harness.request(base, {
    method: 'POST',
    cookie,
    body: { name: '断线重开', document },
  })
  assert.equal(created.status, 201, created.text)
  const { canvas } = created.body as { canvas: { id: string; version: number } }
  return canvas
}

test('IC-NODE-WRITEBACK HTTP 派单后改稿，重放不得覆盖或绑定新稿', { timeout: 150000 }, async (t) => {
  const flow = await import('./support/mp-005-generation-flow.mts')
  const fx = await flow.startGenerationFixture()
  t.after(() => fx.close())
  const { sc, harness, projectA } = fx
  const cookie = sc.group.account.cookie
  const base = '/v1/workbench/workspaces/' + sc.group.workspaceId + '/workbenches/ic/canvases'
  const canvas = await createSource(harness, base, cookie)
  const path = base + '/' + canvas.id
  const order = (body: unknown) => harness.request(path + '/node-orders', { method: 'POST', cookie, body })
  const parameters = flow.generationBody('ic003-changed-source', {
    count: 1,
    aspectRatio: '16:9',
    expectedModel: { modelId: 'vendor-l-image-v1', configVersion: 1 },
  })
  const response = await order({
    action: 'reserve',
    projectId: projectA.id,
    nodeId: 'source',
    kind: 'image',
    sourceVersion: canvas.version,
    prompt: '山间晨光',
    parameters,
  })
  assert.equal(response.status, 200, response.text)
  const document = createEmptyCanvasDocument()
  document.nodes.push({ ...source, metadata: { generationMode: 'image', prompt: '新稿 夜景' } })
  const edited = await harness.request(path + '/document', {
    method: 'PUT',
    cookie,
    body: { expectedVersion: canvas.version, document },
  })
  assert.equal(edited.status, 200, edited.text)
  const generated = flow.generationResponseOf(await flow.postGeneration(fx, projectA.id, parameters), 202)
  assert.equal(generated.registered.length, 1)
  for (let i = 0; i < 2; i++) {
    const reply = await order({ action: 'resume' })
    assert.match(reply.text, /冲突/u)
    const saved = await harness.request(path, { method: 'GET', cookie })
    const current = (saved.body as { canvas: { version: number; document: unknown } }).canvas
    assert.equal(current.version, canvas.version + 1)
    assert.deepEqual(current.document, document)
  }
})
