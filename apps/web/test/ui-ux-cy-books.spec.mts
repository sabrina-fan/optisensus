import { startAnimationWebServices } from './support/animation-web-services.mts'
import { openAnimation, createSnapshotOne, renderPreview } from './support/cy-003-animation-flow.mts'
import { expect, test, type Page } from '@playwright/test'
import { corruptPdf } from '../../api/test/support/book-pdf-fixture.mts'
import { blockExternal } from './support/identity-web-support.mts'
import {
  openStudio,
  startStudioWebServices,
  uploadAudio,
  uploadPdf,
} from './support/cy-011-book-studio-flow.mts'
import { STUDIO_SCRIPT } from '../../api/test/support/book-studio-fixture.mts'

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

async function editDraft(page: Page) {
  const by = (id: string) => page.getByTestId(id)
  await by('book-studio-generate-ideas').click()
  const pick = by('book-studio-select-idea').first()
  await pick.press('Enter')
  await expect(by('book-studio-draft')).toBeVisible()
  await expect.soft(by('book-studio-script-input')).toBeFocused({ timeout: 1500 })
  await by('book-studio-script-input').fill(STUDIO_SCRIPT)
  await by('book-studio-category-select').selectOption('mixed')
  await by('book-studio-save-draft').click()
  await expect(by('book-studio-draft')).toHaveAttribute('data-revision', '1')
  await uploadAudio(page)
  await expect(by('book-studio-draft')).toHaveAttribute('data-revision', '2')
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
    await editDraft(page)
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

test('CY-003 素材和快照渲染在首屏，编辑下一版时保留可播放预览', async ({ page }) => {
  const s = await startAnimationWebServices()
  const blocked: string[] = []
  try {
    await blockExternal(page, new URL(s.webBase).origin, blocked, [new URL(s.platform.url).origin])
    await openAnimation(page, s)
    const by = (id: string) => page.getByTestId('animation-' + id)
    const image = page.getByRole('figure', { name: '输入素材预览' }).locator('img')
    await expect(image).toBeVisible()
    await capture(page, 'source')
    await expect.soft(image).toBeInViewport({ ratio: 0.9, timeout: 1000 })
    await expect.soft(by('create-snapshot')).toBeInViewport({ timeout: 1000 })
    const { digest } = await createSnapshotOne(page, s)
    await expect(image).toBeVisible()
    await capture(page, 'snapshot')
    const sha = await renderPreview(page)
    await capture(page, 'preview')
    await expect.soft(by('preview-video')).toBeInViewport({ ratio: 0.8, timeout: 1000 })
    await by('frames').fill('4')
    await expect(by('output-summary')).toContainText('4 帧')
    await expect(by('snapshot-detail')).toHaveAttribute('data-snapshot-digest', digest)
    await expect(by('snapshot-timeline')).toContainText('2 帧')
    await expect(by('snapshot-item')).toHaveCount(1)
    await capture(page, 'edit')
    await page.getByRole('button', { name: '折叠快照与渲染' }).press('Enter')
    await expect(by('snapshot-panel')).toBeHidden()
    await expect(by('preview-video')).toBeVisible()
    await page.getByRole('button', { name: '展开快照与渲染' }).press('Enter')
    await expect(by('frames')).toHaveValue('4')
    await page.route(
      '**/animations/recipes',
      (route) => route.fulfill({ status: 503, json: { message: '配方暂不可用' } }),
      { times: 1 },
    )
    await by('refresh').click()
    await expect(by('error')).toBeVisible()
    await expect(by('preview-video')).toHaveAttribute('data-output-sha256', sha)
    await capture(page, 'refresh-error')
    await by('refresh').press('Enter')
    await expect(by('notice')).toContainText('已刷新')
    await expect(by('error')).toHaveCount(0)
    await expect(by('frames')).toHaveValue('4')
    await expect(by('snapshot-detail')).toHaveAttribute('data-snapshot-digest', digest)
    await expect(by('preview-video')).toHaveAttribute('data-output-sha256', sha)
    expect(blocked).toEqual([])
  } finally {
    await s.close()
  }
})
