import { seededOpeningId } from './support/qa-load-pricing.mts'
import { assistantPath } from './support/canvas-assistant-http.mts'
import assert from 'node:assert/strict'
import { createIcCanvas, createIcGrant, runBody } from './support/qa-ai-egress-matrix.mts'
import { assertMetering, assertRedacted, expectError } from './qa-ic-ai-runtime-assertions.mts'
import type { QaAiRuntime } from './qa-ic-ai-runtime-fixture.mts'
import {
  plainReply,
  toolCallReply,
  type BusinessSummary,
  type JsonRecord,
} from './qa-ic-ai-runtime-types.mts'

const signal = '__CANVAS_AGENT_JSON_FALLBACK__'
const answer = (reply: string) => plainReply(JSON.stringify({ actions: [], reply }))

async function scenario(runtime: QaAiRuntime, key: string) {
  const canvasId = await createIcCanvas(runtime.ctx, runtime.group)
  const grantId = await createIcGrant(runtime.ctx, runtime.group, canvasId)
  const before = await runtime.summary()
  const start = runtime.vendor.calls.length
  const body = {
    ...runBody(runtime.profileKey, '读取节点正文'),
    grantId,
    selectedNodeIds: ['text-1'],
    idempotencyKey: 'qa-ic-auto-' + key,
    toolMode: 'auto',
  }
  return {
    canvasId,
    grantId,
    before,
    send: (extra: JsonRecord = {}) => runtime.runAssistant(canvasId, { ...body, ...extra }),
    calls: () => runtime.vendor.calls.slice(start).map((call) => call.body!),
  }
}

export async function runAutoScenario(runtime: QaAiRuntime) {
  const { send, calls, before, canvasId } = await scenario(runtime, 'success')
  runtime.vendor.script(plainReply('  ' + signal + '\n'), answer('请查看节点'))
  const result = await send()
  assert.equal(result.status, 200, result.text)
  assert.equal((result.body as JsonRecord).reply, '请查看节点')
  const [first, second] = calls()
  assert.equal(calls().length, 2)
  assert.ok(Array.isArray(first?.tools))
  assert.ok(JSON.stringify(first.messages).includes(signal))
  assert.equal(first.response_format, undefined)
  assert.equal(second?.tools, undefined)
  assert.partialDeepStrictEqual(second?.response_format, {
    type: 'json_schema',
    json_schema: { name: 'canvas_actions' },
  })
  assert.doesNotMatch(JSON.stringify(second?.messages), /优先使用模型原生 Tool Calling/u)
  assert.ok(!JSON.stringify(second?.messages).includes(signal))
  const after = await runtime.summary()
  await assertMetering(runtime, before, after, 2)
  await auditCalls(runtime, canvasId, 2)
  assert.deepEqual((await send()).body, result.body)
  assert.equal(calls().length, 2)
  assert.deepEqual(await runtime.summary(), after)
  assertRedacted(runtime, [result], '自动切换')
  expectError(await send({ toolMode: 'native' }), 400, 'INVALID_ASSISTANT_INPUT')
}

async function auditCalls(runtime: QaAiRuntime, canvasId: string, count: number) {
  const res = await runtime.client.request(assistantPath(runtime.group, canvasId, '/audit'), {
    cookie: runtime.group.account.cookie,
  })
  assert.equal(res.status, 200, res.text)
  const rows = (res.body as { audit: { action: string; details: JsonRecord }[] }).audit.filter(
    (row) => row.action === 'assistant.model',
  )
  assert.equal(rows.length, count)
  assert.equal(new Set(rows.map((row) => row.details.invocationId)).size, count)
  assert.ok(!res.text.includes(signal))
}

export async function autoHistory(runtime: QaAiRuntime) {
  const { send, calls, before } = await scenario(runtime, 'history')
  runtime.vendor.script(
    toolCallReply('get_node', { nodeId: 'text-1' }, 'read-prior'),
    plainReply(signal),
    answer('已读取'),
    answer('继续'),
  )
  const first = await send()
  assert.equal(first.status, 200, first.text)
  assert.partialDeepStrictEqual(first.body, { reply: '已读取', toolResults: [{ name: 'get_node' }] })
  const second = await send({ previousTurnKey: 'qa-ic-auto-history', idempotencyKey: 'qa-ic-auto-next' })
  assert.equal(second.status, 200, second.text)
  assert.equal(calls().length, 4)
  for (const body of calls().slice(2)) {
    const messages = body.messages as JsonRecord[]
    assert.ok(!JSON.stringify(messages.slice(1)).includes(signal))
    assert.ok(JSON.stringify(messages).includes('合成正文'))
    assert.ok(messages.some((row) => row.tool_call_id === 'read-prior'))
  }
  await assertMetering(runtime, before, await runtime.summary(), 4)
}

