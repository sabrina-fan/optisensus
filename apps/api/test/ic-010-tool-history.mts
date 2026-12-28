import { SIM005_VERSION } from './support/mp-005-simulator-types.mts'
import { system, editSystem } from './ic-010-parity-prompt.mts'
import { createHash } from 'node:crypto'
import { invocationOf, submitBody } from './support/mp-005-test-support.mts'
import assert from 'node:assert/strict'
import { createAssistantCanvas, createGrant, runAssistant } from './support/canvas-assistant-http.mts'
import { runBody, type AssistantSuite } from './support/canvas-assistant-suite.mts'

export function assertWriteHistory(sent: { input: { messages: unknown[] } }) {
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

async function mockNodeRead({ harness, initial: sc }: AssistantSuite) {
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
}

function nodeReadHistory(id: string) {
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
  return { context, user, definition, call, nodeResult }
}

function assertContinuation(continuation: ReturnType<typeof normalizedModelRequest>, id: string) {
  const { context, user, definition, call, nodeResult } = nodeReadHistory(id)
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
    'ac72a046b4b33adffa542072ba9fc5f7eb32b0683a7cdf9b4c1d4703a7d0c14b',
  )
}

function assertResumedHistory(resumedRequest: ReturnType<typeof normalizedModelRequest>, id: string) {
  const { context, user, call, nodeResult } = nodeReadHistory(id)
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
    'e3e2469effa93076571453ac524d0f0531ca7f67488cb24698c18de79f88194f',
  )
}

export async function verifyNodeReadHistory(suite: AssistantSuite) {
  const { harness, initial: sc } = suite
  const { id } = await createAssistantCanvas(harness, sc)
  const { grant } = await createGrant(harness, sc, id, {
    allowedTools: ['get_node'],
    allowedNodeIds: ['text-1'],
  })
  await mockNodeRead(suite)
  const start = harness.simulator.requests.length
  const body = {
    ...runBody(grant.id, 'canvas-get-node', '读取节点正文'),
    selectedNodeIds: ['text-1'],
    idempotencyKey: 'pure-tool-one',
  }
  const first = await runAssistant(harness, sc, id, body)
  assert.equal(first.status, 200, first.text)
  assert.equal((first.body as { reply: string }).reply, '已读取画布')
  const continuation = normalizedModelRequest(
    harness.simulator.requests
      .slice(start)
      .filter((entry) => entry.path === '/v1/models/invocations' && entry.method === 'POST')
      .at(-1)!.body,
  )
  assertContinuation(continuation, id)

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
  assertResumedHistory(resumedRequest, id)
}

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
