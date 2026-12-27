import assert from 'node:assert/strict'
import { after, before, test } from 'node:test'
import { overwriteChangeDocuments } from '../../../infrastructure/database/support/canvas-assistant-probe.mts'
import type { CanvasDocument } from '../src/canvas/index.ts'
import {
  apiCall,
  assertAssistantError,
  assistantPath,
  confirmChange,
  createAssistantCanvas,
  createGrant,
  createGroupAssistantCanvas,
  groupCanvasDoc,
  listAudit,
  listChanges,
  mcpCall,
  rpc,
  openAssistantCanvas,
  runAssistant,
  undoChange,
} from './support/canvas-assistant-http.mts'
import {
  planGroupBatch,
  editBody,
  runBody,
  startAssistantSuite,
  type AssistantSuite,
} from './support/canvas-assistant-suite.mts'
import type { ModelScenario } from './support/mp-005-harness.mts'

let suite: AssistantSuite

before(async () => {
  suite = await startAssistantSuite()
})

after(async () => {
  await suite.harness.close()
})

type GroupRunBody = {
  status: string
  change: {
    id: string
    status: string
    baseVersion: number
    operations: Array<{ tool: string; targetIds: string[]; summary: string }>
    preview: {
      addedNodeIds: string[]
      updatedNodeIds: string[]
      removedNodeIds: string[]
      addedEdgeIds: string[]
      removedEdgeIds: string[]
    }
  }
  canvasVersion: number
}

type ConfirmedGroupBody = {
  change: { status: string; appliedVersion: number }
  canvas: { version: number; document: CanvasDocument }
}

type UndoneGroupBody = {
  change: { status: string; undoneAt: string | null }
  canvas: { version: number; document: CanvasDocument }
}

function withoutGroup(document: CanvasDocument): CanvasDocument {
  return {
    ...document,
    nodes: document.nodes
      .filter((node) => node.id !== 'group-g')
      .map((node) => {
        if (node.metadata.groupId !== 'group-g') return node
        const metadata = { ...node.metadata }
        delete metadata.groupId
        return { ...node, metadata }
      }),
  }
}

function assertMembersUngrouped(document: CanvasDocument, expectedIds: readonly string[]): void {
  assert.deepEqual(
    document.nodes.map((node) => node.id),
    expectedIds,
  )
  for (const node of document.nodes) {
    assert.equal(Object.hasOwn(node.metadata, 'groupId'), false, `节点仍引用已删除分组：${node.id}`)
  }
}

async function assertPartialGroupDeleteDenied(
  sc: ModelScenario,
  canvasId: string,
  version: number,
): Promise<void> {
  const { harness } = suite
  const partial = await createGrant(harness, sc, canvasId, {
    allowedTools: ['delete_node'],
    allowedNodeIds: ['group-g', 'node-a'],
  })
  const denied = await runAssistant(harness, sc, canvasId, {
    ...runBody(partial.grant.id, 'canvas-group-delete'),
    turnScope: { mode: 'deleteNode', id: 'group-g' },
  })
  assertAssistantError(denied, 403, 'ASSISTANT_TARGET_FORBIDDEN')
  assert.deepEqual(await listChanges(harness, sc, canvasId), [])
  const unchanged = await openAssistantCanvas(harness, sc, canvasId)
  assert.equal(unchanged.version, version)
  assert.deepEqual(unchanged.document, groupCanvasDoc())
  const audit = await listAudit(harness, sc, canvasId)
  assert.ok(
    audit.some(
      (entry) =>
        entry.action === 'tool.call' &&
        entry.outcome === 'denied' &&
        entry.toolName === 'delete_node' &&
        entry.reason === 'ASSISTANT_TARGET_FORBIDDEN',
    ),
  )
}

async function assertGroupDeleteDetail(sc: ModelScenario, canvasId: string, changeId: string): Promise<void> {
  const detailResponse = await apiCall(
    suite.harness,
    sc,
    assistantPath(sc.group, canvasId, `/changes/${changeId}`),
  )
  assert.equal(detailResponse.status, 200)
  const detail = (
    detailResponse.body as {
      change: {
        id: string
        operations: Array<{ tool: string; targetIds: string[] }>
        beforeDocument: CanvasDocument
        afterDocument: CanvasDocument
      }
    }
  ).change
  assert.equal(detail.id, changeId)
  assert.equal(detail.operations.length, 1)
  assert.equal(detail.operations[0]?.tool, 'delete_node')
  assert.deepEqual(detail.operations[0]?.targetIds, ['group-g'])
  assert.deepEqual(detail.beforeDocument, groupCanvasDoc())
  assert.deepEqual(detail.afterDocument, withoutGroup(groupCanvasDoc()))
}

