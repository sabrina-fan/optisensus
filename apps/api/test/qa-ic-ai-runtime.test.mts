import assert from 'node:assert/strict'
import { after, before, test } from 'node:test'
import { system } from './ic-010-parity-prompt.mts'
import {
  GET_NODE_TOOL,
  NO_GRANT_SYSTEM,
  createIcCanvas,
  createIcGrant,
  expectedModelContext,
  expectedUserMessage,
  runBody,
  type JsonRecord,
} from './support/qa-ai-egress-matrix.mts'
import { assertNoInternalLeak } from './support/canvas-assistant-http.mts'
import {
  plainReply,
  startQaAiRuntime,
  toolCallReply,
  type ApiResponse,
  type BusinessSummary,
  type QaAiRuntime,
  type VendorCall,
} from './qa-ic-ai-runtime-fixture.mts'

let runtime: QaAiRuntime

before(async () => {
  assert.ok(process.env.OPTISENSUS_RUNTIME_ROOT, '须指定已构建的本机中台工作树')
  runtime = await startQaAiRuntime()
})

after(async () => {
  if (!runtime) return
  await runtime.dispose()
  assert.equal(runtime.exists(), false, '测试临时工作区应已清理')
})

function expectError(response: ApiResponse, status: number, code: string): void {
  assert.equal(response.status, status, response.text)
  assert.equal((response.body as JsonRecord).code, code, response.text)
  assert.deepEqual(Object.keys(response.body as object).sort(), ['code', 'message'], response.text)
}

function expectVendorCall(call: VendorCall | undefined, label: string): void {
  assert.ok(call, `${label} 缺少供应商请求`)
  assert.equal(call.accepted, true, `${label} 请求未按合成凭据送达模拟百炼`)
  assert.equal(call.method, 'POST', `${label} 方法不符`)
  assert.equal(call.path, '/chat/completions', `${label} 路径不符`)
  assert.equal(call.authorization, `Bearer ${runtime.vendor.secret}`, `${label} 鉴权方式不符`)
  assert.ok(call.body, `${label} 请求体为空`)
  assert.equal(call.body.model, runtime.modelId, `${label} 模型不符`)
}

function addedReservations(before: BusinessSummary, after: BusinessSummary): BusinessSummary['reservations'] {
  const existing = new Set(before.reservations.map((row) => row.id))
  return after.reservations.filter((row) => !existing.has(row.id) && row.model === runtime.modelId)
}

