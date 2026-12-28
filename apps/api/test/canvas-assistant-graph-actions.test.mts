import { registerTextTests } from './support/canvas-assistant-text.mts'
import { SIM005_VERSION } from './support/mp-005-simulator-types.mts'
import { registerTitleTests } from './support/canvas-assistant-title.mts'
import assert from 'node:assert/strict'
import { test, after } from 'node:test'
import { invocationOf, submitBody } from './support/mp-005-test-support.mts'
import { runBody, startAssistantSuite } from './support/canvas-assistant-suite.mts'
import {
  apiCall,
  canvasBase,
  canvasDoc,
  createGrant,
  mcpCall,
  rpc,
  runAssistant,
  openAssistantCanvas,
  confirmChange,
  rejectChange,
  undoChange,
  listChanges,
  assertAssistantError,
} from './support/canvas-assistant-http.mts'
const { harness: h, initial: sc } = await startAssistantSuite()
after(() => h.close())
const selected = 'get_selected_nodes'
const up = 'get_upstream_nodes'
const down = 'get_downstream_nodes'
const both = 'get_connected_nodes'
const script = 'create_primary_script_node'
const group = 'create_group'
const ids = ['text-1', 'text-2']
const scriptArgs = {
  title: '初稿',
  content: '开场。\n第二幕。',
  projectTitle: '建议名称',
  sourceNodeIds: ['text-1'],
}
const name = '用户自定名'
type Data = Record<string, unknown>
type Body = {
  change: {
    id: string
    preview: { addedNodeIds: string[]; addedEdgeIds: string[]; updatedNodeIds: string[] }
  }
  toolResults: { result: Data }[]
}
async function setup(allowedTools: string[], allowedNodeIds = ids, document = canvasDoc()) {
  const response = await apiCall(h, sc, canvasBase(sc.group), { method: 'POST', body: { name, document } })
  assert.equal(response.status, 201, response.text)
  const {
    canvas: { id },
  } = response.body as { canvas: { id: string } }
  const { grant, token } = await createGrant(h, sc, id, { allowedTools, allowedNodeIds })
  return { id, token, grantId: grant.id }
}
type Fixture = Awaited<ReturnType<typeof setup>>
const action = (name: string, args: Data = {}) => ({ name, arguments: args })
let sequence = 0
async function model(calls: ReturnType<typeof action>[], profileKey = 'canvas-update', json = false) {
  const base = await h.api(sc, '/invocations', {
    method: 'POST',
    body: submitBody('graph-fixture-' + ++sequence, { profileKey }),
  })
  const invocation = invocationOf(base, 202)
  const output = json
    ? { text: JSON.stringify({ actions: calls }) }
    : { text: '', toolCalls: calls.map((call, i) => ({ ...call, id: 'tool-' + i })) }
  h.simulator.overrideNext(202, {
    contractVersion: SIM005_VERSION,
    traceId: 'trace-graph',
    replayed: false,
    invocation: { ...invocation, status: 'succeeded', output },
  })
}
async function write(f: Fixture, calls: ReturnType<typeof action>[], extra: Data = {}) {
  await model(calls)
  return runAssistant(h, sc, f.id, {
    ...runBody(f.grantId, 'canvas-update'),
    turnScope: { mode: 'edit' },
    ...extra,
  })
}
async function tool(f: Fixture, call: ReturnType<typeof action>) {
  const response = await mcpCall(h, rpc('tools/call', call), f.token)
  assert.equal(response.status, 200, response.text)
  return (response.body as { result: { isError?: boolean; structuredContent: Data } }).result
}
function nodeIds(value: unknown) {
  return (value as { id: string }[]).map((n) => n.id)
}

