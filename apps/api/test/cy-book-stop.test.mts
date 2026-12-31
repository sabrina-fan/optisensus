import assert from 'node:assert/strict'
import { test } from 'node:test'
import { startBookStudioApiHarness } from './support/book-studio-http-setup.mts'
import { createSyntheticGroup } from './support/projects-http-flow.mts'
import {
  importStudioBook,
  requestStudio,
  snapshotStudio,
  studioDetailOf,
} from './support/book-studio-http-client.mts'
import { studioPdf } from './support/book-studio-fixture.mts'
import {
  batchCreation,
  batchOf,
  createCreation,
  createDraftWithAudio,
  creationBatchStatus,
  creationResponseBody,
  fetchCreationCatalog,
  type CreationBatchStatusView,
} from './support/book-studio-creation-http-support.mts'
import { assertError } from './support/book-studio-http-assert.mts'

test('CY-011/015 停止运行项，迟到读取不能触发出片、入工程或二次占用', async (t) => {
  const h = await startBookStudioApiHarness()
  t.after(() => h.stop())
  const { ctx } = h
  const group = await createSyntheticGroup(ctx, 'stop', 'cy')
  const other = await createSyntheticGroup(ctx, 'outside', 'cy')
  const { id } = await importStudioBook(ctx, group, studioPdf())
  const draft = await createDraftWithAudio(ctx, group, id)
  const request = { mode: 'pick', styleIds: ['STY-04'] }
  const active = async () =>
    (
      (await fetchCreationCatalog(ctx, group, id)) as unknown as {
        activeRuns: { runId: string; draftId: string; status: string }[]
      }
    ).activeRuns
  const stop = (runId: string, cookie = group.account.cookie, body = {}) =>
    requestStudio(ctx, group, id, {
      method: 'POST',
      suffix: '/creation/runs/' + runId + '/stop',
      body,
      cookie,
    })
  const calls = h.submissions.length
  for (const kind of ['batch', 'single', 'one-click']) {
    const holds = h.platform.holdEvents.length
    const stream = kind === 'single' ? h.platform.pauseNextRead() : null
    const gate = stream ?? h.platform.pauseNextHold()
    const first =
      kind === 'batch'
        ? batchCreation(ctx, group, id, {
            batchId: 'stopping',
            enroll: true,
            items: [{ draftId: draft.id, ...request }],
          })
        : kind === 'single'
          ? createCreation(ctx, group, id, draft.id, request)
          : requestStudio(ctx, group, id, {
              method: 'POST',
              suffix: '/drafts/' + draft.id + '/one-click',
              body: {},
            })
    let runId = ''
    try {
      await Promise.race([gate.started, first.then((r) => assert.fail(String(r.status)))])
      const list = await active()
      assert.equal(list.length, 1)
      runId = list[0]!.runId
      assert.equal(list[0]!.draftId, draft.id)
      assert.equal(list[0]!.status, 'running')
      assert.ok([403, 404].includes((await stop(runId, other.account.cookie)).status))
      assertError(await stop(runId, group.account.cookie, { all: true }), 400, 'INVALID_BOOK_INPUT')
      if (stream) {
        assert.equal(creationResponseBody(await stop(runId), 202).requested, true)
        const timeout = AbortSignal.timeout(5000)
        await Promise.race([
          stream.aborted,
          new Promise<never>((_, reject) =>
            timeout.addEventListener('abort', () => reject(new Error('停止后未中断读取')), { once: true }),
          ),
        ])
      } else {
        const replies = await Promise.all([stop(runId), stop(runId)])
        assert.deepEqual(
          replies.map((r) => creationResponseBody(r, 202).requested).sort((a, b) => Number(a) - Number(b)),
          [false, true],
        )
        assert.equal((await active())[0]!.status, 'stopping')
      }
    } finally {
      gate.release()
    }
    const response = await first
    if (kind === 'batch') {
      const batch = batchOf(creationResponseBody(response))
      const item = batch.items[0]!
      assert.deepEqual(
        [item.runId, item.status, item.exportId, item.enroll],
        [runId, 'cancelled', null, null],
      )
    } else assertError(response, 409, 'BOOK_CREATION_STOPPED')
    assert.deepEqual(await active(), [])
    assertError(await stop(runId), 404, 'BOOK_CREATION_RUN_NOT_FOUND')
    const saved = studioDetailOf(await snapshotStudio(ctx, group, id)).drafts.find((d) => d.id === draft.id)!
    assert.deepEqual(
      [saved.audio, saved.pageRefs, saved.script, saved.exports],
      [draft.audio, draft.pageRefs, draft.script, draft.exports],
    )
    assert.equal(h.submissions.length, calls)
    if (!stream) {
      const events = h.platform.holdEvents.slice(holds)
      assert.deepEqual(
        events.map((e) => e.action),
        ['acquire', 'release'],
      )
      assert.equal(events[0]!.holderId, events[1]!.holderId)
      assert.ok(!h.platform.isHeld(events[0]!.versionId, events[0]!.holderId))
    }
    const { scheduler } = creationResponseBody(await creationBatchStatus(ctx, group, id))
      .batchStatus as CreationBatchStatusView
    assert.deepEqual([scheduler.active, scheduler.queued, scheduler.reservedBytes], [0, 0, 0])
  }
  const reopened = await h.restart()
  const runs = (await fetchCreationCatalog(reopened, group, id)).runs
  assert.equal(runs.length, 2)
  for (const run of runs)
    assert.deepEqual([run.errorCode, run.draftExportId], ['BOOK_CREATION_STOPPED', null])
})
