import { verifyIntent, verifyScriptPlan } from './support/ic-010-intent.mts'
import { assertToolSemantics } from './ic-010-tool-semantics.mts'
import { assertWriteHistory, verifyNodeReadHistory } from './ic-010-tool-history.mts'
import { SIM005_VERSION } from './support/mp-005-simulator-types.mts'
import { historicalManuals, system, noGrantSystem, summaryEditSystem } from './ic-010-parity-prompt.mts'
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
    const [manual, ...messages] = sent.input.messages
    assert.deepEqual(manual, { role: 'system', content: summaryEditSystem })
    assert.doesNotMatch(JSON.stringify({ ...sent.input, messages }), /合成正文|第二段|text-2|edge-1/u)
    assert.deepEqual((await runAssistant(harness, sc, id, body)).body, result.body)
    assert.equal((await listChanges(harness, sc, id)).length, 1)
  })
}

test('IC-010 纯工具调用回传空正文助手消息与完整回执，重启续轮保持原序', () => verifyNodeReadHistory(suite))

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
    prompt: '乙'.repeat(3999) + '🌿尾',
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
  assert.ok(content.includes('"text":"' + '甲'.repeat(4000) + '","prompt":"' + '乙'.repeat(3999) + '"'))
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
  const allowed = harness.simulator.requests.at(-1)?.body as { input: { messages: { content: string }[] } }
  assert.match(allowed.input.messages[0]!.content, /## 10. arrange_nodes 使用/u)
  assert.doesNotMatch(allowed.input.messages[0]!.content, /create_group|delete_node/u)
  assert.equal((await listChanges(harness, sc, id)).length, 1)
})

// UTF-8 基准来自原产品提示词段落，行间 LF 保持不变。
test('IC-010 保留修订前手册指纹供追溯', () => {
  const historical = historicalManuals.replaceAll(' 节点详情', ' get_node') + '\n【事实优先级】'
  const entries = [
    ['【画布创作', '## 7. 工具调用协议', 'a3881c8bfe2b0e92f10b1a0359177c1f2a65c980169f1def891ca8f6277dadcc'],
    [
      '【总创作流程',
      '## 5. 从空白创意开始',
      'd2605f00c4a12f43e85230255a05860fd4c1dc5ca3e3987da418a7d16da7f05e',
    ],
    [
      '## 5. 从空白创意开始',
      '【剧情与剧本',
      '0e2fc0b84f031ba270c2a77709d0c1574b3fc876f9442a5823f42262575d4515',
    ],
    ['【剧情与剧本', '【事实优先级】', '716980818292409f08068ba94447160a6ae8895c2dc7ff3c7a481f97a6b8b8ae'],
  ] as const
  for (const [from, to, hash] of entries) {
    const bytes = historical.slice(historical.indexOf(from), historical.indexOf(to) - 2)
    assert.equal(createHash('sha256').update(bytes, 'utf8').digest('hex'), hash, from)
  }
})

test('IC-010 同一剧本按授权声明工具，独立镜头并列规划，依赖串行且不送单', () => verifyScriptPlan(suite))

test('IC-010 工具声明补齐原版手册中影响操作的同名语义', assertToolSemantics)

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
      { role: 'system', content: noGrantSystem },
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

test('IC-010 同一只读授权按本轮创作意图选择领域指引，续轮不沿用旧意图', () => verifyIntent(suite))