export async function autoRevoke(runtime: QaAiRuntime) {
  const { send, calls, canvasId, grantId, before } = await scenario(runtime, 'revoked')
  runtime.vendor.script({
    ...plainReply(signal),
    beforeReply: async () => {
      const res = await runtime.revokeGrant(canvasId, grantId)
      assert.equal(res.status, 200, res.text)
    },
  })
  expectError(await send(), 403, 'ASSISTANT_GRANT_REVOKED')
  expectError(await send(), 403, 'ASSISTANT_GRANT_REVOKED')
  assert.equal(calls().length, 1)
  await assertMetering(runtime, before, await runtime.summary(), 1)
}

// 主动查单会刷新待核时间。逐笔比对预留身份、金额、状态及完整账本。
function assertLedgerStable(before: BusinessSummary, after: BusinessSummary) {
  const reservations = before.reservations.map((row, i) => {
    const updatedAt = after.reservations[i]?.updatedAt
    assert.ok(updatedAt && Date.parse(updatedAt) >= Date.parse(row.updatedAt))
    return { ...row, updatedAt }
  })
  assert.deepEqual(after, { ...before, reservations })
}

export async function autoFailed(runtime: QaAiRuntime) {
  const { send, calls, before, canvasId } = await scenario(runtime, 'failed')
  runtime.vendor.script(plainReply(signal), plainReply(signal))
  expectError(await send(), 422, 'ASSISTANT_INVOCATION_FAILED')
  const after = await runtime.summary()
  assert.equal(after.counts.reservations - before.counts.reservations, 2)
  expectError(await send(), 422, 'ASSISTANT_INVOCATION_FAILED')
  assertLedgerStable(after, await runtime.summary())
  assert.equal(calls().length, 2)
  await auditCalls(runtime, canvasId, 2)
  expectError(
    await send({ previousTurnKey: 'qa-ic-auto-failed', idempotencyKey: 'qa-after-failure' }),
    403,
    'ASSISTANT_TARGET_FORBIDDEN',
  )
  assert.equal(calls().length, 2)
}

export async function autoPlain(runtime: QaAiRuntime) {
  const { send, calls, before } = await scenario(runtime, 'plain')
  const text = '示例 ' + signal
  runtime.vendor.script(plainReply(text), plainReply(signal))
  const first = await send()
  assert.equal(first.status, 200, first.text)
  assert.partialDeepStrictEqual(first.body, { reply: text })
  expectError(
    await send({ grantId: undefined, selectedNodeIds: [], idempotencyKey: 'qa-auto-no-grant' }),
    422,
    'ASSISTANT_INVOCATION_FAILED',
  )
  assert.equal(calls().length, 2)
  await assertMetering(runtime, before, await runtime.summary(), 2)
}

export async function autoBudget(runtime: QaAiRuntime) {
  const { send, calls, before } = await scenario(runtime, 'budget')
  const { workspaceId, account } = runtime.group
  const entitlementId = seededOpeningId(runtime.setup.context, runtime.group)
  async function set(limitAmount: number) {
    const path = '/v1/workbench/workspaces/' + workspaceId + '/workbenches/ic/usage/budgets'
    const r = await runtime.client.request(path, {
      method: 'PUT',
      cookie: account.cookie,
      body: {
        entitlementId,
        model: runtime.modelId,
        unit: 'total_tokens',
        userId: account.userId,
        limitAmount,
      },
    })
    assert.equal(r.status, 200, r.text)
  }
  const accountBefore = before.accounts.find(
    (row) => row.model === runtime.modelId && row.unit === 'total_tokens',
  )!
  await set(accountBefore.reservedAmount + 100)
  try {
    runtime.vendor.script(plainReply(signal))
    expectError(await send(), 409, 'BUDGET_EXCEEDED')
    const after = await runtime.summary()
    assert.equal(after.counts.reservations - before.counts.reservations, 1)
    expectError(await send(), 409, 'BUDGET_EXCEEDED')
    assert.equal(calls().length, 1)
    assertLedgerStable(after, await runtime.summary())
  } finally {
    await set(accountBefore.limitAmount)
  }
}

