import { SIM005_VERSION } from './support/mp-005-simulator-types.mts'
import { cameraPanoramaDocument } from './support/canvas-camera-panorama-fixture.mts'
import { invocationOf, submitBody } from './support/mp-005-test-support.mts'
import assert from 'node:assert/strict'
import { after, test } from 'node:test'
import {
  groupCanvasDoc,
  apiCall,
  canvasBase,
  canvasDoc,
  createAssistantCanvas,
  createGrant,
  confirmChange,
  openAssistantCanvas,
  undoChange,
  listChanges,
  listAudit,
  runAssistant,
} from './support/canvas-assistant-http.mts'
import { editBody, runBody, startAssistantSuite } from './support/canvas-assistant-suite.mts'

const suite = await startAssistantSuite()
const { harness, initial: sc } = suite
after(() => harness.close())

async function editableCanvas(allowedTools = ['update_text_node']) {
  const { id } = await createAssistantCanvas(harness, sc)
  const { grant } = await createGrant(harness, sc, id, { allowedTools, allowedNodeIds: ['text-1'] })
  return { id, grant }
}

function messagesAt(index: number) {
  const body = harness.simulator.requests.at(index)?.body as {
    input: { messages: { role: string; content: string }[] }
  }
  return body.input.messages
}

// InfiniteCanvas canvas-agent-context.ts:75–98，授权边界以当前画布为准。
test('IC-010 120 个明确授权并选中的节点均可见，未授权端点及连线不进入请求', async () => {
  const document = canvasDoc()
  const sample = document.nodes[0]!
  for (let i = 3; i <= 121; i++) document.nodes.push({ ...sample, id: 'text-' + i })
  const response = await apiCall(harness, sc, canvasBase(sc.group), {
    method: 'POST',
    body: { name: '大画布', document },
  })
  assert.equal(response.status, 201, response.text)
  const {
    canvas: { id },
  } = response.body as { canvas: { id: string } }
  const ids = document.nodes.map((node) => node.id).filter((key) => key !== 'text-2')
  const { grant } = await createGrant(harness, sc, id, {
    allowedTools: ['get_canvas_summary', 'get_node'],
    allowedNodeIds: ids,
  })
  const request = { ...runBody(grant.id, 'canvas-summary'), selectedNodeIds: ids }
  const start = harness.simulator.requests.length
  const result = await runAssistant(harness, sc, id, request)
  assert.equal(result.status, 200, result.text)
  const content = messagesAt(start)[1]!.content
  const context = JSON.parse(content.split('【当前真实画布上下文 JSON】\n')[1]!) as {
    nodes: { id: string }[]
    selectedNodeIds: string[]
  }
  assert.deepEqual(
    context.nodes.map((node) => node.id),
    ids,
  )
  assert.deepEqual(context.selectedNodeIds, ids)
  assert.doesNotMatch(content, /第二段|edge-1/u)
  const count = harness.simulator.requests.length
  const denied = await runAssistant(harness, sc, id, { ...request, selectedNodeIds: ['text-2'] })
  assert.equal(denied.status, 403)
  assert.equal(harness.simulator.requests.length, count)
  const arrange = await createGrant(harness, sc, id, {
    allowedTools: ['get_node', 'arrange_nodes'],
    allowedNodeIds: ids,
  })
  const arranged = await runAssistant(harness, sc, id, {
    ...runBody(arrange.grant.id, 'canvas-arrange'),
    turnScope: { mode: 'selected' },
    selectedNodeIds: ids,
  })
  assert.equal(arranged.status, 200, arranged.text)
  assert.deepEqual(
    (arranged.body as { change: { operations: { targetIds: string[] }[] } }).change.operations[0]?.targetIds,
    ids,
  )
})

