import assert from 'node:assert/strict'
import { test } from 'node:test'
import type { BatchItemRecord } from '../src/books/creation-batch-types.ts'
import {
  scope,
  planOf,
  itemOf,
  runOf,
  exportOf,
  worldOf,
  failedItem,
  contextOf,
  type World,
} from './support/book-creation-batch-retry-fixture.mts'

const { BookError } = (await import(
  new URL('../dist/books/errors.js', import.meta.url).href
)) as typeof import('../src/books/errors.ts')
const { creationBatchRetryOperation } = (await import(
  new URL('../dist/book-creation-batch-operations.js', import.meta.url).href
)) as typeof import('../src/book-creation-batch-operations.ts')
const { runBatchItems } = (await import(
  new URL('../dist/book-creation-batch-runner.js', import.meta.url).href
)) as typeof import('../src/book-creation-batch-runner.ts')
const { syncConfirmedFreeBatch, syncFailedFreeBatch } = (await import(
  new URL('../dist/book-creation-batch-sync.js', import.meta.url).href
)) as typeof import('../src/book-creation-batch-sync.ts')

async function retry(state: World, batchId: string) {
  return creationBatchRetryOperation(
    contextOf(state).runtime,
    { ...scope, cookieHeader: undefined },
    state.batch.bookId,
    batchId,
    {
      items: [1],
    },
  )
}

test('CY-015 成片已写出但运行记录缺失时，补交沿用该成片且不新增产物', async () => {
  const state = worldOf({
    batchId: 'cy015-export',
    items: [
      failedItem('bcr_done'),
      itemOf({
        index: 2,
        draftId: 'draft-2',
        status: 'completed',
        runId: 'bcr_sibling',
        styleId: 'STY-OTHER',
        exportId: 'final-other',
      }),
    ],
    exports: [exportOf('final-kept', 'bcr_done', 'STY-KEEP')],
  })
  const sibling = structuredClone(state.batch.items[1]!)
  const result = await retry(state, 'cy015-export')
  assert.equal(result.status, 200)
  const item = state.batch.items[0]!
  assert.equal(item.status, 'completed')
  assert.equal(item.runId, 'bcr_done')
  assert.equal(item.exportId, 'final-kept')
  assert.equal(item.styleId, 'STY-KEEP')
  assert.equal(item.layoutOption, 1)
  assert.equal(item.attempts, 1)
  assert.equal(state.productionStarts, 0)
  assert.deepEqual(state.batch.items[1], sibling)
  const again = await retry(state, 'cy015-export')
  assert.equal(again.status, 200)
  assert.equal(state.batch.items[0]!.status, 'completed')
  assert.equal(state.batch.items[0]!.exportId, 'final-kept')
  assert.equal(state.productionStarts, 0)
})

test('CY-015 条目失败但运行已完成时，仅凭运行记录也可恢复原风格', async () => {
  const run = runOf({
    id: 'bcr_done',
    status: 'completed',
    draftExportId: 'final-kept',
    batchId: 'cy015-run',
  })
  const state = worldOf({
    batchId: 'cy015-run',
    items: [failedItem(run.id)],
    runs: [run],
  })
  await retry(state, state.batch.id)
  const item = state.batch.items[0]!
  assert.equal(item.status, 'completed')
  assert.equal(item.errorCode, null)
  assert.equal(item.exportId, 'final-kept')
  assert.equal(item.styleId, 'STY-KEEP')
  assert.equal(item.attempts, 1)
  assert.equal(state.productionStarts, 0)
})

test('CY-015 运行失败且没有成片时，补交仍会重新执行', async () => {
  const state = worldOf({
    batchId: 'cy015-rerun',
    items: [failedItem('bcr_failed')],
    runs: [runOf({ id: 'bcr_failed', status: 'failed', batchId: 'cy015-rerun', draftExportId: null })],
  })
  const result = await retry(state, 'cy015-rerun')
  assert.equal(result.status, 200)
  const item = state.batch.items[0]!
  assert.notEqual(item.runId, 'bcr_failed')
  assert.equal(item.attempts, 2)
  assert.equal(item.status, 'failed')
  assert.equal(state.productionStarts, 1)
})

