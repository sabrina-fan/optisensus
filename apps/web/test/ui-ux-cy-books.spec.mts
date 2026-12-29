import { expect, test, type Page } from '@playwright/test'
import { corruptPdf } from '../../api/test/support/book-pdf-fixture.mts'
import { blockExternal } from './support/identity-web-support.mts'
import { openStudio, startStudioWebServices, uploadPdf } from './support/cy-011-book-studio-flow.mts'
import { prepareDraft } from './support/cy-015-book-studio-batch-flow.mts'

async function capture(page: Page, name: string, anchor?: string) {
  for (const width of [390, 768, 1440]) {
    await page.setViewportSize({ width, height: width === 390 ? 844 : 960 })
    for (const colorScheme of ['dark', 'light'] as const) {
      await page.emulateMedia({
        colorScheme,
        reducedMotion: colorScheme === 'dark' ? 'reduce' : 'no-preference',
      })
      await expect(page.locator('html')).toHaveAttribute('data-theme', colorScheme)
      if (anchor) await page.getByTestId(anchor).evaluate((node) => node.scrollIntoView({ block: 'start' }))
      else await page.evaluate(() => window.scrollTo(0, 0))
      await page.screenshot({
        path: test.info().outputPath(name + '-' + width + '-' + colorScheme + '.png'),
        animations: 'disabled',
      })
      expect
        .soft(await page.evaluate(() => document.documentElement.scrollWidth - innerWidth), name + width)
        .toBe(0)
    }
  }
}

test('CY-011/012/015 从选书到改稿、选款和批量，损坏文件不替换当前书稿', async ({ page }) => {
  const s = await startStudioWebServices()
  const blocked: string[] = []
  try {
    await blockExternal(page, new URL(s.webBase).origin, blocked, s.allowedOrigins)
    await openStudio(page, s)
    const by = (id: string) => page.getByTestId(id)
    await expect(by('book-studio-empty')).toBeVisible()
    await capture(page, 'empty')
    await uploadPdf(page)
    await capture(page, 'shelf')
    await expect.soft(by('book-studio-generate-ideas')).toBeInViewport({ timeout: 1000 })
    await prepareDraft(page)
    await capture(page, 'draft')
    const script = by('book-studio-script-input')
    await expect.soft(script).toBeInViewport({ timeout: 1000 })
    const text = await script.inputValue()
    await by('book-studio-pdf-input').setInputFiles({
      name: '损坏.pdf',
      mimeType: 'application/pdf',
      buffer: corruptPdf(),
    })
    await expect(by('book-studio-error')).toContainText('损坏')
    await expect(script).toHaveValue(text)
    await capture(page, 'recovery')
    const pages = page.getByText('书页摘录', { exact: true })
    await pages.press('Enter')
    await expect(by('book-studio-page').first()).toBeVisible()
    await pages.press('Enter')
    await expect(pages).toBeFocused()
    await expect(by('book-studio-page').first()).toBeHidden()
    await by('book-studio-lock').click()
    await expect(by('book-studio-locked-summary')).toBeVisible()
    await by('book-studio-generate-layouts').click()
    await expect(by('book-studio-layout')).toHaveCount(3)
    await by('book-studio-choose-layout').nth(1).press('Enter')
    await expect(by('book-studio-final')).toBeDisabled()
    await capture(page, 'layouts', 'book-studio-layout-panel')
    await by('creation-mode-pick').click()
    const option = by('creation-style-STY-02').locator('input')
    await option.check()
    await capture(page, 'choice', 'book-studio-creation-panel')
    await by('creation-batch-add').click()
    await expect(by('creation-batch-item')).toHaveCount(1)
    await capture(page, 'batch', 'creation-batch')
    await by('creation-batch-remove').click()
    await expect(by('creation-batch-item')).toHaveCount(0)
    await expect(script).toHaveValue(text)
    expect(blocked).toEqual([])
  } finally {
    await s.close()
  }
})
