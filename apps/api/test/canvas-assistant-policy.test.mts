import { overwriteChangeDocuments } from '../../../infrastructure/database/support/canvas-assistant-probe.mts'
import assert from 'node:assert/strict'
import { after, before, test } from 'node:test'
import {
  apiCall,
  assertAssistantError,
  assistantPath,
  canvasBase,
  canvasDoc,
  confirmChange,
  createAssistantCanvas,
  createGrant,
  listAudit,
  listChanges,
  openAssistantCanvas,
  rejectChange,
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

const ALL_TOOLS = [
  'get_canvas_summary',
  'query_canvas_nodes',
  'get_node',
  'create_text_node',
  'update_text_node',
  'update_node',
  'delete_node',
  'create_connection',
  'delete_connection',
  'arrange_nodes',
]

before(async () => {
  suite = await startAssistantSuite()
})

after(async () => {
  await suite.harness.close()
})

async function assertForbiddenTarget(sc: ModelScenario, canvasId: string): Promise<void> {
  const { harness } = suite
  const broad = await createGrant(harness, sc, canvasId, {
    allowedTools: ALL_TOOLS,
    allowedNodeIds: ['text-1'],
  })
  const outOfBounds = await runAssistant(
    harness,
    sc,
    canvasId,
    editBody(broad.grant.id, 'canvas-update-forbidden'),
  )
  assertAssistantError(outOfBounds, 403, 'ASSISTANT_TARGET_FORBIDDEN')
  assert.deepEqual(await listChanges(harness, sc, canvasId), [])
  assert.equal((await openAssistantCanvas(harness, sc, canvasId)).version, 1)
  const deniedAudit = await listAudit(harness, sc, canvasId)
  assert.ok(
    deniedAudit.some(
      (entry) =>
        entry.action === 'tool.call' &&
        entry.outcome === 'denied' &&
        entry.toolName === 'update_node' &&
        entry.reason === 'ASSISTANT_TARGET_FORBIDDEN',
    ),
  )
}

async function assertIllegalStructure(sc: ModelScenario, canvasId: string): Promise<void> {
  const { harness } = suite
  const connector = await createGrant(harness, sc, canvasId, {
    allowedTools: ['create_connection'],
    allowedNodeIds: ['text-1'],
  })
  const illegal = await runAssistant(
    harness,
    sc,
    canvasId,
    editBody(connector.grant.id, 'canvas-connect-self'),
  )
  assertAssistantError(illegal, 400, 'ASSISTANT_ILLEGAL_STRUCTURE')
  assert.deepEqual(await listChanges(harness, sc, canvasId), [])
  assert.equal((await openAssistantCanvas(harness, sc, canvasId)).version, 1)
  const batchGrant = await createGrant(harness, sc, canvasId, {
    allowedTools: ['create_text_node', 'create_connection'],
    allowedNodeIds: ['text-1'],
  })
  const batch = await runAssistant(
    harness,
    sc,
    canvasId,
    editBody(batchGrant.grant.id, 'canvas-batch-invalid'),
  )
  assertAssistantError(batch, 400, 'ASSISTANT_ILLEGAL_STRUCTURE')
  assert.deepEqual(await listChanges(harness, sc, canvasId), [])
  const unchanged = await openAssistantCanvas(harness, sc, canvasId)
  assert.equal(unchanged.version, 1)
  assert.equal(unchanged.document.nodes.length, 2)
}

async function assertUnauthorizedAndTampered(sc: ModelScenario, canvasId: string): Promise<void> {
  const { harness } = suite
  const readOnly = await createGrant(harness, sc, canvasId, {
    allowedTools: ['get_canvas_summary'],
    allowedNodeIds: ['text-1'],
  })
  const unauthorized = await runAssistant(
    harness,
    sc,
    canvasId,
    runBody(readOnly.grant.id, 'canvas-undeclared'),
  )
  assertAssistantError(unauthorized, 422, 'ASSISTANT_INVOCATION_FAILED')
  assert.deepEqual(await listChanges(harness, sc, canvasId), [])
  const invocationAudit = await listAudit(harness, sc, canvasId)
  assert.ok(
    invocationAudit.some(
      (entry) =>
        entry.action === 'assistant.run' &&
        entry.outcome === 'error' &&
        entry.reason === 'MODEL_TOOL_ARGUMENTS_INVALID',
    ),
  )
  const lastRequest = harness.simulator.requests.at(-1)
  assert.ok(lastRequest)
  const gatewayTools = (lastRequest.body as { input: { tools: Array<{ name: string }> } }).input.tools
  assert.deepEqual(
    gatewayTools.map((item) => item.name),
    ['get_canvas_summary'],
  )
  const tamperedGrant = await apiCall(harness, sc, assistantPath(sc.group, canvasId, '/grants'), {
    method: 'POST',
    body: { allowedTools: ['get_canvas_summary'], allowedNodeIds: [], userId: 'evil' },
  })
  assertAssistantError(tamperedGrant, 400, 'INVALID_ASSISTANT_INPUT')
  const tamperedRun = await runAssistant(harness, sc, canvasId, {
    ...runBody(readOnly.grant.id, 'canvas-summary'),
    ownerNamespace: 'evil',
  })
  assertAssistantError(tamperedRun, 400, 'INVALID_ASSISTANT_INPUT')
  const emptyTools = await apiCall(harness, sc, assistantPath(sc.group, canvasId, '/grants'), {
    method: 'POST',
    body: { allowedTools: [], allowedNodeIds: [] },
  })
  assertAssistantError(emptyTools, 400, 'INVALID_ASSISTANT_INPUT')
}

test('IC-010 未授权工具、越界目标与非法结构不执行且整批不落库', async () => {
  const sc = await suite.next()
  const canvas = await createAssistantCanvas(suite.harness, sc)
  await assertForbiddenTarget(sc, canvas.id)
  await assertIllegalStructure(sc, canvas.id)
  await assertUnauthorizedAndTampered(sc, canvas.id)
})

async function assertStaleConfirmAndReject(
  sc: ModelScenario,
  canvasId: string,
  grantId: string,
): Promise<void> {
  const { harness } = suite
  const run = await runAssistant(harness, sc, canvasId, editBody(grantId, 'canvas-create'))
  assert.equal(run.status, 200, run.text)
  const changeId = (run.body as { change: { id: string } }).change.id
  const doc = canvasDoc()
  const saved = await apiCall(harness, sc, `${canvasBase(sc.group, canvasId)}/document`, {
    method: 'PUT',
    body: { expectedVersion: 1, document: { ...doc, viewport: { x: 5, y: 5, k: 1 } } },
  })
  assert.equal(saved.status, 200, saved.text)
  assert.equal((saved.body as { canvas: { version: number } }).canvas.version, 2)
  const stale = await confirmChange(harness, sc, canvasId, changeId)
  assertAssistantError(stale, 409, 'ASSISTANT_CHANGE_STALE')
  const afterStale = await openAssistantCanvas(harness, sc, canvasId)
  assert.equal(afterStale.version, 2)
  assert.deepEqual(afterStale.document.viewport, { x: 5, y: 5, k: 1 })
  const pending = await listChanges(harness, sc, canvasId, '?status=pending')
  assert.equal(pending.length, 1)
  assert.equal(pending[0]?.status, 'pending')
  const rejected = await rejectChange(harness, sc, canvasId, changeId)
  assert.equal(rejected.status, 200)
  const undoRejected = await undoChange(harness, sc, canvasId, changeId)
  assertAssistantError(undoRejected, 409, 'ASSISTANT_CHANGE_STATE_CONFLICT')
}

async function assertStaleUndo(sc: ModelScenario, canvasId: string, grantId: string): Promise<void> {
  const { harness } = suite
  const secondRun = await runAssistant(harness, sc, canvasId, editBody(grantId, 'canvas-create'))
  assert.equal(secondRun.status, 200, secondRun.text)
  const secondId = (secondRun.body as { change: { id: string; baseVersion: number } }).change
  assert.equal(secondId.baseVersion, 2)
  const wrongVersion = await confirmChange(harness, sc, canvasId, secondId.id, { expectedVersion: 9 })
  assertAssistantError(wrongVersion, 409, 'ASSISTANT_CHANGE_STALE')
  const confirmed = await confirmChange(harness, sc, canvasId, secondId.id)
  assert.equal(confirmed.status, 200, confirmed.text)
  assert.equal((confirmed.body as { canvas: { version: number } }).canvas.version, 3)
  const confirmedDocument = (confirmed.body as { canvas: { document: Record<string, unknown> } }).canvas
    .document
  const savedAgain = await apiCall(harness, sc, `${canvasBase(sc.group, canvasId)}/document`, {
    method: 'PUT',
    body: {
      expectedVersion: 3,
      document: { ...confirmedDocument, autoTitlePending: false },
    },
  })
  assert.equal(savedAgain.status, 200, savedAgain.text)
  const staleUndo = await undoChange(harness, sc, canvasId, secondId.id)
  assertAssistantError(staleUndo, 409, 'ASSISTANT_CHANGE_STALE')
  const stillApplied = await listChanges(harness, sc, canvasId)
  assert.equal(stillApplied.find((item) => item.id === secondId.id)?.status, 'applied')
  assert.equal((await openAssistantCanvas(harness, sc, canvasId)).version, 4)
}

test('IC-010 过期版本与状态冲突阻断确认和撤销且保留变更', async () => {
  const sc = await suite.next()
  const canvas = await createAssistantCanvas(suite.harness, sc)
  const grant = await createGrant(suite.harness, sc, canvas.id, {
    allowedTools: ['create_text_node'],
    allowedNodeIds: ['text-1'],
  })
  await assertStaleConfirmAndReject(sc, canvas.id, grant.grant.id)
  await assertStaleUndo(sc, canvas.id, grant.grant.id)
})

test('IC-010 非 IC 工作台、只读角色与非法输入被拒绝', async () => {
  const sc = await suite.next()
  const canvas = await createAssistantCanvas(suite.harness, sc)
  const viewer = await suite.harness.addViewer(sc)
  const viewerGrant = await suite.harness.request(assistantPath(sc.group, canvas.id, '/grants'), {
    method: 'POST',
    cookie: viewer.cookie,
    body: { allowedTools: ['get_canvas_summary'], allowedNodeIds: [] },
  })
  assertAssistantError(viewerGrant, 403, 'ROLE_FORBIDDEN')
  const viewerList = await suite.harness.request(assistantPath(sc.group, canvas.id, '/grants'), {
    cookie: viewer.cookie,
  })
  assert.equal(viewerList.status, 200)
  assert.deepEqual((viewerList.body as { grants: unknown[] }).grants, [])

  const cy = await suite.harness.newScenario('cy')
  const denied = await suite.harness.request(
    `/v1/workbench/workspaces/${cy.group.workspaceId}/workbenches/cy/canvases/${canvas.id}/assistant/grants`,
    { method: 'POST', cookie: cy.group.account.cookie, body: { allowedTools: ['get_canvas_summary'] } },
  )
  assertAssistantError(denied, 403, 'ASSISTANT_WORKBENCH_FORBIDDEN')
  const wrongMethod = await suite.harness.request(
    `/v1/workbench/workspaces/${sc.group.workspaceId}/workbenches/ic/canvases/${canvas.id}/assistant/unknown`,
    { cookie: sc.group.account.cookie },
  )
  assert.equal(wrongMethod.status, 404)
})

test('IC-010 省略范围和显式只读都不能借长期授权删除，只有真实选择才能整理', async () => {
  const { harness: h, initial: sc } = suite
  const { id } = await createAssistantCanvas(h, sc)
  const { grant } = await createGrant(h, sc, id, {
    allowedTools: ALL_TOOLS,
    allowedNodeIds: ['text-1', 'text-2'],
  })
  const before = await openAssistantCanvas(h, sc, id)
  for (const extra of [{}, { turnScope: { mode: 'read' } }]) {
    for (const model of ['canvas-delete', 'canvas-delete-connection', 'canvas-arrange']) {
      const result = await runAssistant(h, sc, id, {
        ...runBody(grant.id, model, '只总结“整理”，不要删除节点或连线'),
        ...extra,
        selectedNodeIds: ['text-1'],
      })
      assert.equal(result.status, 422)
      const sent = h.simulator.requests.at(-1)?.body as { input: { tools: { name: string }[] } }
      assert.deepEqual(
        sent.input.tools.map((t) => t.name),
        ['get_canvas_summary', 'query_canvas_nodes', 'get_node'],
      )
    }
  }
  assert.deepEqual(await listChanges(h, sc, id), [])
  for (const mode of ['selected', 'all']) {
    const result = await runAssistant(h, sc, id, {
      ...runBody(grant.id, 'canvas-arrange', '按勾选范围摆放'),
      selectedNodeIds: ['text-1'],
      turnScope: { mode },
    })
    assert.equal(result.status, 200)
    const { change } = result.body as {
      change: { status: string; operations: { targetIds: string[] }[]; preview: { updatedNodeIds: string[] } }
    }
    assert.equal(change.status, 'pending')
    assert.deepEqual(change.operations[0]?.targetIds, mode === 'selected' ? ['text-1'] : ['text-1', 'text-2'])
    assert.deepEqual(change.preview.updatedNodeIds, mode === 'selected' ? [] : ['text-2'])
  }
  assert.deepEqual(await openAssistantCanvas(h, sc, id), before)
})

test('IC-010 本轮范围严格解析，缺授权、空选区及多余字段不调用模型', async () => {
  const { harness: h, initial: sc } = suite
  const { id } = await createAssistantCanvas(h, sc)
  const { grant } = await createGrant(h, sc, id, {
    allowedTools: ALL_TOOLS,
    allowedNodeIds: ['text-1', 'text-2'],
  })
  const start = h.simulator.requests.length
  for (const turnScope of [
    null,
    [],
    {},
    'edit',
    { mode: 'write' },
    { mode: 'selected' },
    { mode: 'edit', id: 'text-1' },
    { mode: 'deleteNode' },
    { mode: 'deleteEdge', id: '' },
    { mode: 'deleteNode', id: 'text-1', other: true },
  ]) {
    const result = await runAssistant(h, sc, id, { ...runBody(grant.id, 'canvas-chat'), turnScope })
    assertAssistantError(result, 400, 'INVALID_ASSISTANT_INPUT')
  }
  const guest = runBody(undefined, 'canvas-chat')
  assertAssistantError(
    await runAssistant(h, sc, id, { ...guest, turnScope: { mode: 'edit' } }),
    400,
    'INVALID_ASSISTANT_INPUT',
  )
  assert.equal(h.simulator.requests.length, start)
  const body = { ...guest, idempotencyKey: 'guest-read' }
  const first = await runAssistant(h, sc, id, body)
  assert.equal(first.status, 200, first.text)
  assert.deepEqual((await runAssistant(h, sc, id, { ...body, turnScope: { mode: 'read' } })).body, first.body)
})

test('IC-010 同键绑定选区及操作，精确删边和后续编辑分别确认', async () => {
  const { harness: h, initial: sc } = suite
  const { id } = await createAssistantCanvas(h, sc)
  const { grant } = await createGrant(h, sc, id, {
    allowedTools: ALL_TOOLS,
    allowedNodeIds: ['text-1', 'text-2'],
  })
  const input = {
    ...runBody(grant.id, 'canvas-delete-connection'),
    turnScope: { mode: 'deleteEdge', id: 'edge-1' },
    selectedNodeIds: ['text-1'],
    idempotencyKey: 'one-edge',
  }
  const run = await runAssistant(h, sc, id, input)
  assert.equal(run.status, 200, run.text)
  const start = h.simulator.requests.length
  assert.deepEqual((await runAssistant(h, sc, id, input)).body, run.body)
  for (const fields of [
    { turnScope: { mode: 'read' } },
    { turnScope: { mode: 'deleteEdge', id: 'edge-2' } },
    { selectedNodeIds: ['text-2'] },
  ]) {
    assertAssistantError(
      await runAssistant(h, sc, id, { ...input, ...fields }),
      400,
      'INVALID_ASSISTANT_INPUT',
    )
  }
  assert.equal(h.simulator.requests.length, start)
  const { change } = run.body as { change: { id: string; preview: { removedEdgeIds: string[] } } }
  assert.deepEqual(change.preview.removedEdgeIds, ['edge-1'])
  assert.equal((await openAssistantCanvas(h, sc, id)).document.edges.length, 1)
  assert.equal((await confirmChange(h, sc, id, change.id)).status, 200)
  assert.equal((await openAssistantCanvas(h, sc, id)).document.edges.length, 0)
  const edit = await runAssistant(h, sc, id, editBody(grant.id, 'canvas-create'))
  assert.equal(edit.status, 200, edit.text)
  const next = (edit.body as { change: { id: string } }).change
  assert.equal((await openAssistantCanvas(h, sc, id)).document.nodes.length, 2)
  assert.equal((await confirmChange(h, sc, id, next.id)).status, 200)
  assert.equal((await openAssistantCanvas(h, sc, id)).document.nodes.length, 3)
  assert.equal((await undoChange(h, sc, id, next.id)).status, 200)
  assert.equal((await openAssistantCanvas(h, sc, id)).document.nodes.length, 2)
})

test('IC-010 确认时拦截授权内却超出本轮选区的替换文档', async () => {
  const { harness, initial: sc } = suite
  const canvas = await createAssistantCanvas(harness, sc)
  const { grant } = await createGrant(harness, sc, canvas.id, {
    allowedTools: ['get_node', 'arrange_nodes', 'delete_node'],
    allowedNodeIds: ['text-1', 'text-2'],
  })
  const result = await runAssistant(harness, sc, canvas.id, {
    ...runBody(grant.id, 'canvas-arrange', '只整理选中的节点'),
    turnScope: { mode: 'selected' },
    selectedNodeIds: ['text-1'],
  })
  assert.equal(result.status, 200)
  const changeId = (result.body as { change: { id: string } }).change.id
  const forged = structuredClone(canvas.document)
  forged.nodes[1]!.position.x = 110
  assert.equal(await overwriteChangeDocuments(harness.adminUrl, changeId, forged), 1)
  assertAssistantError(
    await confirmChange(harness, sc, canvas.id, changeId),
    403,
    'ASSISTANT_TARGET_FORBIDDEN',
  )
  assert.deepEqual((await openAssistantCanvas(harness, sc, canvas.id)).document, canvas.document)
  assert.equal((await listChanges(harness, sc, canvas.id))[0]?.status, 'pending')
})
