import assert from 'node:assert/strict'
import { test } from 'node:test'
import { resolve } from 'node:path'
import { chromium, expect, type Page } from '@playwright/test'
import { root } from './support/identity-fixtures.mts'
import { startWebServices } from './support/identity-web-services.mts'
import { blockExternal } from './support/identity-web-support.mts'
import { createSessionAccount, createWorkspace, grantEntitlement } from './support/permissions-web-api.mts'
import { permissionPasswords } from './support/permissions-web-fixtures.mts'

const evidence = resolve(root, '.cache/ui-004')
async function manage(page: Page) {
  const button = (name: string) => page.getByRole('button', { name, exact: true })
  await expect(page.getByTestId('canvas-item')).toHaveCount(0)
  await expect(button('新建空白画布')).toBeEnabled()
  await button('新建空白画布').click()
  await expect(page.getByTestId('canvas-detail-name')).toHaveText('未命名画布')
  await page.getByTestId('canvas-name-input').fill('海岸影像')
  await page.getByTestId('canvas-rename-button').click()
  await expect(page.getByTestId('canvas-detail-name')).toHaveText('海岸影像')
  await button('复制画布').click()
  await expect(page.getByTestId('canvas-item')).toHaveCount(2)
  await expect(page.getByTestId('canvas-detail-name')).toContainText('副本')
  await button('删除画布').click()
  await button('确认删除').click()
  await expect(page.getByTestId('canvas-item')).toHaveCount(1)
  await page.reload()
  await expect(page.getByTestId('canvas-detail-name')).toHaveText('海岸影像')
}

test('UI-004 无归档新建、改名、复制、删除与重开', { timeout: 180000 }, async (t) => {
  const services = await startWebServices()
  t.after(() => services.close())
  const browser = await chromium.launch({
    args: ['--disable-background-networking', '--host-resolver-rules=MAP * ~NOTFOUND, EXCLUDE 127.0.0.1'],
  })
  t.after(() => browser.close())
  const email = 'board@example.test'
  const { cookie } = await createSessionAccount(services.apiBase, email, 'board')
  const workspace = await createWorkspace(services.apiBase, email, '海岸工作室')
  await grantEntitlement(services.apiBase, cookie, workspace, 'ic')
  const page = await browser.newPage({ viewport: { width: 1440, height: 900 }, serviceWorkers: 'block' })
  const blocked: string[] = []
  await blockExternal(page, services.webBase, blocked)
  await page.goto(services.webBase + '/login')
  await page.getByTestId('login-email').fill(email)
  await page.getByTestId('login-password').fill(permissionPasswords.changed)
  await page.getByTestId('login-submit').click()
  await expect(page).toHaveURL(/\/workbench$/u)
  await page.goto(services.webBase + '/ic-001/canvas?workspaceId=' + workspace)
  await expect(page.getByTestId('canvas-archive-workbench')).toHaveAttribute('data-workspace-id', workspace)
  await page.screenshot({ path: resolve(evidence, 'empty.png') })
  await manage(page)
  await board(page)
  assert.deepEqual(blocked, [])
})

async function board(page: Page) {
  const surface = page.getByTestId('board')
  const nodes = page.getByTestId('board-node')
  const button = (name: string) => page.getByRole('button', { name, exact: true })
  await expect(surface).toBeVisible()
  await button('添加文本').click()
  await button('添加图片').click()
  await expect(nodes).toHaveCount(2)
  const source = nodes.first().getByLabel('输出端口')
  const target = nodes.last().getByLabel('输入端口')
  await source.click()
  await expect(page.getByTestId('link-preview')).toBeVisible()
  await page.keyboard.press('Escape')
  await expect(page.getByTestId('link-preview')).toHaveCount(0)
  await source.dragTo(target)
  const edges = page.getByTestId('board-edge')
  await expect(edges).toHaveCount(1)
  await nodes.last().focus()
  await page.keyboard.press('Delete')
  await expect(nodes).toHaveCount(1)
  await expect(edges).toHaveCount(0)
  await page.keyboard.press('Control+z')
  await expect(nodes.last()).toBeFocused()
  await expect(edges).toHaveCount(1)
  await button('放大画布').click()
  await page.getByTestId('board-background').selectOption('dots')
  await button('保存画布').click()
  await expect(page.getByTestId('canvas-action-status')).toHaveAttribute('data-state', 'success')
  const transform = await surface.getAttribute('data-view')
  await page.reload()
  await expect(nodes).toHaveCount(2)
  await expect(edges).toHaveCount(1)
  await expect(surface).toHaveAttribute('data-view', String(transform))
  await expect(page.getByTestId('board-background')).toHaveValue('dots')
}
