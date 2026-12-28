import { assertUnchanged } from './qa-shared-compare.mts'
import { narration } from './qa-shared-jm.mts'
import assert from 'node:assert/strict'
import { assertNoAssetLeak, assetsPath, syntheticPng, uploadNewAsset } from './assets-http-flow.mts'
import {
  assertCanvasFailure,
  canvasPath,
  deleteCanvas,
  exportCanvasPackage,
  importCanvasPackage,
  listCanvases,
  openCanvas,
} from './canvas-http-client.mts'
import { clipAction, listClips } from './gallery-http-client.mts'
import type { GalleryClipView } from './gallery-http-types.mts'
import { listTasks, taskOf } from './jm-http-flow.mts'
import { deleteTask, listTaskTrash, restoreTask, taskTrashOf, trashEntryOf } from './jm-016-recycle-flow.mts'
import {
  listAssetViews,
  listRecordsOf,
  snapshotOf,
  type SharedWorkspace,
  type WorkbenchRecords,
} from './qa-shared-shared-setup.mts'

function clipFrom(body: unknown, status: number): GalleryClipView {
  const payload = body as { status?: string; clip?: GalleryClipView }
  if (payload.status !== 'ok' || !payload.clip) {
    assert.fail(`图鉴成片响应异常: ${JSON.stringify(body)} (${status})`)
  }
  return payload.clip
}

async function verifyCanvasDeleteRestore(
  ws: SharedWorkspace,
  records: WorkbenchRecords,
  download: Buffer,
): Promise<void> {
  const beforeRecords = await listRecordsOf(ws)
  const before = {
    ic: await snapshotOf(ws, 'ic'),
    cy: await snapshotOf(ws, 'cy'),
    jm: await snapshotOf(ws, 'jm'),
  }
  const canvas = await openCanvas(ws.ctx, ws.groups.ic, records.canvas.id)
  const exported = await exportCanvasPackage(ws.ctx, ws.groups.ic, {
    projectIds: [canvas.id],
  })
  assert.equal(exported.projects.length, 1)
  assert.equal(exported.projects[0]?.project.title, '同名画布')
  const delivered = JSON.parse(download.toString('utf8')) as typeof exported
  assert.deepEqual(delivered.projects, exported.projects)
  const deleted = await deleteCanvas(ws.ctx, ws.groups.ic, {
    canvasId: canvas.id,
    expectedVersion: canvas.version,
  })
  assert.equal(deleted.status, 'deleted')
  assert.ok(deleted.deletedAt)
  assert.equal(deleted.version, canvas.version + 1)
  assert.deepEqual(await listCanvases(ws.ctx, ws.groups.ic), [])
  const all = await listCanvases(ws.ctx, ws.groups.ic, { includeDeleted: true })
  assert.deepEqual(
    all.map((entry) => [entry.id, entry.status]),
    [[canvas.id, 'deleted']],
  )
  const missing = await ws.ctx.client.request(canvasPath(ws.groups.ic, canvas.id), {
    cookie: ws.account.cookie,
  })
  assertCanvasFailure(missing, 404, 'CANVAS_PROJECT_NOT_FOUND', [canvas.name, canvas.id])
  const imported = await importCanvasPackage(ws.ctx, ws.groups.ic, { package: delivered })
  assert.equal(imported.length, 1)
  const restored = imported[0]!
  assert.notEqual(restored.id, canvas.id)
  assert.equal(restored.version, 1)
  assert.deepEqual(await openCanvas(ws.ctx, ws.groups.ic, restored.id), restored)
  assert.equal(restored.name, canvas.name)
  assert.deepEqual(restored.document, { ...canvas.document, autoTitlePending: false })
  assert.equal(restored.document.autoTitlePending, false)
  assert.deepEqual(restored.document.nodes, canvas.document.nodes)
  assert.deepEqual(restored.document.edges, canvas.document.edges)
  assert.deepEqual(restored.document.media, canvas.document.media)
  assert.deepEqual(
    (await listCanvases(ws.ctx, ws.groups.ic)).map((entry) => entry.id),
    [restored.id],
  )
  const afterRecords = await listRecordsOf(ws)
  assert.deepEqual(afterRecords.clips, beforeRecords.clips)
  assert.deepEqual(afterRecords.tasks, beforeRecords.tasks)
  assert.deepEqual(afterRecords.trash, beforeRecords.trash)
  for (const workbench of ['ic', 'cy', 'jm'] as const) {
    assert.deepEqual(await snapshotOf(ws, workbench), before[workbench])
  }
}

