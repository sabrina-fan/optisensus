import assert from 'node:assert/strict'
import { test } from 'node:test'
import { fileURLToPath } from 'node:url'
import { startOnFreePort } from '../../../tools/dev/services-harness.mts'
import { taskApiEnv } from './support/tasks-env.mts'
import { createApiClient } from './support/identity-http-client.mts'
import { startBookStudioApiHarness, type BookStudioApiHarness } from './support/book-studio-http-setup.mts'
import { createSyntheticGroup } from './support/projects-http-flow.mts'
import { importStudioBook, snapshotStudio } from './support/book-studio-http-client.mts'
import { studioPdf } from './support/book-studio-fixture.mts'
import { assertError } from './support/book-studio-http-assert.mts'
import {
  batchCreation,
  batchOf,
  creationResponseBody,
  getCreationBatch,
  retryCreationBatch,
  createDraftWithAudio,
  fetchCreationCatalog,
  creationBookOf,
} from './support/book-studio-creation-http-support.mts'

async function secondApi(harness: BookStudioApiHarness) {
  const { running, port } = await startOnFreePort({
    args: [fileURLToPath(new URL('../dist/main.js', import.meta.url))],
    cwd: fileURLToPath(new URL('../../../', import.meta.url)),
    env: (port) => ({
      ...process.env,
      ...taskApiEnv(
        {
          runtimeEnv: harness.space.runtimeEnv,
          simulatorUrl: harness.gateway.url,
          extraEnv: { NODE_ENV: 'test', OPTISENSUS_RENDER_SANDBOX_DRIVER: 'local' },
        },
        port,
      ),
    }),
    health: (port) => `http://127.0.0.1:${port}/health`,
    label: 'CY-015 第二执行进程',
  })
  return { ctx: { ...harness.ctx, client: createApiClient(`http://127.0.0.1:${port}`) }, running }
}

async function setup(harness: BookStudioApiHarness, retry: boolean) {
  const { ctx } = harness
  const group = await createSyntheticGroup(ctx, 'batch-ownership', 'cy')
  const book = await importStudioBook(ctx, group, studioPdf())
  const draft = await createDraftWithAudio(ctx, group, book.id)
  const batchId = 'cy015-ownership'
  const body = {
    batchId,
    enroll: false,
    items: [{ draftId: draft.id, mode: 'pick', styleIds: ['STY-04', 'STY-06'] }],
  }
  if (retry) {
    harness.platform.failNext('writeComplete')
    const failed = batchOf(creationResponseBody(await batchCreation(ctx, group, book.id, body), 200))
    assert.equal(failed.items[0]!.status, 'failed')
    assert.equal(failed.items[0]!.styleId, 'STY-04')
  }
  return { ctx, group, book, draft, batchId, body }
}

for (const action of ['补交', '重提', '失败后同时补交'])
  test(`CY-015 两个 API 共享存储，${action}不能抢走正在渲染的条目`, { timeout: 130000 }, async (t) => {
    const harness = await startBookStudioApiHarness()
    t.after(() => harness.stop())
    const peer = await secondApi(harness)
    t.after(() => peer.running.stop())
    const retry = action === '失败后同时补交'
    const { ctx, group, book, draft, batchId, body } = await setup(harness, retry)
    const read = async () =>
      batchOf(creationResponseBody(await getCreationBatch(peer.ctx, group, book.id, batchId), 200))
    const gate = harness.platform.pauseNextRead()
    const first = retry
      ? retryCreationBatch(ctx, group, book.id, batchId, { body: { items: [1] } })
      : batchCreation(ctx, group, book.id, body)
    try {
      await Promise.race([
        gate.started,
        first.then((response) => assert.fail('未进入素材读取闸门 ' + response.status)),
      ])
      const active = (await read()).items[0]!
      assert.equal(active.status, 'running')
      assert.ok(active.runId)
      const response =
        action !== '重提'
          ? await retryCreationBatch(peer.ctx, group, book.id, batchId, { body: { items: [1] } })
          : await batchCreation(peer.ctx, group, book.id, body)
      const observed = await read()
      assert.equal(observed.items[0]!.attempts, retry ? 2 : 1)
      assert.equal(observed.items[0]!.runId, active.runId)
      assert.equal(observed.summary.retried, retry ? 1 : 0)
      assert.ok(!('lease' in observed.summary))
      if (action !== '重提') assertError(response, 409, 'BOOK_CREATION_BATCH_RUNNING')
      else assert.equal(batchOf(creationResponseBody(response, 200)).items[0]!.runId, active.runId)
      gate.release()
      const done = batchOf(creationResponseBody(await first, 200))
      assert.equal(done.items[0]!.runId, active.runId)
      assert.equal(done.items[0]!.status, 'completed')
      assert.equal(done.items[0]!.styleId, 'STY-04')
      const runs = (await fetchCreationCatalog(peer.ctx, group, book.id)).runs.filter(
        (run) => run.batchId === batchId,
      )
      assert.deepEqual(
        runs.filter((run) => run.status === 'completed').map((run) => run.id),
        [active.runId],
      )
      assert.equal(runs.length, retry ? 2 : 1)
      const saved = creationBookOf(await snapshotStudio(peer.ctx, group, book.id))
      assert.deepEqual(
        saved.drafts.find((row) => row.id === draft.id)!.exports.map((entry) => entry.id),
        [done.items[0]!.exportId],
      )
    } finally {
      gate.release()
      await first.catch(() => undefined)
    }
  })
