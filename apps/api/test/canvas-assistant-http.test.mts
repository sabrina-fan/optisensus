import { connectGeneratedClient } from '@optisensus/database'
import {
  invalidateTurnAudit,
  replaceGrantTools,
} from '../../../infrastructure/database/support/canvas-assistant-probe.mts'
import assert from 'node:assert/strict'
import { after, before, test } from 'node:test'
import {
  apiCall,
  assertAssistantError,
  assertNoInternalLeak,
  assistantPath,
  confirmChange,
  createAssistantCanvas,
  groupCanvasDoc,
  canvasDoc,
  canvasBase,
  createGrant,
  listAudit,
  listChanges,
  listGrants,
  mcpCall,
  openAssistantCanvas,
  rejectChange,
  revokeGrant,
  rpc,
  runAssistant,
  undoChange,
} from './support/canvas-assistant-http.mts'
import {
  editBody,
  runBody,
  startAssistantSuite,
  type AssistantSuite,
} from './support/canvas-assistant-suite.mts'
import type { ModelScenario } from './support/mp-005-harness.mts'

let suite: AssistantSuite

type RunResultBody = {
  status: string
  reply: string
  invocation: { profileKey: string; modelId: string; provider: string }
  toolResults: Array<{ name: string; kind: string; result: Record<string, unknown> }>
  change: {
    id: string
    status: string
    baseVersion: number
    preview: { addedNodeIds: string[] }
    operations: Array<{ tool: string }>
  }
  canvasVersion: number
}

type CreatedGrant = { grant: { id: string; status: string; revision: number }; token: string }
type GrantResource = {
  canvas: { id: string }
  other: { id: string }
  grant: { id: string }
  changeId: string
}
type ConfirmedBody = {
  change: { status: string; appliedVersion: number }
  canvas: { version: number; document: { nodes: Array<{ type: string; metadata: { content: string } }> } }
}
type UndoneBody = {
  change: { status: string; undoneAt: string | null }
  canvas: { version: number; document: { nodes: unknown[]; edges: unknown[] } }
}

before(async () => {
  suite = await startAssistantSuite()
})

after(async () => {
  await suite.harness.close()
})

async function assertGrantCreation(sc: ModelScenario, canvasId: string): Promise<CreatedGrant> {
  const created = await createGrant(suite.harness, sc, canvasId, {
    allowedTools: ['get_canvas_summary', 'create_text_node'],
    allowedNodeIds: ['text-1'],
  })
  assert.equal(created.grant.status, 'active')
  assert.equal(created.grant.revision, 1)
  assert.match(created.token, /^mcp_[A-Za-z0-9_-]{20,}$/u)
  assert.ok(!created.response.text.includes('tokenHash'))
  assert.ok(!created.response.text.includes(sc.group.namespace))
  const grants = await listGrants(suite.harness, sc, canvasId)
  assert.equal(grants.length, 1)
  assert.deepEqual(grants[0], created.grant)
  assert.ok(!JSON.stringify(grants).includes(created.token))
  return created
}

async function createChangeRun(
  sc: ModelScenario,
  canvasId: string,
  created: CreatedGrant,
): Promise<RunResultBody> {
  const run = await runAssistant(suite.harness, sc, canvasId, editBody(created.grant.id, 'canvas-create'))
  assert.equal(run.status, 200, run.text)
  assertNoInternalLeak(run, [created.token])
  const ran = run.body as RunResultBody
  assert.equal(ran.status, 'ok')
  assert.equal(ran.reply, '已完成画布工具调用')
  assert.equal(ran.invocation.profileKey, 'canvas-create')
  assert.equal(ran.invocation.modelId, 'vendor-l-canvas-create-v1')
  assert.equal(ran.invocation.provider, 'http')
  assert.equal(ran.toolResults.length, 1)
  assert.equal(ran.toolResults[0]?.name, 'create_text_node')
  assert.equal(ran.toolResults[0]?.kind, 'write')
  assert.equal(ran.change?.status, 'pending')
  assert.equal(ran.change?.baseVersion, 1)
  assert.equal(ran.change?.preview.addedNodeIds.length, 1)
  assert.equal(ran.change?.operations[0]?.tool, 'create_text_node')
  assert.equal(ran.canvasVersion, 1)
  const beforeConfirm = await openAssistantCanvas(suite.harness, sc, canvasId)
  assert.equal(beforeConfirm.version, 1)
  assert.equal(beforeConfirm.document.nodes.length, 2)
  return ran
}