test('IC-010 选区按画布顺序读取，刷新选区不复用上轮，MCP 不推断选择', async () => {
  const doc = canvasDoc()
  doc.nodes[1]!.title = doc.nodes[0]!.title
  const f = await setup([selected, 'get_canvas_summary'], ids, doc)
  let previousTurnKey: string | undefined
  for (const [index, picked] of [['text-2'], [], ['text-2', 'text-1']].entries()) {
    await model([action(selected), action('get_canvas_summary')], 'canvas-summary')
    const idempotencyKey = 'select-' + index
    const response = await runAssistant(h, sc, f.id, {
      ...runBody(f.grantId, 'canvas-summary'),
      idempotencyKey,
      previousTurnKey,
      selectedNodeIds: picked,
    })
    assert.equal(response.status, 200, response.text)
    const data = (response.body as Body).toolResults[0]!.result
    assert.deepEqual(
      nodeIds(data.nodes),
      ids.filter((id) => picked.includes(id)),
    )
    assert.doesNotMatch(response.text, /合成正文|第二段正文/u)
    previousTurnKey = idempotencyKey
  }
  const listed = await mcpCall(h, rpc('tools/list'), f.token)
  assert.ok(!listed.text.includes(selected))
  assert.equal((await tool(f, action(selected))).isError, true)
  const count = h.simulator.requests.length
  const denied = await runAssistant(h, sc, f.id, {
    ...runBody(f.grantId, 'canvas-summary'),
    selectedNodeIds: ['outside'],
  })
  assertAssistantError(denied, 403, 'ASSISTANT_TARGET_FORBIDDEN')
  assert.equal(h.simulator.requests.length, count)
})

test('IC-010 直接邻接按方向和授权去重，无隐藏节点或正文', async () => {
  const doc = canvasDoc()
  for (const id of ['c', 'd', 'e', 'hidden', 'alone']) doc.nodes.push({ ...doc.nodes[0]!, id, title: id })
  for (const [fromNodeId, toNodeId] of [
    ['text-2', 'c'],
    ['c', 'd'],
    ['text-2', 'e'],
    ['hidden', 'text-2'],
  ] as const) {
    doc.edges.push({ ...doc.edges[0]!, id: 'edge-' + fromNodeId + toNodeId, fromNodeId, toNodeId })
  }
  const f = await setup([up, down, both], [...ids, 'c', 'e', 'd', 'alone'], doc)
  const read = async (name: string, nodeId = 'text-2') =>
    (await tool(f, action(name, { nodeId }))).structuredContent
  assert.deepEqual(nodeIds((await read(up)).nodes), ['text-1'])
  assert.deepEqual(nodeIds((await read(down)).nodes), ['c', 'e'])
  const neighbors = await read(both)
  assert.deepEqual(nodeIds(neighbors.upstream), ['text-1'])
  assert.deepEqual(nodeIds(neighbors.downstream), ['c', 'e'])
  assert.doesNotMatch(JSON.stringify(neighbors), /hidden|正文|edge-/u)
  assert.deepEqual(await read(both, 'alone'), { upstream: [], downstream: [] })
  assert.deepEqual((await read(down, 'e')).nodes, [])
  for (const nodeId of ['hidden', 'missing'])
    assert.equal((await tool(f, action(up, { nodeId }))).isError, true)
  const only = await setup([up])
  assert.equal((await tool(only, action(down, { nodeId: 'text-1' }))).isError, true)
})
test('IC-010 主剧本待确认、来源连线、建议名称、同键重放、撤销', async () => {
  const doc = canvasDoc()
  doc.autoTitlePending = true
  const f = await setup([script, 'create_connection'], ['text-1'], doc)
  const before = await openAssistantCanvas(h, sc, f.id)
  const extra = { idempotencyKey: 'primary-1' }
  const created = await write(f, [action(script, scriptArgs)], extra)
  assert.equal(created.status, 200, created.text)
  const { change, toolResults } = created.body as Body
  const result = toolResults[0]!.result
  assert.deepEqual(change.preview.addedNodeIds, [result.nodeId])
  assert.deepEqual(change.preview.addedEdgeIds, result.connectionIds)
  assert.equal(result.suggestedProjectTitle, scriptArgs.projectTitle)
  assert.deepEqual(await openAssistantCanvas(h, sc, f.id), before)
  const retried = await runAssistant(h, sc, f.id, {
    ...runBody(f.grantId, 'canvas-update'),
    turnScope: { mode: 'edit' },
    ...extra,
  })
  assert.deepEqual(retried.body, created.body)
  assert.equal((await confirmChange(h, sc, f.id, change.id)).status, 200)
  const saved = await openAssistantCanvas(h, sc, f.id)
  assert.equal(saved.name, name)
  assert.partialDeepStrictEqual(saved.document.nodes.at(-1), {
    id: result.nodeId,
    type: 'text',
    width: 550,
    height: 600,
    title: scriptArgs.title,
    metadata: { content: scriptArgs.content, prompt: scriptArgs.content, status: 'success' },
  })
  assert.partialDeepStrictEqual(saved.document.edges.at(-1), {
    fromNodeId: 'text-1',
    toNodeId: result.nodeId,
  })
  assert.equal((await undoChange(h, sc, f.id, change.id)).status, 200)
  assert.deepEqual((await openAssistantCanvas(h, sc, f.id)).document, before.document)
})