async function assertMetering(before: BusinessSummary, after: BusinessSummary, expectedCalls: number) {
  const added = addedReservations(before, after)
  assert.equal(added.length, expectedCalls, '每次真实模型调用应恰有一条业务预留')
  const usageIds = added.map((row) => row.usageId)
  for (const usageId of usageIds) assert.equal(typeof usageId, 'string', '预留缺少中台用量关联')
  assert.equal(new Set(usageIds).size, expectedCalls, '不同模型调用不得复用同一用量 ID')
  for (const reservation of added) {
    assert.equal(reservation.unit, 'total_tokens')
    assert.equal(reservation.status, 'reserved')
    assert.equal(reservation.estimatedAmount, 100)
    assert.equal(reservation.measuredQuantity, null)
    assert.equal(reservation.settledAmount, 0)
    assert.equal(reservation.releaseReason, null)
    const entries = after.ledgerEntries.filter((entry) => entry.reservationId === reservation.id)
    assert.deepEqual(entries.map((entry) => entry.kind).sort(), ['reserve', 'review'])
    const reserve = entries.find((entry) => entry.kind === 'reserve')
    const review = entries.find((entry) => entry.kind === 'review')
    assert.equal(reserve?.reservedDelta, 100)
    assert.equal(reserve?.settledDelta, 0)
    assert.equal(review?.reason, 'platform_usage_unknown')
    assert.equal(review?.reservedDelta, 0)
    assert.equal(review?.settledDelta, 0)
  }
  const accountBefore = before.accounts.find(
    (row) => row.model === runtime.modelId && row.unit === 'total_tokens',
  )
  const accountAfter = after.accounts.find(
    (row) => row.model === runtime.modelId && row.unit === 'total_tokens',
  )
  assert.ok(accountBefore && accountAfter, '缺少测试模型预算账户')
  assert.equal(accountAfter.reservedAmount - accountBefore.reservedAmount, expectedCalls * 100)
  assert.equal(accountAfter.settledAmount, accountBefore.settledAmount)
  assert.equal(after.totals.settledAmount, before.totals.settledAmount)
  assert.equal(after.totals.reservedAmount - before.totals.reservedAmount, expectedCalls * 100)
  assert.equal(before.totals.availableAmount - after.totals.availableAmount, expectedCalls * 100)
  assert.equal(after.counts.reservations - before.counts.reservations, expectedCalls)
  assert.equal(after.counts.ledgerEntries - before.counts.ledgerEntries, expectedCalls * 2)
  for (const usageId of usageIds) {
    assert.ok(usageId)
    const detail = await runtime.platformUsageDetail(usageId)
    assert.equal(detail.subjectKind, 'model_invocation')
    assert.equal(typeof detail.subjectId, 'string')
    assert.equal(detail.state, 'unknown', '未确认供应商费用的用量不得冒充已结清')
    assert.equal(detail.quantity, 0)
    const receipts = detail.receipts
    assert.ok(Array.isArray(receipts) && receipts.length === 1, '中台应只保留一份模型用量回执')
    const receipt = receipts[0] as JsonRecord
    assert.equal(receipt.usageId, usageId)
    assert.equal(receipt.provider, 'bailian')
    assert.equal(receipt.outcome, 'succeeded')
    assert.equal(typeof receipt.providerRequestId, 'string')
    const totals = detail.totals as { unit: string; measured: number | null; unknownCount: number }[]
    const measured = (unit: string) => totals.find((row) => row.unit === unit)
    assert.equal(measured('input_tokens')?.measured, 4)
    assert.equal(measured('output_tokens')?.measured, 2)
    assert.equal(measured('total_tokens')?.measured, 6)
    assert.equal(measured('total_tokens')?.unknownCount, 0)
  }
  return added
}

function assertRedacted(responses: ApiResponse[], label: string): void {
  const forbiddenTexts = [
    runtime.vendor.secret,
    runtime.credentialKey,
    runtime.credentialAlias,
    runtime.group.namespace,
    runtime.gatewayUrl,
    runtime.platformUrl,
    runtime.businessUrl,
    'authorization',
    'Authorization',
    'Bearer ',
    'ownerNamespace',
    'owner_namespace',
    'credentialAlias',
    'BEGIN PRIVATE KEY',
  ]
  const forbiddenKeys = new Set([
    'authorization',
    'credentialAlias',
    'namespace',
    'ownerNamespace',
    'owner_namespace',
    'secret',
    'tokenHash',
    'signature',
    'privateKey',
    'cookie',
  ])
  function scanKeys(value: unknown, path: string): void {
    if (Array.isArray(value)) {
      value.forEach((item, index) => scanKeys(item, `${path}[${index}]`))
      return
    }
    if (!value || typeof value !== 'object') return
    for (const [key, nested] of Object.entries(value)) {
      assert.ok(!forbiddenKeys.has(key), `${label} 在 ${path}.${key} 泄露内部字段`)
      scanKeys(nested, `${path}.${key}`)
    }
  }
  for (const [index, response] of responses.entries()) {
    assertNoInternalLeak(response, [runtime.vendor.secret, runtime.credentialAlias])
    for (const text of forbiddenTexts) {
      assert.ok(!response.text.includes(text), `${label}[${index}] 泄露受限内容 ${text}`)
    }
    scanKeys(response.body, `${label}[${index}]`)
  }
}