function assertGatewayRecord(sc: ModelScenario, expectedTools: readonly string[]): void {
  const gatewayRecord = suite.harness.simulator.requests.at(-1)
  assert.ok(gatewayRecord)
  assert.equal(gatewayRecord.claims?.ownerNamespace, sc.group.namespace)
  assert.equal(gatewayRecord.claims?.actorId, sc.group.account.userId)
  const sentTools = (gatewayRecord.body as { input: { tools: Array<{ name: string }> } }).input.tools
  assert.deepEqual(
    sentTools.map((item) => item.name),
    expectedTools,
  )
}

async function assertPendingDetail(sc: ModelScenario, canvasId: string, changeId: string): Promise<void> {
  const detailResponse = await apiCall(
    suite.harness,
    sc,
    assistantPath(sc.group, canvasId, `/changes/${changeId}`),
  )
  assert.equal(detailResponse.status, 200)
  assertNoInternalLeak(detailResponse)
  const detail = (
    detailResponse.body as {
      change: { beforeDocument: { nodes: unknown[] }; afterDocument: { nodes: unknown[] } }
    }
  ).change
  assert.equal(detail.beforeDocument.nodes.length, 2)
  assert.equal(detail.afterDocument.nodes.length, 3)
}

async function assertConfirmAndUndo(sc: ModelScenario, canvasId: string, changeId: string): Promise<void> {
  const confirmed = await confirmChange(suite.harness, sc, canvasId, changeId)
  assert.equal(confirmed.status, 200, confirmed.text)
  const confirmedBody = confirmed.body as ConfirmedBody
  assert.equal(confirmedBody.change.status, 'applied')
  assert.equal(confirmedBody.change.appliedVersion, 2)
  assert.equal(confirmedBody.canvas.version, 2)
  const added = confirmedBody.canvas.document.nodes.find((node) => node.type === 'text')
  assert.ok(added)
  const createdNode = confirmedBody.canvas.document.nodes.at(-1)
  assert.equal(createdNode?.metadata.content, '助手合成的正文')
  const undone = await undoChange(suite.harness, sc, canvasId, changeId)
  assert.equal(undone.status, 200, undone.text)
  const undoneBody = undone.body as UndoneBody
  assert.equal(undoneBody.change.status, 'undone')
  assert.ok(undoneBody.change.undoneAt)
  assert.equal(undoneBody.canvas.version, 3)
  assert.equal(undoneBody.canvas.document.nodes.length, 2)
  assert.equal(undoneBody.canvas.document.edges.length, 1)
  const repeated = await confirmChange(suite.harness, sc, canvasId, changeId)
  assertAssistantError(repeated, 409, 'ASSISTANT_CHANGE_STATE_CONFLICT')
}

async function assertLifecycleAudit(sc: ModelScenario, canvasId: string, token: string): Promise<void> {
  const changes = await listChanges(suite.harness, sc, canvasId)
  assert.equal(changes.length, 1)
  assert.equal(changes[0]?.status, 'undone')
  const audit = await listAudit(suite.harness, sc, canvasId)
  const actions = audit.map((entry) => `${String(entry.action)}:${String(entry.outcome)}`)
  assert.ok(actions.includes('grant.create:ok'))
  assert.ok(actions.includes('assistant.run:ok'))
  assert.ok(actions.includes('tool.call:ok'))
  assert.ok(actions.includes('change.confirm:ok'))
  assert.ok(actions.includes('change.undo:ok'))
  const auditResponse = await apiCall(suite.harness, sc, assistantPath(sc.group, canvasId, '/audit'))
  assertNoInternalLeak(auditResponse, [token])
}

