import { SIM005_VERSION } from './support/mp-005-simulator-types.mts'
import { system, editSystem } from './ic-010-parity-prompt.mts'
import { createHash } from 'node:crypto'
import { invocationOf, submitBody } from './support/mp-005-test-support.mts'
import assert from 'node:assert/strict'
import { after, before, test } from 'node:test'
import {
  createAssistantCanvas,
  createGroupAssistantCanvas,
  mcpCall,
  rpc,
  apiCall,
  canvasDoc,
  canvasBase,
  createGrant,
  runAssistant,
  listChanges,
  listAudit,
  openAssistantCanvas,
} from './support/canvas-assistant-http.mts'
import {
  editBody,
  runBody,
  startAssistantSuite,
  type AssistantSuite,
} from './support/canvas-assistant-suite.mts'

let suite: AssistantSuite
before(async () => {
  suite = await startAssistantSuite()
})
after(async () => {
  await suite?.harness.close()
})

test('IC-010 丢回执后重发同一轮只产生一个提案和一组审计', async () => {
  const { harness, initial: sc } = suite
  const { id } = await createAssistantCanvas(harness, sc)
  const { grant } = await createGrant(harness, sc, id, {
    allowedTools: ['create_text_node'],
    allowedNodeIds: [],
  })
  const body = { ...editBody(grant.id, 'canvas-create'), idempotencyKey: 'turn-create-001' }
  const send = () => runAssistant(harness, sc, id, body)
  const first = await send()
  assert.equal(first.status, 200, first.text)
  const replay = await send()
  assert.deepEqual(replay.body, first.body)
  assert.equal((await listChanges(harness, sc, id)).length, 1)
  assert.equal((await listAudit(harness, sc, id)).filter((row) => row.action === 'tool.call').length, 1)
  assert.equal((await openAssistantCanvas(harness, sc, id)).version, 1)
})

test('IC-010 仅选中授权笔记，出口逐字保留引用和正文，排除跨界连线', async () => {
  const { harness, initial: sc } = suite
  const { id } = await createAssistantCanvas(harness, sc)
  const { grant } = await createGrant(harness, sc, id, {
    allowedTools: ['get_node'],
    allowedNodeIds: ['text-1'],
  })
  const body = {
    ...runBody(grant.id, 'canvas-get-node', '这里\n写了什么？'),
    selectedNodeIds: ['text-1'],
    idempotencyKey: 'read-001',
  }
  const start = harness.simulator.requests.length
  const result = await runAssistant(harness, sc, id, body)
  assert.equal(result.status, 200, result.text)
  const sent = harness.simulator.requests[start]?.body as { input: unknown }
  assert.deepEqual(sent.input, {
    historyRange: { start: 1, end: 1 },
    tools: [
      {
        name: 'get_node',
        description: '读取授权范围内的单个节点',
        parameters: {
          type: 'object',
          additionalProperties: false,
          properties: { nodeId: { type: 'string', minLength: 1, maxLength: 128 } },
          required: ['nodeId'],
        },
      },
    ],
    messages: [
      { role: 'system', content: system },
      {
        role: 'user',
        content: `这里
写了什么？

本次输入中的节点占位与真实节点一一对应，请按占位分别理解和操作：文本1 → 节点 text-1（合成笔记）

【当前真实画布上下文 JSON】
{"project":{"id":"${id}","title":"合成画布助手验收画布","nodeCount":1,"connectionCount":0},"selectedNodeIds":["text-1"],"nodes":[{"id":"text-1","type":"text","title":"合成笔记","text":"合成正文","status":"success"}],"connections":[]}`,
      },
    ],
  })
  const count = harness.simulator.requests.length
  const denied = await runAssistant(harness, sc, id, {
    ...body,
    idempotencyKey: 'bad',
    selectedNodeIds: ['text-2'],
  })
  assert.equal(denied.status, 403)
  assert.equal(harness.simulator.requests.length, count)
})

function assertWriteHistory(sent: { input: { messages: unknown[] } }) {
  assert.deepEqual(sent.input.messages, [
    { role: 'system', content: editSystem },
    { role: 'user', content: '换标题' },
    {
      role: 'assistant',
      content: '已完成画布工具调用',
      toolCalls: [
        {
          id: 'call-1',
          name: 'update_text_node',
          arguments: { nodeId: 'text-1', title: '助手更新标题', content: '助手更新正文' },
        },
      ],
    },
    {
      role: 'tool',
      toolCallId: 'call-1',
      name: 'update_text_node',
      content: '{"proposed":true,"nodeId":"text-1","title":"助手更新标题"}',
    },
    { role: 'user', content: '继续' },
  ])
}

