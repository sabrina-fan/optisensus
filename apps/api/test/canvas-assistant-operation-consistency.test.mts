import assert from 'node:assert/strict'
import { test } from 'node:test'
import type { AssistantToolCall } from '../src/canvas-assistant/index.ts'
import { canvasDoc, groupCanvasDoc } from './support/canvas-assistant-http.mts'

const assistantUrl = new URL('../dist/canvas-assistant/index.js', import.meta.url).href
const { createToolContext, planToolCalls } = (await import(
  assistantUrl
)) as typeof import('../src/canvas-assistant/index.ts')

function plan(calls: AssistantToolCall[]) {
  return planToolCalls(
    createToolContext({
      canvasId: 'canvas-1',
      version: 1,
      document: canvasDoc(),
      allowedNodeIds: ['text-1'],
      allowedTools: ['create_text_node', 'update_text_node', 'create_connection'],
    }),
    calls,
  )
}

function createNote(nodeId: string): AssistantToolCall {
  return {
    id: 'create',
    name: 'create_text_node',
    arguments: { nodeId, title: '新笔记', content: '草稿', position: { x: 80, y: 40 } },
  }
}

test('IC-010 同批创建后按临时标识更新和连线，永久标识由服务端生成', () => {
  const update = { id: 'edit', name: 'update_text_node', arguments: { nodeId: 'draft', content: '成稿' } }
  const created = createNote('draft')
  const result = plan([
    created,
    update,
    { id: 'connect', name: 'create_connection', arguments: { fromNodeId: 'draft', toNodeId: 'text-1' } },
  ])
  const note = result.document.nodes.at(-1)
  assert.ok(note)
  assert.notEqual(note.id, 'draft')
  assert.equal(note.metadata.content, '成稿')
  assert.equal(result.document.edges.at(-1)?.fromNodeId, note.id)
  assert.equal(result.document.edges.at(-1)?.toNodeId, 'text-1')
  assert.deepEqual(
    result.operations.map((op) => op.targetIds),
    [[note.id], [note.id], [note.id, 'text-1']],
  )
  assert.throws(() => plan([update, created]), { code: 'ASSISTANT_TARGET_FORBIDDEN' })
  assert.throws(() => plan([createNote('text-2')]), { code: 'ASSISTANT_TARGET_FORBIDDEN' })
  assert.throws(() => plan([createNote('text-1')]), { code: 'ASSISTANT_ILLEGAL_STRUCTURE' })
  assert.throws(() => plan([created, { ...created, id: 'again' }]), { code: 'ASSISTANT_ILLEGAL_STRUCTURE' })
})

test('IC-010 默认整理保持分组相对布局，同批后续成员移动以最后一次坐标为准', () => {
  const context = createToolContext({
    canvasId: 'canvas-1',
    version: 1,
    document: groupCanvasDoc(),
    allowedNodeIds: ['node-b', 'node-a', 'group-g'],
    allowedTools: ['arrange_nodes', 'update_node'],
  })
  const result = planToolCalls(context, [
    { id: 'layout', name: 'arrange_nodes', arguments: {} },
    { id: 'move', name: 'update_node', arguments: { nodeId: 'group-g', position: { x: 100, y: 60 } } },
    { id: 'override', name: 'update_node', arguments: { nodeId: 'node-a', position: { x: 5, y: 5 } } },
  ])
  assert.deepEqual(
    result.document.nodes.map((node) => node.position),
    [
      { x: 5, y: 5 },
      { x: 560, y: 100 },
      { x: 100, y: 60 },
    ],
  )
})

test('IC-010 批内后续操作越权时不留下临时授权、操作或结果', () => {
  const context = createToolContext({
    canvasId: 'canvas-1',
    version: 1,
    document: canvasDoc(),
    allowedNodeIds: ['text-1'],
    allowedTools: ['create_text_node', 'create_connection'],
  })
  assert.throws(
    () =>
      planToolCalls(context, [
        createNote('draft'),
        { id: 'connect', name: 'create_connection', arguments: { fromNodeId: 'draft', toNodeId: 'text-2' } },
      ]),
    { code: 'ASSISTANT_TARGET_FORBIDDEN' },
  )
  assert.deepEqual(context.document, canvasDoc())
  assert.deepEqual([...context.allowedNodeIds], ['text-1'])
  assert.deepEqual(context.operations, [])
  assert.deepEqual(context.toolResults, [])
})

test('IC-010 最后一整轮超限时不泄回更旧历史，保留本轮问题及授权上下文', async () => {
  const path = new URL('../dist/canvas-assistant/history-window.js', import.meta.url)
  const { retainRecentTurns } = (await import(
    path.href
  )) as typeof import('../src/canvas-assistant/history-window.ts')
  const old = [
    { role: 'user', content: '更旧' },
    { role: 'assistant', content: '旧答' },
  ]
  const recent = [
    { role: 'user', content: '最近' },
    { role: 'assistant', content: '中'.repeat(40000) },
  ]
  const system = [{ role: 'system', content: '规则' }]
  const question = [{ role: 'user', content: '甲'.repeat(6000) }]
  assert.deepEqual(retainRecentTurns([old, recent], system, question, {}).messages, [])
  assert.deepEqual(retainRecentTurns([recent, old], system, question, {}).messages, old)
})
