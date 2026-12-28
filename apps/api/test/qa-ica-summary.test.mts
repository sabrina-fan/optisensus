import { SIM005_VERSION } from './support/mp-005-simulator-types.mts'
import { createHash } from 'node:crypto'
import assert from 'node:assert/strict'
import { after, test } from 'node:test'
import {
  apiCall,
  assistantPath,
  createAssistantCanvas,
  runAssistant,
  listChanges,
  canvasDoc,
  canvasBase,
  createGrant,
  revokeGrant,
} from './support/canvas-assistant-http.mts'
import { invocationOf, submitBody } from './support/mp-005-test-support.mts'
import { runBody, startAssistantSuite } from './support/canvas-assistant-suite.mts'
const { harness, initial: sc } = await startAssistantSuite()
after(() => harness.close())
const sim = harness.simulator
const profileKey = 'canvas-chat'
const model = { modelId: 'vendor-l-canvas-chat-v1', configVersion: 1 }
const compression = { accepted: true, canvasVersion: 1, ...model }
function posts(start: number) {
  return sim.requests
    .slice(start)
    .filter((r) => r.method === 'POST')
    .map(
      (r) =>
        r.body as {
          expectedModel: unknown
          idempotencyKey: string
          input: {
            historyRange?: { start: number; end: number }
            tools?: unknown
            messages: { role: string; content: string }[]
          }
        },
    )
}
// 单笔检查点场景保留十轮完整长原文，近期六轮与三册正文和 48000 字节检查点同窗。
async function longDialog(fullLength = false) {
  const { id } = await createAssistantCanvas(harness, sc)
  for (let i = 1; i <= 16; i++) {
    const r = await runAssistant(harness, sc, id, {
      ...runBody(undefined, profileKey, '雪夜' + i + '号' + '雪'.repeat(fullLength || i <= 10 ? 3980 : 2000)),
      idempotencyKey: 's' + i,
      ...(i > 1 ? { previousTurnKey: 's' + (i - 1) } : {}),
    })
    assert.equal(r.status, 200)
  }
  return id
}
const request = {
  ...runBody(undefined, profileKey, '现在继续'),
  previousTurnKey: 's16',
  idempotencyKey: 's17',
  compression,
}
test('IC-010 长期检查点仅压超窗完整轮次，丢回执查单，回看原文，续轮不重复收费', async () => {
  const id = await longDialog()
  const start = sim.requests.length
  sim.loseNextResponseAfterCommit()
  const r = await runAssistant(harness, sc, id, request)
  assert.equal(r.status, 200, r.text.slice(0, 200))
  assert.match(r.text, /"checkpointThrough":10/u)
  assert.match(r.text, /"contextStart":11/u)
  assert.match(r.text, /"kind":"checkpoint"/u)
  assert.deepEqual((await runAssistant(harness, sc, id, request)).body, r.body)
  const calls = posts(start)
  assert.equal(calls.length, 2)
  const summary = calls[0]!
  assert.deepEqual(summary.expectedModel, model)
  assert.equal(summary.input.tools, undefined)
  assert.equal(
    createHash('sha256').update(summary.input.messages[0]!.content).digest('hex'),
    'a0023d32d84dfe880d7e266188109aa06378b94742eebf4afce745f8e00be302',
  )
  assert.match(summary.input.messages[0]!.content, /生成画布 Agent 的长期对话检查点/u)
  assert.match(summary.input.messages[1]!.content, /【旧检查点】\n无[\s\S]*雪夜1号/u)
  assert.match(summary.input.messages[1]!.content, /雪夜10号/u)
  assert.doesNotMatch(JSON.stringify(summary), /雪夜11号|现在继续/u)
  assert.notEqual(calls[1]?.idempotencyKey, summary.idempotencyKey)
  assert.match(calls[1]!.input.messages[1]!.content, /【长期对话检查点】\nsynthetic:/u)
  const history = await apiCall(harness, sc, assistantPath(sc.group, id, '/history'), {
    method: 'POST',
    body: { profileKey, ...model, canvasVersion: 1, turnKey: 's17' },
  })
  assert.equal((history.body as { turns: unknown[] }).turns.length, 17)
  assert.match(history.text, /雪夜1号/u)
  assert.match(history.text, /"checkpointThrough":10/u)
  assert.doesNotMatch(history.text, /【旧检查点】|invocationId/u)
  assert.equal((await runAssistant(harness, sc, id, { ...request, compression: undefined })).status, 400)
  assert.equal(
    (
      await runAssistant(harness, sc, id, {
        ...request,
        compression: undefined,
        previousTurnKey: 's17',
        idempotencyKey: 's18',
      })
    ).status,
    200,
  )
  assert.equal(posts(start).length, 3)
  assert.match(posts(start)[2]!.input.messages[1]!.content, /【长期对话检查点】/u)
  assert.deepEqual(await listChanges(harness, sc, id), [])
})
async function fixture(output: unknown, profile = profileKey) {
  const r = await harness.api(sc, '/invocations', {
    method: 'POST',
    body: submitBody('fixture-' + sim.requests.length, { profileKey: profile }),
  })
  sim.overrideNext(202, {
    contractVersion: SIM005_VERSION,
    traceId: 'trace-sum',
    replayed: false,
    invocation: { ...invocationOf(r, 202), output },
  })
}
async function stepDialog() {
  const doc = canvasDoc()
  Object.assign(doc.nodes[0]!.metadata, { content: '风'.repeat(4000), prompt: '灯'.repeat(400) })
  const created = await apiCall(harness, sc, canvasBase(sc.group), {
    method: 'POST',
    body: { document: doc, name: '步骤' },
  })
  assert.equal(created.status, 201)
  const { id } = (created.body as { canvas: { id: string } }).canvas
  const { grant } = await createGrant(harness, sc, id, {
    allowedTools: ['get_node'],
    allowedNodeIds: ['text-1'],
  })
  const profile = 'canvas-get-node'
  const body = {
    ...runBody(grant.id, profile, '核对雪夜'),
    idempotencyKey: 'batch',
    compression: { ...compression, modelId: 'vendor-l-canvas-get-node-v1' },
  }
  const toolCalls = Array.from({ length: 16 }, (_, i) => ({
    id: 'call-' + i,
    name: 'get_node',
    arguments: { nodeId: 'text-1' },
  }))
  await fixture({ text: '', toolCalls }, profile)
  const start = sim.requests.length
  const r = await runAssistant(harness, sc, id, body)
  return { id, grant, body, start, r, profile }
}
test('IC-010 步骤摘要随上下文续轮，重开仍展示原文和真实回答', async () => {
  const { id, grant, profile, r, start } = await stepDialog()
  assert.equal(r.status, 200)
  const next = await runAssistant(harness, sc, id, {
    ...runBody(grant.id, profile, '继续检查'),
    idempotencyKey: 'follow',
    previousTurnKey: 'batch',
  })
  assert.equal(next.status, 200)
  const calls = posts(start)
  assert.equal(calls.length, 7)
  assert.equal(calls[6]!.input.messages.at(-1)?.role, 'tool')
  const messages = calls[5]!.input.messages
  assert.match(messages[1]!.content, /核对雪夜[\s\S]*【本轮执行记录】/u)
  assert.doesNotMatch(JSON.stringify(messages), /call-15/u)
  const page = await apiCall(harness, sc, assistantPath(sc.group, id, '/history'), {
    method: 'POST',
    body: {
      grantId: grant.id,
      profileKey: profile,
      modelId: 'vendor-l-canvas-get-node-v1',
      configVersion: 1,
      canvasVersion: 1,
      turnKey: 'follow',
    },
  })
  assert.match(page.text, /核对雪夜/u)
  assert.doesNotMatch(page.text, /【本轮执行记录】/u)
})
test('IC-010 超窗只读工具批使用步骤摘要，保留真实回执和本轮上下文', async () => {
  const { id, grant, body, start, r } = await stepDialog()
  assert.equal(r.status, 200, r.text.slice(0, 200))
  const calls = posts(start)
  assert.equal(calls.length, 5)
  assert.equal(calls[4]!.input.messages.at(-1)?.role, 'tool')
  assert.equal((r.body as { reply: string }).reply, '已读取画布')
  const summaries = [calls[1]!.input, calls[2]!.input]
  for (const summary of summaries) assert.equal(summary.tools, undefined)
  assert.equal(
    createHash('sha256').update(summaries[0]!.messages[0]!.content).digest('hex'),
    '64199e11f78c0dfd09028447dffe029b7120292897041f99219c11cd32231f39',
  )
  const summaryText = summaries.map((summary) => summary.messages[1]!.content).join('\n')
  assert.match(summaryText, /【用户需求】\n核对雪夜[\s\S]*"toolCallId":"call-0"/u)
  assert.match(summaryText, /"toolCallId":"call-15"/u)
  assert.match(summaries[1]!.messages[1]!.content, /【已有续跑摘要】\n(?!无)/u)
  assert.doesNotMatch(summaryText, /canvasContext|第二段|text-2/u)
  const resumed = JSON.stringify(calls[3]?.input.messages)
  assert.match(resumed, /【本轮执行记录】/u)
  assert.match(resumed, /当前真实画布上下文/u)
  assert.doesNotMatch(resumed, /call-15/u)
  assert.equal((r.body as { toolResults: unknown[] }).toolResults.length, 17)
  assert.match(r.text, /"kind":"steps"/gu)
  await revokeGrant(harness, sc, id, grant.id)
  assert.equal((await runAssistant(harness, sc, id, body)).status, 403)
  assert.equal(posts(start).length, 5)
})
test('IC-010 缺少同意、档案不一致、其他账号、越权选点和撤权时不发送归档内容', async () => {
  const id = await longDialog()
  const member = await harness.addMember(sc)
  const start = sim.requests.length
  for (const change of [
    { accepted: false },
    { canvasVersion: 2 },
    { configVersion: 2 },
    { modelId: 'unknown' },
    { text: '伪造检查点' },
  ]) {
    const response = await runAssistant(harness, sc, id, {
      ...request,
      compression: { ...compression, ...change },
    })
    assert.ok(response.status >= 400)
  }
  assert.equal((await runAssistant(harness, sc, id, { ...request, idempotencyKey: undefined })).status, 400)
  assert.equal((await runAssistant(harness, sc, id, request, member.cookie)).status, 403)
  assert.equal((await runAssistant(harness, sc, id, { ...request, selectedNodeIds: ['text-2'] })).status, 403)
  sim.setAuthorization(sc.group.namespace, profileKey, 'revoked', null)
  try {
    assert.ok((await runAssistant(harness, sc, id, request)).status >= 400)
    assert.equal(posts(start).length, 0)
  } finally {
    sim.setAuthorization(sc.group.namespace, profileKey, 'active', null)
  }
})
test('IC-010 摘要失败停止主调用，原文仍可读，同键重试查原单，下一次只归档新增旧轮', async () => {
  const id = await longDialog()
  const start = sim.requests.length
  sim.failNextSubmit(503, 'PLATFORM_UNAVAILABLE')
  const failed = await runAssistant(harness, sc, id, request)
  assert.equal(failed.status, 422)
  assert.match(failed.text, /摘要未完成.*原文保留/u)
  assert.equal(posts(start).length, 1)
  const first = await apiCall(harness, sc, assistantPath(sc.group, id, '/history'), {
    method: 'POST',
    body: { profileKey, ...model, canvasVersion: 1, turnKey: 's1' },
  })
  assert.match(first.text, /雪夜1号/u)
  const [one, two] = await Promise.all([
    runAssistant(harness, sc, id, request),
    runAssistant(harness, sc, id, request),
  ])
  assert.equal(one.status, 200, one.text.slice(0, 200))
  assert.deepEqual(one.body, two.body)
  assert.equal(posts(start).length, 3)
  assert.equal(posts(start)[0]?.idempotencyKey, posts(start)[1]?.idempotencyKey)
  const next = {
    ...request,
    ...runBody(undefined, profileKey, '蓝'.repeat(3980)),
    previousTurnKey: 's17',
    idempotencyKey: 's18',
  }
  assert.equal((await runAssistant(harness, sc, id, next)).status, 200)
  let updated = await runAssistant(harness, sc, id, {
    ...request,
    previousTurnKey: 's18',
    idempotencyKey: 's19',
  })
  for (let number = 20; number <= 23; number++) {
    if ((updated.body as { checkpointThrough: number }).checkpointThrough > 10) break
    updated = await runAssistant(harness, sc, id, {
      ...request,
      ...runBody(undefined, profileKey, '后续' + number + '号' + '蓝'.repeat(3980)),
      previousTurnKey: 's' + (number - 1),
      idempotencyKey: 's' + number,
    })
    assert.equal(updated.status, 200, updated.text.slice(0, 200))
  }
  assert.equal(updated.status, 200)
  assert.ok(
    (updated.body as { checkpointThrough: number }).checkpointThrough > 10,
    updated.text.slice(0, 200),
  )
  const archive = posts(start).at(-2)!.input.messages[1]!.content
  assert.match(archive, /【旧检查点】\nsynthetic:[\s\S]*雪夜11号/u)
  assert.doesNotMatch(archive, /雪夜[1-9]号|雪夜10号/u)
})
test('IC-010 拒绝摘要夹带工具、动作、空文和本机路径，不写提案或继续调用', async () => {
  const id = await longDialog()
  const base = await harness.api(sc, '/invocations', {
    method: 'POST',
    body: submitBody('summary-output', { profileKey }),
  })
  const call = { id: 'write', name: 'delete_node', arguments: { nodeId: 'text-1' } }
  const invalid = [
    { text: '', toolCalls: [] },
    { text: '提案', toolCalls: [call] },
    { text: JSON.stringify({ actions: [call] }) },
    { text: '/tmp/synthetic-only' },
  ]
  for (const [i, output] of invalid.entries()) {
    // 由本地能力查询的响应事件安排下一次合成回执，保留真实网关校验。
    sim.setCapabilityExtra({
      get displayName() {
        sim.setCapabilityExtra(undefined)
        sim.overrideNext(202, {
          contractVersion: SIM005_VERSION,
          traceId: 'trace-sum',
          replayed: false,
          invocation: { ...invocationOf(base, 202), output },
        })
        return '合成模型'
      },
    })
    const start = sim.requests.length
    const response = await runAssistant(harness, sc, id, { ...request, idempotencyKey: 'invalid-' + i })
    assert.equal(response.status, 422)
    assert.doesNotMatch(response.text, /delete_node|synthetic-only/u)
    assert.equal(posts(start).length, 1)
  }
  assert.deepEqual(await listChanges(harness, sc, id), [])
})
test('IC-010 摘要已计量后档案不可用，停止主调用，恢复授权后按原键查回摘要', async () => {
  const id = await longDialog()
  const start = sim.requests.length
  sim.setCapabilityExtra({
    get available() {
      return posts(start).length === 0
    },
  })
  try {
    const blocked = await runAssistant(harness, sc, id, request)
    assert.equal(blocked.status, 403)
    assert.equal(posts(start).length, 1)
  } finally {
    sim.setCapabilityExtra(undefined)
  }
  const restored = await runAssistant(harness, sc, id, request)
  assert.equal(restored.status, 200, restored.text.slice(0, 120))
  assert.equal(posts(start).length, 2)
  assert.match(posts(start)[1]!.input.messages[1]!.content, /【长期对话检查点】/u)
  const { summaries } = restored.body as {
    summaries: { invocationId: string; usage: { totalTokens: number } }[]
  }
  assert.equal(summaries.length, 1)
  assert.equal(summaries[0]?.usage.totalTokens, 6)
  assert.ok(sim.invocation(sc.group.namespace, summaries[0]!.invocationId))
})