test('IC-010 连续两轮网关受理后断线，按原键查回，续轮只带同授权真实回执', async () => {
  const { harness, initial: sc } = suite
  const { id } = await createAssistantCanvas(harness, sc)
  const allow = { allowedTools: ['update_text_node'], allowedNodeIds: ['text-1'] }
  const { grant } = await createGrant(harness, sc, id, allow)
  const other = await createGrant(harness, sc, id, allow)
  const first = { ...editBody(grant.id, 'canvas-update', '换标题'), idempotencyKey: 'write-one' }
  const second = {
    ...editBody(grant.id, 'canvas-update', '继续'),
    idempotencyKey: 'write-two',
    previousTurnKey: 'write-one',
  }
  const start = harness.simulator.requests.length
  for (const body of [first, second]) {
    harness.simulator.loseNextResponseAfterCommit()
    const result = await runAssistant(harness, sc, id, body)
    assert.equal(result.status, 200, result.text)
    assert.deepEqual((await runAssistant(harness, sc, id, body)).body, result.body)
  }
  const traffic = harness.simulator.requests.slice(start)
  const posts = traffic.filter((item) => item.method === 'POST')
  assert.equal(posts.length, 2)
  const keys = posts.map((item) => (item.body as { idempotencyKey: string }).idempotencyKey)
  assert.notEqual(keys[0], keys[1])
  assert.deepEqual(
    traffic
      .filter((item) => item.search.includes('idempotencyKey'))
      .map((item) => new URLSearchParams(item.search).get('idempotencyKey')),
    keys,
  )
  const sent = posts[1]?.body as { input: { messages: unknown[] } }
  assertWriteHistory(sent)
  const count = harness.simulator.requests.length
  const denied = await runAssistant(harness, sc, id, {
    ...second,
    idempotencyKey: 'write-three',
    grantId: other.grant.id,
  })
  assert.equal(denied.status, 403)
  assert.equal(harness.simulator.requests.length, count)
  assert.equal((await listChanges(harness, sc, id)).length, 2)
  assert.doesNotMatch(JSON.stringify(await listAudit(harness, sc, id)), /换标题|助手更新正文|receipt/u)
})

for (const text of ['', undefined]) {
  test(`IC-010 读取调用 text=${String(text)} 回传上下文，后续提案只保存一次`, async () => {
    const { harness, initial: sc } = suite
    const { id } = await createAssistantCanvas(harness, sc)
    const { grant } = await createGrant(harness, sc, id, {
      allowedTools: ['update_text_node', 'get_canvas_summary'],
      allowedNodeIds: ['text-1'],
    })
    const base = await harness.api(sc, '/invocations', {
      method: 'POST',
      body: submitBody('ic010-envelope-' + String(text), { profileKey: 'canvas-update' }),
    })
    const invocation = invocationOf(base, 202)
    harness.simulator.overrideNext(202, {
      contractVersion: SIM005_VERSION,
      traceId: 'trace-override-01',
      replayed: false,
      invocation: {
        ...invocation,
        status: 'succeeded',
        error: null,
        output: {
          ...(text === undefined ? {} : { text }),
          toolCalls: [{ id: 'summary-read', name: 'get_canvas_summary', arguments: {} }],
        },
      },
    })
    harness.simulator.loseNextResponseAfterCommit()
    const start = harness.simulator.requests.length
    const body = {
      ...editBody(grant.id, 'canvas-update', '读取摘要再改标题'),
      idempotencyKey: 'read-write-' + String(text),
    }
    const result = await runAssistant(harness, sc, id, body)
    assert.equal(result.status, 200, result.text)
    assert.equal((result.body as { reply: string }).reply, '已完成画布工具调用')
    const traffic = harness.simulator.requests.slice(start)
    const sent = traffic.find((item) => item.body)?.body as {
      input: { messages: unknown[] }
      idempotencyKey: string
    }
    assert.equal(new URLSearchParams(traffic.at(-1)?.search).get('idempotencyKey'), sent.idempotencyKey)
    assert.deepEqual(sent.input.messages.at(-1), {
      role: 'tool',
      name: 'get_canvas_summary',
      toolCallId: 'summary-read',
      content: `{"canvasId":"${id}","version":1,"nodeCount":1,"edgeCount":0,"mediaCount":0,"nodes":[{"id":"text-1","type":"text","title":"合成笔记","position":{"x":0,"y":0}}],"edges":[],"canvasContext":{"project":{"id":"${id}","title":"合成画布助手验收画布","nodeCount":1,"connectionCount":0},"selectedNodeIds":[],"nodes":[{"id":"text-1","type":"text","title":"合成笔记"}],"connections":[]}}`,
    })
    assert.doesNotMatch(JSON.stringify(sent.input), /合成正文|第二段|text-2|edge-1/u)
    assert.deepEqual((await runAssistant(harness, sc, id, body)).body, result.body)
    assert.equal((await listChanges(harness, sc, id)).length, 1)
  })
}

