import assert from 'node:assert/strict'
import { after, before, test } from 'node:test'
import {
  apiCall,
  assertNoInternalLeak,
  assistantPath,
  canvasBase,
  canvasDoc,
  confirmChange,
  createAssistantCanvas,
  createGrant,
  listAudit,
  listChanges,
  mcpCall,
  openAssistantCanvas,
  rpc,
  undoChange,
} from './support/canvas-assistant-http.mts'
import { startAssistantSuite, type AssistantSuite } from './support/canvas-assistant-suite.mts'
import type { ModelScenario } from './support/mp-005-harness.mts'

let suite: AssistantSuite

before(async () => {
  suite = await startAssistantSuite()
})

after(async () => {
  await suite.harness.close()
})

async function assertMcpTokenErrors(): Promise<void> {
  const missing = await mcpCall(suite.harness, rpc('tools/list'))
  assert.equal(missing.status, 401)
  assert.equal(
    (missing.body as { error: { data: { code: string } } }).error.data.code,
    'ASSISTANT_MCP_TOKEN_MISSING',
  )
  const invalid = await mcpCall(suite.harness, rpc('tools/list'), 'mcp_invalid-token-value')
  assert.equal(invalid.status, 401)
  assert.equal(
    (invalid.body as { error: { data: { code: string } } }).error.data.code,
    'ASSISTANT_MCP_TOKEN_INVALID',
  )
}

async function assertMcpHandshake(token: string): Promise<void> {
  const { harness } = suite
  const initialized = await mcpCall(harness, rpc('initialize', { protocolVersion: '2025-06-18' }), token)
  assert.equal(initialized.status, 200, initialized.text)
  assert.deepEqual((initialized.body as { result: Record<string, unknown> }).result, {
    protocolVersion: '2025-06-18',
    capabilities: { tools: {} },
    serverInfo: { name: 'optisensus-canvas-assistant', version: '1.0.0' },
  })
  const ping = await mcpCall(harness, rpc('ping'), token)
  assert.equal(ping.status, 200)
  assert.deepEqual((ping.body as { result: unknown }).result, {})
  const notification = await mcpCall(harness, { jsonrpc: '2.0', method: 'notifications/initialized' }, token)
  assert.equal(notification.status, 202)
  const listed = await mcpCall(harness, rpc('tools/list'), token)
  assert.equal(listed.status, 200, listed.text)
  const tools = (listed.body as { result: { tools: Array<{ name: string; inputSchema: unknown }> } }).result
    .tools
  assert.deepEqual(
    tools.map((tool) => tool.name),
    ['get_canvas_summary', 'query_canvas_nodes', 'get_node', 'update_node', 'create_connection'],
  )
  for (const tool of tools) assert.ok(tool.inputSchema && typeof tool.inputSchema === 'object')
  assert.partialDeepStrictEqual(tools.find((tool) => tool.name === 'query_canvas_nodes')?.inputSchema, {
    additionalProperties: false,
    required: [],
    properties: {
      nodeId: { type: 'string', minLength: 1, maxLength: 128 },
      page: { type: 'integer', minimum: 1 },
      pageSize: { type: 'integer', minimum: 1, maximum: 50 },
    },
  })
  const unknown = await mcpCall(harness, rpc('resources/list'), token)
  assert.equal(unknown.status, 200)
  assert.equal((unknown.body as { error: { code: number } }).error.code, -32601)
  const forward = await mcpCall(harness, rpc('tools/forward', { name: 'update_node' }), token)
  assert.equal(forward.status, 200)
  assert.equal((forward.body as { error: { code: number } }).error.code, -32601)
  const malformed = await mcpCall(harness, [{ jsonrpc: '2.0' }], token)
  assert.equal(malformed.status, 400)
  assert.equal((malformed.body as { error: { code: number } }).error.code, -32600)
}

