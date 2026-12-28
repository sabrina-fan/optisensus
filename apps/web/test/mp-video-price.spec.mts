import { expect, test } from '@playwright/test'
import { blockExternal } from './support/identity-web-support.mts'
import { openModelSettingsDirect } from './support/sh-004-models-web-flow.mts'
import { startModelWebServices } from './support/sh-004-models-web-services.mts'
test('MP-VIDEO-PRICE 平台管理入口发布、更新与停用视频估价', async ({ page }) => {
  const services = await startModelWebServices()
  try {
    const blocked: string[] = []
    await blockExternal(page, services.webBase, blocked)
    await page.goto(services.webBase + '/admin/prices')
    await expect(page).toHaveURL(/\/login$/u)
    for (const cookie of [services.memberCookie, services.ownerCookie, services.adminCookie]) {
      const split = cookie.indexOf('=')
      await page
        .context()
        .addCookies([{ url: services.webBase, name: cookie.slice(0, split), value: cookie.slice(split + 1) }])
      await page.goto(services.webBase + '/admin/roles')
      const link = page.getByRole('link', { name: '视频估价' })
      if (cookie !== services.adminCookie) {
        await expect(link).toHaveCount(0)
        await openModelSettingsDirect(
          page,
          services,
          'ic',
          cookie === services.ownerCookie ? 'admin' : 'member',
        )
        await expect(link).toHaveCount(0)
        await page.goto(services.webBase + '/admin/prices?profileKey=video-main')
        await expect(page.getByRole('button', { name: '发布估价' })).toHaveCount(0)
        continue
      }
      await link.click()
    }
    await page.getByLabel('档案标识').fill('video-main')
    await page.getByRole('button', { name: '查询价格' }).click()
    const provider = page.getByRole('row').filter({ hasText: 'provider-1' })
    await expect(provider).toContainText('¥0.000000')
    await expect(provider.getByRole('button')).toHaveCount(0)
    await page.getByLabel('单价（元）').fill('0.18')
    await page.getByLabel('价格版本').fill('estimate-1')
    await page.getByRole('button', { name: '发布估价' }).click()
    await expect(page.getByRole('table')).toContainText('estimate-1')
    await page.getByRole('button', { name: '更新' }).first().click()
    await page.getByLabel('价格版本').fill('estimate-2')
    await page.getByLabel('单价（元）').fill('0.25')
    await page.getByRole('button', { name: '发布估价' }).click()
    await expect(page.getByRole('table')).toContainText('estimate-2')
    await page.getByRole('button', { name: '停用', exact: true }).first().click()
    await page.getByLabel('价格版本').fill('estimate-off')
    await page.getByRole('button', { name: '确认停用' }).click()
    await expect(page.getByRole('table')).toContainText('estimate-off')
    await expect(page.getByRole('table')).toContainText('已停用')
    await page.reload()
    await expect(page.getByRole('row')).toHaveCount(5)
    await expect(page.getByRole('table')).toContainText('0.250000')
    await expect(page.getByRole('table')).toContainText('0.180000')
    expect(blocked).toEqual([])
    await page.screenshot({ path: '../../.cache/mp-video-price-ui/prices.png', fullPage: true })
  } finally {
    await services.close()
  }
})