// canvas-agent-memory.ts:78，短对话未达压缩预算时保留完整轮次。
test('IC-010 第十一轮仍能看到首轮约束，重放不生成新回复或摘要调用', async () => {
  const { id } = await createAssistantCanvas(harness, sc)
  const start = harness.simulator.requests.length
  const expected: { role: string; content: string }[] = []
  for (let index = 0; index < 11; index++) {
    const content = index === 0 ? '保留雪夜  \n原句。' : '继续' + index
    const body = {
      ...runBody(undefined, 'canvas-chat', content),
      idempotencyKey: 'dialog-' + index,
      ...(index ? { previousTurnKey: 'dialog-' + (index - 1) } : {}),
    }
    const result = await runAssistant(harness, sc, id, body)
    assert.equal(result.status, 200, result.text)
    expected.push({ role: 'user', content })
    assert.deepEqual(messagesAt(-1).slice(1), expected)
    expected.push({ role: 'assistant', content: (result.body as { reply: string }).reply })
    assert.deepEqual((await runAssistant(harness, sc, id, body)).body, result.body)
  }
  assert.equal(harness.simulator.requests.slice(start).length, 11)
  assert.deepEqual(await listChanges(harness, sc, id), [])
})

async function fixedOutput(output: unknown, status = 'succeeded') {
  const base = await harness.api(sc, '/invocations', {
    method: 'POST',
    body: submitBody('ica-fixed-output-' + harness.simulator.requests.length, {
      profileKey: 'canvas-update',
    }),
  })
  const invocation = invocationOf(base, 202)
  harness.simulator.overrideNext(202, {
    invocation: { ...invocation, status, output, cancelRequested: status === 'cancelled' },
    traceId: 'trace-ica-fixture',
    contractVersion: SIM005_VERSION,
    replayed: false,
  })
  return invocation
}

const update = { id: 'edit', tool: 'update_text_node', arguments: { nodeId: 'text-1', title: '冬夜' } }

for (const mode of ['native', 'json']) {
  test(`IC-010 ${mode} 只读工具附进度文字仍续轮，改标题只生成一份待确认提案`, async () => {
    const { id, grant } = await editableCanvas(['get_canvas_summary', 'update_text_node'])
    const read = { id: 'read', name: 'get_canvas_summary', arguments: {} }
    const reply = '我先读摘要'
    await fixedOutput(
      mode === 'native'
        ? { text: reply, toolCalls: [read] }
        : { text: JSON.stringify({ reply, actions: [{ tool: read.name, arguments: {} }] }) },
    )
    const start = harness.simulator.requests.length
    const body = {
      ...editBody(grant.id, 'canvas-update', '读取摘要再改标题'),
      idempotencyKey: 'progress-' + mode,
    }
    const result = await runAssistant(harness, sc, id, body)
    assert.equal(result.status, 200, result.text)
    const receipt = result.body as { reply: string; change?: { id: string; status: string } }
    assert.equal(receipt.reply, '已完成画布工具调用')
    assert.equal(receipt.change?.status, 'pending')
    const messages = messagesAt(-1)
    assert.equal(messages.at(-2)?.content, reply)
    assert.equal(messages.at(-1)?.role, 'tool')
    assert.match(messages.at(-1)!.content, /合成笔记/u)
    assert.doesNotMatch(JSON.stringify(messages), /第二段|text-2|edge-1/u)
    assert.deepEqual((await runAssistant(harness, sc, id, body)).body, result.body)
    assert.equal(harness.simulator.requests.slice(start).filter((r) => r.method === 'POST').length, 2)
    assert.equal((await listChanges(harness, sc, id)).length, 1)
    assert.equal((await openAssistantCanvas(harness, sc, id)).document.nodes[0]?.title, '合成笔记')
    assert.equal((await confirmChange(harness, sc, id, receipt.change.id)).status, 200)
    assert.equal((await openAssistantCanvas(harness, sc, id)).document.nodes[0]?.title, '助手更新标题')
  })
}

