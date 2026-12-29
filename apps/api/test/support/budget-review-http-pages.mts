import assert from 'node:assert/strict'
import type { TaskHarness, TaskScenario } from './tasks-http-harness.mts'
import { bodyOf } from './usage-http-harness.mts'
import { reviewActionBody } from './budget-review-http-fixtures.mts'

async function seedReviewPage(h: TaskHarness, sc: TaskScenario, model: string) {
  const { connectTaskDatabase } = (await import(
    new URL('../../dist/task-store.js', import.meta.url).href
  )) as typeof import('../../src/task-store.ts')
  const store = await connectTaskDatabase(h.space.runtimeEnv.OPTISENSUS_ASSETS_DATABASE_URL!)
  const {
    workspaceId,
    namespace: ownerNamespace,
    workbench,
    account: { userId },
  } = sc.group
  const scope = { workspaceId, ownerNamespace, workbench, projectId: sc.project.id }
  const request = { taskKind: 'model_invocation', operation: 'text.generate' }
  const at = Date.now() - 1000
  const base = { ...scope, model, now: new Date(at) }
  const unit = 'compute_ms'
  const ids: string[] = []
  try {
    await store.setBudgetAccount({ ...base, userId, unit, limitAmount: 500 })
    await store.createPricingRule({
      ...base,
      ...request,
      terms: [{ unit, estimateAmount: 1, multiplierNumerator: 1, multiplierDenominator: 1 }],
    })
    for (let i = 0; i < 201; i++) {
      const taskId = 'queue-page-' + i
      const now = new Date(i === 0 ? at - 1 : at)
      await store.reserveCallBudget({ scope, taskId, userId, request, resolveModel: async () => model, now })
      await store.markBudgetReview(taskId, scope, 'usage_reference_missing', {
        executionId: null,
        usageId: null,
        now,
      })
      const id = (await store.listReservations(taskId))[0]?.reviewId
      assert.ok(id)
      ids.push(id)
    }
  } finally {
    await store.disconnect()
  }
  return [...ids.slice(1).sort(), ids[0]!]
}

type ReviewPage = {
  reviews: { reviewId: string; taskId: string; version: number }[]
  nextCursor: string | null
  counts: { total: number }
}

export async function checkReviewPages(h: TaskHarness) {
  const sc = await h.scenario('cy')
  const model = 'review-page-model'
  const expected = await seedReviewPage(h, sc, model)
  const path = '/reviews?model=' + model
  const get = async (query = '') =>
    bodyOf(await h.usage(sc, 'GET', path + query), 200) as unknown as ReviewPage
  const ids = (page: ReviewPage) => page.reviews.map((row) => row.reviewId)
  const first = await get()
  assert.equal(first.counts.total, 201)
  assert.deepEqual(ids(first), expected.slice(0, 100))
  assert.ok(first.nextCursor)
  const next = '&cursor=' + encodeURIComponent(first.nextCursor)
  const second = await get(next)
  assert.ok(second.nextCursor)
  const third = await get('&cursor=' + encodeURIComponent(second.nextCursor))
  assert.equal(third.nextCursor, null)
  assert.deepEqual([...ids(first), ...ids(second), ...ids(third)], expected)
  assert.equal(third.reviews[0]?.taskId, 'queue-page-0')
  const wide = await get('&limit=200')
  assert.deepEqual(ids(wide), expected.slice(0, 200))
  assert.ok(wide.nextCursor)
  assert.deepEqual(ids(await get('&cursor=' + encodeURIComponent(wide.nextCursor))), ids(third))
  for (const suffix of [
    '&cursor=',
    '&cursor=invalid',
    '&cursor=' + 'x'.repeat(513),
    next + 'x',
    next + '&status=all',
    next + '&taskId=queue-page-0',
    '&limit=201',
  ]) {
    bodyOf(await h.usage(sc, 'GET', path + suffix), 400)
  }
  bodyOf(await h.usage(await h.scenario('ic'), 'GET', path + next), 400)
  const boundary = first.reviews.at(-1)!
  const body = reviewActionBody(sc, sc.project.id, 'release', 'page-boundary', undefined, boundary.version)
  bodyOf(await h.usage(sc, 'POST', '/reviews/' + boundary.reviewId + '/actions', body), 200)
  assert.deepEqual(ids(await get(next)), ids(second))
  const released = await get('&status=released')
  assert.deepEqual(ids(released), [boundary.reviewId])
  assert.equal(released.nextCursor, null)
}
