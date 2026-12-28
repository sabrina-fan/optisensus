import assert from 'node:assert/strict'
import { test } from 'node:test'
import { verifyIcWireBudget } from './support/qa-ai-ic-wire.mts'
import { system } from './ic-010-parity-prompt.mts'
import { seedLProfile } from './support/mp-005-l-fixtures.mts'
import { createSyntheticGroup, type SyntheticGroup } from './support/projects-http-flow.mts'
import {
  GET_NODE_TOOL,
  IC_PROMPT,
  NO_GRANT_SYSTEM,
  assertInvocationEnvelope,
  assertSuiteReceiptsRedacted,
  createIcCanvas,
  createIcGrant,
  expectContext,
  expectStatus,
  expectedModelContext,
  expectedUserMessage,
  oneRequest,
  record,
  requestsSince,
  responseCode,
  runBody,
  runIc,
  startEgressSuite,
  type EgressSuite,
  type JsonRecord,
} from './support/qa-ai-egress-matrix.mts'

const INVOCATION_KEYS = [
  'contractVersion',
  'context',
  'expectedModel',
  'idempotencyKey',
  'input',
  'parameters',
  'profileKey',
  'purpose',
]

function assertIcFirstSchemaRequest(
  first: JsonRecord,
  group: SyntheticGroup,
  canvasId: string,
  content: string,
  modelId: string,
): void {
  assertInvocationEnvelope(first, INVOCATION_KEYS, 'IC 工具 schema')
  expectContext(first.context, group, 'IC 工具 schema')
  assert.deepEqual(first.expectedModel, { modelId, configVersion: 1 })
  assert.equal(first.purpose, 'text.generate')
  assert.equal(first.profileKey, 'qa-ai-ic-schema')
  assert.deepEqual(first.parameters, IC_PROMPT)
  assert.deepEqual(first.input, {
    tools: [GET_NODE_TOOL],
    historyRange: { start: 1, end: 1 },
    messages: [
      { role: 'system', content: system },
      { role: 'user', content: expectedUserMessage(content, canvasId, ['text-1']) },
    ],
  })
}

function assertIcToolHistoryRequest(
  second: JsonRecord,
  group: SyntheticGroup,
  canvasId: string,
  content: string,
  modelId: string,
): void {
  assertInvocationEnvelope(second, INVOCATION_KEYS, 'IC 工具历史')
  expectContext(second.context, group, 'IC 工具历史')
  assert.deepEqual(second.expectedModel, { modelId, configVersion: 1 })
  assert.equal(second.purpose, 'text.generate')
  assert.equal(second.profileKey, 'qa-ai-ic-schema')
  assert.deepEqual(second.parameters, IC_PROMPT)
  const readNodeResult = {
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
    canvasContext: expectedModelContext(canvasId, ['text-1']),
  }
  assert.deepEqual(second.input, {
    tools: [GET_NODE_TOOL],
    historyRange: { start: 1, end: 1 },
    messages: [
      { role: 'system', content: system },
      {
        role: 'user',
        content:
          content +
          '\n\n本次输入中的节点占位与真实节点一一对应，请按占位分别理解和操作：文本1 → 节点 text-1（合成笔记）',
      },
      {
        role: 'assistant',
        content: '已完成画布工具调用',
        toolCalls: [{ id: 'call-1', name: 'get_node', arguments: { nodeId: 'text-1' } }],
      },
      {
        role: 'tool',
        name: 'get_node',
        toolCallId: 'call-1',
        content: JSON.stringify(readNodeResult),
      },
    ],
  })
}