test('IC-010 建组只改归属，包围盒四边各留 24，拒绝与撤销不留改动', async () => {
  const f = await setup([group])
  const before = await openAssistantCanvas(h, sc, f.id)
  const propose = async () => {
    const res = await write(f, [action(group, { nodeIds: ids, title: '一组' })])
    assert.equal(res.status, 200, res.text)
    return res.body as Body
  }
  const rejected = await propose()
  assert.equal((await rejectChange(h, sc, f.id, rejected.change.id)).status, 200)
  assert.deepEqual(await openAssistantCanvas(h, sc, f.id), before)
  const { change, toolResults } = await propose()
  const { groupId, nodeIds: members } = toolResults[0]!.result
  assert.deepEqual(members, ids)
  assert.deepEqual(change.preview.addedNodeIds, [groupId])
  assert.deepEqual(change.preview.updatedNodeIds, ids)
  assert.equal((await confirmChange(h, sc, f.id, change.id)).status, 200)
  const { document } = await openAssistantCanvas(h, sc, f.id)
  assert.partialDeepStrictEqual(document.nodes.at(-1), {
    id: groupId,
    type: 'group',
    title: '一组',
    position: { x: -24, y: -24 },
    width: 808,
    height: 288,
  })
  assert.deepEqual(
    document.nodes.slice(0, 2),
    before.document.nodes.map((node) => ({ ...node, metadata: { ...node.metadata, groupId } })),
  )
  assert.equal((await undoChange(h, sc, f.id, change.id)).status, 200)
  assert.deepEqual((await openAssistantCanvas(h, sc, f.id)).document, before.document)
})

test('IC-010 单独选区授权只送本轮引用和该工具，不泄漏其他授权节点及正文', async () => {
  const f = await setup([selected])
  const body = { ...runBody(f.grantId, 'canvas-summary'), selectedNodeIds: ['text-2'] }
  await model([action(selected)], 'canvas-summary')
  const result = await runAssistant(h, sc, f.id, body)
  // The simulator's second step requests an undeclared summary. Inspect what that step actually saw.
  assert.equal(result.status, 422, result.text)
  const { input } = h.simulator.requests.at(-1)!.body as {
    input: { tools: { name: string }[]; messages: { role: string; content: string }[] }
  }
  assert.deepEqual(
    input.tools.map((t) => t.name),
    [selected],
  )
  const last = input.messages.at(-1)!
  assert.equal(last.role, 'tool')
  assert.match(last.content, /text-2/u)
  assert.doesNotMatch(JSON.stringify(input.messages), /合成笔记|合成正文|第二段正文|text-1|edge-1/u)
  await model([action(selected, { nodeIds: ['text-1'] })], 'canvas-summary')
  assertAssistantError(await runAssistant(h, sc, f.id, body), 400, 'ASSISTANT_TOOL_ARGUMENTS_INVALID')
})

