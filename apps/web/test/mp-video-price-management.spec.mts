import { expect, test, type Page } from '@playwright/test'
import { blockExternal } from './support/identity-web-support.mts'
import { startModelWebServices } from './support/sh-004-models-web-services.mts'

async function capture(page: Page) {
  const table = page.getByRole('table')
  for (const width of [390, 820, 1440]) {
    await page.setViewportSize({ width, height: 960 })
    await page.evaluate(() => window.scrollTo(0, 0))
    for (const colorScheme of ['dark', 'light'] as const) {
      await page.emulateMedia({ colorScheme, reducedMotion: 'reduce' })
      await expect(page.locator('html')).toHaveAttribute('data-theme', colorScheme)
      await expect(table).toBeInViewport()
      const form = page.getByRole('region', { name: '估价表单' })
      await expect(form).toBeVisible()
      if (width === 1440)
        expect
          .soft(await form.evaluate((el) => el.getBoundingClientRect().left))
          .toBeGreaterThanOrEqual(await table.evaluate((el) => el.getBoundingClientRect().right))
      else
        expect(await form.evaluate((el) => el.getBoundingClientRect().top)).toBeGreaterThanOrEqual(
          await table.evaluate((el) => el.getBoundingClientRect().bottom),
        )
      await expect(page.getByLabel('单价（元）')).toHaveValue('0.32')
      expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(width)
      expect(await table.evaluate((el) => el.scrollWidth <= el.clientWidth)).toBe(true)
      await page.screenshot({
        path: test.info().outputPath('prices-' + width + '-' + colorScheme + '.png'),
        fullPage: true,
      })
    }
  }
}

async function editByKeyboard(page: Page) {
  const row = page.getByRole('row').filter({ hasText: 'estimate-coast' })
  const update = row.getByRole('button', { name: '更新' })
  await update.press('Enter')
  await expect(page.getByLabel('计价单位')).toBeFocused()
  const amount = page.getByLabel('单价（元）')
  await amount.fill('0.32')
  await amount.press('Escape')
  await expect(update).toBeFocused({ timeout: 2000 })
  await expect(amount).toBeHidden()
  await update.press('Enter')
  await expect(page.getByLabel('计价单位')).toBeFocused()
  await expect(amount).toHaveValue('0.32')
  await capture(page)
  await page.getByRole('button', { name: '取消' }).click()
  await expect(update).toBeFocused()
  await page.setViewportSize({ width: 390, height: 960 })
  const stop = row.getByRole('button', { name: '停用' })
  await stop.press('Enter')
  await expect(page.getByLabel('价格版本')).toBeFocused()
  await expect(amount).toHaveValue('0.180000')
  await expect(amount).not.toBeEditable()
  await page.getByRole('button', { name: '取消' }).press('Enter')
  await expect(stop).toBeFocused()
  const shortcut = page.getByRole('button', { name: '前往估价表单' })
  await expect(shortcut).toBeVisible({ timeout: 1500 })
  await shortcut.press('Enter')
  await expect(page.getByLabel('规格')).toBeFocused()
}

test('视频估价直达，冲突保留草稿，收起与重开不重新核价或写入', async ({ page }) => {
  const s = await startModelWebServices()
  try {
    const blocked: string[] = []
    await blockExternal(page, s.webBase, blocked)
    const i = s.adminCookie.indexOf('=')
    await page
      .context()
      .addCookies([{ url: s.webBase, name: s.adminCookie.slice(0, i), value: s.adminCookie.slice(i + 1) }])
    const requests = () =>
      s.simulator.requests.filter((r) => r.path.startsWith('/v1/models/cost/prices')).map((r) => r.method)
    await page.setViewportSize({ width: 390, height: 960 })
    await page.goto(s.webBase + '/admin/prices?profileKey=video-main')
    await expect(page.getByLabel('档案标识')).toHaveValue('video-main')
    await expect(page.getByText(/供应商报价优先，含零元.*费用未知/)).toBeVisible()
    const provider = page.getByRole('row').filter({ hasText: 'provider-1' })
    await expect(provider).toContainText('¥0.000000')
    await expect(provider.getByRole('button')).toHaveCount(0)
    expect(requests()).toEqual(['GET'])
    const version = page.getByLabel('价格版本')
    const publish = page.getByRole('button', { name: '发布估价' })
    await page.getByLabel('单价（元）').fill('0.18')
    await page.getByLabel('每份单位数').fill('2')
    await version.fill('provider-1')
    await publish.click()
    await expect(page.locator('form').getByRole('alert')).toContainText('冲突')
    await expect(version).toHaveValue('provider-1')
    await expect(page.getByLabel('单价（元）')).toHaveValue('0.18')
    await version.fill('estimate-coast')
    await publish.click()
    await expect(page.getByRole('table')).toContainText('estimate-coast')
    expect(requests()).toEqual(['GET', 'POST', 'POST', 'GET'])
    const count = s.simulator.requests.length
    await editByKeyboard(page)
    expect(s.simulator.requests).toHaveLength(count)
    expect(blocked).toEqual([])
  } finally {
    await s.close()
  }
})
