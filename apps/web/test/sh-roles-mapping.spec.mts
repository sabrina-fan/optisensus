import { loginBrowserAccount } from './support/permissions-web-browser.mts'
import { expect, test } from '@playwright/test'
import { blockExternal } from './support/identity-web-support.mts'
import { startImageWorkflowWebServices } from './support/ic-006-image-workflow-web-services.mts'
import {
  login,
  openFromWorkbenchDetail,
  bindConfigNodeInUi,
  fillRunItem,
  submitRunAndWait,
} from './support/ic-006-image-workflow-web-flow.mts'
import { permissionApiRequest } from './support/permissions-web-api.mts'

async function prepareMappingRoles(s: Awaited<ReturnType<typeof startImageWorkflowWebServices>>) {
  const path = '/v1/workspaces/' + s.workspaceId + '/roles'
  const preview = await permissionApiRequest(s.apiBase, path + '/preview', { admin: true })
  expect(preview.status).toBe(200)
  const migrated = await permissionApiRequest(s.apiBase, path + '/activate', {
    admin: true,
    method: 'POST',
    body: { revision: preview.body.revision },
  })
  expect(migrated.status).toBe(200)
  const users = preview.body.rows as { before: string; userId: string; entitlementId: string }[]
  for (const [before, role] of [
    ['viewer', 'admin'],
    ['owner', 'member'],
  ] as const) {
    const user = users.find((item) => item.before === before)
    expect(user).toBeDefined()
    const assigned = await permissionApiRequest(s.apiBase, path + '/assign', {
      admin: true,
      method: 'POST',
      body: { workbench: 'ic', role, userId: user?.userId, entitlementId: user?.entitlementId },
    })
    expect(assigned.status).toBe(200)
  }
}

test('独立授权的普通用户使用管理员发布的映射，只改本次参数并执行', async ({ page }) => {
  const s = await startImageWorkflowWebServices()
  try {
    const blocked: string[] = []
    await blockExternal(page, s.webBase, blocked)
    await prepareMappingRoles(s)
    await login(page, s, s.viewerEmail)
    await openFromWorkbenchDetail(page, s)
    const mapped = await bindConfigNodeInUi(page, {
      templateId: s.syncTemplate.templateId,
      templateName: s.syncTemplate.name,
      canvasId: s.syncCanvas.canvasId,
      nodeId: s.syncCanvas.nodeId,
    })
    await page.context().clearCookies()
    await loginBrowserAccount(page, s.webBase, s.email)
    await openFromWorkbenchDetail(page, s)
    await expect(page.getByTestId('image-workflow-template-select')).toBeDisabled()
    await expect(page.getByTestId('image-workflow-bind-button')).toBeDisabled()
    await expect(page.getByTestId('image-workflow-binding-item')).toHaveAttribute(
      'data-binding-id',
      mapped.bindingId,
    )
    await fillRunItem(page, 0, '湖面', { subject: '湖面', style: '水彩' })
    await fillRunItem(page, 1, '山峦', { subject: '山峦', style: '油画' })
    await expect(page.getByRole('region', { name: '提示词来源' })).toContainText('水彩风格的湖面')
    const run = await submitRunAndWait(page)
    expect(run.status).toBe('succeeded')
    expect(run.items).toHaveLength(2)
    await page.reload()
    await expect(page.getByTestId('image-workflow-run-detail')).toHaveAttribute('data-run-id', run.runId)
    await expect(page.getByTestId('image-workflow-binding-item')).toHaveAttribute(
      'data-snapshot-hash',
      mapped.snapshotHash,
    )
    expect(blocked).toEqual([])
  } finally {
    await s.close()
  }
})