async function assertChatRun(sc: ModelScenario, canvasId: string): Promise<void> {
  const chat = await runAssistant(suite.harness, sc, canvasId, runBody(undefined, 'canvas-chat', '你好'))
  assert.equal(chat.status, 200, chat.text)
  const chatBody = chat.body as { reply: string; change: unknown; toolResults: unknown[] }
  assert.match(chatBody.reply, /^synthetic:vendor-l-canvas-chat-v1:v1/u)
  assert.equal(chatBody.change, null)
  assert.deepEqual(chatBody.toolResults, [])
  const chatRecord = suite.harness.simulator.requests.at(-1)
  assert.ok(chatRecord)
  assert.equal((chatRecord.body as { input: { tools?: unknown } }).input.tools, undefined)
}

test('IC-010 助手经统一模型网关提出变更，确认应用，撤销恢复并留存审计', async () => {
  const sc = suite.initial
  const canvas = await createAssistantCanvas(suite.harness, sc)
  const created = await assertGrantCreation(sc, canvas.id)
  const ran = await createChangeRun(sc, canvas.id, created)
  assertGatewayRecord(sc, ['get_canvas_summary', 'create_text_node'])
  assert.equal(ran.change?.status, 'pending')
  await assertPendingDetail(sc, canvas.id, ran.change.id)
  await assertConfirmAndUndo(sc, canvas.id, ran.change.id)
  await assertLifecycleAudit(sc, canvas.id, created.token)
  await assertChatRun(sc, canvas.id)
})

async function assertForeignIsolation(sc: ModelScenario, resource: GrantResource): Promise<void> {
  const { harness } = suite
  const { canvas, other, grant, changeId } = resource
  const member = await harness.addMember(sc)
  assert.deepEqual(await listGrants(harness, sc, canvas.id, member.cookie), [])
  assert.deepEqual(await listChanges(harness, sc, canvas.id, '', member.cookie), [])
  const memberAudit = await harness.request(assistantPath(sc.group, canvas.id, '/audit'), {
    cookie: member.cookie,
  })
  assert.equal(memberAudit.status, 200)
  assert.deepEqual((memberAudit.body as { audit: unknown[] }).audit, [])
  const foreignRevoke = await revokeGrant(harness, sc, canvas.id, grant.id, { cookie: member.cookie })
  assertAssistantError(foreignRevoke, 404, 'ASSISTANT_GRANT_NOT_FOUND')
  const foreignConfirm = await harness.request(
    assistantPath(sc.group, canvas.id, `/changes/${changeId}/confirm`),
    { method: 'POST', cookie: member.cookie, body: {} },
  )
  assertAssistantError(foreignConfirm, 404, 'ASSISTANT_CHANGE_NOT_FOUND')
  const foreignRun = await runAssistant(
    harness,
    sc,
    canvas.id,
    editBody(grant.id, 'canvas-create'),
    member.cookie,
  )
  assertAssistantError(foreignRun, 404, 'ASSISTANT_GRANT_NOT_FOUND')
  assert.deepEqual(await listGrants(harness, sc, other.id), [])
  const wrongCanvasRevoke = await revokeGrant(harness, sc, other.id, grant.id)
  assertAssistantError(wrongCanvasRevoke, 404, 'ASSISTANT_GRANT_NOT_FOUND')
}

async function assertRevokeFlow(sc: ModelScenario, canvasId: string, grantId: string): Promise<void> {
  const { harness } = suite
  const conflict = await revokeGrant(harness, sc, canvasId, grantId, { body: { expectedRevision: 99 } })
  assertAssistantError(conflict, 409, 'ASSISTANT_GRANT_VERSION_CONFLICT')
  const revoked = await revokeGrant(harness, sc, canvasId, grantId, { body: { expectedRevision: 1 } })
  assert.equal(revoked.status, 200, revoked.text)
  const revokedGrant = (revoked.body as { grant: { status: string; revision: number; revokedAt: string } })
    .grant
  assert.equal(revokedGrant.status, 'revoked')
  assert.equal(revokedGrant.revision, 2)
  assert.ok(revokedGrant.revokedAt)
  const again = await revokeGrant(harness, sc, canvasId, grantId)
  assert.equal(again.status, 200)
  assert.equal((again.body as { grant: { revision: number; status: string } }).grant.revision, 2)
}