test('IC-010 工具历史经真实中台转换后到达百炼，业务与中台计量一致', async (t) => {
  const canvasId = await createIcCanvas(runtime.ctx, runtime.group)
  const grantId = await createIcGrant(runtime.ctx, runtime.group, canvasId)
  const context = expectedModelContext(canvasId, ['text-1'])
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
  const mappingOnly =
    '读取节点正文\n\n本次输入中的节点占位与真实节点一一对应，请按占位分别理解和操作：文本1 → 节点 text-1（合成笔记）'
  const toolDefinition = [{ type: 'function', function: GET_NODE_TOOL }]

  const before = await runtime.summary()
  const callsBefore = runtime.vendor.calls.length
  runtime.vendor.script(
    toolCallReply('get_node', { nodeId: 'text-1' }, 'qa-ic-ai-call-1'),
    plainReply('已读取画布'),
    plainReply('继续说明'),
  )
  const firstRequest = {
    ...runBody(runtime.profileKey, '读取节点正文'),
    grantId,
    idempotencyKey: 'qa-ic-ai-history-1',
    selectedNodeIds: ['text-1'],
    toolMode: 'native',
  }
  const first = await runtime.runAssistant(canvasId, firstRequest)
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

  const calls = runtime.vendor.calls.slice(callsBefore)
  assert.equal(calls.length, 3, '首轮两步工具调用及续轮应各只发送一次')
  for (const [index, call] of calls.entries()) expectVendorCall(call, `工具历史调用 ${index + 1}`)

  const firstBody = calls[0]!.body!
  assert.deepEqual(Object.keys(firstBody).sort(), ['messages', 'model', 'tool_choice', 'tools'])
  assert.deepEqual(firstBody.tools, toolDefinition)
  assert.equal(firstBody.tool_choice, 'auto')
  assert.equal(Object.hasOwn(firstBody, 'historyRange'), false)
  assert.equal(Object.hasOwn(firstBody, 'toolHistory'), false)
  assert.deepEqual(firstBody.messages, [
    { role: 'system', content: system },
    { role: 'user', content: expectedUserMessage('读取节点正文', canvasId, ['text-1']) },
  ])

  const secondBody = calls[1]!.body!
  assert.deepEqual(secondBody.tools, toolDefinition)
  assert.equal(secondBody.tool_choice, 'auto')
  assert.equal(Object.hasOwn(secondBody, 'toolHistory'), false)
  assert.deepEqual(secondBody.messages, [
    { role: 'system', content: system },
    { role: 'user', content: mappingOnly },
    {
      role: 'assistant',
      content: null,
      tool_calls: [
        {
          id: 'qa-ic-ai-call-1',
          type: 'function',
          function: { name: 'get_node', arguments: JSON.stringify({ nodeId: 'text-1' }) },
        },
      ],
    },
    {
      role: 'tool',
      tool_call_id: 'qa-ic-ai-call-1',
      name: 'get_node',
      content: JSON.stringify({ ...nodeResult, canvasContext: context }),
    },
  ])

  const thirdBody = calls[2]!.body!
  assert.deepEqual(thirdBody.tools, toolDefinition)
  assert.equal(thirdBody.tool_choice, 'auto')
  assert.deepEqual(thirdBody.messages, [
    { role: 'system', content: system },
    { role: 'user', content: mappingOnly },
    {
      role: 'assistant',
      content: null,
      tool_calls: [
        {
          id: 'qa-ic-ai-call-1',
          type: 'function',
          function: { name: 'get_node', arguments: JSON.stringify({ nodeId: 'text-1' }) },
        },
      ],
    },
    { role: 'tool', tool_call_id: 'qa-ic-ai-call-1', name: 'get_node', content: JSON.stringify(nodeResult) },
    { role: 'assistant', content: '已读取画布' },
    { role: 'user', content: expectedUserMessage('继续说明', canvasId, ['text-1']) },
  ])

  const after = await runtime.summary()
  const added = await assertMetering(before, after, 3)
  assertRedacted([first, second], '工具历史响应')
  t.diagnostic(
    JSON.stringify({
      supplierRequests: calls.length,
      reservations: added.length,
      pendingReservations: added.filter((row) => row.status === 'reserved').length,
      measuredTokensPerCall: 6,
      usageIds: added.map((row) => row.usageId),
    }),
  )
})