async function assertGroupDeleteConfirmed(
  sc: ModelScenario,
  canvasId: string,
  changeId: string,
  baseVersion: number,
): Promise<void> {
  const { harness } = suite
  const confirmed = await confirmChange(harness, sc, canvasId, changeId)
  assert.equal(confirmed.status, 200, confirmed.text)
  const confirmedBody = confirmed.body as ConfirmedGroupBody
  assert.equal(confirmedBody.change.status, 'applied')
  assert.equal(confirmedBody.change.appliedVersion, baseVersion + 1)
  assert.equal(confirmedBody.canvas.version, baseVersion + 1)
  assertMembersUngrouped(confirmedBody.canvas.document, ['node-a', 'node-b'])
  const changes = await listChanges(harness, sc, canvasId)
  assert.equal(changes.length, 1)
  assert.equal(changes[0]?.id, changeId)
  assert.equal(changes[0]?.status, 'applied')
  assert.deepEqual(changes[0]?.preview.removedNodeIds, ['group-g'])
}

async function assertUndoRestores(
  sc: ModelScenario,
  canvasId: string,
  changeId: string,
  expectedVersion: number,
): Promise<void> {
  const undone = await undoChange(suite.harness, sc, canvasId, changeId)
  assert.equal(undone.status, 200, undone.text)
  const undoneBody = undone.body as UndoneGroupBody
  assert.equal(undoneBody.change.status, 'undone')
  assert.ok(undoneBody.change.undoneAt)
  assert.equal(undoneBody.canvas.version, expectedVersion)
  assert.deepEqual(undoneBody.canvas.document, groupCanvasDoc())
}

async function assertFullGroupDeleteApplied(
  sc: ModelScenario,
  canvasId: string,
  grantId: string,
  baseVersion: number,
): Promise<void> {
  const run = await runAssistant(suite.harness, sc, canvasId, {
    ...runBody(grantId, 'canvas-group-delete'),
    turnScope: { mode: 'deleteNode', id: 'group-g' },
  })
  assert.equal(run.status, 200, run.text)
  const body = run.body as GroupRunBody
  assert.equal(body.status, 'ok')
  assert.equal(body.change.status, 'pending')
  assert.equal(body.change.baseVersion, baseVersion)
  assert.deepEqual(
    body.change.operations.map((operation) => ({ tool: operation.tool, targetIds: operation.targetIds })),
    [{ tool: 'delete_node', targetIds: ['group-g'] }],
  )
  assert.ok((body.change.operations[0]?.summary ?? '').length > 0)
  assert.deepEqual(body.change.preview, {
    addedNodeIds: [],
    updatedNodeIds: ['node-a', 'node-b'],
    removedNodeIds: ['group-g'],
    addedEdgeIds: [],
    removedEdgeIds: [],
  })
  await assertGroupDeleteDetail(sc, canvasId, body.change.id)
  await assertGroupDeleteConfirmed(sc, canvasId, body.change.id, baseVersion)
  await assertUndoRestores(sc, canvasId, body.change.id, baseVersion + 2)
}

