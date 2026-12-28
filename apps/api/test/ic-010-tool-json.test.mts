import { invalidLayoutActions } from './ic-010-tool-semantics.mts'
import { assistantReceipts, syntheticModes } from './support/mp-005-chat-fixtures.mts'
import assert from 'node:assert/strict'
import { beforeEach, test } from 'node:test'

import {
  apiCall,
  assistantPath,
  createAssistantCanvas,
  createGrant,
  runAssistant,
  confirmChange,
  listChanges,
  openAssistantCanvas,
  revokeGrant,
} from './support/canvas-assistant-http.mts'
import { editBody } from './support/canvas-assistant-suite.mts'

import {
  activeHarness as h,
  platformUsage,
  configureModelBudget,
  summary,
  reservationsByUsage,
  useBudgetHarness,
} from './support/budgeted-call-http-fixtures.mts'
import { seedLProfile } from './support/mp-005-l-fixtures.mts'
import { parseUnifiedUsageDetail } from '../src/unified-usage.ts'
import type { ModelScenario } from './support/mp-005-harness.mts'

useBudgetHarness()
let sc: ModelScenario
let sim: typeof h.simulator
beforeEach(async () => {
  sc = await h.newScenario('ic')
  sim = h.simulator
  seedLProfile(sim, sc.group.namespace, { profileKey: 'canvas-update', modelId: model.modelId })
})
const edit = { tool: 'update_text_node', arguments: { nodeId: 'text-1', title: '蓝天' } }
const model = { modelId: 'vendor-l-canvas-update-v1', configVersion: 1 }
async function setup(toolMode: string, allowedTools = ['get_canvas_summary', 'update_text_node']) {
  const { id } = await createAssistantCanvas(h, sc)
  const { grant } = await createGrant(h, sc, id, {
    allowedTools,
    allowedNodeIds: ['text-1'],
  })
  const body = {
    ...editBody(grant.id, 'canvas-update'),
    toolMode,
    idempotencyKey: 'test-key',
    expectedModel: model,
  }
  return {
    id,
    grant,
    body,
    send: (options: Record<string, unknown> = {}) => runAssistant(h, sc, id, { ...body, ...options }),
  }
}
const { fixture, posts } = assistantReceipts(() => sc)
for (const mode of ['structured-json', 'prompt-json']) {
  test(mode + ' 只提交一次，用户确认后才改标题', async () => {
    const { id, send } = await setup(mode)
    const structured = { actions: [edit], reply: '请确认' }
    const start = await fixture({
      text: JSON.stringify(structured),
      ...(mode === 'structured-json' ? { structured } : {}),
    })
    const res = await send()
    assert.equal(res.status, 200, res.text)
    const { change } = res.body as { change: { id: string } }
    assert.equal((await openAssistantCanvas(h, sc, id)).version, 1)
    assert.deepEqual((await send()).body, res.body)
    assert.equal(posts(start).length, 0)
    assert.equal((await listChanges(h, sc, id)).length, 1)
    assert.equal((await confirmChange(h, sc, id, change.id)).status, 200)
    assert.equal((await openAssistantCanvas(h, sc, id)).document.nodes[0]?.title, '蓝天')
  })
  test(mode + ' 通过同一个模型网关且不混发工具', async () => {
    const { send } = await setup(mode)
    const start = sim.requests.length
    await send()
    const sent = posts(start)
    assert.equal(sent.length, 1)
    assert.deepEqual(sent[0]!.expectedModel, model)
    const input = sent[0]!.input
    assert.equal(input.tools, undefined)
    assert.equal(input.responseFormat?.type, mode === 'structured-json' ? 'json_schema' : undefined)
    assert.match(input.messages[0]!.content, /update_text_node/u)
  })
}
function assertCurrentContext(messages: { role: string; content: string }[], selection: string[]) {
  const marker = '【当前真实画布上下文 JSON】\n'
  const contexts = messages.flatMap((message) => message.content.split(marker).slice(1))
  assert.equal(contexts.length, 1)
  const context = JSON.parse(contexts[0]!) as { selectedNodeIds: string[]; nodes: { id: string }[] }
  assert.deepEqual(context.selectedNodeIds, selection)
  assert.deepEqual(
    context.nodes.map((node) => node.id),
    ['text-1'],
  )
  assert.doesNotMatch(JSON.stringify(messages), /text-2|第二段正文|edge-1/u)
}

