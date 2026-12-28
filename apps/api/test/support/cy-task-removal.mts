import assert from 'node:assert/strict'
import { test, type TestContext } from 'node:test'
import { createEditFixture, createLayoutFlow, editRequest, editsOf } from './edit-approval-http-flow.mts'
import { rejectForeign, readProject, studioContent } from './cy-removal-peer.mts'
import { startBookStudioApiHarness } from './book-studio-http-setup.mts'
import { createSyntheticGroup } from './projects-http-flow.mts'
import {
  importStudioBook,
  requestStudio,
  snapshotStudio,
  studioDetailOf,
} from './book-studio-http-client.mts'
import { studioPdf } from './book-studio-fixture.mts'
import {
  createDraftWithAudio,
  createCreation,
  creationResponseBody,
  creationRunOf,
  fetchCreationCatalog,
} from './book-studio-creation-http-support.mts'
import { peerApi } from './cy-removal-peer.mts'
import { createProjectHistoryHttpHarness } from './project-history-http-env.mts'
import { addWorkspaceAccount } from './reference-http-flow.mts'
import { createNamedProject } from './projects-http-flow.mts'
import {
  preservedEditRows,
  runRow,
  seedPendingReceipt,
  checkBatchWindows,
} from '../../../../infrastructure/database/support/cy-task-removal.mts'
import { editOf } from './edit-approval-http-flow.mts'
import {
  seedFreeProfiles,
  createFreePricingRule,
  confirmCreation,
  batchCreation,
  batchOf,
  getCreationBatch,
  retryCreationBatch,
  type CreationRunView,
} from './book-studio-creation-http-support.mts'

type Result = { status: number; text: string }
async function removal(version: number, post: (body: unknown) => Promise<Result>) {
  const body = { confirmed: true, version }
  for (const [input, status] of [
    [{ version }, 400],
    [{ ...body, confirmed: false }, 400],
    [{ ...body, extra: true }, 400],
    [{ ...body, version: version + 1 }, 409],
  ] as const) {
    const r = await post(input)
    assert.equal(r.status, status, r.text)
  }
  const results = await Promise.all([post(body), post(body)])
  assert.deepEqual(
    results.map((x) => x.status).sort((a, b) => a - b),
    [200, 404],
  )
  assert.equal((await post(body)).status, 404)
}
test('CY-008 仅移除指定审批任务，拒绝错误确认和并发重放', async (t) => {
  const h = createProjectHistoryHttpHarness({ batch: 'cyremove', label: '移除审批' })
  await h.before()
  t.after(h.after)
  const ctx = h.ctx()
  const { target, snapshot, proposalId } = await createEditFixture(ctx, 'removeedit')
  const make = () => createLayoutFlow(ctx, target, snapshot.snapshotId, proposalId)
  const first = await make(),
    second = await make()
  const list = async () => editsOf(await editRequest(ctx, target))
  const before = await list()
  assert.equal(first.title, second.title)
  const cross = await rejectForeign(ctx, first.editId)
  const path = '/' + first.editId
  const pause = await editRequest(ctx, target, path + '/pause', {
    method: 'POST',
    body: { version: 1, targetStage: 'sample', slot: 'A' },
  })
  assert.equal(pause.status, 200, pause.text)
  const cookie = await addWorkspaceAccount(ctx, target.group, 'removeviewer@example.test', 'viewer')
  const req = { method: 'POST', body: { confirmed: true, version: 1 } }
  assert.equal((await editRequest(ctx, target, path + '/remove', { ...req, cookie })).status, 403)
  const other = { ...target, project: await createNamedProject(ctx, target.group, '隔离') }
  const isolated = () => Promise.all([readProject(ctx, cross), readProject(ctx, other)])
  const unchanged = await isolated()
  assert.equal((await editRequest(ctx, other, path + '/remove', req)).status, 404)
  assert.deepEqual(
    (await list()).map((x) => x.editId),
    before.map((x) => x.editId),
  )
  await removal(first.version, (body) => editRequest(ctx, target, path + '/remove', { method: 'POST', body }))
  assert.deepEqual(
    await list(),
    before.filter((x) => x.editId !== first.editId),
  )
  assert.deepEqual(await isolated(), unchanged)
  assert.equal((await editRequest(ctx, target, path)).status, 404)
  for (const suffix of [
    'rechoose',
    'revise',
    'pause',
    'approvals',
    'resume',
    'revoke',
    'patches/generate',
    'annotations',
  ]) {
    assert.equal(
      (
        await editRequest(ctx, target, path + '/' + suffix, {
          method: 'POST',
          body: { version: first.version },
        })
      ).status,
      404,
    )
  }
})
test('CY-008 同书同稿出片后只移除一次，保留其他运行', async (t) => {
  const h = await startBookStudioApiHarness()
  t.after(() => h.stop())
  const { ctx } = h
  const group = await createSyntheticGroup(ctx, 'cyremovebook', 'cy')
  const book = await importStudioBook(ctx, group, studioPdf())
  const draft = await createDraftWithAudio(ctx, group, book.id)
  const make = async () =>
    creationRunOf(
      creationResponseBody(
        await createCreation(ctx, group, book.id, draft.id, { mode: 'pick', styleIds: ['STY-02'] }),
      ),
    )
  const first = await make(),
    second = await make()
  assert.equal(first.status, 'completed')
  const list = async () => (await fetchCreationCatalog(ctx, group, book.id)).runs
  const before = await list()
  assert.ok(before.some((x) => x.id === second.id))
  const post = (cmd: string, body: unknown) =>
    requestStudio(ctx, group, book.id, {
      method: 'POST',
      suffix: '/creation/runs/' + first.id + '/' + cmd,
      body,
    })
  const saved = async () => studioDetailOf(await snapshotStudio(ctx, group, book.id))
  const original = await saved()
  await removal(first.version, (body) => post('remove', body))
  assert.deepEqual(
    await studioContent(await saved(), h.platform.url),
    await studioContent(original, h.platform.url),
  )
  assert.deepEqual(
    await list(),
    before.filter((x) => x.id !== first.id),
  )
  assert.equal((await post('confirm', { confirmed: true })).status, 404)
  const peer = await h.restart()
  assert.deepEqual(
    (await fetchCreationCatalog(peer, group, book.id)).runs,
    before.filter((x) => x.id !== first.id),
  )
})

