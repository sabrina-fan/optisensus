import assert from 'node:assert/strict'
import { test } from 'node:test'
import { startBookStudioApiHarness } from './support/book-studio-http-setup.mts'
import { createSyntheticGroup } from './support/projects-http-flow.mts'
import { importStudioBook, requestStudio } from './support/book-studio-http-client.mts'
import { acceptInvitation, inviteMember, updateMemberRole } from './support/permissions-http-flow.mts'
import { assertError } from './support/book-studio-http-assert.mts'
import { studioPdf } from './support/book-studio-fixture.mts'
import {
  batchCreation,
  creationBatchStatus,
  type CreationBatchStatusView,
  batchOf,
  creationResponseBody,
  getCreationBatch,
  retryCreationBatch,
  createDraftWithAudio,
  fetchCreationCatalog,
} from './support/book-studio-creation-http-support.mts'

type Harness = Awaited<ReturnType<typeof startBookStudioApiHarness>>
async function prepare(h: Harness) {
  const { ctx } = h
  const group = await createSyntheticGroup(ctx, 'queue', 'cy')
  const other = await createSyntheticGroup(ctx, 'foreign', 'cy')
  const { id } = await importStudioBook(ctx, group, studioPdf())
  const list = async () =>
    creationResponseBody(
      await requestStudio(ctx, group, id, { method: 'GET', suffix: '/creation/batches' }),
      200,
    ).batches as { id: string }[]
  assert.deepEqual(await list(), [])
  const draft = await createDraftWithAudio(ctx, group, id)
  const item = { draftId: draft.id, mode: 'pick', styleIds: ['STY-04'] }
  const submit = (batchId: string, count: number) =>
    batchCreation(ctx, group, id, {
      batchId,
      enroll: false,
      items: Array.from({ length: count }, () => item),
    })
  const read = async (key: string) =>
    batchOf(creationResponseBody(await getCreationBatch(ctx, group, id, key), 200))
  h.platform.failNext('writeComplete')
  const previous = batchOf(creationResponseBody(await submit('previous', 2), 200))
  assert.deepEqual(
    previous.items.map((x) => x.status),
    ['failed', 'completed'],
  )
  return { ctx, group, other, id, read, submit, list, previous }
}

async function checkCancellation({ ctx, group, other, id, read }: Awaited<ReturnType<typeof prepare>>) {
  const before = await read('active')
  assert.deepEqual(
    before.items.map((x) => x.status),
    ['running', 'pending', 'pending'],
  )
  const cancel = (cookie = group.account.cookie) =>
    requestStudio(ctx, group, id, {
      method: 'POST',
      suffix: '/creation/batches/active/cancel-pending',
      body: {},
      cookie,
    })
  assert.ok([403, 404].includes((await cancel(other.account.cookie)).status))
  const invitation = await inviteMember(
    ctx,
    group.account.cookie,
    group.workspaceId,
    other.account.email,
    'member',
  )
  await acceptInvitation(ctx, other.account.cookie, invitation)
  assert.equal((await getCreationBatch(ctx, group, id, 'active', other.account.cookie)).status, 200)
  await updateMemberRole(ctx, group.account.cookie, group.workspaceId, other.account.userId, 'viewer')
  assertError(await cancel(other.account.cookie), 403, 'ROLE_FORBIDDEN')
  assert.equal((await getCreationBatch(ctx, group, id, 'active', other.account.cookie)).status, 200)
  assert.deepEqual(await read('active'), before)
  const calls = await Promise.all([cancel(), cancel()])
  assert.deepEqual(
    calls.map((r) => creationResponseBody(r, 200).cancelled).sort((a, b) => Number(a) - Number(b)),
    [0, 2],
  )
  const current = await read('active')
  assert.deepEqual(current.items[0], before.items[0])
  assert.deepEqual(
    current.items.slice(1).map((x) => [x.status, x.attempts, x.runId]),
    [
      ['cancelled', 0, null],
      ['cancelled', 0, null],
    ],
  )
  assert.equal(creationResponseBody(await cancel(), 200).cancelled, 0)
  assert.deepEqual(await read('active'), current)
}

test('CY-BATCH-QUEUE 只取消所选批尚未领取项，重复取消和重开不再出片', { timeout: 150000 }, async (t) => {
  const h = await startBookStudioApiHarness()
  t.after(() => h.stop())
  const setup = await prepare(h)
  const { ctx, group, id, read, submit, list, previous } = setup
  const gate = h.platform.pauseNextRead()
  const first = submit('active', 3)
  try {
    await Promise.race([gate.started, first.then((r) => assert.fail(String(r.status)))])
    assert.deepEqual(
      (await list()).map((x) => x.id),
      ['active', 'previous'],
    )
    await checkCancellation(setup)
  } finally {
    gate.release()
  }
  const done = batchOf(creationResponseBody(await first, 200))
  assert.deepEqual(
    done.items.map((x) => x.status),
    ['completed', 'cancelled', 'cancelled'],
  )
  assert.deepEqual(await read('previous'), previous)
  assert.deepEqual(
    batchOf(creationResponseBody(await retryCreationBatch(ctx, group, id, 'active', { body: {} }), 200)),
    done,
  )
  assert.equal(
    (await fetchCreationCatalog(ctx, group, id)).runs.filter((x) => x.batchId === 'active').length,
    1,
  )
  const status = creationResponseBody(await creationBatchStatus(ctx, group, id), 200)
    .batchStatus as CreationBatchStatusView
  assert.equal(status.scheduler.reservedBytes, 0)
  assert.equal(status.scheduler.active, 0)
  assert.equal(status.scheduler.queued, 0)
  const reopened = await h.restart()
  assert.deepEqual(
    batchOf(creationResponseBody(await getCreationBatch(reopened, group, id, 'active'), 200)),
    done,
  )
})
