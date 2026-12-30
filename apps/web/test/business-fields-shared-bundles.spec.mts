import { expect, test } from '@playwright/test'
import { setupBundlePanel } from './business-fields-shared-bundles-fixture.mts'

test('SH-002/006 复制共享预设，重命名保留提示词和参数，刷新后原件独立', async ({ page }) => {
  const { browse, button, writes, blocked } = await setupBundlePanel(page)
  await browse()
  await button('共享晨光').click()
  await button('复制到我的资料').click()
  const title = page.getByLabel('副本名称')
  await expect(title).toHaveValue('初始副本')
  await title.fill('  ')
  await expect(button('保存名称')).toBeDisabled()
  await title.fill('  个人清晨  ')
  await button('保存名称').evaluate((element: HTMLButtonElement) => {
    element.click()
    element.click()
  })
  await expect(button('个人清晨')).toBeVisible()
  await browse()
  await button('个人清晨').click()
  await expect(title).toHaveValue('个人清晨')
  await expect(page.getByText('低饱和晨雾')).toBeVisible()
  await button('共享晨光').click()
  await expect(page.getByRole('heading', { name: '共享晨光' })).toBeVisible()
  await expect(title).toHaveCount(0)
  expect(writes).toEqual([
    { requestId: expect.any(String) },
    { expectedRevision: 1, title: '个人清晨', payload: { prompt: '低饱和晨雾', strength: 0 } },
  ])
  expect(blocked).toEqual([])
})