test('CY-015 失败回写只作用于仍指向该运行的条目，不覆盖已完成或未关联条目', async () => {
  const state = worldOf({
    batchId: 'cy015-sync',
    items: [
      itemOf({
        index: 1,
        draftId: 'draft-1',
        status: 'completed',
        runId: 'bcr_done',
        styleId: 'STY-KEEP',
        layoutOption: 1,
        exportId: 'final-kept',
        stage: 'completed',
      }),
      itemOf({
        index: 2,
        draftId: 'draft-2',
        status: 'pending',
        runId: null,
        styleId: 'STY-OTHER',
        layoutOption: 2,
        attempts: 0,
      }),
    ],
    runs: [runOf({ id: 'bcr_old', status: 'failed', batchId: 'cy015-sync', batchIndex: 2 })],
    exports: [exportOf('final-kept', 'bcr_done', 'STY-KEEP')],
  })
  const before = structuredClone(state.batch.items)
  await syncFailedFreeBatch({
    ctx: contextOf(state),
    run: state.runs.get('bcr_old')!,
  })
  assert.deepEqual(state.batch.items, before)

  state.batch.items[1] = {
    ...state.batch.items[1]!,
    status: 'awaiting-confirmation',
    mode: 'free',
    runId: 'bcr_old',
    attempts: 1,
  }
  await syncFailedFreeBatch({
    ctx: contextOf(state),
    run: state.runs.get('bcr_old')!,
  })
  assert.equal(state.batch.items[0]!.status, 'completed')
  assert.equal(state.batch.items[0]!.styleId, 'STY-KEEP')
  assert.equal(state.batch.items[1]!.status, 'failed')
  assert.equal(state.batch.items[1]!.runId, 'bcr_old')
  assert.equal(state.batch.items[1]!.styleId, 'STY-OTHER')
})

test('CY-015 自由确认落地后，准备运行的收尾不再把条目退回待确认', async () => {
  const seen = { runId: '' }
  const state = worldOf({
    batchId: 'cy015-free',
    items: [freeItem('pending', null)],
    onCreateRun: (run) => {
      seen.runId = run.id
      const item = state.batch.items.find((entry) => entry.runId === run.id)
      if (item === undefined) return
      item.status = 'completed'
      item.exportId = 'final-free'
      item.styleId = run.styleId
      item.finishedAt = '2026-12-26T00:02:00.000Z'
    },
  })
  state.runtime.draftIndex = () => 0
  await runBatchItems({ ...contextOf(state), batchId: state.batch.id })
  const item = state.batch.items[0]!
  assert.equal(item.status, 'completed')
  assert.equal(item.runId, seen.runId)
  assert.equal(item.exportId, 'final-free')
  assert.equal(item.styleId, 'FREE')
})

test('CY-015 确认结果只写回仍指向该运行的条目', async () => {
  const confirmed = runOf({
    id: 'bcr_free',
    status: 'completed',
    mode: 'free',
    batchId: 'cy015-confirm',
    styleId: 'STY-FREE',
    draftExportId: 'final-free',
  })
  const state = worldOf({
    batchId: 'cy015-confirm',
    items: [freeItem('pending', null)],
    runs: [confirmed],
  })
  const ctx = contextOf(state)
  const confirm = () =>
    syncConfirmedFreeBatch({ ctx, run: confirmed, confirmed: { loaded: ctx.loaded, run: confirmed } })
  await confirm()
  assert.equal(state.batch.items[0]!.status, 'pending')
  assert.equal(state.batch.items[0]!.runId, null)
  assert.equal(state.batch.items[0]!.styleId, 'FREE')
  state.batch.items[0] = freeItem('awaiting-confirmation', confirmed.id)
  await confirm()
  assert.equal(state.batch.items[0]!.status, 'completed')
  assert.equal(state.batch.items[0]!.runId, 'bcr_free')
  assert.equal(state.batch.items[0]!.exportId, 'final-free')
  assert.equal(state.batch.items[0]!.styleId, 'STY-FREE')
})

