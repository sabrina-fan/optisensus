import { expect, type Page, type TestInfo } from '@playwright/test'

export async function inspectBundleLayout(page: Page, info: TestInfo) {
  const records = page.getByRole('region', { name: '发布记录', exact: true })
  const result = page.getByRole('region', { name: '批次审核结果' })
  for (const width of [1440, 820, 390]) {
    await page.setViewportSize({ width, height: 900 })
    for (const colorScheme of ['light', 'dark'] as const) {
      await page.emulateMedia({ colorScheme, reducedMotion: 'reduce' })
      await expect(page.locator('html')).toHaveAttribute('data-theme', colorScheme)
      await expect(page.getByRole('columnheader', { name: '原因' })).toBeInViewport({ ratio: 1 })
      await expect(page.getByRole('button', { name: '退出登录', exact: true })).toBeVisible()
      await expect(records.getByRole('button', { name: '查看详情' })).toHaveCount(2)
      await expect(records.getByRole('button', { name: '刷新记录' })).toBeVisible()
      const report = await result.evaluate((el) => ({
        bottom: el.getBoundingClientRect().bottom,
        right: el.getBoundingClientRect().right,
      }))
      if (width === 1440)
        expect(await records.evaluate((el) => el.getBoundingClientRect().left)).toBeGreaterThanOrEqual(
          report.right,
        )
      else
        expect(await records.evaluate((el) => el.getBoundingClientRect().top)).toBeGreaterThanOrEqual(
          report.bottom,
        )
      await page.screenshot({ path: info.outputPath(width + '-' + colorScheme + '.png'), fullPage: true })
      expect.soft(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true)
    }
  }
}

export async function toggleRecords(page: Page) {
  const toggle = page.getByRole('button', { name: '发布记录', exact: true })
  const details = page.getByRole('button', { name: '查看详情' })
  const filter = page.getByLabel('审核去向')
  await filter.selectOption('held')
  await expect(details.first()).toBeVisible()
  await details.first().press('Escape')
  await expect(toggle).toBeFocused({ timeout: 1500 })
  await expect(toggle).toHaveAttribute('aria-expanded', 'false')
  await expect(details.first()).toBeHidden()
  await toggle.press('Enter')
  await expect(details.first()).toBeVisible()
  await expect(filter).toHaveValue('held')
  await expect(page.getByRole('table')).toContainText('portrait-2')
  await expect(page.getByRole('table')).not.toContainText('cache-3')
}
