import { SIM005_VERSION } from './support/mp-005-simulator-types.mts'
import { canvasBase, canvasDoc } from './support/canvas-assistant-http.mts'
import { invocationOf, submitBody } from './support/mp-005-test-support.mts'
import assert from 'node:assert/strict'
import { runHistoryLimits } from './support/ic-010-history-limits.mts'
import { after, test } from 'node:test'
import {
  apiCall,
  assistantPath,
  createAssistantCanvas,
  createGrant,
  runAssistant,
  confirmChange,
  listChanges,
  revokeGrant,
} from './support/canvas-assistant-http.mts'
import { editBody, runBody, startAssistantSuite } from './support/canvas-assistant-suite.mts'

const suite = await startAssistantSuite()
const { harness, initial: sc } = suite
after(() => harness.close())
const history = (id: string, body: Record<string, unknown>) =>
  apiCall(harness, sc, assistantPath(sc.group, id, '/history'), { method: 'POST', body })
test('IC-010 只读重开同版本对话，不确认提案、不向新画布版本传回旧对话', async () => {
  const { id } = await createAssistantCanvas(harness, sc)
  const { grant } = await createGrant(harness, sc, id, {
    allowedTools: ['update_text_node'],
    allowedNodeIds: ['text-1'],
  })
  const input = { ...editBody(grant.id, 'canvas-update', '保留冬夜'), idempotencyKey: 'winter' }
  const query = {
    grantId: grant.id,
    profileKey: 'canvas-update',
    canvasVersion: 1,
    configVersion: 1,
    modelId: 'vendor-l-canvas-update-v1',
    turnKey: 'winter',
  }
  const first = await runAssistant(harness, sc, id, input)
  assert.equal(first.status, 200)
  const before = harness.simulator.requests.length
  const reopened = await history(id, query)
  assert.equal(reopened.status, 200)
  assert.match(reopened.text, /保留冬夜/u)
  assert.doesNotMatch(reopened.text, /fingerprint|toolCalls|invocationId|storageKey|tokenHash/u)
  for (const bad of [
    { configVersion: 2 },
    { modelId: 'other' },
    { grantId: undefined },
    { profileKey: 'canvas-chat' },
    { canvasVersion: 2 },
  ]) {
    const response = await history(id, { ...query, ...bad })
    assert.ok(response.status >= 400)
    assert.doesNotMatch(response.text, /保留冬夜/u)
  }
  const changes = await listChanges(harness, sc, id)
  assert.equal(changes.length, 1)
  assert.equal(changes[0]?.status, 'pending')
  assert.equal((await confirmChange(harness, sc, id, changes[0]!.id)).status, 200)
  assert.equal((await history(id, query)).status, 409)
  const stale = await runAssistant(harness, sc, id, {
    ...input,
    previousTurnKey: 'winter',
    idempotencyKey: 'spring',
  })
  assert.equal(stale.status, 409)
  assert.equal(harness.simulator.requests.length, before)
  await revokeGrant(harness, sc, id, grant.id)
  assert.equal((await history(id, { ...query, canvasVersion: 2 })).status, 403)
})