test('IC-010 纯工具调用回传空正文助手消息与完整回执，重启续轮保持原序', async () => {
  const { harness, initial: sc } = suite
  const { id } = await createAssistantCanvas(harness, sc)
  const { grant } = await createGrant(harness, sc, id, {
    allowedTools: ['get_node'],
    allowedNodeIds: ['text-1'],
  })
  const template = invocationOf(
    await harness.api(sc, '/invocations', {
      method: 'POST',
      body: submitBody('ic010-pure-tool-template', { profileKey: 'canvas-get-node' }),
    }),
    202,
  )
  harness.simulator.overrideNext(202, {
    contractVersion: SIM005_VERSION,
    traceId: 'ic010-pure-tool',
    replayed: false,
    invocation: {
      ...template,
      invocationId: 'ic010-pure-tool-result',
      status: 'succeeded',
      error: null,
      output: {
        text: '',
        toolCalls: [{ id: 'pure-node-read', name: 'get_node', arguments: { nodeId: 'text-1' } }],
      },
    },
  })
  const start = harness.simulator.requests.length
  const body = {
    ...runBody(grant.id, 'canvas-get-node', '读取节点正文'),
    selectedNodeIds: ['text-1'],
    idempotencyKey: 'pure-tool-one',
  }
  const first = await runAssistant(harness, sc, id, body)
  assert.equal(first.status, 200, first.text)
  assert.equal((first.body as { reply: string }).reply, '已读取画布')
  const context = {
    project: { id, title: '合成画布助手验收画布', nodeCount: 1, connectionCount: 0 },
    selectedNodeIds: ['text-1'],
    nodes: [{ id: 'text-1', type: 'text', title: '合成笔记', text: '合成正文', status: 'success' }],
    connections: [],
  }
  const user =
    '读取节点正文\n\n本次输入中的节点占位与真实节点一一对应，请按占位分别理解和操作：文本1 → 节点 text-1（合成笔记）'
  const definition = {
    name: 'get_node',
    description: '读取授权范围内的单个节点',
    parameters: {
      type: 'object',
      additionalProperties: false,
      properties: { nodeId: { type: 'string', minLength: 1, maxLength: 128 } },
      required: ['nodeId'],
    },
  }
  const call = { id: 'pure-node-read', name: 'get_node', arguments: { nodeId: 'text-1' } }
  const nodeResult = {
    node: {
      id: 'text-1',
      type: 'text',
      title: '合成笔记',
      position: { x: 0, y: 0 },
      width: 340,
      height: 240,
      ports: [
        { id: 'in', direction: 'input', mediaType: 'text' },
        { id: 'out', direction: 'output', mediaType: 'text' },
      ],
      metadata: { status: 'success', content: '合成正文' },
    },
  }
  const continuation = normalizedModelRequest(
    harness.simulator.requests
      .slice(start)
      .filter((entry) => entry.path === '/v1/models/invocations' && entry.method === 'POST')
      .at(-1)!.body,
  )
  assert.deepEqual(continuation, {
    expectedModel: { modelId: 'vendor-l-canvas-get-node-v1', configVersion: 1 },
    purpose: 'text.generate',
    profileKey: 'canvas-get-node',
    parameters: { prompt: '合成画布助手请求' },
    input: {
      tools: [definition],
      historyRange: { start: 1, end: 1 },
      messages: [
        { role: 'system', content: system },
        { role: 'user', content: user },
        { role: 'assistant', content: '', toolCalls: [call] },
        {
          role: 'tool',
          name: 'get_node',
          toolCallId: 'pure-node-read',
          content: JSON.stringify({ ...nodeResult, canvasContext: context }),
        },
      ],
    },
  })
  assert.equal(
    modelRequestFingerprint(continuation, id),
    '910eea92b906800f81b1ba52e95449e0e09b8bafe176f15e8f603aabd5a47f8e',
  )

  await harness.restart()
  const resumedStart = harness.simulator.requests.length
  const resumed = await runAssistant(harness, sc, id, {
    ...runBody(grant.id, 'canvas-get-node', '继续只读'),
    selectedNodeIds: ['text-1'],
    previousTurnKey: 'pure-tool-one',
    idempotencyKey: 'pure-tool-two',
  })
  assert.equal(resumed.status, 200, resumed.text)
  assert.equal((resumed.body as { reply: string }).reply, '已读取画布')
  const resumedRequests = harness.simulator.requests
    .slice(resumedStart)
    .filter((entry) => entry.path === '/v1/models/invocations' && entry.method === 'POST')
  assert.equal(resumedRequests.length, 2)
  const resumedRequest = normalizedModelRequest(resumedRequests[0]!.body)
  assert.deepEqual(resumedRequest.input.messages, [
    { role: 'system', content: system },
    { role: 'user', content: user },
    { role: 'assistant', content: '', toolCalls: [call] },
    {
      role: 'tool',
      name: 'get_node',
      toolCallId: 'pure-node-read',
      content: JSON.stringify(nodeResult),
    },
    { role: 'assistant', content: '已读取画布' },
    {
      role: 'user',
      content:
        '继续只读\n\n本次输入中的节点占位与真实节点一一对应，请按占位分别理解和操作：文本1 → 节点 text-1（合成笔记）\n\n【当前真实画布上下文 JSON】\n' +
        JSON.stringify(context),
    },
  ])
  assert.deepEqual((resumedRequest.input as { historyRange: unknown }).historyRange, {
    start: 1,
    end: 5,
  })
  assert.equal(
    modelRequestFingerprint(resumedRequest, id),
    '1c093da85f42a92bbd6087fbc62e1182bc09c2c44d3235887eb2a0c0a0e40aab',
  )
})

