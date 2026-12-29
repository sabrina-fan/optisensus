import { test, expect, type Page } from '@playwright/test'
import { createPendingReview, reviewDetail } from '../../api/test/support/budget-review-http-fixtures.mts'
import { usageClient } from '../../api/test/support/usage-http-harness.mts'
import { blockExternal } from './support/identity-web-support.mts'
import { login } from './support/qa-ica-browser.mts'
import { button, matrix, panel, startLive } from './qa-budget-review-support.mts'

type Live = Awaited<ReturnType<typeof startLive>>
let live: Live
test.use({ trace: 'off' })
test.beforeAll(async () => {
  live = await startLive()
})
test.afterAll(async () => {
  try {
    await live?.web.stop()
  } finally {
    await live?.h.close()
  }
})

async function seedQueue({ h, sc }: Live) {
  const u = usageClient(h)
  const ids: string[] = []
  for (let n = 1; n <= 201; n++) {
    const model = 'queue_frame_' + n
    const pending = await createPendingReview(h, u, sc, { model, taskKind: model, intentKey: model + '-01' })
    ids.unshift(pending.reviewId)
  }
  return ids
}

async function readPage(page: Page, action: string, ids: string[], number: number) {
  const response = page.waitForResponse((r) => new URL(r.url()).pathname.endsWith('/usage/reviews'))
  await button(page, action).click()
  const result = await response
  expect(result.status()).toBe(200)
  const body = (await result.json()) as { reviews: { reviewId: string }[]; nextCursor: string | null }
  expect(body.reviews.map((row) => row.reviewId)).toEqual(ids)
  await expect(panel(page)).toContainText('第 ' + number + ' 页')
  await expect(button(page, '查看详情')).toHaveCount(ids.length)
  return body.nextCursor
}

test('真实待核 201 笔按顺序翻页，最早一笔可查且没有处置', async ({ page }) => {
  const { origin, h, sc } = live
  const blocked: string[] = []
  await blockExternal(page, origin, blocked)
  const ids = await seedQueue(live)
  const oldest = ids[200]!
  const before = await reviewDetail(h, sc, oldest)
  await login(page, origin, sc.group.account.cookie)
  await page.goto(
    origin + '/workbench/admin?workspaceId=' + sc.group.workspaceId + '&workbench=ic&section=usage',
  )
  const cursors: (string | null)[] = []
  const writes: string[] = []
  page.on('request', (r) => {
    const url = new URL(r.url())
    if (url.pathname.endsWith('/usage/reviews')) cursors.push(url.searchParams.get('cursor'))
    if (url.pathname.includes('/usage/') && r.method() !== 'GET') writes.push(r.method())
  })
  const second = await readPage(page, '查看预算待核', ids.slice(0, 100), 1)
  const third = await readPage(page, '下一页', ids.slice(100, 200), 2)
  expect(await readPage(page, '下一页', [oldest], 3)).toBeNull()
  expect(second).toBeTruthy()
  expect(third).toBeTruthy()
  await expect(button(page, '下一页')).toHaveCount(0)
  await expect(panel(page)).toContainText('queue_frame_1 ·')
  await matrix(page, 'oldest')
  await button(page, '查看详情').click()
  await expect(panel(page)).toContainText('待核原因')
  await expect(panel(page)).toContainText('queue_frame_1 ·')
  expect(cursors).toEqual([null, second, third])
  expect(writes).toEqual([])
  expect((await reviewDetail(h, sc, oldest)).review).toEqual(before.review)
  expect(blocked).toEqual([])
})