test('IC-010 超预算保留连续完整轮次，旧原文分页可读，不产生额外摘要调用', async () => {
  const { id } = await createAssistantCanvas(harness, sc)
  const before = harness.simulator.requests.length
  const expected: string[] = []
  for (let i = 1; i <= 26; i++) {
    const question = '第' + i + '轮' + '雪'.repeat(3980)
    const response = await runAssistant(harness, sc, id, {
      ...runBody(undefined, 'canvas-chat', question),
      idempotencyKey: 'snow-' + i,
      ...(i > 1 ? { previousTurnKey: 'snow-' + (i - 1) } : {}),
    })
    assert.equal(response.status, 200)
    expected.push(question)
  }
  const query = {
    profileKey: 'canvas-chat',
    canvasVersion: 1,
    configVersion: 1,
    modelId: 'vendor-l-canvas-chat-v1',
  }
  const first = await history(id, { ...query, turnKey: 'snow-26' })
  assert.equal(first.status, 200)
  type Page = { turns: { question: string; number: number }[]; earlier: string; contextStart: number }
  const latest = first.body as Page
  assert.equal(latest.turns.at(-1)?.number, 26)
  // 三册正文与授权约束按 JSON 文本计入 128 KiB，3980 个雪字的输入最多容纳七轮（含本轮）。
  assert.equal(latest.contextStart, 20)
  const early = await history(id, { ...query, turnKey: latest.earlier })
  assert.equal(early.status, 200)
  assert.deepEqual(
    [...(early.body as Page).turns, ...latest.turns].map((t) => t.question),
    expected,
  )
  const calls = harness.simulator.requests.slice(before)
  assert.equal(calls.length, 26)
  const last = calls.at(-1)?.body as {
    expectedModel: unknown
    input: { historyRange: { start: number; end: number }; messages: { role: string; content: string }[] }
  }
  assert.deepEqual(last.expectedModel, { modelId: 'vendor-l-canvas-chat-v1', configVersion: 1 })
  const bytes = (text: string) => Buffer.byteLength(JSON.stringify(text)) - 2
  const used = last.input.messages.reduce((sum, message) => sum + bytes(message.content), 0)
  assert.ok(used <= 128 * 1024)
  assert.ok(used + bytes(expected[18]!) > 128 * 1024)
  assert.deepEqual(last.input.historyRange, { start: 1, end: 13 })
  assert.deepEqual(
    last.input.messages.filter((m) => m.role === 'user').map((m) => m.content),
    expected.slice(19),
  )
  assert.deepEqual(await listChanges(harness, sc, id), [])
})
test('IC-010 同画布其他成员不能重开本人对话', async () => {
  const { id } = await createAssistantCanvas(harness, sc)
  const member = await harness.addMember(sc)
  const profileKey = 'canvas-chat'
  const input = { ...runBody(undefined, profileKey, '冬夜原稿'), idempotencyKey: 'private' }
  assert.equal((await runAssistant(harness, sc, id, input)).status, 200)
  const query = {
    profileKey,
    turnKey: 'private',
    modelId: 'vendor-l-canvas-chat-v1',
    canvasVersion: 1,
    configVersion: 1,
  }
  const foreign = await harness.request(assistantPath(sc.group, id, '/history'), {
    method: 'POST',
    cookie: member.cookie,
    body: query,
  })
  assert.equal(foreign.status, 403)
  assert.doesNotMatch(foreign.text, /冬夜原稿/u)
})
test('IC-010 外部改版后媒体对话不再可读或续轮', async () => {
  const { id } = await createAssistantCanvas(harness, sc)
  const profileKey = 'canvas-chat'
  const input = runBody(undefined, profileKey, '冬夜原稿')
  const grant = await apiCall(harness, sc, assistantPath(sc.group, id, '/grants'), {
    method: 'POST',
    body: { allowedTools: ['hypit_media_inspect'], allowedNodeIds: ['text-1'] },
  })
  const grantId = (grant.body as { grant: { id: string } }).grant.id
  const base = await harness.api(sc, '/invocations', {
    method: 'POST',
    body: submitBody('media-chat-base', { profileKey }),
  })
  harness.simulator.overrideNext(202, {
    contractVersion: SIM005_VERSION,
    traceId: 'trace-chat',
    replayed: false,
    invocation: { ...invocationOf(base, 202), output: { text: '冬夜回执' } },
  })
  const media = { ...input, grantId, idempotencyKey: 'old-media' }
  assert.equal((await runAssistant(harness, sc, id, media)).status, 200)
  const read = () =>
    apiCall(harness, sc, assistantPath(sc.group, id, '/media/history'), {
      method: 'POST',
      body: { turnKey: 'old-media', grantId, profileKey },
    })
  assert.match((await read()).text, /冬夜回执/u)
  const saved = await apiCall(harness, sc, canvasBase(sc.group, id) + '/document', {
    method: 'PUT',
    body: { expectedVersion: 1, document: canvasDoc() },
  })
  assert.equal(saved.status, 200)
  const before = harness.simulator.requests.length
  const blocked = await read()
  assert.equal(blocked.status, 409)
  assert.doesNotMatch(blocked.text, /冬夜/u)
  assert.equal(
    (
      await runAssistant(harness, sc, id, {
        ...media,
        idempotencyKey: 'following',
        previousTurnKey: 'old-media',
      })
    ).status,
    409,
  )
  assert.equal(harness.simulator.requests.length, before)
})

test('IC-010 从编辑切回只读，显式回放配对的原生工具历史且不授权执行', async () => {
  const { id } = await createAssistantCanvas(harness, sc)
  const { grant } = await createGrant(harness, sc, id, {
    allowedTools: ['update_text_node'],
    allowedNodeIds: ['text-1'],
  })
  const input = { ...editBody(grant.id, 'canvas-update', '改标题'), idempotencyKey: 'edit-first' }
  assert.equal((await runAssistant(harness, sc, id, input)).status, 200)
  const proposals = await listChanges(harness, sc, id)
  assert.equal(proposals.length, 1)
  const before = harness.simulator.requests.length
  const result = await runAssistant(harness, sc, id, {
    ...runBody(grant.id, 'canvas-update', '只解释刚才的变更'),
    turnScope: { mode: 'read' },
    previousTurnKey: 'edit-first',
    idempotencyKey: 'read-history',
  })
  const sent = harness.simulator.requests
    .slice(before)
    .find((entry) => entry.path === '/v1/models/invocations')
  assert.equal(result.status, 200, result.text)
  assert.ok(sent, result.text)
  const next = (sent.body as { input: Record<string, unknown> }).input
  assert.equal(next.toolHistory, 'native')
  assert.equal(Object.hasOwn(next, 'tools'), false)
  assert.ok(Array.isArray(next.messages))
  assert.deepEqual(next.historyRange, { start: 1, end: 4 })
  assert.equal((next.messages[3] as { name?: string }).name, 'update_text_node')
  assert.deepEqual(await listChanges(harness, sc, id), proposals)
})

test('IC-010 纯手册超窗仍受 128 KiB 上限保护且无模型或提案', () => runHistoryLimits(suite))
