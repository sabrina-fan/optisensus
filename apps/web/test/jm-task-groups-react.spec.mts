import { asRecord } from '../lib/identity-client.ts'
import { test, expect, type Page } from '@playwright/test'
import { createJm015Task, getJm015Task } from './support/jm-015-web-flow.mts'
import {
  startNarrationWebServices,
  type NarrationWebServices,
} from './support/jm-001-narration-web-services.mts'
import { createWorkspace, grantEntitlement, createProject } from './support/permissions-web-api.mts'
import { blockExternal } from './support/identity-web-support.mts'
import { login } from './support/qa-ica-browser.mts'

let s: NarrationWebServices
let first: string
test.beforeAll(async () => {
  s = await startNarrationWebServices({
    batch: 'jmgroup',
    label: 'JM-001-groups',
    screenshotDir: '.cache/jm',
  })
  first = (await createJm015Task(s, { name: '清晨', script: '清晨原稿' })).id
  await createJm015Task(s, { name: '黄昏', script: '黄昏原稿' })
  await createJm015Task(s, { name: '夜色', script: '夜色原稿' })
})
test.afterAll(async () => s?.close())

const groups = (page: Page) => page.getByTestId('narration-task-list').locator('button[aria-expanded]')
const home = (workspace = s.workspaceId, project = s.projectId) =>
  s.webBase + '/workbench/jm?workspaceId=' + workspace + '&projectId=' + project
async function enter(page: Page) {
  const blocked: string[] = []
  await blockExternal(page, s.webBase, blocked, [s.assetsBase])
  await login(page, s.webBase, s.ownerCookie)
  // 仅替换合成任务的创建日，保留真实授权、任务身份与组内服务端顺序。
  await page.route(s.webBase + '/api/**/jm/tasks', async (route) => {
    if (route.request().method() !== 'GET') return route.fallback()
    const response = await route.fetch()
    if (!response.ok()) return route.fulfill({ response })
    const json = asRecord(await response.json())
    if (!Array.isArray(json?.tasks)) throw new Error('缺少任务列表')
    for (const row of json.tasks) {
      const task = asRecord(row)
      if (typeof task?.id !== 'string') throw new Error('任务缺少 ID')
      task.createdAt = task.id === first ? '2026-04-09T23:00:00-08:00' : '2026-04-10T00:00:00Z'
    }
    await route.fulfill({ response, json })
  })
  await page.goto(home())
  await expect(groups(page)).toHaveCount(2)
  return blocked
}

test('JM-001 日期分组保持任务身份、草稿和请求边界', async ({ page }) => {
  const blocked = await enter(page)
  const days = groups(page)
  await expect(days.first()).toContainText('2026-04-10')
  await expect(days.last()).toHaveAttribute('aria-expanded', 'false')
  await expect(page.locator('[data-testid="narration-task-item"]:visible strong')).toHaveText([
    '夜色',
    '黄昏',
  ])
  await days.last().press('Enter')
  const item = page.locator('[data-task-id="' + first + '"][data-testid="narration-task-item"]')
  await item.click()
  await expect(item).toHaveAttribute('aria-current', 'true')
  const field = page.getByTestId('narration-task-script')
  await expect(field).toHaveValue('清晨原稿')
  const saved = page.waitForResponse(
    (r) => r.url().endsWith('/' + first + '/draft') && r.request().method() === 'POST',
    { timeout: 6000 },
  )
  await field.fill('未保存 777')
  expect((await saved).ok()).toBe(true)
  await expect(page.getByTestId('narration-draft-status')).toHaveAttribute('data-state', 'backed_up')
  const calls: string[] = []
  page.on('request', (r) => {
    if (r.url().includes('/api/')) calls.push(r.url())
  })
  await page.getByRole('button', { name: '全部折叠任务' }).click()
  await expect(item).toBeHidden()
  await expect(days.last()).toContainText('当前')
  await expect(field).toHaveValue('未保存 777')
  await page.getByRole('button', { name: '全部展开任务' }).click()
  await expect(item).toBeInViewport()
  await expect(item).toHaveAttribute('aria-current', 'true')
  await page.getByTestId('narration-task-panel').screenshot({ path: '../../.cache/jm/groups-react.png' })
  await days.first().click()
  expect(calls).toEqual([])
  expect(await getJm015Task(s, first)).toMatchObject({ version: 1, spent: 0, script: '清晨原稿' })
  await page.reload()
  await expect(days.first()).toHaveAttribute('aria-expanded', 'false')
  await expect(days.last()).toHaveAttribute('aria-expanded', 'true')
  expect(blocked).toEqual([])
})

test('JM-001 只读切号、同账号切项目和工作空间隔离', async ({ page }) => {
  const blocked = await enter(page)
  const day = groups(page).first()
  await day.click()
  await page.context().clearCookies()
  await login(page, s.webBase, s.viewerCookie)
  await page.reload()
  await expect(page.getByTestId('narration-readonly-note')).toBeVisible()
  await expect(day).toHaveAttribute('aria-expanded', 'true')
  await expect(page.getByTestId('narration-task-delete')).toHaveCount(0)
  await day.click()
  await expect(day).toHaveAttribute('aria-expanded', 'false')
  await day.click()
  await page.context().clearCookies()
  await login(page, s.webBase, s.ownerCookie)
  const other = await createWorkspace(s.apiBase, s.email, '隔离空间')
  await grantEntitlement(s.apiBase, s.ownerCookie, other, 'jm')
  for (const workspaceId of [s.workspaceId, other]) {
    const project = await createProject(s.apiBase, s.ownerCookie, workspaceId, 'jm', '隔离项目')
    await createJm015Task({ ...s, workspaceId, projectId: project.id }, { name: '隔离任务' })
    await page.goto(home(workspaceId, project.id))
    await expect(day).toHaveAttribute('aria-expanded', 'true')
    await expect(page.getByTestId('narration-task-item')).toContainText('隔离任务')
  }
  await page.goto(home())
  await expect(day).toHaveAttribute('aria-expanded', 'false')
  expect(blocked).toEqual([])
})

test('JM-001 存储拒绝写入时仍能切换，恢复后按组记忆并合并后续批次', async ({ page }) => {
  const blocked = await enter(page)
  const days = groups(page)
  await page.evaluate(() => {
    Object.defineProperty(localStorage, 'setItem', {
      value() {
        throw new DOMException('容量不足', 'QuotaExceededError')
      },
    })
  })
  await days.last().click()
  await expect(days.last()).toHaveAttribute('aria-expanded', 'true')
  await page.reload()
  await expect(days.last()).toHaveAttribute('aria-expanded', 'false')
  await days.last().click()
  await createJm015Task(s, { name: '下一批' })
  await page.reload()
  await expect(days).toHaveCount(2)
  await expect(days.first()).toContainText('3条')
  await expect(days.last()).toHaveAttribute('aria-expanded', 'true')
  await expect(page.getByTestId('narration-task-item').first()).toContainText('下一批')
  expect(blocked).toEqual([])
})
