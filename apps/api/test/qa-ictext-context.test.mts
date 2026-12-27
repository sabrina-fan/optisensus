import assert from 'node:assert/strict'
import { test } from 'node:test'
import { system } from './ic-010-parity-prompt.mts'
import {
  apiCall,
  canvasBase,
  canvasDoc,
  createGrant,
  createAssistantCanvas,
  openAssistantCanvas,
  listChanges,
  runAssistant,
} from './support/canvas-assistant-http.mts'
import { runBody, startAssistantSuite } from './support/canvas-assistant-suite.mts'
import { modelRequests, modelSubmitBody } from './support/script-video-http-model-helpers.mts'

// 原 canvas-agent-context.ts:75–98 的选中优先与 4000 UTF-16 单元。
// 系统词、工具和可见范围按 IC-010 授权协议核对，不能代替公开版全量工具。
test('IC-010 授权笔记的完整工具请求保留选中顺序、转义和截断末字，重放不产生提案', async (t) => {
  const { harness: h, initial: sc } = await startAssistantSuite()
  t.after(() => h.close())
  const document = canvasDoc()
  const text = '甲'.repeat(3998) + '🌙'
  const prompt = '乙'.repeat(3999) + '！'
  document.nodes[0]!.metadata = { content: text + '尾', prompt: prompt + '尾', internal: '不可见' }
  document.nodes[1]!.metadata = { content: '走，走！\n"末"\\字' }
  const created = await apiCall(h, sc, canvasBase(sc.group), {
    method: 'POST',
    body: { name: '双行', document },
  })
  assert.equal(created.status, 201)
  const {
    canvas: { id },
  } = created.body as { canvas: { id: string } }
  const { grant } = await createGrant(h, sc, id, {
    allowedNodeIds: ['text-1', 'text-2'],
    allowedTools: ['get_node'],
  })
  const body = {
    ...runBody(grant.id, 'canvas-get-node', '比较\n两段？'),
    selectedNodeIds: ['text-2'],
    idempotencyKey: 'compare-two',
  }
  const send = () => runAssistant(h, sc, id, body)
  const first = await send()
  assert.equal(first.status, 200)
  assert.deepEqual((await send()).body, first.body)
  assert.deepEqual(await listChanges(h, sc, id), [])
  const posts = modelRequests(h.simulator)
  assert.equal(posts.length, 2)
  const follow = modelSubmitBody(posts[1]!).input as { messages: { role: string; name?: string }[] }
  assert.equal(follow.messages.at(-1)?.role, 'tool')
  assert.equal(follow.messages.at(-1)?.name, 'get_node')
  const sent = modelSubmitBody(posts[0]!)
  assert.equal(sent.purpose, 'text.generate')
  assert.equal(sent.profileKey, 'canvas-get-node')
  assert.deepEqual(sent.parameters, { prompt: '合成画布助手请求' })
  assertRequest(sent, id, text, prompt)
})

const nodeIdSchema = { type: 'string', minLength: 1, maxLength: 128 }

function assertRequest(sent: Record<string, unknown>, id: string, text: string, prompt: string) {
  const context = {
    project: { id, title: '双行', nodeCount: 2, connectionCount: 0 },
    selectedNodeIds: ['text-2'],
    nodes: [
      { id: 'text-2', type: 'text', title: '第二段', text: '走，走！\n"末"\\字' },
      { id: 'text-1', type: 'text', title: '合成笔记', text, prompt },
    ],
    connections: [],
  }
  const content =
    '比较\n两段？\n\n本次输入中的节点占位与真实节点一一对应，请按占位分别理解和操作：文本2 → 节点 text-2（第二段）\n\n【当前真实画布上下文 JSON】\n' +
    JSON.stringify(context)
  assert.deepEqual(sent.input, {
    historyRange: { start: 1, end: 1 },
    messages: [
      { role: 'system', content: system },
      { role: 'user', content },
    ],
    tools: [
      {
        name: 'get_node',
        description: '读取授权范围内的单个节点',
        parameters: {
          type: 'object',
          additionalProperties: false,
          properties: { nodeId: nodeIdSchema },
          required: ['nodeId'],
        },
      },
    ],
  })
}

const updateTool = {
  name: 'update_text_node',
  description: '更新授权范围内文本节点的标题或正文',
  parameters: {
    type: 'object',
    additionalProperties: false,
    properties: {
      nodeId: nodeIdSchema,
      title: { type: 'string', minLength: 1, maxLength: 200 },
      content: { type: 'string', maxLength: 8000 },
    },
    required: ['nodeId'],
  },
}
const updateCall = {
  id: 'call-1',
  name: 'update_text_node',
  arguments: { nodeId: 'text-1', title: '助手更新标题', content: '助手更新正文' },
}
const history = [
  { role: 'system', content: system.replace('授权工具：get_node', '授权工具：update_text_node') },
  { role: 'user', content: '更新\n“甲”' },
  {
    role: 'assistant',
    content: '已完成画布工具调用',
    toolCalls: [updateCall],
  },
  {
    role: 'tool',
    name: updateCall.name,
    toolCallId: updateCall.id,
    content: '{"proposed":true,"nodeId":"text-1","title":"助手更新标题"}',
  },
  { role: 'user', content: '再改一次。' },
]
test('IC-010 写提案两轮均核对完整工具与角色，未确认前画布不变', async (t) => {
  const { harness: h, initial: sc } = await startAssistantSuite()
  t.after(() => h.close())
  const { id } = await createAssistantCanvas(h, sc)
  const { grant } = await createGrant(h, sc, id, {
    allowedNodeIds: ['text-1'],
    allowedTools: ['update_text_node'],
  })
  for (const [key, text, previous] of [
    ['first', '更新\n“甲”', undefined],
    ['second', '再改一次。', 'first'],
  ] as const) {
    const body = {
      ...runBody(grant.id, 'canvas-update', text),
      idempotencyKey: 'turn-' + key,
      ...(previous ? { previousTurnKey: 'turn-' + previous } : {}),
    }
    const send = () => runAssistant(h, sc, id, body)
    const result = await send()
    assert.equal(result.status, 200)
    assert.deepEqual((await send()).body, result.body)
  }
  const posts = modelRequests(h.simulator).map(modelSubmitBody)
  assert.equal(posts.length, 2)
  for (const [i, post] of posts.entries()) {
    assert.equal(post.profileKey, 'canvas-update')
    assert.equal(post.purpose, 'text.generate')
    assert.deepEqual(post.parameters, { prompt: '合成画布助手请求' })
    assert.deepEqual(post.input, {
      historyRange: i === 0 ? { start: 1, end: 1 } : { start: 1, end: 4 },
      tools: [updateTool],
      messages: i === 0 ? history.slice(0, 2) : history,
    })
  }
  assert.deepEqual(
    (await listChanges(h, sc, id)).map((c) => c.status),
    ['pending', 'pending'],
  )
  assert.equal((await openAssistantCanvas(h, sc, id)).version, 1)
})
