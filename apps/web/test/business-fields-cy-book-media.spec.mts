import { expect, test, type Page } from '@playwright/test'
import type { StudioDraft } from '../lib/book-studio-client.ts'
import { checkMediaGrant } from './business-fields-cy-grants.mts'
import {
  openStudio,
  startStudioWebServices,
  uploadPdf,
  verifyFilmPlaying,
} from './support/cy-011-book-studio-flow.mts'
import { prepareDraft } from './support/cy-015-book-studio-batch-flow.mts'
import { blockExternal } from './support/identity-web-support.mts'

type StudioServices = Awaited<ReturnType<typeof startStudioWebServices>>
type ByTestId = (id: string) => ReturnType<Page['getByTestId']>

async function verifyLayoutPreviews(
  page: Page,
  s: StudioServices,
  by: ByTestId,
  chosen: StudioDraft['layouts'][number],
) {
  const thumb = by('layout-preview').nth(1)
  await expect(thumb).toHaveAttribute('src', chosen.previewUrl!)
  await thumb.evaluate(async (node: HTMLImageElement) => node.decode())
  await by('choose-layout').nth(1).click()
  await page.setViewportSize({ width: 390, height: 844 })
  const quick = by('quick-preview').locator('img')
  await expect(quick).toHaveAttribute('src', chosen.previewUrl!)
  await quick.evaluate(async (node: HTMLImageElement) => node.decode())
  await quick.click({ timeout: 5000 })
  const large = by('layout-lightbox-image')
  await expect(large).toHaveAttribute('src', chosen.previewUrl!)
  await checkMediaGrant(large, s.platform, chosen.previewSha256)
  await page.keyboard.press('Escape')
  await page.setViewportSize({ width: 1180, height: 760 })
}

test('CY-011 排版缩略图、稿件预览与大图共用所选授权，打开成片复用播放器授权', async ({ page, context }) => {
  const s = await startStudioWebServices()
  try {
    const blocked: string[] = []
    await blockExternal(page, s.webBase, blocked, s.allowedOrigins)
    await openStudio(page, s)
    await uploadPdf(page)
    await prepareDraft(page)
    const by = (id: string) => page.getByTestId('book-studio-' + id)
    const writes: string[] = []
    page.on('request', (r) => {
      if (r.method() === 'POST' && r.url().includes('/drafts/'))
        writes.push(new URL(r.url()).pathname.split('/').at(-1)!)
    })
    await by('lock').click()
    const pending = page.waitForResponse(
      (r) => r.url().endsWith('/layouts') && r.request().method() === 'POST',
    )
    await by('generate-layouts').click()
    const { book } = (await (await pending).json()) as { book: { drafts: StudioDraft[] } }
    expect(book.drafts).toHaveLength(1)
    const layouts = book.drafts[0]!.layouts
    expect(layouts).toHaveLength(3)
    const chosen = layouts.find((layout) => layout.option === 1)!
    expect(chosen.previewUrl).toBeTruthy()
    await verifyLayoutPreviews(page, s, by, chosen)
    await by('approve').click()
    await expect(by('approved')).toHaveAttribute('data-option', '1')
    await by('final').click()
    const card = by('export')
    await expect(card).toHaveCount(1, { timeout: 90000 })
    await verifyFilmPlaying(card, '2', '1')
    const src = await by('film').getAttribute('src')
    await expect(by('film-link')).toHaveAttribute('href', src!)
    const popup = context.waitForEvent('page')
    await by('film-link').click()
    const tab = await popup
    await expect(tab).toHaveURL(src!)
    await checkMediaGrant(tab.locator('video'), s.platform, await card.getAttribute('data-sha256'))
    await tab.close()
    expect(writes).toEqual(['lock', 'layouts', 'approve', 'final'])
    expect(blocked).toEqual([])
  } finally {
    await s.close()
  }
})
