import { freeModelCost } from './support/studio-free-seed.mts'
import { prepareDraft } from './support/cy-015-book-studio-batch-flow.mts'
import { buildPdfFixture } from '../../api/test/support/book-pdf-fixture.mts'
import { expect, test, type Page } from '@playwright/test'
import { STUDIO_SCRIPT } from '../../api/test/support/book-studio-fixture.mts'
import {
  openStudio,
  startStudioWebServices,
  uploadPdf,
  type StudioWebStartOptions,
} from './support/cy-011-book-studio-flow.mts'
import { blockExternal } from './support/identity-web-support.mts'
import { screenSizes } from './support/ui-ux-block-sizes.mts'

test.use({ actionTimeout: 10000 })

async function withBook(page: Page, options: StudioWebStartOptions, check: () => Promise<void>) {
  const services = await startStudioWebServices(options)
  const blocked: string[] = []
  try {
    await blockExternal(page, new URL(services.webBase).origin, blocked, services.allowedOrigins)
    await openStudio(page, services)
    await check()
    expect(blocked).toEqual([])
  } finally {
    await services.close()
  }
}

async function inspect(page: Page, section: string, target?: import('@playwright/test').Locator) {
  const shelf = page.getByTestId('book-studio-shelf-panel')
  for await (const { width, colorScheme } of screenSizes(page)) {
    if (target) {
      await target.evaluate((el) => el.scrollIntoView({ block: 'center', behavior: 'instant' }))
      await expect(target).toBeFocused()
      await expect(target).toBeInViewport({ ratio: 1 })
      expect.soft(await target.evaluate((el) => el.getBoundingClientRect().height)).toBeGreaterThanOrEqual(42)
    } else {
      await page.evaluate(() => window.scrollTo(0, 0))
    }
    expect.soft(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(width)
    expect.soft(await shelf.evaluate((el) => el.scrollWidth - el.clientWidth)).toBeLessThanOrEqual(1)
    await page.screenshot({
      path: test.info().outputPath(section + '-' + width + '-' + colorScheme + '.png'),
      animations: 'disabled',
    })
  }
}

test('图书长书名与改稿选区跨宽度保留，保存后原稿重开', async ({ page }) => {
  await withBook(page, {}, async () => {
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
  })
})

test('自由创作待确认时展示模型和计费，键盘勾选后可聚焦执行且不会自动提交', async ({ page }) => {
  await withBook(page, { free: freeModelCost() }, async () => {
    await uploadPdf(page)
    await prepareDraft(page)
    const get = (id: string) => page.getByTestId('creation-' + id)
    await get('mode-free').press('Enter')
    await get('free-brief').fill('初春的晨光')
    await get('free-model').selectOption('free-default')
    await get('submit').press('Enter')
    await expect(get('pending-model')).toContainText('synthetic-book-free')
    await expect(get('pending-billing')).toContainText('定价规则 v1')
    const confirm = get('pending-confirm')
    await expect(confirm).toBeDisabled()
    await get('pending-confirm-checkbox').press('Space')
    await expect(confirm).toBeEnabled()
    await page.keyboard.press('Tab')
    await expect(confirm).toBeFocused()
    await inspect(page, 'confirm', confirm)
    await expect(get('run')).toHaveAttribute('data-status', 'awaiting-confirmation')
    await expect(page.getByTestId('book-studio-export')).toHaveCount(0)
  })
})
