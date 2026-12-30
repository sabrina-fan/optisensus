import { revokeEntitlement } from './support/permissions-http-flow.mts'
import { seedHistoryText } from './support/project-history-text.mts'
import assert from 'node:assert/strict'
import { after, before, test } from 'node:test'
import {
  approveStage,
  assertEditError,
  createEditFixture,
  createLayoutFlow,
  editOf,
  editRequest,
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

test('最近任务关闭、重开保持原阶段，旧回执不能覆盖新状态', async () => {
  const { target, snapshot, proposalId } = first.fixture
  const flow = await createLayoutFlow(h.ctx(), target, snapshot.snapshotId, proposalId)
  const path = '/tasks/edit/' + flow.editId
  const change = (action: string, updatedAt: string) =>
    h.request(target, path + '/' + action, {
      method: 'POST',
      body: { confirmed: true, version: flow.version, updatedAt },
    })
  const closed = h.bodyOf(await change('close', flow.updatedAt))
  assert.equal((await change('close', flow.updatedAt)).status, 409)
  const tasks = h.bodyOf(await h.request(target, '/tasks')).tasks as { id: string; updatedAt: string }[]
  assert.equal(tasks[0]?.id, flow.editId)
  assert.equal(tasks[0]?.updatedAt, closed.updatedAt)
  const results = await Promise.all([
    change('reopen', tasks[0]!.updatedAt),
    change('reopen', tasks[0]!.updatedAt),
  ])
  assert.deepEqual(
    results.map((r) => r.status).sort((a, b) => a - b),
    [200, 409],
  )
  const restored = editOf(await editRequest(h.ctx(), target, '/' + flow.editId))
  assert.equal(restored.version, flow.version)
  assert.equal(restored.stage, flow.stage)
  assert.equal((await change('close', flow.updatedAt)).status, 409)
})

test('最近任务按账号项目隔离，只显示最近二十条，删除保留成片', async () => {
  const { target, snapshot, proposalId } = first.fixture
  const recent = async () =>
    h.bodyOf(await h.request(target, '/tasks')).tasks as { id: string; updatedAt: string; version: number }[]
  const latest = (await recent()).find((task) => task.id === first.editId)!
  const change = (action: string, updatedAt: string) =>
    h.request(target, '/tasks/edit/' + latest.id + '/' + action, {
      method: 'POST',
      body: { confirmed: true, version: latest.version, updatedAt },
    })
  const closed = h.bodyOf(await change('close', latest.updatedAt))
  const cookie = await addWorkspaceAccount(h.ctx(), target.group, 'cyrecent@example.test', 'viewer')
  assert.deepEqual(h.bodyOf(await h.request(target, '/tasks', { cookie })).tasks, [])
  assert.equal(
    (
      await h.request(target, '/tasks/edit/' + latest.id + '/reopen', {
        cookie,
        method: 'POST',
        body: { confirmed: true, version: latest.version, updatedAt: closed.updatedAt },
      })
    ).status,
    403,
  )
  const project = await createNamedProject(h.ctx(), target.group, '最近任务隔离')
  assert.deepEqual(h.bodyOf(await h.request({ ...target, project }, '/tasks')).tasks, [])
  h.bodyOf(await change('delete', String(closed.updatedAt)))
  assert.equal((await change('reopen', String(closed.updatedAt))).status, 409)
  assert.equal(
    (await recent()).some((task) => task.id === latest.id),
    false,
  )
  assert.equal(
    h.detailOf(await h.request(target, '/' + first.entry.historyId)).outputSha256,
    first.final.outputSha256,
  )
  const ids = []
  for (let i = 0; i < 21; i++) {
    const flow = await createLayoutFlow(h.ctx(), target, snapshot.snapshotId, proposalId)
    h.bodyOf(
      await h.request(target, '/tasks/edit/' + flow.editId + '/close', {
        method: 'POST',
        body: { confirmed: true, version: flow.version, updatedAt: flow.updatedAt },
      }),
    )
    ids.unshift(flow.editId)
  }
  assert.deepEqual(
    (await recent()).map((task) => task.id),
    ids.slice(0, 20),
  )
})

test('指定版本全文缺失时明确不可恢复，不读取当前工程', async () => {
  const { entry, fixture } = first
  const path = '/' + entry.historyId + '/fulltext/'
  const result = await h.request(fixture.target, path + entry.versionNo)
  assert.equal(result.status, 410, result.text)
  assert.match(result.text, /不可恢复/u)
  assert.equal((await h.request(fixture.target, path + '2')).status, 404)
})

test('指定版本全文按账号隔离，十二万字不截断，超出明确报错', async () => {
  const { target } = first.fixture
  const project = await createNamedProject(h.ctx(), target.group, '字幕多版本')
  const group = target.group
  const dest = { group, project }
  const samples = await seedHistoryText(
    h.env().space.runtimeEnv.OPTISENSUS_PROJECT_DATABASE_URL!,
    {
      projectId: project.id,
      ownerNamespace: group.namespace,
      workbench: 'cy',
      workspaceId: group.workspaceId,
    },
    group.account.userId,
    [32001, 120000, 120001],
  )
  const before = h.env().platform.holdEvents.length
  const list = await h.request(dest)
  assert.equal(list.text.includes('window.leaked'), false)
  assert.ok(list.bytes.length < 8192)
  const entries = (list.body as { history: { entries: { fullText: { length: number } }[] } }).history.entries
  assert.deepEqual(
    entries.map((entry) => entry.fullText.length),
    [120001, 120000, 32001],
  )
  const cookie = await addWorkspaceAccount(h.ctx(), group, 'history-text-other@example.test', 'viewer')
  for (const { record, subtitleSrt } of samples) {
    const path = '/' + record.id + '/fulltext/' + record.versionNo
    const response = await h.request(dest, path)
    assert.equal((await h.request(dest, path, { cookie })).status, 404)
    assert.equal((await h.request(target, path)).status, 404)
    if (record.versionNo === 3) {
      assert.equal(response.status, 413, response.text)
      assert.ok(!response.text.includes('window.leaked'))
      continue
    }
    const payload = h.bodyOf(response)
    assert.equal(payload.sha256, record.outputSha256)
    assert.equal(payload.length, record.versionNo === 1 ? 32001 : 120000)
    assert.ok(payload.text === subtitleSrt)
    assert.equal((await h.request(dest, path + '0')).status, 404)
  }
  assert.equal(h.env().platform.holdEvents.length, before)
  const id = samples[0]!.record.id
  h.bodyOf(await h.request(dest, '/' + id + '/recycle', { method: 'POST', body: { confirmed: true } }))
  assert.equal((await h.request(dest, '/' + id + '/fulltext/1')).status, 404)
  const path = '/' + samples[1]!.record.id + '/fulltext/2?part='
  const part = await h.request(dest, path + '0')
  assert.ok(part.bytes.length < 256 * 1024)
  assert.equal(h.bodyOf(part).parts, 4)
  await revokeEntitlement(h.ctx(), group.account.cookie, group.workspaceId, 'cy')
  const denied = await h.request(dest, path + '1')
  assert.equal(denied.status, 403)
  assert.ok(!denied.text.includes('晨光'))
})