test('提示式续步仅发送一次本轮授权上下文，接续历史不复用旧选区', async () => {
  const { send } = await setup('prompt-json')
  const start = await fixture({
    text: JSON.stringify({ actions: [{ tool: 'get_canvas_summary', arguments: {} }], reply: '读取中' }),
  })
  const res = await send({ selectedNodeIds: ['text-1'] })
  assert.equal(res.status, 200, res.text)
  const messages = posts(start)[0]!.input.messages
  assert.equal(messages.at(-1)?.role, 'user')
  assert.match(messages.at(-1)!.content, /合成笔记/u)
  assert.doesNotMatch(JSON.stringify(messages), /text-2|toolCalls/u)
  assertCurrentContext(messages, ['text-1'])
  const offset = sim.requests.length
  const next = await send({ previousTurnKey: 'test-key', idempotencyKey: 'next-empty', selectedNodeIds: [] })
  assert.equal(next.status, 200, next.text)
  const continued = posts(offset)[0]!.input.messages
  assert.ok(continued.some((message) => message.content.includes('读取中')))
  assertCurrentContext(continued, [])
})

test('JSON 读结果经普通消息回传，禁止跨模式串联', async () => {
  const { send, id, grant } = await setup('prompt-json')
  const start = await fixture({
    text: JSON.stringify({ actions: [{ tool: 'get_canvas_summary', arguments: {} }], reply: '读取中' }),
  })
  const res = await send()
  assert.equal(res.status, 200, res.text)
  const messages = posts(start)[0]!.input.messages
  assert.equal(messages.at(-1)?.role, 'user')
  assert.match(messages.at(-1)!.content, /合成笔记/u)
  assert.doesNotMatch(JSON.stringify(messages), /text-2|toolCalls/u)
  assertCurrentContext(messages, [])
  const count = sim.requests.length
  assert.equal(
    (await send({ toolMode: 'native', previousTurnKey: 'test-key', idempotencyKey: 'test-next' })).status,
    403,
  )
  assert.equal((await send({ toolMode: 'structured-json' })).status, 400)
  const query = {
    ...model,
    profileKey: 'canvas-update',
    grantId: grant.id,
    canvasVersion: 1,
    turnKey: 'test-key',
  }
  const history = (toolMode: string) =>
    apiCall(h, sc, assistantPath(sc.group, id, '/history'), { method: 'POST', body: { ...query, toolMode } })
  assert.equal((await history('prompt-json')).status, 200)
  assert.equal((await history('native')).status, 403)
  assert.equal(posts(count).length, 0)
})
test('提示式拒绝伪原生、破损及非协议动作，不执行任意对象', async () => {
  const { send, id } = await setup('prompt-json')
  const valid = JSON.stringify({ actions: [edit], reply: '请确认' })
  for (const output of [
    { text: valid.slice(0, -1) },
    { text: ' ' },
    { text: '{"actions":[],"reply":""}' },
    { text: JSON.stringify({ actions: [{ ...edit, id: 'injected' }], reply: '执行' }) },
    { text: JSON.stringify({ actions: [edit], reply: null }) },
    { text: '', toolCalls: [{ name: edit.tool, id: 'bad', arguments: edit.arguments }] },
    { text: '__CANVAS_AGENT_JSON_FALLBACK__' },
  ]) {
    const start = await fixture(output)
    const res = await send({ idempotencyKey: 'bad-' + start })
    assert.equal(res.status, 422, res.text)
    assert.equal(posts(start).length, 0)
  }
  for (const text of ['普通回复', '示例 ' + valid, '```json\n' + valid + '\n```', JSON.stringify(edit)]) {
    const start = await fixture({ text })
    const res = await send({ idempotencyKey: 'text-' + start })
    assert.equal(res.status, 200, res.text)
    assert.equal((res.body as { reply: string }).reply, text)
  }
  assert.deepEqual(await listChanges(h, sc, id), [])
})
for (const mode of ['prompt-json', 'structured-json']) {
  test(mode + ' 只读禁止写，编辑也不可越权、越界或传递额外参数，撤销使确认及重放失效', async () => {
    const { send, grant, id } = await setup(mode)
    async function answer(actions: unknown[]) {
      const structured = { actions, reply: '确认' }
      return fixture({
        text: JSON.stringify(structured),
        ...(mode === 'structured-json' ? { structured } : {}),
      })
    }
    for (const [action, status] of [
      [{ ...edit, arguments: { nodeId: 'text-2', title: '越界' } }, 403],
      [{ tool: 'external_tool', arguments: {} }, 403],
      [{ ...edit, arguments: { ...edit.arguments, extra: true } }, 400],
    ] as const) {
      const start = await answer([edit, action])
      const res = await send({ idempotencyKey: 'deny-' + start })
      assert.equal(res.status, status, res.text)
      assert.equal(posts(start).length, 0)
    }
    await answer([edit])
    const denied = await send({ turnScope: { mode: 'read' }, idempotencyKey: 'read' })
    assert.equal(denied.status, 403, denied.text)
    assert.deepEqual(await listChanges(h, sc, id), [])
    await answer([edit])
    const res = await send()
    const { change } = res.body as { change: { id: string } }
    assert.equal((await revokeGrant(h, sc, id, grant.id)).status, 200)
    const count = sim.requests.length
    assert.equal((await send()).status, 403)
    assert.equal((await confirmChange(h, sc, id, change.id)).status, 403)
    assert.equal((await openAssistantCanvas(h, sc, id)).version, 1)
    assert.equal(posts(count).length, 0)
  })
}
test('提示式受理后丢回执，查原单和重发后模拟用量只有一次结算', async () => {
  await configureModelBudget(sc, model.modelId)
  const { send } = await setup('prompt-json')
  const start = sim.requests.length
  sim.loseNextResponseAfterCommit()
  const res = await send()
  assert.equal(res.status, 200, res.text)
  const { invocation } = res.body as { invocation: { invocationId: string } }
  assert.deepEqual((await send()).body, res.body)
  assert.equal(posts(start).length, 1)
  const saved = sim.invocation(sc.group.namespace, invocation.invocationId)
  assert.ok(saved)
  assert.ok(
    sim.requests
      .slice(start)
      .some((r) => new URLSearchParams(r.search).get('idempotencyKey') === saved.idempotencyKey),
  )
  const detail = parseUnifiedUsageDetail(
    (await platformUsage(sc.group.namespace, '/v1/usage/' + saved.usageId + '/detail')).body,
  )
  assert.equal(detail?.state, 'settled')
  assert.equal(detail?.quantity, 1)
  assert.equal(detail?.receipts.length, 1)
  assert.equal(detail?.subjectId, invocation.invocationId)
  const local = await summary(sc)
  const fee = reservationsByUsage(local, saved.usageId).filter((row) => row.unit === 'provider_fee_micros')
  assert.equal(fee.length, 1)
  assert.equal(fee[0]?.status, 'settled')
  assert.equal(
    local.ledgerEntries.filter(
      (row) => row.taskId === fee[0]?.taskId && row.unit === 'provider_fee_micros' && row.kind === 'settle',
    ).length,
    1,
  )
})
test('结构化续轮保留约束，格式失败后重试只查询原单', async () => {
  const { send } = await setup('structured-json')
  const structured = { actions: [{ tool: 'get_canvas_summary', arguments: {} }], reply: '读摘要' }
  const start = await fixture({ text: JSON.stringify(structured), structured })
  const res = await send({ idempotencyKey: 'partial' })
  assert.equal(res.status, 422, res.text)
  const sent = posts(start)
  assert.equal(sent.length, 1)
  assert.equal(sent[0]!.input.responseFormat?.type, 'json_schema')
  assert.equal(sent[0]!.input.messages.at(-1)?.role, 'user')
  assert.match(sent[0]!.input.messages.at(-1)!.content, /合成笔记/u)
  assertCurrentContext(sent[0]!.input.messages, [])
  const offset = sim.requests.length
  const failed = await send()
  assert.equal(failed.status, 422, failed.text)
  assert.equal((await send()).status, 422)
  assert.equal(posts(offset).length, 1)
  assert.doesNotMatch(sent[0]!.input.messages[0]!.content, /优先使用模型原生 Tool Calling/u)
})
test('拒绝非法模式、协议注入及结构化回执不一致', async () => {
  const { send, id } = await setup('structured-json')
  const start = sim.requests.length
  for (const options of [
    { toolMode: 'auto' },
    { parameters: { response_format: { type: 'json_object' } } },
    { toolMode: null },
  ]) {
    assert.equal((await send(options)).status, 400)
  }
  assert.equal(sim.requests.length, start)
  const structured = { actions: [edit], reply: '请确认' }
  for (const text of [
    '普通回复',
    JSON.stringify({ ...structured, reply: '冲突' }),
    JSON.stringify(structured).slice(0, -3),
  ]) {
    const offset = await fixture({ text, structured })
    const result = await send({ idempotencyKey: 'invalid-' + offset })
    assert.equal(result.status, 422, result.text)
    assert.equal(posts(offset).length, 0)
  }
  assert.deepEqual(await listChanges(h, sc, id), [])
})

