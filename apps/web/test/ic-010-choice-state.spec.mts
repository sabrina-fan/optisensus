import { expect, test, type Page } from '@playwright/test'
import { blockExternal } from './support/identity-web-support.mts'
import { seedLProfile } from '../../api/test/support/mp-005-l-fixtures.mts'
import { configureWebModelBudget } from './support/model-budget-web-api.mts'
import { startAssistantWebServices } from './support/ic-010-assistant-services.mts'
import { loginAssistantOwner, openAssistantLab } from './support/ic-010-assistant-web-flow.mts'

type Services = Awaited<ReturnType<typeof startAssistantWebServices>>
async function seedDialog(services: Services) {
  const modelId = 'synthetic-canvas-dialog-v1'
  seedLProfile(services.simulator, services.namespace, { profileKey: 'assistant-dialog', modelId })
  await configureWebModelBudget(
    services.apiBase,
    { cookie: services.ownerCookie, userId: services.ownerUserId },
    {
      workspaceId: services.workspaceId,
      workbench: 'ic',
      operation: 'text.generate',
      model: modelId,
    },
  )
}
async function open(page: Page, services: Services) {
  await loginAssistantOwner(page, services)
  await openAssistantLab(page, services)
  const field = (id: string) => page.getByTestId(id)
  await field('canvas-create').click()
  await expect(field('canvas-version')).toHaveText('v1')
  for (const name of ['present_choices', 'set_agent_state']) {
    await expect(field('grant-tool-' + name)).toBeVisible()
    await field('grant-tool-' + name).check()
  }
  await field('grant-create').click()
  await expect(field('grant-token')).toBeVisible()
  const grant = await field('grant-token').getAttribute('data-grant-id')
  await field('grant-select').selectOption(grant!)
  await field('model-profile-select').selectOption('assistant-dialog')
  await expect(field('turn-scope')).toHaveValue('read')
  return field
}
async function answer(page: Page) {
  const field = (id: string) => page.getByTestId(id)
  await field('assistant-message').fill('请帮我梳理方向')
  await field('assistant-run').click()
  await expect(field('dialog-choices')).toBeVisible()
  await page.reload()
  await expect(field('dialog-choices')).toBeVisible()
  await expect(field('assistant-message')).toBeDisabled()
  await expect(page.getByRole('checkbox', { name: /本轮允许摘要/u })).toHaveCount(0)
  await page.getByRole('radio', { name: '插画' }).check()
  await expect(field('choice-submit')).toBeDisabled()
  await page.getByRole('radio', { name: '生成' }).check()
  await field('dialog-choices').screenshot({ path: '../../.cache/dialog-choices.png' })
  const requests: unknown[] = []
  page.on('request', (r) => {
    if (r.url().endsWith('/assistant/run')) requests.push(r.postDataJSON())
  })
  await field('choice-submit').evaluate((el) => {
    const button = el as HTMLButtonElement
    button.click()
    button.click()
  })
  await expect(field('dialog-choices')).toHaveCount(0)
  expect(requests).toHaveLength(1)
  expect(requests[0]).toMatchObject({
    messages: [{ role: 'user', content: '生成\n插画' }],
    turnScope: { mode: 'read' },
  })
  await expect(field('run-change')).toHaveCount(0)
}

test('IC-010 选择题重开、完整续轮、本人确认创作记忆、切授权隔离', async ({ page }) => {
  const services = await startAssistantWebServices()
  try {
    const blocked: string[] = []
    await blockExternal(page, services.webBase, blocked)
    await seedDialog(services)
    const field = await open(page, services)
    await answer(page)
    await field('turn-scope').selectOption('edit')
    await field('assistant-message').fill('记录创作阶段')
    await field('assistant-run').click()
    await expect(field('state-pending')).toContainText('雪景开场')
    await expect(field('agent-state')).not.toContainText('雪景开场')
    await page.reload()
    await expect(field('agent-state')).toContainText('冬日剧本')
    await expect(field('state-approve')).not.toBeChecked()
    await field('dialog-state').screenshot({ path: '../../.cache/dialog-state.png' })
    await field('state-approve').check()
    await expect(field('assistant-tool-mode')).toBeHidden()
    await page.getByText('高级设置', { exact: true }).click()
    await expect(field('assistant-tool-mode').locator('option[value="strict-json"]')).toBeDisabled()
    await field('assistant-tool-mode').selectOption('prompt-json')
    await expect(field('dialog-state')).toHaveCount(0)
    await field('assistant-tool-mode').selectOption('auto')
    await expect(field('state-pending')).toContainText('雪景开场')
    await expect(field('state-approve')).not.toBeChecked()
    await field('state-approve').check()
    await field('assistant-message').fill('继续讨论')
    await field('assistant-run').click()
    await expect(field('agent-state')).toContainText('雪景开场')
    await expect(field('state-pending')).toHaveCount(0)
    await page.reload()
    await expect(field('agent-state')).toContainText('雪景开场')
    await field('grant-select').selectOption('')
    await expect(field('dialog-state')).toHaveCount(0)
    await expect(field('assistant-run-panel')).not.toContainText('冬日剧本')
    const submits = services.simulator.requests.filter(
      (r) => r.method === 'POST' && r.path === '/v1/models/invocations',
    )
    expect(submits).toHaveLength(4)
    const inputs = submits.map(
      (r) => (r.body as { input: { messages: { content: string }[]; tools: { name: string }[] } }).input,
    )
    expect(inputs[1]!.messages.at(-1)?.content).toMatch(/^生成\n插画/u)
    expect(inputs[1]!.tools.map((t) => t.name)).not.toContain('set_agent_state')
    expect(inputs[3]!.messages.at(-1)?.content).toContain('雪景开场')
    expect(blocked).toEqual([])
  } finally {
    await services.close()
  }
})