function freeItem(status: BatchItemRecord['status'], runId: string | null) {
  return itemOf({
    index: 1,
    draftId: 'draft-1',
    status,
    runId,
    mode: 'free',
    styleId: 'FREE',
    attempts: runId === null ? 0 : 1,
    plan: planOf('FREE', 'free'),
    request: { mode: 'free', brief: '合成书页', batchId: 'cy015-free', batchIndex: 1 },
  })
}

test('CY-015 两个执行方同时取得待执行条目，只生成一份自由确认', async () => {
  const state = worldOf({ batchId: 'cy015-free', items: [freeItem('pending', null)] })
  state.runtime.draftIndex = () => 0
  const base = { ...contextOf(state), batchId: state.batch.id }
  await Promise.all([runBatchItems(base), runBatchItems(base)])
  assert.equal(state.runs.size, 1)
  const item = state.batch.items[0]!
  assert.equal(item.status, 'awaiting-confirmation')
  assert.ok(state.runs.has(item.runId!))
  assert.equal(item.attempts, 1)
})

test('CY-015 自由成片保存后中断，补交修复仍待确认的运行，避免二次确认', async () => {
  const run = runOf({
    id: 'bcr_free',
    mode: 'free',
    status: 'awaiting-confirmation',
    batchId: 'cy015-free',
    styleId: 'FREE',
  })
  const state = worldOf({
    batchId: 'cy015-free',
    items: [freeItem('awaiting-confirmation', run.id)],
    runs: [run],
    exports: [exportOf('final-free', run.id, 'FREE')],
  })
  await retry(state, state.batch.id)
  assert.equal(state.batch.items[0]!.status, 'completed')
  assert.equal(state.runs.get(run.id)?.status, 'completed')
  assert.equal(state.runs.get(run.id)?.draftExportId, 'final-free')
  assert.equal(state.runs.size, 1)
})

test('CY-015 同时补交同一失败项，首次再失败也不串行触发第二次执行', async () => {
  const state = worldOf({
    batchId: 'cy015-race',
    items: [itemOf({ index: 1, draftId: 'draft-1', status: 'failed', runId: 'bcr_old' })],
  })
  const results = await Promise.allSettled([retry(state, state.batch.id), retry(state, state.batch.id)])
  assert.equal(state.productionStarts, 1)
  assert.equal(state.batch.items[0]!.attempts, 2)
  assert.equal(state.batch.summary.retried, 1)
  assert.equal(results.filter((result) => result.status === 'fulfilled').length, 1)
  const rejected = results.find((result) => result.status === 'rejected')
  const error: unknown = rejected?.reason
  assert.ok(error instanceof BookError)
  assert.equal(error.code, 'BOOK_CREATION_BATCH_RUNNING')
})

test('CY-015 自由确认失败后批次回写中断，补交只新建一条待确认运行并沿用原方案', async () => {
  const run = runOf({
    id: 'bcr_failed_free',
    mode: 'free',
    status: 'failed',
    batchId: 'cy015-free',
    styleId: 'FREE',
  })
  const item = freeItem('awaiting-confirmation', run.id)
  const state = worldOf({ batchId: 'cy015-free', items: [item], runs: [run] })
  state.runtime.draftIndex = () => 0
  await retry(state, state.batch.id)
  await retry(state, state.batch.id)
  const current = state.batch.items[0]!
  assert.equal(current.status, 'awaiting-confirmation')
  assert.notEqual(current.runId, run.id)
  assert.equal(current.attempts, 2)
  assert.equal(state.runs.size, 2)
  assert.equal(current.styleId, 'FREE')
  assert.deepEqual(current.plan, item.plan)
  assert.equal(state.runs.get(current.runId!)?.status, 'awaiting-confirmation')
})

