import assert from 'node:assert/strict'
import { after, before, test } from 'node:test'
import {
  approveStage,
  assertEditError,
  createEditFixture,
  createLayoutFlow,
  editOf,
  type EditApprovalTarget,
  type EditArtifactView,
} from './support/edit-approval-http-flow.mts'
import { createNamedProject } from './support/projects-http-flow.mts'
import { createProjectHistoryHttpHarness, type FinalHistory } from './support/project-history-http-env.mts'
import { addWorkspaceAccount } from './support/reference-http-flow.mts'

const h = createProjectHistoryHttpHarness({ batch: 'histlist', label: '版本历史与回收 API' })
let first: FinalHistory
let secondFinal: EditArtifactView

async function createSecondVersion(): Promise<EditArtifactView> {
  const edit = await createLayoutFlow(
    h.ctx(),
    first.fixture.target,
    first.fixture.snapshot.snapshotId,
    first.fixture.proposalId,
  )
  editOf(
    await approveStage(h.ctx(), first.fixture.target, edit.editId, {
      stage: 'screenshots',
      version: 1,
      slot: 'A',
    }),
  )
  const approved = editOf(
    await approveStage(h.ctx(), first.fixture.target, edit.editId, { stage: 'sample', version: 2 }),
  )
  assert.ok(approved.final)
  return approved.final
}

before(async () => {
  await h.before()
  first = await h.createFinalHistory('histlist')
  secondFinal = await createSecondVersion()
})

after(h.after)

test('成片历史按版本倒序归档并保留 60 天回收期', async () => {
  const { fixture, final } = first
  assert.equal(first.entry.versionNo, 1)
  assert.equal(first.entry.deleted, false)
  assert.equal(first.entry.outputSha256, final.outputSha256)
  assert.equal(first.entry.outputBytes, final.outputBytes)
  assert.equal(first.entry.fileName, final.fileName)
  assert.equal(first.entry.sourceEditId, first.editId)
  assert.equal(first.entry.renderId, final.renderId)
  assert.equal(first.entry.outputVersionId, final.outputVersionId)
  assert.equal(first.entry.sourceApprovalId, final.approvalId)
  assert.equal(first.entry.activeReferenceCount, 0)
  assert.equal(first.entry.category, '排版成片')
  assert.match(first.entry.createdAt, /^\d{4}-\d{2}-\d{2}T/u)

  const all = h.listOf(await h.request(fixture.target))
  assert.equal(all.retentionDays, 60)
  assert.equal(all.deleted, false)
  assert.equal(all.total, 2)
  assert.equal(all.nextOffset, null)
  assert.deepEqual(
    all.entries.map((entry) => entry.versionNo),
    [2, 1],
  )
  assert.equal(all.entries[0]?.renderId, secondFinal.renderId)
})

test('按版本、关键词过滤并分页', async () => {
  const { fixture, final } = first
  const byVersion = h.listOf(await h.request(fixture.target, '?version=1'))
  assert.equal(byVersion.version, 1)
  assert.equal(byVersion.total, 1)
  assert.equal(byVersion.entries[0]?.historyId, first.entry.historyId)
  assert.equal(byVersion.entries[0]?.renderId, final.renderId)

  const byQuery = h.listOf(await h.request(fixture.target, '?q=排版成片'))
  const styleSearch = h.listOf(await h.request(fixture.target, `?q=${encodeURIComponent('索引看板')}`))
  const fileSearch = h.listOf(await h.request(fixture.target, '?q=.MP4'))
  assert.equal(byQuery.total, 2)
  assert.equal(styleSearch.total, 2)
  assert.equal(fileSearch.total, 2)
  const miss = h.listOf(await h.request(fixture.target, `?q=${encodeURIComponent('不存在的标题')}`))
  assert.equal(miss.total, 0)
  assert.equal(miss.entries.length, 0)
  const combo = h.listOf(await h.request(fixture.target, '?q=排版成片&version=2'))
  assert.equal(combo.total, 1)
  assert.equal(combo.entries[0]?.versionNo, 2)

  const limited = h.listOf(await h.request(fixture.target, '?offset=1&limit=1'))
  const paged = h.listOf(await h.request(fixture.target, '?limit=1'))
  assert.equal(limited.total, 2)
  assert.equal(limited.entries.length, 1)
  assert.equal(limited.entries[0]?.versionNo, 1)
  assert.equal(limited.nextOffset, null)
  assert.equal(paged.entries.length, 1)
  assert.equal(paged.nextOffset, 1)

  assertEditError(await h.request(fixture.target, '?version=0'), 400, 'HISTORY_INVALID_INPUT')
  assertEditError(await h.request(fixture.target, '?deleted=maybe'), 400, 'HISTORY_INVALID_INPUT')
})

test('详情读取与项目隔离', async () => {
  const { fixture, final } = first
  const detail = h.detailOf(await h.request(fixture.target, `/${first.entry.historyId}`))
  assert.equal(detail.historyId, first.entry.historyId)
  assert.equal(detail.outputSha256, final.outputSha256)
  assert.deepEqual(detail.references, [])

  const otherProject = await createNamedProject(h.ctx(), fixture.target.group, '历史隔离项目')
  const otherTarget: EditApprovalTarget = { group: fixture.target.group, project: otherProject }
  assert.equal(h.listOf(await h.request(otherTarget)).total, 0)
  assertEditError(await h.request(otherTarget, `/${first.entry.historyId}`), 404, 'HISTORY_NOT_FOUND')
  const foreign = await createEditFixture(h.ctx(), 'histforeign')
  assertEditError(await h.request(foreign.target, `/${first.entry.historyId}`), 404, 'HISTORY_NOT_FOUND')
  assertEditError(
    await h.request(otherTarget, `/${first.entry.historyId}/recycle`, {
      method: 'POST',
      body: { confirmed: true },
    }),
    404,
    'HISTORY_NOT_FOUND',
  )
})

test('只读成员可查看但不可移入回收区，未登录拒绝', async () => {
  const { fixture } = first
  const viewerCookie = await addWorkspaceAccount(
    h.ctx(),
    fixture.target.group,
    'history-viewer@example.test',
    'viewer',
  )
  assert.equal(h.listOf(await h.request(fixture.target, '', { cookie: viewerCookie })).total, 2)
  assert.equal(
    h.detailOf(await h.request(fixture.target, `/${first.entry.historyId}`, { cookie: viewerCookie }))
      .historyId,
    first.entry.historyId,
  )
  const viewerRecycle = await h.request(fixture.target, `/${first.entry.historyId}/recycle`, {
    method: 'POST',
    cookie: viewerCookie,
    body: { confirmed: true },
  })
  assert.equal(viewerRecycle.status, 403, viewerRecycle.text)
  assert.equal((await h.request(fixture.target, '', { cookie: null })).status, 401)
})
