import assert from 'node:assert/strict'
import { test, type TestContext } from 'node:test'
import type { BookStore } from '../src/book-store.ts'
import { emptyStudioState } from '../src/books/studio-constants.ts'
import { startBookStudioApiHarness } from './support/book-studio-http-setup.mts'
import { createSyntheticGroup } from './support/projects-http-flow.mts'
import { importStudioBook } from './support/book-studio-http-client.mts'
import { studioPdf } from './support/book-studio-fixture.mts'
import { contextOf, itemOf, runOf, worldOf } from './support/book-creation-batch-retry-fixture.mts'

const { BookError } = (await import(
  new URL('../dist/books/errors.js', import.meta.url).href
)) as typeof import('../src/books/errors.ts')
const { connectBookStore } = (await import(
  new URL('../dist/book-store.js', import.meta.url).href
)) as typeof import('../src/book-store.ts')
const { withBatchLease } = (await import(
  new URL('../dist/book-creation-batch-lease.js', import.meta.url).href
)) as typeof import('../src/book-creation-batch-lease.ts')

function writeOutcome(result: PromiseSettledResult<unknown>) {
  if (result.status === 'fulfilled') return 'written'
  const error: unknown = result.reason
  assert.ok(error instanceof BookError)
  return error.code
}

function signal() {
  let resolve!: () => void
  const promise = new Promise<void>((done) => {
    resolve = done
  })
  return { resolve, promise }
}

function pauseWrites(store: BookStore) {
  const entered = signal()
  const gate = signal()
  let count = 0
  const wait = () => {
    if (++count === 3) entered.resolve()
    return gate.promise
  }
  const paused: BookStore = {
    ...store,
    async saveStudio(...args) {
      await wait()
      return store.saveStudio(...args)
    },
    async createRun(...args) {
      await wait()
      return store.createRun(...args)
    },
    async updateRun(...args) {
      await wait()
      return store.updateRun(...args)
    },
  }
  return { paused, entered: entered.promise, release: gate.resolve }
}

async function setup(t: TestContext) {
  const harness = await startBookStudioApiHarness()
  t.after(() => harness.stop())
  const group = await createSyntheticGroup(harness.ctx, 'batch-fence', 'cy')
  const { id: bookId } = await importStudioBook(harness.ctx, group, studioPdf())
  const url = harness.space.runtimeEnv.OPTISENSUS_BOOKS_DATABASE_URL!
  const store = await connectBookStore(url)
  t.after(() => store.disconnect())
  const peer = await connectBookStore(url)
  t.after(() => peer.disconnect())
  const batchId = 'cy015-write-fence'
  const state = worldOf({
    batchId,
    items: [itemOf({ index: 1, draftId: 'draft-1', status: 'running', mode: 'free', runId: 'bcr_prior' })],
  })
  const ctx = contextOf(state)
  const scope = {
    ...ctx.scope,
    workspaceId: group.workspaceId,
    ownerNamespace: group.namespace,
    userId: group.account.userId,
  }
  const batch = await store.createBatch(scope, {
    ...state.batch,
    bookId,
    createdByUserId: scope.userId,
    requestDigest: 'a'.repeat(64),
  })
  const run = runOf({
    id: 'bcr_prior',
    bookId,
    batchId,
    mode: 'free',
    status: 'awaiting-confirmation',
    createdByUserId: scope.userId,
  })
  await store.createRun(scope, run)
  const studio = await store.studio(scope, bookId)
  const base = { ...ctx, scope, bookId, batchId, store }
  return { base, peer, batch, run, studio }
}

test(
  'CY-015 原执行方通过预检后暂停，接管后旧工作室、待确认和运行更新均不能落库',
  { timeout: 90000 },
  async (t) => {
    const { base, peer, batch, run, studio } = await setup(t)
    const { scope, bookId, batchId } = base
    const gate = pauseWrites(base.store)
    const read = async () => (await peer.findBatch(scope, bookId, batchId))!
    const pending = { ...run, id: 'bcr_stale' }
    const state = emptyStudioState()
    const version = studio?.version ?? 0
    let writes: PromiseSettledResult<unknown>[] = []
    const old = withBatchLease({ ...base, store: gate.paused }, batch, false, async ({ store }) => {
      writes = await Promise.allSettled([
        store.saveStudio(scope, bookId, version, state),
        store.createRun(scope, pending),
        store.updateRun(scope, bookId, run.id, run.version, {
          status: 'completed',
          draftExportId: 'final-stale',
        }),
      ])
    })
    try {
      await Promise.race([gate.entered, old.then(() => assert.fail('旧执行方未到达写入闸门'))])
      const active = await read()
      t.mock.timers.enable({ apis: ['Date'], now: active.summary.lease!.expiresAt + 1 })
      await withBatchLease({ ...base, store: peer }, active, true, async (winner) => {
        const held = await read()
        assert.notEqual(held.summary.lease!.token, active.summary.lease!.token)
        gate.release()
        await assert.rejects(old, { code: 'BOOK_CREATION_BATCH_RUNNING' })
        assert.deepEqual((await read()).summary.lease, held.summary.lease)
        assert.deepEqual(
          {
            studioVersion: (await peer.studio(scope, bookId))?.version ?? 0,
            created: !!(await peer.findRun(scope, bookId, pending.id)),
            prior: (await peer.findRun(scope, bookId, run.id))?.status,
          },
          { studioVersion: version, created: false, prior: 'awaiting-confirmation' },
        )
        assert.deepEqual(writes.map(writeOutcome), Array(3).fill('BOOK_CREATION_BATCH_RUNNING'))
        await winner.store.saveStudio(scope, bookId, version, state)
        await winner.store.createRun(scope, { ...pending, id: 'bcr_new' })
        await winner.store.updateRun(scope, bookId, run.id, run.version, {
          status: 'completed',
          draftExportId: 'final-new',
        })
      })
      assert.equal((await read()).summary.lease, undefined)
      assert.equal((await peer.studio(scope, bookId))!.version, version + 1)
      assert.equal((await peer.findRun(scope, bookId, 'bcr_new'))!.status, 'awaiting-confirmation')
      assert.equal((await peer.findRun(scope, bookId, run.id))!.draftExportId, 'final-new')
    } finally {
      gate.release()
      await old.catch(() => undefined)
    }
  },
)