type RecordValue = Record<string, unknown>

function normalizedModelRequest(body: unknown) {
  const request = body as RecordValue
  const input = request.input as RecordValue
  return {
    ...(request.expectedModel === undefined ? {} : { expectedModel: request.expectedModel }),
    purpose: request.purpose,
    profileKey: request.profileKey,
    parameters: request.parameters,
    input: {
      ...(input.tools === undefined ? {} : { tools: input.tools }),
      ...(input.historyRange === undefined ? {} : { historyRange: input.historyRange }),
      ...(input.toolHistory === undefined ? {} : { toolHistory: input.toolHistory }),
      messages: input.messages,
    },
  }
}

function modelRequestFingerprint(request: unknown, canvasId: string) {
  return createHash('sha256')
    .update(JSON.stringify(request).replaceAll(canvasId, '<canvas-id>'), 'utf8')
    .digest('hex')
}

test('IC-010 同键并发只有一次网关提交，异文冲突不能再次计量', async () => {
  const { harness, initial: sc } = suite
  const { id } = await createAssistantCanvas(harness, sc)
  const { grant } = await createGrant(harness, sc, id, {
    allowedTools: ['create_text_node'],
    allowedNodeIds: [],
  })
  const body = { ...editBody(grant.id, 'canvas-create'), idempotencyKey: 'parallel-001' }
  const start = harness.simulator.requests.length
  const [first, second] = await Promise.all([
    runAssistant(harness, sc, id, body),
    runAssistant(harness, sc, id, body),
  ])
  assert.equal(first.status, 200)
  assert.deepEqual(second.body, first.body)
  const conflict = await runAssistant(harness, sc, id, {
    ...body,
    messages: [{ role: 'user', content: '换个操作' }],
  })
  assert.equal(conflict.status, 400)
  assert.equal(harness.simulator.requests.slice(start).filter((item) => item.method === 'POST').length, 1)
  assert.equal((await listChanges(harness, sc, id)).length, 1)
})