async function renderUnderContention(t: TestContext) {
  const h = createProjectHistoryHttpHarness({
    batch: 'removepg',
    label: '审批活动守卫',
    grantTtlSeconds: '120',
  })
  await h.before()
  t.after(h.after)
  const ctx = h.ctx()
  const { target, snapshot, proposalId } = await createEditFixture(ctx, 'removerace')
  const edit = await createLayoutFlow(ctx, target, snapshot.snapshotId, proposalId)
  const path = '/' + edit.editId
  const post = (op: string, body: unknown) =>
    editRequest(ctx, target, path + '/' + op, { method: 'POST', body })
  const peer = await peerApi(t, h.env().space.runtimeEnv, h.env().platform.url)
  const remove = (version: number) =>
    editRequest({ ...ctx, client: peer }, target, path + '/remove', {
      method: 'POST',
      body: { confirmed: true, version },
    })
  const paused = await post('pause', { version: 1, targetStage: 'sample', slot: 'B' })
  assert.equal(paused.status, 200, paused.text)
  const { checkpointId } = (paused.body as { edit: { checkpoint: { checkpointId: string } } }).edit.checkpoint
  async function busy(op: string, body: unknown, version: number) {
    const gate = h.env().platform.pauseNextHold()
    const active = post(op, body)
    try {
      await Promise.race([gate.started, active.then((r) => assert.fail('未进入渲染 ' + r.status))])
      const denied = await remove(version)
      assert.equal(denied.status, 409, denied.text)
      assert.equal((denied.body as { code: string }).code, 'EDIT_APPROVAL_BUSY')
    } finally {
      gate.release()
    }
    return editOf(await active)
  }
  const sample = await busy('resume', { version: 1, checkpointId }, 1)
  assert.equal(sample.stage, 'sample')
  const final = await busy('approvals', { version: sample.version, stage: 'sample' }, sample.version)
  return { ctx, h, target, edit, final, path, remove, post, checkpointId }
}