// canvas-agent-runtime.ts:207–253、canvas-agent-tools.ts:391–424
test('IC-010 纯 JSON actions 按同一授权生成待确认提案，重放复用回执，续轮不重做', async () => {
  const { id, grant } = await editableCanvas()
  const invocation = await fixedOutput({
    text: JSON.stringify({ actions: [update], reply: '请确认' }),
    toolCalls: [],
  })
  const body = { ...editBody(grant.id, 'canvas-update', '改标题为冬夜'), idempotencyKey: 'first' }
  const result = await runAssistant(harness, sc, id, body)
  assert.equal(result.status, 200, result.text)
  const receipt = result.body as {
    reply: string
    invocation: { usage: unknown }
    toolResults: { callId: string }[]
  }
  assert.equal(receipt.reply, '请确认')
  assert.equal(receipt.toolResults[0]?.callId, 'edit')
  assert.deepEqual(receipt.invocation.usage, invocation.usage)
  assert.deepEqual((await runAssistant(harness, sc, id, body)).body, result.body)
  assert.equal((await listChanges(harness, sc, id)).length, 1)
  assert.equal((await listAudit(harness, sc, id)).filter((row) => row.action === 'tool.call').length, 1)
  await fixedOutput({ text: '等你确认。' })
  const next = await runAssistant(harness, sc, id, {
    ...body,
    idempotencyKey: 'next',
    previousTurnKey: 'first',
  })
  assert.equal(next.status, 200, next.text)
  assert.equal((await listChanges(harness, sc, id)).length, 1)
})

test('IC-010 一批操作中调用 ID 重复时不得产生两份写入或成功审计', async () => {
  const { id, grant } = await editableCanvas()
  const body = editBody(grant.id, 'canvas-update')
  const call = { name: update.tool, id: update.id, arguments: update.arguments }
  for (const output of [
    { text: '', toolCalls: [call, call] },
    { text: JSON.stringify({ actions: [update, update] }) },
  ]) {
    await fixedOutput(output)
    const result = await runAssistant(harness, sc, id, body)
    assert.equal(result.status, 422, result.text)
  }
  assert.deepEqual(await listChanges(harness, sc, id), [])
  assert.equal(
    (await listAudit(harness, sc, id)).filter((row) => row.action === 'tool.call' && row.outcome === 'ok')
      .length,
    0,
  )
})

test('IC-010 JSON 工具不得透传额外字段、越权节点或未声明工具，整批失败不留提案', async () => {
  const { id, grant } = await editableCanvas(['update_text_node', 'get_canvas_summary'])
  for (const [tool, args, code] of [
    ['update_text_node', { nodeId: 'text-2', title: '越界' }, 403],
    ['external_tool', {}, 403],
    ['get_canvas_summary', { url: 'file:///synthetic/hidden' }, 400],
  ] as const) {
    await fixedOutput({ text: JSON.stringify({ actions: [update, { tool, arguments: args }] }) })
    const result = await runAssistant(harness, sc, id, editBody(grant.id, 'canvas-update'))
    assert.equal(result.status, code, result.text)
    assert.doesNotMatch(result.text, /synthetic|冬夜/u)
  }
  assert.deepEqual(await listChanges(harness, sc, id), [])
})

test('IC-010 仅在可读详情中带媒体存在标记和授权分组，不发送存储路径与未选图片', async () => {
  const document = cameraPanoramaDocument()
  document.nodes.push(...groupCanvasDoc().nodes)
  const created = await apiCall(harness, sc, canvasBase(sc.group), {
    method: 'POST',
    body: { document, name: '分组与图片' },
  })
  assert.equal(created.status, 201, created.text)
  const {
    canvas: { id },
  } = created.body as { canvas: { id: string } }
  for (const full of [true, false]) {
    const allowedNodeIds = ['node-a', 'image-1', ...(full ? ['group-g'] : [])]
    const { grant } = await createGrant(harness, sc, id, {
      allowedNodeIds,
      allowedTools: ['get_node', 'get_canvas_summary'],
    })
    const start = harness.simulator.requests.length
    const response = await runAssistant(harness, sc, id, {
      ...runBody(grant.id, 'canvas-summary'),
      selectedNodeIds: ['image-1'],
    })
    assert.equal(response.status, 200, response.text)
    const content = messagesAt(start)[1]!.content
    assert.match(content, /"hasMedia":true/u)
    assert.equal(content.includes('"groupId":"group-g"'), full)
    assert.doesNotMatch(content, /image:still|projects\/|grid.png|node-b/u)
  }
})