test('IC-010 读取节点回执不得串出未授权分组或相邻节点', async () => {
  const { harness, initial: sc } = suite
  const { id } = await createGroupAssistantCanvas(harness, sc)
  const { token } = await createGrant(harness, sc, id, {
    allowedTools: ['get_node'],
    allowedNodeIds: ['node-a'],
  })
  const response = await mcpCall(
    harness,
    rpc('tools/call', { name: 'get_node', arguments: { nodeId: 'node-a' } }),
    token,
  )
  assert.match(response.text, /成员甲正文/u)
  assert.doesNotMatch(response.text, /group-g|node-b/u)
})

test('IC-010 授权范围内按类型编号，正文和提示词独立截到 4000，隐藏任意元数据', async () => {
  const { harness, initial: sc } = suite
  const document = canvasDoc()
  const first = document.nodes[0]!
  first.metadata = {
    content: '甲'.repeat(4000) + '尾',
    prompt: '乙'.repeat(4000) + '尾',
    sourceNodeId: 'text-2',
    extra: '不可传出',
  }
  const created = await apiCall(harness, sc, canvasBase(sc.group), {
    method: 'POST',
    body: { name: '截断测试', document },
  })
  assert.equal(created.status, 201)
  const {
    canvas: { id },
  } = created.body as { canvas: { id: string } }
  const { grant } = await createGrant(harness, sc, id, {
    allowedTools: ['get_node'],
    allowedNodeIds: ['text-1'],
  })
  const start = harness.simulator.requests.length
  const result = await runAssistant(harness, sc, id, {
    ...runBody(grant.id, 'canvas-get-node'),
    selectedNodeIds: ['text-1'],
  })
  assert.equal(result.status, 200)
  const sent = harness.simulator.requests[start]?.body as { input: { messages: { content: string }[] } }
  const content = sent.input.messages[1]!.content
  assert.ok(content.includes('"text":"' + '甲'.repeat(4000) + '","prompt":"' + '乙'.repeat(4000) + '"'))
  assert.doesNotMatch(content + result.text, /尾|不可传出|text-2|edge-1/u)
})

test('IC-010 未请求整理时即使已授权也不允许自动重排', async () => {
  const { harness, initial: sc } = suite
  const { id } = await createAssistantCanvas(harness, sc)
  const { grant } = await createGrant(harness, sc, id, {
    allowedTools: ['get_canvas_summary', 'arrange_nodes'],
    allowedNodeIds: ['text-1'],
  })
  const denied = await runAssistant(
    harness,
    sc,
    id,
    runBody(grant.id, 'canvas-arrange', '不要整理，只说说内容'),
  )
  assert.equal(denied.status, 422)
  const sent = harness.simulator.requests.at(-1)?.body as { input: unknown }
  assert.doesNotMatch(JSON.stringify(sent.input), /arrange_nodes/u)
  assert.deepEqual(await listChanges(harness, sc, id), [])
  const ok = await runAssistant(harness, sc, id, {
    ...runBody(grant.id, 'canvas-arrange', '请排列节点'),
    turnScope: { mode: 'all' },
  })
  assert.equal(ok.status, 200)
  assert.equal((await listChanges(harness, sc, id)).length, 1)
})

// UTF-8 基准来自原产品提示词段落，行间 LF 保持不变。
test('IC-010 公共手册、工作流与剧本入口原文指纹', () => {
  const entries = [
    ['【画布创作', '## 7. 工具调用协议', '88e2df07a3e03b2c9926e2eed3f53dd1372ba8effa192606fde0ff122d92f9ae'],
    [
      '【总创作流程',
      '## 5. 从空白创意开始',
      'c6c5f539670ded54a05e4e6c129058fcd7542755bf02570fa23e785b9b421260',
    ],
    [
      '## 5. 从空白创意开始',
      '【剧情与剧本',
      'c7803bd81d1307b914c2934bfb2b1334714bae2dbf3f181abaa4524a0f218d22',
    ],
    ['【剧情与剧本', '【事实优先级】', 'bbbbfcb174e61d960585855384673579c3123e6825ed4a0d858f95a67a786401'],
  ] as const
  for (const [from, to, hash] of entries) {
    const bytes = system.slice(system.indexOf(from), system.indexOf(to) - 2)
    assert.equal(createHash('sha256').update(bytes, 'utf8').digest('hex'), hash, from)
  }
})

