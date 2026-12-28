import assert from 'node:assert/strict'
import { editSystem } from '../ic-010-parity-prompt.mts'
import { assistantPath } from './canvas-assistant-http.mts'
import { seedLProfile } from './mp-005-l-fixtures.mts'
import { createSyntheticGroup } from './projects-http-flow.mts'
import {
  IC_PROMPT,
  NO_GRANT_SYSTEM,
  assertInvocationEnvelope,
  createIcCanvas,
  expectContext,
  expectStatus,
  oneRequest,
  record,
  runBody,
  runIc,
  type EgressSuite,
  type JsonRecord,
} from './qa-ai-egress-matrix.mts'

// 复用 IC-010 授权版手册与 QA-AI/recheck-offline-20261227.md:10 的提案约束。
// 工具说明按原版 canvas-agent-tools.ts:154 逐字核对，参数长度仍按授权版限制。
const profileKey = 'qa-ai-ic-wire'
const modelId = 'vendor-l-canvas-update-v1'
const expectedModel = { modelId, configVersion: 1 }
const reply = 'synthetic:' + modelId + ':v1'
const tool = {
  name: 'update_text_node',
  description: '更新现有文本节点的标题或正文。',
  parameters: {
    type: 'object',
    additionalProperties: false,
    required: ['nodeId'],
    properties: {
      nodeId: { type: 'string', minLength: 1, maxLength: 128 },
      title: { type: 'string', minLength: 1, maxLength: 200 },
      content: { type: 'string', maxLength: 8000 },
    },
  },
}
const call = {
  id: 'call-1',
  name: tool.name,
  arguments: { nodeId: 'text-1', title: '助手更新标题', content: '助手更新正文' },
}
const edit = '  只改标题\r\n“𠀀”\t\\  '
const result = '{"proposed":true,"nodeId":"text-1","title":"助手更新标题"}'
const proposal = [
  { role: 'user', content: edit },
  { role: 'assistant', content: '已完成画布工具调用', toolCalls: [call] },
  { role: 'tool', name: call.name, toolCallId: call.id, content: result },
]

async function setup(suite: EgressSuite) {
  const { ctx, simulator } = suite
  const group = await createSyntheticGroup(ctx, profileKey, 'ic')
  const credentialAlias = 'qa-ai-ic-wire-secret'
  suite.noteSensitive(group.namespace, credentialAlias)
  seedLProfile(simulator, group.namespace, {
    profileKey,
    modelId,
    credentialAlias,
    parameters: { prompt: { type: 'string', required: true, minLength: 1, maxLength: 200 } },
  })
  const canvasId = await createIcCanvas(ctx, group)
  const grant = await ctx.client.request(assistantPath(group, canvasId, '/grants'), {
    method: 'POST',
    cookie: group.account.cookie,
    body: { allowedTools: [tool.name], allowedNodeIds: ['text-1'] },
  })
  expectStatus(grant, 201, 'IC 编辑授权')
  const grantId = record(record(grant.body, '授权响应').grant, '授权').id
  assert.equal(typeof grantId, 'string')
  return { suite, group, canvasId, grantId }
}

type Fixture = Awaited<ReturnType<typeof setup>>
type Turn = { key: string; previous?: string; content: string; input: JsonRecord }

async function checkTurn(f: Fixture, turn: Turn) {
  const { suite, group, canvasId, grantId } = f
  const { ctx, simulator } = suite
  const start = simulator.requests.length
  const response = await runIc(
    ctx,
    group,
    canvasId,
    runBody(profileKey, turn.content, {
      expectedModel,
      grantId,
      idempotencyKey: turn.key,
      turnScope: { mode: turn.previous ? 'read' : 'edit' },
      ...(turn.previous ? { previousTurnKey: turn.previous } : {}),
    }),
  )
  suite.remember(turn.key, response)
  expectStatus(response, 200, turn.key)
  const sent = oneRequest(simulator, start, 'POST', '/v1/models/invocations', turn.key)
  const expected = {
    purpose: 'text.generate',
    profileKey,
    expectedModel,
    parameters: IC_PROMPT,
    input: turn.input,
  }
  assertInvocationEnvelope(
    sent,
    ['contractVersion', 'context', 'idempotencyKey', ...Object.keys(expected)],
    turn.key,
  )
  expectContext(sent.context, group, turn.key)
  for (const [field, value] of Object.entries(expected))
    assert.deepEqual(sent[field], value, turn.key + ' ' + field)
  if (turn.previous) assert.equal(record(response.body, turn.key).reply, reply)
}

// 中台 4b7fc3c1 dialogue.ts:133–146 只计 JSON 转义后的文本，工具名和 ID 在调用与结果中各出现一次。
function boundary(history: { content: string }[]) {
  const fields = [
    NO_GRANT_SYSTEM,
    ...proposal.map((m) => m.content),
    call.id,
    call.name,
    JSON.stringify(call.arguments),
    call.id,
    call.name,
    ...history.map((m) => m.content),
  ]
  const suffix = '  复核上一轮\n只解释，不执行\t"\\😀  '
  const used = [...fields, suffix].reduce((n, text) => n + Buffer.byteLength(JSON.stringify(text)) - 2, 0)
  const remaining = 128 * 1024 - used
  assert.ok(remaining > 0 && remaining < 3900)
  return 'x'.repeat(remaining) + suffix
}

function readInput(history: JsonRecord[], content: string, withProposal: boolean) {
  const prior = withProposal ? [...proposal, ...history] : history
  return {
    ...(withProposal ? { toolHistory: 'native' } : {}),
    historyRange: { start: 1, end: 1 + prior.length },
    messages: [{ role: 'system', content: NO_GRANT_SYSTEM }, ...prior, { role: 'user', content }],
  }
}

export async function verifyIcWireBudget(suite: EgressSuite) {
  const f = await setup(suite)
  let previous = 'wire-edit'
  await checkTurn(f, {
    key: previous,
    content: edit,
    input: {
      tools: [tool],
      historyRange: { start: 1, end: 1 },
      messages: [
        { role: 'system', content: editSystem },
        { role: 'user', content: edit },
      ],
    },
  })
  const history: { role: string; content: string }[] = []
  // 三册固定手册占约 44 KiB。保留十轮、原生提案和转义字符，最后一轮补到精确字节边界。
  for (let i = 1; i <= 10; i++) {
    const content = '  第' + i + '轮\r\n' + '雪'.repeat(2780) + '\t𠀀  '
    const key = 'wire-read-' + i
    await checkTurn(f, { key, previous, content, input: readInput(history, content, true) })
    history.push({ role: 'user', content }, { role: 'assistant', content: reply })
    previous = key
  }
  // 两次从同一父轮分叉，避免把边界请求的回答也计入下一次预算。
  const exact = boundary(history)
  await checkTurn(f, { key: 'wire-exact', previous, content: exact, input: readInput(history, exact, true) })
  const over = exact + ' '
  await checkTurn(f, { key: 'wire-over', previous, content: over, input: readInput(history, over, false) })
}