async function assertRevokedDenials(
  sc: ModelScenario,
  canvasId: string,
  grant: { id: string },
  token: string,
  changeId: string,
): Promise<void> {
  const { harness } = suite
  const requestsBefore = harness.simulator.requests.length
  const revokedRun = await runAssistant(harness, sc, canvasId, editBody(grant.id, 'canvas-create'))
  assertAssistantError(revokedRun, 403, 'ASSISTANT_GRANT_REVOKED')
  const abandoned = await confirmChange(harness, sc, canvasId, changeId)
  assertAssistantError(abandoned, 403, 'ASSISTANT_GRANT_REVOKED')
  assert.equal(harness.simulator.requests.length, requestsBefore)
  const unchanged = await openAssistantCanvas(harness, sc, canvasId)
  assert.equal(unchanged.version, 1)
  assert.equal(unchanged.document.nodes.length, 2)
  const mcpRevoked = await mcpCall(harness, rpc('tools/list'), token)
  assert.equal(mcpRevoked.status, 403)
  assert.equal(
    (mcpRevoked.body as { error: { data: { code: string } } }).error.data.code,
    'ASSISTANT_MCP_GRANT_REVOKED',
  )
  const rejected = await rejectChange(harness, sc, canvasId, changeId)
  assert.equal(rejected.status, 200, rejected.text)
  assert.equal((rejected.body as { change: { status: string } }).change.status, 'rejected')
  const confirmRejected = await confirmChange(harness, sc, canvasId, changeId)
  assertAssistantError(confirmRejected, 409, 'ASSISTANT_CHANGE_STATE_CONFLICT')
  const audit = await listAudit(harness, sc, canvasId)
  assert.ok(audit.some((entry) => entry.action === 'grant.revoke' && entry.outcome === 'ok'))
  assert.ok(audit.some((entry) => entry.action === 'mcp.auth' && entry.outcome === 'denied'))
  assert.ok(
    audit.some((entry) => entry.action === 'assistant.run' && entry.reason === 'ASSISTANT_GRANT_REVOKED'),
  )
}

test('IC-010 授权按本人与画布隔离，撤权后模型、确认与 MCP 立即停止', async () => {
  const sc = await suite.next()
  const canvas = await createAssistantCanvas(suite.harness, sc)
  const other = await createAssistantCanvas(suite.harness, sc, '另一画布')
  const created = await createGrant(suite.harness, sc, canvas.id, {
    allowedTools: ['create_text_node', 'get_canvas_summary'],
    allowedNodeIds: ['text-1'],
  })
  const run = await runAssistant(suite.harness, sc, canvas.id, editBody(created.grant.id, 'canvas-create'))
  assert.equal(run.status, 200, run.text)
  const changeId = (run.body as { change: { id: string } }).change.id
  await assertForeignIsolation(sc, { canvas, other, grant: created.grant, changeId })
  await assertRevokeFlow(sc, canvas.id, created.grant.id)
  await assertRevokedDenials(sc, canvas.id, created.grant, created.token, changeId)
})

