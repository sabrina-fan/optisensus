import assert from 'node:assert/strict'
import { test } from 'node:test'
import {
  reviewActionBody,
  reviewDetail,
  type ReviewQueueItem,
} from './support/budget-review-http-fixtures.mts'
import { seedReviewPage } from './support/budget-review-http-pages.mts'
import { startTaskHarness, type TaskHarness, type TaskScenario } from './support/tasks-http-harness.mts'
import { bodyOf, type SummaryView } from './support/usage-http-harness.mts'

const summaryPath = '/summary?pageSize=20'

async function summary(h: TaskHarness, sc: TaskScenario, suffix = '') {
  return bodyOf(await h.usage(sc, 'GET', summaryPath + suffix), 200) as unknown as SummaryView & {
    nextCursor: string | null
  }
}

async function checkCursor(h: TaskHarness, sc: TaskScenario) {
  const first = await summary(h, sc)
  assert.ok(first.nextCursor)
  const query = '&cursor=' + encodeURIComponent(first.nextCursor)
  const next = await summary(h, sc, query)
  assert.deepEqual(await summary(h, sc, query), next)
  assert.deepEqual(next.counts, first.counts)
  assert.deepEqual(next.totals, first.totals)
  assert.equal(first.totals.reservedAmount, 201)
  for (const group of ['ledgerEntries', 'reservations'] as const) {
    assert.equal(first[group].length, 20)
    assert.equal(next[group].length, 20)
    assert.equal(new Set([...first[group], ...next[group]].map((row) => row.id)).size, 40)
  }
  bodyOf(await h.usage(await h.scenario('cy'), 'GET', summaryPath + query), 400)
  bodyOf(await h.usage(sc, 'GET', summaryPath + query + '&projectId=' + sc.project.id), 400)
  return first
}

test('IC 用量翻页隔离工作台和筛选，释放重放只记一次且全部与待核队列一致', async (t) => {
  const h = await startTaskHarness()
  t.after(() => h.close())
  const sc = await h.scenario('ic')
  const expected = await seedReviewPage(h, sc, 'ic-usage-review')
  const before = await checkCursor(h, sc)
  const reviews = async (suffix = '?status=all') =>
    bodyOf(await h.usage(sc, 'GET', '/reviews' + suffix), 200).reviews as ReviewQueueItem[]
  const all = await reviews()
  assert.deepEqual(
    all.map((row) => row.reviewId),
    expected.slice(0, 100),
  )
  const { reviewId, version } = all[0]!
  const body = reviewActionBody(sc, 'release', 'ic-usage-release', undefined, version)
  const release = async () =>
    bodyOf(await h.usage(sc, 'POST', '/reviews/' + reviewId + '/actions', body), 200)
  assert.equal((await release()).replayed, false)
  assert.equal((await release()).replayed, true)
  const detail = await reviewDetail(h, sc, reviewId)
  assert.equal(detail.actions.length, 1)
  assert.equal(detail.ledgerEntries.filter((entry) => entry.kind === 'release').length, 1)
  assert.equal(detail.reconciliation.consistent, true)
  assert.equal((await reviews()).find((row) => row.reviewId === reviewId)?.status, 'released')
  assert.deepEqual(
    (await reviews('')).map((row) => row.reviewId),
    expected.slice(1, 101),
  )
  const after = await summary(h, sc)
  assert.equal(after.counts.ledgerEntries, before.counts.ledgerEntries + 2)
  assert.equal(after.totals.reservedAmount, 200)
  assert.equal(after.totals.availableAmount, before.totals.availableAmount + 1)
  assert.equal(after.totals.settledAmount, 0)
})