async function verifyClipDeleteRestore(ws: SharedWorkspace, records: WorkbenchRecords): Promise<void> {
  const beforeRecords = await listRecordsOf(ws)
  const before = {
    ic: await snapshotOf(ws, 'ic'),
    cy: await snapshotOf(ws, 'cy'),
    jm: await snapshotOf(ws, 'jm'),
  }
  const deletedResponse = await clipAction(
    ws.ctx,
    ws.groups.cy,
    ws.projects.cy.id,
    records.clip.clipId,
    'delete',
  )
  assert.equal(deletedResponse.status, 200, deletedResponse.text)
  const deleted = clipFrom(deletedResponse.body, deletedResponse.status)
  assert.equal(deleted.clipId, records.clip.clipId)
  assert.equal(deleted.status, 'deleted')
  assert.equal(deleted.referenceAllowed, false)
  const listedDeleted = await listClips(ws.ctx, ws.groups.cy, ws.projects.cy.id)
  assert.equal(listedDeleted.find((entry) => entry.clipId === deleted.clipId)?.status, 'deleted')
  const restoredResponse = await clipAction(
    ws.ctx,
    ws.groups.cy,
    ws.projects.cy.id,
    records.clip.clipId,
    'restore',
  )
  assert.equal(restoredResponse.status, 200, restoredResponse.text)
  const restored = clipFrom(restoredResponse.body, restoredResponse.status)
  assert.equal(restored.clipId, records.clip.clipId)
  assert.equal(restored.title, records.clip.title)
  assert.equal(restored.version, records.clip.version)
  assert.equal(restored.status, 'ready')
  assert.equal(restored.referenceAllowed, true)
  const listed = await listClips(ws.ctx, ws.groups.cy, ws.projects.cy.id)
  assert.equal(listed.length, 1)
  assert.equal(listed[0]?.clipId, records.clip.clipId)
  assert.equal(listed[0]?.status, 'ready')
  const afterRecords = await listRecordsOf(ws)
  assert.deepEqual(afterRecords.canvases, beforeRecords.canvases)
  assert.deepEqual(afterRecords.tasks, beforeRecords.tasks)
  assert.deepEqual(afterRecords.trash, beforeRecords.trash)
  for (const workbench of ['ic', 'cy', 'jm'] as const) {
    assert.deepEqual(await snapshotOf(ws, workbench), before[workbench])
  }
}

async function verifyTaskDeleteRestore(ws: SharedWorkspace, records: WorkbenchRecords): Promise<void> {
  const beforeRecords = await listRecordsOf(ws)
  const before = {
    ic: await snapshotOf(ws, 'ic'),
    cy: await snapshotOf(ws, 'cy'),
    jm: await snapshotOf(ws, 'jm'),
  }
  const prior = await narration(ws, records.task.id)
  assert.equal(prior.records.length, 1)
  const deleted = trashEntryOf(
    await deleteTask(ws.ctx, ws.groups.jm, ws.projects.jm.id, records.task.id, {
      confirmed: true,
      expectedVersion: records.task.version,
    }),
  )
  assert.equal(deleted.id, records.task.id)
  assert.equal(deleted.name, '同名任务')
  assert.equal(deleted.version, records.task.version + 1)
  assert.deepEqual(
    deleted.trace.map((entry) => entry.action),
    ['deleted'],
  )
  const activeHidden = await listTasks(ws.ctx, ws.groups.jm, ws.projects.jm.id)
  assert.equal(
    (activeHidden.body as { tasks: { id: string }[] }).tasks.some((entry) => entry.id === records.task.id),
    false,
  )
  assert.deepEqual(
    taskTrashOf(await listTaskTrash(ws.ctx, ws.groups.jm, ws.projects.jm.id)).map((entry) => entry.id),
    [records.task.id],
  )
  const restored = taskOf(
    await restoreTask(ws.ctx, ws.groups.jm, ws.projects.jm.id, records.task.id, {
      expectedVersion: deleted.version,
    }),
    200,
  )
  assert.equal(restored.id, records.task.id)
  assert.equal(restored.name, records.task.name)
  assert.equal(restored.script, records.task.script)
  assert.equal(restored.scene, records.task.scene)
  assert.equal(restored.speed, records.task.speed)
  assert.equal(restored.budget, records.task.budget)
  assert.deepEqual(restored.segments, records.task.segments)
  assert.equal(restored.version, deleted.version + 1)
  const expected = { ...prior, task: { ...prior.task, version: prior.task.version + 2 } }
  assertUnchanged(expected.task, restored, '恢复返回的完整口播任务')
  assertUnchanged(expected, await narration(ws, restored.id), '口播任务重开与历史轮次记录')
  assert.deepEqual(taskTrashOf(await listTaskTrash(ws.ctx, ws.groups.jm, ws.projects.jm.id)), [])
  const activeAfter = await listTasks(ws.ctx, ws.groups.jm, ws.projects.jm.id)
  assert.ok(
    (activeAfter.body as { tasks: { id: string }[] }).tasks.some((entry) => entry.id === records.task.id),
  )
  const afterRecords = await listRecordsOf(ws)
  assert.deepEqual(afterRecords.canvases, beforeRecords.canvases)
  assert.deepEqual(afterRecords.clips, beforeRecords.clips)
  for (const workbench of ['ic', 'cy', 'jm'] as const) {
    assert.deepEqual(await snapshotOf(ws, workbench), before[workbench])
  }
}