test('IC-010 整理分组时禁止随动未选成员，全图整理并发确认只生效一次', async () => {
  const { harness: h, initial: sc } = suite
  const document = groupCanvasDoc()
  document.nodes.unshift(canvasDoc().nodes[0]!)
  const created = await apiCall(h, sc, canvasBase(sc.group), {
    method: 'POST',
    body: { name: '分组随动', document },
  })
  assert.equal(created.status, 201, created.text)
  const {
    canvas: { id },
  } = created.body as { canvas: { id: string } }
  const { grant } = await createGrant(h, sc, id, {
    allowedTools: ['arrange_nodes', 'get_node'],
    allowedNodeIds: ['text-1', 'group-g', 'node-a', 'node-b'],
  })
  const input = { ...runBody(grant.id, 'canvas-arrange'), selectedNodeIds: ['text-1', 'group-g'] }
  const selected = await runAssistant(h, sc, id, { ...input, turnScope: { mode: 'selected' } })
  assertAssistantError(selected, 403, 'ASSISTANT_TARGET_FORBIDDEN')
  assert.deepEqual(await listChanges(h, sc, id), [])
  const all = await runAssistant(h, sc, id, { ...input, turnScope: { mode: 'all' } })
  assert.equal(all.status, 200, all.text)
  const { change } = all.body as RunResultBody
  assert.equal(change.status, 'pending')
  assert.deepEqual(
    (all.body as { change: { preview: { updatedNodeIds: string[] } } }).change.preview.updatedNodeIds.sort(),
    ['group-g', 'node-a', 'node-b', 'text-1'],
  )
  const confirm = () => confirmChange(h, sc, id, change.id)
  const outcomes = await Promise.all([confirm(), confirm()])
  assert.deepEqual(
    outcomes.map((item) => item.status).sort((a, b) => a - b),
    [200, 409],
  )
  assert.equal((await openAssistantCanvas(h, sc, id)).version, 2)
  assert.equal((await undoChange(h, sc, id, change.id)).status, 200)
})

test('IC-010 普通提案保持公开 ID 规范，授权被替换、绑定或回执缺失均不能确认', async () => {
  const { harness: h, initial: sc } = suite
  const { id } = await createAssistantCanvas(h, sc)
  const { grant } = await createGrant(h, sc, id, { allowedTools: ['create_text_node'], allowedNodeIds: [] })
  const result = await runAssistant(h, sc, id, editBody(grant.id, 'canvas-create'))
  assert.equal(result.status, 200, result.text)
  const changeId = (result.body as RunResultBody).change.id
  assert.match(changeId, /^chg_[A-Za-z0-9-]+$/u)
  const db = await connectGeneratedClient('business', h.adminUrl)
  try {
    assert.equal(await replaceGrantTools(db, grant.id, ['popost_render']), 1)
    assertAssistantError(await confirmChange(h, sc, id, changeId), 403, 'ASSISTANT_TARGET_FORBIDDEN')
    assert.equal(await replaceGrantTools(db, grant.id, ['create_text_node']), 1)
    assert.equal(await invalidateTurnAudit(db, changeId, 'binding'), 1)
    assertAssistantError(await confirmChange(h, sc, id, changeId), 403, 'ASSISTANT_TARGET_FORBIDDEN')
    assert.equal(await invalidateTurnAudit(db, changeId, 'receipt'), 1)
    assertAssistantError(await confirmChange(h, sc, id, changeId), 403, 'ASSISTANT_TARGET_FORBIDDEN')
    assert.equal((await openAssistantCanvas(h, sc, id)).version, 1)
  } finally {
    await db.$disconnect()
  }
})

test('IC-010 写范围没有任何对应授权工具时送单前明确拒绝', async () => {
  const { harness: h, initial: sc } = suite
  const { id } = await createAssistantCanvas(h, sc)
  const { grant } = await createGrant(h, sc, id, {
    allowedTools: ['get_node'],
    allowedNodeIds: ['text-1', 'text-2'],
  })
  const start = h.simulator.requests.length
  const body = { ...runBody(grant.id, 'canvas-get-node'), selectedNodeIds: ['text-1'] }
  for (const turnScope of [
    { mode: 'edit' },
    { mode: 'selected' },
    { mode: 'all' },
    { mode: 'deleteNode', id: 'text-1' },
    { mode: 'deleteEdge', id: 'edge-1' },
  ]) {
    const response = await runAssistant(h, sc, id, { ...body, turnScope })
    assertAssistantError(response, 403, 'ASSISTANT_TOOL_UNAUTHORIZED')
  }
  assert.equal(h.simulator.requests.length, start)
  assert.deepEqual(await listChanges(h, sc, id), [])
  const read = await runAssistant(h, sc, id, { ...body, turnScope: { mode: 'read' } })
  assert.equal(read.status, 200, read.text)
})