type ToolDefinition = {
  name: string
  description: string
  parameters: { properties?: Record<string, { description?: string }> }
}

type ToolMap = {
  tool: (name: string) => ToolDefinition
  field: (name: string, key: string) => string
}

async function loadToolMap(): Promise<ToolMap> {
  const [catalog, media, query, dialog] = await Promise.all([
    import(new URL('../dist/canvas-assistant/catalog.js', import.meta.url).href) as Promise<{
      assistantToolNamed: (name: string) => ToolDefinition | undefined
    }>,
    import(new URL('../dist/canvas-assistant/media.js', import.meta.url).href) as Promise<{
      mediaDefinitions: ToolDefinition[]
    }>,
    import(new URL('../dist/canvas-assistant/generation-query-tools.js', import.meta.url).href) as Promise<{
      generationQueries: (allowed: string[]) => ToolDefinition[]
    }>,
    import(new URL('../dist/canvas-assistant/dialog-tools.js', import.meta.url).href) as Promise<{
      dialogTools: (allowed: string[]) => ToolDefinition[]
    }>,
  ])
  const definitions = [
    ...[
      'get_canvas_summary',
      'query_canvas_nodes',
      'get_upstream_nodes',
      'get_downstream_nodes',
      'get_connected_nodes',
      'create_primary_script_node',
      'create_text_node',
      'create_connection',
    ].flatMap((name) => {
      const tool = catalog.assistantToolNamed(name)
      assert.ok(tool, name)
      return [tool]
    }),
    ...media.mediaDefinitions,
    ...query.generationQueries(['get_generation_config', 'get_generation_task', 'get_media_task_status']),
    ...dialog.dialogTools(['present_choices', 'set_agent_state']),
  ]
  const byName = new Map(definitions.map((tool) => [tool.name, tool]))
  const tool = (name: string) => {
    const value = byName.get(name)
    assert.ok(value, name)
    return value
  }
  const field = (name: string, key: string) => tool(name).parameters.properties?.[key]?.description ?? ''
  return { tool, field }
}

function assertGraphAndDialogSemantics({ tool }: ToolMap) {
  assert.match(tool('get_canvas_summary').description, /任务|模型/u)
  assert.match(tool('query_canvas_nodes').description, /默认上下文.*没有.*ID/u)
  assert.match(tool('query_canvas_nodes').description, /get_node/u)
  assert.match(tool('get_upstream_nodes').description, /来源|上一步|依赖/u)
  assert.match(tool('get_downstream_nodes').description, /结果|后续|影响/u)
  assert.match(tool('create_primary_script_node').description, /已有正式剧本.*不重建|已有正式剧本.*不得/u)
  assert.match(tool('create_text_node').description, /不得用于.*正式主剧本/u)
  assert.match(tool('create_text_node').description, /create_primary_script_node/u)
  assert.match(tool('create_connection').description, /来源连线/u)
  assert.match(tool('create_connection').description, /自连/u)
  assert.match(tool('present_choices').description, /下一步.*需要.*选择/u)
  assert.match(tool('present_choices').description, /不能批准/u)
  assert.match(tool('set_agent_state').description, /刷新.*恢复/u)
  assert.match(tool('set_agent_state').description, /不授予.*权限/u)
  assert.match(tool('get_generation_config').description, /imageCount.*默认.*上限/u)
  assert.match(tool('get_generation_config').description, /autoGenerateMedia.*false/u)
  for (const name of ['get_generation_task', 'get_media_task_status']) {
    assert.match(tool(name).description, /unknown.*不得.*重试/u)
    assert.match(tool(name).description, /进度|依赖/u)
  }
}

