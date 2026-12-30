import assert from 'node:assert/strict'
import { test } from 'node:test'
import { startBookStudioApiHarness } from './support/book-studio-http-setup.mts'
import { createSyntheticGroup } from './support/projects-http-flow.mts'
import { importStudioBook } from './support/book-studio-http-client.mts'
import { studioPdf } from './support/book-studio-fixture.mts'
import { assertError } from './support/book-studio-http-assert.mts'
import {
  batchCreation,
  batchOf,
  creationResponseBody,
  getCreationBatch,
  createDraftWithAudio,
  freshAudioBytes,
  retryCreationBatch,
  creationBatchStatus,
  type CreationBatchStatusView,
} from './support/book-studio-creation-http-support.mts'

test('CY-BATCH-LIMIT 自动模式保持既有请求摘要，明确上限参与幂等判断', async () => {
  const { parseCreationBatchBody } = (await import(
    new URL('../dist/books/creation-api.js', import.meta.url).href
  )) as typeof import('../src/books/creation-api.ts')
  const { batchDigestOf } = (await import(
    new URL('../dist/book-creation-batch-preplan.js', import.meta.url).href
  )) as typeof import('../src/book-creation-batch-preplan.ts')
  const body = { batchId: 'auto', items: [{ draftId: '0123456789abcdef', mode: 'smart' }] }
  const digest = batchDigestOf(parseCreationBatchBody(body))
  assert.equal(digest, '001a10674e86ab7ab72aca72849dbf91ca2f6ffe2b925f34787e17dd10f51455')
  assert.notEqual(batchDigestOf(parseCreationBatchBody({ ...body, concurrency: 1 })), digest)
})

type Batch = ReturnType<typeof batchOf>
function limits(batch: Batch) {
  const value = batch.summary as Batch['summary'] & {
    requestedConcurrency?: number
    effectiveConcurrency: number
  }
  return [value.requestedConcurrency, value.effectiveConcurrency]
}

async function start(h: Awaited<ReturnType<typeof startBookStudioApiHarness>>) {
  const { ctx } = h
  const group = await createSyntheticGroup(ctx, 'limit', 'cy')
  const { id } = await importStudioBook(ctx, group, studioPdf())
  const a = await createDraftWithAudio(ctx, group, id)
  const b = await createDraftWithAudio(ctx, group, id, freshAudioBytes(7))
  const items = [a, b].map((d) => ({ draftId: d.id, mode: 'pick', styleIds: ['STY-04', 'STY-07'] }))
  const submit = (batchId: string, concurrency?: unknown) =>
    batchCreation(ctx, group, id, { batchId, enroll: false, items, concurrency })
  const read = async (batchId: string) =>
    batchOf(creationResponseBody(await getCreationBatch(ctx, group, id, batchId), 200))
  return { h, ctx, group, id, items, submit, read }
}

async function verifySingleSlot({
  h,
  ctx,
  group,
  id,
  submit,
  read,
  items,
}: Awaited<ReturnType<typeof start>>) {
  for (const n of [0, 1.2, '1', null, 3]) assertError(await submit('forged', n), 400, 'INVALID_BOOK_INPUT')
  assert.equal((await getCreationBatch(ctx, group, id, 'forged')).status, 404)
  const gate = h.platform.pauseNextRead()
  const first = submit('one', 1)
  try {
    await Promise.race([gate.started, first.then((r) => assert.fail(String(r.status)))])
    const batch = await read('one')
    assert.deepEqual(limits(batch), [1, 1])
    assert.deepEqual(
      batch.items.map((item) => item.status),
      ['running', 'pending'],
    )
    const status = creationResponseBody(await creationBatchStatus(ctx, group, id), 200)
      .batchStatus as CreationBatchStatusView
    assert.equal(status.scheduler.active, 1)
  } finally {
    gate.release()
  }
  const done = batchOf(creationResponseBody(await first, 200))
  assert.deepEqual(
    done.items.map((x) => x.draftId),
    items.map((x) => x.draftId),
  )
  assert.equal(done.summary.completed, 2)
  assert.equal(done.summary.concurrency.peakActive, 1)
  assert.equal(done.summary.concurrency.maxParallel, 2)
  assert.deepEqual(batchOf(creationResponseBody(await submit('one', 1), 200)), done)
  assertError(await submit('one', 2), 409, 'BOOK_CREATION_BATCH_CONFLICT')
  assertError(await submit('one'), 409, 'BOOK_CREATION_BATCH_CONFLICT')
}

test('CY-BATCH-LIMIT 两草稿手动串行、上限并发、重启降额、补交与重放', { timeout: 240000 }, async (t) => {
  const apiEnv = { OPTISENSUS_CREATION_MAX_PARALLEL: '2' }
  const h = await startBookStudioApiHarness({ apiEnv })
  t.after(() => h.stop())
  const setup = await start(h)
  await verifySingleSlot(setup)
  const { submit, group, id } = setup
  h.platform.failNext('writeComplete')
  const mixed = batchOf(creationResponseBody(await submit('maximum', 2), 200))
  assert.deepEqual(limits(mixed), [2, 2])
  assert.equal(mixed.summary.concurrency.peakActive, 2)
  assert.equal(mixed.summary.failed, 1)
  const success = mixed.items.find((row) => row.status === 'completed')
  assert.ok(success)
  const auto = batchOf(creationResponseBody(await submit('auto'), 200))
  assert.deepEqual(limits(auto), [undefined, 2])
  assert.equal(auto.summary.completed, 2)
  apiEnv.OPTISENSUS_CREATION_MAX_PARALLEL = '1'
  const reopened = await h.restart()
  const read = async (key: string) =>
    batchOf(creationResponseBody(await getCreationBatch(reopened, group, id, key), 200))
  assert.deepEqual(limits(await read('auto')), [undefined, 1])
  assert.deepEqual(limits(await read('maximum')), [2, 1])
  const retried = batchOf(creationResponseBody(await retryCreationBatch(reopened, group, id, 'maximum'), 200))
  assert.deepEqual(limits(retried), [2, 1])
  assert.equal(retried.summary.completed, 2)
  assert.equal(retried.summary.retried, 1)
  assert.deepEqual(
    retried.items.find((row) => row.index === success.index),
    success,
  )
  assert.equal(retried.summary.concurrency.peakActive, 1)
})
