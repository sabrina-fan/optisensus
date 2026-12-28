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
import { assignMemberByEmail } from './support/permissions-web-api.mts'

async function prepareScopedRoles(s: Awaited<ReturnType<typeof startImageWorkflowWebServices>>) {
  await assignMemberByEmail(s.apiBase, s.workspaceId, s.viewerEmail, 'admin')
  await assignMemberByEmail(s.apiBase, s.workspaceId, s.email, 'member')
}

test('独立授权的普通用户使用管理员维护的模板，只改本次参数并执行', async ({ page }) => {
  const s = await startImageWorkflowWebServices()
  try {
    const blocked: string[] = []
    await blockExternal(page, s.webBase, blocked)
    await prepareScopedRoles(s)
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
