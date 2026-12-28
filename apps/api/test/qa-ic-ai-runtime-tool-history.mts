import assert from 'node:assert/strict'
import { system } from './ic-010-parity-prompt.mts'
import {
  GET_NODE_TOOL,
  createIcCanvas,
  createIcGrant,
  expectedModelContext,
  expectedUserMessage,
  runBody,
  type JsonRecord,
} from './support/qa-ai-egress-matrix.mts'
import { assertMetering, assertRedacted, expectVendorCall } from './qa-ic-ai-runtime-assertions.mts'
import type { QaAiRuntime } from './qa-ic-ai-runtime-fixture.mts'
import { plainReply, toolCallReply, type VendorCall } from './qa-ic-ai-runtime-types.mts'

const TOOL_DEFINITION = [{ type: 'function', function: GET_NODE_TOOL }]
const MAPPING_ONLY =
  '读取节点正文\n\n本次输入中的节点占位与真实节点一一对应，请按占位分别理解和操作：文本1 → 节点 text-1（合成笔记）'
const NODE_RESULT = {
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

async function runToolHistoryTurns(runtime: QaAiRuntime, canvasId: string, grantId: string) {
  runtime.vendor.script(
    toolCallReply('get_node', { nodeId: 'text-1' }, 'qa-ic-ai-call-1'),
    plainReply('已读取画布'),
    plainReply('继续说明'),
  )
  const first = await runtime.runAssistant(canvasId, {
    ...runBody(runtime.profileKey, '读取节点正文'),
    grantId,
    idempotencyKey: 'qa-ic-ai-history-1',
    selectedNodeIds: ['text-1'],
    toolMode: 'native',
  })
  assert.equal(first.status, 200, first.text)
  assert.equal((first.body as JsonRecord).reply, '已读取画布')
  const toolResults = (first.body as JsonRecord).toolResults as JsonRecord[]
  assert.equal(toolResults.length, 1)
  assert.equal(toolResults[0]?.name, 'get_node')
  const second = await runtime.runAssistant(canvasId, {
    ...runBody(runtime.profileKey, '继续说明'),
    grantId,
    idempotencyKey: 'qa-ic-ai-history-2',
    previousTurnKey: 'qa-ic-ai-history-1',
    selectedNodeIds: ['text-1'],
    toolMode: 'native',
  })
  assert.equal(second.status, 200, second.text)
  assert.equal((second.body as JsonRecord).reply, '继续说明')
  return { first, second }
}

function assertFirstToolBody(body: JsonRecord, canvasId: string): void {
  assert.deepEqual(Object.keys(body).sort(), ['messages', 'model', 'tool_choice', 'tools'])
  assert.deepEqual(body.tools, TOOL_DEFINITION)
  assert.equal(body.tool_choice, 'auto')
  assert.equal(Object.hasOwn(body, 'historyRange'), false)
  assert.equal(Object.hasOwn(body, 'toolHistory'), false)
  assert.deepEqual(body.messages, [
    { role: 'system', content: system },
    { role: 'user', content: expectedUserMessage('读取节点正文', canvasId, ['text-1']) },
  ])
}

function toolCallMessage() {
  return {
    id: 'qa-ic-ai-call-1',
    type: 'function',
    function: { name: 'get_node', arguments: JSON.stringify({ nodeId: 'text-1' }) },
  }
}

function assertSecondToolBody(body: JsonRecord, canvasId: string): void {
  assert.deepEqual(body.tools, TOOL_DEFINITION)
  assert.equal(body.tool_choice, 'auto')
  assert.equal(Object.hasOwn(body, 'toolHistory'), false)
  assert.deepEqual(body.messages, [
    { role: 'system', content: system },
    { role: 'user', content: MAPPING_ONLY },
    { role: 'assistant', content: null, tool_calls: [toolCallMessage()] },
    {
      role: 'tool',
      tool_call_id: 'qa-ic-ai-call-1',
      name: 'get_node',
      content: JSON.stringify({ ...NODE_RESULT, canvasContext: expectedModelContext(canvasId, ['text-1']) }),
    },
  ])
}

function assertThirdToolBody(body: JsonRecord, canvasId: string): void {
  assert.deepEqual(body.tools, TOOL_DEFINITION)
  assert.equal(body.tool_choice, 'auto')
  assert.deepEqual(body.messages, [
    { role: 'system', content: system },
    { role: 'user', content: MAPPING_ONLY },
    { role: 'assistant', content: null, tool_calls: [toolCallMessage()] },
    {
      role: 'tool',
      tool_call_id: 'qa-ic-ai-call-1',
      name: 'get_node',
      content: JSON.stringify(NODE_RESULT),
    },
    { role: 'assistant', content: '已读取画布' },
    { role: 'user', content: expectedUserMessage('继续说明', canvasId, ['text-1']) },
  ])
}

function assertToolHistoryCalls(runtime: QaAiRuntime, calls: VendorCall[], canvasId: string): void {
  assert.equal(calls.length, 3, '首轮两步工具调用及续轮应各只发送一次')
  for (const [index, call] of calls.entries()) expectVendorCall(runtime, call, `工具历史调用 ${index + 1}`)
  const bodies = calls.map((call) => call.body!)
  assertFirstToolBody(bodies[0]!, canvasId)
  assertSecondToolBody(bodies[1]!, canvasId)
  assertThirdToolBody(bodies[2]!, canvasId)
}

export async function runToolHistoryScenario(
  runtime: QaAiRuntime,
  diagnostic: (line: string) => void,
): Promise<void> {
  const canvasId = await createIcCanvas(runtime.ctx, runtime.group)
  const grantId = await createIcGrant(runtime.ctx, runtime.group, canvasId)
  const before = await runtime.summary()
  const callsBefore = runtime.vendor.calls.length
  const { first, second } = await runToolHistoryTurns(runtime, canvasId, grantId)
  const calls = runtime.vendor.calls.slice(callsBefore)
  assertToolHistoryCalls(runtime, calls, canvasId)
  const after = await runtime.summary()
  const added = await assertMetering(runtime, before, after, 3)
  assertRedacted(runtime, [first, second], '工具历史响应')
  diagnostic(
    JSON.stringify({
      supplierRequests: calls.length,
      reservations: added.length,
      pendingReservations: added.filter((row) => row.status === 'reserved').length,
      measuredTokensPerCall: 6,
      usageIds: added.map((row) => row.usageId),
    }),
  )
}