test('CY-008 续作和审批在途拒绝移除，完成后保持下载、历史和审批记录', { timeout: 120000 }, async (t) => {
  const { ctx, h, target, edit, final, path, remove, post, checkpointId } = await renderUnderContention(t)
  const history = h.listOf(await h.request(target))
  const entry = history.entries.find((x) => x.sourceEditId === edit.editId)!
  assert.ok(final.final)
  assert.equal(entry.outputSha256, final.final.outputSha256)
  const grant = h.accessOf(
    await h.request(target, '/' + entry.historyId + '/access', {
      method: 'POST',
      body: { purpose: 'download' },
    }),
  )
  const workspace = await editRequest(ctx, target, path + '/revisions')
  assert.equal(workspace.status, 200, workspace.text)
  const saved = () =>
    preservedEditRows(h.env().space.runtimeEnv.OPTISENSUS_PROJECT_DATABASE_URL!, edit.editId)
  const before = await saved()
  assert.ok(before.events.length >= 3)
  assert.ok(before.revisions.length > 0)
  assert.ok(before.checkpoints.length > 0)
  const holds = h.env().platform.holdEvents.length
  assert.equal((await remove(1)).status, 409)
  assert.equal((await remove(final.version)).status, 200)
  assert.equal(h.env().platform.holdEvents.length, holds)
  const after = await saved()
  assert.ok(after.flow.removedAt instanceof Date)
  assert.deepEqual(after, {
    ...before,
    flow: {
      ...before.flow,
      removedAt: after.flow.removedAt,
      updatedAt: after.flow.updatedAt,
      removedByUserId: target.group.account.userId,
      version: final.version + 1,
    },
  })
  assert.equal((await post('resume', { version: 1, checkpointId })).status, 404)
  assert.equal((await editRequest(ctx, target, path + '/revisions')).status, 404)
  await h.restart()
  assert.equal((await editRequest(h.ctx(), target, path)).status, 404)
  assert.deepEqual(h.listOf(await h.request(target)), history)
  const download = await h.ctx().client.request(grant.apiPath, { cookie: target.group.account.cookie })
  assert.equal(download.status, 200)
  assert.equal(download.headers.get('x-content-sha256'), entry.outputSha256)
})

async function setupBook(t: TestContext) {
  const h = await startBookStudioApiHarness()
  t.after(() => h.stop())
  const { ctx } = h
  const group = await createSyntheticGroup(ctx, 'cyremovebusy', 'cy')
  seedFreeProfiles(h, group.namespace)
  await createFreePricingRule(ctx, group)
  const book = await importStudioBook(ctx, group, studioPdf())
  const draft = await createDraftWithAudio(ctx, group, book.id)
  const list = async () => (await fetchCreationCatalog(ctx, group, book.id)).runs
  const remove = (run: CreationRunView, cookie = group.account.cookie) =>
    requestStudio(ctx, group, book.id, {
      method: 'POST',
      suffix: '/creation/runs/' + run.id + '/remove',
      body: { confirmed: true, version: run.version },
      cookie,
    })
  const effects = async () => {
    const response = await ctx.client.request(
      '/v1/workbench/workspaces/' + group.workspaceId + '/workbenches/cy/usage/summary',
      { cookie: group.account.cookie },
    )
    assert.equal(response.status, 200, response.text)
    const { reservations, ledgerEntries } = response.body as {
      reservations: unknown[]
      ledgerEntries: unknown[]
    }
    assert.ok(Array.isArray(reservations) && Array.isArray(ledgerEntries))
    return {
      reservations,
      ledgerEntries,
      submits: h.submissions.length,
      holds: h.platform.holdEvents.length,
      writes: h.platform.requests.filter((r) => r.pathname === '/v1/storage/write-grants').length,
    }
  }
  return { ctx, h, group, book, draft, list, remove, effects }
}