export async function autoRestricted(runtime: QaAiRuntime) {
  const { send, calls } = await scenario(runtime, 'restricted')
  const read = (nodeId: string) =>
    plainReply(JSON.stringify({ actions: [{ tool: 'get_node', arguments: { nodeId } }], reply: '' }))
  runtime.vendor.script(
    plainReply(signal),
    read('text-1'),
    answer('已读取'),
    plainReply(signal),
    read('text-2'),
  )
  const ok = await send()
  assert.equal(ok.status, 200, ok.text)
  assert.equal(calls().length, 3)
  for (const body of calls().slice(1)) {
    assert.equal(body.tools, undefined)
    assert.partialDeepStrictEqual(body.response_format, {
      json_schema: {
        schema: { properties: { actions: { items: { properties: { tool: { enum: ['get_node'] } } } } } },
      },
    })
    assert.ok(!JSON.stringify(body.messages).includes(signal))
  }
  assert.match(JSON.stringify(calls()[2]?.messages), /合成正文/u)
  const denied = await send({ idempotencyKey: 'qa-auto-outside' })
  assert.equal(denied.status, 403, denied.text)
  assert.equal(calls().length, 5)
}

export async function autoError(runtime: QaAiRuntime) {
  const { send, calls } = await scenario(runtime, 'vendor-error')
  runtime.vendor.script({ status: 400, body: { error: { message: signal } } })
  expectError(await send(), 422, 'ASSISTANT_INVOCATION_FAILED')
  expectError(await send(), 422, 'ASSISTANT_INVOCATION_FAILED')
  assert.equal(calls().length, 1)
}

export async function autoNativeCall(runtime: QaAiRuntime) {
  const { send, calls } = await scenario(runtime, 'native-call')
  const reply = toolCallReply('get_node', { nodeId: 'text-1' }, 'native-call')
  const choices = reply.body.choices as { message: JsonRecord }[]
  choices[0]!.message.content = signal
  runtime.vendor.script(reply, plainReply('原生完成'))
  const done = await send()
  assert.equal(done.status, 200, done.text)
  assert.partialDeepStrictEqual(done.body, { reply: '原生完成', toolResults: [{ name: 'get_node' }] })
  assert.equal(calls().length, 2)
  const next = calls()[1]!
  assert.ok(Array.isArray(next.tools))
  assert.equal(next.response_format, undefined)
  assert.ok(!JSON.stringify((next.messages as JsonRecord[]).slice(1)).includes(signal))
}

export async function autoEdit(runtime: QaAiRuntime) {
  const canvasId = await createIcCanvas(runtime.ctx, runtime.group)
  const cookie = runtime.group.account.cookie
  const path = (suffix: string) => assistantPath(runtime.group, canvasId, suffix)
  const grant = await runtime.client.request(path('/grants'), {
    method: 'POST',
    cookie,
    body: { allowedTools: ['update_text_node'], allowedNodeIds: ['text-1'] },
  })
  assert.equal(grant.status, 201, grant.text)
  const body = runBody(runtime.profileKey, '更新标题', {
    grantId: (grant.body as { grant: { id: string } }).grant.id,
    turnScope: { mode: 'edit' },
    selectedNodeIds: [],
    toolMode: 'auto',
    idempotencyKey: 'qa-ic-auto-edit',
  })
  const start = runtime.vendor.calls.length
  const action = { tool: 'update_text_node', arguments: { nodeId: 'text-1', title: '合成新标题' } }
  runtime.vendor.script(
    plainReply(signal),
    plainReply(JSON.stringify({ actions: [action], reply: '请确认' })),
  )
  const result = await runtime.runAssistant(canvasId, body)
  assert.equal(result.status, 200, result.text)
  assert.deepEqual((await runtime.runAssistant(canvasId, body)).body, result.body)
  const proposals = await runtime.client.request(path('/changes'), { cookie })
  assert.equal(proposals.status, 200, proposals.text)
  const { changes } = proposals.body as { changes: JsonRecord[] }
  assert.equal(changes.length, 1)
  assert.equal(changes[0]?.status, 'pending')
  assert.ok(!proposals.text.includes(signal))
  assert.equal(runtime.vendor.calls.length - start, 2)
}