async function verifyAssetDeleteReupload(
  ws: SharedWorkspace,
  key: 'ic' | 'cy' | 'jm',
  seed: number,
): Promise<void> {
  const before = {
    ic: await snapshotOf(ws, 'ic'),
    cy: await snapshotOf(ws, 'cy'),
    jm: await snapshotOf(ws, 'jm'),
  }
  const beforeRecords = await listRecordsOf(ws)
  const oldAsset = ws.assets[key]
  const oldName = (await listAssetViews(ws, key)).find((a) => a.id === oldAsset.asset.id)?.name
  assert.ok(oldName)
  const deleteResponse = await ws.ctx.client.request(
    `${assetsPath(ws.groups[key], ws.projects[key].id)}/${oldAsset.asset.id}`,
    { method: 'DELETE', cookie: ws.account.cookie },
  )
  assert.equal(deleteResponse.status, 200, deleteResponse.text)
  assertNoAssetLeak(deleteResponse, [ws.namespaces[key], ws.workspaceId, ws.account.userId])
  const afterDelete = await listAssetViews(ws, key)
  assert.equal(
    afterDelete.some((asset) => asset.id === oldAsset.asset.id),
    false,
  )
  const replacement = await uploadNewAsset(ws.ctx, ws.groups[key], ws.projects[key], {
    fileName: 'same-name-reselect.png',
    bytes: syntheticPng(seed),
    name: oldName,
    category: 'image',
    purpose: 'reference',
  })
  assert.notEqual(replacement.asset.id, oldAsset.asset.id)
  assert.equal(replacement.asset.name, oldName)
  const afterReupload = await listAssetViews(ws, key)
  assert.equal(afterReupload.length, before[key].assets.length)
  const selected = afterReupload.find((a) => a.id === replacement.asset.id)
  assert.ok(selected?.currentVersion)
  assert.equal(selected.currentVersion.sha256, replacement.version.sha256)
  assert.equal(selected.currentVersion.versionNumber, 1)
  assert.notEqual(replacement.version.versionId, oldAsset.version.versionId)
  assert.equal(selected.id, replacement.asset.id)
  assert.equal(selected.currentVersion.versionId, replacement.version.versionId)
  assert.notEqual(replacement.version.sha256, oldAsset.version.sha256)
  for (const workbench of ['ic', 'cy', 'jm'] as const) {
    if (workbench === key) continue
    assert.deepEqual(await snapshotOf(ws, workbench), before[workbench])
  }
  const after = await snapshotOf(ws, key)
  assert.deepEqual(after.project, before[key].project)
  assert.deepEqual(after.archives, before[key].archives)
  const afterRecords = await listRecordsOf(ws)
  assert.deepEqual(afterRecords.canvases, beforeRecords.canvases)
  assert.deepEqual(afterRecords.clips, beforeRecords.clips)
  assert.deepEqual(afterRecords.tasks, beforeRecords.tasks)
}

export async function verifySameNameDeleteAndRestore(
  ws: SharedWorkspace,
  records: WorkbenchRecords,
  download: Buffer,
): Promise<void> {
  await verifyCanvasDeleteRestore(ws, records, download)
  await verifyClipDeleteRestore(ws, records)
  await verifyTaskDeleteRestore(ws, records)
  for (const [index, key] of (['ic', 'cy', 'jm'] as const).entries())
    await verifyAssetDeleteReupload(ws, key, 61 + index)
}
