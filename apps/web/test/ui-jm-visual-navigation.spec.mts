import { createTourWithOutfits } from './support/jm-008-reference-web-common.mts'
import { test, expect } from '@playwright/test'
import { blockExternal } from './support/identity-web-support.mts'
import { loginNarration } from './support/jm-001-narration-web-flow.mts'
import {
  startNarrationWebServices,
  type NarrationWebServices,
} from './support/jm-001-narration-web-services.mts'
import { createProject } from './support/permissions-web-api.mts'
import { createJm015Task } from './support/jm-015-web-flow.mts'
import { submitOperationCount } from './support/jm-011-remake-web-flow.mts'
test.use({ hasTouch: true, actionTimeout: 10000 })
let s: NarrationWebServices
let emptyProjectId: string
test.beforeAll(async () => {
  s = await startNarrationWebServices({ screenshotDir: test.info().outputDir, batch: 'jmnav' })
  emptyProjectId = (await createProject(s.apiBase, s.ownerCookie, s.workspaceId, 'jm', '空项目')).id
  await createJm015Task(s, {
    name: '沿海公园漫步与花园参观 Coastal Studios 2026',
    budget: undefined,
    budget_cny: { currency: 'CNY', amount: '100' },
  })
})
test.afterAll(async () => {
  await s?.close()
})
test.beforeEach(async ({ page }) => {
  await blockExternal(page, s.webBase, [], [s.assetsBase])
  await loginNarration(page, s)
  await page.goto(`${s.webBase}/workbench/jm?projectId=${s.projectId}&workspaceId=${s.workspaceId}`, {
    waitUntil: 'networkidle',
  })
  await expect(page.getByTestId('narration-loading')).toHaveCount(0)
})
test('窄屏低频入口 · 更多面板键盘展开、Escape 回焦与完整任务名', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 })
  const task = page.getByTestId('narration-task-item').first()
  await expect(task).toBeVisible()
  const nameStyle = await task.locator('strong').evaluate((element) => {
    const style = getComputedStyle(element)
    return { textOverflow: style.textOverflow, whiteSpace: style.whiteSpace }
  })
  expect(nameStyle.textOverflow).not.toBe('ellipsis')
  expect(nameStyle.whiteSpace).not.toBe('nowrap')
  await expect(page.getByTestId('narration-task-new')).toBeVisible()
  await expect(page.getByTestId('narration-tour-new')).toBeVisible()
  await expect(page.getByRole('button', { name: '新建口播' })).toBeVisible()
  await expect(page.getByRole('button', { name: '新建带看' })).toBeVisible()

  const more = page.getByTestId('narration-rail-more')
  const panel = page.getByTestId('narration-rail-more-panel')
  await expect(panel).toBeHidden()
  await more.focus()
  await page.keyboard.press('Enter')
  await expect(more).toHaveAttribute('aria-expanded', 'true')
  await expect(panel).toBeVisible()
  await expect(panel.getByRole('link', { name: '模型授权' })).toBeVisible()
  for (let index = 0; index < 12; index += 1) {
    await page.keyboard.press('Tab')
    if (await panel.evaluate((element) => element.contains(document.activeElement))) break
  }
  expect(await panel.evaluate((element) => element.contains(document.activeElement))).toBe(true)
  await page.keyboard.press('Escape')
  await expect(more).toHaveAttribute('aria-expanded', 'false')
  await expect(panel).toBeHidden()
  await expect(more).toBeFocused()
  await task.tap()
  const tools = page.getByRole('button', { name: '任务工具' })
  await tools.press('Enter')
  await page.getByRole('button', { name: '使用模板', exact: true }).press('Enter')
  await expect(page.getByRole('dialog', { name: '使用模板' })).toBeVisible()
  await page.keyboard.press('Escape')
  await page.keyboard.press('Escape')
  await expect(tools).toBeFocused()
  await expect(tools).toHaveAttribute('aria-expanded', 'false')
})

test('切项目保护未保存稿，取消保留，确认离开后按项目隔离恢复', async ({ page }) => {
  await page.getByTestId('narration-task-new').press('Enter')
  const script = page.getByTestId('narration-task-script')
  await expect(script).toBeFocused()
  await script.fill('新稿只在主项目')
  const picker = page.getByRole('combobox', { name: '当前项目' })
  await expect(picker).toBeVisible()
  page.once('dialog', (dialog) => dialog.dismiss())
  await picker.selectOption(emptyProjectId)
  await expect(picker).toHaveValue(s.projectId)
  await expect(script).toHaveValue('新稿只在主项目')
  page.once('dialog', (dialog) => dialog.accept())
  await picker.selectOption(emptyProjectId)
  await expect(page.getByTestId('narration-task-empty')).toBeVisible()
  await expect(page.getByTestId('narration-task-script')).toHaveValue('')
  await page.getByRole('combobox', { name: '当前项目' }).selectOption(s.projectId)
  await expect(page.getByTestId('narration-task-script')).toHaveValue('新稿只在主项目')
  expect(submitOperationCount(s)).toBe(0)
})

test('带看切段显示对应区域与机位，切换不写入', async ({ page }) => {
  await createTourWithOutfits(page)
  const preview = page.getByRole('region', { name: '分镜预览' })
  const writes: string[] = []
  page.on('request', (r) => {
    if (r.method() !== 'GET') writes.push(new URL(r.url()).pathname)
  })
  for (const index of [1, 2, 0]) {
    await page.getByLabel('当前分镜').selectOption(String(index))
    for (const field of ['area', 'camera']) {
      const option = page.getByTestId('tour-plan-' + field + '-' + index).locator('option:checked')
      await expect(preview).toContainText(await option.innerText())
    }
    await expect(preview.getByRole('button', { name: '第 ' + (index + 1) + ' 段回执与重做' })).toBeVisible()
  }
  expect(writes).toEqual([])
  expect(submitOperationCount(s)).toBe(0)
})
