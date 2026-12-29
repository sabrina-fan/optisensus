import { expect, test } from '@playwright/test'
import { archive, footage } from './ic-003-derive-live-media.mts'
import { blockExternal } from './support/identity-web-support.mts'
import { startWebServices } from './support/identity-web-services.mts'
import {
  createSessionAccount,
  createWorkspace,
  grantEntitlement,
  revokeEntitlement,
} from './support/permissions-web-api.mts'
import { submitBrowserLogin } from './support/permissions-web-browser.mts'

test.use({ viewport: { width: 1600, height: 960 } })

test('IC-003 打开截取后撤销 IC 权限，分离音轨仅请求一次并被拒绝', async ({ page }, info) => {
  page.setDefaultTimeout(12000)
  const s = await startWebServices({ readThroughPlatform: true })
  try {
    const { apiBase, webBase, blocked } = s
    await blockExternal(page, webBase, blocked)
    const account = await createSessionAccount(apiBase, 'coast@example.test', '海湾')
    const ws = await createWorkspace(apiBase, account.email, '海湾创作室')
    await grantEntitlement(apiBase, account.cookie, ws, 'ic')
    await submitBrowserLogin(page, webBase, account.email)
    await page.getByRole('link', { name: '画布库', exact: true }).click()
    await page.waitForLoadState('networkidle')
    await page
      .getByTestId('archive-file-input')
      .setInputFiles({ name: 'sea.zip', mimeType: 'application/zip', buffer: archive(footage().original) })
    await page.getByTestId('archive-import-button').click()
    await expect(page.getByTestId('archive-import-status')).toHaveAttribute('data-state', 'success')
    const board = page.getByTestId('board')
    await board.locator('[data-node="scene"]').focus()
    await board.getByRole('button', { name: '剪辑视频' }).click()
    const dialog = page.getByRole('dialog', { name: '视频截取' })
    const action = dialog.getByRole('button', { name: '分离完整音轨' })
    await expect(action).toBeEnabled()
    const responses: number[] = []
    page.on('response', (response) => {
      if (response.url().endsWith('/media/derive')) responses.push(response.status())
    })
    await revokeEntitlement(apiBase, account.cookie, ws, 'ic')
    await action.click()
    await expect(dialog.getByRole('alert')).toBeVisible()
    await expect(page.getByTestId('board-node')).toHaveCount(1)
    await page.screenshot({ path: info.outputPath('revoked.png') })
    expect(responses).toEqual([403])
    expect(blocked).toEqual([])
  } finally {
    await s.close()
  }
})