test('IC-010 空结果、取消和中断不产生提案，失败轮不能作为续轮上下文', async () => {
  const { id, grant } = await editableCanvas()
  for (const status of ['succeeded', 'cancelled', 'interrupted']) {
    const text = status === 'succeeded' ? '  ' : JSON.stringify({ actions: [update] })
    await fixedOutput({ text }, status)
    const body = { ...editBody(grant.id, 'canvas-update'), idempotencyKey: 'error-' + status }
    const result = await runAssistant(harness, sc, id, body)
    assert.equal(result.status, 422, result.text)
    const count = harness.simulator.requests.length
    const next = await runAssistant(harness, sc, id, {
      ...body,
      previousTurnKey: body.idempotencyKey,
      idempotencyKey: 'next-' + status,
    })
    assert.equal(next.status, 403)
    assert.equal(harness.simulator.requests.length, count)
  }
  assert.deepEqual(await listChanges(harness, sc, id), [])
})

test('IC-010 已受理的失败调用重放只查原单，换内容也不能再次提交', async () => {
  const { id, grant } = await editableCanvas()
  const body = { ...editBody(grant.id, 'canvas-undeclared'), idempotencyKey: 'failed-replay' }
  const start = harness.simulator.requests.length
  const send = () => runAssistant(harness, sc, id, body)
  const first = await send()
  assert.equal(first.status, 422, first.text)
  assert.deepEqual((await send()).body, first.body)
  const changed = await runAssistant(harness, sc, id, { ...body, profileKey: 'canvas-update' })
  assert.equal(changed.status, 400)
  assert.deepEqual(
    harness.simulator.requests.slice(start).map((row) => row.method),
    ['POST', 'GET'],
  )
  assert.deepEqual(await listChanges(harness, sc, id), [])
})

// canvas-client-page.tsx:3958,4118；普通文本创建的旧格式不要求模型提供坐标。
test('IC-010 无坐标的原版文本创建只提议一次，确认、续轮重放与撤销保持同一节点', async () => {
  const { id, grant } = await editableCanvas(['create_text_node', 'get_node'])
  const original = await openAssistantCanvas(harness, sc, id)
  const action = { name: 'create_text_node', arguments: { title: '小雪', content: '  雪夜\n' } }
  await fixedOutput({ text: JSON.stringify({ actions: [action] }) })
  const body = { ...editBody(grant.id, 'canvas-update', '添加笔记'), idempotencyKey: 'note' }
  const send = () => runAssistant(harness, sc, id, body)
  const proposed = await send()
  assert.equal(proposed.status, 200, proposed.text)
  const { change, toolResults } = proposed.body as {
    change: { id: string }
    toolResults: { result: { nodeId: string } }[]
  }
  const nodeId = toolResults[0]!.result.nodeId
  assert.deepEqual((await openAssistantCanvas(harness, sc, id)).document, original.document)
  const applied = await confirmChange(harness, sc, id, change.id)
  assert.equal(applied.status, 200, applied.text)
  const current = await openAssistantCanvas(harness, sc, id)
  const created = current.document.nodes.find((node) => node.id === nodeId)
  assert.equal(created?.metadata.content, '  雪夜\n')
  assert.deepEqual(created?.position, { x: 436, y: 0 })
  assert.deepEqual((await send()).body, proposed.body)
  assert.equal((await listChanges(harness, sc, id)).length, 1)
  const undone = await undoChange(harness, sc, id, change.id)
  assert.equal(undone.status, 200, undone.text)
  assert.deepEqual((await openAssistantCanvas(harness, sc, id)).document, original.document)
  assert.deepEqual((await send()).body, proposed.body)
  assert.equal((await openAssistantCanvas(harness, sc, id)).version, 3)
})