async function verifyIcToolSchema(suite: EgressSuite): Promise<void> {
  const { ctx, simulator } = suite
  const group = await createSyntheticGroup(ctx, 'qa-ai-ic-schema', 'ic')
  suite.noteSensitive(group.namespace, 'qa-ai-ic-schema-secret')
  const modelId = 'vendor-qa-ai-canvas-get-node-v1'
  seedLProfile(simulator, group.namespace, {
    profileKey: 'qa-ai-ic-schema',
    modelId,
    credentialAlias: 'qa-ai-ic-schema-secret',
    parameters: { prompt: { type: 'string', required: true, minLength: 1, maxLength: 200 } },
  })
  const canvasId = await createIcCanvas(ctx, group)
  const grantId = await createIcGrant(ctx, group, canvasId)
  const start = simulator.requests.length
  const content = '  读取授权节点\t“𠀀”与\\反斜杠  '
  const response = await runIc(
    ctx,
    group,
    canvasId,
    runBody('qa-ai-ic-schema', content, {
      grantId,
      expectedModel: { modelId, configVersion: 1 },
      selectedNodeIds: ['text-1'],
      idempotencyKey: 'qa-ai-ic-schema-first',
    }),
  )
  suite.remember('IC 工具 schema 回执', response)
  expectStatus(response, 200, 'IC 工具 schema')
  assert.equal(record(response.body, 'IC 工具 schema 回执').reply, '已读取画布')
  const requests = requestsSince(simulator, start, 'POST', '/v1/models/invocations')
  assert.equal(requests.length, 2, 'IC 工具 schema 应包含首次调用与工具回传调用')
  const first = record(requests[0]!.body, 'IC 工具 schema 首次请求')
  const second = record(requests[1]!.body, 'IC 工具 schema 工具历史请求')
  assert.notEqual(first.idempotencyKey, second.idempotencyKey, 'IC 工具调用的两步幂等键不得相同')
  assertIcFirstSchemaRequest(first, group, canvasId, content, modelId)
  assertIcToolHistoryRequest(second, group, canvasId, content, modelId)
}

type IcHistoryTurn = {
  readonly suite: EgressSuite
  readonly group: SyntheticGroup
  readonly canvasId: string
  readonly expectedModel: JsonRecord
  readonly expectedHistory: JsonRecord[]
  readonly index: number
  readonly rawUser: string
}

async function assertIcHistoryTurn(turn: IcHistoryTurn): Promise<void> {
  const { suite, group, canvasId, expectedModel, expectedHistory, index, rawUser } = turn
  const { ctx, simulator } = suite
  const reply = `synthetic:${String(expectedModel.modelId)}:v1`
  const start = simulator.requests.length
  const response = await runIc(
    ctx,
    group,
    canvasId,
    runBody('qa-ai-ic-history', rawUser, {
      expectedModel,
      idempotencyKey: `qa-ai-ic-history-${index + 1}`,
      ...(index === 0 ? {} : { previousTurnKey: `qa-ai-ic-history-${index}` }),
    }),
  )
  suite.remember(`IC 多轮第 ${index + 1} 轮回执`, response)
  expectStatus(response, 200, `IC 多轮第 ${index + 1} 轮`)
  assert.equal(record(response.body, 'IC 多轮回执').reply, reply)
  const request = oneRequest(simulator, start, 'POST', '/v1/models/invocations', `IC 多轮第 ${index + 1} 轮`)
  assert.deepEqual(request.expectedModel, expectedModel)
  assert.deepEqual(request.parameters, IC_PROMPT)
  const input = record(request.input, 'IC 多轮 input')
  assert.deepEqual(Object.keys(input).sort(), ['historyRange', 'messages'])
  assert.deepEqual(input.historyRange, { start: 1, end: 1 + expectedHistory.length })
  assert.deepEqual(input.messages, [
    { role: 'system', content: NO_GRANT_SYSTEM },
    ...expectedHistory,
    { role: 'user', content: rawUser },
  ])
  expectedHistory.push({ role: 'user', content: rawUser }, { role: 'assistant', content: reply })
}

async function verifyIcHistory(suite: EgressSuite): Promise<void> {
  const { ctx, simulator } = suite
  const group = await createSyntheticGroup(ctx, 'qa-ai-ic-history', 'ic')
  suite.noteSensitive(group.namespace, 'qa-ai-ic-history-secret')
  seedLProfile(simulator, group.namespace, {
    profileKey: 'qa-ai-ic-history',
    modelId: 'vendor-qa-ai-ic-history-v1',
    credentialAlias: 'qa-ai-ic-history-secret',
    parameters: { prompt: { type: 'string', required: true, minLength: 1, maxLength: 200 } },
  })
  const canvasId = await createIcCanvas(ctx, group)
  const expectedModel = { modelId: 'vendor-qa-ai-ic-history-v1', configVersion: 1 }
  const rawUsers = [
    '  保留\r\n第一行\t“𠀀”  ',
    '  第二行\n带“引号”与\\反斜杠  ',
    '  末轮：标点、😀、重复重复  ',
  ] as const
  const expectedHistory: JsonRecord[] = []
  for (const [index, rawUser] of rawUsers.entries()) {
    await assertIcHistoryTurn({ suite, group, canvasId, expectedModel, expectedHistory, index, rawUser })
  }
}

