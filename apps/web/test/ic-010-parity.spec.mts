import { expect, test } from '@playwright/test'
import { permissionApiRequest } from './support/permissions-web-api.mts'
import { resolve } from 'node:path'
import { blockExternal } from './support/identity-web-support.mts'
import { startAssistantWebServices } from './support/ic-010-assistant-services.mts'
import { loginAssistantOwner, openAssistantLab } from './support/ic-010-assistant-web-flow.mts'

async function checkUsage(services: Awaited<ReturnType<typeof startAssistantWebServices>>) {
  const usage = await permissionApiRequest(
    services.apiBase,
    `/v1/workbench/workspaces/${services.workspaceId}/workbenches/ic/usage/summary`,
    { cookie: services.ownerCookie },
  )
  expect(usage.status).toBe(200)
  const rows = usage.body.reservations as { userId: string; unit: string }[]
  expect(
    rows.filter((row) => row.userId === services.ownerUserId && row.unit === 'provider_fee_micros'),
  ).toHaveLength(2)
}

test('IC-010 选中节点，断线后恢复原轮，继续对话，撤下授权后清空上下文', async ({ page }) => {
  const services = await startAssistantWebServices()
  try {
    const blocked: string[] = []
    await blockExternal(page, services.webBase, blocked)
    await loginAssistantOwner(page, services)
    await openAssistantLab(page, services)
    const field = (id: string) => page.getByTestId(id)
    await field('canvas-create').click()
    await expect(field('canvas-version')).toHaveText('v1')
    await field('grant-tool-get_node').check()
    await field('grant-tool-update_text_node').check()
    await field('grant-node-text-2').uncheck()
    await field('grant-create').click()
    const grant = await field('grant-token').getAttribute('data-grant-id')
    await field('grant-select').selectOption(grant ?? '')
    await field('model-profile-select').selectOption('assistant-canvas')
    const panel = field('assistant-run-panel')
    const note = panel.getByRole('checkbox', { name: '合成笔记' })
    await expect(note).toBeVisible()
    await expect(panel.getByRole('checkbox', { name: '第二段' })).toHaveCount(0)
    await note.check()
    const requests: Record<string, unknown>[] = []
    await page.route('**/assistant/run', async (route) => {
      requests.push(route.request().postDataJSON() as Record<string, unknown>)
      if (requests.length === 1) {
        const accepted = await route.fetch()
        expect(accepted.status()).toBe(200)
        await route.abort()
      } else await route.continue()
    })
    await field('assistant-message').fill('  请更新选中笔记的标题与正文  ')
    await panel.screenshot({ path: resolve('../../.cache/icassist34/selection.png') })
    await field('assistant-run').click()
    await expect(field('run-error')).toBeVisible()
    await field('assistant-run').click()
    await expect(field('run-change')).toBeVisible()
    expect(requests[0]?.idempotencyKey).toBeTruthy()
    expect(requests[1]).toEqual(requests[0])
    expect(requests[1]?.selectedNodeIds).toEqual(['text-1'])
    await expect(page.locator('[data-testid^="change-row-"]')).toHaveCount(1)
    await expect(note).not.toBeChecked()
    await field('assistant-message').fill('继续精简标题')
    await field('assistant-run').click()
    await expect(page.locator('[data-testid^="change-row-"]')).toHaveCount(2)
    expect(requests[2]?.previousTurnKey).toBe(requests[0]?.idempotencyKey)
    expect(requests[2]?.idempotencyKey).not.toBe(requests[0]?.idempotencyKey)
    await expect(panel).toContainText('请更新选中笔记的标题与正文')
    await expect(field('canvas-version')).toHaveText('v1')
    await panel.screenshot({ path: resolve('../../.cache/icassist34/assistant.png') })
    await field('grant-select').selectOption('')
    await expect(panel).not.toContainText('请更新选中笔记的标题与正文')
    await expect(note).toHaveCount(0)
    await checkUsage(services)
    expect(blocked).toEqual([])
  } finally {
    await services.close()
  }
})