async function assertFullGroupBatchApplied(
  sc: ModelScenario,
  canvasId: string,
  grantId: string,
  baseVersion: number,
): Promise<void> {
  const { harness } = suite
  const mixed = await runAssistant(harness, sc, canvasId, {
    ...runBody(grantId, 'canvas-group-delete-batch'),
    turnScope: { mode: 'deleteNode', id: 'group-g' },
  })
  assert.equal(mixed.status, 422, mixed.text)
  const run = await planGroupBatch(harness, sc, canvasId, grantId)
  assert.equal(run.status, 200, run.text)
  const body = run.body as GroupRunBody
  assert.equal(body.change.status, 'pending')
  assert.equal(body.change.baseVersion, baseVersion)
  assert.deepEqual(
    body.change.operations.map((operation) => operation.tool),
    ['delete_node', 'create_text_node'],
  )
  assert.deepEqual(body.change.operations[0]?.targetIds, ['group-g'])
  assert.equal(body.change.preview.addedNodeIds.length, 1)
  assert.deepEqual(body.change.preview.updatedNodeIds, ['node-a', 'node-b'])
  assert.deepEqual(body.change.preview.removedNodeIds, ['group-g'])
  const confirmed = await confirmChange(harness, sc, canvasId, body.change.id)
  assert.equal(confirmed.status, 200, confirmed.text)
  const confirmedBody = confirmed.body as ConfirmedGroupBody
  assert.equal(confirmedBody.canvas.version, baseVersion + 1)
  const created = confirmedBody.canvas.document.nodes.find((node) => node.title === '批内新节点')
  assert.ok(created)
  assert.equal(created.metadata.content, '批内新正文')
  assertMembersUngrouped(confirmedBody.canvas.document, ['node-a', 'node-b', created.id])
  await assertUndoRestores(sc, canvasId, body.change.id, baseVersion + 2)
}

test('IC-010 删除分组须覆盖级联影响的成员，全授权可确认撤销且批量不误伤', async () => {
  const sc = await suite.next()
  const canvas = await createGroupAssistantCanvas(suite.harness, sc)
  await assertPartialGroupDeleteDenied(sc, canvas.id, canvas.version)
  const full = await createGrant(suite.harness, sc, canvas.id, {
    allowedTools: ['delete_node', 'create_text_node'],
    allowedNodeIds: ['group-g', 'node-a', 'node-b'],
  })
  await assertFullGroupDeleteApplied(sc, canvas.id, full.grant.id, canvas.version)
  await assertFullGroupBatchApplied(sc, canvas.id, full.grant.id, canvas.version + 2)
})

test('IC-010 删除节点保留关联边清理语义，不要求连线对端节点授权', async () => {
  const { harness } = suite
  const sc = await suite.next()
  const canvas = await createAssistantCanvas(harness, sc)
  const grant = await createGrant(harness, sc, canvas.id, {
    allowedTools: ['delete_node'],
    allowedNodeIds: ['text-1'],
  })
  const run = await runAssistant(harness, sc, canvas.id, {
    ...runBody(grant.grant.id, 'canvas-delete'),
    turnScope: { mode: 'deleteNode', id: 'text-1' },
  })
  assert.equal(run.status, 200, run.text)
  const body = run.body as GroupRunBody
  assert.equal(body.change.status, 'pending')
  assert.deepEqual(body.change.preview, {
    addedNodeIds: [],
    updatedNodeIds: [],
    removedNodeIds: ['text-1'],
    addedEdgeIds: [],
    removedEdgeIds: ['edge-1'],
  })
  const confirmed = await confirmChange(harness, sc, canvas.id, body.change.id)
  assert.equal(confirmed.status, 200, confirmed.text)
  const document = (confirmed.body as ConfirmedGroupBody).canvas.document
  assert.deepEqual(
    document.nodes.map((node) => node.id),
    ['text-2'],
  )
  assert.deepEqual(document.edges, [])
})

test('IC-010 确认落库按变更文档重新校验授权，不信任旧差异记录', async () => {
  const { harness } = suite
  const sc = await suite.next()
  const canvas = await createGroupAssistantCanvas(harness, sc)
  const partial = await createGrant(harness, sc, canvas.id, {
    allowedTools: ['create_text_node'],
    allowedNodeIds: ['group-g', 'node-a'],
  })
  const run = await runAssistant(harness, sc, canvas.id, editBody(partial.grant.id, 'canvas-create'))
  assert.equal(run.status, 200, run.text)
  const changeId = (run.body as { change: { id: string } }).change.id
  const updated = await overwriteChangeDocuments(harness.adminUrl, changeId, withoutGroup(groupCanvasDoc()))
  assert.equal(updated, 1)
  const confirmed = await confirmChange(harness, sc, canvas.id, changeId)
  assertAssistantError(confirmed, 403, 'ASSISTANT_TARGET_FORBIDDEN')
  const wrongBase = withoutGroup(groupCanvasDoc())
  assert.equal(await overwriteChangeDocuments(harness.adminUrl, changeId, wrongBase, wrongBase), 1)
  const mismatched = await confirmChange(harness, sc, canvas.id, changeId)
  assertAssistantError(mismatched, 409, 'ASSISTANT_CHANGE_STALE')
  const unchanged = await openAssistantCanvas(harness, sc, canvas.id)
  assert.equal(unchanged.version, canvas.version)
  assert.deepEqual(unchanged.document, groupCanvasDoc())
  const changes = await listChanges(harness, sc, canvas.id)
  assert.equal(changes.find((change) => change.id === changeId)?.status, 'pending')
})