export async function autoProfile(runtime: QaAiRuntime) {
  const { send, calls } = await scenario(runtime, 'profile')
  runtime.vendor.script(plainReply('原单'), {
    ...plainReply(signal),
    beforeReply: () => runtime.authorize('revoked'),
  })
  const original = await send()
  assert.equal(original.status, 200, original.text)
  try {
    expectError(await send({ idempotencyKey: 'qa-auto-deactivated' }), 403, 'ASSISTANT_TARGET_FORBIDDEN')
    const after = await runtime.summary()
    expectError(await send(), 403, 'ASSISTANT_TARGET_FORBIDDEN')
    assert.deepEqual(await runtime.summary(), after)
    assert.equal(calls().length, 2)
  } finally {
    await runtime.authorize('active')
  }
}

export async function autoSticky(runtime: QaAiRuntime) {
  const { send, calls, canvasId, before, grantId } = await scenario(runtime, 'sticky')
  runtime.vendor.script(plainReply(signal), answer('已回退'), answer('继续读取'), answer('再次读取'))
  const first = await send()
  assert.equal(first.status, 200)
  await runtime.restartBusiness()
  assert.deepEqual((await send()).body, first.body)
  let previousTurnKey = 'qa-ic-auto-sticky'
  for (const [index, reply] of ['继续读取', '再次读取'].entries()) {
    const idempotencyKey = 'qa-sticky-next-' + index
    const request = { previousTurnKey, idempotencyKey }
    const result = await send(request)
    assert.equal(result.status, 200)
    assert.equal(calls().at(-1)?.tools, undefined)
    assert.ok(!JSON.stringify(calls().at(-1)?.messages).includes('fallbackTools'))
    assert.deepEqual(calls().at(-1)?.response_format, calls()[1]?.response_format)
    assert.partialDeepStrictEqual(result.body, { reply })
    assert.deepEqual((await send(request)).body, result.body)
    previousTurnKey = idempotencyKey
  }
  for (const [i, extra] of [
    { profileKey: 'qa-other-profile' },
    { expectedModel: { modelId: runtime.modelId, configVersion: 999 } },
    { grantId: await createIcGrant(runtime.ctx, runtime.group, canvasId) },
  ].entries()) {
    expectError(
      await send({ ...extra, previousTurnKey, idempotencyKey: 'qa-sticky-denied-' + i }),
      403,
      'ASSISTANT_TARGET_FORBIDDEN',
    )
  }
  await assertMetering(runtime, before, await runtime.summary(), 4)
  await auditCalls(runtime, canvasId, 4)
  assert.equal((await runtime.revokeGrant(canvasId, grantId)).status, 200)
  expectError(
    await send({ previousTurnKey, idempotencyKey: 'qa-sticky-revoked' }),
    403,
    'ASSISTANT_GRANT_REVOKED',
  )
  assert.equal(calls().length, 4)
}

export async function autoToolsChanged(runtime: QaAiRuntime) {
  const { canvasId, send, calls, before } = await scenario(runtime, 'tools')
  const created = await runtime.client.request(assistantPath(runtime.group, canvasId, '/grants'), {
    method: 'POST',
    cookie: runtime.group.account.cookie,
    body: { allowedNodeIds: ['text-1'], allowedTools: ['get_node', 'update_text_node'] },
  })
  assert.equal(created.status, 201)
  const grantId = (created.body as { grant: { id: string } }).grant.id
  runtime.vendor.script(plainReply(signal), answer('已读取'), plainReply('可编辑'), plainReply('新对话'))
  assert.equal((await send({ grantId })).status, 200)
  assert.equal(
    (
      await send({
        grantId,
        previousTurnKey: 'qa-ic-auto-tools',
        turnScope: { mode: 'edit' },
        idempotencyKey: 'qa-tools-edit',
      })
    ).status,
    200,
  )
  assert.equal((await send({ grantId, idempotencyKey: 'qa-tools-new' })).status, 200)
  const names = (index: number) =>
    (calls()[index]!.tools as { function: { name: string } }[]).map((t) => t.function.name)
  assert.deepEqual(names(0), ['get_node'])
  assert.deepEqual(names(2), ['get_node', 'update_text_node'])
  assert.deepEqual(names(3), ['get_node'])
  await assertMetering(runtime, before, await runtime.summary(), 4)
}