test('IC-010 两笔检查点逐段归档后仍能翻页回看首轮原文', async () => {
  const id = await longDialog(true)
  const start = sim.requests.length
  const r = await runAssistant(harness, sc, id, request)
  assert.equal(r.status, 200)
  const calls = posts(start)
  assert.equal(calls.length, 3)
  assert.match(calls[0]!.input.messages[1]!.content, /雪夜1号[\s\S]*雪夜10号/u)
  assert.doesNotMatch(calls[0]!.input.messages[1]!.content, /雪夜11号/u)
  const second = calls[1]!.input.messages[1]!.content
  assert.match(second, /【旧检查点】\nsynthetic:[\s\S]*雪夜11号[\s\S]*雪夜13号/u)
  assert.doesNotMatch(second, /雪夜10号|雪夜14号/u)
  const history = await apiCall(harness, sc, assistantPath(sc.group, id, '/history'), {
    method: 'POST',
    body: { profileKey, ...model, canvasVersion: 1, turnKey: 's17' },
  })
  assert.equal(history.status, 200)
  assert.match(history.text, /"checkpointThrough":13/u)
  const earlier = (history.body as { earlier: string }).earlier
  assert.equal(earlier, 's1')
  const first = await apiCall(harness, sc, assistantPath(sc.group, id, '/history'), {
    method: 'POST',
    body: { profileKey, ...model, canvasVersion: 1, turnKey: earlier },
  })
  assert.match(first.text, /雪夜1号/u)
  assert.deepEqual((await runAssistant(harness, sc, id, request)).body, r.body)
  assert.equal(posts(start).length, 3)
})
