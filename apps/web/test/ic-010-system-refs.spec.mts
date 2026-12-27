import { configureWebModelBudget } from './support/model-budget-web-api.mts'
import { expect, test, type Page } from '@playwright/test'
import { blockExternal } from './support/identity-web-support.mts'
import { startAssistantWebServices } from './support/ic-010-assistant-services.mts'
import { loginAssistantOwner, openAssistantLab } from './support/ic-010-assistant-web-flow.mts'
import { seedLProfile } from '../../api/test/support/mp-005-l-fixtures.mts'

async function verifySkillSettings(page: Page) {
  await page.getByText('系统技能与附件', { exact: true }).click({ timeout: 10000 })
  const field = page.getByLabel('系统技能配置')
  await expect(field).toHaveValue('')
  await field.fill(
    JSON.stringify(
      [
        {
          id: 'story',
          enabled: true,
          instruction: '参考 notes.md',
          files: [{ path: 'notes.md', content: '合成资料' }],
        },
      ],
      null,
      2,
    ),
  )
  await page.getByRole('button', { name: '保存系统提示词' }).click()
  await expect(page.getByText('系统提示词已保存')).toBeVisible()
  await page.reload()
  await page.getByText('系统技能与附件', { exact: true }).click()
  await expect(field).toHaveValue(/notes.md/)
  const panel = page.getByRole('region', { name: '无限画布系统提示词' })
  await panel.getByLabel('文本与问答').fill('合成普通正文')
  const saved = page.waitForRequest((r) => r.method() === 'PUT' && r.url().endsWith('/system-prompts'))
  await page.getByRole('button', { name: '保存系统提示词' }).click()
  expect((await saved).postDataJSON()).toEqual({
    image: '',
    video: '',
    text: '合成普通正文',
    workflow: '',
    workflowAgent: '',
  })
  await expect(page.getByText('系统提示词已保存')).toBeVisible()
  await page.reload()
  await page.getByText('系统技能与附件', { exact: true }).click()
  await expect(panel.getByLabel('文本与问答')).toHaveValue('合成普通正文')
  await expect(field).toHaveValue(/notes.md/)
  await panel.screenshot({ path: '../../.cache/skills-v2.png' })
}

test('IC-010 管理员配置合成系统技能，助手需主动选择并仅本轮使用', async ({ page }) => {
  const services = await startAssistantWebServices()
  try {
    const blocked: string[] = []
    await blockExternal(page, services.webBase, blocked)
    seedLProfile(services.simulator, services.namespace, {
      profileKey: 'canvas-summary',
      modelId: 'vendor-l-canvas-summary-v1',
    })
    await configureWebModelBudget(
      services.apiBase,
      { cookie: services.ownerCookie, userId: services.ownerUserId },
      {
        workspaceId: services.workspaceId,
        workbench: 'ic',
        model: 'vendor-l-canvas-summary-v1',
        operation: 'text.generate',
      },
    )
    await loginAssistantOwner(page, services)
    await page.goto(
      services.webBase + '/workbench/settings/models?workspaceId=' + services.workspaceId + '&workbench=ic',
    )
    await verifySkillSettings(page)
    await openAssistantLab(page, services)
    await page.getByTestId('canvas-create').click()
    await page.getByTestId('model-profile-select').selectOption('canvas-summary')
    const select = page.getByLabel('本轮系统技能')
    await expect(select).toHaveCount(0)
    await page.getByTestId('grant-create').click()
    await expect(page.getByTestId('grant-token')).toBeVisible()
    await page.getByTestId('grant-select').selectOption({ index: 1 })
    await expect(select).toHaveValue('')
    await select.selectOption({ label: 'story' })
    await page.getByTestId('assistant-message').fill('请参考所选技能查看摘要')
    await page.getByTestId('assistant-run-panel').screenshot({ path: '../../.cache/refs.png' })
    const start = services.simulator.requests.length
    await page.getByTestId('assistant-run').click()
    await expect(page.getByTestId('run-reply')).toHaveText('已读取画布')
    const posts = services.simulator.requests.slice(start).filter((item) => item.method === 'POST')
    expect(posts).toHaveLength(2)
    for (const post of posts) {
      expect(JSON.stringify(post.body)).toContain('read_skill_file')
      expect(JSON.stringify(post.body)).not.toContain('合成资料')
    }
    await expect(select).toHaveValue('')
    expect(blocked).toEqual([])
  } finally {
    await services.close()
  }
})
