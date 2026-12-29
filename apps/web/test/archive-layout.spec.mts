import { expect, test, type Locator, type Page } from '@playwright/test'
import { startWebServices } from './support/identity-web-services.mts'
import { blockExternal } from './support/identity-web-support.mts'
import { loginBrowserAccount } from './support/permissions-web-browser.mts'
import { prepareWebPermissions } from './support/permissions-web-setup.mts'
import { openIcCanvasTool, openCyDraftPanel } from './support/panel-navigation.mts'

async function resizePanel(page: Page, panel: Locator) {
  for (const width of [390, 820, 1440]) {
    await page.setViewportSize({ width, height: 900 })
    await expect(panel).toBeVisible()
    expect(await panel.evaluate((el) => el.scrollWidth - el.clientWidth)).toBeLessThanOrEqual(1)
  }
}

test('UI-UX-ALL 素材编辑与归档输入在调整宽度时保留，取消后焦点回到编辑', async ({ page }) => {
  const services = await startWebServices()
  try {
    const { webBase, apiBase, blocked } = services
    const data = await prepareWebPermissions(apiBase)
    const workspace = data.workspaces.multi
    await blockExternal(page, webBase, blocked)
    await loginBrowserAccount(page, webBase, data.accounts.multi.email)
    await page.emulateMedia({ reducedMotion: 'reduce' })
    await openIcCanvasTool(page, webBase, workspace, '我的素材')
    await expect(page.getByTestId('personal-assets-list')).toHaveAttribute('data-loading', 'false')
    const create = page.getByTestId('personal-create-toggle')
    await expect(page.getByTestId('personal-create-title')).toBeHidden()
    await expect(page.getByTestId('personal-search-input')).toBeVisible()
    await expect(page.getByTestId('personal-category-filter')).toBeHidden()
    await create.press('Enter')
    await page.getByTestId('personal-create-title').fill('海边')
    await page.getByTestId('personal-create-content').fill('海浪拍岸')
    await page.getByTestId('personal-create-submit').click()
    await expect(create).toBeFocused()
    const edit = page.getByTestId('personal-asset-edit')
    await edit.press('Enter')
    const title = page.getByTestId('personal-edit-title')
    await expect(title).toBeFocused()
    await title.fill('未保存标题')
    await resizePanel(page, page.getByTestId('personal-assets-panel'))
    await expect(title).toHaveValue('未保存标题')
    await page.getByTestId('personal-edit-cancel').press('Enter')
    await expect(edit).toBeFocused()
    await expect(page.getByTestId('personal-asset-title')).toHaveText('海边')

    await edit.press('Enter')
    await title.fill('海边晨光')
    await page.getByTestId('personal-edit-save').press('Enter')
    await expect(edit).toBeFocused()
    await expect(page.getByTestId('personal-asset-title')).toHaveText('海边晨光')
    await page.getByTestId('personal-asset-insert').click()
    await expect(page.getByTestId('board-node')).toHaveCount(1)
    await page.getByTestId('board').press('Control+z')
    await expect(page.getByTestId('board-node')).toHaveCount(0)
    await openIcCanvasTool(page, webBase, workspace, '交付归档')
    const key = page.getByTestId('delivery-key-input')
    await key.fill('seaside-01')
    await resizePanel(page, page.getByTestId('delivery-panel'))
    await expect(key).toHaveValue('seaside-01')

    await openCyDraftPanel(page, webBase, workspace, data.projects.multiCy.id)
    const text = page.getByTestId('draft-text')
    await text.fill('第一镜，海边')
    await resizePanel(page, page.getByTestId('draft-panel'))
    await expect(text).toHaveValue('第一镜，海边')
    expect(blocked).toEqual([])
  } finally {
    await services.close()
  }
})