test('CY-015 心跳写入延迟至过期不能续命，旧持有者收尾保留接管结果', { timeout: 90000 }, async (t) => {
  const { base, batch, peer, run } = await setup(t)
  const { scope, bookId, batchId } = base
  const read = async () => (await peer.findBatch(scope, bookId, batchId))!
  const entered = signal()
  const resumed = signal()
  const failed = signal()
  const release = signal()
  let renewing = false
  const store: BookStore = {
    ...base.store,
    async updateBatch(...args) {
      if (!renewing) return base.store.updateBatch(...args)
      renewing = false
      entered.resolve()
      await resumed.promise
      try {
        return await base.store.updateBatch(...args)
      } finally {
        failed.resolve()
      }
    },
  }
  t.mock.timers.enable({ apis: ['Date', 'setInterval'], now: Date.now() })
  const old = withBatchLease({ ...base, store }, batch, false, async (owner) => {
    const lease = (await read()).summary.lease!
    renewing = true
    t.mock.timers.tick(Math.ceil((lease.expiresAt - Date.now()) / 2))
    await release.promise
    await assert.rejects(owner.store.createRun(scope, { ...run, id: 'bcr_expired' }), {
      code: 'BOOK_CREATION_BATCH_RUNNING',
    })
  })
  try {
    await Promise.race([entered.promise, old.then(() => assert.fail('未进入续租闸门'))])
    const held = await read()
    t.mock.timers.setTime(held.summary.lease!.expiresAt + 1)
    resumed.resolve()
    await failed.promise
    const expired = await read()
    assert.equal(expired.version, held.version)
    await withBatchLease({ ...base, store: peer }, expired, true, async (winner) => {
      const active = await read()
      release.resolve()
      await assert.rejects(old, { code: 'BOOK_CREATION_BATCH_RUNNING' })
      assert.deepEqual((await read()).summary.lease, active.summary.lease)
      await winner.store.createRun(scope, { ...run, id: 'bcr_successor' })
    })
    assert.equal(await peer.findRun(scope, bookId, 'bcr_expired'), null)
    assert.ok(await peer.findRun(scope, bookId, 'bcr_successor'))
  } finally {
    resumed.resolve()
    release.resolve()
    await old.catch(() => undefined)
  }
})

test('CY-015 一条恢复读取失败时，其他草稿退出前仍保留执行权', { timeout: 5000 }, async () => {
  const { runBatchItems } = (await import(
    new URL('../dist/book-creation-batch-runner.js', import.meta.url).href
  )) as typeof import('../src/book-creation-batch-runner.ts')
  const batchId = 'cy015-lanes'
  const state = worldOf({
    batchId,
    items: [
      itemOf({ index: 1, draftId: 'draft-a', status: 'running', runId: 'bcr_a' }),
      itemOf({ index: 2, draftId: 'draft-b', status: 'running', runId: 'bcr_b' }),
    ],
  })
  const base = { ...contextOf(state), batchId }
  const rejected = signal()
  const entered = signal()
  const gate = signal()
  base.store.findRun = async (_scope, _book, id) => {
    if (id === 'bcr_a') {
      rejected.resolve()
      throw new Error('模拟单条读取失败')
    }
    entered.resolve()
    await gate.promise
    return runOf({ id, status: 'completed', batchId, draftId: 'draft-b', draftExportId: 'final-b' })
  }
  const first = runBatchItems(base)
  try {
    await Promise.all([entered.promise, rejected.promise])
    await new Promise<void>((resolve) => setImmediate(resolve))
    assert.ok(state.batch.summary.lease)
    await assert.rejects(
      withBatchLease(base, structuredClone(state.batch), true, async () => assert.fail('提前接管')),
      { code: 'BOOK_CREATION_BATCH_RUNNING' },
    )
  } finally {
    gate.resolve()
    await first
  }
  assert.equal(state.batch.items[1]!.exportId, 'final-b')
  assert.equal(state.batch.summary.lease, undefined)
})