async function propose(token: string, name: string, args: Record<string, unknown>) {
  const response = await mcpCall(suite.harness, rpc('tools/call', { name, arguments: args }), token)
  assert.equal(response.status, 200, response.text)
  const { result } = response.body as {
    result: { structuredContent: { change: GroupRunBody['change'] } | { code: string } }
  }
  return result.structuredContent
}

test('IC-010 按多选顺序整理，显式成员单独定位，其余成员随组移动，旧提案失效', async () => {
  const { harness } = suite
  const sc = await suite.next()
  const canvas = await createGroupAssistantCanvas(harness, sc)
  const args = { nodeIds: ['node-b', 'group-g'], columns: 1 }
  const partial = await createGrant(harness, sc, canvas.id, {
    allowedTools: ['arrange_nodes'],
    allowedNodeIds: args.nodeIds,
  })
  const denied = await propose(partial.token, 'arrange_nodes', args)
  assert.ok('code' in denied)
  assert.equal(denied.code, 'ASSISTANT_TARGET_FORBIDDEN')
  assert.deepEqual(await listChanges(harness, sc, canvas.id), [])
  const { token } = await createGrant(harness, sc, canvas.id, {
    allowedTools: ['arrange_nodes', 'update_node'],
    allowedNodeIds: ['group-g', 'node-a', 'node-b'],
  })
  const older = await propose(token, 'update_node', { nodeId: 'group-g', position: { x: 10, y: 20 } })
  assert.ok('change' in older)
  assert.deepEqual(older.change.preview.updatedNodeIds, ['node-a', 'node-b', 'group-g'])
  const arranged = await propose(token, 'arrange_nodes', args)
  assert.ok('change' in arranged)
  assert.deepEqual(arranged.change.operations[0]?.targetIds, ['node-b', 'group-g', 'node-a'])
  const applied = await confirmChange(harness, sc, canvas.id, arranged.change.id)
  assert.equal(applied.status, 200, applied.text)
  const stale = await confirmChange(harness, sc, canvas.id, older.change.id)
  assertAssistantError(stale, 409, 'ASSISTANT_CHANGE_STALE')
  const current = await openAssistantCanvas(harness, sc, canvas.id)
  assert.deepEqual(
    current.document.nodes.map((node) => node.position),
    [
      { x: 0, y: 360 },
      { x: -40, y: -40 },
      { x: -40, y: 320 },
    ],
  )
  await assertUndoRestores(sc, canvas.id, arranged.change.id, canvas.version + 2)
})

test('IC-010 撤销时即使版本相同，应用快照不符也保留当前画布与已应用状态', async () => {
  const { harness } = suite
  const sc = await suite.next()
  const canvas = await createGroupAssistantCanvas(harness, sc)
  const { token } = await createGrant(harness, sc, canvas.id, {
    allowedTools: ['update_node'],
    allowedNodeIds: ['group-g', 'node-a', 'node-b'],
  })
  const proposal = await propose(token, 'update_node', { nodeId: 'group-g', position: { x: 10, y: 20 } })
  assert.ok('change' in proposal)
  const changeId = proposal.change.id
  const confirmed = await confirmChange(harness, sc, canvas.id, changeId)
  assert.equal(confirmed.status, 200, confirmed.text)
  const applied = await openAssistantCanvas(harness, sc, canvas.id)
  assert.deepEqual(
    applied.document.nodes.map((node) => node.position),
    [
      { x: 50, y: 60 },
      { x: 470, y: 60 },
      { x: 10, y: 20 },
    ],
  )
  assert.equal(await overwriteChangeDocuments(harness.adminUrl, changeId, groupCanvasDoc()), 1)
  const undo = await undoChange(harness, sc, canvas.id, changeId)
  assertAssistantError(undo, 409, 'ASSISTANT_CHANGE_STALE')
  assert.deepEqual(await openAssistantCanvas(harness, sc, canvas.id), applied)
  assert.equal((await listChanges(harness, sc, canvas.id))[0]?.status, 'applied')
})
