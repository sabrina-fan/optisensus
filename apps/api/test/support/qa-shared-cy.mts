import assert from 'node:assert/strict'
import { uploadNewAsset } from './assets-http-flow.mts'
import { createAnimationTemplate, uploadAnimationImage } from './animation-http-flow.mts'
import { createSnapshotFrom } from './animation-http-scenarios.mts'
import {
  approveStage,
  createLayoutFlow,
  createLayoutProposalFor,
  editOf,
  editRequest,
  editsOf,
} from './edit-approval-http-flow.mts'
import {
  deliveryMedia,
  downloadExportItem,
  exportOf,
  exportListOf,
  itemOf,
} from './editor-delivery-fixtures.mts'
import {
  editorDetailOf,
  editorStateOf,
  initEditor,
  requestEditor,
  saveEditorRevision,
} from './editor-http-flow.mts'
import { sha256Hex } from './delivery-http-flow.mts'
import { listClips } from './gallery-http-client.mts'
import { projectsPath } from './permissions-http-flow.mts'
import type { HistoryDetailView, HistoryAccessView } from './project-history-http-env.mts'
import { assertUnchanged } from './qa-shared-compare.mts'
import type { SharedWorkspace } from './qa-shared-shared-setup.mts'

function target(ws: SharedWorkspace) {
  return { group: ws.groups.cy, project: ws.projects.cy }
}

export async function createRevisions(ws: SharedWorkspace) {
  const { ctx } = ws
  const cy = target(ws)
  const { asset, version } = await uploadNewAsset(ctx, cy.group, cy.project, {
    fileName: 'input.mp4',
    contentType: 'video/mp4',
    bytes: (await deliveryMedia()).sourceMp4,
    name: '合成原片',
    category: 'video',
    purpose: 'source',
  })
  const first = editorStateOf(
    await initEditor(ctx, cy, {
      source: { assetId: asset.id, versionId: version.versionId },
      width: 320,
      height: 568,
      fps: 24,
      frameCount: 48,
      subtitles: [{ fromFrame: 12, toFrame: 36, text: '初版字幕' }],
    }),
    201,
  )
  assert.equal(first.currentRevision, 0)
  const second = editorStateOf(
    await saveEditorRevision(ctx, cy, {
      expectedRevision: 0,
      replacements: [],
      subtitles: [{ fromFrame: 12, toFrame: 36, text: '修订字幕' }],
    }),
    201,
  )
  assert.equal(second.currentRevision, 1)
}

export async function generateFinal(ws: SharedWorkspace) {
  const { ctx } = ws
  const cy = target(ws)
  const image = await uploadAnimationImage(ctx, cy)
  const template = await createAnimationTemplate(ctx, cy.group, '审批动画标题')
  const snapshot = await createSnapshotFrom(ctx, cy, image, template)
  const proposal = await createLayoutProposalFor(ctx, cy, 'index-board', 'layout-shared')
  const edit = await createLayoutFlow(ctx, cy, snapshot.snapshotId, proposal)
  const locked = editOf(
    await approveStage(ctx, cy, edit.editId, { stage: 'screenshots', version: 1, slot: 'B' }),
  )
  assert.equal(locked.stage, 'sample')
  const approved = editOf(await approveStage(ctx, cy, edit.editId, { stage: 'sample', version: 2 }))
  assert.equal(approved.stage, 'final')
  assert.ok(approved.final)
  const entries = await historyEntries(ws, false)
  assert.equal(entries.length, 1)
  const entry = entries[0]!
  assert.equal(entry.sourceEditId, edit.editId)
  assert.equal(entry.renderId, approved.final.renderId)
  assert.equal(entry.outputSha256, approved.final.outputSha256)
  assert.equal(entry.versionNo, 1)
  return entry
}

async function history<T = HistoryDetailView>(ws: SharedWorkspace, suffix: string, body?: unknown) {
  const base = projectsPath(ws.workspaceId, 'cy') + '/' + ws.projects.cy.id + '/history'
  const response = await ws.ctx.client.request(base + suffix, {
    cookie: ws.account.cookie,
    ...(body === undefined ? {} : { method: 'POST', body }),
  })
  assert.equal(response.status, suffix.endsWith('/access') ? 201 : 200, response.text)
  return response.body as {
    history: T
    access: HistoryAccessView
    restored: boolean
    digestVerification: {
      matched: boolean
      originalSha256: string
      verifiedSha256: string
      verifiedBytes: number
    }
  }
}