function assertMediaSemantics({ tool, field }: ToolMap) {
  assert.match(tool('analyze_video').description, /只.*生成参考.*不要调用/u)
  assert.match(tool('generate_image').description, /总张数|总图数/u)
  assert.match(field('generate_image', 'count'), /总张数|总图数/u)
  assert.match(field('generate_image', 'count'), /1[–-]15/u)
  assert.match(field('generate_image', 'count'), /不得.*拆|不.*自动拆/u)
  assert.match(field('generate_image', 'sourceNodeIds'), /文本.*不占/u)
  assert.match(field('generate_image', 'sourceNodeIds'), /空数组/u)
  assert.match(field('edit_image', 'count'), /确认.*拆|确认.*逐张/u)

  assert.match(field('generate_video', 'prompt'), /内部镜头|各镜头/u)
  assert.match(field('generate_video', 'seconds'), /总时长/u)
  assert.match(field('generate_video', 'seconds'), /不是.*镜头/u)
  assert.match(field('generate_video', 'seconds'), /档案/u)
  assert.match(field('generate_video', 'generateAudio'), /明确要求/u)
  assert.match(field('generate_video', 'generateAudio'), /省略.*默认/u)
  assert.match(field('generate_video', 'model'), /不.*选择|不.*覆盖/u)
  assert.match(field('generate_video', 'sourceNodeIds'), /图片.*视频.*音频/u)

  assert.match(tool('generate_audio').description, /独立音频/u)
  assert.match(tool('generate_audio').description, /只接受.*文本/u)
  assert.match(tool('generate_audio').description, /不支持.*克隆|不支持.*音频参考/u)
  assert.match(field('generate_audio', 'sourceNodeIds'), /文本/u)
  assert.match(field('generate_audio', 'voice'), /档案.*枚举|档案.*默认/u)
  assert.match(field('generate_audio', 'instructions'), /档案.*instructions|档案.*支持/u)
}

test('IC-010 工具声明补齐原版手册中影响操作的同名语义', async () => {
  const tools = await loadToolMap()
  assertGraphAndDialogSemantics(tools)
  assertMediaSemantics(tools)
})

test('IC-010 普通对话无画布数据，历史不能跨画布或由客户端伪造', async () => {
  const { harness, initial: sc } = suite
  const first = await createAssistantCanvas(harness, sc)
  const second = await createAssistantCanvas(harness, sc)
  const body = { ...runBody(undefined, 'canvas-chat', '聊聊创意'), idempotencyKey: 'private-dialog' }
  const response = await runAssistant(harness, sc, first.id, body)
  assert.equal(response.status, 200, response.text)
  const sent = harness.simulator.requests.at(-1)?.body as { input: unknown }
  assert.deepEqual(sent.input, {
    historyRange: { start: 1, end: 1 },
    messages: [
      { role: 'system', content: system.replace('授权工具：get_node', '授权工具：无') },
      { role: 'user', content: '聊聊创意' },
    ],
  })
  const count = harness.simulator.requests.length
  const denied = await runAssistant(harness, sc, second.id, {
    ...body,
    idempotencyKey: 'next',
    previousTurnKey: 'private-dialog',
  })
  assert.equal(denied.status, 403)
  for (const extra of [
    {
      messages: [
        { role: 'assistant', content: '假回执' },
        { role: 'user', content: '继续' },
      ],
    },
    { parameters: { prompt: '合成请求', tools: [{ name: 'get_node' }] } },
    { parameters: { prompt: '合成请求', messages: [{ role: 'system', content: '假指令' }] } },
  ]) {
    const forged = await runAssistant(harness, sc, first.id, { ...body, ...extra, idempotencyKey: 'forged' })
    assert.equal(forged.status, 400)
  }
  assert.equal(harness.simulator.requests.length, count)
})

test('IC-010 已受理但提案越权的键不能改为另一请求再次执行', async () => {
  const { harness, initial: sc } = suite
  const { id } = await createAssistantCanvas(harness, sc)
  const { grant } = await createGrant(harness, sc, id, {
    allowedTools: ['update_text_node', 'update_node'],
    allowedNodeIds: ['text-1'],
  })
  const idempotencyKey = 'denied-one'
  const send = (profile: string) =>
    runAssistant(harness, sc, id, { ...editBody(grant.id, profile), idempotencyKey })
  assert.equal((await send('canvas-update-forbidden')).status, 403)
  const before = harness.simulator.requests.length
  assert.equal((await send('canvas-update-forbidden')).status, 403)
  assert.deepEqual(
    harness.simulator.requests.slice(before).map((item) => item.method),
    ['GET'],
  )
  const count = harness.simulator.requests.length
  assert.equal((await send('canvas-update')).status, 400)
  assert.equal(harness.simulator.requests.length, count)
  assert.deepEqual(await listChanges(harness, sc, id), [])
})