test('IC-010 未授权来源边、越权成员、错误作用域和混批均整批拒绝', async () => {
  const f = await setup([script, group], ['text-1'])
  const before = await openAssistantCanvas(h, sc, f.id)
  const node = action(script, { ...scriptArgs, sourceNodeIds: [] })
  assertAssistantError(await write(f, [action(script, scriptArgs)]), 403, 'ASSISTANT_TOOL_UNAUTHORIZED')
  assertAssistantError(
    await write(f, [node, action(group, { nodeIds: ids })]),
    403,
    'ASSISTANT_TARGET_FORBIDDEN',
  )
  assertAssistantError(
    await write(f, [node], { turnScope: { mode: 'read' } }),
    403,
    'ASSISTANT_TOOL_UNAUTHORIZED',
  )
  assertAssistantError(
    await write(f, [action(group, { nodeIds: ids })], { turnScope: { mode: 'read' } }),
    403,
    'ASSISTANT_TOOL_UNAUTHORIZED',
  )
  const edge = await createGrant(h, sc, f.id, {
    allowedTools: [script, 'create_connection'],
    allowedNodeIds: ['text-2'],
  })
  assertAssistantError(
    await write({ ...f, grantId: edge.grant.id }, [action(script, scriptArgs)]),
    403,
    'ASSISTANT_TARGET_FORBIDDEN',
  )
  for (const [allowedTools, call] of [
    [[group], node],
    [[script], action(group, { nodeIds: ids })],
  ] as const) {
    const { grant } = await createGrant(h, sc, f.id, { allowedTools: [...allowedTools], allowedNodeIds: ids })
    assertAssistantError(await write({ ...f, grantId: grant.id }, [call]), 403, 'ASSISTANT_TOOL_UNAUTHORIZED')
  }
  assert.deepEqual(await listChanges(h, sc, f.id), [])
  assert.deepEqual(await openAssistantCanvas(h, sc, f.id), before)
})

test('IC-010 无效列表、缺参、空正文、伪造名称或位置均无提案', async () => {
  const f = await setup([script, group, 'create_connection'])
  const before = await openAssistantCanvas(h, sc, f.id)
  for (const args of [
    {},
    { nodeIds: [] },
    { nodeIds: ['text-1'] },
    { nodeIds: ['text-1', 'text-1'] },
    { nodeIds: ids, title: ' ' },
    { nodeIds: ids, position: { x: 0, y: 0 } },
  ]) {
    assertAssistantError(await write(f, [action(group, args)]), 400, 'ASSISTANT_TOOL_ARGUMENTS_INVALID')
  }
  for (const args of [
    {},
    { ...scriptArgs, content: ' ' },
    { ...scriptArgs, title: '' },
    { title: 'x', content: '文本' },
    { ...scriptArgs, name: '强制更名' },
    { ...scriptArgs, sourceNodeIds: ['text-1', 'text-1'] },
  ]) {
    assertAssistantError(await write(f, [action(script, args)]), 400, 'ASSISTANT_TOOL_ARGUMENTS_INVALID')
  }
  assert.deepEqual(await listChanges(h, sc, f.id), [])
  assert.deepEqual(await openAssistantCanvas(h, sc, f.id), before)
})

test('IC-010 重复入组、嵌套组和从组建边均失败，不改画布', async () => {
  const doc = canvasDoc()
  doc.nodes.push({ ...doc.nodes[0]!, id: 'grp', type: 'group', ports: [], metadata: { status: 'idle' } })
  doc.nodes[0]!.metadata.groupId = 'grp'
  const f = await setup([group, script, 'create_connection'], [...ids, 'grp'], doc)
  const before = await openAssistantCanvas(h, sc, f.id)
  for (const nodeIds of [ids, ['grp', 'text-2']]) {
    assertAssistantError(await write(f, [action(group, { nodeIds })]), 400, 'ASSISTANT_ILLEGAL_STRUCTURE')
  }
  assertAssistantError(
    await write(f, [action(script, { ...scriptArgs, sourceNodeIds: ['grp'] })]),
    400,
    'ASSISTANT_ILLEGAL_STRUCTURE',
  )
  assert.deepEqual(await listChanges(h, sc, f.id), [])
  assert.deepEqual(await openAssistantCanvas(h, sc, f.id), before)
})