test('IC-010 原生回退信号不能充当成功回复或触发额外送单', async () => {
  const { send, id } = await setup('native')
  const start = await fixture({ text: '__CANVAS_AGENT_JSON_FALLBACK__' })
  const result = await send({ messages: [{ role: 'user', content: '生成一张图片' }] })
  assert.equal(result.status, 422, result.text)
  assert.equal(
    sim.requests.slice(start).filter((r) => r.method === 'POST' && r.path === '/v1/models/invocations')
      .length,
    1,
  )
  assert.deepEqual(await listChanges(h, sc, id), [])
})

test('自动模式拒绝缺少文本生成能力的模型，不送单或生成提案', async () => {
  const { send, id } = await setup('auto')
  const configVersion = sim.publish(sc.group.namespace, 'canvas-update', {
    capabilities: ['other.capability'],
  })
  const start = sim.requests.length
  const res = await send({ selectedNodeIds: [], expectedModel: { ...model, configVersion } })
  assert.equal(res.status, 403, res.text)
  assert.equal(posts(start).length, 0)
  assert.deepEqual(await listChanges(h, sc, id), [])
})

function declareModes(jsonSchema: boolean, promptJson: boolean, nativeTools = false) {
  seedLProfile(sim, sc.group.namespace, {
    profileKey: 'canvas-update',
    modelId: model.modelId,
    provider: 'bailian',
    chatModes: syntheticModes({ jsonSchema, promptJson, nativeTools }),
  })
}
test('SH-AI-MODE 多工具保留参数，自动首次跳过原生和严格', async () => {
  declareModes(true, true)
  const { send } = await setup('auto')
  const start = sim.requests.length
  await send({ selectedNodeIds: [] })
  const sent = posts(start)
  assert.equal(sent.length, 1)
  assert.equal(sent[0]!.input.tools, undefined)
  assert.equal(sent[0]!.input.responseFormat?.type, 'json_schema')
  assert.doesNotMatch(JSON.stringify(sent[0]!.input.responseFormat), /"strict"/u)
})
test('SH-AI-MODE 严格不可保真及强制不可用协议均零送单', async () => {
  declareModes(false, false)
  const { send } = await setup('auto')
  const start = sim.requests.length
  for (const toolMode of ['strict-json', 'native', 'structured-json', 'prompt-json', 'auto']) {
    const result = await send({ toolMode, selectedNodeIds: [], idempotencyKey: 'deny-' + toolMode })
    assert.equal(result.status, 400, result.text)
    assert.match(result.text, /严格|未声明|不支持/u)
  }
  assert.equal(posts(start).length, 0)
})