async function assertStaleIcVersionRejected(
  suite: EgressSuite,
  group: SyntheticGroup,
  canvasId: string,
  v1: JsonRecord,
  modelId: string,
): Promise<void> {
  assert.equal(suite.simulator.publish(group.namespace, 'qa-ai-ic-version', { modelId }), 2)
  const start = suite.simulator.requests.length
  const acceptedBefore = suite.simulator.operations.filter((op) => op.kind === 'submit').length
  const rejected = await runIc(
    suite.ctx,
    group,
    canvasId,
    runBody('qa-ai-ic-version', '旧版本必须拒绝', {
      expectedModel: v1,
      idempotencyKey: 'qa-ai-ic-version-stale',
    }),
  )
  suite.remember('IC 版本冲突回执', rejected)
  expectStatus(rejected, 409, 'IC 版本冲突')
  assert.equal(responseCode(rejected), 'MODEL_CONFIG_CHANGED')
  const staleRequests = requestsSince(suite.simulator, start, 'POST', '/v1/models/invocations')
  assert.equal(staleRequests.length, 1, '旧版本请求应到达中台并携带固定版本')
  assert.deepEqual(record(staleRequests[0]!.body, 'IC 旧版本请求').expectedModel, v1)
  assert.equal(
    suite.simulator.operations.filter((op) => op.kind === 'submit').length,
    acceptedBefore,
    '版本冲突不得生成已受理调用',
  )
}

async function verifyIcVersion(suite: EgressSuite): Promise<void> {
  const { ctx, simulator } = suite
  const group = await createSyntheticGroup(ctx, 'qa-ai-ic-version', 'ic')
  suite.noteSensitive(group.namespace, 'qa-ai-ic-version-secret')
  seedLProfile(simulator, group.namespace, {
    profileKey: 'qa-ai-ic-version',
    modelId: 'vendor-qa-ai-ic-version-v1',
    credentialAlias: 'qa-ai-ic-version-secret',
    parameters: { prompt: { type: 'string', required: true, minLength: 1, maxLength: 200 } },
  })
  const canvasId = await createIcCanvas(ctx, group)
  const modelId = 'vendor-qa-ai-ic-version-v1'
  const v1 = { modelId, configVersion: 1 }
  const firstStart = simulator.requests.length
  const first = await runIc(
    ctx,
    group,
    canvasId,
    runBody('qa-ai-ic-version', '第一版', { expectedModel: v1, idempotencyKey: 'qa-ai-ic-version-v1' }),
  )
  suite.remember('IC 版本 v1 回执', first)
  expectStatus(first, 200, 'IC 版本 v1')
  assert.deepEqual(
    oneRequest(simulator, firstStart, 'POST', '/v1/models/invocations', 'IC 版本 v1').expectedModel,
    v1,
  )
  await assertStaleIcVersionRejected(suite, group, canvasId, v1, modelId)
  const v2 = { modelId, configVersion: 2 }
  const secondStart = simulator.requests.length
  const second = await runIc(
    ctx,
    group,
    canvasId,
    runBody('qa-ai-ic-version', '第二版', { expectedModel: v2, idempotencyKey: 'qa-ai-ic-version-v2' }),
  )
  suite.remember('IC 版本 v2 回执', second)
  expectStatus(second, 200, 'IC 版本 v2')
  assert.deepEqual(
    oneRequest(simulator, secondStart, 'POST', '/v1/models/invocations', 'IC 版本 v2').expectedModel,
    v2,
  )
}

test('QA-AI IC 出口矩阵：工具 schema、历史、版本与脱敏回执', { timeout: 240_000 }, async (t) => {
  const suite = await startEgressSuite('QA-AI IC 离线出口矩阵')
  t.after(() => suite.cleanup())
  await t.test('IC 工具 schema、上下文与首次工具调用命中最终请求', () => verifyIcToolSchema(suite))
  await t.test('IC 多轮保留原始消息顺序、缺省上下文与每轮历史边界', () => verifyIcHistory(suite))
  await t.test('IC 模型档案版本：旧版本拒单且新版本回执与请求一致', () => verifyIcVersion(suite))
  await t.test('IC 编辑转只读，128 KiB 保留原生工具轮，多一字节仅移除完整旧轮', () =>
    verifyIcWireBudget(suite),
  )
  await t.test('脱敏回执：全部成功与拒单响应不含凭据、内部命名空间或签名地址', () =>
    assertSuiteReceiptsRedacted(suite),
  )
})