test('IC-010 意图分流经业务与中台送到百炼，并分别计量', async (t) => {
  const canvasId = await createIcCanvas(runtime.ctx, runtime.group)
  const before = await runtime.summary()
  const callsBefore = runtime.vendor.calls.length
  const responses: ApiResponse[] = []
  const prompts = [
    {
      key: 'neutral',
      content: '  你好\n',
      check: (prompt: string) => assert.equal(prompt, NO_GRANT_SYSTEM),
    },
    {
      key: 'script',
      content: '写一段剧本',
      check: (prompt: string) => assert.equal(prompt, NO_GRANT_SYSTEM),
    },
    {
      key: 'image',
      content: '生成一张图片',
      check: (prompt: string) => {
        assert.match(prompt, /【图片创作】.*构图/u)
        assert.doesNotMatch(prompt, /【剧情与剧本 Skill/u)
      },
    },
    {
      key: 'video',
      content: '生成视频',
      check: (prompt: string) => {
        assert.match(prompt, /【视频创作】.*时长/u)
        assert.match(prompt, /【单镜头】/u)
        assert.doesNotMatch(prompt, /【图片创作】|【剧情与剧本 Skill/u)
      },
    },
    {
      key: 'audio',
      content: '配音并朗读',
      check: (prompt: string) => {
        assert.match(prompt, /【声音创作】.*音色/u)
        assert.doesNotMatch(prompt, /【剧情与剧本 Skill/u)
      },
    },
    {
      key: 'board',
      content: '按照分镜拼图生成多镜头广告片，生成视频',
      check: (prompt: string) => {
        assert.match(
          prompt,
          /【剧情与剧本 Skill[\s\S]+【图片创作】[\s\S]+【分镜画面】[\s\S]+【视频创作】[\s\S]+【多镜头】/u,
        )
        assert.doesNotMatch(prompt, /【单镜头】/u)
      },
    },
  ]

  const observedPrompts = new Map<string, string>()
  for (const [index, entry] of prompts.entries()) {
    const reply = `意图回应-${index + 1}`
    const callStart = runtime.vendor.calls.length
    runtime.vendor.script(plainReply(reply))
    const response = await runtime.runAssistant(canvasId, {
      ...runBody(runtime.profileKey, entry.content),
      idempotencyKey: 'qa-ic-ai-intent-' + entry.key,
      toolMode: 'native',
    })
    responses.push(response)
    assert.equal(response.status, 200, response.text)
    assert.equal((response.body as JsonRecord).reply, reply)
    const calls = runtime.vendor.calls.slice(callStart)
    assert.equal(calls.length, 1, `${entry.key} 应只发出一次供应商请求`)
    expectVendorCall(calls[0], `意图 ${entry.key}`)
    const body = calls[0]!.body!
    assert.deepEqual(Object.keys(body).sort(), ['messages', 'model'])
    assert.equal(Object.hasOwn(body, 'tools'), false)
    assert.equal(Object.hasOwn(body, 'tool_choice'), false)
    assert.equal(Object.hasOwn(body, 'historyRange'), false)
    assert.equal(Object.hasOwn(body, 'toolHistory'), false)
    assert.ok(Array.isArray(body.messages) && body.messages.length === 2)
    const messages = body.messages as { role: string; content: string }[]
    assert.equal(messages[0]?.role, 'system')
    assert.equal(messages[1]?.role, 'user')
    assert.equal(messages[1]?.content, entry.content, '用户原文含空白与换行应逐字送达')
    assert.equal(typeof messages[0]?.content, 'string')
    entry.check(messages[0]!.content)
    observedPrompts.set(entry.key, messages[0]!.content)
  }
  assert.notEqual(observedPrompts.get('script'), observedPrompts.get('image'))
  assert.notEqual(observedPrompts.get('image'), observedPrompts.get('video'))
  assert.notEqual(observedPrompts.get('video'), observedPrompts.get('audio'))
  assert.notEqual(observedPrompts.get('video'), observedPrompts.get('board'))

  const calls = runtime.vendor.calls.slice(callsBefore)
  assert.equal(calls.length, prompts.length)
  const after = await runtime.summary()
  const added = await assertMetering(before, after, prompts.length)
  assertRedacted(responses, '意图分流响应')
  t.diagnostic(
    JSON.stringify({
      prompts: prompts.map((entry) => entry.key),
      supplierRequests: calls.length,
      reservations: added.length,
      measuredTokensPerCall: 6,
      totalMeasuredTokens: added.length * 6,
    }),
  )
})

