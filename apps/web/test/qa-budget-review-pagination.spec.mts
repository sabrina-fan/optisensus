import { test, expect, type Page, type Response } from '@playwright/test'
import { reviewDetail } from '../../api/test/support/budget-review-http-fixtures.mts'
import { seedReviewPage } from '../../api/test/support/budget-review-http-pages.mts'
import { blockExternal } from './support/identity-web-support.mts'
import { login } from './support/qa-ica-browser.mts'
import { resolve } from 'node:path'
import { button, evidence, matrix, panel, startLive } from './qa-budget-review-support.mts'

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

const counts = { accounts: 1, reservations: 201, ledgerEntries: 402 }
const kinds = ['accounts', 'reservations', 'ledgerEntries'] as const
type Summary = Record<(typeof kinds)[number], { id: string }[]> & {
  counts: typeof counts
  nextCursor: string | null
}
const isSummary = (r: Response) => new URL(r.url()).pathname.endsWith('/usage/summary')

async function readSummary(r: Response, cursor: string | null) {
  expect(r.status()).toBe(200)
  const url = new URL(r.url())
  expect(url.searchParams.get('pageSize')).toBe(cursor ? '20' : null)
  expect(url.searchParams.get('cursor')).toBe(cursor)
  const bytes = (await r.body()).length
  expect(bytes).toBeLessThan(256 * 1024)
  const data = (await r.json()) as Summary
  expect(data.counts).toEqual(counts)
  expect(data).toMatchObject({
    totalsByUnit: [
      {
        unit: 'compute_ms',
        feeCurrency: null,
        limitAmount: '500',
        reservedAmount: '201',
        settledAmount: '0',
        reversedAmount: '0',
        availableAmount: '299',
      },
    ],
  })
  for (const key of kinds) expect(data[key].length).toBeLessThanOrEqual(20)
  return { data, bytes }
}

async function allSummaryPages(page: Page, first: Response) {
  const sizes: number[] = []
  const ids = {
    accounts: new Set<string>(),
    reservations: new Set<string>(),
    ledgerEntries: new Set<string>(),
  }
  let response = first
  let cursor: string | null = null
  for (let n = 1; n <= 21; n++) {
    const { data, bytes } = await readSummary(response, cursor)
    sizes.push(bytes)
    for (const key of kinds) {
      for (const item of data[key]) ids[key].add(item.id)
      expect(ids[key].size).toBe(Math.min(n * 20, counts[key]))
    }
    await expect(page.getByTestId('admin-usage-ledger-row')).toHaveCount(ids.ledgerEntries.size)
    await expect(page.getByTestId('admin-usage-reservation-row')).toHaveCount(ids.reservations.size)
    await expect(page.getByTestId('admin-usage-account-row')).toHaveCount(1)
    await expect(page.getByTestId('admin-usage-counts')).toHaveText('预算账户 1 · 预占 201 · 账本 402')
    await expect(page.getByTestId('admin-usage-available')).toHaveText('299')
    cursor = data.nextCursor
    if (n === 21) break
    expect(cursor).toBeTruthy()
    const pending = page.waitForResponse(isSummary, { timeout: 15000 })
    await button(page, '加载更多明细').click()
    response = await pending
  }
  expect(cursor).toBeNull()
  await expect(button(page, '加载更多明细')).toHaveCount(0)
  await page.getByTestId('admin-usage-ledger-row').last().scrollIntoViewIfNeeded()
  await page.screenshot({ path: resolve(evidence, 'summary-last.png'), animations: 'disabled' })
  console.log('summary bytes', JSON.stringify(sizes), 'unique counts', JSON.stringify(counts))
}

async function readPage(page: Page, action: string, ids: string[], number: number, stamps: string[]) {
  const response = page.waitForResponse((r) => new URL(r.url()).pathname.endsWith('/usage/reviews'))
  await button(page, action).click()
  const result = await response
  expect(result.status()).toBe(200)
  const body = (await result.json()) as {
    reviews: { reviewId: string; updatedAt: string }[]
    nextCursor: string | null
  }
  stamps.push(...body.reviews.map((row) => row.updatedAt))
  console.log('reviews page', number, 'rows', body.reviews.length, 'bytes', (await result.body()).length)
  expect(body.reviews.map((row) => row.reviewId)).toEqual(ids)
  await expect(panel(page)).toContainText('第 ' + number + ' 页')
  await expect(button(page, '查看详情')).toHaveCount(ids.length)
  return body.nextCursor
}

test('真实待核 201 笔按顺序翻页，最早一笔可查且没有处置', async ({ page }) => {
  const { origin, h, sc } = live
  const blocked: string[] = []
  await blockExternal(page, origin, blocked)
  const ids = await seedReviewPage(h, sc, 'queue_frame_1')
  expect(new Set(ids).size).toBe(201)
  const stamps: string[] = []
  const oldest = ids[200]!
  const before = await reviewDetail(h, sc, oldest)
  await login(page, origin, sc.group.account.cookie)
  let reads = 0
  const cursors: (string | null)[] = []
  const writes: string[] = []
  page.on('request', (r) => {
    const url = new URL(r.url())
    if (url.pathname.endsWith('/usage/summary')) reads++
    if (url.pathname.endsWith('/usage/reviews')) cursors.push(url.searchParams.get('cursor'))
    if (url.pathname.includes('/usage/') && r.method() !== 'GET') writes.push(r.method())
  })
  const initial = page.waitForResponse(isSummary, { timeout: 20000 })
  await page.goto(
    origin + '/workbench/admin?workspaceId=' + sc.group.workspaceId + '&workbench=ic&section=usage',
  )
  const first = await initial
  await expect(button(page, '查看预算待核')).toBeVisible()
  expect(reads).toBe(1)
  const second = await readPage(page, '查看预算待核', ids.slice(0, 100), 1, stamps)
  const third = await readPage(page, '下一页', ids.slice(100, 200), 2, stamps)
  expect(await readPage(page, '下一页', [oldest], 3, stamps)).toBeNull()
  expect(new Set(stamps.slice(0, 200)).size).toBe(1)
  expect(Date.parse(stamps[0]!) - Date.parse(stamps[200]!)).toBe(1)
  expect(second).toBeTruthy()
  expect(third).toBeTruthy()
  await expect(button(page, '下一页')).toHaveCount(0)
  await expect(panel(page)).toContainText('queue_frame_1 ·')
  await matrix(page, 'oldest')
  await button(page, '查看详情').click()
  await expect(panel(page)).toContainText('待核原因')
  await expect(panel(page)).toContainText('queue_frame_1 ·')
  await expect(panel(page)).toContainText('queue-page-0')
  await panel(page).screenshot({ path: resolve(evidence, 'oldest-detail.png'), animations: 'disabled' })
  await allSummaryPages(page, first)
  expect(reads).toBe(21)
  expect(cursors).toEqual([null, second, third])
  expect(writes).toEqual([])
  expect((await reviewDetail(h, sc, oldest)).review).toEqual(before.review)
  expect(blocked).toEqual([])
})
