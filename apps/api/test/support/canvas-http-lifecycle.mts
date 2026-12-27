import assert from 'node:assert/strict'
import type { PermissionContext } from './permissions-http-flow.mts'
import type { SyntheticGroup } from './projects-http-flow.mts'
import {
  assertCanvasFailure,
  canvasPath,
  copyCanvas,
  createCanvas,
  deleteCanvas,
  listCanvases,
  openCanvas,
  renameCanvas,
  saveCanvasDocument,
  type CanvasProjectView,
  type CanvasSummaryView,
} from './canvas-http-client.mts'
import { canvasFixtureDocument } from './canvas-http-fixture.mts'

export type CanvasLifecycleState = {
  original: CanvasProjectView
  copyId: string
  deletedCopy: CanvasSummaryView
}

function updatedFixture(): ReturnType<typeof canvasFixtureDocument> {
  const document = canvasFixtureDocument()
  document.nodes[0]!.title = 'cuts-updated.mp4'
  document.viewport.x = 99
  return document
}

async function verifyStaleRename(
  ctx: PermissionContext,
  group: SyntheticGroup,
  canvas: CanvasProjectView,
): Promise<void> {
  const response = await ctx.client.request(canvasPath(group, canvas.id), {
    method: 'PATCH',
    cookie: group.account.cookie,
    body: { expectedVersion: 1, name: '过期改名' },
  })
  assertCanvasFailure(response, 412, 'CANVAS_VERSION_CONFLICT', [canvas.name, canvas.id])
}

async function verifySaveDocument(
  ctx: PermissionContext,
  group: SyntheticGroup,
  canvas: CanvasProjectView,
): Promise<CanvasProjectView> {
  const updated = updatedFixture()
  const saved = await saveCanvasDocument(ctx, group, {
    canvasId: canvas.id,
    expectedVersion: canvas.version,
    document: updated,
  })
  assert.equal(saved.version, canvas.version + 1)
  assert.equal(saved.name, canvas.name)
  assert.equal(updated.autoTitlePending, true)
  assert.equal(canvas.document.autoTitlePending, false)
  assert.deepEqual(saved.document, { ...updated, autoTitlePending: false })
  const stale = await ctx.client.request(`${canvasPath(group, canvas.id)}/document`, {
    method: 'PUT',
    cookie: group.account.cookie,
    body: { expectedVersion: canvas.version, document: updated },
  })
  assertCanvasFailure(stale, 412, 'CANVAS_VERSION_CONFLICT', [canvas.name, canvas.id])
  const broken = await ctx.client.request(`${canvasPath(group, canvas.id)}/document`, {
    method: 'PUT',
    cookie: group.account.cookie,
    body: { expectedVersion: saved.version, document: { ...updated, nodes: 'bad' } },
  })
  assertCanvasFailure(broken, 400, 'INVALID_CANVAS_DOCUMENT', [canvas.name, canvas.id])
  assert.deepEqual(await openCanvas(ctx, group, canvas.id), saved)
  return saved
}

async function verifyCopyIsolation(
  ctx: PermissionContext,
  group: SyntheticGroup,
  original: CanvasProjectView,
): Promise<{ copy: CanvasProjectView; deleted: CanvasSummaryView }> {
  const copy = await copyCanvas(ctx, group, {
    canvasId: original.id,
    expectedVersion: original.version,
    name: original.name,
  })
  assert.notEqual(copy.id, original.id)
  assert.equal(copy.version, 1)
  assert.equal(copy.name, original.name)
  assert.deepEqual(copy.document, { ...original.document, autoTitlePending: false })
  const renamed = await renameCanvas(ctx, group, {
    canvasId: copy.id,
    expectedVersion: 1,
    name: '副本改名',
  })
  assert.equal(renamed.version, 2)
  const copyDocument = canvasFixtureDocument()
  copyDocument.nodes[0]!.title = '副本内容'
  const saved = await saveCanvasDocument(ctx, group, {
    canvasId: copy.id,
    expectedVersion: renamed.version,
    document: copyDocument,
  })
  assert.equal(saved.version, 3)
  const deleted = await deleteCanvas(ctx, group, {
    canvasId: copy.id,
    expectedVersion: saved.version,
  })
  assert.equal(deleted.status, 'deleted')
  assert.equal(deleted.version, 4)
  assert.notEqual(deleted.deletedAt, null)
  assert.deepEqual(await openCanvas(ctx, group, original.id), original)
  return { copy, deleted }
}