test('IC-010 百炼原生回退信号拒绝且同键重试不重复送单或计量', async (t) => {
  const canvasId = await createIcCanvas(runtime.ctx, runtime.group)
  const grantId = await createIcGrant(runtime.ctx, runtime.group, canvasId)
  const before = await runtime.summary()
  const callsBefore = runtime.vendor.calls.length
  runtime.vendor.script(plainReply('__CANVAS_AGENT_JSON_FALLBACK__'))
  const request = {
    ...runBody(runtime.profileKey, '生成一张图片'),
    grantId,
    idempotencyKey: 'qa-ic-ai-native-fallback',
    toolMode: 'native',
  }

  const first = await runtime.runAssistant(canvasId, request)
  expectError(first, 422, 'ASSISTANT_INVOCATION_FAILED')
  assert.equal(runtime.vendor.calls.length - callsBefore, 1, '原生回退信号不得触发第二次供应商请求')
  expectVendorCall(runtime.vendor.calls[callsBefore], '回退信号首次请求')
  const fallbackBody = runtime.vendor.calls[callsBefore]!.body!
  assert.deepEqual(fallbackBody.tools, [{ type: 'function', function: GET_NODE_TOOL }])
  assert.equal(fallbackBody.tool_choice, 'auto')
  const afterFirst = await runtime.summary()
  const firstAdded = await assertMetering(before, afterFirst, 1)

  const retry = await runtime.runAssistant(canvasId, request)
  expectError(retry, 422, 'ASSISTANT_INVOCATION_FAILED')
  assert.equal(runtime.vendor.calls.length - callsBefore, 1, '同键重试不得再次送达供应商')
  const afterRetry = await runtime.summary()
  assert.deepEqual(addedReservations(afterFirst, afterRetry), [], '同键重试不得新增预留')
  assert.equal(afterRetry.totals.settledAmount, afterFirst.totals.settledAmount)
  assert.equal(afterRetry.counts.ledgerEntries, afterFirst.counts.ledgerEntries)
  assertRedacted([first, retry], '回退信号响应')
  t.diagnostic(
    JSON.stringify({
      status: first.status,
      code: (first.body as JsonRecord).code,
      supplierRequests: 1,
      retries: 1,
      reservations: firstAdded.length,
    }),
  )
})

test('IC-010 撤销画布助手授权后新请求与原单重放均被拒绝且无出站', async (t) => {
  const canvasId = await createIcCanvas(runtime.ctx, runtime.group)
  const grantId = await createIcGrant(runtime.ctx, runtime.group, canvasId)
  const before = await runtime.summary()
  const callsBefore = runtime.vendor.calls.length
  runtime.vendor.script(plainReply('已授权回复'))
  const allowedRequest = {
    ...runBody(runtime.profileKey, '说明画布'),
    grantId,
    idempotencyKey: 'qa-ic-ai-before-revoke',
    toolMode: 'native',
  }
  const allowed = await runtime.runAssistant(canvasId, allowedRequest)
  assert.equal(allowed.status, 200, allowed.text)
  assert.equal((allowed.body as JsonRecord).reply, '已授权回复')
  assert.equal(runtime.vendor.calls.length - callsBefore, 1)
  const afterAllowed = await runtime.summary()
  const added = await assertMetering(before, afterAllowed, 1)

  const revoked = await runtime.revokeGrant(canvasId, grantId)
  assert.equal(revoked.status, 200, revoked.text)
  assert.equal(((revoked.body as JsonRecord).grant as JsonRecord).status, 'revoked')
  const callsAtRevoke = runtime.vendor.calls.length
  const summaryAtRevoke = await runtime.summary()

  const denied = await runtime.runAssistant(canvasId, {
    ...runBody(runtime.profileKey, '继续说明'),
    grantId,
    idempotencyKey: 'qa-ic-ai-after-revoke',
    toolMode: 'native',
  })
  expectError(denied, 403, 'ASSISTANT_GRANT_REVOKED')
  const replayed = await runtime.runAssistant(canvasId, allowedRequest)
  expectError(replayed, 403, 'ASSISTANT_GRANT_REVOKED')
  assert.equal(runtime.vendor.calls.length, callsAtRevoke, '撤权后的拒绝请求不得产生供应商出站')
  const summaryAfterDenied = await runtime.summary()
  assert.deepEqual(summaryAfterDenied, summaryAtRevoke, '撤权后的拒绝请求不得写入预算或账本')
  assertRedacted([allowed, denied, replayed], '撤权响应')
  t.diagnostic(
    JSON.stringify({
      allowedStatus: allowed.status,
      deniedStatus: denied.status,
      replayStatus: replayed.status,
      supplierRequestsAfterRevoke: runtime.vendor.calls.length - callsAtRevoke,
      reservations: added.length,
    }),
  )
})