async function assertMcpReads(token: string): Promise<void> {
  const { harness } = suite
  const summary = await mcpCall(
    harness,
    rpc('tools/call', { name: 'get_canvas_summary', arguments: {} }),
    token,
  )
  assert.equal(summary.status, 200, summary.text)
  const summaryData = (summary.body as { result: { structuredContent: Record<string, unknown> } }).result
    .structuredContent
  assert.equal(summaryData.nodeCount, 1)
  assert.equal(summaryData.edgeCount, 0)
  assert.equal((summaryData.nodes as Array<{ id: string }>)[0]?.id, 'text-1')
  const queried = await mcpCall(
    harness,
    rpc('tools/call', { name: 'query_canvas_nodes', arguments: { keyword: '合成' } }),
    token,
  )
  assert.equal(
    (queried.body as { result: { structuredContent: { total: number } } }).result.structuredContent.total,
    1,
  )
  const ownNode = await mcpCall(
    harness,
    rpc('tools/call', { name: 'get_node', arguments: { nodeId: 'text-1' } }),
    token,
  )
  assert.equal(
    (ownNode.body as { result: { structuredContent: { node: { id: string } } } }).result.structuredContent
      .node.id,
    'text-1',
  )
}

async function assertMcpDeniedCalls(sc: ModelScenario, canvasId: string, token: string): Promise<void> {
  const { harness } = suite
  const hiddenNode = await mcpCall(
    harness,
    rpc('tools/call', { name: 'get_node', arguments: { nodeId: 'text-2' } }),
    token,
  )
  assert.equal((hiddenNode.body as { result: { isError: boolean } }).result.isError, true)
  assert.equal(
    (hiddenNode.body as { result: { structuredContent: { code: string } } }).result.structuredContent.code,
    'ASSISTANT_TARGET_FORBIDDEN',
  )
  const deniedTool = await mcpCall(
    harness,
    rpc('tools/call', { name: 'delete_node', arguments: { nodeId: 'text-1' } }),
    token,
  )
  assert.equal((deniedTool.body as { result: { isError: boolean } }).result.isError, true)
  assert.equal(
    (deniedTool.body as { result: { structuredContent: { code: string } } }).result.structuredContent.code,
    'ASSISTANT_TOOL_UNAUTHORIZED',
  )
  const illegal = await mcpCall(
    harness,
    rpc('tools/call', {
      name: 'create_connection',
      arguments: { fromNodeId: 'text-1', toNodeId: 'text-1' },
    }),
    token,
  )
  assert.equal(
    (illegal.body as { result: { structuredContent: { code: string } } }).result.structuredContent.code,
    'ASSISTANT_ILLEGAL_STRUCTURE',
  )
  assert.deepEqual(await listChanges(harness, sc, canvasId), [])
  assert.equal((await openAssistantCanvas(harness, sc, canvasId)).version, 1)
}

async function assertMcpWriteLifecycle(sc: ModelScenario, canvasId: string, token: string): Promise<void> {
  const { harness } = suite
  const write = await mcpCall(
    harness,
    rpc('tools/call', { name: 'update_node', arguments: { nodeId: 'text-1', title: 'MCP 助手标题' } }),
    token,
  )
  assert.equal(write.status, 200, write.text)
  const writeChange = (
    write.body as {
      result: {
        isError?: boolean
        structuredContent: { change: { id: string; status: string; preview: { updatedNodeIds: string[] } } }
      }
    }
  ).result
  assert.equal(writeChange.isError, undefined)
  assert.equal(writeChange.structuredContent.change.status, 'pending')
  assert.deepEqual(writeChange.structuredContent.change.preview.updatedNodeIds, ['text-1'])
  assert.equal((await openAssistantCanvas(harness, sc, canvasId)).version, 1)
  const changeId = writeChange.structuredContent.change.id
  const confirmed = await confirmChange(harness, sc, canvasId, changeId)
  assert.equal(confirmed.status, 200, confirmed.text)
  const applied = (
    confirmed.body as {
      canvas: { version: number; document: { nodes: Array<{ id: string; title: string }> } }
    }
  ).canvas
  assert.equal(applied.version, 2)
  assert.equal(applied.document.nodes.find((node) => node.id === 'text-1')?.title, 'MCP 助手标题')
  const undone = await undoChange(harness, sc, canvasId, changeId)
  assert.equal(undone.status, 200, undone.text)
  assert.equal(
    (
      undone.body as { canvas: { document: { nodes: Array<{ id: string; title: string }> } } }
    ).canvas.document.nodes.find((node) => node.id === 'text-1')?.title,
    '合成笔记',
  )
}

