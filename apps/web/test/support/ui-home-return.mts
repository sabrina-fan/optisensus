import { expect, type Page } from '@playwright/test'
import type { WebServices } from './identity-web-services.mts'
import type { WebPermissionData } from './permissions-web-setup.mts'
import { permissionApiRequest } from './permissions-web-api.mts'
import { loginBrowserAccount } from './permissions-web-browser.mts'

export async function checkDeletedCanvasReturn(page: Page, services: WebServices, data: WebPermissionData) {
  const owner = data.accounts.multi
  const space = data.workspaces.multi
  const path = '/v1/workbench/workspaces/' + space + '/workbenches/ic/canvases'
  const reply = await permissionApiRequest(services.apiBase, path, {
    method: 'POST',
    cookie: owner.cookie,
    body: { name: '海岸影像合成画布' },
  })
  expect(reply.status).toBe(201)
  const id = (reply.body.canvas as { id: string }).id
  await loginBrowserAccount(page, services.webBase, owner.email)
  const home = page.getByTestId('workbench-page')
  const target = home.locator('a[href$="canvasId=' + id + '"]')
  await target.press('Enter')
  await expect(page.getByTestId('canvas-detail')).toHaveAttribute('data-canvas-id', id)
  const deleted = await permissionApiRequest(services.apiBase, path + '/' + id, {
    method: 'DELETE',
    cookie: owner.cookie,
    body: { expectedVersion: 1 },
  })
  expect(deleted.status).toBe(200)
  await page.goBack({ waitUntil: 'networkidle' })
  await expect(target).toHaveCount(0)
  const other = home.getByRole('link', { name: '海岸影像合成画布' })
  await expect(other).toBeVisible()
  await expect(other).not.toBeFocused()
}

export async function checkLegacyProjectReturn(page: Page, services: WebServices, data: WebPermissionData) {
  await page.addInitScript(() =>
    Object.defineProperty(window, 'navigation', { value: undefined, configurable: true }),
  )
  await loginBrowserAccount(page, services.webBase, data.accounts.multi.email)
  const target = page.getByRole('link', { name: /继续创作 · 多工作台 CY 项目/u })
  const editor =
    services.webBase +
    '/workbench/cy/projects/' +
    data.projects.multiCy.id +
    '/editor?workspaceId=' +
    data.workspaces.multi
  await target.press('Enter')
  await expect(page).toHaveURL(editor)
  await page.goBack()
  await expect(target).toBeFocused()
  await page.reload({ waitUntil: 'networkidle' })
  await expect(target).not.toBeFocused()
  await target.click()
  for (const again of [false, true]) {
    if (again) await page.goForward()
    await expect(page).toHaveURL(editor)
    await page.goBack({ waitUntil: 'networkidle' })
    await expect(target).not.toBeFocused()
  }
}
