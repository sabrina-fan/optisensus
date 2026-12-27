import { expect, test, type Page } from '@playwright/test'
import { watchPage } from './helpers.ts'

async function openEditor(page: Page) {
  const watcher = watchPage(page)
  await page.goto(new URL('../cy.html#cy-edit', import.meta.url).href)
  return watcher
}

test('工程剪辑按预览进度显示当前时间', async ({ page }) => {
  const watcher = await openEditor(page)
  await page.getByRole('slider', { name: '预览进度' }).press('End')
  await page.getByRole('button', { name: '查看当前时间' }).click()
  const popup = page.getByRole('dialog', { name: '当前画面' })
  await expect(popup).toContainText('定位时间 5.0s · 离线预览')
  await popup.getByRole('button', { name: '关闭' }).click()
  await expect(popup).toBeHidden()
  expect(watcher.errors).toEqual([])
  expect(watcher.external).toEqual([])
})

test('替换镜头保留预览标签，应用焦点和音效后可重新打开并还原', async ({ page }) => {
  const watcher = await openEditor(page)
  const edit = page.getByRole('button', { name: '替换镜头与音效' })
  await edit.click()
  const panel = page.getByRole('dialog', { name: '镜头 1' })
  await expect(panel.getByText('原画面 · 镜头 1.8 秒')).toBeVisible()
  await panel.getByLabel(/替换画面/).setInputFiles({
    name: '样例.svg',
    mimeType: 'image/svg+xml',
    buffer: Buffer.from('<svg xmlns="http://www.w3.org/2000/svg" width="40" height="20"><rect width="40" height="20"/></svg>'),
  })
  await expect(panel.getByText('样例.svg · 镜头 1.8 秒')).toBeVisible()
  const focus = panel.getByRole('slider', { name: '横向焦点' })
  await focus.press('End')
  await expect(panel.getByRole('img')).toHaveCSS('object-position', '100% 50%')
  const sound = panel.getByRole('checkbox', { name: '启用本镜音效' })
  await sound.uncheck()
  await panel.getByRole('button', { name: '应用镜头' }).click()
  await expect(panel).toBeHidden()
  await expect(page.getByText('镜头 1 · 样例.svg')).toBeVisible()
  await edit.click()
  await expect(panel.getByText('样例.svg · 镜头 1.8 秒')).toBeVisible()
  await expect(focus).toHaveValue('100')
  await expect(sound).not.toBeChecked()
  await panel.getByRole('button', { name: '还原镜头' }).click()
  await expect(page.getByText('镜头 1 · 开场')).toBeVisible()
  expect(watcher.errors).toEqual([])
  expect(watcher.external).toEqual([])
})