async function assertMcpAudit(sc: ModelScenario, canvasId: string, token: string): Promise<void> {
  const { harness } = suite
  const audit = await listAudit(harness, sc, canvasId)
  assert.ok(
    audit.some(
      (entry) =>
        entry.action === 'mcp.tool_call' && entry.outcome === 'ok' && entry.toolName === 'update_node',
    ),
  )
  assert.ok(
    audit.some(
      (entry) =>
        entry.action === 'mcp.tool_call' &&
        entry.outcome === 'denied' &&
        entry.reason === 'ASSISTANT_TARGET_FORBIDDEN',
    ),
  )
  assert.ok(
    audit.some(
      (entry) =>
        entry.action === 'mcp.tool_call' &&
        entry.outcome === 'denied' &&
        entry.reason === 'ASSISTANT_TOOL_UNAUTHORIZED',
    ),
  )
  const auditResponse = await apiCall(harness, sc, assistantPath(sc.group, canvasId, '/audit'))
  assertNoInternalLeak(auditResponse, [token])
}

test('IC-010 独立 MCP 仅暴露授权工具、按会话校验目标，写入需确认', async () => {
  const sc = await suite.next()
  const canvas = await createAssistantCanvas(suite.harness, sc)
  const created = await createGrant(suite.harness, sc, canvas.id, {
    allowedTools: [
      'get_canvas_summary',
      'get_node',
      'update_node',
      'create_connection',
      'query_canvas_nodes',
    ],
    allowedNodeIds: ['text-1'],
  })
  await assertMcpTokenErrors()
  await assertMcpHandshake(created.token)
  await assertMcpReads(created.token)
  await assertMcpDeniedCalls(sc, canvas.id, created.token)
  await assertMcpWriteLifecycle(sc, canvas.id, created.token)
  await assertMcpAudit(sc, canvas.id, created.token)
})

async function queryCanvas(token: string, args: Record<string, unknown>) {
  const response = await mcpCall(
    suite.harness,
    rpc('tools/call', { name: 'query_canvas_nodes', arguments: args }),
    token,
  )
  assert.equal(response.status, 200)
  return (response.body as { result: { structuredContent: unknown } }).result.structuredContent
}

test('IC-010 MCP 按 ID 查询只返回授权节点摘要，未知与未授权结果相同', async () => {
  const { harness, initial: sc } = suite
  const { id } = await createAssistantCanvas(harness, sc)
  const { token } = await createGrant(harness, sc, id, {
    allowedTools: ['query_canvas_nodes'],
    allowedNodeIds: ['text-1'],
  })
  const visible = {
    total: 1,
    nodes: [{ id: 'text-1', type: 'text', title: '合成笔记', position: { x: 0, y: 0 } }],
  }
  const empty = { total: 0, nodes: [] }
  assert.deepEqual(await queryCanvas(token, {}), visible)
  assert.deepEqual(await queryCanvas(token, { keyword: '正文' }), visible)
  assert.deepEqual(await queryCanvas(token, { keyword: '第二段' }), empty)
  assert.deepEqual(await queryCanvas(token, { nodeId: 'text-2' }), empty)
  assert.deepEqual(await queryCanvas(token, { nodeId: 'missing' }), empty)
  assert.deepEqual(await queryCanvas(token, { nodeId: 'text-1', type: 'image' }), empty)
  assert.deepEqual(await queryCanvas(token, { nodeId: 'text-1', keyword: '合成' }), visible)
})

async function createQueryCanvas(sc: ModelScenario, document: ReturnType<typeof canvasDoc>) {
  const created = await apiCall(suite.harness, sc, canvasBase(sc.group), {
    method: 'POST',
    body: { name: '合成查询画布', document },
  })
  assert.equal(created.status, 201, created.text)
  return (created.body as { canvas: { id: string } }).canvas.id
}

