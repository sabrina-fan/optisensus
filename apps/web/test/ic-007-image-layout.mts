import { expect, test, type Page } from '@playwright/test'

export async function inspectImageLayout(page: Page) {
  await checkReferenceFocus(page)
  const area = page.getByTestId('image-creation-workbench')
  const tools = page.getByRole('region', { name: '图片生成工具' })
  const results = page.getByRole('region', { name: '生成结果与历史' })
  const refs = page.getByRole('region', { name: '参考素材' })
  for (const colorScheme of ['light', 'dark'] as const) {
    await page.emulateMedia({ colorScheme, reducedMotion: 'reduce' })
    await expect(page.locator('html')).toHaveAttribute('data-theme', colorScheme)
    for (const width of [390, 820, 1440]) {
      await page.setViewportSize({ width, height: 900 })
      await expect(refs).toBeVisible()
      const a = (await tools.boundingBox())!
      const b = (await results.boundingBox())!
      const c = (await refs.boundingBox())!
      if (width === 1440) {
        expect(a.x + a.width).toBeLessThanOrEqual(b.x)
        expect(b.x + b.width).toBeLessThanOrEqual(c.x)
      } else {
        expect(a.y + a.height).toBeLessThanOrEqual(b.y)
        expect(b.y + b.height).toBeLessThanOrEqual(c.y)
      }
      expect(await area.evaluate((el) => el.scrollWidth - el.clientWidth)).toBeLessThanOrEqual(1)
      await area.screenshot({ path: test.info().outputPath('image-' + colorScheme + '-' + width + '.png') })
    }
  }
}

async function checkReferenceFocus(page: Page) {
  const prompt = page.getByTestId('image-prompt-input')
  const draft = await prompt.inputValue()
  const requests: string[] = []
  page.on('request', (request) => {
    if (request.url().includes('/api/')) requests.push(request.url())
  })
  await page.setViewportSize({ width: 390, height: 844 })
  const toggle = page.getByRole('button', { name: '参考素材', exact: true })
  await expect(toggle).toHaveAttribute('aria-expanded', 'true')
  await page.getByTestId('image-asset-option').first().press('Escape')
  await expect(toggle).toBeFocused()
  await expect(toggle).toHaveAttribute('aria-expanded', 'false')
  await page.getByRole('link', { name: /参考图 ·/ }).press('Enter')
  await expect(page.locator('#references')).toBeFocused()
  await expect(page.getByTestId('image-reference-item')).toHaveCount(2)
  await prompt.focus()
  await page.setViewportSize({ width: 1440, height: 900 })
  await expect(toggle).toBeHidden()
  await expect(prompt).toBeFocused()
  await expect(prompt).toHaveValue(draft)
  expect(requests).toEqual([])
}