async function historyEntries(ws: SharedWorkspace, deleted: boolean) {
  const { history: list } = await history<{ entries: { historyId: string }[]; total: number }>(
    ws,
    deleted ? '?deleted=1' : '',
  )
  assert.equal(list.total, list.entries.length)
  return Promise.all(list.entries.map(async (row) => (await history(ws, '/' + row.historyId)).history))
}

async function finalDigest(ws: SharedWorkspace, entry: HistoryDetailView) {
  const { access } = await history(ws, '/' + entry.historyId + '/access', { purpose: 'download' })
  assert.equal(access.historyId, entry.historyId)
  const file = await ws.ctx.client.request(access.apiPath, { cookie: ws.account.cookie })
  assert.equal(file.status, 200)
  assert.equal(file.bytes.length, entry.outputBytes)
  assert.equal(sha256Hex(file.bytes), entry.outputSha256)
  return sha256Hex(file.bytes)
}

async function revisions(ws: SharedWorkspace) {
  const args = [ws.ctx, ws.groups.cy, ws.projects.cy.id] as const
  const state = editorStateOf(await requestEditor(...args, ''), 200)
  const details = await Promise.all(
    state.revisions.map(async (r) =>
      editorDetailOf(await requestEditor(...args, '/revisions/' + r.revision)),
    ),
  )
  return { state, details }
}

export async function cyState(ws: SharedWorkspace) {
  const args = [ws.ctx, ws.groups.cy, ws.projects.cy.id] as const
  const active = await historyEntries(ws, false)
  const edits = editsOf(await editRequest(ws.ctx, target(ws)))
  return {
    editor: await revisions(ws),
    active,
    deleted: await historyEntries(ws, true),
    outputs: await Promise.all(active.map((e) => finalDigest(ws, e))),
    exports: exportListOf(await requestEditor(...args, '/exports')),
    edits: await Promise.all(
      edits.map(async (e) => editOf(await editRequest(ws.ctx, target(ws), '/' + e.editId))),
    ),
    clips: await listClips(...args),
  }
}

export async function exportProject(ws: SharedWorkspace) {
  const args = [ws.ctx, ws.groups.cy, ws.projects.cy.id] as const
  const output = exportOf(
    await requestEditor(...args, '/exports', { method: 'POST', body: { resolution: '720p' } }),
    201,
  )
  assert.equal(output.projectId, ws.projects.cy.id)
  assert.equal(output.revision, 1)
  assert.equal(output.snapshot.subtitles[0]?.text, '修订字幕')
  const item = itemOf(output, 'project')
  assert.equal(item.status, 'ready', item.errorMessage ?? '工程包不可用')
  const zip = await downloadExportItem(ws.ctx, ws.groups.cy, {
    projectId: output.projectId,
    exportId: output.id,
    itemId: item.id,
  })
  assert.equal(zip.status, 200)
  assert.equal(zip.bytes.length, item.byteSize)
  assert.equal(sha256Hex(zip.bytes), item.sha256)
  return output.snapshot
}

export async function recycleFinal(ws: SharedWorkspace, entry: HistoryDetailView) {
  const path = '/' + entry.historyId
  const before = await cyState(ws)
  assert.deepEqual(
    before.editor.details.map((d) => d.revision),
    [1, 0],
  )
  const removed = await history(ws, path + '/recycle', { confirmed: true })
  assert.equal(removed.history.deleted, true)
  const during = await cyState(ws)
  assert.deepEqual(during.active, [])
  assert.deepEqual(
    during.deleted.map((e) => e.historyId),
    [entry.historyId],
  )
  assertUnchanged(before.editor, during.editor, '回收期间工程修订')
  assertUnchanged(before.edits, during.edits, '回收期间审批历史')
  const result = await history(ws, path + '/restore', {})
  assert.equal(result.restored, true)
  assert.equal(result.digestVerification.matched, true)
  assert.equal(result.digestVerification.originalSha256, entry.outputSha256)
  assert.equal(result.digestVerification.verifiedSha256, entry.outputSha256)
  assert.equal(result.digestVerification.verifiedBytes, entry.outputBytes)
  assertUnchanged(entry, result.history, '成片 ID、版本、来源与原片')
  assertUnchanged(before, await cyState(ws), '成片、审批、下载和工程修订历史')
}