test('CY-008 自由创作待确认可移除，真实执行租约期间拒绝，结算后不再扣费', { timeout: 130000 }, async (t) => {
  const { ctx, h, group, book, draft, list, remove, effects } = await setupBook(t)
  const prepare = async () =>
    creationRunOf(
      creationResponseBody(
        await createCreation(ctx, group, book.id, draft.id, {
          mode: 'free',
          brief: '合成场景',
          profileKey: 'free-default',
        }),
      ),
    )
  const confirm = (run: CreationRunView) =>
    confirmCreation(ctx, group, book.id, run.id, {
      confirmationId: run.confirmation!.id,
      billingDigest: run.confirmation!.digest,
      confirmed: true,
    })
  const first = await prepare()
  const viewer = await addWorkspaceAccount(ctx, group, 'bookremoveviewer@example.test', 'viewer')
  assert.equal((await remove(first, viewer)).status, 403)
  const initial = await effects()
  const read = () => runRow(h.space.runtimeEnv.OPTISENSUS_BOOKS_DATABASE_URL!, first.id)
  const original = await read()
  assert.equal((await remove(first)).status, 200)
  const removed = await read()
  assert.ok(removed.removedAt instanceof Date)
  assert.deepEqual(removed, {
    ...original,
    removedAt: removed.removedAt,
    updatedAt: removed.updatedAt,
    version: first.version + 1,
    removedByUserId: group.account.userId,
  })
  assert.equal((await confirm(first)).status, 404)
  assert.deepEqual(await effects(), initial)
  const next = await prepare()
  const gate = h.platform.pauseNextRead()
  const operation = confirm(next)
  try {
    await Promise.race([gate.started, operation.then((r) => assert.fail('未到达素材读取 ' + r.status))])
    const busy = (await list()).find((run) => run.id === next.id)!
    assert.ok(Number(busy.render?.leaseUntil) > Date.now())
    assert.equal((await remove(busy)).status, 409)
  } finally {
    gate.release()
  }
  const finished = creationRunOf(creationResponseBody(await operation))
  assert.equal(finished.status, 'completed')
  const settled = await effects()
  assert.ok(settled.submits > initial.submits)
  assert.equal((await remove(finished)).status, 200)
  assert.equal((await confirm(finished)).status, 404)
  assert.deepEqual(await effects(), settled)
  const pending = await prepare()
  await seedPendingReceipt(h.space.runtimeEnv.OPTISENSUS_BOOKS_DATABASE_URL!, pending.id)
  assert.equal((await remove(pending)).status, 409)
  assert.equal((await list()).find((r) => r.id === pending.id)?.render?.invocationId, 'synthetic-pending')
})

test(
  'CY-008 批次补交在途拒绝，失败与成功运行可移除，原汇总保留且不再补交',
  { timeout: 140000 },
  async (t) => {
    const { ctx, h, group, book, draft, list, remove, effects } = await setupBook(t)
    const peer = await peerApi(t, h.space.runtimeEnv, h.gateway.url)
    const batchId = 'cy-removal-batch'
    const read = async () => creationResponseBody(await getCreationBatch(ctx, group, book.id, batchId))
    const retry = (items: number[]) => retryCreationBatch(ctx, group, book.id, batchId, { body: { items } })
    const item = { draftId: draft.id, mode: 'pick', styleIds: ['STY-04'] }
    h.platform.failNext('writeComplete')
    const first = batchOf(
      creationResponseBody(
        await batchCreation(ctx, group, book.id, { batchId, enroll: false, items: [item, item] }),
      ),
    )
    assert.deepEqual(
      first.items.map((x) => x.status),
      ['failed', 'completed'],
    )
    const runs = await list()
    const done = runs.find((x) => x.id === first.items[1]!.runId)!
    await checkBatchWindows(h.space.runtimeEnv.OPTISENSUS_BOOKS_DATABASE_URL!, batchId, () => remove(done))
    const gate = h.platform.pauseNextRead()
    h.platform.failNext('writeComplete')
    const pending = retry([1])
    try {
      await Promise.race([gate.started, pending.then((r) => assert.fail('未到达补交读取 ' + r.status))])
      assert.equal((await remove(done)).status, 409)
      const denied = await requestStudio({ ...ctx, client: peer }, group, book.id, {
        method: 'POST',
        suffix: '/creation/runs/' + done.id + '/remove',
        body: { confirmed: true, version: done.version },
      })
      assert.equal(denied.status, 409, denied.text)
    } finally {
      gate.release()
    }
    const after = batchOf(creationResponseBody(await pending))
    assert.equal(after.items[0]!.attempts, 2)
    const failed = (await list()).find((x) => x.id === after.items[0]!.runId)!
    assert.equal(failed.status, 'failed')
    const before = await effects()
    assert.equal((await remove(failed)).status, 200)
    assert.equal((await retry([1])).status, 404)
    const visible = batchOf(await read())
    assert.deepEqual(visible.items, [after.items[1]])
    assert.equal((await remove(done)).status, 200)
    const final = await read()
    assert.deepEqual(final.creations, [])
    assert.deepEqual(batchOf(final), { ...after, items: [] })
    assert.deepEqual(await effects(), before)
  },
)
