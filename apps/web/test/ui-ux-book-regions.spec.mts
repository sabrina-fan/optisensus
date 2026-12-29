import { buildPdfFixture } from '../../api/test/support/book-pdf-fixture.mts'
import { expect, test, type Page } from '@playwright/test'
import { STUDIO_SCRIPT } from '../../api/test/support/book-studio-fixture.mts'
import { openStudio, startStudioWebServices, uploadPdf } from './support/cy-011-book-studio-flow.mts'
import { blockExternal } from './support/identity-web-support.mts'
import { screenSizes } from './support/ui-ux-block-sizes.mts'

test.use({ actionTimeout: 10000 })

async function inspect(page: Page, section: string) {
  for await (const { width, colorScheme } of screenSizes(page)) {
    await page.evaluate(() => window.scrollTo(0, 0))
    await page.screenshot({
      path: test.info().outputPath(section + '-' + width + '-' + colorScheme + '.png'),
      animations: 'disabled',
    })
    expect.soft(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(width)
    const shelf = page.getByTestId('book-studio-shelf-panel')
    expect.soft(await shelf.evaluate((el) => el.scrollWidth - el.clientWidth)).toBeLessThanOrEqual(1)
  }
}

test('图书长书名与改稿选区跨宽度保留，保存后原稿重开', async ({ page }) => {
  const s = await startStudioWebServices()
  const blocked: string[] = []
  try {
    await blockExternal(page, new URL(s.webBase).origin, blocked, s.allowedOrigins)
    await openStudio(page, s)
    const by = (id: string) => page.getByTestId('book-studio-' + id)
    const title = '沿海城市的四季与镜头笔记 ' + 'Seaside2026Edition'.repeat(3)
    await by('pdf-input').setInputFiles({
      name: title + '.pdf',
      mimeType: 'application/pdf',
      buffer: buildPdfFixture({ title }),
    })
    await expect(by('book-title')).toHaveText(title)
    await page.getByRole('button', { name: /打开图书 沿海城市/ }).press('Enter')
    await expect(by('book')).toBeFocused()
    await inspect(page, 'long')
    await uploadPdf(page)
    await by('generate-ideas').press('Enter')
    await by('select-idea').first().press('Enter')
    const script = by('script-input')
    await expect(script).toBeFocused()
    await script.fill(STUDIO_SCRIPT)
    await script.evaluate((el: HTMLTextAreaElement) => el.setSelectionRange(2, 9))
    await inspect(page, 'writing')
    await expect(script).toBeFocused()
    expect(await script.evaluate((el: HTMLTextAreaElement) => [el.selectionStart, el.selectionEnd])).toEqual([
      2, 9,
    ])
    const draft = by('draft')
    const id = await draft.getAttribute('data-draft-id')
    if (!id) throw new Error('未取得当前草稿编号')
    await by('save-draft').press('Enter')
    await expect(draft).toHaveAttribute('data-revision', '1')
    await page.reload()
    await expect(draft).toHaveAttribute('data-draft-id', id)
    await expect(script).toHaveValue(STUDIO_SCRIPT)
    expect(blocked).toEqual([])
  } finally {
    await s.close()
  }
})