test('IC-010 MCP 查询先裁授权与条件，再按画布顺序分页，不分页仍返回全部', async () => {
  const { harness } = suite
  const sc = await suite.next()
  const document = canvasDoc()
  const template = document.nodes[0]!
  const ids = Array.from({ length: 21 }, (_, i) => 'match-' + i)
  document.nodes.push(...ids.map((id) => ({ ...template, id })))
  const id = await createQueryCanvas(sc, document)
  const { token } = await createGrant(harness, sc, id, {
    allowedTools: ['query_canvas_nodes'],
    allowedNodeIds: ['text-2', ...ids.toReversed()],
  })
  for (const invalid of [
    { nodeId: '' },
    { page: 0 },
    { page: 1.5 },
    { page: null },
    { pageSize: 0 },
    { pageSize: 1.5 },
    { pageSize: 51 },
    { pageSize: '2' },
  ]) {
    assert.partialDeepStrictEqual(await queryCanvas(token, invalid), {
      code: 'ASSISTANT_TOOL_ARGUMENTS_INVALID',
    })
  }
  const all = (await queryCanvas(token, {})) as { total: number; nodes: unknown[] }
  assert.equal(all.total, 22)
  assert.equal(all.nodes.length, 22)
  const filter = { keyword: '合成', type: 'text' }
  const summary = (id: string) => ({ id, title: '合成笔记', type: 'text', position: { x: 0, y: 0 } })
  assert.deepEqual(await queryCanvas(token, { ...filter, nodeId: 'match-3', pageSize: 1 }), {
    total: 1,
    page: 1,
    pageSize: 1,
    nodes: [summary('match-3')],
  })
  assert.deepEqual(await queryCanvas(token, { ...filter, pageSize: 1 }), {
    total: 21,
    page: 1,
    pageSize: 1,
    nodes: [summary('match-0')],
  })
  assert.deepEqual(await queryCanvas(token, { ...filter, page: 2 }), {
    total: 21,
    page: 2,
    pageSize: 20,
    nodes: [summary('match-20')],
  })
  assert.deepEqual(await queryCanvas(token, { ...filter, page: 2, pageSize: 50 }), {
    total: 21,
    page: 2,
    pageSize: 50,
    nodes: [],
  })
})

test('IC-010 MCP 仅双授权可检索可读提示词，查询结果不携带原文', async () => {
  const { harness } = suite
  const sc = await suite.next()
  const document = canvasDoc()
  document.nodes[0]!.metadata.prompt = '越界专属 Aurora'
  document.nodes[1]!.metadata.prompt = '甲'.repeat(3994) + 'Aurora截断尾部'
  const id = await createQueryCanvas(sc, document)
  const grant = (allowedTools: string[]) =>
    createGrant(harness, sc, id, { allowedNodeIds: ['text-2'], allowedTools })
  const query = 'query_canvas_nodes'
  const single = await grant([query])
  const both = await grant([query, 'get_node'])
  const readOnly = await grant(['get_node'])
  const empty = { total: 0, nodes: [] }
  const args = { keyword: 'aurora' }
  assert.partialDeepStrictEqual(await queryCanvas(readOnly.token, args), {
    code: 'ASSISTANT_TOOL_UNAUTHORIZED',
  })
  assert.deepEqual(await queryCanvas(single.token, args), empty)
  assert.deepEqual(await queryCanvas(both.token, { keyword: '越界专属' }), empty)
  assert.deepEqual(await queryCanvas(both.token, { keyword: '截断尾部' }), empty)
  const result = await mcpCall(
    harness,
    rpc('tools/call', {
      name: query,
      arguments: { ...args, pageSize: 1 },
    }),
    both.token,
  )
  assert.equal(result.status, 200)
  assert.doesNotMatch(result.text, /Aurora|截断尾部|越界专属|第二段正文|text-1/iu)
  assert.deepEqual((result.body as { result: { structuredContent: unknown } }).result.structuredContent, {
    total: 1,
    page: 1,
    pageSize: 1,
    nodes: [{ id: 'text-2', type: 'text', title: '第二段', position: { x: 420, y: 0 } }],
  })
  assert.deepEqual(await listChanges(harness, sc, id), [])
  assert.equal((await openAssistantCanvas(harness, sc, id)).version, 1)
})