async function verifyTombstones(
  ctx: PermissionContext,
  group: SyntheticGroup,
  original: CanvasProjectView,
  copy: CanvasProjectView,
  deleted: CanvasSummaryView,
): Promise<void> {
  const active = await listCanvases(ctx, group)
  assert.deepEqual(
    active.map((item) => item.id),
    [original.id],
  )
  const all = await listCanvases(ctx, group, { includeDeleted: true })
  assert.deepEqual(
    all.map((item) => [item.id, item.status]),
    [
      [original.id, 'active'],
      [copy.id, 'deleted'],
    ],
  )
  assert.equal(all.find((item) => item.id === copy.id)?.deletedAt, deleted.deletedAt)
  assertCanvasFailure(
    await ctx.client.request(canvasPath(group, copy.id), { cookie: group.account.cookie }),
    404,
    'CANVAS_PROJECT_NOT_FOUND',
    [copy.name, copy.id],
  )
  assertCanvasFailure(
    await ctx.client.request(canvasPath(group, copy.id), {
      method: 'DELETE',
      cookie: group.account.cookie,
      body: { expectedVersion: deleted.version },
    }),
    404,
    'CANVAS_PROJECT_NOT_FOUND',
    [copy.name, copy.id],
  )
}

export async function verifyCanvasLifecycle(
  ctx: PermissionContext,
  group: SyntheticGroup,
): Promise<CanvasLifecycleState> {
  const created = await createCanvas(ctx, group, {
    name: '同名画布',
    document: canvasFixtureDocument(),
  })
  assert.equal(created.version, 1)
  assert.equal(created.status, 'active')
  assert.equal(created.deletedAt, null)
  assert.deepEqual(created.document, canvasFixtureDocument())
  assert.deepEqual(
    (await listCanvases(ctx, group)).map((item) => [item.id, item.version]),
    [[created.id, 1]],
  )
  assert.deepEqual(await openCanvas(ctx, group, created.id), created)
  const renamed = await renameCanvas(ctx, group, {
    canvasId: created.id,
    expectedVersion: 1,
    name: '改名画布',
  })
  assert.equal(renamed.version, 2)
  assert.equal(renamed.name, '改名画布')
  assert.deepEqual(renamed.document, { ...created.document, autoTitlePending: false })
  await verifyStaleRename(ctx, group, created)
  const saved = await verifySaveDocument(ctx, group, renamed)
  const staleCopy = await ctx.client.request(`${canvasPath(group, saved.id)}/copy`, {
    method: 'POST',
    cookie: group.account.cookie,
    body: { expectedVersion: 2, name: '过期副本' },
  })
  assertCanvasFailure(staleCopy, 412, 'CANVAS_VERSION_CONFLICT', [saved.name, saved.id])
  const { copy, deleted } = await verifyCopyIsolation(ctx, group, saved)
  await verifyTombstones(ctx, group, saved, copy, deleted)
  return { original: saved, copyId: copy.id, deletedCopy: deleted }
}

export async function verifyCanvasRestored(
  ctx: PermissionContext,
  group: SyntheticGroup,
  state: CanvasLifecycleState,
): Promise<void> {
  assert.deepEqual(await openCanvas(ctx, group, state.original.id), state.original)
  assert.deepEqual(
    (await listCanvases(ctx, group)).map((item) => item.id),
    [state.original.id],
  )
  const all = await listCanvases(ctx, group, { includeDeleted: true })
  assert.deepEqual(
    all.map((item) => [item.id, item.status]),
    [
      [state.original.id, 'active'],
      [state.copyId, 'deleted'],
    ],
  )
  assert.equal(all.find((item) => item.id === state.copyId)?.deletedAt, state.deletedCopy.deletedAt)
}