test('CY-015 失败回写碰到版本冲突后重读，不覆盖已补交的新运行', async () => {
  const run = runOf({ id: 'bcr_old', mode: 'free', status: 'failed', batchId: 'cy015-free' })
  const state = worldOf({
    batchId: 'cy015-free',
    items: [freeItem('awaiting-confirmation', run.id)],
    runs: [run],
  })
  const ctx = contextOf(state)
  const update = ctx.store.updateBatch.bind(ctx.store)
  const winner = { ...freeItem('awaiting-confirmation', 'bcr_new'), attempts: 2 }
  ctx.store.updateBatch = async (...args) => {
    if (state.batch.items[0]!.runId === run.id) {
      state.batch.items[0] = structuredClone(winner)
      state.batch.version += 1
      throw new BookError('BOOK_CREATION_STATE_INVALID', '批量创作记录已更新，请刷新后重试。')
    }
    return update(...args)
  }
  await syncFailedFreeBatch({ ctx, run })
  assert.deepEqual(state.batch.items[0], winner)
})

test('CY-015 无租约的旧版运行中条目按原方案恢复，不重开已有确认', async () => {
  const run = runOf({
    id: 'bcr_legacy',
    status: 'awaiting-confirmation',
    mode: 'free',
    batchId: 'cy015-free',
    styleId: 'FREE',
  })
  const state = worldOf({ batchId: 'cy015-free', items: [freeItem('running', run.id)], runs: [run] })
  await retry(state, state.batch.id)
  const current = state.batch.items[0]!
  assert.equal(current.runId, run.id)
  assert.equal(current.attempts, 1)
  assert.equal(current.status, 'awaiting-confirmation')
  assert.equal(current.styleId, 'FREE')
  assert.equal(state.productionStarts, 0)
  assert.equal(state.batch.summary.retried, 0)
})

function signal() {
  let resolve!: () => void
  const promise = new Promise<void>((done) => {
    resolve = done
  })
  return { promise, resolve }
}

test('CY-015 续租保护长任务，失去租约的旧执行方不能再创建确认或覆盖新结果', { timeout: 5000 }, async (t) => {
  t.mock.timers.enable({ apis: ['Date', 'setInterval'], now: Date.now() })
  const state = worldOf({ batchId: 'cy015-free', items: [freeItem('pending', null)] })
  state.runtime.draftIndex = () => 0
  const base = { ...contextOf(state), batchId: state.batch.id }
  const entered = signal()
  const gate = signal()
  const billing = base.runtime.platform.freeBilling.bind(base.runtime.platform)
  let blocked = true
  base.runtime.platform.freeBilling = async (...args) => {
    if (blocked) {
      blocked = false
      entered.resolve()
      await gate.promise
    }
    return billing(...args)
  }
  const first = runBatchItems(base)
  try {
    await entered.promise
    const old = state.batch.items[0]!.runId
    const initialExpiry = state.batch.summary.lease!.expiresAt
    const leaseMs = initialExpiry - Date.now()
    t.mock.timers.tick(Math.ceil(leaseMs / 2))
    await new Promise<void>((resolve) => setImmediate(resolve))
    const extended = state.batch.summary.lease!.expiresAt
    assert.ok(extended > initialExpiry)
    t.mock.timers.setTime(initialExpiry)
    await runBatchItems(base)
    assert.equal(state.batch.items[0]!.runId, old)
    assert.equal(state.runs.size, 0)
    t.mock.timers.setTime(extended)
    await runBatchItems(base)
    const winner = structuredClone(state.batch.items[0]!)
    assert.notEqual(winner.runId, old)
    assert.equal(winner.status, 'awaiting-confirmation')
    gate.resolve()
    await assert.rejects(first, { code: 'BOOK_CREATION_BATCH_RUNNING' })
    assert.deepEqual([...state.runs.keys()], [winner.runId])
    assert.deepEqual(state.batch.items[0], winner)
  } finally {
    gate.resolve()
    await first.catch(() => undefined)
  }
})