test('IC-010 截断 actions 和回退信号不能作为最终成功回复，普通 JSON 与示例仍作文本', async () => {
  const { id, grant } = await editableCanvas()
  const body = editBody(grant.id, 'canvas-update')
  for (const text of ['{"actions":[{"tool":"update_text_node"', '__CANVAS_AGENT_JSON_FALLBACK__']) {
    await fixedOutput({ text })
    const result = await runAssistant(harness, sc, id, body)
    assert.equal(result.status, 422, result.text)
  }
  for (const text of ['{"title":"小雪"}', '示例 ' + JSON.stringify({ actions: [update] })]) {
    await fixedOutput({ text })
    const result = await runAssistant(harness, sc, id, body)
    assert.equal(result.status, 200, result.text)
    assert.equal((result.body as { reply: string }).reply, text)
  }
  assert.deepEqual(await listChanges(harness, sc, id), [])
})

test('IC-010 原生与 JSON 输出无视本轮范围时整批拒绝，授权内其他目标也不能替代', async () => {
  const { id } = await createAssistantCanvas(harness, sc)
  const { grant } = await createGrant(harness, sc, id, {
    allowedTools: [
      'get_canvas_summary',
      'delete_node',
      'delete_connection',
      'arrange_nodes',
      'update_node',
      'update_text_node',
    ],
    allowedNodeIds: ['text-1', 'text-2'],
  })
  const before = await openAssistantCanvas(harness, sc, id)
  const del = { tool: 'delete_node', arguments: { nodeId: 'text-2' } }
  for (const [turnScope, actions] of [
    [undefined, [del]],
    [{ mode: 'read' }, [update]],
    [{ mode: 'edit' }, [update, del]],
    [{ mode: 'selected' }, [{ tool: 'arrange_nodes', arguments: { nodeIds: ['text-2'] } }]],
    [
      { mode: 'selected' },
      [{ tool: 'update_node', arguments: { nodeId: 'text-2', position: { x: 25, y: 10 } } }],
    ],
    [{ mode: 'all' }, [update]],
    [{ mode: 'deleteNode', id: 'text-1' }, [del]],
    [{ mode: 'deleteNode', id: 'text-2' }, [del, update]],
    [
      { mode: 'deleteEdge', id: 'edge-1' },
      [{ tool: 'delete_connection', arguments: { connectionId: 'edge-2' } }],
    ],
  ] as const) {
    const toolCalls = actions.map(({ tool, arguments: args }, i) => ({
      name: tool,
      arguments: args,
      id: 'call-' + i,
    }))
    for (const output of [{ text: '', toolCalls }, { text: JSON.stringify({ actions }) }]) {
      await fixedOutput(output)
      const result = await runAssistant(harness, sc, id, {
        ...runBody(grant.id, 'canvas-update', '只整理选中节点，不要删除'),
        selectedNodeIds: ['text-1'],
        turnScope,
      })
      assert.equal(result.status, 403, result.text)
    }
  }
  assert.deepEqual(await listChanges(harness, sc, id), [])
  assert.deepEqual(await openAssistantCanvas(harness, sc, id), before)
})

test('IC-010 只读工具续步仍不声明写入，后续模型改标题也不产生提案', async () => {
  const { id, grant } = await editableCanvas(['get_canvas_summary', 'update_text_node'])
  const body = runBody(grant.id, 'canvas-update', '只看摘要')
  const first = await runAssistant(harness, sc, id, body)
  assert.equal(first.status, 422, first.text)
  const initial = harness.simulator.requests.at(-1)!
  // overrideNext replies before parsing the body. Capture step one separately above.
  await fixedOutput({
    text: '先读取摘要',
    toolCalls: [{ id: 'read', name: 'get_canvas_summary', arguments: {} }],
  })
  const start = harness.simulator.requests.length
  const result = await runAssistant(harness, sc, id, body)
  assert.equal(result.status, 422, result.text)
  const posts = harness.simulator.requests.slice(start).filter((item) => item.method === 'POST')
  assert.equal(posts.length, 2)
  for (const req of [initial, posts[1]!]) {
    const { input } = req.body as { input: { tools: { name: string }[] } }
    assert.deepEqual(
      input.tools.map((tool) => tool.name),
      ['get_canvas_summary'],
    )
  }
  assert.deepEqual(await listChanges(harness, sc, id), [])
})