test('IC-010 不带来源的主剧本不需连线授权，保留已命名项目，拒绝零变更', async () => {
  const f = await setup([script], [])
  const before = await openAssistantCanvas(h, sc, f.id)
  const args = { title: '新稿', content: '稿'.repeat(8100), projectTitle: '不能覆盖' }
  const res = await write(f, [action(script, args)])
  assert.equal(res.status, 200, res.text)
  const { change, toolResults } = res.body as Body
  assert.deepEqual(change.preview.addedEdgeIds, [])
  assert.equal(toolResults[0]!.result.suggestedProjectTitle, undefined)
  assert.equal((await rejectChange(h, sc, f.id, change.id)).status, 200)
  assert.deepEqual(await openAssistantCanvas(h, sc, f.id), before)
  const next = await write(f, [action(script, args)])
  assert.equal((await confirmChange(h, sc, f.id, (next.body as Body).change.id)).status, 200)
  const saved = await openAssistantCanvas(h, sc, f.id)
  assert.equal(saved.name, name)
  assert.equal(saved.document.nodes.at(-1)?.metadata.prompt, args.content)
})

test('IC-010 原生与 JSON 均拒绝模型指定临时标识和位置，主稿仅连接已授权的真实来源', async () => {
  const doc = canvasDoc()
  doc.nodes[0]!.position = { x: 100, y: 200 }
  const f = await setup(['create_text_node', script, 'create_connection'], ['text-1'], doc)
  const actions = [
    action('create_text_node', {
      title: '来源',
      content: '资料',
      nodeId: 'source',
      position: { x: 100, y: 200 },
    }),
    action(script, { ...scriptArgs, sourceNodeIds: ['source'] }),
  ]
  for (const json of [false, true]) {
    await model(actions, 'canvas-update', json)
    const invalid = await runAssistant(h, sc, f.id, {
      ...runBody(f.grantId, 'canvas-update'),
      turnScope: { mode: 'edit' },
    })
    assert.equal(invalid.status, 400, invalid.text)
    assert.deepEqual((await openAssistantCanvas(h, sc, f.id)).document, doc)
    await model([action(script, scriptArgs)], 'canvas-update', json)
    const res = await runAssistant(h, sc, f.id, {
      ...runBody(f.grantId, 'canvas-update'),
      turnScope: { mode: 'edit' },
    })
    assert.equal(res.status, 200, res.text)
    const { change, toolResults } = res.body as Body
    const source = 'text-1'
    const draft = toolResults[0]!.result.nodeId
    assert.deepEqual(change.preview.addedNodeIds, [draft])
    assert.equal(change.preview.addedEdgeIds.length, 1)
    assert.equal((await confirmChange(h, sc, f.id, change.id)).status, 200)
    const { document } = await openAssistantCanvas(h, sc, f.id)
    assert.partialDeepStrictEqual(document.edges.at(-1), { fromNodeId: source, toNodeId: draft })
    assert.deepEqual(document.nodes.at(-1)?.position, { x: 536, y: 200 })
    assert.equal((await undoChange(h, sc, f.id, change.id)).status, 200)
  }
})

test('IC-010 全部 120 个授权普通节点可建默认组，成员保持原序', async () => {
  const doc = canvasDoc()
  for (let index = 3; index <= 120; index++) doc.nodes.push({ ...doc.nodes[0]!, id: 'node-' + index })
  const members = doc.nodes.map((n) => n.id)
  const f = await setup([group], members, doc)
  const result = await write(f, [action(group, { nodeIds: members })])
  assert.equal(result.status, 200, result.text)
  const { change } = result.body as Body
  assert.deepEqual(change.preview.updatedNodeIds, members)
  assert.equal((await confirmChange(h, sc, f.id, change.id)).status, 200)
  const opened = await openAssistantCanvas(h, sc, f.id)
  assert.equal(opened.document.nodes.at(-1)?.title, '组')
  assert.deepEqual(nodeIds(opened.document.nodes.slice(0, -1)), members)
})
registerTitleTests({ h, sc, setup, write })
registerTextTests({ h, sc, setup, write, model })
