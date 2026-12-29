import type { StudioBookDetail } from '../lib/book-studio-client.ts'
import { readFile } from 'node:fs/promises'
import { expect, test as base, type Page } from '@playwright/test'
import {
  openStudio,
  startStudioWebServices,
  uploadPdf,
  type StudioWebServices,
} from './support/cy-011-book-studio-flow.mts'
import { prepareDraft } from './support/cy-015-book-studio-batch-flow.mts'
import { blockExternal } from './support/identity-web-support.mts'
import { createSessionAccount, revokeEntitlement } from './support/permissions-web-api.mts'

const test = base.extend<{ studio: { s: StudioWebServices; downloads: string[] } }>({
  studio: async ({ page }, use) => {
    const s = await startStudioWebServices()
    try {
      const blocked: string[] = [],
        downloads: string[] = []
      await blockExternal(page, s.webBase, blocked, s.allowedOrigins)
      await prepare(page, s)
      page.on('download', (file) => downloads.push(file.suggestedFilename()))
      await use({ s, downloads })
      expect(blocked).toEqual([])
    } finally {
      await s.close()
    }
  },
})

test.use({ trace: 'off', actionTimeout: 12000 })
type Kind = 'srt' | 'project'
const detail = /\/workbenches\/cy\/books\/[^/?]+$/u
const link = (page: Page, kind: Kind) => page.getByTestId('book-studio-' + kind + '-link')
const alertFor = (page: Page, kind: Kind) =>
  page.getByRole('alert').filter({ hasText: kind === 'srt' ? '字幕下载失败' : '工程下载失败' })

async function prepare(page: Page, s: StudioWebServices) {
  await openStudio(page, s)
  await uploadPdf(page)
  await prepareDraft(page)
  await page.getByTestId('book-studio-one-click').click()
  await expect(page.getByTestId('book-studio-export')).toHaveCount(1, { timeout: 90000 })
  await page.reload()
  await expect(link(page, 'srt')).toBeVisible()
}

async function invalidateLink(page: Page, s: StudioWebServices, kind: Kind) {
  const original = await link(page, kind).getAttribute('href')
  if (!original || !s.allowedOrigins.includes(new URL(original).origin)) throw new Error('缺少本机附件授权')
  const response = await page.request.get(original, { maxRedirects: 0 })
  expect(response.status()).toBe(200)
  const grant = new URL(original).pathname.split('/').at(-1)
  if (!grant) throw new Error('无授权编号')
  s.platform.revokeGrant(grant)
  expect((await page.request.get(original, { maxRedirects: 0 })).status()).toBe(403)
  return response.body()
}

async function verifyRetry(page: Page, kind: Kind, source: Buffer) {
  const target = link(page, kind)
  const name = await target.getAttribute('download')
  const reads: string[] = []
  page.on('request', (r) => {
    if (detail.test(r.url())) reads.push(r.method())
  })
  const [download] = await Promise.all([
    page.waitForEvent('download', { timeout: 12000 }),
    target.evaluate((node) => {
      if (!(node instanceof HTMLAnchorElement)) throw new Error('附件应保留下载链接')
      node.click()
      node.click()
    }),
  ])
  expect(download.suggestedFilename()).toBe(name)
  expect((await readFile(await download.path())).equals(source)).toBe(true)
  await expect(alertFor(page, kind)).toHaveCount(0)
  expect(reads).toEqual(['GET'])
}

async function rejectReplacement(page: Page, kind: Kind) {
  await page.route(
    detail,
    async (route) => {
      const response = await route.fetch()
      const json = (await response.json()) as { book: StudioBookDetail }
      const item = json.book.drafts[0]?.exports[0]
      if (!item) throw new Error('测试成片缺失')
      const field = kind === 'srt' ? 'srtVersionId' : 'zipVersionId'
      item[field] += '-other'
      await route.fulfill({ response, json })
    },
    { times: 1 },
  )
  await link(page, kind).click()
  await expect(alertFor(page, kind)).toBeVisible()
}

async function denyAfterRevocation(page: Page, s: StudioWebServices) {
  const cookie = (await page.context().cookies(s.apiBase)).map((c) => c.name + '=' + c.value).join('; ')
  await revokeEntitlement(s.apiBase, cookie, s.workspaceId, 'cy')
  for (const kind of ['srt', 'project'] as const) {
    const [response] = await Promise.all([page.waitForResponse(detail), link(page, kind).click()])
    expect(response.status()).toBe(403)
    await expect(alertFor(page, kind)).toBeVisible()
  }
}

test('CY-016 旧附件链接失效后重取同版，拒绝替换与撤权，连点只交付一次', async ({ page, studio }) => {
  const { s, downloads } = studio
  for (const kind of ['srt', 'project'] as const) {
    const bytes = await invalidateLink(page, s, kind)
    const count = downloads.length
    await rejectReplacement(page, kind)
    expect(downloads).toHaveLength(count)
    await verifyRetry(page, kind, bytes)
  }
  s.platform.corruptNextRead('empty')
  await link(page, 'srt').click()
  await expect(alertFor(page, 'srt')).toBeVisible()
  expect(downloads).toHaveLength(2)
  await denyAfterRevocation(page, s)
  await page.screenshot({ path: test.info().outputPath('revoked.png') })
  expect(downloads).toHaveLength(2)
})

test('CY-016 附件回读期间切换账号不交付旧账号文件', async ({ page, studio }) => {
  const { s, downloads } = studio
  const other = await createSessionAccount(s.apiBase, 'cy-other@example.test', '另一个账号')
  await page.route(
    detail,
    async (route) => {
      const response = await route.fetch()
      expect(response.status()).toBe(200)
      const split = other.cookie.indexOf('=')
      await page.context().clearCookies()
      await page
        .context()
        .addCookies([
          { url: s.webBase, name: other.cookie.slice(0, split), value: other.cookie.slice(split + 1) },
        ])
      await route.fulfill({ response })
    },
    { times: 1 },
  )
  await link(page, 'project').click()
  await expect(alertFor(page, 'project')).toBeVisible()
  expect(downloads).toEqual([])
})