test('SH-AI-MODE 多工具逐项校验必填、可选和嵌套参数，错误批次不留提案', async () => {
  declareModes(true, true)
  const { send, id } = await setup('auto', ['update_node', 'create_text_node', 'update_text_node'])
  const create = {
    tool: 'create_text_node',
    arguments: { title: '标题', content: '合成文本', sourceNodeIds: [] },
  }
  for (const args of [
    { title: '漏正文' },
    { ...create.arguments, position: { x: 1 } },
    { ...create.arguments, position: { x: 1, y: 2 } },
    { ...create.arguments, sourceNodeIds: [12] },
    edit.arguments,
  ]) {
    const structured = { reply: '确认', actions: [edit, { tool: create.tool, arguments: args }] }
    const index = await fixture({ structured, text: JSON.stringify(structured) })
    const res = await send({ selectedNodeIds: [], idempotencyKey: 'bad-' + index })
    assert.equal(res.status, 400, res.text)
  }
  assert.deepEqual(await listChanges(h, sc, id), [])
  const structured = { reply: '确认', actions: [edit, create] }
  await fixture({ structured, text: JSON.stringify(structured) })
  const res = await send({ selectedNodeIds: [] })
  assert.equal(res.status, 200, res.text)
  assert.equal((await listChanges(h, sc, id)).length, 1)
  assert.equal((await openAssistantCanvas(h, sc, id)).version, 1)
})

