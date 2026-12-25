import assert from 'node:assert/strict'
import { after, before, test } from 'node:test'
import {
  apiCall,
  assertNoInternalLeak,
  assistantPath,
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
