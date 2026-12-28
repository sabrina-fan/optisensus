import { expect, test, type Page } from '@playwright/test'
import { syntheticCanvasDocument } from '../app/ic-010/assistant-lab/assistant-types.ts'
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

async function interruptFirstReply(page: Page) {
  const requests: Record<string, unknown>[] = []
  await page.route('**/assistant/run', async (route) => {
    requests.push(route.request().postDataJSON() as Record<string, unknown>)
    if (requests.length === 1) {
      const accepted = await route.fetch()
      expect(accepted.status()).toBe(200)
      await route.abort()
    } else await route.continue()
  })
  return requests
}

async function verifyReasoning(page: Page, requests: unknown[]) {
  const field = (id: string) => page.getByTestId(id)
  const panel = field('assistant-run-panel')
  const reasoning = panel.getByRole('combobox', { name: '推理模式' })
  await reasoning.selectOption('on')
  await field('assistant-run').click()
  await expect(field('run-error')).toContainText('推理开关')
  expect(requests).toHaveLength(0)
  await panel.screenshot({ path: resolve('../../.cache/ic010/reasoning.png') })
  await reasoning.selectOption('profile')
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
    await expect(field('turn-scope')).toHaveValue('read')
    await expect(field('turn-scope').locator('option')).toHaveCount(2)
    await field('turn-scope').selectOption('edit')
    await note.check()
    const requests = await interruptFirstReply(page)
    await field('assistant-message').fill('  请更新选中笔记的标题与正文  ')
    await verifyReasoning(page, requests)
    await panel.screenshot({ path: resolve('../../.cache/icassist34/selection.png') })
    await field('assistant-run').click()
    await expect(field('run-error')).toBeVisible()
    await field('assistant-run').click()
    await expect(field('run-change')).toBeVisible()
    expect(requests[0]?.idempotencyKey).toBeTruthy()
    expect(requests[1]).toEqual(requests[0])
    expect(requests[1]?.turnScope).toEqual({ mode: 'edit' })
    expect(requests[1]?.selectedNodeIds).toEqual(['text-1'])
    await expect(page.locator('[data-testid^="change-row-"]')).toHaveCount(1)
    await expect(note).not.toBeChecked()
    await expect(field('turn-scope')).toHaveValue('read')
    await field('turn-scope').selectOption('edit')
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

test('IC-010 普通助手按轮限制操作，拒绝不扩权，成功复位', async ({ page }) => {
  const services = await startAssistantWebServices()
  try {
    const blocked: string[] = []
    await blockExternal(page, services.webBase, blocked)
    await loginAssistantOwner(page, services)
    await openAssistantLab(page, services)
    await page.getByTestId('canvas-create').click()
    await expect(page.getByTestId('canvas-version')).toHaveText('v1')
    for (const tool of ['get_node', 'update_node', 'arrange_nodes', 'delete_node', 'delete_connection']) {
      await page.getByTestId('grant-tool-' + tool).check()
    }
    await page.getByTestId('grant-create').click()
    await expect(page.getByTestId('grant-token')).toBeVisible()
    const grant = await page.getByTestId('grant-token').getAttribute('data-grant-id')
    await page.getByTestId('model-profile-select').selectOption('assistant-canvas')
    await checkTurnScope(page, grant ?? '')
    expect(blocked).toEqual([])
  } finally {
    await services.close()
  }
})

test('IC-010 可在网页整理完整的 120 节点选区，提案须手动确认', async ({ page }) => {
  const services = await startAssistantWebServices()
  try {
    const blocked: string[] = []
    await blockExternal(page, services.webBase, blocked)
    const document = syntheticCanvasDocument()
    const sample = document.nodes[0]!
    const ids = Array.from({ length: 120 }, (_, i) => 'text-' + (i + 1))
    const nodes = ids.map((id) => ({ ...sample, id, title: id }))
    const created = await permissionApiRequest(
      services.apiBase,
      `/v1/workbench/workspaces/${services.workspaceId}/workbenches/ic/canvases`,
      {
        method: 'POST',
        cookie: services.ownerCookie,
        body: { name: '整幅选区', document: { ...document, nodes } },
      },
    )
    expect(created.status).toBe(201)
    await loginAssistantOwner(page, services)
    await openAssistantLab(page, services)
    const field = (id: string) => page.getByTestId(id)
    await field('grant-tool-get_node').check()
    await field('grant-tool-arrange_nodes').check()
    await field('grant-create').click()
    const grant = await field('grant-token').getAttribute('data-grant-id')
    await field('grant-select').selectOption(grant ?? '')
    await field('model-profile-select').selectOption('assistant-layout')
    await field('turn-scope').selectOption('selected')
    const choices = page.getByRole('group', { name: '本轮引用节点' }).getByRole('checkbox')
    await expect(choices).toHaveCount(120)
    await choices.evaluateAll((boxes) => boxes.forEach((box) => (box as HTMLInputElement).click()))
    await field('assistant-message').fill('只整理本轮所选的 120 个节点')
    await expect(field('assistant-run')).toBeEnabled()
    const pending = page.waitForResponse('**/assistant/run')
    await field('assistant-run').click()
    const response = await pending
    expect(response.status()).toBe(200)
    const result = (await response.json()) as { change: { operations: { targetIds: string[] }[] } }
    expect(result.change.operations[0]?.targetIds).toEqual(ids)
    await expect(field('run-change')).toBeVisible()
    await expect(field('canvas-version')).toHaveText('v1')
    await expect(field('turn-scope')).toHaveValue('read')
    expect(blocked).toEqual([])
  } finally {
    await services.close()
  }
})

async function checkTurnScope(page: Page, grant: string) {
  const field = (id: string) => page.getByTestId(id)
  const requests: Record<string, unknown>[] = []
  let success = false
  await respondToTurns(page, requests, () => success)
  const message = field('assistant-message')
  const scope = field('turn-scope')
  const run = field('assistant-run')
  await expect(scope).toHaveCount(0)
  await message.fill('删除合成笔记')
  await run.click()
  await expect(field('run-error')).toHaveAttribute('data-code', 'ASSISTANT_TOOL_UNAUTHORIZED')
  expect(requests[0]?.turnScope).toEqual({ mode: 'read' })
  expect(requests[0]?.grantId).toBeUndefined()
  await field('grant-select').selectOption(grant)
  await expect(message).toHaveValue('')
  await expect(scope).toHaveValue('read')
  await message.fill('删除合成笔记')
  await run.click()
  await expect(field('run-error')).toHaveAttribute('data-code', 'ASSISTANT_TOOL_UNAUTHORIZED')
  expect(requests[1]?.turnScope).toEqual({ mode: 'read' })
  expect(requests[1]?.grantId).toBe(grant)
  await checkArrangement(page, requests)
  await checkDeletion(page, requests)
  success = true
  await checkFrozenSubmission(page, requests)
  await expect(message).toHaveValue('')
  await expect(scope).toHaveValue('read')
  await expect(field('assistant-run-panel').getByRole('checkbox', { name: '合成笔记' })).not.toBeChecked()
  await expect(page.getByRole('checkbox', { name: /本轮允许摘要/u })).not.toBeChecked()
  expect(requests.at(-1)).toEqual(requests.at(-2))
  await scope.selectOption('edit')
  await field('history-new').click()
  await expect(scope).toHaveValue('read')
  await scope.selectOption('all')
  await field('grant-select').selectOption('')
  await expect(scope).toHaveCount(0)
  await field('grant-select').selectOption(grant)
  await expect(scope).toHaveValue('read')
}

async function checkArrangement(page: Page, requests: Record<string, unknown>[]) {
  const field = (id: string) => page.getByTestId(id)
  const scope = field('turn-scope')
  const note = field('assistant-run-panel').getByRole('checkbox', { name: '合成笔记' })
  await scope.selectOption('selected')
  await expect(field('assistant-run')).toBeDisabled()
  await note.check()
  await page.getByRole('checkbox', { name: /本轮允许摘要/u }).check()
  const selected = await sendTurn(page, requests)
  expect(selected.turnScope).toEqual({ mode: 'selected' })
  expect(selected.selectedNodeIds).toEqual(['text-1'])
  expect(selected.compression).toMatchObject({ accepted: true, canvasVersion: 1 })
  await expect(scope).toHaveValue('selected')
  await expect(field('run-error')).toHaveAttribute('data-code', 'ASSISTANT_TOOL_UNAUTHORIZED')
  expect(await sendTurn(page, requests)).toEqual(selected)
  const second = field('assistant-run-panel').getByRole('checkbox', { name: '第二段' })
  await second.check()
  const both = await sendTurn(page, requests)
  expect(both.selectedNodeIds).toEqual(['text-1', 'text-2'])
  expect(both.idempotencyKey).not.toBe(selected.idempotencyKey)
  await second.uncheck()
  await scope.selectOption('all')
  const all = await sendTurn(page, requests)
  expect(all.turnScope).toEqual({ mode: 'all' })
  expect(all.selectedNodeIds).toEqual(['text-1'])
  expect(all.idempotencyKey).not.toBe(selected.idempotencyKey)
  await scope.selectOption('edit')
  const edit = await sendTurn(page, requests)
  expect(edit.turnScope).toEqual({ mode: 'edit' })
  expect(edit.idempotencyKey).not.toBe(all.idempotencyKey)
}

async function sendTurn(page: Page, requests: Record<string, unknown>[]) {
  const run = page.getByTestId('assistant-run')
  const count = requests.length
  const response = page.waitForResponse('**/assistant/run')
  await run.click()
  await response
  await expect(run).toBeEnabled()
  expect(requests).toHaveLength(count + 1)
  return requests[count]!
}

async function checkDeletion(page: Page, requests: Record<string, unknown>[]) {
  const scope = page.getByTestId('turn-scope')
  const target = page.getByTestId('turn-target')
  const effect = page.getByTestId('turn-impact')
  const run = page.getByTestId('assistant-run')
  await scope.selectOption('deleteNode')
  await expect(target).toHaveValue('')
  await expect(run).toBeDisabled()
  await target.selectOption('text-1')
  await expect(effect).toContainText('1 条关联连线')
  await expect(effect).toContainText('edge-1')
  const first = await sendTurn(page, requests)
  expect(first.turnScope).toEqual({ mode: 'deleteNode', id: 'text-1' })
  await target.selectOption('text-2')
  const second = await sendTurn(page, requests)
  expect(second.turnScope).toEqual({ mode: 'deleteNode', id: 'text-2' })
  expect(second.idempotencyKey).not.toBe(first.idempotencyKey)
  await scope.selectOption('deleteEdge')
  await expect(target).toHaveValue('')
  await expect(run).toBeDisabled()
  await target.selectOption('edge-1')
  await expect(effect).toContainText('保留两端节点')
  expect((await sendTurn(page, requests)).turnScope).toEqual({ mode: 'deleteEdge', id: 'edge-1' })
}

async function checkFrozenSubmission(page: Page, requests: Record<string, unknown>[]) {
  const before = requests.length
  let release!: () => void
  const held = new Promise<void>((resolve) => {
    release = resolve
  })
  await page.route(
    '**/assistant/run',
    async (route) => {
      await held
      await route.fallback()
    },
    { times: 1 },
  )
  try {
    const pending = page.waitForRequest('**/assistant/run')
    await page.getByTestId('assistant-run').evaluate((button: HTMLButtonElement) => {
      button.click()
      button.click()
    })
    await pending
    for (const id of [
      'assistant-run',
      'assistant-message',
      'turn-scope',
      'turn-target',
      'grant-select',
      'model-profile-select',
      'history-new',
    ]) {
      await expect(page.getByTestId(id)).toBeDisabled()
    }
    const panel = page.getByTestId('assistant-run-panel')
    await expect(panel.getByRole('checkbox', { name: '合成笔记' })).toBeDisabled()
    await expect(panel.getByRole('checkbox', { name: /本轮允许摘要/u })).toBeDisabled()
  } finally {
    release()
  }
  await expect(page.getByTestId('run-no-change')).toBeVisible()
  expect(requests).toHaveLength(before + 1)
}

async function respondToTurns(page: Page, requests: Record<string, unknown>[], success: () => boolean) {
  await page.route('**/assistant/run', async (route) => {
    requests.push(route.request().postDataJSON() as Record<string, unknown>)
    if (success())
      return route.fulfill({
        json: {
          status: 'ok',
          reply: '已完成',
          invocation: {
            invocationId: 'local',
            status: 'ok',
            profileKey: 'assistant-canvas',
            provider: 'local',
            modelId: 'demo',
          },
          toolResults: [],
          change: null,
          canvasVersion: 1,
        },
      })
    await route.fulfill({
      status: 403,
      json: { code: 'ASSISTANT_TOOL_UNAUTHORIZED', message: '未授权的操作' },
    })
  })
}