test('SH-AI-MODE 原生完整信号只额外提交一次已声明的提示词 JSON', async () => {
  declareModes(false, true, true)
  const { send } = await setup('auto')
  const start = await fixture({ text: '__CANVAS_AGENT_JSON_FALLBACK__' })
  const result = await send({ selectedNodeIds: [] })
  assert.equal(result.status, 422, result.text)
  const sent = posts(start)
  assert.equal(sent.length, 1)
  assert.deepEqual(sent[0]!.input.responseFormat, { type: 'prompt_json' })
  assert.equal(sent[0]!.input.tools, undefined)
})

test('IC-010 模型只可改标题，布局扩展参数整批拒绝且不留提案', async () => {
  const { send, id } = await setup('prompt-json', ['update_node', 'arrange_nodes'])
  const title = { nodeId: 'text-1', title: '新标题' }
  for (const [tool, args, mode] of invalidLayoutActions(title)) {
    const start = await fixture({
      text: JSON.stringify({ reply: '待确认', actions: [{ tool, arguments: args }] }),
    })
    const input = { idempotencyKey: 'layout-' + start, turnScope: { mode } }
    const result = await send(input)
    assert.equal(result.status, 400, result.text)
    // fixture 覆盖首个响应，模拟器只记录之后的真实请求。
    assert.equal(posts(start).length, 0)
    assert.deepEqual(await listChanges(h, sc, id), [])
  }
  await fixture({
    text: JSON.stringify({ reply: '待确认', actions: [{ tool: 'update_node', arguments: title }] }),
  })
  assert.equal((await send()).status, 200)
  assert.equal((await listChanges(h, sc, id)).length, 1)
  assert.equal((await openAssistantCanvas(h, sc, id)).version, 1)
})
