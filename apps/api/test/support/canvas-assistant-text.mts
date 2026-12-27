import assert from 'node:assert/strict'
import { test } from 'node:test'
import type { ModelHarness, ModelScenario } from './mp-005-harness.mts'
import type { ApiResponse } from './identity-http-client.mts'
import { runBody } from './canvas-assistant-suite.mts'
import {
  canvasDoc,
  confirmChange,
  undoChange,
  openAssistantCanvas,
  runAssistant,
  listChanges,
  assertAssistantError,
} from './canvas-assistant-http.mts'
type Fixture = { id: string; grantId: string; token: string }
type Data = Record<string, unknown>
type Call = { name: string; arguments: Data }
type Suite = {
  h: ModelHarness
  sc: ModelScenario
  setup: (tools: string[], nodes?: string[], document?: ReturnType<typeof canvasDoc>) => Promise<Fixture>
  write: (fixture: Fixture, calls: Call[]) => Promise<ApiResponse>
  model: (calls: Call[], profileKey: string, json: boolean) => Promise<void>
}
type Body = { change: { id: string; preview: { addedEdgeIds: string[] } }; toolResults: { result: Data }[] }
const ids = ['text-1', 'text-2']
const action = (name: string, args: Data) => ({ name, arguments: args })
export function registerTextTests(suite: Suite) {
  registerCreationTests(suite)
  registerChangeTests(suite)
  const { h, sc, setup, model } = suite
  test('IC-010 JSON 同批显式和自动放置普通文本不重叠，自动位置参照本批已提议节点', async () => {
    const f = await setup(['create_text_node'], [])
    const args = { title: '段落', content: '合成正文' }
    await model(
      [action('create_text_node', { ...args, position: { x: 0, y: 0 } }), action('create_text_node', args)],
      'canvas-update',
      true,
    )
    const response = await runAssistant(h, sc, f.id, {
      ...runBody(f.grantId, 'canvas-update'),
      turnScope: { mode: 'edit' },
    })
    assert.equal(response.status, 200, response.text)
    const { change } = response.body as Body
    assert.equal((await confirmChange(h, sc, f.id, change.id)).status, 200)
    const { document } = await openAssistantCanvas(h, sc, f.id)
    const first = document.nodes.at(-2)!
    const second = document.nodes.at(-1)!
    assert.ok(second.position.x >= first.position.x + first.width, '后一个文本节点覆盖了同批创建的节点')
  })
}
function registerCreationTests({ h, sc, setup, model }: Suite) {
  test('IC-010 编辑轮向模型声明普通文本可省位置和引用来源', async () => {
    const f = await setup(['get_node', 'create_text_node', 'create_connection'])
    const start = h.simulator.requests.length
    const res = await runAssistant(h, sc, f.id, {
      ...runBody(f.grantId, 'canvas-get-node'),
      turnScope: { mode: 'edit' },
    })
    assert.equal(res.status, 200, res.text)
    const { input } = h.simulator.requests[start]!.body as {
      input: {
        tools: { name: string; parameters: { required: string[]; properties: Record<string, unknown> } }[]
      }
    }
    const params = input.tools.find((t) => t.name === 'create_text_node')!.parameters
    assert.ok(params.properties.sourceNodeIds)
    assert.deepEqual(params.required, ['title', 'content'])
    assert.ok(input.tools.some((t) => t.name === 'create_connection'))
  })

  test('IC-010 普通文本在原生和兼容调用中均保留有序来源，确认前不落图，撤销一起移除', async () => {
    const f = await setup(['get_node', 'create_text_node', 'create_connection'])
    const before = await openAssistantCanvas(h, sc, f.id)
    const sources = ['text-2', 'text-1']
    const note = action('create_text_node', {
      title: '分镜说明',
      content: '转至室外。',
      sourceNodeIds: sources,
    })
    for (const json of [false, true]) {
      await model([note], 'canvas-update', json)
      const res = await runAssistant(h, sc, f.id, {
        ...runBody(f.grantId, 'canvas-update'),
        turnScope: { mode: 'edit' },
      })
      assert.equal(res.status, 200, res.text)
      const { change, toolResults } = res.body as Body
      assert.equal(change.preview.addedEdgeIds.length, 2)
      assert.deepEqual((await openAssistantCanvas(h, sc, f.id)).document, before.document)
      assert.equal((await confirmChange(h, sc, f.id, change.id)).status, 200)
      const { document } = await openAssistantCanvas(h, sc, f.id)
      const created = document.nodes.at(-1)!
      assert.equal(created.metadata.prompt, '转至室外。')
      assert.equal(created.metadata.content, '转至室外。')
      assert.equal(created.id, toolResults[0]!.result.nodeId)
      const edges = document.edges.filter((e) => e.toNodeId === created.id)
      assert.deepEqual(
        edges.map((e) => e.fromNodeId),
        sources,
      )
      assert.deepEqual(
        edges.map((e) => e.id),
        toolResults[0]!.result.connectionIds,
      )
      assert.equal((await undoChange(h, sc, f.id, change.id)).status, 200)
      assert.deepEqual((await openAssistantCanvas(h, sc, f.id)).document, before.document)
    }
  })
}
function registerChangeTests({ h, sc, setup, write }: Suite) {
  test('IC-010 普通文本来源受连线权限和目标约束，重复、越界和无权批次均无提案', async () => {
    const call = (sourceNodeIds: string[]) =>
      action('create_text_node', { title: '片尾', content: '结束。', sourceNodeIds })
    const limited = await setup(['create_text_node'])
    assertAssistantError(await write(limited, [call(ids)]), 403, 'ASSISTANT_TOOL_UNAUTHORIZED')
    assert.deepEqual(await listChanges(h, sc, limited.id), [])
    const f = await setup(['create_text_node', 'create_connection'], ['text-1'])
    assertAssistantError(await write(f, [call([]), call(ids)]), 403, 'ASSISTANT_TARGET_FORBIDDEN')
    assertAssistantError(
      await write(f, [call(['text-1', 'text-1'])]),
      400,
      'ASSISTANT_TOOL_ARGUMENTS_INVALID',
    )
    assert.deepEqual(await listChanges(h, sc, f.id), [])
    assert.equal((await openAssistantCanvas(h, sc, f.id)).version, 1)
  })

  test('IC-010 改稿确认后下一轮模型不再接收旧正文副本，单独编辑的提示词保持不变', async () => {
    const doc = canvasDoc()
    const content = doc.nodes[0]!.metadata.content
    assert.ok(content !== undefined)
    doc.nodes[0]!.metadata.prompt = content
    doc.nodes[1]!.metadata.prompt = '独立提示'
    const f = await setup(['get_node', 'update_text_node'], ids, doc)
    const result = await write(
      f,
      ids.map((nodeId) => action('update_text_node', { nodeId, content: '新版正文' })),
    )
    assert.equal(result.status, 200, result.text)
    const { change } = result.body as Body
    assert.equal((await confirmChange(h, sc, f.id, change.id)).status, 200)
    const start = h.simulator.requests.length
    const next = await runAssistant(h, sc, f.id, runBody(f.grantId, 'canvas-get-node', '复核当前文本'))
    assert.equal(next.status, 200, next.text)
    const request = h.simulator.requests[start]!.body as { input: { messages: { content: string }[] } }
    const message = request.input.messages.at(-1)!.content
    assert.ok(!message.includes('合成正文'), '旧正文仍作为 prompt 发给模型')
    assert.ok(message.includes('新版正文'))
    assert.ok(message.includes('独立提示'))
    assert.equal((await undoChange(h, sc, f.id, change.id)).status, 200)
    assert.deepEqual((await openAssistantCanvas(h, sc, f.id)).document, doc)
  })
}
